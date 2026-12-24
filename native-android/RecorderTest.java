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
import android.media.AudioRecord;
import android.os.PowerManager;
import android.webkit.WebView;
import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Random;
import java.util.Set;
import java.util.TreeMap;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.Shadows;
import org.robolectric.android.controller.ActivityController;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowAudioRecord;
import org.robolectric.shadows.ShadowNotificationManager;
import org.robolectric.shadows.ShadowPowerManager;
import org.robolectric.shadows.ShadowWebView;

// Keep this file identical in the player and DM apps.
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 33)
public class RecorderTest {
  private static final Random random = new Random(1);
  private static File folder;
  private static JSONObject job;
  private static final Set<AudioRecord> mics = Collections.synchronizedSet(new HashSet<>()); // that were listened to

  @Before public void setUp() throws Exception {
    RecorderService.recorder = null;
    RecorderService.lost = "";
    RecorderService.changed = () -> { };
    mics.clear();
    ShadowAudioRecord.setSourceProvider(mic -> {
      mics.add(mic);
      return new ShadowAudioRecord.AudioRecordSource() {
        @Override public int readInShortArray(short[] to, int at, int size, boolean blocking) {
          try { Thread.sleep(20); } catch (InterruptedException e) { /* carry on */ }
          return size;
        }
      };
    });
    folder = new File(RuntimeEnvironment.getApplication().getNoBackupFilesDir(), "speech");
    job = new JSONObject().put("url", "https://x.supabase.co").put("key", "k").put("pass", "secret").put("transcript", "t");
  }

  @After public void tearDown() { if (RecorderService.recorder != null) RecorderService.recorder.discard(); }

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

  // How unlike two sounds are. About 12 is usual for one person.
  private static double unlike(String a, String b) {
    double sum = 0;
    for (int i = 0; i < 12; i++) sum += Math.pow((a.charAt(i) - b.charAt(i)) / 6.0, 2);
    return sum;
  }
  // Like voice(), with a mouth that lets one range of pitches through best.
  private static short[] vowel(double hz, double best, double loud, double hum, int part) {
    short[] pcm = new short[SpeechMeter.FRAME];
    for (int i = 0; i < pcm.length; i++) {
      double t = (part * (long) SpeechMeter.FRAME + i) / (double) SpeechMeter.RATE, x = 0;
      for (int k = 1; k * hz < 7000; k++) x += Math.sin(2 * Math.PI * hz * k * t + k * k) / (1 + Math.pow((k * hz - best) / 300, 2));
      pcm[i] = (short) (32767 * (loud * x / 3 + hum * Math.sin(2 * Math.PI * 1200 * t) + 0.0005 * random.nextGaussian()));
    }
    return pcm;
  }

  @Test public void describesTheVoiceAndNotItsLoudness() {
    SpeechVoice near = new SpeechVoice(), far = new SpeechVoice(), other = new SpeechVoice();
    String a = "", b = "", c = "";
    for (int i = 0; i < 40; i++) {
      boolean talks = i % 4 > 0;
      a = near.describe(talks ? vowel(120, 700, 0.2, 0, i) : voice(0, 0, i));
      b = far.describe(talks ? vowel(120, 700, 0.05, 0, i) : voice(0, 0, i));
      c = other.describe(talks ? vowel(120, 1500, 0.2, 0, i) : voice(0, 0, i));
    }
    assertEquals(12, a.length());
    assertTrue("12 dB softer: " + unlike(a, b), unlike(a, b) < 3);
    assertTrue("another voice: " + unlike(a, c), unlike(a, c) > 30);
  }

  @Test public void describesTheVoiceWithoutTheBackground() {
    SpeechVoice still = new SpeechVoice(), hums = new SpeechVoice();
    String a = "", b = "", first = null;
    for (int i = 0; i < 60; i++) {
      boolean talks = i % 4 > 0;
      a = still.describe(vowel(120, 700, talks ? 0.1 : 0, 0, i));
      b = hums.describe(vowel(120, 700, talks ? 0.1 : 0, 0.02, i));
      if (i == 3) first = b;
    }
    assertTrue("the hum is known: " + unlike(a, b) + " and at first " + unlike(a, first), unlike(a, b) < unlike(a, first) / 2);
    for (char letter : new SpeechVoice().describe(new short[SpeechMeter.FRAME]).toCharArray()) assertEquals("silence has no sound", 80, letter, 1);
  }

