package __PACKAGE__;

import com.getcapacitor.BridgeActivity;

// Replaces the generated activity. See scripts/apk-release.mjs.
public class MainActivity extends BridgeActivity {
  @Override
  public void onCreate(android.os.Bundle state) {
    registerPlugin(AppUpdates.class);
    super.onCreate(state);
  }
}
