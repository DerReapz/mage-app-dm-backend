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

  private static class Feed extends AppUpdates {
    final Map<String, byte[]> files = new HashMap<>();
    @Override protected InputStream open(String file) {
      return files.containsKey(file) ? new ByteArrayInputStream(files.get(file)) : null;
    }
  }

  private MainActivity app;
  private Feed updates;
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
    updates = new Feed();
    updates.setBridge(app.getBridge());
    installed = app.getPackageManager().getPackageInfo(app.getPackageName(), 0).versionCode;
    byte[] apk = "a newer app".getBytes();
    updates.files.put("Mage-9.apk", apk);
    release = new JSONObject().put("channel", AppUpdates.settings(app).getString("channel"))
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
    updates.files.put("apk.json", release.toString().getBytes());
    Call call = new Call();
    updates.check(call);
    return call.await();
  }

  private Call install() throws Exception {
    updates.files.put("apk.json", release.toString().getBytes());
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
    updates.files.put("Mage-9.apk", "a newer ap".getBytes());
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
    byte[] apk = updates.files.put("Mage-9.apk", new byte[0]);
    refused("Checksum mismatch");
    updates.files.put("Mage-9.apk", apk);
    assertNull(install().error);
  }
}
