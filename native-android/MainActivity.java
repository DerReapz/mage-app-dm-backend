package __PACKAGE__;

import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

// Replaces the generated activity. See scripts/apk-release.mjs.
public class MainActivity extends BridgeActivity {
  private final Handler timer = new Handler(Looper.getMainLooper());
  private boolean repairing;

  @Override
  public void onCreate(Bundle state) {
    repairing = RecoveryActivity.needed(this);
    if (repairing) {
      super.onCreate(null);
      startActivity(new Intent(this, RecoveryActivity.class));
      finish();
      return;
    }
    RecoveryActivity.watch(this, timer);
    registerPlugin(AppUpdates.class);
    registerPlugin(Recorder.class);
    super.onCreate(state);
  }

  @Override protected void load() { if (!repairing) super.load(); }

  // Android may end the page's own process to make room. Unless this says that it
  // was dealt with, Android closes the whole app, and a recording with it. In the
  // background the page waits until someone looks at it again.
  private boolean visible, pageGone;

  @Override public void onStart() {
    super.onStart();
    visible = true;
    Bridge bridge = getBridge();
    if (pageGone) recreate();
    else if (bridge != null && bridge.getWebView() != null) bridge.getWebView().setWebViewClient(new BridgeWebViewClient(bridge) {
      @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
        pageGone = true;
        if (visible) recreate();
        return true;
      }
    });
  }

  @Override public void onStop() {
    visible = false;
    super.onStop();
  }

  @Override public void onDestroy() {
    timer.removeCallbacksAndMessages(null);
    super.onDestroy();
  }
}
