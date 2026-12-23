package __PACKAGE__;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.Manifest;
import android.app.Application;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.webkit.WebView;
import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Random;
import java.util.TreeMap;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.Shadows;
import org.robolectric.android.controller.ActivityController;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowNotificationManager;
import org.robolectric.shadows.ShadowWebView;

// Keep this file identical in the player and DM apps.
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 33)
public class RecorderTest {
  private static final Random random = new Random(1);
  private static File folder;
  private static JSONObject job;

  @Before public void setUp() throws Exception {
    RecorderService.recorder = null;
    RecorderService.lost = "";
    folder = new File(RuntimeEnvironment.getApplication().getNoBackupFilesDir(), "speech");
    job = new JSONObject().put("url", "https://x.supabase.co").put("key", "k").put("pass", "secret").put("transcript", "t");
  }

  // A buzz with overtones, like a voice, over a little noise.
  private static short[] voice(double hz, double loud, int part) {
    short[] pcm = new short[SpeechMeter.FRAME];
    for (int i = 0; i < pcm.length; i++) {
      double t = (part * (long) SpeechMeter.FRAME + i) / (double) SpeechMeter.RATE, x = 0;
      if (hz > 0) for (int k = 1; k <= 12; k++) x += Math.sin(2 * Math.PI * hz * k * t + k) / k;
      pcm[i] = (short) (32767 * (loud * x / 3 + 0.0005 * random.nextGaussian()));
    }
    return pcm;
  }

  @Test public void measuresSpeechAboveTheNoise() {
    SpeechMeter meter = new SpeechMeter();
    for (int i = 0; i < 20; i++) { meter.measure(voice(0, 0, i)); assertFalse("noise alone", meter.loud); }
    float quiet = meter.floor;
    for (double hz : new double[] { 90, 125, 210, 320 }) {
      meter.measure(voice(hz, 0.1, 5));
      assertTrue(meter.loud);
      assertNotNull("" + hz, meter.tone);
      assertEquals("" + hz, 12 * Math.log(hz / 55) / Math.log(2), meter.tone, 0.7);
    }
    float loud = meter.level;
    meter.measure(voice(320, 0.05, 6));
    assertEquals("half as strong is 6 dB less", 6, loud - meter.level, 0.5);
    assertEquals(quiet, meter.floor, 1.5);
    meter.measure(new short[SpeechMeter.FRAME]);
    meter.measure(new short[SpeechMeter.FRAME]);
    assertFalse(meter.loud);
    assertNull(SpeechMeter.pitch(voice(0, 0, 0)));
  }

  @Test public void hearsSoftVoicesOverNoise() {
    SpeechMeter meter = new SpeechMeter();
    for (int i = 0; i < 40; i++) meter.measure(voice(0, 0, i));
    float quiet = meter.level;
    meter.measure(voice(130, 0.1, 40));
    double same = 0.1 * Math.pow(10, (quiet - meter.level) / 20); // as loud as the noise
    meter.measure(voice(130, same * 2.5, 41)); // 8 dB
    assertTrue(meter.level - meter.floor + " dB", meter.loud);
    meter.measure(voice(130, same * 1.5, 42)); // 3.5 dB
    assertFalse(meter.level - meter.floor + " dB", meter.loud);
  }

  @Test public void aTalkativeTableStillHasAFloor() {
    SpeechMeter meter = new SpeechMeter();
    for (int i = 0; i < 400; i++) { // the sound stops abruptly, which is loud too
      meter.measure(voice(i % 10 > 7 ? 0 : 130, 0.1, i));
      if (i % 10 < 8) assertTrue("speech " + i, meter.loud); else if (i % 10 == 9) assertFalse("quiet " + i, meter.loud);
    }
    assertEquals("0.0005 of full scale", -66, meter.floor, 2);
  }

  @Test public void hearsTheBackgroundBetweenWords() {
    SpeechMeter meter = new SpeechMeter();
    int loud = 0;
    for (int i = 0; i < 480; i++) { // two minutes of talk, with only 90 ms between words
      short[] pcm = voice(130, i % 40 < 20 ? 0.1 : 0.02, i), noise = voice(0, 0, i);
      if (i % 3 == 0) System.arraycopy(noise, 0, pcm, 1000, 1440);
      meter.measure(pcm);
      if (meter.loud) loud++;
    }
    float floor = meter.floor;
    assertEquals("also the voice that is 14 dB softer", 480, loud);
    for (int i = 0; i < 120; i++) { meter.measure(voice(0, 0, i)); if (i > 1) assertFalse(meter.loud); }
    assertEquals("the same as in silence", meter.floor, floor, 2);
  }

