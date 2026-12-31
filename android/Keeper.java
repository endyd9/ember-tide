package kr.ember.tide;

import android.app.Activity;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.IOException;
import java.util.Collections;

public final class Keeper extends Activity {
    private WebView view;
    private static final String ORIGIN = "http://localhost";
    private static final String START = ORIGIN + "/client/index.html";

    public final class Feedback {
        @JavascriptInterface public void pulse(int ms) {
            Vibrator motor = (Vibrator)getSystemService(VIBRATOR_SERVICE);
            if (motor != null && motor.hasVibrator() && ms > 0) {
                motor.vibrate(VibrationEffect.createOneShot(Math.min(150,ms), VibrationEffect.DEFAULT_AMPLITUDE));
            }
        }
    }

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        view = new WebView(this);
        setContentView(view);
        view.setBackgroundColor(0xff08152a);
        WebSettings options = view.getSettings();
        options.setAllowFileAccess(false);
        options.setAllowContentAccess(false);
        options.setJavaScriptEnabled(true);
        options.setMediaPlaybackRequiresUserGesture(false);
        options.setDomStorageEnabled(true);
        options.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        view.addJavascriptInterface(new Feedback(), "Ember");
        view.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                return !START.equals(req.getUrl().toString());
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest req) {
                String url = req.getUrl().toString();
                if (!url.startsWith(ORIGIN + "/")) return null;
                String path = url.substring(ORIGIN.length()+1);
                boolean wav = path.matches("client/(battle|boss|effects)[.]wav");
                if (wav || path.matches("(client|shared)/[A-Za-z0-9_-]+[.](mjs|html|css|png)")) {
                    String mime = wav ? "audio/wav" : path.endsWith(".mjs") ? "text/javascript" :
                        path.endsWith(".css") ? "text/css" :
                        path.endsWith(".png") ? "image/png" : "text/html";
                    try {
                        return new WebResourceResponse(mime, (wav || mime.equals("image/png")) ? null : "UTF-8",
                            getAssets().open(path));
                    } catch (IOException e) {
                        return missing();
                    }
                }
                return missing();
            }
            private WebResourceResponse missing() {
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Missing", Collections.emptyMap(), null);
            }
        });
        view.loadUrl(START);
    }
    @Override public void onBackPressed() {
        view.evaluateJavascript("document.querySelector('header [aria-label=뒤로], [aria-label=일시정지]')?.click()",null);
    }
    @Override protected void onPause() {
        view.evaluateJavascript("window.dispatchEvent(new Event('blur'))",null);
        view.onPause();
        super.onPause();
    }
    @Override protected void onResume() {
        super.onResume();
        view.onResume();
    }
    @Override protected void onDestroy() {
        view.destroy();
        super.onDestroy();
    }
}
