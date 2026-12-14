package io.github.lorgorath.formationsit;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/** Shows the web app (hosted on GitHub Pages) full screen; outside links open in the browser. */
public class MainActivity extends Activity {
    static final String SITE = "https://lorgorath.github.io/formations-it/";
    private WebView web;
    private boolean askedPermission;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(0xFF06222E);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setUserAgentString(s.getUserAgentString() + " FormationsITAndroid/" + BuildConfig.VERSION_NAME);
        web.addJavascriptInterface(new Bridge(), "AndroidApp");
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                if (url.startsWith(SITE)) return false;
                openOutside(url);
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    view.loadDataWithBaseURL(SITE, "<!DOCTYPE html><meta name=viewport content='width=device-width'><body style='background:#06222e;color:#dff1f7;font:17px/1.5 sans-serif;padding:32px'>"
                            + "<h2>Pas de connexion</h2><p>Le premier lancement de l’application a besoin d’Internet. Ensuite, les formations fonctionnent aussi hors ligne.</p>"
                            + "<p><a style='color:#ff2e7e' href='" + SITE + "'>Réessayer</a></p></body>", "text/html", "utf-8", null);
                }
            }
        });
        if (state != null) web.restoreState(state);
        else web.loadUrl(addressFor(getIntent()));
        VeilleJob.schedule(this);
    }

    private String addressFor(Intent intent) {
        String hash = intent == null ? null : intent.getStringExtra("hash");
        return hash == null ? SITE : SITE + "#" + hash;
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (intent.getStringExtra("hash") != null) web.loadUrl(addressFor(intent));
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        web.evaluateJavascript("window.dispatchEvent(new Event('androidperm'))", null);
    }

    private void openOutside(String url) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        } catch (ActivityNotFoundException e) {
            // no browser: nothing to do
        }
    }

    /** Functions the web page can call (window.AndroidApp). */
    class Bridge {
        @JavascriptInterface
        public String version() { return BuildConfig.VERSION_NAME; }

        /** Notification settings of the "Veille" tab (same fields as veille-regles.js). */
        @JavascriptInterface
        public void setVeille(String json) {
            getSharedPreferences(VeilleJob.PREFS, MODE_PRIVATE).edit().putString("reglages", json).apply();
            VeilleJob.schedule(MainActivity.this);
        }

        @JavascriptInterface
        public String permission() {
            if (!VeilleJob.notificationsAllowed(MainActivity.this)) {
                if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
                    return askedPermission && !shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS) ? "denied" : "default";
                return "denied";
            }
            return "granted";
        }

        @JavascriptInterface
        public void ask() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED && !askedPermission) {
                    askedPermission = true;
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1);
                } else {
                    Intent i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
                    try { startActivity(i); } catch (ActivityNotFoundException e) { /* old phone */ }
                }
            });
        }

        @JavascriptInterface
        public void test(String title, String body) { VeilleJob.notify(MainActivity.this, title, body, 0); }

        @JavascriptInterface
        public void share(String title, String url) {
            Intent i = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_SUBJECT, title).putExtra(Intent.EXTRA_TEXT, title + "\n" + url);
            runOnUiThread(() -> startActivity(Intent.createChooser(i, "Partager l’article")));
        }

        @JavascriptInterface
        public void open(String url) { runOnUiThread(() -> openOutside(url)); }
    }
}
