package com.flightarcade.app;
import android.app.Activity;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebResourceRequest;
public class MainActivity extends Activity {
  private WebView web;
  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    web = new WebView(this);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setMediaPlaybackRequiresUserGesture(false);
    s.setTextZoom(100);
    web.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
    web.setBackgroundColor(0xFFD9E7FF);
    web.setWebViewClient(new WebViewClient() {
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }
    });
    setContentView(web);
    if (b != null) web.restoreState(b); else web.loadUrl("file:///android_asset/index.html");
  }
  @Override protected void onSaveInstanceState(Bundle o) { super.onSaveInstanceState(o); web.saveState(o); }
  @Override protected void onPause() { super.onPause(); web.evaluateJavascript("document.dispatchEvent(new Event('visibilitychange'))", null); web.onPause(); }
  @Override protected void onResume() { super.onResume(); web.onResume(); }
  @Override public void onBackPressed() {
    web.evaluateJavascript("(function(){var m=document.querySelector('.msg');if(m){m.remove();return 1}var b=document.getElementById('back');if(b&&b.style.display!=='none'){b.click();return 1}return 0})()",
      r -> { if (!"1".equals(r)) MainActivity.super.onBackPressed(); });
  }
}
