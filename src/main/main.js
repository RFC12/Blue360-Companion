'use strict';
/*
 * Proceso principal de Blue360 Companion. Todo el FTP, la red y el disco ocurren aqui; la ventana solo recibe
 * resultados por IPC (contextIsolation, sin Node en la interfaz).
 */
const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const fss = require('node:fs');
const { XboxFtp } = require('../core/xboxftp');
const discover = require('../core/discover');
const b360 = require('../core/blue360');
const { parseXex, HEAD_BYTES } = require('../core/xex');

const ftp = new XboxFtp();
let win = null;

const dataDir = () => app.getPath('userData');
const settingsFile = () => path.join(dataDir(), 'ajustes.json');
const backupsRoot = () => path.join(dataDir(), 'respaldos');

/* ---------------- Ajustes y credenciales ---------------- */
function loadSettings() {
  try { return JSON.parse(fss.readFileSync(settingsFile(), 'utf8')); } catch (_) { return { consoles: [], lang: 'es' }; }
}
function saveSettings(s) {
  fss.mkdirSync(dataDir(), { recursive: true });
  fss.writeFileSync(settingsFile(), JSON.stringify(s, null, 2));
}
function encrypt(text) {
  if (!text) return null;
  return safeStorage.isEncryptionAvailable() ? { enc: safeStorage.encryptString(text).toString('base64') } : null;
}
function decrypt(blob) {
  if (!blob || !blob.enc || !safeStorage.isEncryptionAvailable()) return null;
  try { return safeStorage.decryptString(Buffer.from(blob.enc, 'base64')); } catch (_) { return null; }
}

/* ---------------- Respaldos locales ---------------- */
let session = null; // carpeta de respaldos de la operacion en curso
function newBackupSession(label) {
  const host = ftp.target ? ftp.target.host : 'consola';
  session = path.join(backupsRoot(), host.replace(/[^\w.-]/g, '_'), `${b360.stamp()}_${label}`);
  return session;
}
/** Guarda la copia y anota en manifiesto.json de donde salio, para poder devolverla a su sitio exacto. */
async function backupFile(name, buf, remotePath) {
  if (!session) newBackupSession('cambio');
  await fs.mkdir(session, { recursive: true });
  await fs.writeFile(path.join(session, name), buf);
  const mf = path.join(session, 'manifiesto.json');
  let m = {};
  try { m = JSON.parse(await fs.readFile(mf, 'utf8')); } catch (_) { /* primero */ }
  m[name] = { remote: remotePath, size: buf.length, sha256: b360.sha256(buf), when: new Date().toISOString() };
  await fs.writeFile(mf, JSON.stringify(m, null, 2));
}

/* ---------------- Ventana ---------------- */
function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1040,
    minHeight: 680,
    backgroundColor: '#EEF1F4',
    title: 'Blue360 Companion',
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
  ftp.onProgress = (info) => { if (win) win.webContents.send('progress', { bytes: info.bytes, name: info.name, type: info.type }); };
}

function send(channel, payload) { if (win) win.webContents.send(channel, payload); }

/** Envuelve cada manejador: los errores llegan a la interfaz como {error} con un mensaje legible. */
function handle(name, fn) {
  ipcMain.handle(name, async (_e, ...args) => {
    try { return { ok: true, data: await fn(...args) }; } catch (err) { return { ok: false, error: err && err.message ? err.message : String(err) }; }
  });
}

handle('settings:get', () => {
  const s = loadSettings();
  return { lang: s.lang || 'es', consoles: (s.consoles || []).map(({ host, port, user, name, lastSeen, password }) => ({ host, port, user, name, lastSeen, hasPassword: !!password })), dataDir: dataDir() };
});
handle('settings:lang', (lang) => { const s = loadSettings(); s.lang = lang; saveSettings(s); return lang; });
handle('settings:forget', (host) => { const s = loadSettings(); s.consoles = (s.consoles || []).filter((c) => c.host !== host); saveSettings(s); return true; });

handle('discover:scan', async () => {
  const found = await discover.scan({ onFound: (c) => send('discover:found', c), onProgress: (p) => send('discover:progress', p) });
  return found;
});

handle('ftp:connect', async ({ host, port = 21, user, password, remember }) => {
  const s = loadSettings();
  const saved = (s.consoles || []).find((c) => c.host === host);
  const pass = password || (saved ? decrypt(saved.password) : null);
  if (!pass) throw new Error('Escribe la contrasena del FTP de la consola');
  await ftp.connect({ host, port, user, password: pass });
  s.consoles = (s.consoles || []).filter((c) => c.host !== host);
  s.consoles.unshift({ host, port, user, name: saved && saved.name, lastSeen: new Date().toISOString(), password: remember ? encrypt(pass) : null });
  saveSettings(s);
  return { host, port, user };
});
handle('ftp:disconnect', () => ftp.disconnect());
handle('ftp:list', (dir) => ftp.list(dir));

