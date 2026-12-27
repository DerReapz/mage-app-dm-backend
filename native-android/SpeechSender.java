package __PACKAGE__;

import android.os.SystemClock;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

// Reports how loud the speech this phone heard was, learns which stretches are
// its owner's, and sends only those. Everything else is deleted. Without a
// connection it keeps both and catches up later. See migrations 019, 020 and 034.
// Keep this file identical in the player and DM apps.
class SpeechSender {
  static class Refused extends IOException { Refused(String message) { super(message); } }
  static class Answer {
    final int status; final String text;
    final long asked, came; // by this phone's clock
    Answer(int status, String text, long asked, long came) { this.status = status; this.text = text; this.asked = asked; this.came = came; }
  }
  private static class Heard {
    final long frame; final float level; final Float tone; final String sound; final boolean own;
    Heard(long frame, float level, Float tone, String sound, boolean own) { this.frame = frame; this.level = level; this.tone = tone; this.sound = sound; this.own = own; }
  }

  final JSONObject job; // url, key, pass, transcript
  final SpeechStore store;
  private final ArrayDeque<Heard> heard = new ArrayDeque<>();
  private volatile List<JSONObject> spans = new ArrayList<>();
  private volatile long offset, closest = 1000000, lastLoud, lastTick, again;
  private long uploadAfter, uploadWait, closed = -1; // each used by one thread only
  private int quick; // reports that follow at once, to set the clock well
  private volatile String state = "on";
  private volatile long upto, told; // measured, and reported
  private volatile float floor = -60;
  volatile boolean synced; // knows the server's time
  volatile boolean online = true, ended, finished;
  // Someone at the table has not accepted, or this phone does not know yet.
  volatile boolean hold = true; // the microphone stays off
  volatile String problem = "";

  SpeechSender(JSONObject job, File folder) { this.job = job; store = new SpeechStore(folder); upto = frame(); }

  // Unlike the time of day, this never jumps when Android corrects its clock.
  private static final long STARTED = System.currentTimeMillis() - SystemClock.elapsedRealtime();
  protected long clock() { return STARTED + SystemClock.elapsedRealtime(); }

  // The server's time, so that every phone counts the same frames.
  long now() { return clock() + offset; }
  long frame() { return now() / 250; }

  // `near` when this is speech, or right after it.
  synchronized void add(long frame, SpeechMeter meter, String sound, boolean near, boolean own) {
    floor = meter.floor;
    if (near) { heard.add(new Heard(frame, meter.level, meter.tone, sound, own)); lastLoud = clock(); }
    while (heard.size() > 60000) heard.poll();
    upto = Math.max(upto, frame);
    notifyAll();
  }

  // Until there may be something to do: a report, or a line to send.
  synchronized void rest() {
    long wait = again > 0 ? again - clock() : 500;
    try { wait(Math.max(20, Math.min(500, wait))); } catch (InterruptedException e) { /* carry on */ }
  }

  void state(String value) {
    if (state.equals("left")) return;
    state = value;
    lastTick = 0;
  }

  long closedFrame() { return upto; } // reported frames cannot be used again

  int waiting() { return spans.size(); }

  // Every second during speech, and every three seconds in silence. The server
  // waits for the last phone before it decides who spoke, so all of them report at
  // the same moments: right after a whole second of the server's time.
  private boolean due(long time) {
    boolean busy = hold || time - lastLoud < 15000;
    if (lastTick == 0 || again > 0 && time >= again) return true;
    if (quick > 0) return time - lastTick >= 400;
    int every = busy ? 4 : 12; // quarter seconds
    return online && (upto + 1) / every > (told + 1) / every || time - lastTick >= (busy ? 3000 : 8000);
  }

  void tick() throws IOException, JSONException {
    long time = clock();
    if (!due(time)) return;
    lastTick = time;
    again = 0;
    quick--;
    told = upto;
    String sending = state;
    // With the microphone off there is nothing to wait for.
    long done = sending.equals("on") && !hold ? upto : Math.max(upto, frame());
    if (sending.equals("left") && closed < 0) closed = done;
    JSONArray levels = new JSONArray();
    Heard last = null;
    int count = 0;
    synchronized (this) {
      JSONObject part = null;
      StringBuilder sound = null;
      long previous = 0;
      for (Heard h : heard) {
        if (++count > 1200) { count--; break; } // the rest follows in the next report
        if (part == null || h.frame != previous + 1 || part.has("own") != h.own) {
          if (part != null) part.put("s", sound);
          part = new JSONObject().put("f", h.frame).put("v", new JSONArray()).put("p", new JSONArray());
          sound = new StringBuilder();
          if (h.own) part.put("own", true);
          levels.put(part);
        }
        part.getJSONArray("v").put(Math.round(h.level * 10) / 10.0);
        part.getJSONArray("p").put(h.tone == null ? JSONObject.NULL : Math.round(h.tone * 10) / 10.0);
        sound.append(h.sound);
        previous = h.frame;
        last = h;
      }
      if (part != null) part.put("s", sound);
    }
    boolean more = count < heard.size();
    if (more) { done = last.frame; lastTick = 0; }
    JSONObject body = new JSONObject().put("p_pass", job.getString("pass")).put("p_state", more ? "on" : sending)
      .put("p_upto", done).put("p_floor", Math.round(floor * 10) / 10.0).put("p_levels", levels);
    Answer reply = request("/rest/v1/rpc/speech_tick", body);
    JSONObject answer = new JSONObject(reply.text);
    // The quickest answers give the best idea of the server's clock. What counts
    // as quick grows slowly, because clocks drift and connections change.
    long trip = reply.came - reply.asked;
    closest = Math.min(closest + 1, trip);
    if (trip <= closest + 10) offset = answer.getLong("now") + trip / 2 - reply.came;
    if (!synced) { told = upto = frame() - 1; synced = true; quick = 4; }
    synchronized (this) { for (int i = 0; i < count; i++) heard.poll(); }
    online = true;

    List<JSONObject> mine = new ArrayList<>();
    JSONArray list = answer.getJSONArray("spans");
    long decided = answer.getLong("decided"), needed = decided - 120;
    for (int i = 0; i < list.length(); i++) {
      mine.add(list.getJSONObject(i));
      needed = Math.min(needed, list.getJSONObject(i).getLong("from") - 4);
    }
    spans = mine;
    hold = answer.optBoolean("hold");
    if (hold) { // nothing said without everyone's yes may stay, not even here
      synchronized (this) { heard.clear(); }
      needed = Long.MAX_VALUE;
    }
    if (answer.optLong("wait") > 0) again = clock() + answer.getLong("wait");
    if (!mine.isEmpty()) synchronized (this) { notifyAll(); }
    store.deleteBefore(needed);
    ended = answer.getString("status").equals("ended");
    if (ended || (sending.equals("left") && !more)) {
      long until = ended ? answer.getLong("end") : closed;
      finished = mine.isEmpty() && !more && decided >= until;
    }
  }

