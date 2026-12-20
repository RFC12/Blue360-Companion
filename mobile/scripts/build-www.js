'use strict';
/*
 * Arma mobile/www con la MISMA interfaz y logica que la app de Windows:
 *   www/            <- src/renderer (+ preload.js y el puente android-shim.js)
 *   www/nodejs/     <- src/core, src/main/handlers.js, data/, y basic-ftp, sql.js, fflate, hash-wasm, smol-toml
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const MOB = path.resolve(__dirname, '..');
const WWW = path.join(MOB, 'www');
const NODE = path.join(WWW, 'nodejs');
const cp = (a, b) => fs.cpSync(a, b, { recursive: true });

fs.rmSync(WWW, { recursive: true, force: true });
cp(path.join(ROOT, 'src', 'renderer'), WWW);
cp(path.join(ROOT, 'src', 'main', 'preload.js'), path.join(WWW, 'js', 'preload.js'));
cp(path.join(MOB, 'web', 'android-shim.js'), path.join(WWW, 'js', 'android-shim.js'));
// La API de plugins de Capacitor (registerPlugin): el WebView solo trae el puente nativo
cp(path.join(MOB, 'node_modules', '@capacitor', 'core', 'dist', 'capacitor.js'), path.join(WWW, 'js', 'capacitor.js'));

// index.html: el puente y preload.js antes que el resto; CSP compatible con el inyector de Capacitor
const indexPath = path.join(WWW, 'index.html');
let html = fs.readFileSync(indexPath, 'utf8');
if (!html.includes('<script src="i18n.js"></script>')) throw new Error('index.html cambio: no encuentro i18n.js');
html = html.replace('<script src="i18n.js"></script>', '<script src="js/capacitor.js"></script>\n  <script src="js/android-shim.js"></script>\n  <script src="js/preload.js"></script>\n  <script src="i18n.js"></script>');
html = html.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'");
fs.writeFileSync(indexPath, html);

// Node: la logica compartida
cp(path.join(ROOT, 'src', 'core'), path.join(NODE, 'src', 'core'));
fs.mkdirSync(path.join(NODE, 'src', 'main'), { recursive: true });
cp(path.join(ROOT, 'src', 'main', 'handlers.js'), path.join(NODE, 'src', 'main', 'handlers.js'));
cp(path.join(ROOT, 'data'), path.join(NODE, 'data'));
fs.mkdirSync(path.join(NODE, 'assets'), { recursive: true });
cp(path.join(ROOT, 'src', 'renderer', 'assets', 'script-icon.png'), path.join(NODE, 'assets', 'script-icon.png'));
cp(path.join(MOB, 'nodejs', 'main.js'), path.join(NODE, 'main.js'));
const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
fs.writeFileSync(path.join(NODE, 'app.json'), JSON.stringify({ version: rootPkg.version }));
fs.writeFileSync(path.join(NODE, 'package.json'), JSON.stringify({ name: 'companion360-node', private: true, main: 'main.js' }, null, 2));
for (const dep of ['basic-ftp', 'sql.js', 'fflate', 'hash-wasm', 'smol-toml', 'ws', 'node-unrar-js']) {
  const src = path.join(ROOT, 'node_modules', dep);
  if (!fs.existsSync(src)) throw new Error(`Falta ${dep}: ejecuta npm ci en la raiz`);
  cp(src, path.join(NODE, 'node_modules', dep));
}
// sql.js: solo hace falta la version de Node con WebAssembly
const sqlDist = path.join(NODE, 'node_modules', 'sql.js', 'dist');
for (const f of fs.readdirSync(sqlDist)) if (!/^sql-wasm\.(js|wasm)$/.test(f)) fs.rmSync(path.join(sqlDist, f), { recursive: true, force: true });

const size = (d) => fs.readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? size(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size), 0);
console.log(`www listo (${(size(WWW) / 1048576).toFixed(1)} MB), version ${rootPkg.version}`);
