package __PACKAGE__;

import android.Manifest;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONObject;

// The interface's way to record a session. See RecorderService.
// Keep this file identical in the player and DM apps.
@CapacitorPlugin(name = "Recorder", permissions = {
  @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO }),
  @Permission(alias = "notifications", strings = { "android.permission.POST_NOTIFICATIONS" }),
})
public class Recorder extends Plugin {
  private final Runnable tell = () -> notifyListeners("change", status());

  @Override public void load() {
    RecorderService.changed = tell;
    getBridge().execute(() -> RecorderService.resume(getContext()));
  }

  @Override protected void handleOnDestroy() { if (RecorderService.changed == tell) RecorderService.changed = () -> { }; }

  static JSObject status() {
    RecorderService.Recorder now = RecorderService.recorder;
    JSObject status = new JSObject().put("state", "off").put("lost", RecorderService.lost);
    if (now == null) return status;
    return status.put("state", now.stopped ? "sending" : now.paused ? "paused" : now.sender.hold ? "waiting" : "on").put("transcript", now.transcript())
      .put("teaching", now.teaching).put("taught", now.taught).put("level", Math.round(now.level)).put("silent", now.silent > 40)
      .put("waiting", now.sender.waiting()).put("online", now.sender.online).put("problem", now.sender.problem);
  }

  @PluginMethod public void status(PluginCall call) { call.resolve(status()); }

  // Asks for the microphone. Resolves { microphone: "granted" | "denied" | "blocked" }.
  @PluginMethod public void allow(PluginCall call) {
    if (getPermissionState("microphone") == PermissionState.GRANTED) { notices(call); return; }
    requestPermissionForAlias("microphone", call, "microphoneAnswer");
  }

  @PermissionCallback private void microphoneAnswer(PluginCall call) {
    PermissionState state = getPermissionState("microphone");
    if (state == PermissionState.GRANTED) notices(call);
    else call.resolve(new JSObject().put("microphone", state == PermissionState.DENIED ? "blocked" : "denied"));
  }

  // Recording works without notifications, but then has no Pause button outside the app.
  private void notices(PluginCall call) {
    if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") == PermissionState.PROMPT)
      requestPermissionForAlias("notifications", call, "noticesAnswer");
    else noticesAnswer(call);
  }

  @PermissionCallback private void noticesAnswer(PluginCall call) { call.resolve(new JSObject().put("microphone", "granted")); }

  // { url, key, pass, transcript }
  @PluginMethod public void start(PluginCall call) {
    if (getPermissionState("microphone") != PermissionState.GRANTED) { call.reject("Mage may not use the microphone."); return; }
    String url = call.getString("url", ""), key = call.getString("key"), pass = call.getString("pass"), transcript = call.getString("transcript");
    if (!url.matches("https://[a-z0-9]+\\.supabase\\.co") || key == null || pass == null || transcript == null) { call.reject("Incomplete recording details."); return; }
    try {
      RecorderService.begin(getContext(), new JSONObject().put("url", url).put("key", key).put("pass", pass).put("transcript", transcript));
      call.resolve(status());
    } catch (Exception e) { call.reject("Android did not allow recording. Open the app and try again.", e); }
  }

  @PluginMethod public void pause(PluginCall call) {
    RecorderService.Recorder now = RecorderService.recorder;
    if (now != null) now.pause(Boolean.TRUE.equals(call.getBoolean("paused", true)));
    call.resolve(status());
  }

  @PluginMethod public void teach(PluginCall call) {
    RecorderService.Recorder now = RecorderService.recorder;
    boolean on = Boolean.TRUE.equals(call.getBoolean("on", true));
    if (now != null) now.teach(on);
    call.resolve(status());
  }

  // Stops listening and sends what is left. With { discard: true } deletes it instead.
  @PluginMethod public void stop(PluginCall call) {
    RecorderService.Recorder now = RecorderService.recorder;
    if (now != null) { if (Boolean.TRUE.equals(call.getBoolean("discard", false))) now.discard(); else now.stop(false); }
    call.resolve(status());
  }
}
