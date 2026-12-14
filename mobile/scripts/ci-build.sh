#!/usr/bin/env bash
# Compila el APK de Android (lo usan los workflows de GitHub Actions).
# Con ANDROID_KEYSTORE_B64 y ANDROID_KEYSTORE_PASS (secretos del repositorio) sale firmado para release;
# sin ellos, firmado con la clave de depuracion (se instala igual, pero las versiones nuevas piden desinstalar antes).
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION=$(node -p "require('../package.json').version")
npm ci --no-audit --no-fund
node scripts/build-www.js
rm -rf android
npx cap add android
npx cap sync android
if [ -n "${ANDROID_KEYSTORE_B64:-}" ] && [ -n "${ANDROID_KEYSTORE_PASS:-}" ]; then
  echo "$ANDROID_KEYSTORE_B64" | base64 -d > "$RUNNER_TEMP/companion360.jks"
  export ANDROID_KEYSTORE="$RUNNER_TEMP/companion360.jks"
  TASK=assembleRelease; KIND=release
else
  TASK=assembleDebug; KIND=debug
fi
node scripts/prepare-android.js
(cd android && chmod +x gradlew && ./gradlew --no-daemon "$TASK")
mkdir -p dist
APK=$(ls android/app/build/outputs/apk/$KIND/*.apk | head -1)
cp "$APK" "dist/360-Companion-$VERSION.apk"
ls -la dist
echo "apk=mobile/dist/360-Companion-$VERSION.apk" >> "${GITHUB_OUTPUT:-/dev/null}"
echo "kind=$KIND" >> "${GITHUB_OUTPUT:-/dev/null}"
