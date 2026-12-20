'use strict';
/*
 * Ajusta el proyecto Android generado por "npx cap add android":
 * version (de package.json de la raiz), iconos 360, solo arm64, y firma si hay almacen de claves.
 *   ANDROID_KEYSTORE=ruta  ANDROID_KEYSTORE_PASS=...  ANDROID_KEY_ALIAS=companion360  node scripts/prepare-android.js
 */
const fs = require('fs');
const path = require('path');

const MOB = path.resolve(__dirname, '..');
const APP = path.join(MOB, 'android', 'app');
const ROOT_PKG = JSON.parse(fs.readFileSync(path.join(MOB, '..', 'package.json'), 'utf8'));
const [ma, mi, pa] = ROOT_PKG.version.split('.').map((n) => parseInt(n, 10) || 0);
const versionCode = ma * 10000 + mi * 100 + pa;

const gradlePath = path.join(APP, 'build.gradle');
let g = fs.readFileSync(gradlePath, 'utf8');
g = g.replace(/versionCode \d+/, `versionCode ${versionCode}`).replace(/versionName "[^"]*"/, `versionName "${ROOT_PKG.version}"`);
// nodejs-mobile pesa ~60 MB por arquitectura: solo arm64 (casi todos los moviles desde 2017)
// (ANDROID_ABIS permite anadir x86_64 para probar en el emulador de GitHub Actions)
const abis = (process.env.ANDROID_ABIS || 'arm64-v8a').split(',').map((x) => `'${x.trim()}'`).join(', ');
if (!g.includes('abiFilters')) g = g.replace(/defaultConfig \{/, `defaultConfig {\n        ndk { abiFilters ${abis} }`);
if (process.env.ANDROID_KEYSTORE) {
  const ks = path.resolve(process.env.ANDROID_KEYSTORE).replace(/\\/g, '/');
  if (!g.includes('signingConfigs')) {
    g = g.replace(/android \{/, `android {
    signingConfigs {
        release {
            storeFile file("${ks}")
            storePassword System.getenv("ANDROID_KEYSTORE_PASS")
            keyAlias System.getenv("ANDROID_KEY_ALIAS") ?: "companion360"
            keyPassword System.getenv("ANDROID_KEYSTORE_PASS")
        }
    }`);
    g = g.replace(/buildTypes \{\s*release \{/, 'buildTypes {\n        release {\n            signingConfig signingConfigs.release');
  }
}
fs.writeFileSync(gradlePath, g);

// actualizaciones dentro de la app: plugin nativo que descarga el APK de GitHub y abre el instalador de Android
const javaDir = path.join(APP, 'src', 'main', 'java', 'io', 'github', 'rfc12', 'companion360');
fs.copyFileSync(path.join(MOB, 'native', 'ApkUpdaterPlugin.java'), path.join(javaDir, 'ApkUpdaterPlugin.java'));
// encender la Xbox 360 con el emisor de infrarrojos del telefono
fs.copyFileSync(path.join(MOB, 'native', 'IrPowerPlugin.java'), path.join(javaDir, 'IrPowerPlugin.java'));
// leer los juegos, RAR e ISO del telefono (Descargas, SD) para instalarlos en la consola
fs.copyFileSync(path.join(MOB, 'native', 'StorageAccessPlugin.java'), path.join(javaDir, 'StorageAccessPlugin.java'));
// transferencias largas en segundo plano (aviso con progreso, Wi-Fi a toda velocidad)
fs.copyFileSync(path.join(MOB, 'native', 'TransferService.java'), path.join(javaDir, 'TransferService.java'));
fs.copyFileSync(path.join(MOB, 'native', 'BackgroundWorkPlugin.java'), path.join(javaDir, 'BackgroundWorkPlugin.java'));
fs.writeFileSync(path.join(javaDir, 'MainActivity.java'), `package io.github.rfc12.companion360;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ApkUpdaterPlugin.class);
        registerPlugin(IrPowerPlugin.class);
        registerPlugin(StorageAccessPlugin.class);
        registerPlugin(BackgroundWorkPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
`);
const manifestPath = path.join(APP, 'src', 'main', 'AndroidManifest.xml');
let mf = fs.readFileSync(manifestPath, 'utf8');
if (!mf.includes('REQUEST_INSTALL_PACKAGES')) mf = mf.replace('<uses-permission android:name="android.permission.INTERNET" />', '<uses-permission android:name="android.permission.INTERNET" />\n    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />\n    <uses-permission android:name="android.permission.CAMERA" />\n    <uses-feature android:name="android.hardware.camera" android:required="false" />\n    <uses-permission android:name="android.permission.TRANSMIT_IR" />\n    <uses-feature android:name="android.hardware.consumerir" android:required="false" />\n    <uses-permission android:name="android.permission.MANAGE_EXTERNAL_STORAGE" />\n    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />\n    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />\n    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />\n    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_DATA_SYNC" />\n    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />\n    <uses-permission android:name="android.permission.WAKE_LOCK" />\n    <uses-permission android:name="android.permission.ACCESS_WIFI_STATE" />');
if (!mf.includes('TransferService')) mf = mf.replace('</application>', '    <service android:name=".TransferService" android:exported="false" android:foregroundServiceType="dataSync" />\n    </application>');
// Android 10: acceso clasico a /storage/emulated/0 (en 11+ lo da «Acceso a todos los archivos»)
if (!mf.includes('requestLegacyExternalStorage')) mf = mf.replace('<application', '<application\n        android:requestLegacyExternalStorage="true"');
if (!mf.includes('REQUEST_INSTALL_PACKAGES')) throw new Error('No se pudo anadir el permiso de instalar actualizaciones al manifiesto');
fs.writeFileSync(manifestPath, mf);

// iconos
const res = path.join(APP, 'src', 'main', 'res');
fs.mkdirSync(path.join(res, 'xml'), { recursive: true });
fs.writeFileSync(path.join(res, 'xml', 'file_paths.xml'), '<?xml version="1.0" encoding="utf-8"?>\n<paths>\n    <cache-path name="actualizacion" path="actualizacion/" />\n</paths>\n');
fs.cpSync(path.join(MOB, 'res'), res, { recursive: true });

// Verificacion de desarrollador de Android (Play Protect): Google entrega un fragmento que debe ir en
// assets/adi-registration.properties de un APK firmado con la clave de release para registrar el paquete.
// Se toma del secreto ANDROID_ADI_SNIPPET o del archivo mobile/adi-registration.properties.
{
  const repoFile = path.join(MOB, 'adi-registration.properties');
  const snippet = (process.env.ANDROID_ADI_SNIPPET || (fs.existsSync(repoFile) ? fs.readFileSync(repoFile, 'utf8') : '')).trim();
  if (snippet) {
    const assets = path.join(APP, 'src', 'main', 'assets');
    fs.mkdirSync(assets, { recursive: true });
    fs.writeFileSync(path.join(assets, 'adi-registration.properties'), snippet + '\n');
    console.log('Fragmento de verificacion de Android incluido (assets/adi-registration.properties)');
  }
}

// nombre visible
const strings = path.join(res, 'values', 'strings.xml');
let s = fs.readFileSync(strings, 'utf8');
s = s.replace(/<string name="app_name">[^<]*<\/string>/, '<string name="app_name">360 Companion</string>').replace(/<string name="title_activity_main">[^<]*<\/string>/, '<string name="title_activity_main">360 Companion</string>');
fs.writeFileSync(strings, s);

console.log(`Android listo: ${ROOT_PKG.version} (versionCode ${versionCode})${process.env.ANDROID_KEYSTORE ? ', firma de release' : ', sin firma de release'}`);
