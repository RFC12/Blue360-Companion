package io.github.rfc12.companion360;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import androidx.core.app.NotificationCompat;

/**
 * Mantiene viva una transferencia larga (instalar, pasar a GOD...) con la pantalla apagada o la app en segundo plano:
 * servicio en primer plano con su aviso de progreso, la CPU despierta y el Wi-Fi en modo de alto rendimiento
 * (con el ahorro de energia del Wi-Fi la subida a la consola iba a menos de 1 MB/s).
 */
public class TransferService extends Service {
    static final String CHANNEL = "transferencias";
    static final String CHANNEL_DONE = "terminadas";
    static final int ID = 3601;
    static final int ID_DONE = 3602;
    private PowerManager.WakeLock wake;
    private WifiManager.WifiLock wifi;

    static void channels(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        NotificationChannel c = new NotificationChannel(CHANNEL, "Transferencias a la consola", NotificationManager.IMPORTANCE_LOW);
        c.setDescription("Progreso de instalaciones y conversiones a GOD");
        nm.createNotificationChannel(c);
        NotificationChannel d = new NotificationChannel(CHANNEL_DONE, "Transferencias terminadas", NotificationManager.IMPORTANCE_DEFAULT);
        d.setDescription("Aviso cuando termina una instalación o una conversión");
        nm.createNotificationChannel(d);
    }

    static PendingIntent openApp(Context ctx) {
        Intent i = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        if (i == null) i = new Intent();
        i.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(ctx, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static Notification progress(Context ctx, String title, String text, int pct) {
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(android.R.drawable.stat_sys_upload)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(openApp(ctx));
        if (pct >= 0) b.setProgress(100, pct, false); else b.setProgress(0, 0, true);
        return b.build();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        channels(this);
        String title = intent != null && intent.getStringExtra("title") != null ? intent.getStringExtra("title") : "360 Companion";
        String text = intent != null && intent.getStringExtra("text") != null ? intent.getStringExtra("text") : "Preparando…";
        Notification n = progress(this, title, text, -1);
        if (Build.VERSION.SDK_INT >= 29) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        else startForeground(ID, n);
        try {
            if (wake == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "companion360:transfer");
                wake.setReferenceCounted(false);
                wake.acquire(6 * 60 * 60 * 1000L);
            }
            if (wifi == null) {
                WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                int mode = Build.VERSION.SDK_INT >= 29 ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
                wifi = wm.createWifiLock(mode, "companion360:transfer");
                wifi.setReferenceCounted(false);
                wifi.acquire();
            }
        } catch (Exception ignored) { }
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        try { if (wake != null && wake.isHeld()) wake.release(); } catch (Exception ignored) { }
        try { if (wifi != null && wifi.isHeld()) wifi.release(); } catch (Exception ignored) { }
        wake = null; wifi = null;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
