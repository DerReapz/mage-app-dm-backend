package __PACKAGE__;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.math.BigInteger;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

// Finds, downloads and checks a newer APK, then hands it to Android, which asks
// the user before installing. Android refuses an APK signed with another key.
// scripts/apk-release.mjs writes mage-apk.json into the app and publishes the feed.
// Keep this file identical in the player and DM apps.
@CapacitorPlugin(name = "AppUpdates")
public class AppUpdates extends Plugin {
  private static final long LIMIT = 100L * 1024 * 1024;
  private final AtomicBoolean busy = new AtomicBoolean();

  static JSONObject settings(Context context) throws Exception {
    try (InputStream file = context.getAssets().open("mage-apk.json")) {
      return new JSONObject(text(file));
    }
  }

  private static String text(InputStream in) throws IOException {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    copy(in, out, 4096);
    return out.toString("UTF-8");
  }

  private static void copy(InputStream in, OutputStream out, long max) throws IOException {
    byte[] buffer = new byte[16384];
    long total = 0;
    for (int n; (n = in.read(buffer)) != -1;) {
      total += n;
      if (total > max) throw new IOException("Update exceeds size limit");
      out.write(buffer, 0, n);
    }
  }

  // Returns null when nothing has been published yet.
  protected InputStream open(String file) throws Exception {
    HttpsURLConnection conn = (HttpsURLConnection) new URL(settings(getContext()).getString("feed") + file).openConnection();
    conn.setInstanceFollowRedirects(false);
    conn.setConnectTimeout(12000);
    conn.setReadTimeout(30000);
    conn.setUseCaches(false);
    int status = conn.getResponseCode();
    if (status == 200) return conn.getInputStream();
    conn.disconnect();
    if (status == 404 && file.equals("apk.json")) return null;
    throw new IOException("Update service unavailable");
  }

  @SuppressWarnings("deprecation") // versionCode is also right on Android 8 and older.
  private int installed() throws Exception {
    return getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0).versionCode;
  }

  // The published release, or null if this app already has it.
  private JSONObject newer() throws Exception {
    try (InputStream in = open("apk.json")) {
      if (in == null) return null;
      JSONObject release = new JSONObject(text(in));
      if (!settings(getContext()).getString("channel").equals(release.getString("channel"))) throw new IOException("Wrong channel");
      return release.getInt("code") > installed() ? release : null;
    }
  }

  @PluginMethod
  public void ready(PluginCall call) {
    try {
      int code = installed();
      call.resolve(new JSObject().put("version", code).put("bundled", code)
        .put("channel", settings(getContext()).getString("channel")));
    } catch (Exception e) { call.reject("This build cannot update itself.", e); }
  }

  @PluginMethod
  public void check(PluginCall call) {
    getBridge().execute(() -> {
      try {
        JSONObject release = newer();
        call.resolve(release == null ? new JSObject() : new JSObject()
          .put("available", String.valueOf(release.getInt("code"))).put("name", release.getString("version")));
      } catch (Exception e) { call.reject("Could not check for updates. Try again later.", e); }
    });
  }

  @PluginMethod
  public void install(PluginCall call) {
    if (!busy.compareAndSet(false, true)) { call.reject("The update is already downloading."); return; }
    getBridge().execute(() -> {
      try {
        File apk = fetch(newer());
        android.net.Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
        getActivity().startActivity(new Intent(Intent.ACTION_VIEW)
          .setDataAndType(uri, "application/vnd.android.package-archive")
          .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
        call.resolve();
      } catch (Exception e) {
        call.reject("Could not download and verify the update. Try again later.", e);
      } finally { busy.set(false); }
    });
  }

  @SuppressWarnings("deprecation")
  private File fetch(JSONObject release) throws Exception {
    if (release == null) throw new IOException("Nothing newer to install");
    String name = release.getString("file");
    if (!name.matches("[A-Za-z0-9-]+\\.apk")) throw new IOException("Invalid update name");
    File folder = new File(getContext().getCacheDir(), "updates");
    folder.mkdirs();
    File apk = new File(folder, "update.apk");
    MessageDigest digest = MessageDigest.getInstance("SHA-256");
    boolean good = false;
    try {
      try (InputStream in = new java.security.DigestInputStream(open(name), digest);
           OutputStream out = new FileOutputStream(apk)) { copy(in, out, LIMIT); }
      String actual = String.format(Locale.ROOT, "%064x", new BigInteger(1, digest.digest()));
      if (!actual.equals(release.getString("sha256"))) throw new IOException("Checksum mismatch");
      PackageInfo info = getContext().getPackageManager().getPackageArchiveInfo(apk.getPath(), 0);
      if (info == null || !getContext().getPackageName().equals(info.packageName)
          || info.versionCode != release.getInt("code")) throw new IOException("Wrong app or version");
      good = true;
      return apk;
    } finally { if (!good) apk.delete(); }
  }
}