  @Test public void keepsAndDeletesSpeech() throws Exception {
    SpeechStore store = new SpeechStore(folder);
    short[] a = voice(100, 0.1, 0), b = voice(200, 0.1, 1);
    store.put(6799999999L, a);
    store.put(6800000001L, b);
    byte[] all = store.get(6799999999L, 6800000001L);
    assertEquals(3 * SpeechMeter.FRAME * 2, all.length);
    assertEquals(a[10], (short) (all[20] & 255 | all[21] << 8));
    assertEquals("the quiet frame between them", 0, all[SpeechMeter.FRAME * 2 + 20]);
    assertEquals(b[10], (short) (all[4 * SpeechMeter.FRAME + 20] & 255 | all[4 * SpeechMeter.FRAME + 21] << 8));
    assertTrue(store.has(6799999999L, 6800000001L));
    store.deleteBefore(6800000000L);
    assertEquals(1, folder.list().length);
    store.clear();
    assertFalse(folder.exists());
    assertFalse(store.has(6799999999L, 6800000001L));
  }

  private static class Fake extends SpeechSender {
    long time = 1_700_000_000_000L, ahead = 60_000, there, back; // of a round trip
    final List<String> calls = new ArrayList<>();
    final List<byte[]> sent = new ArrayList<>();
    JSONObject last;
    JSONArray spans = new JSONArray();
    String status = "active", upload = "{\"state\":\"done\"}";
    int code = 200, uploadCode = 200;
    long decided;
    Fake() { super(RecorderTest.job, folder); }
    @Override protected long clock() { return time; }
    @Override protected byte[] compress(byte[] pcm) { return null; }
    @Override protected Answer open(String path, byte[] body, String type, String span) throws IOException {
      if (code == 0) throw new IOException("offline");
      calls.add(path.substring(path.lastIndexOf('/') + 1));
      if (span != null) { sent.add(body); return new Answer(uploadCode, upload, time, time); }
      try { last = new JSONObject(new String(body)); } catch (Exception e) { throw new IOException(e); }
      if (path.endsWith("speech_save")) return new Answer(204, "", time, time);
      long asked = time, now = asked + there + ahead;
      time += there + back;
      return new Answer(code, code == 200 ? "{\"now\":" + now + ",\"status\":\"" + status + "\",\"decided\":" + decided
        + ",\"end\":" + (decided + (status.equals("ended") ? 0 : 6)) + ",\"spans\":" + spans + "}" : "{\"code\":\"28000\"}", asked, time);
    }
    void hear(int frames, boolean own) {
      SpeechMeter meter = new SpeechMeter();
      for (int i = 0; i < frames; i++) { time += 250; meter.level = -30; meter.floor = -61; meter.tone = 12f; add(frame(), meter, true, own); }
    }
    JSONObject report() throws Exception { time += 9000; tick(); return last; }
  }

  @Test public void reportsLoudnessOnTheServersClock() throws Exception {
    Fake sender = new Fake();
    sender.report();
    assertEquals("follows the server", sender.time + 60000, sender.now());
    sender.hear(8, true);
    sender.hear(4, false);
    JSONArray levels = sender.report().getJSONArray("p_levels");
    assertEquals(2, levels.length());
    assertEquals(8, levels.getJSONObject(0).getJSONArray("v").length());
    assertTrue(levels.getJSONObject(0).getBoolean("own"));
    assertFalse(levels.getJSONObject(1).has("own"));
    assertEquals(levels.getJSONObject(0).getLong("f") + 8, levels.getJSONObject(1).getLong("f"));
    assertEquals("each frame is reported once", 0, sender.report().getJSONArray("p_levels").length());
    for (int i = 0; i < 4; i++) sender.report();
    int before = sender.calls.size();
    sender.time += 4000;
    sender.tick();
    assertEquals("rarely in silence", before, sender.calls.size());
  }

