package __PACKAGE__;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import androidx.core.content.FileProvider;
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
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

// Reads the published releases, and downloads and checks an APK before handing
// it to Android, which asks the user before installing. Android refuses an APK
// signed with another key, and keeps the app's data when it installs one.
// scripts/apk-release.mjs writes mage-apk.json into the app and publishes the feed.
// Keep this file identical in the player and DM apps.
class ApkFeed {
  private static final long LIMIT = 100L * 1024 * 1024;
  private final Context context;

  ApkFeed(Context context) { this.context = context; }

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
    HttpsURLConnection conn = (HttpsURLConnection) new URL(settings(context).getString("feed") + file).openConnection();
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
  int installed() throws Exception {
    return context.getPackageManager().getPackageInfo(context.getPackageName(), 0).versionCode;
  }

  JSONObject live() throws Exception {
    try (InputStream in = open("apk.json")) {
      if (in == null) return null;
      JSONObject release = new JSONObject(text(in));
      if (!settings(context).getString("channel").equals(release.getString("channel"))) throw new IOException("Wrong channel");
      return release;
    }
  }

  JSONObject newer(JSONObject live) throws Exception {
    return live != null && live.getInt("code") > installed() ? live : null;
  }

  // Android only installs a higher code, so the version before the live release
  // is published again with the next code up. A phone that installs it already
  // has the higher code, and is not offered the live release again.
  JSONObject previous(JSONObject live) throws Exception {
    if (live == null || live.getInt("code") != installed()) return null;
    JSONObject release = live.optJSONObject("recovery");
    return release != null && release.getInt("code") > installed() ? release : null;
  }

  // Set by a mass rollback: older apps must install the live release.
  boolean required(JSONObject live) throws Exception {
    return newer(live) != null && installed() < live.optInt("minimum");
  }

  void install(JSONObject release, Activity activity) throws Exception {
    File apk = fetch(release);
    // An interface update can be newer than the one inside the previous APK, so
    // drop it. The player app's MainActivity keeps these; the DM app has none.
    if (!release.has("channel")) context.getSharedPreferences(
      settings(context).getString("channel").replaceAll("-apk$", "-v1"), Context.MODE_PRIVATE)
      .edit().remove("pending").remove("active").commit();
    android.net.Uri uri = FileProvider.getUriForFile(context, context.getPackageName() + ".fileprovider", apk);
    activity.startActivity(new Intent(Intent.ACTION_VIEW)
      .setDataAndType(uri, "application/vnd.android.package-archive")
      .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
  }

  @SuppressWarnings("deprecation")
  private File fetch(JSONObject release) throws Exception {
    if (release == null) throw new IOException("Nothing to install");
    String name = release.getString("file");
    if (!name.matches("[A-Za-z0-9-]+\\.apk")) throw new IOException("Invalid update name");
    File folder = new File(context.getCacheDir(), "updates");
    folder.mkdirs();
    File apk = new File(folder, "update.apk");
    MessageDigest digest = MessageDigest.getInstance("SHA-256");
    boolean good = false;
    try {
      try (InputStream in = new java.security.DigestInputStream(open(name), digest);
           OutputStream out = new FileOutputStream(apk)) { copy(in, out, LIMIT); }
      String actual = String.format(Locale.ROOT, "%064x", new BigInteger(1, digest.digest()));
      if (!actual.equals(release.getString("sha256"))) throw new IOException("Checksum mismatch");
      PackageInfo info = context.getPackageManager().getPackageArchiveInfo(apk.getPath(), 0);
      if (info == null || !context.getPackageName().equals(info.packageName)
          || info.versionCode != release.getInt("code")) throw new IOException("Wrong app or version");
      good = true;
      return apk;
    } finally { if (!good) apk.delete(); }
  }
}
