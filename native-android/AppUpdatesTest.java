package __PACKAGE__;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.content.Intent;
import android.content.pm.PackageInfo;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.InputStream;
import java.math.BigInteger;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.Shadows;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowWebView;

// Keep this file identical in the player and DM apps.
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 33)
public class AppUpdatesTest {
  private static class Call extends PluginCall {
    volatile JSObject data;
    volatile String error;
    Call() { super(null, "AppUpdates", "call-1", "check", new JSObject()); }
    @Override public void resolve() { data = new JSObject(); }
    @Override public void resolve(JSObject value) { data = value; }
    @Override public void reject(String message, String code, Exception e, JSObject value) { error = String.valueOf(e == null ? message : e.getMessage()); }
    Call await() throws Exception {
      for (int i = 0; i < 500 && data == null && error == null; i++) Thread.sleep(10);
      return this;
    }
  }

  private static final Map<String, byte[]> files = new HashMap<>();

  private static class Feed extends ApkFeed {
    Feed(android.content.Context context) { super(context); }
    @Override protected InputStream open(String file) {
      return files.containsKey(file) ? new ByteArrayInputStream(files.get(file)) : null;
    }
  }

  private static class Updates extends AppUpdates {
    @Override protected ApkFeed feed() { return new Feed(getContext()); }
  }

  public static class Recovery extends RecoveryActivity {
    @Override protected ApkFeed feed() { return new Feed(this); }
  }

  private MainActivity app;
  private Updates updates;
  private JSONObject release;
  private int installed;

  @Before public void setUp() throws Exception {
    PackageInfo web = new PackageInfo();
    web.packageName = "com.google.android.webview";
    web.versionName = "120.0.0.0";
    ShadowWebView.setCurrentWebViewPackage(web);
    // FileProvider remembers folders, and every test gets a new one.
    java.lang.reflect.Field folders = androidx.core.content.FileProvider.class.getDeclaredField("sCache");
    folders.setAccessible(true);
    ((Map<?, ?>) folders.get(null)).clear();
    app = Robolectric.buildActivity(MainActivity.class).setup().get();
    assertNotNull("the app registers the plugin", app.getBridge().getPlugin("AppUpdates"));
    files.clear();
    updates = new Updates();
    updates.setBridge(app.getBridge());
    installed = app.getPackageManager().getPackageInfo(app.getPackageName(), 0).versionCode;
    byte[] apk = "a newer app".getBytes();
    files.put("Mage-9.apk", apk);
    release = new JSONObject().put("channel", ApkFeed.settings(app).getString("channel"))
      .put("code", installed + 1).put("version", "9.0.0").put("file", "Mage-9.apk")
      .put("sha256", String.format("%064x", new BigInteger(1, MessageDigest.getInstance("SHA-256").digest(apk))));
    archive(app.getPackageName(), installed + 1);
  }

  private File target() { return new File(app.getCacheDir(), "updates/update.apk"); }

  private void archive(String name, int code) {
    PackageInfo info = new PackageInfo();
    info.packageName = name;
    info.versionCode = code;
    Shadows.shadowOf(app.getPackageManager()).setPackageArchiveInfo(target().getPath(), info);
  }

  private Call check() throws Exception {
    files.put("apk.json", release.toString().getBytes());
    Call call = new Call();
    updates.check(call);
    return call.await();
  }

  private Call install() throws Exception {
    files.put("apk.json", release.toString().getBytes());
    Call call = new Call();
    updates.install(call);
    return call.await();
  }

  private void refused(String reason) throws Exception {
    assertEquals(reason, install().error);
    assertNull("nothing reaches the installer", Shadows.shadowOf(app).getNextStartedActivity());
    assertFalse("the download is removed", target().exists());
  }

  @Test public void offersOnlyANewerApp() throws Exception {
    Call call = check();
    assertEquals(String.valueOf(installed + 1), call.data.getString("available"));
    assertEquals("9.0.0", call.data.getString("name"));
    release.put("code", installed);
    assertFalse(check().data.has("available"));
  }

  @Test public void nothingPublishedIsNotAnError() throws Exception {
    Call call = new Call();
    updates.check(call);
    assertEquals(0, call.await().data.length());
  }

  @Test public void handsAVerifiedAppToAndroid() throws Exception {
    assertNull(install().error);
    Intent intent = Shadows.shadowOf(app).getNextStartedActivity();
    assertEquals(Intent.ACTION_VIEW, intent.getAction());
    assertEquals("application/vnd.android.package-archive", intent.getType());
    assertEquals("content", intent.getData().getScheme());
    assertTrue((intent.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION) != 0);
    assertTrue(target().exists());
  }

  @Test public void refusesADamagedDownload() throws Exception {
    files.put("Mage-9.apk", "a newer ap".getBytes());
    refused("Checksum mismatch");
  }

  @Test public void refusesAnotherApp() throws Exception {
    archive("com.example.other", installed + 1);
    refused("Wrong app or version");
  }