  @Test public void catchesUpAfterLosingTheConnection() throws Exception {
    Fake sender = new Fake();
    sender.report();
    sender.code = 0;
    sender.hear(3000, false);
    try { sender.report(); throw new AssertionError("should fail"); } catch (IOException e) { /* offline */ }
    sender.code = 200;
    int total = 0, reports = 0;
    for (; total < 3000 && reports < 5; reports++) {
      JSONObject r = sender.report();
      JSONArray levels = r.getJSONArray("p_levels");
      for (int i = 0; i < levels.length(); i++) total += levels.getJSONObject(i).getJSONArray("v").length();
      if (total < 3000) assertTrue("only what is reported is settled", r.getLong("p_upto") < sender.frame() - 100);
    }
    assertEquals(3000, total);
    assertEquals(3, reports);
  }

  private void span(Fake sender, long from, long to) throws Exception {
    sender.spans.put(new JSONObject().put("id", "s" + from).put("from", from).put("to", to));
  }

  @Test public void sendsOnlyItsOwnersSpeechThenDeletesIt() throws Exception {
    Fake sender = new Fake();
    long at = sender.frame();
    for (int i = 0; i < 200; i++) sender.store.put(at + i, voice(100, 0.1, i));
    span(sender, at + 50, at + 60);
    sender.decided = at + 400;
    sender.report();
    assertTrue("needed audio stays", sender.store.has(at + 50, at + 60));
    sender.upload();
    assertEquals(1, sender.sent.size());
    assertEquals("eleven frames and one on each side", 44 + 13 * 8000, sender.sent.get(0).length);
    assertEquals("RIFF", new String(Arrays.copyOf(sender.sent.get(0), 4)));
    assertEquals(0, sender.waiting());
    sender.spans = new JSONArray();
    sender.report();
    assertEquals("nothing is kept", 0, folder.list().length);
  }

  @Test public void retriesSlowlyAndSaysWhy() throws Exception {
    Fake sender = new Fake();
    long at = sender.frame();
    sender.store.put(at, voice(100, 0.1, 0));
    span(sender, at, at);
    sender.report();
    sender.uploadCode = 503;
    sender.upload = "{\"problem\":\"balance\"}";
    sender.upload();
    assertEquals("balance", sender.problem);
    sender.uploadCode = 401; // "Verify JWT" was left on
    sender.time += 3000;
    sender.upload();
    assertEquals("function", sender.problem);
    sender.upload();
    assertEquals("waits before trying again", 2, sender.sent.size());
    sender.uploadCode = 200;
    sender.upload = "{\"state\":\"done\"}";
    sender.time += 5000;
    sender.upload();
    assertEquals("", sender.problem);
    assertEquals(3, sender.sent.size());
    assertEquals(0, sender.waiting());
  }

  @Test public void lostAudioIsNeverSentAsSilence() throws Exception {
    Fake sender = new Fake();
    span(sender, 100, 110);
    sender.report();
    sender.upload();
    assertEquals(0, sender.sent.size());
    assertEquals("speech_save", sender.calls.get(sender.calls.size() - 1));
    assertEquals("", sender.last.getString("p_text"));
    assertEquals(0, sender.waiting());
  }

  @Test public void finishesOnceEverythingIsSent() throws Exception {
    Fake sender = new Fake();
    sender.report();
    sender.state("left");
    sender.decided = sender.frame() - 10;
    span(sender, 5, 6);
    assertEquals("left", sender.report().getString("p_state"));
    assertFalse(sender.finished);
    sender.decided = sender.frame() + 100;
    sender.report();
    assertFalse("one stretch left to send", sender.finished);
    sender.spans = new JSONArray();
    sender.report();
    assertTrue(sender.finished);
    Fake ended = new Fake();
    ended.status = "ended";
    ended.report();
    assertTrue(ended.ended && ended.finished);
  }

  @Test(expected = SpeechSender.Refused.class) public void stopsWhenItsPassIsRefused() throws Exception {
    Fake sender = new Fake();
    sender.code = 403;
    sender.report();
  }

  // The next quarter second of sound, on a phone that is already in step.
  private static void hear(RecorderService.Listener listener, Fake sender, short[] pcm) throws Exception {
    assertEquals(pcm.length, listener.wanted());
    sender.time += 250;
    listener.hear(pcm, sender.now());
  }

