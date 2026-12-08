package com.scalixweb.scalixdesk;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.SystemClock;
import android.util.Log;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Backup wake-up receiver for BOOT_COMPLETED, app updates, and task removal.
 * Ensures NotificationKeepAliveService is restarted and triggers an immediate poll.
 */
public class NotificationSyncReceiver extends BroadcastReceiver {
    private static final String TAG = "ScalixBgSync";
    public static final String ACTION_SYNC = "com.scalixweb.scalixdesk.ACTION_SYNC_NOTIFICATIONS";
    private static final int ALARM_REQUEST_CODE = 42071;
    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();

    @Override
    public void onReceive(Context context, Intent intent) {
        final Context appCtx = context.getApplicationContext();
        final PendingResult pendingResult = goAsync();

        EXECUTOR.execute(() -> {
            try {
                if (NotificationKeepAliveService.hasActiveSession(appCtx)) {
                    NotificationKeepAliveService.startIfLoggedIn(appCtx);
                    NotificationKeepAliveService.pollNotificationsOnce(appCtx);
                }
            } catch (Exception e) {
                Log.w(TAG, "Backup sync receiver error: " + e.getMessage());
            } finally {
                pendingResult.finish();
            }
        });
    }

    public static void scheduleNext(Context context, long delayMs) {
        Context appCtx = context.getApplicationContext();
        AlarmManager am = (AlarmManager) appCtx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;

        Intent intent = new Intent(appCtx, NotificationSyncReceiver.class);
        intent.setAction(ACTION_SYNC);

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pi = PendingIntent.getBroadcast(appCtx, ALARM_REQUEST_CODE, intent, flags);
        long triggerAt = SystemClock.elapsedRealtime() + Math.max(5_000L, delayMs);

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
            } else {
                am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
            }
        } catch (Exception e) {
            Log.w(TAG, "Failed to schedule backup alarm: " + e.getMessage());
        }
    }
}
