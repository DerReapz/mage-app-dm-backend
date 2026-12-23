package __PACKAGE__;

import android.Manifest;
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
import android.media.MediaRecorder;
import android.media.audiofx.AutomaticGainControl;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import java.io.File;
import java.io.IOException;
import org.json.JSONObject;

// Listens during a recording that this person joined, also with the screen off.
// Android shows its notification and microphone indicator the whole time.
// Keep this file identical in the player and DM apps.
public class RecorderService extends Service {
  static final String PAUSE = "pause", STOP = "stop";
  static volatile Recorder recorder; // the one under way, or still sending
  static volatile String lost = ""; // the transcript this phone dropped out of by itself
  static volatile Runnable changed = () -> { };

  static SharedPreferences saved(Context context) { return context.getSharedPreferences("mage-recorder", MODE_PRIVATE); }
  static File folder(Context context) { return new File(context.getNoBackupFilesDir(), "speech"); }

  // Call while the app is on screen. Android refuses the microphone otherwise.
  static void begin(Context context, JSONObject job) {
    Recorder old = recorder;
    if (old != null) {
      // Rejoining the same recording keeps what this phone has not sent yet.
      if (old.transcript().equals(job.optString("transcript"))) { old.gone = true; old.stop(false); } else old.discard();
    }
    lost = "";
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

  @Override public IBinder onBind(Intent intent) { return null; }

  @Override public int onStartCommand(Intent intent, int flags, int id) {
    Recorder current = recorder;
    String action = intent == null ? null : intent.getAction();
    if (current != null && PAUSE.equals(action)) current.pause(!current.paused);
    if (current != null && STOP.equals(action)) current.stop(false);
    if (action == null) {
      boolean shown = false;
      try { show(); shown = true; } catch (Exception e) { /* Android refused the microphone */ }
      if (current != null && !current.stopped) {
        current.service = this;
        if (shown) current.listen(); else current.stop(true);
        current.send();
      }
    }
    if (recorder == null || recorder.stopped) quit();
    return START_NOT_STICKY;
  }

  void quit() {
    if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE); else stopForeground(true);
    stopSelf();
  }

  @Override public void onDestroy() {
    Recorder current = recorder;
    if (current != null && current.service == this) { current.service = null; current.stop(true); }
    super.onDestroy();
  }