  @Test public void setsItsClockByTheQuickestAnswers() throws Exception {
    Fake sender = new Fake();
    sender.there = 500; // the first answer is slow, and slower one way than the other
    sender.back = 100;
    sender.report();
    assertEquals(200, Math.abs(sender.now() - sender.time - sender.ahead));
    sender.there = 40;
    sender.back = 30;
    int before = sender.calls.size();
    for (int i = 0; i < 8; i++) { sender.time += 500; sender.tick(); }
    assertEquals("asks again at once, but not for ever", before + 4, sender.calls.size());
    assertEquals(sender.time + sender.ahead, sender.now(), 5);
    sender.there = 400;
    sender.report();
    assertEquals("ignores slow answers", sender.time + sender.ahead, sender.now(), 5);
    sender.there = 90; // on another network, while the clocks drift apart
    sender.back = 80;
    sender.ahead += 120;
    for (int i = 0; i < 120; i++) sender.report();
    assertEquals("but not for ever", sender.time + sender.ahead, sender.now(), 5);
  }

  // Phones are only comparable if their quarter seconds are the same ones.
  @Test public void cutsSoundAtTheSameMomentsOnEveryPhone() throws Exception {
    for (double drift : new double[] { -0.0003, 0, 0.0003 }) {
      TreeMap<Long, Float> levels = new TreeMap<>();
      Fake sender = new Fake() {
        @Override synchronized void add(long frame, SpeechMeter meter, boolean loud, boolean own) {
          assertNull("each frame is used once", levels.put(frame, meter.level));
          super.add(frame, meter, loud, own);
        }
      };
      sender.time += random.nextInt(250);
      sender.report();
      RecorderService.Listener listener = new RecorderService.Listener(recorder(sender));
      double at = sender.now(), began = at; // the server's time in the air
      long busy = 0;
      for (int i = 0; i < 2400; i++) { // ten minutes
        if (i == 1200) busy = (long) (at += 730) / 250; // the phone was too busy to listen for a moment
        short[] pcm = new short[listener.wanted()];
        // Every seventh quarter second is loud.
        for (int j = 0; j < pcm.length; j++, at += (1 + drift) / 16) pcm[j] = (short) ((long) (at / 250) % 7 == 3 ? 3000 * random.nextGaussian() : 10 * random.nextGaussian());
        listener.hear(pcm, Math.round(at) + random.nextInt(12));
      }
      assertEquals("from the first whole quarter second", (long) Math.ceil(began / 250), (long) levels.firstKey());
      assertEquals("nearly all of them", 2400, levels.size(), 10);
      for (long frame : levels.keySet()) {
        if (frame >= busy - 2 && frame < busy + 16) continue; // finding its place again
        // A quiet frame that is off by 40 ms has that much of a loud one in it.
        if (frame % 7 == 3) assertEquals(-21, levels.get(frame), 1);
        else assertTrue(drift + ": " + levels.get(frame) + " dB at " + frame % 7, levels.get(frame) < -29);
      }
    }
  }

  @Test public void waitsForTheServersTime() throws Exception {
    Fake sender = new Fake();
    sender.ahead = -90000; // this phone's clock is fast
    RecorderService.Listener listener = new RecorderService.Listener(new RecorderService.Recorder(RuntimeEnvironment.getApplication(), sender));
    for (int i = 0; i < 20; i++) hear(listener, sender, voice(120, 0.1, i));
    assertEquals(0, sender.report().getJSONArray("p_levels").length());
    for (int i = 0; i < 20; i++) hear(listener, sender, voice(i > 9 ? 120 : 0, 0.1, i));
    long first = sender.report().getJSONArray("p_levels").getJSONObject(0).getLong("f");
    assertTrue(first < sender.frame() && first > sender.frame() - 60);
  }

  @Test public void keepsQuietEdgesAndTheServersTime() throws Exception {
    Fake sender = new Fake();
    sender.report();
    RecorderService.Recorder recorder = new RecorderService.Recorder(RuntimeEnvironment.getApplication(), sender);
    RecorderService.Listener listener = new RecorderService.Listener(recorder);
    long first = sender.frame();
    for (int i = 0; i < 60; i++) hear(listener, sender, voice(i >= 30 && i < 34 ? 120 : 0, 0.1, i));
    JSONArray levels = sender.report().getJSONArray("p_levels");
    assertEquals(1, levels.length());
    assertEquals("four frames and two on each side", 8, levels.getJSONObject(0).getJSONArray("v").length(), 1);
    assertEquals(first + 28, levels.getJSONObject(0).getLong("f"));
    // Two seconds of sound are lost, and the numbering catches up.
    sender.time += 2000;
    for (int i = 0; i < 20; i++) hear(listener, sender, voice(0, 0, i));
    assertEquals("the last one but two", sender.frame() - 3, sender.closedFrame());
  }

