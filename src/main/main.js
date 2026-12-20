'use strict';
/*
 * Proceso principal de 360 Companion para Windows. La logica vive en handlers.js (compartida con Android);
 * aqui solo esta lo propio de Electron: la ventana, los dialogos, el cifrado de contrasenas y las actualizaciones.
 */
const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage } = require('electron');
const path = require('node:path');
const updater = require('./updater');
const { register } = require('./handlers');

// La carpeta de datos se mantiene aunque la app cambio de nombre (Blue360 Companion -> 360 Companion):
// asi se conservan consolas guardadas, biblioteca, caratulas y respaldos.
if (!app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData', path.join(app.getPath('appData'), 'Blue360 Companion'));

/*
 * Motor grafico (Ajustes > Rendimiento de la app): Chromium dibuja la interfaz con ANGLE sobre DirectX 11 en Windows.
 * Se puede pedir Vulkan u OpenGL. Se aplica al arrancar; si el motor elegido falla, Chromium vuelve solo al de siempre.
 */
const GPU_BACKENDS = { vulkan: 'vulkan', d3d11: 'd3d11', gl: 'gl' };
const gpuPrefFile = () => path.join(app.getPath('userData'), 'motor-grafico.json');
function readGpuPref() { try { return JSON.parse(require('node:fs').readFileSync(gpuPrefFile(), 'utf8')).backend || 'auto'; } catch (_) { return 'auto'; } }
const gpuBackend = readGpuPref();
if (GPU_BACKENDS[gpuBackend]) {
  app.commandLine.appendSwitch('use-angle', GPU_BACKENDS[gpuBackend]);
  if (gpuBackend === 'vulkan') { app.commandLine.appendSwitch('enable-features', 'Vulkan,DefaultANGLEVulkan,VulkanFromANGLE'); app.commandLine.appendSwitch('use-vulkan'); }
}

let win = null;
let mini = null;

/** Ventana flotante de FPS: pequena, siempre encima, se puede arrastrar. */
function openMini() {
  if (mini && !mini.isDestroyed()) { mini.close(); mini = null; return false; }
  mini = new BrowserWindow({
    width: 236, height: 132, minWidth: 180, minHeight: 90, alwaysOnTop: true, frame: false, resizable: true, skipTaskbar: false,
    transparent: false, backgroundColor: '#0b0f0b', title: '360 Companion · FPS', fullscreenable: false,
    icon: path.join(__dirname, '..', 'renderer', 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  mini.setAlwaysOnTop(true, 'screen-saver');
  mini.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'), { hash: 'mini' });
  mini.on('closed', () => { mini = null; });
  return true;
}

function createWindow() {
  // Solo se permite el microfono/entrada de audio (para escuchar la consola por la entrada de linea o una capturadora)
  const { session } = require('electron');
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb, details) => {
    cb(permission === 'media' && (!details.mediaTypes || details.mediaTypes.every((t) => t === 'audio')));
  });
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');

  win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 380,
    minHeight: 600,
    backgroundColor: '#0b0f0b',
    title: '360 Companion',
    icon: path.join(__dirname, '..', 'renderer', 'assets', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  // Los enlaces externos se abren en el navegador, nunca dentro de la app
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

const platform = {
  name: 'windows',
  version: app.getVersion(),
  dataDir: () => app.getPath('userData'),
  assetsDir: path.join(__dirname, '..', 'renderer', 'assets'),
  encrypt: (text) => (safeStorage.isEncryptionAvailable() ? { enc: safeStorage.encryptString(text).toString('base64') } : null),
  decrypt: (blob) => {
    if (!safeStorage.isEncryptionAvailable()) return null;
    try { return safeStorage.decryptString(Buffer.from(blob.enc, 'base64')); } catch (_) { return null; }
  },
  send: (channel, payload) => {
    if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
    if (mini && !mini.isDestroyed() && channel === 'perf') mini.webContents.send(channel, payload);
  },
  openMini,
  handle: (name, fn) => ipcMain.handle(name, (_e, ...args) => fn(...args)),
  showOpenDialog: (opts) => dialog.showOpenDialog(win, opts),
  showSaveDialog: (opts) => dialog.showSaveDialog(win, opts),
  openExternal: (url) => shell.openExternal(url),
  openPath: (p) => shell.openPath(p),
  showItemInFolder: (p) => shell.showItemInFolder(p),
  fullscreen: () => { if (win) win.setFullScreen(!win.isFullScreen()); return win ? win.isFullScreen() : false; },
  updater,
};

let ctx = null;
if (process.platform === 'win32') app.setAppUserModelId('io.github.rfc12.blue360companion'); // avisos de Windows con el nombre de la app
app.whenReady().then(() => {
  // Solo en las pruebas automaticas de Linux (sin llavero): permite guardar la contrasena para probar la conexion automatica
  if (process.env.COMPANION_E2E === '1' && process.platform === 'linux' && safeStorage.setUsePlainTextEncryption) safeStorage.setUsePlainTextEncryption(true);
  ctx = register(platform);
  ipcMain.handle('gpu:get', async () => {
    let info = null;
    try { info = await app.getGPUInfo('basic'); } catch (_) {}
    const dev = info && info.gpuDevice ? info.gpuDevice.find((d) => d.active) || info.gpuDevice[0] : null;
    const st = app.getGPUFeatureStatus();
    return { backend: gpuBackend, saved: readGpuPref(), status: st, vulkan: st.vulkan || null, gl: st.webgl, renderer: info && info.auxAttributes ? info.auxAttributes.glRenderer || null : null, device: dev ? { vendor: dev.vendorString || dev.vendorId, name: dev.deviceString || dev.deviceId } : null };
  });
  ipcMain.handle('gpu:set', (_e, backend) => {
    const b = GPU_BACKENDS[backend] ? backend : 'auto';
    require('node:fs').writeFileSync(gpuPrefFile(), JSON.stringify({ backend: b }));
    return { backend: b, restart: b !== gpuBackend };
  });
  ipcMain.handle('app:relaunch', () => { app.relaunch(); app.exit(0); });
  createWindow();
  updater.init((p) => platform.send('update', p));
});
app.on('window-all-closed', async () => { if (ctx) await ctx.ftp.disconnect(); app.quit(); });
