package com.marathonclub.sky;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.MimeTypeMap;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.webkit.WebViewAssetLoader;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Set;

/** The whole app: one web view on the files inside this app. Anything that is not this app (the POS included) opens in the browser. */
public class MainActivity extends Activity {
    private static final String HOST = WebViewAssetLoader.DEFAULT_DOMAIN; // an address Google keeps for files inside an app
    private static final String HOME = "https://" + HOST + "/";
    private static final Set<String> OUTSIDE = Set.of("https", "http", "mailto", "tel", "sms", "whatsapp");
    private static final int PICK = 1, CAMERA_FOR_PAGE = 2, CAMERA_FOR_FILE = 3;

    private WebView web;
    private ValueCallback<Uri[]> waitingFiles;
    private WebChromeClient.FileChooserParams waitingParams;
    private PermissionRequest waitingCamera;
    private Uri cameraFile;
    private Unlock lock;
    private boolean forgetWay;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);
        // The page stays clear of the clock, the camera hole, the bottom bar and the keyboard.
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, in) -> {
            Insets i = in.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsetsCompat.CONSUMED;
        });

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportMultipleWindows(false);
        s.setTextZoom(100);
        s.setUserAgentString(s.getUserAgentString() + " MarathonSkyApp/1.0");
        web.addJavascriptInterface(new Skin(), "skyShell");
        web.setWebViewClient(new Pages());
        web.setWebChromeClient(new Dialogs());
        lock = new Unlock(this, web, "https://" + HOST, () -> { forgetWay = true; web.loadUrl(HOME); }); // down before the page exists
        if (saved == null || web.restoreState(saved) == null) web.loadUrl(HOME);
    }

    @Override protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }
    @Override protected void onStart() { super.onStart(); lock.started(waitingFiles != null); }
    @Override protected void onResume() { super.onResume(); lock.resumed(); }
    @Override protected void onPause() { super.onPause(); lock.paused(); }
    @Override protected void onStop() { super.onStop(); lock.stopped(); }
    @Override protected void onDestroy() { lock.destroyed(); super.onDestroy(); }

    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() { if (lock.covers()) moveTaskToBack(true); else if (web.canGoBack()) web.goBack(); else super.onBackPressed(); }

    /** The strip behind the clock takes the page's skin. The page can say only "day" or "night" through this. */
    private class Skin {
        @JavascriptInterface public void set(boolean night) {
            runOnUiThread(() -> {
                ((View) web.getParent()).setBackgroundColor(night ? Color.BLACK : Color.rgb(0, 90, 166));
                WindowCompat.getInsetsController(getWindow(), web).setAppearanceLightStatusBars(false);   // white clock on both skies
            });
        }
    }

    private static boolean ours(Uri u) { return "https".equals(u.getScheme()) && HOST.equals(u.getHost()); }

    private class Pages extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            return ours(r.getUrl()) ? file(r.getUrl().getPath()) : null;
        }

        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            if (!r.isForMainFrame() || ours(r.getUrl())) return false;
            openOutside(r.getUrl());
            return true;
        }

        @Override public void onPageStarted(WebView v, String url, android.graphics.Bitmap icon) { lock.pageStarted(); }

        @Override public void onPageFinished(WebView v, String url) {
            if (forgetWay) { v.clearHistory(); forgetWay = false; } // no way back into the page of before the sign-out
            v.evaluateJavascript("(()=>{const s=()=>skyShell.set(document.documentElement.dataset.theme==='night');"
                    + "new MutationObserver(s).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});s()})()", null);
        }

        @Override public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail d) { recreate(); return true; }
    }

    /** A path that is not a file is a screen of the app and gets index.html, the same rule the website's hosting has. */
    private WebResourceResponse file(String path) {
        String p = path == null || path.equals("/") ? "index.html" : path.substring(1);
        boolean screen = !p.substring(p.lastIndexOf('/') + 1).contains(".");
        if (screen) p = "index.html";
        String ext = p.substring(p.lastIndexOf('.') + 1).toLowerCase();
        String type = switch (ext) {
            case "js", "mjs" -> "text/javascript";
            case "json" -> "application/json";
            case "woff2" -> "font/woff2";
            case "webp" -> "image/webp";
            case "wasm" -> "application/wasm";
            case "svg" -> "image/svg+xml";
            default -> MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        };
        boolean text = type != null && (type.startsWith("text/") || type.endsWith("json"));
        try {
            return new WebResourceResponse(type, text ? "utf-8" : null, 200, "OK",
                    Collections.singletonMap("Cache-Control", "no-cache"), getAssets().open("web/" + p));
        } catch (IOException e) { // a missing script or picture must fail as one, not arrive as a web page
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
        }
    }

    private void openOutside(Uri u) {
        if (u.getScheme() == null || !OUTSIDE.contains(u.getScheme())) return;
        try { startActivity(new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE)); } catch (ActivityNotFoundException ignored) { }
    }

    private class Dialogs extends WebChromeClient {
        @Override public boolean onJsAlert(WebView v, String url, String m, JsResult r) { return ask(m, r, false, null); }
        @Override public boolean onJsConfirm(WebView v, String url, String m, JsResult r) { return ask(m, r, true, null); }
        @Override public boolean onJsPrompt(WebView v, String url, String m, String d, JsPromptResult r) {
            EditText t = new EditText(MainActivity.this);
            t.setText(d);
            return ask(m, r, true, t);
        }

        private boolean ask(String m, JsResult r, boolean cancel, EditText field) {
            if (isFinishing()) { r.cancel(); return true; }
            AlertDialog.Builder b = new AlertDialog.Builder(MainActivity.this).setMessage(m).setOnCancelListener(d -> r.cancel())
                    .setPositiveButton("OK", (d, w) -> { if (field != null) ((JsPromptResult) r).confirm(field.getText().toString()); else r.confirm(); });
            if (cancel) b.setNegativeButton("Cancel", (d, w) -> r.cancel());
            if (field != null) b.setView(field);
            lock.dialog(b.create());
            return true;
        }

        /** The camera for this app's own page only. Android still asks the person the first time. */
        @Override public void onPermissionRequest(PermissionRequest r) {
            boolean camera = List.of(r.getResources()).contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE);
            if (!camera || !HOST.equals(r.getOrigin().getHost())) { r.deny(); return; }
            if (hasCamera()) { grantCamera(r); return; }
            if (waitingCamera != null) waitingCamera.deny();
            waitingCamera = r;
            requestPermissions(new String[] { Manifest.permission.CAMERA }, CAMERA_FOR_PAGE);
        }

        @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
            if (waitingFiles != null) waitingFiles.onReceiveValue(null);
            waitingFiles = cb;
            waitingParams = p;
            // Android refuses to open the camera app for an app that asks for the camera but was not given it.
            if (hasCamera()) choose(); else requestPermissions(new String[] { Manifest.permission.CAMERA }, CAMERA_FOR_FILE);
            return true;
        }
    }

    private boolean hasCamera() { return checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED; }
    private void grantCamera(PermissionRequest r) { r.grant(new String[] { PermissionRequest.RESOURCE_VIDEO_CAPTURE }); }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        super.onRequestPermissionsResult(code, names, results);
        if (code == CAMERA_FOR_PAGE && waitingCamera != null) {
            if (hasCamera()) grantCamera(waitingCamera); else waitingCamera.deny();
            waitingCamera = null;
        }
        if (code == CAMERA_FOR_FILE && waitingFiles != null) choose();
    }

    private void choose() {
        String want = String.join(",", waitingParams.getAcceptTypes());
        boolean video = want.contains("video"), image = want.isEmpty() || want.contains("image");
        List<Intent> shoot = new ArrayList<>();
        cameraFile = null;
        if (hasCamera() && (image || video)) {
            File dir = new File(getCacheDir(), "camera");
            dir.mkdirs();
            boolean film = video && !image;
            cameraFile = FileProvider.getUriForFile(this, "com.marathonclub.sky.files", new File(dir, System.currentTimeMillis() + (film ? ".mp4" : ".jpg")));
            Intent c = new Intent(film ? MediaStore.ACTION_VIDEO_CAPTURE : MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, cameraFile)
                    .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            c.setClipData(ClipData.newRawUri("", cameraFile));
            shoot.add(c);
        }
        Intent pick = waitingParams.createIntent();
        if (waitingParams.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE) pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        Intent open = waitingParams.isCaptureEnabled() && !shoot.isEmpty() ? shoot.get(0)
                : Intent.createChooser(pick, null).putExtra(Intent.EXTRA_INITIAL_INTENTS, shoot.toArray(new Intent[0]));
        try { startActivityForResult(open, PICK); } catch (ActivityNotFoundException e) { give(null); }
    }

    private void give(Uri[] files) {
        if (waitingFiles != null) waitingFiles.onReceiveValue(files);
        waitingFiles = null;
        waitingParams = null;
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != PICK) return;
        if (result != RESULT_OK) { give(null); return; }
        Uri[] files = null;
        if (data != null && data.getClipData() != null && data.getClipData().getItemCount() > 0 && data.getData() == null) {
            ClipData c = data.getClipData();
            files = new Uri[c.getItemCount()];
            for (int i = 0; i < files.length; i++) files[i] = c.getItemAt(i).getUri();
        } else if (data != null && data.getData() != null) files = new Uri[] { data.getData() };
        else if (cameraFile != null) files = new Uri[] { cameraFile };
        give(files);
    }
}
