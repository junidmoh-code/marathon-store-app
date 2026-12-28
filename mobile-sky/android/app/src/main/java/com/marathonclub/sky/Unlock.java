package com.marathonclub.sky;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.CancellationSignal;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import android.webkit.WebView;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.security.KeyStore;
import java.util.List;
import java.util.Set;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Fingerprint or face unlock on opening the app. The rules are in UnlockRules; this is the screen, the clock and the phone's own
 * check: Android's own BiometricPrompt, so nothing is added to the app. The check goes through a key in the phone's secure part
 * that only a strong (class 3) finger or face can use, and that Android itself throws away when the set of fingers or faces
 * changes. The key locks up nothing: that it works is the proof. Android 9 and newer; on 8 there is no offer.
 *
 * The page can say who is signed in and ask to turn the lock on or off. One message can lift the lock:
 * "nobody is signed in", from a page that has just started, because the sign-in screen must show without a question. A page that
 * was open before is not believed: it is started again first.
 */
final class Unlock {
    private static final String KEY = "sky-unlock", PROBE = "sky-unlock-probe";
    private static UnlockRules rules; // as long as the app runs, whatever happens to its screen
    private static long limit = UnlockRules.AWAY;

    private final Activity app;
    private final WebView web;
    private final Runnable startOver;
    private final Handler clock = new Handler(Looper.getMainLooper());
    private final FrameLayout cover;
    private final Button again, pin;
    private final ProgressBar wheel;
    private AlertDialog pageDialog;
    private boolean asking, offering, inFront, leftWhileAsking;
    private CancellationSignal stop;

