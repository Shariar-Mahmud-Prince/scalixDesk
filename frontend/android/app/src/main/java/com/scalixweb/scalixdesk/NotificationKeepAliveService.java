package com.scalixweb.scalixdesk;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;
import android.webkit.CookieManager;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Lightweight Android Foreground Service (remoteMessaging) that keeps live notification
 * syncing active even when the user minimizes or closes ScalixDesk on aggressive OEM ROMs
 * (Realme/ColorOS, Xiaomi/MIUI, Samsung OneUI).
 *
 * Uses a silent, minimal ongoing notification on `scalix_sync_service_v1` (IMPORTANCE_MIN)
 * and posts real Daily Update / Reminder / Task alerts on the high-priority v3 channels
 * with system sound, vibration, heads-up banner, and tap deep-linking.
 */
public class NotificationKeepAliveService extends Service {
    private static final String TAG = "ScalixLiveService";
    public static final String ACTION_START = "com.scalixweb.scalixdesk.START_LIVE_SYNC";
    public static final String ACTION_STOP = "com.scalixweb.scalixdesk.STOP_LIVE_SYNC";
    public static final String ACTION_POLL_NOW = "com.scalixweb.scalixdesk.POLL_NOW";

    private static final String PREFS_NAME = "CapacitorStorage";
    private static final String DEFAULT_API_BASE = "https://scalixdesk.scalixweb.com/api";
    private static final String SERVICE_CHANNEL_ID = "scalix_sync_service_v1";
    private static final int SERVICE_NOTIFICATION_ID = 90001;
    private static final long POLL_INTERVAL_SECONDS = 15L;

    private ScheduledExecutorService scheduler;