  private PendingIntent action(String action) {
    return PendingIntent.getService(this, action.hashCode(), new Intent(this, RecorderService.class).setAction(action),
      PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
  }

  @SuppressWarnings("deprecation")
  void show() {
    Recorder current = recorder;
    boolean paused = current != null && current.paused;
    if (Build.VERSION.SDK_INT >= 26) getSystemService(NotificationManager.class).createNotificationChannel(
      new NotificationChannel("recording", "Session recording", NotificationManager.IMPORTANCE_LOW));
    Notification.Builder builder = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, "recording") : new Notification.Builder(this);
    builder.setSmallIcon(android.R.drawable.ic_btn_speak_now).setOngoing(true).setShowWhen(false)
      .setContentTitle(paused ? "Recording paused" : "Recording this session")
      .setContentText(paused ? "The microphone is off." : "Speech becomes a transcript for your chronicle.")
      .setContentIntent(PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class),
        Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0))
      .addAction(new Notification.Action.Builder(0, paused ? "Resume" : "Pause", action(PAUSE)).build())
      .addAction(new Notification.Action.Builder(0, "Stop", action(STOP)).build());
    if (Build.VERSION.SDK_INT >= 30) startForeground(7, builder.build(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
    else startForeground(7, builder.build());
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

    Recorder(Context context, SpeechSender sender) { this.context = context; this.sender = sender; }

    String transcript() { return sender.job.optString("transcript"); }

    synchronized void listen() {
      if (listener != null || stopped || paused) return;
      listener = new Thread(this::hear, "mage-listen");
      listener.start();
    }

    void pause(boolean value) {
      if (stopped || paused == value) return;
      paused = value;
      teaching = false;
      sender.state(value ? "paused" : "on");
      if (!value) listen();
      if (service != null) service.show();
      changed.run();
    }

    void teach(boolean on) {
      if (stopped || paused) return;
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

    // Ends at once and deletes everything held on the phone.
    void discard() {
      gone = true;
      stop(false);
      sender.store.clear();
      saved(context).edit().clear().commit();
      if (recorder == this) recorder = null;
      changed.run();
    }

    @SuppressWarnings("MissingPermission")
    private void hear() {
      AudioRecord mic = null;
      AutomaticGainControl gain = null;
      PowerManager.WakeLock awake = ((PowerManager) context.getSystemService(POWER_SERVICE))
        .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "mage:recorder");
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
        stop(true);
      } finally {
        if (gain != null) gain.release();
        if (mic != null) mic.release();
        if (awake.isHeld()) awake.release();
        level = -96;
        synchronized (this) { listener = null; }
        listen(); // resumed while this was closing
      }
    }

    synchronized void send() {
      if (sending) return;
      sending = true;
      Thread reports = new Thread(() -> {
        while (!gone && !sender.finished) {
          boolean before = sender.online, over = sender.ended;
          try { sender.tick(); }
          catch (SpeechSender.Refused e) { refused(); }
          catch (Exception e) { sender.online = false; }
          if (sender.ended) stop(false);
          if (before != sender.online || over != sender.ended) changed.run();
          pause();
        }
        if (!gone) discard();
      }, "mage-report");
      Thread uploads = new Thread(() -> {
        while (!gone && !sender.finished) {
          String before = sender.problem;
          try { sender.upload(); }
          catch (SpeechSender.Refused e) { refused(); }
          catch (Exception e) { /* tried again later */ }
          if (!before.equals(sender.problem)) changed.run();
          pause();
        }
      }, "mage-send");
      reports.start();
      uploads.start();
    }

    // This person left the chronicle, or joined with another phone.
    private void refused() { stop(true); discard(); }

    private static void pause() { try { Thread.sleep(500); } catch (InterruptedException e) { /* carry on */ } }
  }

  // Cuts the microphone's sound into quarter seconds of the server's clock.
  static class Listener {
    private final Recorder to;
    private final SpeechMeter meter = new SpeechMeter();
    private final short[][] sound = new short[5][];
    private final SpeechMeter[] measured = new SpeechMeter[5];
    private final boolean[] own = new boolean[5];
    private long next = -1, late = Long.MAX_VALUE;
    private int checked;

    Listener(Recorder to) { this.to = to; }

    void run(AudioRecord mic) throws Exception {
      while (!to.stopped && !to.paused) {
        short[] pcm = new short[SpeechMeter.FRAME];
        for (int at = 0; at < pcm.length;) {
          int n = mic.read(pcm, at, pcm.length - at);
          if (n <= 0) throw new IllegalStateException("microphone");
          at += n;
        }
        frame(pcm, to.sender.now());
      }
    }

    // `end` is the server's time as the last sample arrived.
    void frame(short[] pcm, long end) throws Exception {
      if (!to.sender.synced) return;
      if (next < 0) next = end / 250 - 1;
      // The microphone's clock drifts, and the server's time becomes better known.
      late = Math.min(late, end - (next + 1) * 250);
      if (++checked == 40 || late < -250) {
        if (late > 500 || late < -250) next = Math.max(to.sender.closedFrame() + 3, end / 250 - 1);
        checked = 0;
        late = Long.MAX_VALUE;
      }
      meter.measure(pcm);
      to.level = meter.level;
      to.silent = meter.level <= -95 ? to.silent + 1 : 0;
      if (to.teaching) {
        if (meter.loud) to.taught++;
        if (++to.lesson > 240) { to.teach(false); changed.run(); } // forgotten after a minute
      }
      // Half a second on both sides of speech is kept as well.
      for (int i = 0; i < 4; i++) { sound[i] = sound[i + 1]; measured[i] = measured[i + 1]; own[i] = own[i + 1]; }
      sound[4] = pcm; own[4] = to.teaching; measured[4] = meter.copy();
      long middle = next++ - 2;
      if (sound[2] == null) return;
      boolean loud = false;
      for (SpeechMeter m : measured) loud |= m != null && m.loud;
      if (loud) try { to.sender.store.put(middle, sound[2]); }
      catch (IOException e) { to.sender.problem = "space"; }
      to.sender.add(middle, measured[2], loud, own[2]);
    }
  }
}
