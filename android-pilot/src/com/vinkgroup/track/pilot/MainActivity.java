package com.vinkgroup.track.pilot;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Build;
import android.view.WindowInsets;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.widget.Toast;
import java.io.InputStream;
import java.io.ByteArrayInputStream;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;

/** Local pilot wrapper. The full Capacitor app is in android/.
 *  No JavaScript-to-native interface is exposed, no cleartext network or file access.
 */
public class MainActivity extends Activity {
    private WebView web;
    private static final String LOCAL = "https://localhost/index.html";
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        // Use the current system WebView, user HTTPS only, and never allow arbitrary native bridges.
        web = new WebView(this);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setGeolocationEnabled(false);
        settings.setSupportMultipleWindows(false);
        settings.setMediaPlaybackRequiresUserGesture(true);
        WebView.setWebContentsDebuggingEnabled(false);
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (!"https".equals(u.getScheme()) || !"localhost".equals(u.getHost()) || u.getPort()!=-1) return null;
                String path=u.getPath();
                if (path==null || path.equals("/")) path="/index.html";
                if (!"GET".equals(request.getMethod()) || path.contains("..") || path.contains("\\") || !path.matches("/[A-Za-z0-9._/-]+")) return error();
                try {
                    InputStream in=getAssets().open("public"+path);
                    String mime=mime(path);
                    Map<String,String> headers=new HashMap<>();
                    headers.put("Cache-Control","no-store");
                    headers.put("X-Content-Type-Options","nosniff");
                    headers.put("Content-Security-Policy","default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://*.tile.openstreetmap.org https://tile.openstreetmap.org; connect-src https:; object-src 'none'; base-uri 'none'; frame-src 'none'; form-action 'self'");
                    return new WebResourceResponse(mime,mime.startsWith("image/")?null:"UTF-8",200,"OK",headers,in);
                } catch(Exception ex) { return error(); }
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u=request.getUrl();
                if ("https".equals(u.getScheme())&&"localhost".equals(u.getHost())&&u.getPort()==-1) return false;
                if(request.isForMainFrame() && "https".equals(u.getScheme()) &&
                    ("checkout.paystack.com".equals(u.getHost())||"www.openstreetmap.org".equals(u.getHost()))) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW,u)); }
                    catch(Exception ex) { Toast.makeText(MainActivity.this,"No browser available",Toast.LENGTH_LONG).show(); }
                }
                return true;
            }
        });
        web.setOnApplyWindowInsetsListener(new android.view.View.OnApplyWindowInsetsListener() {
          @Override public WindowInsets onApplyWindowInsets(android.view.View view, WindowInsets insets) {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars());
                view.setPadding(bars.left,bars.top,bars.right,bars.bottom);
            } else {
                view.setPadding(insets.getSystemWindowInsetLeft(),insets.getSystemWindowInsetTop(),insets.getSystemWindowInsetRight(),insets.getSystemWindowInsetBottom());
            }
            return insets;
          }
        });
        setContentView(web);
        web.loadUrl(LOCAL);
    }
    private static WebResourceResponse error() {
        return new WebResourceResponse("text/plain","UTF-8",404,"Not Found",Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));
    }
    private static String mime(String name) {
        if(name.endsWith(".html"))return "text/html";
        if(name.endsWith(".js"))return "text/javascript";
        if(name.endsWith(".css"))return "text/css";
        if(name.endsWith(".svg"))return "image/svg+xml";
        if(name.endsWith(".png"))return "image/png";
        if(name.endsWith(".webp"))return "image/webp";
        if(name.endsWith(".json"))return "application/json";
        return "application/octet-stream";
    }
    @Override public void onBackPressed() {
        // Avoid exposing other origins in the WebView; the app's UI has navigation.
        if(web.canGoBack())web.goBack();else super.onBackPressed();
    }
}