    public static void startIfLoggedIn(Context context) {
        if (!hasActiveSession(context)) return;
        Context appCtx = context.getApplicationContext();
        Intent intent = new Intent(appCtx, NotificationKeepAliveService.class);
        intent.setAction(ACTION_START);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                appCtx.startForegroundService(intent);
            } else {
                appCtx.startService(intent);
            }
        } catch (Exception e) {
            Log.w(TAG, "Unable to start foreground service: " + e.getMessage());
        }
    }

    public static void stopService(Context context) {
        Context appCtx = context.getApplicationContext();
        Intent intent = new Intent(appCtx, NotificationKeepAliveService.class);
        intent.setAction(ACTION_STOP);
        try {
            appCtx.stopService(intent);
        } catch (Exception ignored) {
            // ignore
        }
    }

    public static boolean hasActiveSession(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String access = prefs.getString("scalixdesk_access_token", null);
        String refresh = prefs.getString("scalixdesk_refresh_token", null);
        String user = prefs.getString("scalixdesk_auth_user", null);
        return user != null && !user.isEmpty()
            && ((access != null && !access.isEmpty()) || (refresh != null && !refresh.isEmpty()));
    }

    @Override
    public void onCreate() {
        super.onCreate();
        ensureAllChannels(this);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : ACTION_START;

        if (ACTION_STOP.equals(action) || !hasActiveSession(this)) {
            stopPolling();
            stopForeground(STOP_FOREGROUND_REMOVE);
            stopSelf();
            return START_NOT_STICKY;
        }

        startForegroundCompat();
        startPolling();

        if (ACTION_POLL_NOW.equals(action) && scheduler != null && !scheduler.isShutdown()) {
            scheduler.execute(() -> pollNotificationsOnce(getApplicationContext()));
        }

        return START_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        super.onTaskRemoved(rootIntent);
        // Keep running if user swiped the app away from Recents while logged in
        if (hasActiveSession(this)) {
            NotificationSyncReceiver.scheduleNext(this, 10_000L);
        }
    }

    @Override
    public void onDestroy() {
        stopPolling();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void startForegroundCompat() {
        Notification notification = buildOngoingNotification();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(
                SERVICE_NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING
            );
        } else {
            startForeground(SERVICE_NOTIFICATION_ID, notification);
        }
    }

    private Notification buildOngoingNotification() {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pi = PendingIntent.getActivity(this, SERVICE_NOTIFICATION_ID, openIntent, piFlags);

        return new NotificationCompat.Builder(this, SERVICE_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_scalix)
            .setColor(Color.parseColor("#4F46E5"))
            .setContentTitle("ScalixDesk")
            .setContentText("Listening for daily updates & team alerts")
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setOngoing(true)
            .setSilent(true)
            .setShowWhen(false)
            .setContentIntent(pi)
            .build();
    }

    private synchronized void startPolling() {
        if (scheduler != null && !scheduler.isShutdown()) {
            return;
        }
        scheduler = Executors.newSingleThreadScheduledExecutor();
        scheduler.scheduleWithFixedDelay(
            () -> {
                try {
                    if (!hasActiveSession(getApplicationContext())) {
                        Log.i(TAG, "No active session; stopping live sync service");
                        stopSelf();
                        return;
                    }
                    pollNotificationsOnce(getApplicationContext());
                } catch (Exception e) {
                    Log.w(TAG, "Poll cycle error: " + e.getMessage());
                }
            },
            3L,
            POLL_INTERVAL_SECONDS,
            TimeUnit.SECONDS
        );
        Log.i(TAG, "Live notification sync started (every " + POLL_INTERVAL_SECONDS + "s)");
    }

    private synchronized void stopPolling() {
        if (scheduler != null) {
            scheduler.shutdownNow();
            scheduler = null;
        }
    }

    public static void pollNotificationsOnce(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
                return;
            }
        }

        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String accessToken = prefs.getString("scalixdesk_access_token", null);
        String refreshToken = prefs.getString("scalixdesk_refresh_token", null);
        String userJsonStr = prefs.getString("scalixdesk_auth_user", null);
        String apiBase = prefs.getString("scalix_api_base_url", DEFAULT_API_BASE);
        if (apiBase == null || apiBase.trim().isEmpty()) {
            apiBase = DEFAULT_API_BASE;
        }
        apiBase = apiBase.replaceAll("/+$", "");

        int userId = extractUserId(userJsonStr);
        if (userId <= 0) return;

        HttpResult res = null;
        if (accessToken != null && !accessToken.isEmpty()) {
            res = httpGet(apiBase + "/notifications?unreadOnly=true&limit=15", accessToken);
        }

        // Auto-refresh on 401 using stored refreshToken OR WebView CookieManager HttpOnly cookie
        if (res == null || res.code == 401) {
            String newAccess = tryRefreshToken(apiBase, refreshToken, prefs);
            if (newAccess != null && !newAccess.isEmpty()) {
                res = httpGet(apiBase + "/notifications?unreadOnly=true&limit=15", newAccess);
            }
        }

        if (res == null || res.code < 200 || res.code >= 300 || res.body == null) {
            Log.d(TAG, "Poll HTTP failed: status=" + (res != null ? res.code : -1));
            return;
        }

        try {
            JSONObject root = new JSONObject(res.body);
            JSONArray list = root.optJSONArray("notifications");
            if (list == null || list.length() == 0) {
                return;
            }

            String cursorKey = "scalix_last_seen_notif_" + userId;
            String storedCursor = prefs.getString(cursorKey, null);
            int lastSeenId = -1;
            if (storedCursor != null && !storedCursor.isEmpty()) {
                try {
                    lastSeenId = Integer.parseInt(storedCursor.trim());
                } catch (NumberFormatException ignored) {
                    lastSeenId = -1;
                }
            }

            int maxId = lastSeenId;
            for (int i = 0; i < list.length(); i++) {
                JSONObject item = list.optJSONObject(i);
                if (item != null) {
                    int id = item.optInt("id", 0);
                    if (id > maxId) maxId = id;
                }
            }

            if (lastSeenId < 0) {
                prefs.edit().putString(cursorKey, String.valueOf(maxId)).apply();
                return;
            }

            ensureAllChannels(context);
            NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager == null) return;

            int posted = 0;
            for (int i = list.length() - 1; i >= 0; i--) {
                JSONObject item = list.optJSONObject(i);
                if (item == null) continue;
                int id = item.optInt("id", 0);
                boolean isRead = item.optBoolean("isRead", false);
                if (isRead || id <= lastSeenId) continue;

                String type = item.optString("type", "");
                String title = item.optString("title", "ScalixDesk");
                String body = item.optString("body", "You have a new update.");
                JSONObject data = item.optJSONObject("data");
                String rawChannel = data != null ? data.optString("channelId", "") : "";
                String route = data != null ? data.optString("route", "") : "";
                String taskId = data != null ? data.optString("taskId", "") : "";

                String channelId = resolveChannelId(rawChannel, type);
                postDrawerNotification(context, manager, id, title, body, channelId, route, taskId, type);
                posted++;
                if (posted >= 8) break;
            }

            if (maxId > lastSeenId) {
                prefs.edit().putString(cursorKey, String.valueOf(maxId)).apply();
            }

            if (posted > 0) {
                Log.i(TAG, "Posted " + posted + " live notification(s) to drawer (cursor=" + maxId + ")");
            }
        } catch (Exception e) {
            Log.w(TAG, "Failed to parse notifications: " + e.getMessage());
        }
    }

    private static int extractUserId(String userJsonStr) {
        if (userJsonStr == null || userJsonStr.isEmpty()) return -1;
        try {
            return new JSONObject(userJsonStr).optInt("id", -1);
        } catch (Exception e) {
            return -1;
        }
    }

    private static String resolveChannelId(String rawChannel, String type) {
        if ("scalix_reminders_v3".equals(rawChannel)
            || "scalix_reminders_v2".equals(rawChannel)
            || "scalix_reminders".equals(rawChannel)
            || "DAILY_REMINDER".equals(type)) {
            return "scalix_reminders_v3";
        }
        if ("scalix_updates_v3".equals(rawChannel)
            || "scalix_updates_v2".equals(rawChannel)
            || "scalix_updates".equals(rawChannel)
            || "DAILY_UPDATE".equals(type)) {
            return "scalix_updates_v3";
        }
        return "scalix_tasks_v3";
    }

    private static void postDrawerNotification(
        Context context,
        NotificationManager manager,
        int notifId,
        String title,
        String body,
        String channelId,
        String route,
        String taskId,
        String type
    ) {
        Intent tapIntent = new Intent(context, MainActivity.class);
        tapIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        tapIntent.putExtra("scalix_notif_id", notifId);
        if (route != null && !route.isEmpty()) tapIntent.putExtra("scalix_route", route);
        if (taskId != null && !taskId.isEmpty()) tapIntent.putExtra("scalix_task_id", taskId);
        if (type != null && !type.isEmpty()) tapIntent.putExtra("scalix_type", type);

        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent contentIntent = PendingIntent.getActivity(context, notifId, tapIntent, piFlags);

        Uri defaultSound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, channelId)
            .setSmallIcon(R.drawable.ic_stat_scalix)
            .setColor(Color.parseColor("#4F46E5"))
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setDefaults(NotificationCompat.DEFAULT_VIBRATE | NotificationCompat.DEFAULT_LIGHTS)
            .setSound(defaultSound)
            .setContentIntent(contentIntent);

        manager.notify(notifId, builder.build());
    }

    public static void ensureAllChannels(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;

        // Silent minimal channel for the background sync service
        if (manager.getNotificationChannel(SERVICE_CHANNEL_ID) == null) {
            NotificationChannel svc = new NotificationChannel(
                SERVICE_CHANNEL_ID,
                "Background Sync Status",
                NotificationManager.IMPORTANCE_MIN
            );
            svc.setDescription("Keeps ScalixDesk daily update & task alerts active in the background");
            svc.setShowBadge(false);
            svc.enableLights(false);
            svc.enableVibration(false);
            svc.setSound(null, null);
            manager.createNotificationChannel(svc);
        }

        Uri defaultSoundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        AudioAttributes audioAttributes = new AudioAttributes.Builder()
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .build();

        createAlertChannelIfMissing(manager, "scalix_updates_v3", "Daily Work Updates",
            "Daily work update submissions and replies", defaultSoundUri, audioAttributes);
        createAlertChannelIfMissing(manager, "scalix_reminders_v3", "Daily Update Reminders",
            "High-priority reminders for daily work updates", defaultSoundUri, audioAttributes);
        createAlertChannelIfMissing(manager, "scalix_tasks_v3", "Task Assignments & Updates",
            "Task assignments, status changes, and comments", defaultSoundUri, audioAttributes);
    }

    private static void createAlertChannelIfMissing(
        NotificationManager manager,
        String id,
        String name,
        String description,
        Uri soundUri,
        AudioAttributes audioAttributes
    ) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        if (manager.getNotificationChannel(id) != null) return;
        NotificationChannel ch = new NotificationChannel(id, name, NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription(description);
        ch.enableVibration(true);
        ch.enableLights(true);
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        if (soundUri != null) {
            ch.setSound(soundUri, audioAttributes);
        }
        manager.createNotificationChannel(ch);
    }

    private static String tryRefreshToken(String apiBase, String refreshToken, SharedPreferences prefs) {
        HttpURLConnection conn = null;
        try {
            String refreshUrl = apiBase + "/auth/refresh";
            URL url = new URL(refreshUrl);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(10_000);
            conn.setReadTimeout(10_000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setRequestProperty("Accept", "application/json");

            // Forward WebView HttpOnly refresh cookie if present
            try {
                String cookies = CookieManager.getInstance().getCookie(refreshUrl);
                if (cookies != null && !cookies.isEmpty()) {
                    conn.setRequestProperty("Cookie", cookies);
                }
            } catch (Exception ignored) {
                // CookieManager may not be initialized in headless boot context
            }

            JSONObject body = new JSONObject();
            if (refreshToken != null && !refreshToken.isEmpty()) {
                body.put("refreshToken", refreshToken);
            }
            body.put("clientPlatform", "mobile");
            body.put("deviceName", "Android App");

            try (OutputStream os = conn.getOutputStream()) {
                os.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }

            int code = conn.getResponseCode();
            if (code >= 200 && code < 300) {
                String respStr = readStream(conn.getInputStream());
                JSONObject json = new JSONObject(respStr);
                String newAccess = json.optString("accessToken", "");
                String newRefresh = json.optString("refreshToken", "");
                if (!newAccess.isEmpty()) {
                    SharedPreferences.Editor editor = prefs.edit().putString("scalixdesk_access_token", newAccess);
                    if (!newRefresh.isEmpty()) {
                        editor.putString("scalixdesk_refresh_token", newRefresh);
                    }
                    editor.apply();
                    Log.i(TAG, "Refreshed access token in background");
                    return newAccess;
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "Background token refresh failed: " + e.getMessage());
        } finally {
            if (conn != null) conn.disconnect();
        }
        return null;
    }

    private static HttpResult httpGet(String urlStr, String bearerToken) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlStr);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(10_000);
            conn.setReadTimeout(10_000);
            conn.setRequestProperty("Authorization", "Bearer " + bearerToken);
            conn.setRequestProperty("Accept", "application/json");

            int code = conn.getResponseCode();
            InputStream stream = (code >= 200 && code < 300) ? conn.getInputStream() : conn.getErrorStream();
            String body = stream != null ? readStream(stream) : null;
            return new HttpResult(code, body);
        } catch (Exception e) {
            return new HttpResult(-1, null);
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static String readStream(InputStream is) throws Exception {
        StringBuilder sb = new StringBuilder();
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) {
                sb.append(line);
            }
        }
        return sb.toString();
    }

    private static final class HttpResult {
        final int code;
        final String body;
        HttpResult(int code, String body) {
            this.code = code;
            this.body = body;
        }
    }
}