  @Test public void refusesAnotherChannelAndUnsafeNames() throws Exception {
    release.put("file", "../Mage-9.apk");
    refused("Invalid update name");
    release.put("channel", "elsewhere");
    refused("Wrong channel");
  }

  @Test public void aFailedDownloadCanBeRetried() throws Exception {
    byte[] apk = files.put("Mage-9.apk", new byte[0]);
    refused("Checksum mismatch");
    files.put("Mage-9.apk", apk);
    assertNull(install().error);
  }

  private void addRecovery() throws Exception {
    release.put("code", installed).put("recovery", new JSONObject().put("code", installed + 1)
      .put("version", "8.0.0").put("file", "Mage-9.apk").put("sha256", release.getString("sha256")));
  }

  @Test public void aMassRollbackIsRequiredOnlyOnOlderApps() throws Exception {
    assertFalse(check().data.getBoolean("required"));
    release.put("minimum", installed + 1);
    assertTrue(check().data.getBoolean("required"));
    release.put("minimum", installed);
    assertFalse(check().data.getBoolean("required"));
  }

  @Test public void restoresThePreviousVersionWithItsOwnInterface() throws Exception {
    addRecovery();
    String shell = ApkFeed.settings(app).getString("channel").replace("-apk", "-v1");
    android.content.SharedPreferences web = app.getSharedPreferences(shell, 0);
    web.edit().putLong("active", 99).commit();
    Call call = check();
    assertEquals("8.0.0", call.data.getString("previous"));
    assertFalse(call.data.has("available"));
    call = new Call();
    call.getData().put("previous", true);
    updates.install(call);
    assertNull(call.await().error);
    assertNotNull(Shadows.shadowOf(app).getNextStartedActivity());
    assertFalse(web.contains("active"));
  }

  @Test public void aRestoredAppIsNotOfferedTheBadReleaseAgain() throws Exception {
    addRecovery();
    release.put("code", installed - 1);
    release.getJSONObject("recovery").put("code", installed);
    assertEquals(0, check().data.length());
  }

  @Test public void twoFailedStartsOpenRecovery() throws Exception {
    assertFalse("the second start still tries", RecoveryActivity.needed(app));
    MainActivity third = Robolectric.buildActivity(MainActivity.class).create().get();
    assertTrue(third.isFinishing());
    assertNull("the interface is not loaded", third.getBridge());
    assertEquals(RecoveryActivity.class.getName(),
      Shadows.shadowOf(third).getNextStartedActivity().getComponent().getClassName());
  }

  @Test public void aWorkingStartClearsEarlierFailures() throws Exception {
    Call call = new Call();
    updates.ready(call);
    assertNotNull(call.await().data);
    for (int i = 0; i < 2; i++) assertFalse(RecoveryActivity.needed(app));
    assertTrue(RecoveryActivity.needed(app));
  }

  @Test public void aNewVersionStartsCountingAgain() {
    RecoveryActivity.needed(app);
    PackageInfo info = Shadows.shadowOf(app.getPackageManager()).getInternalMutablePackageInfo(app.getPackageName());
    info.versionCode = installed + 1;
    try { assertFalse(RecoveryActivity.needed(app)); } finally { info.versionCode = installed; }
  }

  private android.widget.Button button(Recovery screen, String label) throws Exception {
    for (int i = 0; i < 300; i++) {
      Shadows.shadowOf(android.os.Looper.getMainLooper()).idle();
      java.util.ArrayList<android.view.View> found = new java.util.ArrayList<>();
      screen.getWindow().getDecorView().findViewsWithText(found, label, android.view.View.FIND_VIEWS_WITH_TEXT);
      if (!found.isEmpty() && found.get(0).getVisibility() == android.view.View.VISIBLE) return (android.widget.Button) found.get(0);
      Thread.sleep(10);
    }
    throw new AssertionError("No button: " + label);
  }

  @Test public void recoveryScreenRestoresThePreviousVersion() throws Exception {
    addRecovery();
    Recovery screen = Robolectric.buildActivity(Recovery.class).setup().get();
    android.widget.Button again = button(screen, "Check again");
    files.put("apk.json", release.toString().getBytes());
    again.performClick();
    button(screen, "Restore previous version (8.0.0)").performClick();
    button(screen, "Open the installer again");
    assertEquals(Intent.ACTION_VIEW, Shadows.shadowOf(screen).getNextStartedActivity().getAction());
  }

  @Test public void recoveryScreenPrefersAFixedRelease() throws Exception {
    files.put("apk.json", release.toString().getBytes());
    Recovery screen = Robolectric.buildActivity(Recovery.class).setup().get();
    button(screen, "Install Mage 9.0.0");
    button(screen, "Try opening Mage again").performClick();
    assertEquals(MainActivity.class.getName(), Shadows.shadowOf(screen).getNextStartedActivity().getComponent().getClassName());
    assertFalse(RecoveryActivity.needed(app));
    assertTrue(RecoveryActivity.needed(app));
  }
}
