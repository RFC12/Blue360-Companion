package io.github.rfc12.companion360;

import android.Manifest;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/** Transferencias en segundo plano: start/update/finish del servicio con aviso (ver TransferService). */
@CapacitorPlugin(name = "BackgroundWork", permissions = { @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS }) })
public class BackgroundWorkPlugin extends Plugin {
    private boolean running = false;

    @PluginMethod
    public void start(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "afterPermission");
            return;
        }
        doStart(call);
    }

    @PermissionCallback
    private void afterPermission(PluginCall call) { doStart(call); }

    private void doStart(PluginCall call) {
        Context ctx = getContext();
        Intent i = new Intent(ctx, TransferService.class);
        i.putExtra("title", call.getString("title", "360 Companion"));
        i.putExtra("text", call.getString("text", "Preparando…"));
        try {
            ContextCompat.startForegroundService(ctx, i);
            running = true;
            call.resolve();
        } catch (Exception e) { call.reject(e.getMessage()); }
    }

    @PluginMethod
    public void update(PluginCall call) {
        if (!running) { call.resolve(); return; }
        Context ctx = getContext();
        try {
            NotificationManagerCompat.from(ctx).notify(TransferService.ID, TransferService.progress(ctx, call.getString("title", "360 Companion"), call.getString("text", ""), call.getInt("percent", -1)));
        } catch (SecurityException ignored) { }
        call.resolve();
    }

    @PluginMethod
    public void finish(PluginCall call) {
        Context ctx = getContext();
        ctx.stopService(new Intent(ctx, TransferService.class));
        running = false;
        String title = call.getString("title", null);
        if (title != null) {
            TransferService.channels(ctx);
            NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, TransferService.CHANNEL_DONE)
                .setSmallIcon(call.getBoolean("ok", true) ? android.R.drawable.stat_sys_upload_done : android.R.drawable.stat_notify_error)
                .setContentTitle(title)
                .setContentText(call.getString("text", ""))
                .setStyle(new NotificationCompat.BigTextStyle().bigText(call.getString("text", "")))
                .setAutoCancel(true)
                .setContentIntent(TransferService.openApp(ctx));
            try { NotificationManagerCompat.from(ctx).notify(TransferService.ID_DONE, b.build()); } catch (SecurityException ignored) { }
        }
        call.resolve();
    }
}
