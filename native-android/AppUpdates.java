package __PACKAGE__;

import android.content.Intent;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONObject;

// The interface's way to update the app or go back a version. See ApkFeed.
// Keep this file identical in the player and DM apps.
@CapacitorPlugin(name = "AppUpdates")
public class AppUpdates extends Plugin {
  private final AtomicBoolean busy = new AtomicBoolean();

  protected ApkFeed feed() { return new ApkFeed(getContext()); }

  // The interface calls this once it is on screen, so this start worked.
  @PluginMethod
  public void ready(PluginCall call) {
    RecoveryActivity.started(getContext());
    try {
      int code = feed().installed();
      call.resolve(new JSObject().put("version", code).put("bundled", code)
        .put("channel", ApkFeed.settings(getContext()).getString("channel")));
    } catch (Exception e) { call.reject("This build cannot update itself.", e); }
  }

  @PluginMethod
  public void check(PluginCall call) {
    getBridge().execute(() -> {
      try {
        ApkFeed feed = feed();
        JSONObject live = feed.live(), release = feed.newer(live), previous = feed.previous(live);
        JSObject result = new JSObject();
        if (release != null) result.put("available", String.valueOf(release.getInt("code")))
          .put("name", release.getString("version")).put("required", feed.required(live));
        if (previous != null) result.put("previous", previous.getString("version"));
        call.resolve(result);
      } catch (Exception e) { call.reject("Could not check for updates. Try again later.", e); }
    });
  }

  // Installs the live release, or with { previous: true } the version before it.
  @PluginMethod
  public void install(PluginCall call) {
    if (!busy.compareAndSet(false, true)) { call.reject("The update is already downloading."); return; }
    getBridge().execute(() -> {
      try {
        ApkFeed feed = feed();
        JSONObject live = feed.live();
        feed.install(Boolean.TRUE.equals(call.getBoolean("previous", false)) ? feed.previous(live) : feed.newer(live), getActivity());
        call.resolve();
      } catch (Exception e) {
        call.reject("Could not download and verify the update. Try again later.", e);
      } finally { busy.set(false); }
    });
  }

  // For the interface's own crash screens.
  @PluginMethod
  public void recover(PluginCall call) {
    getActivity().startActivity(new Intent(getContext(), RecoveryActivity.class));
    call.resolve();
  }
}