  @Test public void hearsSpeechFromTheFirstMoment() throws Exception {
    Fake sender = new Fake();
    sender.report();
    RecorderService.Listener listener = new RecorderService.Listener(recorder(sender));
    long first = sender.frame();
    for (int i = 0; i < 16; i++) hear(listener, sender, voice(120, 0.1, i));
    JSONObject report = sender.report();
    JSONArray levels = report.getJSONArray("p_levels");
    assertEquals(1, levels.length());
    assertEquals("four seconds without a pause", 14, levels.getJSONObject(0).getJSONArray("v").length());
    assertEquals(first, levels.getJSONObject(0).getLong("f"));
    assertTrue("far above the noise", levels.getJSONObject(0).getJSONArray("v").getDouble(0) > report.getDouble("p_floor") + 20);
  }

  private static RecorderService.Recorder recorder(SpeechSender sender) {
    return new RecorderService.Recorder(RuntimeEnvironment.getApplication(), sender);
  }

  @Test public void aForgottenLessonEnds() throws Exception {
    Fake sender = new Fake();
    sender.report();
    RecorderService.Recorder recorder = recorder(sender);
    recorder.teach(true);
    RecorderService.Listener listener = new RecorderService.Listener(recorder);
    for (int i = 0; i < 250; i++) hear(listener, sender, voice(i % 4 == 3 ? 0 : 120, 0.1, i));
    assertFalse(recorder.teaching);
    assertTrue("" + recorder.taught, recorder.taught > 150);
  }

  @Test public void knowsWhetherSomeoneAskedItToStop() throws Exception {
    recorder(new Fake()).stop(false);
    assertEquals("", RecorderService.lost);
    RecorderService.Recorder cut = recorder(new Fake());
    cut.stop(true);
    cut.discard(); // also once everything is sent
    assertEquals("t", RecorderService.lost);
  }

  @Test public void sendsTheRestAfterTheAppWasClosed() throws Exception {
    android.content.Context app = RuntimeEnvironment.getApplication();
    job.put("url", "https://127.0.0.1:9");
    for (boolean asked : new boolean[] { false, true }) {
      RecorderService.lost = "";
      RecorderService.saved(app).edit().putString("job", job.toString()).putLong("at", System.currentTimeMillis()).putBoolean("over", asked).commit();
      new SpeechStore(folder).put(5, voice(100, 0.1, 0));
      RecorderService.resume(app);
      assertTrue("does not listen again by itself", RecorderService.recorder.stopped);
      assertEquals(asked ? "" : "t", RecorderService.lost);
      assertTrue(RecorderService.recorder.sender.store.has(5, 5));
      RecorderService.recorder.discard();
      assertNull(RecorderService.recorder);
      assertFalse(folder.exists());
      assertFalse(RecorderService.saved(app).contains("job"));
    }
    RecorderService.saved(app).edit().putString("job", job.toString()).putLong("at", 1).commit();
    new SpeechStore(folder).put(5, voice(100, 0.1, 0));
    RecorderService.resume(app);
    assertNull("too old to send", RecorderService.recorder);
    assertFalse(folder.exists());
  }

  // Starts the service the way Android does after ending the app: without an intent.
  private static RecorderService restarted(Intent intent) {
    RecorderService service = Robolectric.buildService(RecorderService.class).create().get();
    assertEquals(Service.START_STICKY, service.onStartCommand(intent, 0, 1));
    return service;
  }
  private static void recording(boolean paused, boolean over) {
    RecorderService.recorder = null;
    RecorderService.lost = "";
    RecorderService.saved(RuntimeEnvironment.getApplication()).edit().clear().putString("job", job.toString())
      .putLong("at", System.currentTimeMillis()).putBoolean("paused", paused).putBoolean("over", over).commit();
  }