  @Test public void findsHowStrongEachFrequencyIs() {
    float[] re = new float[512], im = new float[512];
    for (int i = 0; i < 512; i++) re[i] = (float) (Math.cos(2 * Math.PI * 32 * i / 512) + 0.5 * Math.sin(2 * Math.PI * 100 * i / 512));
    SpeechVoice.transform(re, im);
    for (int k = 0; k <= 256; k++) assertEquals("" + k, k == 32 ? 256 : k == 100 ? 128 : 0, Math.hypot(re[k], im[k]), 0.01);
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
    volatile long time = 1_700_000_000_000L;
    long ahead = 60_000, there, back; // of a round trip
    final List<String> calls = new ArrayList<>();
    final List<byte[]> sent = new ArrayList<>();
    volatile JSONObject last;
    JSONArray spans = new JSONArray();
    volatile String status = "active", more = "";
    String upload = "{\"state\":\"done\"}";
    volatile int code = 200;
    int uploadCode = 200;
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
      if (there + back > 0) time += there + back; // or a test on another thread would lose its own change
      return new Answer(code, code == 200 ? "{\"now\":" + now + ",\"status\":\"" + status + "\",\"decided\":" + decided
        + ",\"end\":" + (decided + (status.equals("ended") ? 0 : 6)) + ",\"spans\":" + spans + more + "}" : "{\"code\":\"28000\"}", asked, time);
    }
    void hear(int frames, boolean own) {
      SpeechMeter meter = new SpeechMeter();
      for (int i = 0; i < frames; i++) { time += 250; meter.level = -30; meter.floor = -61; meter.tone = 12f; add(frame(), meter, "ABCDEFGHIJKL", true, own); }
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
    assertEquals("12 letters for each frame", 96, levels.getJSONObject(0).getString("s").length());
    assertEquals("ABCDEFGHIJKL", levels.getJSONObject(1).getString("s").substring(36));
    assertEquals("each frame is reported once", 0, sender.report().getJSONArray("p_levels").length());
    for (int i = 0; i < 4; i++) sender.report();
    int before = sender.calls.size();
    sender.time += 4000;
    sender.tick();
    assertEquals("rarely in silence", before, sender.calls.size());
  }

  // The server waits for the last phone, so all of them report together.
  @Test public void phonesReportAtTheSameMoments() throws Exception {
    for (int late : new int[] { 0, 110, 230, 390 }) {
      Fake sender = new Fake();
      sender.time += late;
      sender.ahead += 90 - late;
      sender.report();
      for (int i = 0; i < 8; i++) { sender.time += 400; sender.tick(); } // sets its clock first
      List<Long> moments = new ArrayList<>();
      SpeechMeter meter = new SpeechMeter();
      for (int i = 0; i < 160; i++) {
        long due = (sender.now() / 250 + 1) * 250;
        sender.time += due - sender.now();
        sender.add(sender.frame() - 1, meter, "ABCDEFGHIJKL", i < 40, false);
        int before = sender.calls.size();
        sender.tick();
        if (sender.calls.size() > before && i > 3) moments.add(due); // the first one catches up
      }
      for (long moment : moments) assertEquals("right after a whole second", 0, moment % 1000);
      // Ten seconds of speech, then fifteen in which it may go on, then silence.
      assertEquals("every second, and every three in silence", 25 + 5, moments.size(), 1);
      long last = moments.get(moments.size() - 1);
      assertEquals(3000, last - moments.get(moments.size() - 2));
      assertEquals("the same ones on every phone", 0, last % 3000);
    }
  }