handle('console:status', () => b360.status(ftp));
handle('plugins:inspect', () => b360.inspectPlugins(ftp));
handle('plugins:toggle', async ({ iniPath, line, enabled }) => {
  newBackupSession(enabled ? 'activar_plugin' : 'desactivar_plugin');
  return b360.setPluginEnabled(ftp, iniPath, line, enabled, { backup: backupFile });
});

handle('releases:list', () => b360.releases());

handle('install:release', async (rel) => {
  send('install:step', 'download');
  const files = await b360.downloadRelease(rel, (f) => send('install:download', f));
  newBackupSession(`instalar_${rel.id}_${rel.tag}`);
  return b360.install(ftp, files, { backup: backupFile, onStep: (st) => send('install:step', st) });
});

handle('install:pickFiles', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Elige bt360.xex (y si quieres default.xex)',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Ejecutables de Xbox 360', extensions: ['xex'] }],
  });
  if (r.canceled) return null;
  const out = {};
  for (const f of r.filePaths) {
    const buf = await fs.readFile(f);
    const x = parseXex(buf.subarray(0, HEAD_BYTES));
    const base = path.basename(f).toLowerCase();
    const kind = base === 'default.xex' ? 'app' : 'plugin';
    out[kind] = { path: f, size: buf.length, base: x.base, end: x.end, sha256: b360.sha256(buf) };
  }
  if (!out.plugin) throw new Error('Falta bt360.xex entre los archivos elegidos');
  return out;
});
handle('install:files', async ({ pluginPath, appPath }) => {
  const files = { plugin: await fs.readFile(pluginPath), app: appPath ? await fs.readFile(appPath) : null };
  newBackupSession('instalar_archivos_propios');
  return b360.install(ftp, files, { backup: backupFile, onStep: (st) => send('install:step', st) });
});

handle('logs:list', () => b360.findLogs(ftp));
handle('logs:read', async (p) => (await ftp.download(p)).toString('latin1'));
handle('logs:save', async ({ remotePath }) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: path.basename(remotePath) });
  if (r.canceled) return null;
  await fs.writeFile(r.filePath, await ftp.download(remotePath));
  return r.filePath;
});

handle('files:download', async (remotePath) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: path.basename(remotePath) });
  if (r.canceled) return null;
  await fs.writeFile(r.filePath, await ftp.download(remotePath));
  return r.filePath;
});
handle('files:upload', async (remoteDir) => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'] });
  if (r.canceled) return [];
  const done = [];
  for (const f of r.filePaths) {
    await ftp.upload(`${remoteDir.replace(/\/$/, '')}/${path.basename(f)}`, await fs.readFile(f));
    done.push(path.basename(f));
  }
  return done;
});
handle('files:mkdir', (p) => ftp.mkdir(p));
handle('files:rename', ({ from, to }) => ftp.rename(from, to));
handle('files:remove', async ({ path: p, isDir }) => {
  // Antes de borrar un archivo se guarda una copia en el PC
  if (!isDir) {
    newBackupSession('borrado');
    await backupFile(p.replace(/^\//, '').replace(/\//g, '_'), await ftp.download(p), p);
    return ftp.remove(p);
  }
  return ftp.removeDir(p);
});

handle('backups:list', async () => {
  const out = [];
  let hosts = [];
  try { hosts = await fs.readdir(backupsRoot()); } catch (_) { return out; }
  for (const h of hosts) {
    for (const s of (await fs.readdir(path.join(backupsRoot(), h)).catch(() => [])).sort().reverse()) {
      const dir = path.join(backupsRoot(), h, s);
      const files = (await fs.readdir(dir).catch(() => [])).filter((f) => f !== 'manifiesto.json');
      const stats = await Promise.all(files.map((f) => fs.stat(path.join(dir, f)).then((st) => ({ name: f, size: st.size }))));
      out.push({ host: h, id: s, dir, files: stats });
    }
  }
  return out;
});
handle('backups:open', (dir) => shell.openPath(dir || backupsRoot()));
handle('backups:restore', async ({ dir, name }) => {
  const m = JSON.parse(await fs.readFile(path.join(dir, 'manifiesto.json'), 'utf8'));
  const entry = m[name];
  if (!entry || !entry.remote) throw new Error(`El respaldo no dice de donde salio ${name}`);
  const buf = await fs.readFile(path.join(dir, name));
  if (b360.sha256(buf) !== entry.sha256) throw new Error(`${name} cambio desde que se respaldo; no se restaura`);
  await ftp.upload(entry.remote, buf);
  return entry.remote;
});
handle('app:open', (url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return true; });
handle('app:info', () => ({ version: app.getVersion(), electron: process.versions.electron }));

app.whenReady().then(createWindow);
app.on('window-all-closed', async () => { await ftp.disconnect(); app.quit(); });