  @Test public void comesBackAfterAndroidEndedTheApp() throws Exception {
    Application app = RuntimeEnvironment.getApplication();
    Shadows.shadowOf(app).grantPermissions(Manifest.permission.RECORD_AUDIO);
    job.put("url", "https://127.0.0.1:9");

    recording(false, false);
    new SpeechStore(folder).put(5, voice(100, 0.1, 0));
    RecorderService service = restarted(null);
    RecorderService.Recorder back = RecorderService.recorder;
    assertTrue(back.listening() && !back.stopped && !back.paused);
    assertNotNull("with its notification", Shadows.shadowOf(service).getLastForegroundNotification());
    assertTrue("keeps what was not sent", back.sender.store.has(5, 5));
    assertEquals("", RecorderService.lost);

    // Pausing is remembered, so that the microphone never comes back on by itself.
    back.pause(true);
    RecorderService.recorder = null;
    restarted(null);
    RecorderService.Recorder paused = RecorderService.recorder;
    assertTrue(paused != back && paused.paused && !paused.stopped);
    assertFalse(paused.listening());
    paused.pause(false);
    assertTrue(paused.listening());
    assertFalse(RecorderService.saved(app).getBoolean("paused", true));
    back.discard();
    paused.discard();

    // Its buttons still work if they are what starts the app again.
    recording(false, false);
    restarted(new Intent().setAction(RecorderService.PAUSE));
    assertTrue(RecorderService.recorder.paused && !RecorderService.recorder.listening());
    RecorderService.recorder.discard();
    recording(false, false);
    service = restarted(new Intent().setAction(RecorderService.STOP));
    assertTrue(RecorderService.recorder.stopped && !RecorderService.recorder.listening());
    assertTrue(Shadows.shadowOf(service).isStoppedBySelf());
    assertEquals("someone asked for it", "", RecorderService.lost);
    RecorderService.recorder.discard();

    recording(false, true);
    service = restarted(null);
    assertNull("it was over", RecorderService.recorder);
    assertTrue(Shadows.shadowOf(service).isStoppedBySelf());
    RecorderService.saved(app).edit().clear().commit();
    restarted(null);
    assertNull(RecorderService.recorder);
  }

  @Test public void saysSoWhenItCannotGoOn() throws Exception {
    Application app = RuntimeEnvironment.getApplication();
    ShadowNotificationManager notices = Shadows.shadowOf(app.getSystemService(NotificationManager.class));
    Shadows.shadowOf(app).grantPermissions(Manifest.permission.RECORD_AUDIO);
    RecorderService.Recorder asked = recorder(new Fake());
    asked.stop(false);
    asked.cut();
    assertEquals(0, notices.size());
    RecorderService.Recorder cut = recorder(new Fake());
    cut.cut();
    assertEquals("t", RecorderService.lost);
    assertEquals(1, notices.size());
    Notification notice = notices.getAllNotifications().get(0);
    assertEquals("Mage stopped listening", notice.extras.getString(Notification.EXTRA_TITLE));
    assertEquals(MainActivity.class.getName(), Shadows.shadowOf(notice.contentIntent).getSavedIntent().getComponent().getClassName());
    RecorderService.begin(app, job);
    assertEquals("joining again clears it", 0, notices.size());
    RecorderService.recorder.discard();
  }

  private static ActivityController<MainActivity> app() {
    PackageInfo web = new PackageInfo();
    web.packageName = "com.google.android.webview";
    web.versionName = "120.0.0.0";
    ShadowWebView.setCurrentWebViewPackage(web);
    return Robolectric.buildActivity(MainActivity.class).setup();
  }

  @Test public void losingThePageDoesNotCloseTheApp() {
    ActivityController<MainActivity> app = app();
    WebView page = app.get().getBridge().getWebView();
    app.pause().stop();
    assertTrue(Shadows.shadowOf(page).getWebViewClient().onRenderProcessGone(page, null));
  }

  @Test public void theAppCanRecordButOnlyAfterPermission() {
    MainActivity app = app().get();
    assertNotNull(app.getBridge().getPlugin("Recorder"));
    assertNull(RecorderService.recorder);
    assertArrayEquals(new String[0], app.getNoBackupFilesDir().list((d, n) -> n.equals("speech")));
  }
}
