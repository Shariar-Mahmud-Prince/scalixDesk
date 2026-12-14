package com.scalixweb.scalixdesk;

import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;

/**
 * Serves the app from https://scalixdesk.scalixweb.com so Google Password Manager
 * treats it as the website, while /api and /uploads still go to the live server.
 */
public class PasswordManagerWebViewClient extends BridgeWebViewClient {
    public PasswordManagerWebViewClient(Bridge bridge) {
        super(bridge);
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        if (isLiveServerPath(request.getUrl())) {
            return null;
        }
        return super.shouldInterceptRequest(view, request);
    }

    static boolean isLiveServerPath(Uri url) {
        if (url == null) return false;
        String path = url.getPath();
        if (path == null) return false;
        return path.equals("/api") || path.startsWith("/api/") || path.equals("/uploads") || path.startsWith("/uploads/");
    }
}