    Unlock(Activity app, WebView web, String origin, Runnable startOver) {
        this.app = app;
        this.web = web;
        this.startOver = startOver;
        if (rules == null) {
            SharedPreferences p = kept();
            rules = new UnlockRules(p.contains("uid") ? new UnlockRules.Choice(p.getString("uid", ""), p.getBoolean("on", true)) : null);
        }

        cover = new FrameLayout(app);
        cover.setBackgroundResource(R.color.start);
        cover.setClickable(true);
        cover.setFocusable(true);
        cover.setFocusableInTouchMode(true);
        ImageView mark = new ImageView(app);
        mark.setImageResource(R.mipmap.ic_foreground);
        cover.addView(mark, new FrameLayout.LayoutParams(dp(160), dp(160), Gravity.CENTER));
        LinearLayout row = new LinearLayout(app);
        row.setOrientation(LinearLayout.VERTICAL);
        row.setGravity(Gravity.CENTER_HORIZONTAL);
        wheel = new ProgressBar(app);
        wheel.setIndeterminateTintList(ColorStateList.valueOf(Color.WHITE));
        again = button(Color.WHITE, Color.BLACK, this::prove);
        pin = button(Color.TRANSPARENT, Color.WHITE, () -> run(rules.phoneSaidNo()));
        pin.setText("Sign in with PIN");
        for (View v : new View[] { wheel, again, pin }) row.addView(v, new LinearLayout.LayoutParams(-2, -2));
        FrameLayout.LayoutParams low = new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM);
        low.bottomMargin = dp(72);
        cover.addView(row, low);
        app.addContentView(cover, new ViewGroup.LayoutParams(-1, -1));

        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER))
            WebViewCompat.addWebMessageListener(web, "skyLock", Set.of(origin), (v, message, from, mainFrame, reply) -> {
                if (mainFrame && message.getData() != null) said(message.getData());
            });
        show(false);
    }

    private Button button(int back, int ink, Runnable tap) {
        Button b = new Button(app);
        b.setAllCaps(false);
        b.setTextSize(17);
        b.setTextColor(ink);
        b.setBackgroundTintList(ColorStateList.valueOf(back));
        b.setPadding(dp(24), dp(12), dp(24), dp(12));
        b.setOnClickListener(v -> tap.run());
        return b;
    }

    private int dp(int n) { return Math.round(n * app.getResources().getDisplayMetrics().density); }
    private SharedPreferences kept() { return app.getSharedPreferences("unlock", Context.MODE_PRIVATE); }

    // ── leaving and coming back ──────────────────────────────────────────────
    /** Covered now, so the first picture on return is the cover. The limit is set here: on return the file may be in already. */
    void stopped(boolean forFile) {
        limit = forFile ? UnlockRules.AWAY_FOR_A_FILE : UnlockRules.AWAY;
        rules.left(SystemClock.elapsedRealtime());
        show(true);
    }
    void started() { rules.cameBack(SystemClock.elapsedRealtime(), limit); show(false); }
    void resumed() { inFront = true; if (rules.shut() && !rules.leaving()) prove(); }
    void paused() { inFront = false; leftWhileAsking = true; }
    void destroyed() {
        clock.removeCallbacksAndMessages(null);
        if (stop != null) stop.cancel();
        if (pageDialog != null) pageDialog.cancel();
    }

    boolean covers() { return cover.getVisibility() == View.VISIBLE; }

    private void show(boolean away) {
        boolean on = rules.shut() || (away && rules.hidesPicture());
        boolean buttons = rules.shut() && !rules.leaving() && !asking;
        String name = buttons ? name() : null;
        cover.setVisibility(on ? View.VISIBLE : View.GONE);
        wheel.setVisibility(rules.leaving() ? View.VISIBLE : View.GONE);
        again.setVisibility(name != null ? View.VISIBLE : View.GONE);
        again.setText("Unlock with " + name);
        pin.setVisibility(buttons ? View.VISIBLE : View.GONE);
        web.setImportantForAccessibility(on ? View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS : View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);
        if (on) {
            app.getSystemService(InputMethodManager.class).hideSoftInputFromWindow(web.getWindowToken(), 0);
            cover.requestFocus();
            if (pageDialog != null) pageDialog.hide();
        } else {
            if (cover.hasFocus()) web.requestFocus();
            if (pageDialog != null) pageDialog.show();
        }
        // The list of open apps keeps no picture while the lock is on. Before Android 13 the only sure way also stops screenshots.
        if (Build.VERSION.SDK_INT >= 33) app.setRecentsScreenshotEnabled(!rules.hidesPicture());
        else if (rules.hidesPicture()) app.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        else app.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
    }

    /** The page's own dialogs are windows above the cover: held back while it is up. */
    void dialog(AlertDialog d) {
        pageDialog = d;
        d.setOnDismissListener(x -> { if (pageDialog == d) pageDialog = null; });
        if (!covers()) d.show();
    }

    // ── the phone's own check ────────────────────────────────────────────────

    /** What this phone really has and has set up, strong ones only, in the words for "Unlock with ...". Null: nothing. */
    @SuppressWarnings("deprecation")
    private String name() {
        if (Build.VERSION.SDK_INT < 28) return null;
        PackageManager has = app.getPackageManager();
        boolean finger = has.hasSystemFeature(PackageManager.FEATURE_FINGERPRINT), face = has.hasSystemFeature("android.hardware.biometrics.face");
        if (Build.VERSION.SDK_INT >= 30) {
            BiometricManager m = app.getSystemService(BiometricManager.class);
            if (m == null || m.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG) != BiometricManager.BIOMETRIC_SUCCESS) return null;
            if (Build.VERSION.SDK_INT >= 31 && finger && face) {
                CharSequence label = m.getStrings(BiometricManager.Authenticators.BIOMETRIC_STRONG).getButtonLabel();
                String l = label == null ? "" : label.toString().toLowerCase();
                boolean saysFinger = l.contains("finger"), saysFace = l.contains("face");
                if (saysFinger != saysFace) return saysFace ? "face unlock" : "fingerprint";
                return "fingerprint or face unlock";
            }
        } else if (!makeKey(PROBE)) return null; // Android 9 and 10 make such a key only when a strong finger or face is set up
        return finger ? "fingerprint" : face ? "face unlock" : "biometrics";
    }

    private boolean makeKey(String name) {
        try {
            KeyGenParameterSpec.Builder b = new KeyGenParameterSpec.Builder(name, KeyProperties.PURPOSE_ENCRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setUserAuthenticationRequired(true).setInvalidatedByBiometricEnrollment(true);
            if (Build.VERSION.SDK_INT >= 30) b.setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG);
            KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            g.init(b.build());
            g.generateKey();
            return true;
        } catch (Exception e) { return false; }
    }

    /** Ready to use, or null when the key is gone: Android removes it when a finger or face is added or all are removed. */
    private Cipher lockedCipher() {
        try {
            KeyStore store = KeyStore.getInstance("AndroidKeyStore");
            store.load(null);
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.ENCRYPT_MODE, (SecretKey) store.getKey(KEY, null));
            return c;
        } catch (Exception e) { return null; }
    }

    private interface Answers { void yes(); void no(); void undecided(); }

    private void ask(String title, String cancel, Cipher cipher, Answers to) {
        if (Build.VERSION.SDK_INT < 28 || asking) return;
        asking = true;
        leftWhileAsking = false;
        stop = new CancellationSignal();
        BiometricPrompt.Builder b = new BiometricPrompt.Builder(app).setTitle(title)
                .setNegativeButton(cancel, app.getMainExecutor(), (d, w) -> { if (asking) { asking = false; to.no(); } });
        if (Build.VERSION.SDK_INT >= 29) b.setConfirmationRequired(false);
        if (Build.VERSION.SDK_INT >= 30) b.setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG);
        b.build().authenticate(new BiometricPrompt.CryptoObject(cipher), stop, app.getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
            @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult r) {
                if (!asking) return;
                asking = false;
                boolean works;
                try { works = r.getCryptoObject().getCipher().doFinal(new byte[] { 1 }).length > 0; } catch (Exception e) { works = false; }
                if (works) to.yes(); else to.no();
            }
            @Override public void onAuthenticationError(int code, CharSequence words) {
                if (!asking) return;
                // The app was left, or nobody touched it for a while: nobody refused. The lock stays down with its two buttons.
                if (code == BiometricPrompt.BIOMETRIC_ERROR_CANCELED || code == BiometricPrompt.BIOMETRIC_ERROR_TIMEOUT) { asking = false; to.undecided(); return; }
                // Pressing Home while asked also arrives here as "cancelled by the person", a moment before the app hears it was left.
                cover.postDelayed(() -> {
                    if (!asking) return;
                    asking = false;
                    if (leftWhileAsking || !inFront) to.undecided(); else to.no();
                }, 700);
            }
        });
    }

    private void prove() {
        if (asking) return;
        Cipher c = lockedCipher();
        if (c == null) { run(rules.facesChanged()); return; }
        ask("Unlock Marathon Sky", "Sign in with PIN", c, new Answers() {
            public void yes() { run(rules.phoneSaidYes()); }
            public void no() { run(rules.phoneSaidNo()); }
            public void undecided() { show(!inFront); }
        });
        show(false);
    }

    /** A new key and the phone's check on it, before a yes or a switch-off counts. */
    private void confirm(String title, String uid, boolean on, Runnable otherwise) {
        Cipher c = (on && !makeKey(KEY)) ? null : lockedCipher();
        if (c == null) { otherwise.run(); return; }
        ask(title, "Cancel", c, new Answers() {
            public void yes() { run(rules.choose(on, uid)); tell(false); }
            public void no() { otherwise.run(); }
            public void undecided() { otherwise.run(); }
        });
    }

    // ── doing what the rules say ─────────────────────────────────────────────
    private void run(List<UnlockRules.Do> steps) {
        for (UnlockRules.Do step : steps) switch (step) {
            case SAVE -> save();
            case PROVE -> prove();
            case OPEN -> { clock.removeCallbacksAndMessages(null); if (asking) stop.cancel(); } // nobody is signed in: nothing to ask for
            case SIGN_OUT -> {
                if (pageDialog != null) pageDialog.cancel(); // a page waiting in its own dialog can do nothing else
                tell(true);
                waitForSignOut(8_000);
            }
            case START_OVER -> { startOver.run(); waitForSignOut(20_000); }
            case OFFER -> offer();
        }
        show(false);
    }

    private void waitForSignOut(long ms) {
        clock.removeCallbacksAndMessages(null);
        clock.postDelayed(() -> run(rules.signOutIsSlow()), ms);
    }

    private void save() {
        UnlockRules.Choice c = rules.saved();
        if (c == null) kept().edit().clear().commit();
        else kept().edit().putString("uid", c.uid()).putBoolean("on", c.on()).commit();
    }

    private void offer() {
        String uid = rules.user(), name = name();
        if (offering || uid == null || name == null || app.isFinishing()) return;
        offering = true;
        Runnable no = () -> { offering = false; run(rules.choose(false, uid)); tell(false); };
        new AlertDialog.Builder(app).setTitle("Use " + name + " next time?")
                .setMessage("The app then asks for it when you open it. You can turn this off in Settings.")
                .setNegativeButton("Not now", (d, w) -> no.run()).setOnCancelListener(d -> no.run())
                .setPositiveButton("Use " + name, (d, w) -> { offering = false; confirm("Turn on " + name, uid, true, no); }).show();
    }

    // ── the page ─────────────────────────────────────────────────────────────
    void pageStarted() { rules.pageStarted(); }

    private void said(String text) {
        try {
            JSONObject o = new JSONObject(text);
            if (o.has("user")) {
                run(rules.pageSaid(o.isNull("user") ? null : o.getString("user")));
                tell(false);
            } else if (o.has("on") && !rules.shut() && rules.user() != null && o.getBoolean("on") != rules.isOn()) {
                boolean on = o.getBoolean("on");
                String name = name();
                if (name != null) confirm((on ? "Turn on " : "Turn off ") + name, rules.user(), on, () -> tell(false));
            }
        } catch (JSONException ignored) { }
    }

    /** What the page may show in Settings, and the request to sign out. */
    private void tell(boolean signOut) {
        try {
            String name = name();
            JSONObject o = new JSONObject().put("name", name == null ? "" : name).put("on", rules.isOn()).put("signOut", signOut);
            web.evaluateJavascript("window.skyLockTell && skyLockTell(" + o + ")", null);
        } catch (JSONException ignored) { }
    }
}