  @Test public void asksAgainWhenTheServerSaysSo() throws Exception {
    Fake sender = new Fake();
    sender.report();
    for (int i = 0; i < 8; i++) { sender.time += 400; sender.tick(); }
    sender.more = ",\"wait\":250";
    sender.report();
    int before = sender.calls.size();
    sender.time += 200;
    sender.tick();
    assertEquals(before, sender.calls.size());
    sender.more = ",\"wait\":null";
    sender.time += 50;
    sender.tick();
    assertEquals(before + 1, sender.calls.size());
    sender.time += 250;
    sender.tick();
    assertEquals("only once", before + 1, sender.calls.size());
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

  @Test public void leavesOutWhatOthersSaidRightBeforeOrAfter() throws Exception {
    Fake sender = new Fake();
    long at = sender.frame();
    for (int i = 0; i < 30; i++) sender.store.put(at + i, voice(100, 0.1, i));
    span(sender, at + 5, at + 9);
    sender.spans.getJSONObject(0).put("head", 0).put("tail", 1);
    span(sender, at + 15, at + 19);
    sender.spans.getJSONObject(1).put("head", 1).put("tail", 0);
    sender.report();
    sender.upload();
    sender.upload();
    assertEquals(44 + 6 * 8000, sender.sent.get(0).length);
    assertArrayEquals("starts with the line", Arrays.copyOfRange(SpeechSender.wav(sender.store.get(at + 5, at + 5)), 44, 8044), Arrays.copyOfRange(sender.sent.get(0), 44, 8044));
    assertEquals(44 + 6 * 8000, sender.sent.get(1).length);
    assertArrayEquals("starts before it", Arrays.copyOfRange(SpeechSender.wav(sender.store.get(at + 14, at + 14)), 44, 8044), Arrays.copyOfRange(sender.sent.get(1), 44, 8044));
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

  // What the server adds while someone at the table has not accepted. See migration 023.
  private static final String WAIT = ",\"hold\":true,\"wait\":2000";

  @Test public void aWaitingPhoneHoldsNobodyUp() throws Exception {
    Fake sender = new Fake();
    sender.more = WAIT;
    sender.report();
    JSONObject report = sender.report();
    assertEquals("on", report.getString("p_state"));
    assertEquals("there is nothing to wait for", 0, sender.frame() - report.getLong("p_upto"), 1);
    sender.more = "";
    report = sender.report();
    assertEquals("not yet", 0, sender.frame() - report.getLong("p_upto"), 1);
    assertEquals("Mage waits until this phone has heard something", sender.closedFrame(), sender.report().getLong("p_upto"));
    assertTrue(sender.closedFrame() < sender.frame() - 100);
  }

  @Test public void forgetsWhatItHeardWhenMageWaits() throws Exception {
    Fake sender = new Fake();
    sender.report();
    long at = sender.frame();
    for (int i = 0; i < 100; i++) sender.store.put(at + i, voice(100, 0.1, i));
    sender.code = 0; // offline while someone withdraws
    sender.hear(3000, false);
    sender.code = 200;
    sender.more = WAIT;
    sender.report();
    assertEquals("no sound", 0, folder.list().length);
    assertEquals("nor how loud it was", 0, sender.report().getJSONArray("p_levels").length());
    sender.store.put(at, voice(100, 0.1, 0)); // the microphone was still closing
    sender.report();
    assertEquals(0, folder.list().length);
    sender.more = "";
    sender.report();
    sender.store.put(sender.frame(), voice(100, 0.1, 0));
    sender.report();
    assertEquals("what follows is kept again", 1, folder.list().length);
  }

  @Test public void asksAgainSoonAfterAFailureWhileItWaits() throws Exception {
    for (boolean waits : new boolean[] { true, false }) {
      Fake sender = new Fake();
      sender.more = waits ? WAIT : "";
      for (int i = 0; i < 6; i++) sender.report(); // sets its clock first
      sender.code = 0;
      try { sender.report(); throw new AssertionError("should fail"); } catch (IOException e) { /* offline */ }
      sender.code = 200;
      int before = sender.calls.size();
      sender.time += 2900;
      sender.tick();
      assertEquals(before, sender.calls.size());
      sender.time += 100;
      sender.tick();
      assertEquals("everyone may have accepted by now", before + (waits ? 1 : 0), sender.calls.size());
    }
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
    assertEquals(0, sender.now() - sender.time - sender.ahead, 5);
    sender.there = 400;
    sender.report();
    assertEquals("ignores slow answers", 0, sender.now() - sender.time - sender.ahead, 5);
    sender.there = 90; // on another network, while the clocks drift apart
    sender.back = 80;
    sender.ahead += 120;
    for (int i = 0; i < 120; i++) sender.report();
    assertEquals("but not for ever", 0, sender.now() - sender.time - sender.ahead, 5);
  }

  // Phones are only comparable if their quarter seconds are the same ones.
  @Test public void cutsSoundAtTheSameMomentsOnEveryPhone() throws Exception {
    for (double drift : new double[] { -0.0003, 0, 0.0003 }) {
      TreeMap<Long, Float> levels = new TreeMap<>();
      Fake sender = new Fake() {
        @Override synchronized void add(long frame, SpeechMeter meter, String sound, boolean near, boolean own) {
          assertNull("each frame is used once", levels.put(frame, meter.level));
          super.add(frame, meter, sound, near, own);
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
    assertEquals("four frames and the two that follow", 6, levels.getJSONObject(0).getJSONArray("v").length(), 1);
    assertEquals(first + 30, levels.getJSONObject(0).getLong("f"));
    byte[] kept = sender.store.get(first + 27, first + 37);
    boolean[] sound = new boolean[11];
    for (int i = 0; i < kept.length; i++) sound[i / 8000] |= kept[i] != 0;
    assertArrayEquals("and two on each side are kept", new boolean[] { false, true, true, true, true, true, true, true, true, sound[9], false }, sound);
    // Two seconds of sound are lost, and the numbering catches up.
    sender.time += 2000;
    for (int i = 0; i < 20; i++) hear(listener, sender, voice(0, 0, i));
    assertEquals("the last one", sender.frame() - 1, sender.closedFrame());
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
    assertEquals("four seconds without a pause", 16, levels.getJSONObject(0).getJSONArray("v").length());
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
    assertTrue("first asks whether everyone still agrees", !back.listening() && !back.stopped && !back.paused);
    assertNotNull("with its notification", Shadows.shadowOf(service).getLastForegroundNotification());
    back.sender.hold = false; // the server says so
    back.listen();
    assertTrue(back.listening());
    assertTrue("keeps what was not sent", back.sender.store.has(5, 5));
    assertEquals("", RecorderService.lost);

    // Pausing is remembered, so that the microphone never comes back on by itself.
    back.pause(true);
    RecorderService.recorder = null;
    restarted(null);
    RecorderService.Recorder paused = RecorderService.recorder;
    assertTrue(paused != back && paused.paused && !paused.stopped);
    paused.sender.hold = false;
    paused.listen();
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

  private interface Check { boolean ok() throws Exception; }
  private static void soon(String what, Check check) throws Exception {
    for (int i = 0; i < 500 && !check.ok(); i++) Thread.sleep(10);
    assertTrue(what, check.ok());
  }
  // This phone has just joined. Its own threads ask the server, as on a real phone.
  private static RecorderService joined(Fake sender) {
    Shadows.shadowOf(RuntimeEnvironment.getApplication()).grantPermissions(Manifest.permission.RECORD_AUDIO);
    RecorderService.recorder = recorder(sender);
    return restarted(new Intent());
  }
  private static String notice(RecorderService service) {
    Notification notice = Shadows.shadowOf(service).getLastForegroundNotification();
    StringBuilder text = new StringBuilder(notice.extras.getString(Notification.EXTRA_TITLE) + " | " + notice.extras.getString(Notification.EXTRA_TEXT));
    for (Notification.Action action : notice.actions) text.append(" | ").append(action.title);
    return text.toString();
  }
  private static final String WAITING = "Waiting for everyone | The microphone is off. | Stop this phone",
    ON = "Recording this session | Speech becomes a transcript for your chronicle. | Pause | Stop this phone",
    PAUSED = "Recording paused | The microphone is off. | Resume | Stop this phone";

  @Test public void theMicrophoneStaysOffUntilEveryoneHasAccepted() throws Exception {
    AtomicInteger changes = new AtomicInteger();
    RecorderService.changed = changes::incrementAndGet;
    Fake sender = new Fake();
    sender.code = 0; // no connection yet
    RecorderService service = joined(sender);
    RecorderService.Recorder recorder = RecorderService.recorder;
    soon("asks the server", () -> !sender.online);
    assertEquals("Connecting… | The microphone is off. | Stop this phone", notice(service));
    assertEquals("waiting", Recorder.status().getString("state"));

    sender.more = WAIT;
    sender.code = 200;
    sender.time += 8000;
    soon("says why", () -> notice(service).equals(WAITING));
    int told = 0;
    for (int i = 0; i < 5; i++) {
      int before = sender.calls.size();
      sender.time += 2000;
      soon("asks again", () -> sender.calls.size() > before);
      if (i == 1) told = changes.get();
    }
    assertEquals("leaves the app alone meanwhile", told, changes.get());
    assertEquals("waiting", Recorder.status().getString("state"));
    assertEquals("the microphone was never on", 0, mics.size());

    int before = changes.get();
    sender.more = ""; // the last player accepts
    sender.time += 2000;
    soon("listens by itself", () -> mics.size() == 1 && recorder.listening());
    soon("says so", () -> notice(service).equals(ON));
    soon("also in the app", () -> changes.get() > before);
    assertEquals("on", Recorder.status().getString("state"));

    sender.more = WAIT; // someone withdraws
    sender.time += 8000;
    soon("stops listening", () -> !recorder.listening());
    soon("says why", () -> notice(service).equals(WAITING));
    assertEquals("waiting", Recorder.status().getString("state"));
    sender.more = "";
    sender.time += 2000;
    soon("listens again", () -> mics.size() == 2 && recorder.listening());
  }

  @Test public void aPausedPhoneStaysPausedAfterTheWait() throws Exception {
    AtomicInteger changes = new AtomicInteger();
    Fake sender = new Fake();
    RecorderService service = joined(sender);
    RecorderService.Recorder recorder = RecorderService.recorder;
    soon("listens", () -> mics.size() == 1);
    recorder.pause(true);
    RecorderService.changed = changes::incrementAndGet;
    sender.more = WAIT;
    sender.time += 8000;
    soon("Mage waits", () -> changes.get() == 1);
    assertEquals(PAUSED, notice(service));
    assertEquals("paused", Recorder.status().getString("state"));
    sender.more = "";
    sender.time += 2000;
    soon("everyone has accepted", () -> changes.get() == 2);
    assertEquals(PAUSED, notice(service));
    assertFalse(recorder.listening());
    assertEquals(1, mics.size());

    // Carrying on while Mage waits does not turn the microphone on either.
    sender.more = WAIT;
    sender.time += 8000;
    soon("Mage waits again", () -> changes.get() == 3);
    recorder.pause(false);
    assertEquals(WAITING, notice(service));
    assertEquals("waiting", Recorder.status().getString("state"));
    assertFalse(recorder.listening());
    assertEquals(1, mics.size());
    sender.more = "";
    sender.time += 2000;
    soon("listens", () -> mics.size() == 2);
  }

  @Test public void theVoiceTestWaitsAsWell() throws Exception {
    Fake sender = new Fake();
    sender.more = WAIT;
    joined(sender);
    RecorderService.Recorder recorder = RecorderService.recorder;
    recorder.teach(true);
    assertFalse(recorder.teaching);
    soon("asks the server", () -> sender.synced);
    recorder.teach(true);
    assertFalse(recorder.teaching);
    sender.more = "";
    sender.time += 2000;
    soon("listens", () -> recorder.listening());
    recorder.teach(true);
    assertTrue(recorder.teaching);
    sender.more = WAIT;
    sender.time += 8000;
    soon("someone withdraws", () -> !recorder.teaching);
  }

  // A phone in a pocket would sleep through the last answer otherwise.
  @Test public void staysAwakeWhileItWaits() throws Exception {
    Fake sender = new Fake();
    sender.more = WAIT;
    joined(sender);
    RecorderService.Recorder recorder = RecorderService.recorder;
    soon("asks the server", () -> sender.synced);
    PowerManager.WakeLock awake = ShadowPowerManager.getLatestWakeLock();
    assertTrue(awake != null && awake.isHeld());
    recorder.pause(true);
    soon("may sleep while paused", () -> !awake.isHeld());
    recorder.pause(false);
    soon("stays awake again", awake::isHeld);
    sender.more = "";
    sender.time += 2000;
    soon("listens", () -> mics.size() == 1);
    assertTrue("the microphone keeps it awake", ShadowPowerManager.getLatestWakeLock().isHeld());
    soon("which is enough", () -> !awake.isHeld());
    sender.more = WAIT;
    sender.time += 8000;
    soon("stays awake again when someone withdraws", awake::isHeld);
    recorder.discard();
    soon("may sleep when it is over", () -> !awake.isHeld());
  }

  @Test public void aRecordingThatIsOverNeverTurnsTheMicrophoneOn() throws Exception {
    Fake sender = new Fake();
    sender.status = "ended";
    joined(sender);
    RecorderService.Recorder recorder = RecorderService.recorder;
    soon("is done", () -> RecorderService.recorder == null);
    soon("does not listen", () -> !recorder.listening());
    assertFalse("and never did", "mage:recorder".equals(Shadows.shadowOf(ShadowPowerManager.getLatestWakeLock()).getTag()));
  }

  @Test public void goesOnWhenAndroidRefusesToChangeTheNotification() throws Exception {
    Fake sender = new Fake();
    sender.more = WAIT;
    joined(sender);
    RecorderService.Recorder recorder = RecorderService.recorder;
    soon("asks the server", () -> sender.synced);
    recorder.service = new RecorderService() { @Override void show() { throw new IllegalStateException("in the background"); } };
    sender.more = "";
    sender.time += 2000;
    soon("listens", () -> mics.size() == 1);
    int before = sender.calls.size();
    sender.time += 8000;
    soon("keeps reporting", () -> sender.calls.size() > before);
    recorder.pause(true);
    assertTrue(recorder.paused);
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
