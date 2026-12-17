package io.github.rfc12.companion360;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Actualizaciones dentro de la app: descarga el APK de GitHub Releases (solo de este repositorio) a la cache privada
 * de la app, comprueba que es 360 Companion y abre el instalador de Android. Android solo instala la actualizacion si
 * esta firmada con la misma clave que la app instalada.
 */
@CapacitorPlugin(name = "ApkUpdater")
public class ApkUpdaterPlugin extends Plugin {
    private static final String ALLOWED = "https://github.com/RFC12/Blue360-Companion/releases/download/";
    private File apk;
    private String apkUrl;

    @PluginMethod
    public void download(PluginCall call) {
        final String url = call.getString("url");
        if (url == null || !url.startsWith(ALLOWED) || !url.endsWith(".apk")) {
            call.reject("Direccion de actualizacion no permitida");
            return;
        }
        if (apk != null && apk.exists() && url.equals(apkUrl)) {
            JSObject r = new JSObject();
            r.put("size", apk.length());
            call.resolve(r);
            return;
        }
        new Thread(() -> {
            File out = null;
            try {
                File dir = new File(getContext().getCacheDir(), "actualizacion");
                if (!dir.exists() && !dir.mkdirs()) throw new IOException("No se pudo preparar la carpeta de descarga");
                File[] old = dir.listFiles();
                if (old != null) for (File f : old) f.delete();
                out = new File(dir, "360-Companion.apk");
                HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                c.setInstanceFollowRedirects(true);
                c.setConnectTimeout(20000);
                c.setReadTimeout(30000);
                c.setRequestProperty("User-Agent", "360Companion-Android");
                int code = c.getResponseCode();
                if (code != 200) throw new IOException("GitHub respondio " + code);
                long total = c.getContentLengthLong();
                long done = 0;
                long last = 0;
                long t0 = System.currentTimeMillis();
                try (InputStream in = c.getInputStream(); OutputStream os = new FileOutputStream(out)) {
                    byte[] b = new byte[65536];
                    int n;
                    while ((n = in.read(b)) > 0) {
                        os.write(b, 0, n);
                        done += n;
                        long now = System.currentTimeMillis();
                        if (now - last > 300) {
                            last = now;
                            JSObject p = new JSObject();
                            p.put("transferred", done);
                            p.put("total", total);
                            p.put("bytesPerSecond", done * 1000.0 / Math.max(1, now - t0));
                            notifyListeners("progress", p);
                        }
                    }
                } finally {
                    c.disconnect();
                }
                if (total > 0 && done != total) throw new IOException("La descarga se corto; vuelve a intentarlo");
                PackageInfo pi = getContext().getPackageManager().getPackageArchiveInfo(out.getPath(), 0);
                if (pi == null || !getContext().getPackageName().equals(pi.packageName)) {
                    throw new IOException("El archivo descargado no es una actualizacion de 360 Companion");
                }
                apk = out;
                apkUrl = url;
                JSObject r = new JSObject();
                r.put("size", done);
                r.put("version", pi.versionName);
                call.resolve(r);
            } catch (Exception e) {
                if (out != null) out.delete();
                call.reject(e.getMessage() != null ? e.getMessage() : e.toString());
            }
        }).start();
    }

    @PluginMethod
    public void install(PluginCall call) {
        Context ctx = getContext();
        if (apk == null || !apk.exists()) {
            call.reject("Primero descarga la actualizacion");
            return;
        }
        JSObject r = new JSObject();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !ctx.getPackageManager().canRequestPackageInstalls()) {
            Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + ctx.getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(i);
            r.put("needsPermission", true);
            call.resolve(r);
            return;
        }
        Uri uri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", apk);
        Intent i = new Intent(Intent.ACTION_VIEW);
        i.setDataAndType(uri, "application/vnd.android.package-archive");
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        ctx.startActivity(i);
        r.put("needsPermission", false);
        call.resolve(r);
    }

    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject r = new JSObject();
        r.put("allowed", Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getContext().getPackageManager().canRequestPackageInstalls());
        call.resolve(r);
    }
}
