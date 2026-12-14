package com.scalixweb.scalixdesk;

import android.app.NotificationManager;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.autofill.AutofillManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final String PREFS_NAME = "CapacitorStorage";
    private static final String PENDING_TAP_KEY = "scalix_pending_notif_tap";
    private static final String[] LEGACY_CHANNELS = {
        "scalix_tasks",
        "scalix_reminders",
        "scalix_updates",
        "scalix_tasks_v2",
        "scalix_reminders_v2",
        "scalix_updates_v2"
    };

    private SharedPreferences storagePrefs;
    private WebView autofillWebView;
    private final SharedPreferences.OnSharedPreferenceChangeListener authListener =
        (prefs, key) -> {
            if ("scalixdesk_access_token".equals(key) || "scalixdesk_auth_user".equals(key)) {
                if (NotificationKeepAliveService.hasActiveSession(this)) {
                    NotificationKeepAliveService.startIfLoggedIn(this);
                } else {
                    NotificationKeepAliveService.stopService(this);
                }
            }
        };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        purgeLegacyChannels();
        NotificationKeepAliveService.ensureAllChannels(this);
        handleNotificationIntent(getIntent(), false);

        storagePrefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        storagePrefs.registerOnSharedPreferenceChangeListener(authListener);

        if (getBridge() != null) {
            getBridge().setWebViewClient(new PasswordManagerWebViewClient(getBridge()));
        }

        if (NotificationKeepAliveService.hasActiveSession(this)) {
            NotificationKeepAliveService.startIfLoggedIn(this);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleNotificationIntent(intent, true);
    }

    @Override
    public void onStart() {
        super.onStart();
        enablePasswordAutofill();
    }

    @Override
    public void onResume() {
        super.onResume();
        enablePasswordAutofill();
        if (NotificationKeepAliveService.hasActiveSession(this)) {
            NotificationKeepAliveService.startIfLoggedIn(this);
        }
    }

    @Override
    public void onPause() {
        super.onPause();
        if (NotificationKeepAliveService.hasActiveSession(this)) {
            NotificationKeepAliveService.startIfLoggedIn(this);
        }
    }

    @Override
    public void onDestroy() {
        if (storagePrefs != null) {
            storagePrefs.unregisterOnSharedPreferenceChangeListener(authListener);
        }
        super.onDestroy();
    }

    private void handleNotificationIntent(Intent intent, boolean dispatchImmediately) {
        if (intent == null) return;
        int notifId = intent.getIntExtra("scalix_notif_id", -1);
        String route = intent.getStringExtra("scalix_route");
        String taskId = intent.getStringExtra("scalix_task_id");
        String type = intent.getStringExtra("scalix_type");

        if (notifId <= 0 && (route == null || route.isEmpty()) && (taskId == null || taskId.isEmpty())) {
            return;
        }

        try {
            JSONObject payload = new JSONObject();
            if (notifId > 0) payload.put("notificationId", notifId);
            if (route != null && !route.isEmpty()) payload.put("route", route);
            if (taskId != null && !taskId.isEmpty()) payload.put("taskId", taskId);
            if (type != null && !type.isEmpty()) payload.put("type", type);

            String json = payload.toString();
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            prefs.edit().putString(PENDING_TAP_KEY, json).apply();

            if (dispatchImmediately && getBridge() != null && getBridge().getWebView() != null) {
                getBridge().triggerWindowJSEvent("scalixNotificationTap", json);
            }
        } catch (Exception ignored) {
            // ignore malformed intent extras
        }
    }

    private void enablePasswordAutofill() {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        WebView webView = getBridge().getWebView();
        webView.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_YES);
        if (webView.getParent() instanceof View parent) {
            parent.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_YES);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && webView != autofillWebView) {
            webView.addJavascriptInterface(new PasswordSaveBridge(), "ScalixAutofill");
            autofillWebView = webView;
        }
    }

    private final class PasswordSaveBridge {
        @JavascriptInterface
        public void request() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                AutofillManager manager = getSystemService(AutofillManager.class);
                if (webView != null && manager != null && manager.isEnabled()) {
                    manager.requestAutofill(webView);
                }
            });
        }

        @JavascriptInterface
        public void commit() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
                AutofillManager manager = getSystemService(AutofillManager.class);
                if (manager != null && manager.isEnabled()) {
                    manager.commit();
                }
            });
        }
    }

    private void purgeLegacyChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null) return;
        for (String legacyId : LEGACY_CHANNELS) {
            try {
                manager.deleteNotificationChannel(legacyId);
            } catch (Exception ignored) {
                // ignore
            }
        }
    }
}