  // Sends the next stretch of the owner's speech, if any.
  void upload() throws IOException, JSONException {
    List<JSONObject> todo = spans;
    if (todo.isEmpty() || clock() < uploadAfter) return;
    JSONObject span = todo.get(0);
    uploadWait = Math.min(Math.max(uploadWait * 2, 2000), 120000);
    uploadAfter = clock() + uploadWait; // unless this works
    if (!store.has(span.getLong("from"), span.getLong("to"))) { // lost with an earlier run of the app
      request("/rest/v1/rpc/speech_save", new JSONObject().put("p_pass", job.getString("pass")).put("p_span", span.getString("id")).put("p_text", ""));
      sent(span);
      return;
    }
    // A quarter of a second more on both sides, so that no word loses its edge. Any
    // longer, and the end of what someone else said comes along, so there is none on
    // a side where someone else was speaking.
    byte[] pcm = store.get(span.getLong("from") - span.optInt("head", 1), span.getLong("to") + span.optInt("tail", 1));
    byte[] audio = compress(pcm);
    boolean small = audio != null;
    Answer answer = open("/functions/v1/transcribe", small ? audio : wav(pcm), small ? "audio/mp4" : "audio/wav", span.getString("id"));
    if (answer.status == 403) throw new Refused("pass");
    JSONObject reply;
    try { reply = new JSONObject(answer.text); } catch (JSONException e) { reply = new JSONObject(); }
    problem = answer.status == 200 ? "" : answer.status == 404 || answer.status == 401 ? "function" : reply.optString("problem", "busy");
    // A stretch that can never be accepted must not hold up the rest.
    if (answer.status != 413 && !(answer.status == 200 && reply.optString("state").equals("done"))) return;
    sent(span);
  }

  private void sent(JSONObject span) {
    List<JSONObject> rest = new ArrayList<>();
    for (JSONObject other : spans) if (!other.optString("id").equals(span.optString("id"))) rest.add(other);
    spans = rest;
    uploadWait = uploadAfter = 0;
  }

  protected byte[] compress(byte[] pcm) { return SpeechEncoder.m4a(pcm, store.folder); }

  private Answer request(String path, JSONObject body) throws IOException {
    Answer answer = open(path, body.toString().getBytes(StandardCharsets.UTF_8), "application/json", null);
    if (answer.status == 200 || answer.status == 204) return answer;
    if (answer.text.contains("\"28000\"")) throw new Refused("pass");
    throw new IOException("Server answered " + answer.status);
  }

  protected Answer open(String path, byte[] body, String type, String span) throws IOException {
    HttpURLConnection conn = (HttpURLConnection) new URL(job.optString("url") + path).openConnection();
    try {
      conn.setRequestMethod("POST");
      conn.setInstanceFollowRedirects(false);
      conn.setConnectTimeout(12000);
      conn.setReadTimeout(span == null ? 20000 : 90000);
      conn.setDoOutput(true);
      conn.setFixedLengthStreamingMode(body.length);
      conn.setRequestProperty("apikey", job.optString("key"));
      conn.setRequestProperty("Content-Type", type);
      if (span != null) {
        conn.setRequestProperty("x-mage-pass", job.optString("pass"));
        conn.setRequestProperty("x-mage-span", span);
      }
      conn.connect();
      long asked = clock(); // finding the server is not part of the round trip
      conn.getOutputStream().write(body);
      int status = conn.getResponseCode();
      long came = clock();
      ByteArrayOutputStream text = new ByteArrayOutputStream();
      try (InputStream in = status < 400 ? conn.getInputStream() : conn.getErrorStream()) {
        byte[] buffer = new byte[8192];
        for (int n; in != null && text.size() < 1000000 && (n = in.read(buffer)) != -1;) text.write(buffer, 0, n);
      }
      return new Answer(status, text.toString("UTF-8"), asked, came);
    } finally { conn.disconnect(); }
  }

  static byte[] wav(byte[] pcm) {
    int rate = SpeechMeter.RATE;
    return ByteBuffer.allocate(44 + pcm.length).order(ByteOrder.LITTLE_ENDIAN)
      .put("RIFF".getBytes()).putInt(36 + pcm.length).put("WAVEfmt ".getBytes()).putInt(16)
      .putShort((short) 1).putShort((short) 1).putInt(rate).putInt(rate * 2).putShort((short) 2).putShort((short) 16)
      .put("data".getBytes()).putInt(pcm.length).put(pcm).array();
  }
}
