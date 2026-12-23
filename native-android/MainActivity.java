package __PACKAGE__;

import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.BridgeActivity;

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

  @Override public void onDestroy() {
    timer.removeCallbacksAndMessages(null);
    super.onDestroy();
  }
}
