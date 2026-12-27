package __PACKAGE__;

import android.Manifest;
import android.annotation.TargetApi;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.AudioTimestamp;
import android.media.MediaRecorder;
import android.media.audiofx.AutomaticGainControl;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;
import java.io.File;
import java.io.IOException;
import java.util.TreeMap;
import org.json.JSONException;
import org.json.JSONObject;

// Listens during a recording that this person joined, also with the screen off, but
// only while the server says that everyone at the table has accepted. Android shows
// its notification the whole time, and its microphone indicator while it listens.
// Keep this file identical in the player and DM apps.
public class RecorderService extends Service {
  static final String PAUSE = "pause", STOP = "stop";
  private static final int RECORDING = 7, STOPPED = 8; // notifications
  static volatile Recorder recorder; // the one under way, or still sending
  static volatile String lost = ""; // the transcript this phone dropped out of by itself
  static volatile Runnable changed = () -> { };

  static SharedPreferences saved(Context context) { return context.getSharedPreferences("mage-recorder", MODE_PRIVATE); }
  private static NotificationManager notices(Context context) { return (NotificationManager) context.getSystemService(NOTIFICATION_SERVICE); }
  static File folder(Context context) { return new File(context.getNoBackupFilesDir(), "speech"); }

  // Call while the app is on screen. Android refuses the microphone otherwise.
  static void begin(Context context, JSONObject job) {
    Recorder old = recorder;
    if (old != null) {
      // Rejoining the same recording keeps what this phone has not sent yet.
      if (old.transcript().equals(job.optString("transcript"))) { old.gone = true; old.stop(false); } else old.discard();
    }
    lost = "";
    notices(context).cancel(STOPPED);
    saved(context).edit().clear().putString("job", job.toString()).putLong("at", System.currentTimeMillis()).commit();
    Recorder next = recorder = new Recorder(context.getApplicationContext(), new SpeechSender(job, folder(context)));
    Intent intent = new Intent(context, RecorderService.class);
    try {
      if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent); else context.startService(intent);
    } catch (RuntimeException e) { next.discard(); throw e; }
  }

  // Sends what an earlier run of the app could not, without the microphone.
  static void resume(Context context) {
    if (recorder != null) return;
    String job = saved(context).getString("job", null);
    if (job == null) return;
    try {
      SpeechSender sender = new SpeechSender(new JSONObject(job), folder(context));
      Recorder next = new Recorder(context.getApplicationContext(), sender);
      if (System.currentTimeMillis() - saved(context).getLong("at", 0) > 36 * 3600000L) { next.discard(); return; }
      recorder = next;
      next.stop(!saved(context).getBoolean("over", false));
      next.send();
    } catch (Exception e) { saved(context).edit().clear().commit(); }
  }

  // Android ended the app during a recording, to make room or to restart its own
  // services, and now starts this one again. It keeps its right to the microphone.
  private boolean back() {
    SharedPreferences saved = saved(this);
    String job = saved.getString("job", null);
    if (recorder != null || job == null || saved.getBoolean("over", false)) return false;
    try {
      Recorder next = new Recorder(getApplicationContext(), new SpeechSender(new JSONObject(job), folder(this)));
      if (saved.getBoolean("paused", false)) next.pause(true);
      recorder = next;
      return true;
    } catch (JSONException e) { return false; }
  }

  @Override public IBinder onBind(Intent intent) { return null; }

  @Override public int onStartCommand(Intent intent, int flags, int id) {
    boolean back = back();
    Recorder current = recorder;
    String action = intent == null ? null : intent.getAction();
    if (current != null && PAUSE.equals(action)) current.pause(!current.paused);
    if (current != null && STOP.equals(action)) current.stop(false);
    if (action == null || back) {
      boolean shown = false;
      try { show(); shown = true; } catch (Exception e) { /* Android refused the microphone */ }
      if (current != null) {
        if (!current.stopped) {
          current.service = this;
          if (shown) current.listen(); else current.cut();
        }
        current.send();
      }
    }
    if (recorder == null || recorder.stopped) quit();
    return START_STICKY;
  }

  void quit() {
    if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE); else stopForeground(true);
    stopSelf();
  }

  @Override public void onDestroy() {
    Recorder current = recorder;
    if (current != null && current.service == this) { current.service = null; current.cut(); }
    super.onDestroy();
  }

  private PendingIntent action(String action) {
    return PendingIntent.getService(this, action.hashCode(), new Intent(this, RecorderService.class).setAction(action),
      PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
  }

  @SuppressWarnings("deprecation")
  private static Notification.Builder notice(Context context, String channel, String name, int importance) {
    Notification.Builder builder = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(context, channel) : new Notification.Builder(context);
    if (Build.VERSION.SDK_INT >= 26) notices(context).createNotificationChannel(new NotificationChannel(channel, name, importance));
    else if (importance == NotificationManager.IMPORTANCE_HIGH) builder.setPriority(Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_ALL);
    return builder.setSmallIcon(android.R.drawable.ic_btn_speak_now)
      .setContentIntent(PendingIntent.getActivity(context, 0, new Intent(context, MainActivity.class),
        Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
  }

  void show() {
    Recorder current = recorder;
    boolean paused = current != null && current.paused, waiting = current != null && current.sender.hold;
    Notification.Builder notice = notice(this, "recording", "Session recording", NotificationManager.IMPORTANCE_LOW).setOngoing(true).setShowWhen(false)
      .setContentTitle(paused ? "Recording paused" : !waiting ? "Recording this session" : current.sender.synced ? "Waiting for everyone" : "Connecting…")
      .setContentText(paused || waiting ? "The microphone is off." : "Speech becomes a transcript for your chronicle.");
    if (paused || !waiting) notice.addAction(new Notification.Action.Builder(0, paused ? "Resume" : "Pause", action(PAUSE)).build());
    notice.addAction(new Notification.Action.Builder(0, "Stop this phone", action(STOP)).build()); // the others go on
    if (Build.VERSION.SDK_INT >= 30) startForeground(RECORDING, notice.build(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
    else startForeground(RECORDING, notice.build());
  }

  // One recording on this phone, from joining until everything is sent.
  static class Recorder {
    final Context context;
    final SpeechSender sender;
    volatile RecorderService service;
    volatile boolean paused, stopped, teaching, gone;
    volatile int taught, lesson, silent;
    volatile float level = -96;
    private Thread listener;
    private boolean sending;
    private volatile int failures; // of the microphone, in a row

    Recorder(Context context, SpeechSender sender) { this.context = context; this.sender = sender; }

    String transcript() { return sender.job.optString("transcript"); }
    boolean listening() { return listener != null; }

    // Does nothing while Mage waits. The next report that says otherwise calls this again.
    synchronized void listen() {
      if (listener != null || stopped || paused || sender.hold) return;
      listener = new Thread(this::hear, "mage-listen");
      listener.start();
    }

    void pause(boolean value) {
      if (stopped || paused == value) return;
      paused = value;
      saved(context).edit().putBoolean("paused", value).commit();
      teaching = false;
      sender.state(value ? "paused" : "on");
      if (!value) listen();
      show();
      changed.run();
    }

    // Recording is what counts, should Android refuse to change the notification of an
    // app in the background.
    private void show() {
      RecorderService on = service;
      try { if (on != null) on.show(); } catch (RuntimeException e) { /* it keeps the old text */ }
    }

    void teach(boolean on) {
      if (stopped || paused || sender.hold) return;
      if (on) taught = lesson = 0;
      teaching = on;
    }

    // Stops listening and sends the rest. `alone` when nobody asked for it.
    void stop(boolean alone) {
      if (stopped) return;
      stopped = true;
      teaching = false;
      if (alone) lost = transcript(); else saved(context).edit().putBoolean("over", true).commit();
      sender.state("left");
      if (service != null) service.quit();
      changed.run();
    }

    // Nobody would notice that a phone with its screen off stopped by itself.
    void cut() {
      if (stopped) return;
      stop(true);
      notices(context).notify(STOPPED,
        notice(context, "stopped", "Recording stopped by itself", NotificationManager.IMPORTANCE_HIGH).setAutoCancel(true)
          .setContentTitle("Mage stopped listening").setContentText("Your speech is not being written down. Tap to carry on.").build());
    }

    // Ends at once and deletes everything held on the phone.
    void discard() {
      gone = true;
      stop(false);
      sender.store.clear();
      saved(context).edit().clear().commit();
      if (recorder == this) recorder = null;
      changed.run();
    }

    private PowerManager.WakeLock wakeLock(String name) {
      return ((PowerManager) context.getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, name);
    }

    @SuppressWarnings("MissingPermission")
    private void hear() {
      AudioRecord mic = null;
      AutomaticGainControl gain = null;
      PowerManager.WakeLock awake = wakeLock("mage:recorder");
      try {
        awake.acquire(13 * 3600000L);
        if (context.checkCallingOrSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED)
          throw new SecurityException("microphone");
        int size = Math.max(AudioRecord.getMinBufferSize(SpeechMeter.RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT),
          SpeechMeter.FRAME * 2 * 4);
        // This source leaves the volume alone, so that phones can be compared.
        mic = new AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, SpeechMeter.RATE,
          AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, size);
        if (AutomaticGainControl.isAvailable() && (gain = AutomaticGainControl.create(mic.getAudioSessionId())) != null) gain.setEnabled(false);
        mic.startRecording();
        if (mic.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) throw new IllegalStateException("microphone");
        new Listener(this).run(mic);
      } catch (Exception e) {
        if (++failures > 5) cut();
      } finally {
        if (gain != null) gain.release();
        if (mic != null) mic.release();
        if (failures > 0 && !stopped) SystemClock.sleep(2000); // Android's sound service may be restarting
        if (awake.isHeld()) awake.release();
        level = -96;
        synchronized (this) { listener = null; }
        listen(); // tries again, or was resumed while this was closing
      }
    }

    synchronized void send() {
      if (sending) return;
      sending = true;
      Thread reports = new Thread(() -> {
        PowerManager.WakeLock awake = wakeLock("mage:waiting");
        awake.setReferenceCounted(false);
        while (!gone && !sender.finished) {
          // A phone in a pocket would sleep through the last answer.
          if (!sender.hold || stopped || paused) awake.release(); else if (!awake.isHeld()) awake.acquire(13 * 3600000L);
          boolean before = sender.online, over = sender.ended, held = sender.hold, known = sender.synced;
          try { sender.tick(); }
          catch (SpeechSender.Refused e) { refused(); }
          catch (Exception e) { sender.online = false; }
          if (sender.ended) stop(false);
          boolean waited = held != sender.hold || known != sender.synced;
          if (waited) { teaching = false; listen(); show(); }
          if (waited || before != sender.online || over != sender.ended) changed.run();
          sender.rest();
        }
        awake.release();
        if (!gone) discard();
      }, "mage-report");
      Thread uploads = new Thread(() -> {
        while (!gone && !sender.finished) {
          String before = sender.problem;
          try { sender.upload(); }
          catch (SpeechSender.Refused e) { refused(); }
          catch (Exception e) { /* tried again later */ }
          if (!before.equals(sender.problem)) changed.run();
          sender.rest();
        }
      }, "mage-send");
      reports.start();
      uploads.start();
    }

    // This person left the chronicle, or joined with another phone.
    private void refused() { stop(true); discard(); }
  }

  // Cuts the microphone's sound into quarter seconds, at the same moments on every
  // phone. A tenth of a second apart does no harm, but with a quarter of a second
  // one word in nine ends up under two names.
  static class Listener {
    private static final int MS = SpeechMeter.RATE / 1000; // samples
    private final Recorder to;
    private final SpeechMeter meter = new SpeechMeter();
    private final SpeechVoice voice = new SpeechVoice();
    private final TreeMap<Long, short[]> quiet = new TreeMap<>(); // the last two quarter seconds, unless they are kept
    private int since = 2; // quarter seconds since the last loud one
    private short[] frame = new short[SpeechMeter.FRAME]; // being filled
    private int filled, skip; // samples it already has, and samples to drop first
    private long next = -1, late = Long.MAX_VALUE;
    private int checked;

    Listener(Recorder to) { this.to = to; }

    void run(AudioRecord mic) throws Exception {
      long heard = 0, delay = 40; // milliseconds until sound gets here, unless Android knows better
      boolean known = false;
      for (int reads = 0; !to.stopped && !to.paused && !to.sender.hold; reads++) {
        short[] pcm = new short[wanted()];
        for (int at = 0; at < pcm.length;) {
          int n = mic.read(pcm, at, pcm.length - at);
          if (n <= 0) throw new IllegalStateException("microphone");
          at += n;
        }
        to.failures = 0;
        heard += pcm.length;
        long age = reads < 12 && Build.VERSION.SDK_INT >= 24 ? age(mic, heard) : -1;
        if (age >= 0 && age < (known ? delay : 250)) { delay = age; known = true; }
        hear(pcm, to.sender.now() - delay);
      }
    }

    // How many milliseconds ago the last of these samples was in the air.
    @TargetApi(24)
    private static long age(AudioRecord mic, long heard) {
      AudioTimestamp known = new AudioTimestamp();
      if (mic.getTimestamp(known, AudioTimestamp.TIMEBASE_MONOTONIC) != AudioRecord.SUCCESS) return -1;
      return (System.nanoTime() - known.nanoTime) / 1000000 - (heard - known.framePosition) / MS;
    }

    // Samples up to the end of this quarter second.
    int wanted() { return skip + frame.length - filled; }

    // `now` is the server's time at the last of these samples.
    void hear(short[] pcm, long now) throws Exception {
      if (!to.sender.synced) return;
      if (next < 0) { // starts with the first quarter second it heard from the beginning
        next = Math.max(to.sender.closedFrame() + 1, (now - 1) / 250);
        filled = Math.max(0, (int) (now - next * 250) * MS);
        skip = Math.max(0, (int) (next * 250 - now) * MS);
        System.arraycopy(pcm, pcm.length - filled, frame, 0, filled);
        if (filled < frame.length) return;
      }
      short[] full = frame;
      System.arraycopy(pcm, skip, full, filled, full.length - filled);
      frame = new short[full.length];
      filled = skip = 0;
      late = Math.min(late, now - (next + 1) * 250);
      measure(full);
      // The microphone's clock drifts, and the server's time becomes better known.
      if (++checked < 12) return;
      if (late > 60) { // some sound was lost
        long lost = (late + 249) / 250;
        next += lost;
        skip = (int) (lost * 250 - late) * MS;
      } else if (late > 20) { // hears the end of it twice
        filled = (int) late * MS;
        System.arraycopy(full, full.length - filled, frame, 0, filled);
      } else if (late < -20) skip = (int) Math.min(-late, 1000) * MS;
      checked = 0;
      late = Long.MAX_VALUE;
    }

    private void measure(short[] pcm) {
      meter.measure(pcm);
      to.level = meter.level;
      to.silent = meter.level <= -95 ? to.silent + 1 : 0;
      if (to.teaching) {
        if (meter.loud) to.taught++;
        if (++to.lesson > 240) { to.teach(false); changed.run(); } // forgotten after a minute
      }
      // Half a second on both sides of speech is kept as well.
      since = meter.loud ? 0 : since + 1;
      boolean near = since <= 2;
      quiet.put(next, pcm);
      try {
        if (near) for (; !quiet.isEmpty(); quiet.pollFirstEntry()) to.sender.store.put(quiet.firstKey(), quiet.firstEntry().getValue());
      } catch (IOException e) { to.sender.problem = "space"; }
      if (quiet.size() > 2) quiet.pollFirstEntry();
      to.sender.add(next++, meter, voice.describe(pcm), near, to.teaching);
    }
  }
}
