#!/usr/bin/env bash
# Instala el APK en el emulador, lo abre y lo prueba contra una consola simulada en el runner.
set -uo pipefail
APK=$(ls mobile/dist/*.apk | head -1)
adb install -r "$APK"
adb logcat -c
adb shell am start -n io.github.rfc12.companion360/.MainActivity
for i in $(seq 1 40); do
  SOCK=$(adb shell cat /proc/net/unix 2>/dev/null | grep -o 'webview_devtools_remote_[0-9]*' | head -1)
  [ -n "$SOCK" ] && break
  sleep 2
done
echo "socket del WebView: ${SOCK:-ninguno}"
adb forward tcp:9222 "localabstract:$SOCK"
timeout 420 sudo -E env "PATH=$PATH" node mobile/test/android-device.e2e.js
RC=$?
echo "----- logcat (Node y la app) -----"
adb logcat -d | grep -iE 'nodejs|NODEJS-MOBILE|Capacitor|companion360|AndroidRuntime' | tail -120
exit $RC
