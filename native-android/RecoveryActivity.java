package __PACKAGE__;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Bundle;
import android.os.Handler;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import org.json.JSONObject;

// Offers a working version when the app does not start. It uses only Android's
// own views, so it opens even if the interface or its WebView is broken.
// Keep this file identical in the player and DM apps.
public class RecoveryActivity extends Activity {
  private static final int FAILURES = 2;
  static final long TIMEOUT = 45000;

  private static SharedPreferences starts(Context context) {
    return context.getSharedPreferences("mage-starts", MODE_PRIVATE);
  }

  private static int code(Context context) {
    try { return new ApkFeed(context).installed(); } catch (Exception e) { return 0; }
  }

  // MainActivity calls this before it loads the interface. Each start counts as
  // failed until the interface reports in. A new version begins from zero.
  static boolean needed(Context context) {
    SharedPreferences starts = starts(context);
    int code = code(context), failed = starts.getInt("code", 0) == code ? starts.getInt("failed", 0) : 0;
    if (failed >= FAILURES) return true;
    starts.edit().putInt("code", code).putInt("failed", failed + 1).commit();
    return false;
  }

  static void started(Context context) { starts(context).edit().clear().commit(); }

  // A start can also hang. Offer help while the user is looking at it.
  static void watch(Activity activity, Handler timer) {
    timer.postDelayed(() -> {
      if (starts(activity).getInt("failed", 0) == 0 || activity.isFinishing()) return;
      if (activity.hasWindowFocus()) activity.startActivity(new Intent(activity, RecoveryActivity.class));
      else watch(activity, timer);
    }, TIMEOUT);
  }

  private TextView message;
  private Button install;

  protected ApkFeed feed() { return new ApkFeed(this); }

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    int pad = Math.round(24 * getResources().getDisplayMetrics().density);
    LinearLayout page = new LinearLayout(this);
    page.setOrientation(LinearLayout.VERTICAL);
    page.setGravity(Gravity.CENTER);
    page.setPadding(pad, pad, pad, pad);
    page.addView(text("Mage needs repair", 24, "#c8a84b"));
    page.addView(text("Your characters and chronicles are safe. Repairing the app keeps them. "
      + "Do not uninstall the app: that deletes anything you have not backed up.", 16, "#e8d9b0"));
    message = text("", 16, "#e8d9b0");
    page.addView(message);
    install = button("", v -> { });
    page.addView(install);
    page.addView(button("Try opening Mage again", v -> reopen()));
    ScrollView scroll = new ScrollView(this);
    scroll.setFillViewport(true);
    scroll.setBackgroundColor(Color.parseColor("#080808"));
    scroll.addView(page);
    setContentView(scroll);
    look();
  }

  private TextView text(String value, int size, String color) {
    TextView view = new TextView(this);
    view.setText(value);
    view.setTextSize(size);
    view.setTextColor(Color.parseColor(color));
    view.setGravity(Gravity.CENTER);
    view.setPadding(0, 0, 0, Math.round(16 * getResources().getDisplayMetrics().density));
    return view;
  }

  private Button button(String label, View.OnClickListener action) {
    Button view = new Button(this);
    view.setAllCaps(false);
    view.setText(label);
    view.setOnClickListener(action);
    return view;
  }

  private void show(String text, String label, View.OnClickListener action) {
    runOnUiThread(() -> {
      message.setText(text);
      install.setVisibility(label == null ? View.GONE : View.VISIBLE);
      install.setText(label);
      install.setOnClickListener(action);
    });
  }

  // A release newer than this broken one is the fix. Otherwise go back a version.
  private void look() {
    show("Looking for a working version…", null, null);
    new Thread(() -> {
      try {
        ApkFeed feed = feed();
        JSONObject live = feed.live(), newer = feed.newer(live), release = newer != null ? newer : feed.previous(live);
        if (release == null) show("No other version is available yet.", "Check again", v -> look());
        else {
          String name = release.getString("version");
          show("", newer != null ? "Install Mage " + name : "Restore previous version (" + name + ")", v -> install(release));
        }
      } catch (Exception e) {
        show("Could not reach the update service. Check your connection.", "Check again", v -> look());
      }
    }).start();
  }

  private void install(JSONObject release) {
    show("Downloading and checking…", null, null);
    new Thread(() -> {
      try {
        feed().install(release, this);
        show("Tap Install when Android asks. Then open Mage again.", "Open the installer again", v -> install(release));
      } catch (Exception e) {
        show("Could not download and check that version.", "Try again", v -> install(release));
      }
    }).start();
  }

  // One more failure brings this screen straight back.
  private void reopen() {
    starts(this).edit().putInt("code", code(this)).putInt("failed", FAILURES - 1).commit();
    startActivity(new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));
    finish();
  }
}
