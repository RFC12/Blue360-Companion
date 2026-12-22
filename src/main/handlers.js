'use strict';
/**
 * Toda la logica de la app (FTP, xbdm, biblioteca, DashLaunch, Aurora...) sin depender de Electron.
 * La usan la app de Windows (main.js, por IPC) y la de Android (android/nodejs/main.js, por el puente de nodejs-mobile).
 * P = plataforma: { name, version, dataDir(), encrypt, decrypt, send, handle, showOpenDialog, showSaveDialog,
 *                    openExternal, openPath, showItemInFolder, fullscreen, updater, assetsDir }
 */
const path = require('node:path');
const fs = require('node:fs/promises');
const fss = require('node:fs');
const { XboxFtp, portOpen } = require('../core/xboxftp');
const discover = require('../core/discover');
const b360 = require('../core/blue360');
const { parseXex, HEAD_BYTES } = require('../core/xex');
const { XboxFtp: FtpClass } = require('../core/xboxftp');
const games = require('../core/games');
const content = require('../core/content');
const xbdm = require('../core/xbdm');
const net = require('../core/net');
const catalog = require('../core/catalog');
const dashlaunch = require('../core/dashlaunch');
const aurora = require('../core/aurora');
const { AchievementWatcher } = require('../core/achievements');

function register(P) {
const ftp = new XboxFtp();
ftp.onProgress = (info) => P.send('progress', { bytes: info.bytes, name: info.name, type: info.type });
ftp.logFile = path.join(P.dataDir(), 'registro-ftp.log');
xbdm.setLogger((l) => ftp.log(l));
const dataDir = () => P.dataDir();
const settingsFile = () => path.join(dataDir(), 'ajustes.json');
const backupsRoot = () => path.join(dataDir(), 'respaldos');

/* ---------------- Ajustes y credenciales ---------------- */
function loadSettings() {
  try { return JSON.parse(fss.readFileSync(settingsFile(), 'utf8')); } catch (_) { return { consoles: [], lang: 'es', theme: 'xbox', motion: true }; }
}
function saveSettings(s) {
  fss.mkdirSync(dataDir(), { recursive: true });
  // escritura atomica: un cierre a medias nunca deja ajustes.json cortado
  const tmp = `${settingsFile()}.tmp`;
  fss.writeFileSync(tmp, JSON.stringify(s, null, 2));
  fss.renameSync(tmp, settingsFile());
}
const encrypt = (text) => (text ? P.encrypt(text) : null);
const decrypt = (blob) => (blob && blob.enc ? P.decrypt(blob) : null);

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

const send = (channel, payload) => P.send(channel, payload);

/** Envuelve cada manejador: los errores llegan a la interfaz como {error} con un mensaje legible. */
function handle(name, fn) {
  P.handle(name, async (...args) => {
    try { return { ok: true, data: await fn(...args) }; } catch (err) { return { ok: false, error: err && err.message ? err.message : String(err), code: err && err.code }; }
  });
}

handle('settings:get', () => {
  const s = loadSettings();
  return { lang: s.lang || 'es', scale: s.scale || 'auto', autoUpdate: s.autoUpdate !== false, theme: s.theme || 'xbox', motion: s.motion !== false, gamesDir: s.gamesDir || '/Hdd1/Games', confirmSwitch: s.confirmSwitch !== false, autoConnect: s.autoConnect !== false, achievements: s.achievements !== false, achStyle: s.achStyle || null, auroraAuto: s.auroraAuto !== false, xexAsGod: s.xexAsGod !== false, gamesDirManual: !!s.gamesDirManual, consoles: (s.consoles || []).map(({ host, port, user, name, lastSeen, password }) => ({ host, port, user, name, lastSeen, hasPassword: !!password })), dataDir: dataDir() };
});
handle('settings:lang', (lang) => { const s = loadSettings(); s.lang = lang; saveSettings(s); return lang; });
handle('settings:set', ({ key, value }) => {
  if (!['theme', 'motion', 'gamesDir', 'scale', 'confirmSwitch', 'autoConnect', 'achievements', 'achStyle', 'auroraAuto', 'xexAsGod', 'gamesDirManual'].includes(key)) throw new Error('Ajuste desconocido');
  const s = loadSettings(); s[key] = value; saveSettings(s);
  if (key === 'achievements') achievementsOn = value !== false;
  return value;
});
handle('settings:forget', (host) => { const s = loadSettings(); s.consoles = (s.consoles || []).filter((c) => c.host !== host); saveSettings(s); return true; });

handle('discover:scan', async () => {
  const found = await discover.scan({ onFound: (c) => send('discover:found', c), onProgress: (p) => send('discover:progress', p) });
  return found;
});

/** Conecta por FTP; si el FTP esta cerrado porque hay un juego abierto pero xbdm responde, entra igual (modo juego). */
async function connectOrAttach({ host, port = 21, user, password }) {
  if (!(await portOpen(host, port, 2500)) && await xbdm.probe(host)) {
    ftp.attach({ host, port, user, password });
    return 'xbdm';
  }
  await ftp.connect({ host, port, user, password });
  return 'ftp';
}

/** Conexion automatica a la ultima consola guardada (con contrasena). No hace nada si esta desactivada. */
handle('ftp:auto', async () => {
  const s = loadSettings();
  if (s.autoConnect === false) return { skipped: 'off' };
  const c = (s.consoles || []).find((x) => x.password);
  if (!c) return { skipped: 'none' };
  const pass = decrypt(c.password);
  if (!pass) return { skipped: 'nopass', host: c.host };
  const port = c.port || 21;
  const reachable = (await portOpen(c.host, port, 2500)) || (await xbdm.probe(c.host));
  if (!reachable) return { skipped: 'offline', host: c.host };
  const mode = await connectOrAttach({ host: c.host, port, user: c.user || 'xboxftp', password: pass });
  c.lastSeen = new Date().toISOString();
  saveSettings(s);
  return { host: c.host, port, user: c.user, mode };
});

handle('ftp:connect', async ({ host, port = 21, user, password, remember }) => {
  const s = loadSettings();
  const saved = (s.consoles || []).find((c) => c.host === host);
  const pass = password || (saved ? decrypt(saved.password) : null);
  if (!pass) throw new Error('Escribe la contrasena del FTP de la consola');
  const mode = await connectOrAttach({ host, port, user, password: pass });
  s.consoles = (s.consoles || []).filter((c) => c.host !== host);
  s.consoles.unshift({ host, port, user, name: saved && saved.name, lastSeen: new Date().toISOString(), password: remember ? encrypt(pass) : null });
  saveSettings(s);
  return { host, port, user, mode };
});
handle('ftp:disconnect', () => ftp.disconnect());
handle('ftp:list', (dir) => ftp.list(dir));
/** Buscar por nombre dentro de una carpeta de la consola y sus subcarpetas (sin entrar en las .data de los GOD). */
handle('ftp:find', async ({ dir = '/', q = '', max = 300, depth = 6 } = {}) => {
  const needle = String(q).trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (needle.length < 2) return { results: [], truncated: false };
  const results = []; let truncated = false; const t0 = Date.now();
  const walk = async (d, lvl) => {
    if (results.length >= max || Date.now() - t0 > 45000) { truncated = true; return; }
    let l = [];
    try { l = await ftp.list(d); } catch (_) { return; }
    for (const e of l) {
      const n = e.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (n.includes(needle)) { results.push(e); if (results.length >= max) { truncated = true; return; } }
    }
    if (lvl >= depth) return;
    for (const e of l) if (e.isDir && !/\.data$/i.test(e.name) && !/^(cache\d*|\$systemupdate)$/i.test(e.name)) await walk(e.path, lvl + 1);
  };
  await walk(dir, 0);
  return { results, truncated };
});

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
  const r = await P.showOpenDialog({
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
  const r = await P.showSaveDialog({ defaultPath: path.basename(remotePath) });
  if (r.canceled) return null;
  await fs.writeFile(r.filePath, await ftp.download(remotePath));
  return r.filePath;
});

handle('files:download', async (remotePath) => {
  const r = await P.showSaveDialog({ defaultPath: path.basename(remotePath) });
  if (r.canceled) return null;
  await fs.writeFile(r.filePath, await ftp.download(remotePath));
  return r.filePath;
});
handle('files:upload', async (remoteDir) => {
  const r = await P.showOpenDialog({ properties: ['openFile', 'multiSelections'] });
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
handle('backups:open', (dir) => P.openPath(dir || backupsRoot()));
handle('backups:restore', async ({ dir, name }) => {
  const m = JSON.parse(await fs.readFile(path.join(dir, 'manifiesto.json'), 'utf8'));
  const entry = m[name];
  if (!entry || !entry.remote) throw new Error(`El respaldo no dice de donde salio ${name}`);
  const buf = await fs.readFile(path.join(dir, name));
  if (b360.sha256(buf) !== entry.sha256) throw new Error(`${name} cambio desde que se respaldo; no se restaura`);
  await ftp.upload(entry.remote, buf);
  return entry.remote;
});

/* ---------------- Registro del protocolo FTP ---------------- */
handle('ftp:log', () => ({ lines: ftp.logLines.slice(-300), file: ftp.logFile }));
handle('ftp:logOpen', () => P.showItemInFolder(ftp.logFile));

/* ---------------- Transferencias con progreso ---------------- */
let transferBusy = false;
async function runTransfer(label, fn) {
  if (transferBusy) throw new Error('Ya hay una transferencia en curso; espera a que termine o cancelala');
  transferBusy = true;
  const started = Date.now();
  send('transfer', { state: 'start', label });
  try {
    const r = await fn((p) => send('transfer', { state: 'progress', label, ...p, elapsed: Date.now() - started }));
    send('transfer', { state: 'done', label, ...r });
    return r;
  } catch (err) {
    send('transfer', { state: err.cancelled ? 'cancelled' : 'error', label, error: err.message });
    throw err;
  } finally {
    transferBusy = false;
  }
}
handle('transfer:cancel', () => { ftp.cancel(); if (installJob) { installJob.cancelled = true; if (installJob.extraction) installJob.extraction.cancel(); } return true; });

handle('files:uploadPaths', async ({ paths, dest }) => {
  const plan = await FtpClass.planUpload(paths, dest);
  return runTransfer(`Subiendo a ${dest}`, (onP) => ftp.uploadPlan(plan, onP));
});
handle('files:pickUpload', async ({ dest, folders }) => {
  const r = await P.showOpenDialog({ title: folders ? 'Elige carpetas para subir' : 'Elige archivos para subir', properties: [folders ? 'openDirectory' : 'openFile', 'multiSelections'] });
  if (r.canceled || !r.filePaths.length) return null;
  const plan = await FtpClass.planUpload(r.filePaths, dest);
  return runTransfer(`Subiendo a ${dest}`, (onP) => ftp.uploadPlan(plan, onP));
});
handle('files:downloadItems', async (items) => {
  const r = await P.showOpenDialog({ title: 'Elige donde guardar en el PC', properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths.length) return null;
  const plan = await ftp.planDownload(items, r.filePaths[0]);
  await runTransfer('Descargando al PC', (onP) => ftp.downloadPlan(plan, onP));
  return r.filePaths[0];
});
handle('files:removeRecursive', async ({ path: p, isDir }) => {
  if (!isDir) {
    newBackupSession('borrado');
    const st = await ftp.stat(p);
    if (st && st.size < 64 * 1024 * 1024) await backupFile(p.replace(/^\//, '').replace(/\//g, '_'), await ftp.download(p), p);
    return ftp.remove(p);
  }
  return ftp.removeDir(p);
});
handle('files:readText', async (p) => {
  const st = await ftp.stat(p);
  if (st && st.size > 2 * 1024 * 1024) throw new Error('El archivo es demasiado grande para verlo aqui; descargalo');
  return (await ftp.download(p)).toString('latin1');
});
handle('files:writeText', async ({ path: p, text }) => {
  newBackupSession('edicion');
  try { await backupFile(p.replace(/^\//, '').replace(/\//g, '_'), await ftp.download(p), p); } catch (_) { /* archivo nuevo */ }
  await ftp.upload(p, Buffer.from(text, 'latin1'));
  return true;
});
handle('files:xexInfo', async (p) => {
  let head = await ftp.download(p, 16384);
  let x = parseXex(head);
  if (x.headerBytesNeeded > head.length && x.headerBytesNeeded < 1048576) { head = await ftp.download(p, x.headerBytesNeeded + 16); x = parseXex(head); }
  const name = x.titleIdHex ? await art.titleName(x.titleIdHex) : null;
  return { ...x, exec: x.exec, name };
});

/* ---------------- Ejecutar en la consola (xbdm) ---------------- */
handle('xbdm:probe', () => (ftp.target ? xbdm.probe(ftp.target.host) : false));
const RISKY_TOOL = /partition|fixer|xell|installer|flash|nand|format|dash_launch/i;
handle('xbdm:launch', async (p, hint, opts = {}) => {
  if (!ftp.target) throw new Error('No hay consola conectada');
  // una herramienta que toca el disco o el arranque solo se abre si la interfaz pidio confirmacion
  if (RISKY_TOOL.test(String(p)) && !(opts && opts.tool)) { const e = new Error('Es una herramienta del sistema, no un juego: ábrela desde la ficha para confirmar.'); e.code = 'TOOL'; throw e; }
  // juego con "aplicar siempre": se abre ya con sus parches puestos al arrancar
  const tid = opts && opts.titleId ? String(opts.titleId).toUpperCase() : null;
  // la actualizacion activa en Aurora tambien cuando el juego se abre desde la app (si no, corre sin ella)
  // solo se espera si se sabe (por la ultima lectura de Aurora) que a este juego le falta poner su TU; si no, nada de FTP
  if (tid && tuNeedsPlace.has(tid)) await Promise.race([ensureActiveTuLive(tid).catch((e) => ftp.log(`tu: no se pudo poner la de ${tid}: ${e.message}`)), new Promise((r) => setTimeout(r, 8000))]);
  const pref = tid ? patchPrefs()[tid] : null;
  if (pref && pref.auto && pref.file) {
    try { return await startPatched(p, { file: pref.file, ids: pref.ids, titleId: tid }); } catch (e) {
      ftp.log(`parches: no se aplicaron al arrancar ${tid}: ${e.message}`);
      const now = await xbdm.running(ftp.target.host).catch(() => null);
      if (now && !now.isDash) return { method: 'patched-failed', now, tries: [], patchError: e.message };
      throw e;
    }
  }
  // lo que funciono antes entre estos formatos (XEX, GOD/Arcade, panel) acelera el cambio de juego
  const st = loadSettings();
  const learned = st.launchLearned || {};
  const t0 = Date.now();
  try {
    const r = await xbdm.smartLaunch(ftp.target.host, p, { hint, home: () => dashPath().catch(() => null), learned });
    ftp.log(`lanzar: ${r.method} en ${Date.now() - t0} ms (${r.pair || '?'}; intentos ${(r.tries || []).join(', ') || '-'})`);
    if (r.pair && r.method !== 'already') {
      const viaHome = (r.tries || []).includes('via-aurora');
      const s2 = loadSettings();
      s2.launchLearned = { ...(s2.launchLearned || {}) };
      if (viaHome) s2.launchLearned[r.pair] = 'via-aurora';
      else if ((r.tries || []).length === 1) delete s2.launchLearned[r.pair];
      saveSettings(s2);
    }
    return r;
  } catch (e) {
    ftp.log(`lanzar: fallo en ${Date.now() - t0} ms: ${e.message}`);
    throw e;
  }
});

/* ---------------- Instalar juegos y contenido ---------------- */
handle('content:pick', async (kind) => {
  const r = await P.showOpenDialog({
    title: kind === 'folder' ? 'Elige la carpeta del juego (con default.xex) o una carpeta con paquetes' : 'Elige paquetes GOD, Title Updates, DLC o .xex',
    properties: [kind === 'folder' ? 'openDirectory' : 'openFile', 'multiSelections'],
  });
  return r.canceled ? null : r.filePaths;
});
handle('content:analyze', (arg) => (Array.isArray(arg) ? content.analyze(arg) : content.analyze(arg.paths || [], { passwords: arg.passwords || {} })));

/* ---------------- Español latino en los juegos de PC ---------------- */
const latino = require('../core/latino');
handle('latino:list', () => latino.list());
handle('latino:configure', (id) => latino.configure(id));
handle('latino:launch', (id) => latino.launch(id));
handle('latino:properties', async (id) => { const g = (await latino.list()).games.find((x) => x.id === id && x.installed); if (g) await P.openExternal(`steam://gameproperties/${g.installed.appid}`); return !!g; });
handle('latino:undo', (id) => latino.undo(id));
handle('latino:pick', async (kind) => {
  const r = await P.showOpenDialog({ properties: [kind === 'folder' ? 'openDirectory' : 'openFile'], ...(kind === 'folder' ? {} : { filters: [{ name: 'RAR, ZIP, 7z', extensions: ['rar', 'zip', '7z'] }] }) });
  return r.canceled ? null : r.filePaths[0];
});
handle('latino:install', ({ id, source, password } = {}) => latino.installPack(id, source, { password, onProgress: (p) => P.send('latino', { id, ...p }) }));

/* ---- Instalar: RAR -> extraer, ISO -> GOD al vuelo, y todo a su sitio en la consola ---- */
const archiveLib = require('../core/archive');
const iso2god = require('../core/iso2god');
const { folderImage } = require('../core/folderimage');
let installJob = null; // { cancelled, extraction }
async function freeSpace(dir) {
  try { const st = await fs.statfs(dir); return st.bavail * st.bsize; } catch (_) { return null; }
}
/** Se puede escribir ahi (en Android /tmp no se puede: daba EACCES). */
async function writable(dir) {
  try {
    await fs.mkdir(dir, { recursive: true });
    const probe = path.join(dir, `.360c-${process.pid}`);
    await fs.writeFile(probe, 'ok'); await fs.unlink(probe);
    return true;
  } catch (_) { return false; }
}
/** Carpeta de trabajo con espacio para `need` bytes: la temporal del PC o la de la app (en Android, la de la app). */
async function workDir(sub, need, what) {
  const cands = P.name === 'android'
    ? [path.join(dataDir(), sub), path.join('/storage/emulated/0', '360 Companion', 'temporal', sub)]
    : [path.join(os.tmpdir(), `360c-${sub}`), path.join(dataDir(), sub)];
  let best = null;
  for (const c of cands) {
    if (!(await writable(c))) continue;
    const free = await freeSpace(c);
    if (free === null || free >= need) return c;
    best = Math.max(best || 0, free);
  }
  const e = new Error(`No hay espacio en ${P.name === 'android' ? 'el teléfono' : 'el PC'} para ${what}: hacen falta ${(need / 1073741824).toFixed(1)} GB${best != null ? ` y hay ${(best / 1073741824).toFixed(1)} GB libres` : ''}.`);
  e.code = 'NO_SPACE'; throw e;
}
/** Carpeta donde extraer un RAR: junto al archivo si cabe; si no, en la carpeta de datos de la app. */
async function extractDir(u) {
  const need = u.size * 1.02 + 64 * 1048576;
  const name = content.fatxName(u.name);
  const beside = path.join(path.dirname(u.local), '360 Companion - extraido', name);
  if (await writable(beside)) {
    const free = await freeSpace(beside);
    if (free === null || free >= need) return beside;
    await fs.rm(beside, { recursive: true, force: true }).catch(() => {});
  }
  return path.join(await workDir('extraido', need, `extraer ${u.name}`), name);
}
function phaseSender(label) {
  const t0 = Date.now();
  return (p) => send('transfer', { state: 'progress', label, ...p, elapsed: Date.now() - t0 });
}
/* ---- Historial de lo que se instalo / paso a GOD / se ordeno, para comprobar que esta en la consola ---- */
const historyFile = () => path.join(dataDir(), 'historial-instalaciones.json');
function loadHistory() { try { return JSON.parse(fss.readFileSync(historyFile(), 'utf8')); } catch (_) { return []; } }
function addHistory(e) {
  const h = loadHistory();
  h.unshift({ id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, at: Date.now(), device: P.name, console: ftp.target ? ftp.target.host : null, ...e });
  fss.mkdirSync(dataDir(), { recursive: true });
  fss.writeFileSync(historyFile(), JSON.stringify(h.slice(0, 200)));
}
handle('history:list', () => loadHistory());
handle('history:clear', () => { fss.writeFileSync(historyFile(), '[]'); return true; });
/** Mira en la consola si cada cosa sigue donde se dejo (y si esta completa). */
handle('history:verify', async (id) => {
  const h = loadHistory();
  const e = h.find((x) => x.id === id);
  if (!e) throw new Error('No está en el historial');
  const out = [];
  for (const it of e.items || []) {
    if (!it.dest) { out.push({ ...it, state: 'unknown' }); continue; }
    const f = await ftpExists(it.dest).catch(() => null);
    if (!f) { out.push({ ...it, state: 'missing' }); continue; }
    let size = f.size || 0;
    if (f.isDir) { const l = await ftp.list(it.dest).catch(() => []); size = l.reduce((a, x) => a + (x.size || 0), 0); if (l.some((x) => /^default\.xex$/i.test(x.name))) it.ok = true; }
    const data = await ftp.list(`${it.dest}.data`).catch(() => null);
    if (data) size += data.reduce((a, x) => a + (x.size || 0), 0);
    const partial = (data && data.some((x) => /\.part$/i.test(x.name))) || (f.isDir === false && it.size && size < it.size * 0.98);
    out.push({ ...it, state: partial ? 'partial' : 'ok', onConsole: size });
  }
  e.verified = { at: Date.now(), items: out };
  fss.writeFileSync(historyFile(), JSON.stringify(h));
  return e.verified;
});

/** Borra en la consola lo que dejo a medias una instalacion que fallo o se cancelo (solo rutas de ese historial). */
handle('history:removePartial', async ({ id, dest }) => {
  const e = loadHistory().find((x) => x.id === id);
  if (!e || e.ok || !(e.items || []).some((it) => it.dest === dest)) throw new Error('Solo se borra lo de una instalación que no terminó');
  if (!/^\/[^/]+\/.+\/.+/.test(dest) || /\/(aurora|content\/0000000000000000)$/i.test(dest)) throw new Error('Esa ruta no se borra');
  const f = await ftpExists(dest);
  if (f && f.isDir) await ftp.removeDir(dest); else if (f) await ftp.run((c) => c.remove(dest));
  const d = await ftpExists(`${dest}.data`);
  if (d) await ftp.removeDir(`${dest}.data`);
  ftp.log(`historial: borrado lo incompleto de ${dest}`);
  return true;
});

/** Lo comun de instalar: extraer RAR, convertir ISO/XEX a GOD y subir. Sin abrir ni cerrar la transferencia. */
async function installCore(units, opts, { job, temps, label, started, steps = null }) {
    let list = [];
    // 1) RAR: extraer y ver que traen
    for (const u of units) {
      if (u.type !== 'archive') { list.push(u); continue; }
      if (u.needsPassword && !u.password) throw new Error(`${u.name} tiene contraseña: escríbela antes de instalar.`);
      const dir = await extractDir(u);
      temps.push(dir);
      ftp.log(`instalar: extrayendo ${u.local} en ${dir}`);
      const onP = phaseSender(`Extrayendo ${u.name}`);
      job.extraction = archiveLib.extract(u.local, dir, { password: u.password, total: u.size, onProgress: (p) => onP({ done: p.done, total: u.size, file: p.file }) });
      await job.extraction;
      job.extraction = null;
      if (job.cancelled) throw Object.assign(new Error('Cancelado'), { cancelled: true });
      const tops = (await fs.readdir(dir)).map((n) => path.join(dir, n));
      const inner = await content.analyze(tops.length === 1 && (await fs.stat(tops[0])).isDirectory() && !(await fs.readdir(tops[0])).some((n) => /^default\.xex$/i.test(n)) ? (await fs.readdir(tops[0])).map((n) => path.join(tops[0], n)) : tops);
      for (const x of inner) { if (x.type === 'game' && x.local === dir) x.name = u.name; x.from = u.name; }
      list.push(...inner);
    }
    list = list.filter((u) => u.type !== 'unsupported');
    // juegos XEX como GOD (si se pidio): la carpeta se ve como un disco y se convierte igual que una ISO
    const notes = [];
    for (let i = 0; i < list.length; i++) {
      const u = list[i];
      const wantGod = u.type === 'game' && (u.asGod === true || (u.asGod !== false && opts.xexAsGod));
      if (!wantGod) continue;
      try {
        const img = await folderImage(u.local);
        const info = await iso2god.inspect(img);
        // homebrew y ports (TitleID FFFF..., 0000...): escriben en su carpeta (partidas, swap...) y un GOD es de solo
        // lectura, asi que se quedan como XEX
        if (/^(FFFF|0000)/i.test(info.titleId)) throw new Error('es homebrew (escribe en su propia carpeta): va mejor como XEX');
        list[i] = { ...u, type: 'iso', src: img, titleId: info.titleId, mediaId: info.mediaId, size: info.godSize, disc: info.disc, discs: info.discs, contentType: '00007000', fromXex: true };
      } catch (e) {
        notes.push(`${u.name}: se instala como XEX (${e.message})`);
        ftp.log(`instalar: ${u.name} no se pudo convertir a GOD: ${e.message}`);
      }
    }
    if (!list.length) throw new Error('No hay nada que instalar: el archivo no trae juegos, GOD, ISO ni paquetes de Xbox 360.');
    // 2) ISO: primera pasada para el GOD (se lee la ISO entera una vez)
    const godPrepared = {};
    for (const u of list.filter((x) => x.type === 'iso')) {
      const info = await iso2god.inspect(u.src || u.local);
      const onP = phaseSender(steps ? steps.hash : `Preparando GOD de ${u.name}`);
      const masters = await iso2god.masterHashes(info, { onProgress: (done, total) => onP({ done, total, file: u.name }), cancelled: () => job.cancelled });
      const official = await art.titleName(info.titleId).catch(() => null);
      const icon = await art.get(info.titleId).then((a) => (a && a.icon ? Buffer.from(String(a.icon).split(',')[1] || '', 'base64') : null)).catch(() => null);
      godPrepared[u.local] = { info, masters, header: iso2god.header(info, masters, { title: official || u.name, icon: icon && icon.length < 0x3F00 ? icon : null }) };
      u.officialName = official || null;
    }
    // 3) espacio en la consola
    const total = list.reduce((a, u) => a + (u.size || 0), 0);
    const dr = await consoleDrives().catch(() => []);
    const d = dr.find((x) => x.name.toLowerCase() === String(opts.drive || 'Hdd1').toLowerCase());
    if (d && d.free != null && d.free < total + 16 * 1048576) {
      const e = new Error(`No cabe en ${d.name}: hacen falta ${(total / 1073741824).toFixed(1)} GB y quedan ${(d.free / 1073741824).toFixed(1)} GB libres.`); e.code = 'NO_SPACE'; throw e;
    }
    // 4) subir
    const plan = await content.plan(list, { ...opts, godPrepared });
    const t1 = Date.now();
    const onUp = (p) => send('transfer', { state: 'progress', label: steps ? steps.upload : label, ...p, elapsed: Date.now() - (steps ? t1 : started) });
    const r = await ftp.uploadPlan(plan, onUp);
    const destinations = list.map((u) => content.destinationOf(u, opts));
    return { r, list, destinations, notes };
}
handle('content:install', async ({ units, opts }) => {
  if (transferBusy) throw new Error('Ya hay una transferencia en curso; espera a que termine o cancelala');
  installJob = { cancelled: false, extraction: null };
  const job = installJob;
  const temps = [];
  const label = 'Instalando en la consola';
  transferBusy = true;
  send('transfer', { state: 'start', label });
  const started = Date.now();
  try {
    const { r, list, destinations, notes } = await installCore(units, opts, { job, temps, label, started });
    send('transfer', { state: 'done', label, ...r });
    ftp.log(`instalar: ${list.length} elementos, ${(r.bytes / 1048576).toFixed(0)} MB -> ${destinations.join(', ')}`);
    addHistory({ kind: 'install', ok: true, bytes: r.bytes, seconds: Math.round((Date.now() - started) / 1000), notes,
      items: list.map((u) => ({ name: u.officialName || u.name, titleId: u.titleId || null, type: u.fromXex ? 'xex→god' : u.type === 'iso' ? 'god' : u.type === 'game' ? 'xex' : u.kind || u.type, dest: content.destinationOf(u, opts), size: u.size, from: u.from || u.local })) });
    // la biblioteca y Aurora se enteran solas
    setTimeout(() => { autoScan('instalado').catch(() => {}); }, 1500);
    return { ...r, destinations, notes, installed: list.map((u) => ({ name: u.officialName || u.name, type: u.fromXex ? 'xex→god' : u.type, titleId: u.titleId || null, dest: content.destinationOf(u, opts) })) };
  } catch (err) {
    const cancelled = job.cancelled || err.cancelled || err.code === 'CANCELLED' || /cancel/i.test(err.message);
    send('transfer', { state: cancelled ? 'cancelled' : 'error', label, error: err.message });
    addHistory({ kind: 'install', ok: false, error: cancelled ? 'Cancelado' : err.message, items: units.map((u) => ({ name: u.name, titleId: u.titleId || null, type: u.type, dest: u.type === 'archive' ? null : content.destinationOf(u, opts), size: u.size, from: u.local })) });
    throw cancelled ? Object.assign(new Error('Cancelado'), { cancelled: true }) : err;
  } finally {
    transferBusy = false;
    installJob = null;
    for (const t of temps) await fs.rm(t, { recursive: true, force: true }).catch(() => {});
    for (const t of temps) await fs.rmdir(path.dirname(t)).catch(() => {}); // "360 Companion - extraido" si quedo vacia
  }
});

/* ---- Pasar a GOD los juegos XEX que ya estan en la consola (y borrar la carpeta XEX para ahorrar espacio) ---- */
/** Si un juego de la biblioteca se puede pasar a GOD; si no, el motivo. */
function toGodReason(g, lib) {
  if (!g) return 'Ya no está en la consola como XEX (¿ya es GOD?)';
  if (g.kind !== 'xex') return 'No es un juego XEX';
  if (!/\/default\.xex$/i.test(g.path)) return 'Solo juegos con default.xex';
  if (APP_RE.test(g.path) || RISKY_TOOL.test(`${g.path} ${g.name}`) || App_like(g)) return 'Es una app o herramienta';
  if (!g.titleId || /^(FFFF|0000)/i.test(g.titleId)) return 'Homebrew sin TitleID de juego: se queda como XEX';
  const folder = g.path.replace(/\/[^/]+$/, '');
  if (folder.split('/').filter(Boolean).length < 2) return 'Está en la raíz del disco';
  const lf = `${folder.toLowerCase()}/`;
  if ((lib || []).some((x) => x !== g && String(x.path).toLowerCase().startsWith(lf))) return 'La carpeta tiene otros juegos dentro';
  return null;
}
function App_like(g) { return /^(FFFE07D1|FFFF011D)$/i.test(g.titleId || ''); }
handle('library:toGodCheck', () => {
  const l = loadLib();
  return (l.items || []).filter((g) => g.kind === 'xex').map((g) => ({ path: g.path, name: g.officialName || g.name, titleId: g.titleId, reason: toGodReason(g, l.items) }));
});
handle('library:toGod', async ({ paths, deleteOld = true } = {}) => {
  if (transferBusy) throw new Error('Ya hay una transferencia en curso; espera a que termine o cancelala');
  if (!ftp.target || !(await portOpen(ftp.target.host, ftp.target.port || 21, 2000))) throw new Error('El FTP de Aurora no responde: vuelve a Aurora (sin juego abierto) para pasar juegos a GOD.');
  installJob = { cancelled: false, extraction: null };
  const job = installJob;
  const label = 'Pasando a GOD';
  transferBusy = true;
  send('transfer', { state: 'start', label });
  const results = [];
  const lib = loadLib();
  try {
    for (const gp of paths || []) {
      if (job.cancelled) break;
      const g = (lib.items || []).find((x) => x.path === gp);
      const why = toGodReason(g, lib.items);
      if (why) { results.push({ path: gp, ok: false, reason: why }); continue; }
      const folder = g.path.replace(/\/[^/]+$/, '');
      const drive = folder.split('/')[1];
      const name = g.officialName || g.name || folder.split('/').pop();
      const temps = [];
      try {
        // 1) traer la carpeta a este equipo (una vez; la conversion la lee de aqui mientras sube el GOD)
        // la lista de archivos una vez; luego se elige donde cabe la copia
        const probe = await ftp.planDownload([{ path: folder, isDir: true, size: 0 }], path.join(dataDir(), '_plan'));
        const tempBase = await workDir('a-god', probe.total * 1.02 + 64e6, name);
        const remap = (p2) => path.join(tempBase, path.relative(path.join(dataDir(), '_plan'), p2));
        const dlPlan = { ...probe, files: probe.files.map((f) => ({ ...f, local: remap(f.local) })), dirs: probe.dirs.map(remap) };
        const local = path.join(tempBase, folder.split('/').pop());
        temps.push(local);
        const dr = (await consoleDrives({ fresh: true }).catch(() => [])).find((x) => x.name.toLowerCase() === drive.toLowerCase());
        if (dr && dr.free != null && dr.free < dlPlan.total * 1.01 + 32e6) {
          const e = new Error(`No cabe el GOD de ${name} junto a la carpeta XEX en ${drive} (hacen falta ${(dlPlan.total / 1073741824).toFixed(1)} GB libres; luego se libera lo mismo). Libera espacio o pásalo a otro disco.`); e.code = 'NO_SPACE'; throw e;
        }
        const n = (paths || []).length; const idx = (paths || []).indexOf(gp) + 1;
        const pre = n > 1 ? `Juego ${idx} de ${n} · ${name} · ` : `${name} · `;
        const onDl = phaseSender(`${pre}paso 1 de 3: copiando de la consola`);
        await ftp.downloadPlan(dlPlan, (p) => onDl({ ...p }));
        if (job.cancelled) throw Object.assign(new Error('Cancelado'), { cancelled: true });
        // 2) convertir y subir como GOD (misma logica que Instalar)
        const unit = { type: 'game', local, name, titleId: g.titleId, asGod: true, kind: 'xex' };
        const res = await installCore([unit], { drive, gamesDir: `/${drive}/Games`, folder: `/${drive}`, xexAsGod: true }, { job, temps, label: `${label}: ${name}`, started: Date.now(), steps: { hash: `${pre}paso 2 de 3: preparando el GOD`, upload: `${pre}paso 3 de 3: subiendo el GOD a la consola` } });
        const u = res.list[0];
        if (!u || u.type !== 'iso') throw new Error(res.notes[0] || 'No se pudo convertir a GOD');
        // 3) comprobar en la consola que el GOD esta entero antes de borrar nada
        const dest = res.destinations[0];
        const dataList = await ftp.list(`${dest}.data`);
        const head = (await ftp.list(dest.replace(/\/[^/]+$/, ''))).find((e) => e.name.toLowerCase() === dest.split('/').pop().toLowerCase());
        const onConsole = dataList.reduce((a, e) => a + e.size, 0) + (head ? head.size : 0);
        if (!head || Math.abs(onConsole - u.size) > 0) throw new Error(`El GOD de ${name} no quedó completo en la consola (${onConsole} de ${u.size} bytes); la carpeta XEX no se toca.`);
        // 4) borrar la carpeta XEX (ya hay GOD) y quitarla de Aurora y de la biblioteca
        let removed = false;
        if (deleteOld) {
          await ftp.removeDir(folder);
          removed = true;
          ftp.log(`a GOD: ${name}: ${folder} -> ${dest} (carpeta XEX borrada)`);
          try {
            const { cdb } = await openAuroraDbs({ maxAge: 0 });
            const lf = folder.toLowerCase().replace(/^\/[^/]+/, '');
            const ids = auroraDb.rows(cdb, 'select Id, Directory from ContentItems').filter((r) => String(r.Directory).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase() === lf).map((r) => r.Id);
            if (ids.length) queueAurora({ type: 'deleteItems', ids });
          } catch (_) { /* Aurora la quita sola como huerfana */ }
          const l2 = loadLib(); l2.items = (l2.items || []).filter((x) => x.path !== g.path); saveLib(l2);
        }
        results.push({ path: gp, ok: true, name, dest, removed, size: u.size });
      } catch (err) {
        if (job.cancelled || err.cancelled) throw err;
        results.push({ path: gp, ok: false, reason: err.message });
        ftp.log(`a GOD: ${name}: ${err.message}`);
      } finally {
        for (const t of temps) await fs.rm(t, { recursive: true, force: true }).catch(() => {});
      }
    }
    const okN = results.filter((r) => r.ok).length;
    send('transfer', { state: 'done', label, files: okN, bytes: results.reduce((a, r) => a + (r.size || 0), 0) });
    addHistory({ kind: 'god', ok: okN === results.length, items: results.map((r) => ({ name: r.name || r.path.split('/').slice(-2, -1)[0], type: 'xex→god', dest: r.dest || null, size: r.size, from: r.path, error: r.ok ? null : r.reason, removed: r.removed })) });
    // Aurora: los GOD de Content salen al volver a cargar; la biblioteca se actualiza sola
    if (okN) {
      setTimeout(() => { autoScan('a GOD').catch(() => {}); }, 1500);
      try {
        const run = await xbdm.running(ftp.target.host);
        const dash = await dashPath();
        if (run && run.isDash && dash) { await xbdm.xamLaunchEx(ftp.target.host, dash); ftp.dropSession(); }
      } catch (_) { /* se vera al volver a Aurora */ }
    }
    return { results };
  } catch (err) {
    const cancelled = job.cancelled || err.cancelled;
    send('transfer', { state: cancelled ? 'cancelled' : 'error', label, error: err.message });
    throw cancelled ? Object.assign(new Error('Cancelado'), { cancelled: true }) : err;
  } finally { transferBusy = false; installJob = null; }
});

/* ---- Ordenar: cada paquete a Content\0000000000000000\<TitleID>\<tipo>, y carpetas XEX con nombre de verdad ---- */
const organize = require('../core/organize');
handle('library:organizePlan', () => organize.plan(loadLib().items || [], { appRe: APP_RE }));
handle('library:organize', async ({ moves = [] } = {}) => {
  if (transferBusy) throw new Error('Ya hay una transferencia en curso; espera a que termine o cancelala');
  if (!ftp.target || !(await portOpen(ftp.target.host, ftp.target.port || 21, 2000))) throw new Error('El FTP de Aurora no responde: vuelve a Aurora para ordenar los juegos.');
  const label = 'Ordenando juegos';
  transferBusy = true;
  send('transfer', { state: 'start', label });
  const done = []; const failed = []; const oldDirs = new Set();
  try {
    let i = 0;
    for (const m of moves) {
      i++;
      send('transfer', { state: 'progress', label, done: i - 1, total: moves.length, file: m.name, index: i, count: moves.length });
      try {
        if (await ftpExists(m.to)) throw new Error('ya hay algo con ese nombre en el destino');
        await mkdirs(m.to.replace(/\/[^/]+$/, ''));
        const again = async (fn) => { try { return await fn(); } catch (e) { await new Promise((r) => setTimeout(r, 800)); return fn(); } };
        await again(() => ftp.rename(m.from, m.to));
        if (m.data && (await ftpExists(m.data))) await again(() => ftp.rename(m.data, `${m.to}.data`));
        ftp.log(`ordenar: ${m.from} -> ${m.to}`);
        done.push(m);
        oldDirs.add(m.from.replace(/\/[^/]+$/, ''));
        // lo demas del mismo juego que estaba al lado (Title Updates 000B0000, DLC 00000002, datos 00000001...)
        // va con el: si no, los TU y DLC no se aplican
        if (m.kind === 'package') {
          const tidDir = m.from.split('/').slice(0, -2).join('/');
          if (tidDir.split('/').pop().toUpperCase() === m.titleId) {
            const destTid = m.to.split('/').slice(0, -2).join('/');
            for (const ty of (await ftp.list(tidDir).catch(() => [])).filter((e) => e.isDir && /^[0-9A-F]{8}$/i.test(e.name))) {
              for (const f of await ftp.list(`${tidDir}/${ty.name}`).catch(() => [])) {
                const to = `${destTid}/${ty.name.toUpperCase()}/${f.name}`;
                if (await ftpExists(to)) continue;
                await mkdirs(`${destTid}/${ty.name.toUpperCase()}`);
                try { await ftp.rename(`${tidDir}/${ty.name}/${f.name}`, to); ftp.log(`ordenar: ${tidDir}/${ty.name}/${f.name} -> ${to}`); m.extra = (m.extra || 0) + 1; } catch (e) { ftp.log(`ordenar: ${f.name}: ${e.message}`); }
              }
              oldDirs.add(`${tidDir}/${ty.name}`);
            }
          }
        }
      } catch (e) { failed.push({ ...m, reason: e.message }); }
    }
    // carpetas que quedaron vacias (solo si estan vacias: RMD no borra nada con contenido)
    for (const d of [...oldDirs].sort((a, b) => b.length - a.length)) {
      let cur = d;
      for (let k = 0; k < 4 && cur.split('/').length > 3; k++) {
        const ok = await ftp.run(async (c) => { await c.send(`RMD ${cur}`); return true; }).catch(() => false);
        if (!ok) break;
        cur = cur.replace(/\/[^/]+$/, '');
      }
    }
    // Aurora: cada entrada vieja pasa a la ruta nueva (con su caratula); asi no aparece repetido sin caratula
    try {
      const { cdb, sdb } = await openAuroraDbs({ maxAge: 0 });
      const rows = auroraDb.rows(cdb, 'select Id, Directory, Executable from ContentItems');
      const sps = sdb ? auroraDb.rows(sdb, 'select Id, Path from ScanPaths') : [];
      const norm = (d) => String(d || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
      for (const m of done) {
        const oldFull = (m.kind === 'folder' ? `${m.from}/default.xex` : m.from).replace(/^\/[^/]+/, '').toLowerCase();
        const row = rows.find((r) => `${String(r.Directory).replace(/\\/g, '/').replace(/\/+$/, '')}/${r.Executable}`.toLowerCase() === oldFull);
        if (!row) continue;
        const newDir = (m.kind === 'folder' ? m.to : m.to.replace(/\/[^/]+$/, '')).replace(/^\/[^/]+/, '').replace(/\//g, '\\');
        const sp = sps.filter((x) => norm(newDir).startsWith(norm(x.Path))).sort((a, b) => String(b.Path).length - String(a.Path).length)[0];
        if (sp) queueAurora({ type: 'moveItem', id: row.Id, directory: newDir, executable: row.Executable, scanPathId: sp.Id });
        else queueAurora({ type: 'deleteItems', ids: [row.Id] });
      }
    } catch (_) { /* la reparacion automatica las une despues */ }
    // la biblioteca: rutas nuevas ya
    const l = loadLib();
    for (const m of done) for (const it of l.items || []) {
      if (m.kind === 'package' && it.path === m.from) it.path = m.to;
      if (m.kind === 'folder' && it.path.toLowerCase().startsWith(`${m.from.toLowerCase()}/`)) it.path = m.to + it.path.slice(m.from.length);
    }
    saveLib(l);
    send('transfer', { state: 'done', label, files: done.length, bytes: 0 });
    addHistory({ kind: 'organize', ok: !failed.length, items: [...done.map((m) => ({ name: m.name, titleId: m.titleId, type: m.kind === 'folder' ? 'xex' : 'god', dest: m.to, from: m.from })), ...failed.map((m) => ({ name: m.name, titleId: m.titleId, dest: null, from: m.from, error: m.reason }))] });
    if (done.length) {
      try {
        const run = await xbdm.running(ftp.target.host);
        const dash = await dashPath();
        if (run && run.isDash && dash) { await xbdm.xamLaunchEx(ftp.target.host, dash); ftp.dropSession(); }
      } catch (_) { /* al volver a Aurora */ }
    }
    return { done, failed };
  } catch (err) {
    send('transfer', { state: 'error', label, error: err.message });
    throw err;
  } finally { transferBusy = false; }
});

/* ---- Discos de la consola con su espacio (lo que este conectado ahora) ---- */
let drivesCache = { at: 0, list: [] };
async function consoleDrives({ fresh = false } = {}) {
  if (!fresh && Date.now() - drivesCache.at < 8000) return drivesCache.list;
  if (!ftp.target) return [];
  let names = [];
  try { names = (await ftp.list('/')).filter((i) => i.isDir && /^(hdd|usb|flash|ext)/i.test(i.name)).map((i) => i.name); } catch (_) { /* FTP sin abrir */ }
  let space = [];
  try { space = (await xbdm.info(ftp.target.host)).drives || []; } catch (_) { /* sin xbdm */ }
  const byName = new Map(space.map((x) => [x.name.toLowerCase(), x]));
  if (!names.length) names = space.filter((x) => /^(hdd|usb)/i.test(x.name)).map((x) => x.name);
  const list = names.map((n) => {
    const sp = byName.get(n.toLowerCase());
    return { name: n, kind: /^usb/i.test(n) ? 'usb' : 'hdd', free: sp ? sp.free : null, total: sp ? sp.total : null };
  });
  drivesCache = { at: Date.now(), list };
  return list;
}
handle('content:drives', (o) => consoleDrives(o || {}));

/* ---- Archivos de este equipo (PC o telefono) para elegir que instalar ---- */
const os = require('node:os');
handle('local:roots', async () => {
  const out = [];
  const add = async (p, label, kind) => { try { if ((await fs.stat(p)).isDirectory()) out.push({ path: p, label, kind, free: await freeSpace(p) }); } catch (_) { /* no existe */ } };
  if (P.name === 'android') {
    const base = '/storage/emulated/0';
    await add(path.join(base, 'Download'), 'Descargas', 'download');
    await add(base, 'Almacenamiento interno', 'phone');
    try { for (const n of await fs.readdir('/storage')) if (!/^(self|emulated)$/.test(n)) await add(`/storage/${n}`, `Tarjeta SD (${n})`, 'sd'); } catch (_) { /* sin permiso */ }
  } else {
    const home = os.homedir();
    await add(path.join(home, 'Downloads'), 'Descargas', 'download');
    await add(path.join(home, 'Desktop'), 'Escritorio', 'desktop');
    await add(path.join(home, 'Documents'), 'Documentos', 'doc');
    if (process.platform === 'win32') for (const l of 'CDEFGHIJKLMNOPQRSTUVWXYZ') await add(`${l}:\\`, `Disco ${l}:`, 'drive');
    else await add('/', 'Raíz', 'drive');
  }
  return out;
});
handle('local:list', async (dir) => {
  let names;
  try { names = await fs.readdir(dir, { withFileTypes: true }); } catch (e) {
    if (e.code === 'EACCES' || e.code === 'EPERM') { const er = new Error(P.name === 'android' ? 'Sin permiso para ver los archivos: permite «Acceso a todos los archivos» para 360 Companion.' : `Sin permiso para abrir ${dir}`); er.code = 'NO_ACCESS'; throw er; }
    throw e;
  }
  const out = [];
  for (const e of names) {
    if (e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    let st = null;
    try { st = await fs.stat(p); } catch (_) { continue; }
    out.push({ name: e.name, path: p, isDir: st.isDirectory(), size: st.isDirectory() ? 0 : st.size, mtime: st.mtimeMs });
  }
  out.sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) : a.isDir ? -1 : 1));
  return { dir, parent: path.dirname(dir) !== dir ? path.dirname(dir) : null, entries: out, free: await freeSpace(dir) };
});
handle('local:access', () => ({ granted: true }));

/* ---------------- Biblioteca ---------------- */
const art = new games.Art(path.join(dataDir(), 'arte'));
const libFile = () => path.join(dataDir(), 'biblioteca', `${(ftp.target ? ftp.target.host : 'consola').replace(/[^\w.-]/g, '_')}.json`);
function loadLib() { try { return JSON.parse(fss.readFileSync(libFile(), 'utf8')); } catch (_) { return { items: [], roots: [], hidden: [] }; } }
function saveLib(l) {
  fss.mkdirSync(path.dirname(libFile()), { recursive: true });
  const tmp = `${libFile()}.tmp`; // atomico, como los ajustes
  fss.writeFileSync(tmp, JSON.stringify(l));
  fss.renameSync(tmp, libFile());
}
let scanCancel = false;

handle('library:get', () => loadLib());
handle('library:roots', async () => {
  const l = loadLib();
  const defaults = await games.defaultRoots(ftp);
  return { defaults, custom: l.roots || [], hidden: l.hidden || [] };
});
handle('library:setRoots', ({ custom, hidden }) => { const l = loadLib(); l.roots = custom || []; l.hidden = hidden || []; saveLib(l); return true; });
handle('library:cancel', () => { scanCancel = true; return true; });
let scanBusy = false;
/** Las copias con parches no son otro juego: no salen en la biblioteca (el juego original ya esta). */
function dropCopies(items) {
  const copies = loadSettings().patchCopies || {};
  for (let i = items.length - 1; i >= 0; i--) {
    const p = String(items[i].path || '').toLowerCase();
    if (copies[p] || / parches\.xex$/i.test(p)) items.splice(i, 1);
  }
  return items;
}
handle('library:scan', async () => { scanBusy = true; try { return await libraryScan(); } finally { scanBusy = false; } });
async function libraryScan() {
  scanCancel = false;
  const l = loadLib();
  // sin el FTP de Aurora (consola reiniciandose, juego abierto) no se escanea: se perderia la biblioteca guardada
  if (!ftp.target || !(await portOpen(ftp.target.host, ftp.target.port || 21, 2000))) {
    const e = new Error('El FTP de Aurora no responde (la consola esta arrancando o hay un juego abierto). Tu biblioteca guardada no se toca; escanea cuando estes en Aurora.');
    e.code = 'FTP_OFFLINE'; throw e;
  }
  const defaults = await games.defaultRoots(ftp);
  const roots = [...defaults.filter((r) => !(l.hidden || []).includes(r)), ...(l.roots || [])];
  const cache = new Map((l.items || []).map((i) => [i.path, { size: i.size, titleId: i.titleId, name: i.name, version: i.version, disc: i.disc, kind: i.kind }]));
  const items = await games.scan(ftp, roots, {
    cache,
    cancelled: () => scanCancel,
    onStatus: (p) => send('library:status', p),
    onItem: async (it) => {
      if (it._thumb && it.titleId) await art.putIcon(it.titleId, it._thumb).catch(() => {});
      delete it._thumb;
      if (it.kind === 'xex' && it.titleId) {
        const official = await art.titleName(it.titleId).catch(() => null);
        if (official && !/^(FFFF|0000)/.test(it.titleId)) it.officialName = official;
      }
      send('library:item', it);
    },
  });
  for (const it of items) delete it._thumb;
  // lo que estaba en carpetas que no se pudieron leer se conserva (antes se perdian todos los XEX de XPLAY 500)
  const failed = (items.failed || []).map((d) => `${d.toLowerCase().replace(/\/+$/, '')}/`);
  if (failed.length) {
    const have = new Set(items.map((i) => i.path.toLowerCase()));
    const kept = (l.items || []).filter((i) => !have.has(i.path.toLowerCase()) && failed.some((d) => i.path.toLowerCase().startsWith(d)));
    items.push(...kept);
    ftp.log(`biblioteca: ${failed.length} carpetas no se pudieron leer (${failed.slice(0, 3).join(', ')}); se conservan ${kept.length} juegos de antes`);
  }
  delete items.failed;
  dropCopies(items);
  // un escaneo vacio con biblioteca guardada casi siempre es la consola desapareciendo a mitad: no se guarda
  if (!items.length && (l.items || []).length && !(await portOpen(ftp.target.host, ftp.target.port || 21, 2000))) {
    const e = new Error('La consola dejo de responder durante el escaneo. Tu biblioteca guardada no se toca.');
    e.code = 'FTP_OFFLINE'; throw e;
  }
  l.items = items;
  l.scannedAt = new Date().toISOString();
  saveLib(l);
  linkData('library', { count: items.length, at: l.scannedAt });
  return { items, roots, cancelled: scanCancel };
}
/*
 * Biblioteca al dia sola: al conectar, al volver a Aurora y cada 90 s en Aurora se vuelve a mirar la consola (con la
 * cache, solo se leen los juegos nuevos) y se avisa de los que aparecen o desaparecen. Con un juego abierto no (el FTP
 * esta cerrado), ni durante una transferencia.
 */
let autoScanning = false; let lastAutoScan = 0;
async function autoScan(reason) {
  if (autoScanning || scanBusy || transferBusy || !ftp.target) return null;
  autoScanning = true; lastAutoScan = Date.now();
  try {
    if (!(await portOpen(ftp.target.host, ftp.target.port || 21, 1500))) return null;
    const l = loadLib();
    const defaults = await games.defaultRoots(ftp);
    const roots = [...defaults.filter((r) => !(l.hidden || []).includes(r)), ...(l.roots || [])];
    const cache = new Map((l.items || []).map((i) => [i.path, { size: i.size, titleId: i.titleId, name: i.name, version: i.version, disc: i.disc, kind: i.kind }]));
    const items = await games.scan(ftp, roots, {
      cache, cancelled: () => false,
      onItem: async (it) => {
        if (it._thumb && it.titleId) await art.putIcon(it.titleId, it._thumb).catch(() => {});
        delete it._thumb;
        if (it.kind === 'xex' && it.titleId && !cache.has(it.path)) { const official = await art.titleName(it.titleId).catch(() => null); if (official && !/^(FFFF|0000)/.test(it.titleId)) it.officialName = official; }
        const old = (l.items || []).find((x) => x.path === it.path);
        if (old && old.officialName && !it.officialName) it.officialName = old.officialName;
      },
    });
    for (const it of items) delete it._thumb;
    dropCopies(items);
    // si la consola desaparece a mitad, el resultado no vale
    if (!items.length && (l.items || []).length) return null;
    if (!(await portOpen(ftp.target.host, ftp.target.port || 21, 1500))) return null;
    const before = new Set((l.items || []).map((i) => i.path.toLowerCase()));
    const after = new Set(items.map((i) => i.path.toLowerCase()));
    const added = items.filter((i) => !before.has(i.path.toLowerCase()));
    const removed = (l.items || []).filter((i) => !after.has(i.path.toLowerCase()));
    if (added.length || removed.length || !l.scannedAt) {
      l.items = items; l.scannedAt = new Date().toISOString(); saveLib(l);
      const nm = (i) => i.officialName || i.name;
      ftp.log(`biblioteca: ${reason}: +${added.length} -${removed.length} (${items.length} juegos)`);
      send('library:changed', { added: added.map((i) => ({ name: nm(i), path: i.path, titleId: i.titleId, kind: i.kind })), removed: removed.map((i) => ({ name: nm(i), path: i.path })), count: items.length });
      linkData('library', { count: items.length, at: l.scannedAt });
      return { added: added.length, removed: removed.length };
    }
    return { added: 0, removed: 0 };
  } catch (e) { ftp.log(`biblioteca: revision automatica sin terminar: ${e.message}`); return null; } finally { autoScanning = false; }
}
handle('library:autoScan', () => autoScan('a peticion'));
handle('art:name', (tid) => (/^[0-9A-F]{8}$/i.test(tid || '') ? art.titleName(String(tid).toUpperCase()) : null));
handle('art:get', (tid, opts = {}) => art.get(tid, { files: P.name === 'android' && !(opts && opts.inline) }));
/* Ficha del juego: la que tiene Aurora (datos del Marketplace de Xbox: descripcion, nota de Xbox Live, genero, fecha) */
handle('game:info', async ({ titleId = null } = {}) => {
  if (!/^[0-9A-F]{8}$/i.test(String(titleId || ''))) return null;
  const cdb = await quickContentDb();
  return cdb ? auroraDb.gameInfo(cdb, String(titleId).toUpperCase()) : null;
});
const okTid = (tid) => { if (!/^[0-9A-F]{8}$/i.test(tid || '')) throw new Error('TitleID no valido'); return tid.toUpperCase(); };
handle('art:variants', (tid) => art.variants(okTid(tid)));
handle('art:variant', ({ id, size }) => art.variant(id, size));
handle('art:search', (q) => { if (!q || String(q).trim().length < 2) return []; return art.search(String(q).trim()); });
handle('art:setCustom', async ({ titleId, dataUrl }) => {
  const m = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(String(dataUrl || ''));
  if (!m) throw new Error('Imagen no valida');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 12e6) throw new Error('La imagen es demasiado grande (maximo 12 MB)');
  await art.setCustom(okTid(titleId), buf);
  linkData('art', { titleId: okTid(titleId) });
  return true;
});
handle('art:choose', async ({ titleId, id }) => { const r = await art.choose(okTid(titleId), id); linkData('art', { titleId: okTid(titleId), coverId: String(id) }); return r; });

/* ---------------- Catalogo (temas de Aurora, scripts y homebrew) ---------------- */
handle('catalog:load', () => catalog.load());
handle('catalog:install', async ({ item, vars }) => {
  const inis = [];
  for (const p of b360.INI_CANDIDATES) { const st = await ftp.stat(p); if (st && !st.isDir) inis.push(await ftp.readText(st.path)); }
  const aurora = await catalog.findAurora(ftp, inis);
  send('transfer', { state: 'start', label: `Descargando ${item.name}` });
  const got = await catalog.fetchItem(item, { ...vars, aurora, drive: '/Hdd1' }, (f) => send('transfer', { state: 'progress', label: `Descargando ${item.name}`, done: Math.round(f * 1000), total: 1000 }));
  try {
    const plan = await FtpClass.planUpload(got.entries, got.dest);
    await runTransfer(`Instalando ${item.name}`, (onP) => ftp.uploadPlan(plan, onP));
    return { dest: got.dest, aurora };
  } finally {
    fs.rm(got.tmp, { recursive: true, force: true }).catch(() => {});
  }
});


/* ---------------- Consola: informacion, DashLaunch, xbdm, skin de Aurora ---------------- */
async function activeIni() {
  for (const p of b360.INI_CANDIDATES) {
    const st = await ftp.stat(p);
    if (st && !st.isDir) return { path: st.path, text: await ftp.readText(st.path) };
  }
  return null;
}
async function writeIni(ini, next, label) {
  newBackupSession(label);
  await backupFile(ini.path.replace(/^\//, '').replace(/\//g, '_'), Buffer.from(ini.text, 'latin1'), ini.path);
  await ftp.upload(`${ini.path}.bak`, Buffer.from(ini.text, 'latin1'));
  await ftp.upload(ini.path, Buffer.from(next, 'latin1'));
  const check = await ftp.readText(ini.path);
  if (check.replace(/\r/g, '') !== next.replace(/\r/g, '')) throw new Error('launch.ini no quedo como se esperaba; se guardo copia en el PC y en launch.ini.bak');
}
const toFtp = (p) => {
  const m = /^([A-Za-z0-9]+):\\(.*)$/.exec(p || '');
  if (!m) return null;
  const d = /^hdd$/i.test(m[1]) ? 'Hdd1' : /^usb$/i.test(m[1]) ? 'Usb0' : m[1];
  return `/${d}/${m[2].replace(/\\/g, '/')}`;
};

/* Ultimo estado leido por FTP de cada consola: sirve cuando hay un juego abierto y el FTP de Aurora esta cerrado. */
const ftpCache = new Map();
let dashRefreshing = false;
function rememberDash(def) {
  if (!ftp.target || !def) return;
  ftpCache.set(ftp.target.host, { ...(ftpCache.get(ftp.target.host) || {}), dashboard: def });
  const s = loadSettings();
  if ((s.dashLast || {})[ftp.target.host] !== def) { s.dashLast = { ...(s.dashLast || {}), [ftp.target.host]: def }; saveSettings(s); }
}
/** Ruta FTP del panel (Default de DashLaunch); si no se puede leer, la ultima conocida o el Aurora de la biblioteca. */
async function dashPath({ fresh = false } = {}) {
  // lo ya conocido se usa al momento (leer launch.ini por FTP puede esperar a otras transferencias); se refresca aparte
  const known = ftp.target && ((ftpCache.get(ftp.target.host) || {}).dashboard || (loadSettings().dashLast || {})[ftp.target.host]);
  if (known && !fresh) { if (!dashRefreshing) { dashRefreshing = true; dashPath({ fresh: true }).catch(() => {}).finally(() => { dashRefreshing = false; }); } return toFtp(known); }
  let def = null;
  try {
    const ini = await activeIni();
    def = ini ? (dashlaunch.read(ini.text).options.find((o) => o.key === 'Default') || {}).value : null;
    rememberDash(def);
  } catch (e) { if (e.code !== 'FTP_OFFLINE') throw e; }
  def = def || (ftpCache.get(ftp.target.host) || {}).dashboard;
  if (!def && ftp.target) {
    // sin FTP (dentro de un juego el de Aurora esta cerrado): launch.ini se lee por xbdm
    for (const f of ['Hdd1:\\launch.ini', 'Usb0:\\launch.ini']) {
      const buf = await xbdm.getFile(ftp.target.host, f, { maxBytes: 256 * 1024, timeout: 8000 }).catch(() => null);
      if (!buf) continue;
      def = (dashlaunch.read(buf.toString('latin1')).options.find((o) => o.key === 'Default') || {}).value || null;
      if (def) { rememberDash(def); break; }
    }
  }
  let p = toFtp(def);
  if (!p) { const a = (loadLib().items || []).find((g) => /\/aurora\.xex$/i.test(g.path)); p = a ? a.path : null; }
  return p;
}

/* ---------------- Logros en tiempo real ---------------- */
let achievementsOn = loadSettings().achievements !== false;
const watcher = new AchievementWatcher({
  host: () => (achievementsOn && ftp.target ? ftp.target.host : null),
  onUnlock: (ev) => { ftp.log(`logro: ${ev.gamertag} · ${ev.name} (${ev.gamerscore} G)`); send('achievement', ev); },
  onState: (st) => send('achievements:state', st),
});
watcher.start();
handle('achievements:get', () => watcher.state);
const achLib = require('../core/achievements');
/** Perfiles: gamertag, imagen de jugador, gamerscore y juegos jugados. */
handle('profile:list', () => { if (!ftp.target) throw new Error('No hay consola conectada'); return achLib.readProfiles(ftp.target.host); });
handle('profile:game', ({ xuid, titleId }) => { if (!ftp.target) throw new Error('No hay consola conectada'); return achLib.gameAchievements(ftp.target.host, String(xuid), String(titleId).toUpperCase()); });
handle('achievements:refresh', () => watcher.tick());

/* Posicion de los avisos de logros: general y por juego */
const notifyPos = require('../core/notifypos');
const notifyKeeper = new notifyPos.Keeper({
  host: () => (ftp.target ? ftp.target.host : null),
  pick: (tid) => {
    const s = loadSettings();
    const n = (s.notifyPosGames || {})[String(tid).toUpperCase()] || s.notifyPos;
    return n && n !== notifyPos.DEFAULT ? n : (s.notifyPosTouched ? notifyPos.DEFAULT : null);
  },
  log: (m) => ftp.log(m),
});
notifyKeeper.start();
handle('notifyPos:get', async () => {
  const s = loadSettings();
  const tid = ftp.target ? await xbdm.titleNow(ftp.target.host).catch(() => null) : null;
  return { global: s.notifyPos || notifyPos.DEFAULT, games: s.notifyPosGames || {}, titleId: tid, positions: Object.keys(notifyPos.POSITIONS) };
});
handle('notifyPos:set', async ({ position, titleId = null, clear = false }) => {
  if (!clear) notifyPos.value(position);
  const s = loadSettings();
  s.notifyPosTouched = true;
  if (titleId) {
    s.notifyPosGames = s.notifyPosGames || {};
    if (clear) delete s.notifyPosGames[String(titleId).toUpperCase()]; else s.notifyPosGames[String(titleId).toUpperCase()] = position;
  } else s.notifyPos = position;
  saveSettings(s);
  notifyKeeper.reset();
  // se pone ya mismo si hay consola (lo normal es tener el juego abierto al elegir)
  if (ftp.target) {
    const tid = await xbdm.titleNow(ftp.target.host).catch(() => null);
    const name = notifyKeeper.pick(tid || '');
    // si el juego acaba de cambiar (arrancando) no se toca: lo pone el vigilante 20 s despues
    if (name && tid && tid === notifyKeeper.title && Date.now() - notifyKeeper.changedAt > 20000) { await notifyPos.set(ftp.target.host, name); notifyKeeper.title = tid; notifyKeeper.appliedFor = `${tid}:${name}`; }
  }
  return true;
});
handle('notifyPos:test', async () => {
  if (!ftp.target) throw new Error('No hay consola conectada');
  return xbdm.notify(ftp.target.host, '360 Companion: los avisos saldran aqui');
});

/** La consola volvio tras un reinicio o apagado: sesion FTP nueva y datos en cache olvidados. */
handle('console:recovered', async () => {
  ftp.dropSession();
  liveVerify = null; liveApplied = [];
  xexCache.clear();
  return true;
});
let stateGameKey = null; let stateGameSince = 0;
handle('console:state', async () => {
  if (!ftp.target) return { connected: false };
  const host = ftp.target.host;
  const [ftpUp, run] = await Promise.all([portOpen(host, ftp.target.port || 21, 1500), xbdm.running(host).catch(() => null)]);
  // cambios pendientes en Aurora: con un juego abierto (Aurora cerrada) se aplican solos, 15 s despues de arrancar
  const inGame = run && run.consolePath && !run.isDash && !/aurora\.xex$/i.test(run.consolePath);
  const key = inGame ? run.consolePath : null;
  const backHome = key !== stateGameKey && !key && stateGameKey; // se acaba de volver a Aurora
  if (key !== stateGameKey) { stateGameKey = key; stateGameSince = Date.now(); }
  // biblioteca al dia: al conectar, al volver a Aurora (tras 12 s, cuando el FTP ya responde) y cada 90 s en Aurora
  if (ftpUp && !inGame && (!lastAutoScan || Date.now() - lastAutoScan > 90000 || (backHome && Date.now() - lastAutoScan > 20000))) {
    lastAutoScan = Date.now();
    setTimeout(() => autoScan(backHome ? 'al volver a Aurora' : 'revision periodica'), backHome ? 12000 : 3000);
  }
  if (inGame && Date.now() - stateGameSince > 15000 && pendingAurora().length && !applyingAurora) applyAuroraPending().catch((e) => ftp.log(`aurora: no se aplicaron los cambios: ${e.message}`));
  // con un juego abierto la base de Aurora se puede leer: se guarda una copia reciente para analizar desde Aurora
  else if (inGame && Date.now() - stateGameSince > 60000 && !applyingAurora && !refreshingAuroraDb && Date.now() - auroraDbCopyAt() > 6 * 3600000) {
    refreshingAuroraDb = true;
    readAuroraDbs({ maxAge: 0 }).then((r) => { if (r.fresh) ftp.log('aurora: copia de su base actualizada'); }).catch(() => {}).finally(() => { refreshingAuroraDb = false; });
  }
  if (ftpUp && !tuSyncedHost[ftp.target.host]) { tuSyncedHost[ftp.target.host] = true; setTimeout(() => syncActiveTus(), 8000); }
  return { connected: true, ftp: ftpUp, xbdm: !!run, running: run && { ...run, at: Date.now() }, auroraPending: pendingAurora().length };
});

/* ---------------- Encender la consola (infrarrojos) e identificarla ---------------- */
const ir360 = require('../core/xbox360ir');
/** Lo que se sabe de la consola (se lee de xbdm cuando esta encendida y se guarda para mostrarlo apagada). */
const BOARDS = {
  Xenon: { model: 'Xbox 360 original (Xenon)', glitch: 'JTAG (si el kernel es antiguo) o RGH 1' },
  Zephyr: { model: 'Xbox 360 original (Zephyr, HDMI)', glitch: 'JTAG o RGH 1 / RGH 1.2' },
  Opus: { model: 'Xbox 360 original (Opus)', glitch: 'RGH 1 / RGH 1.2' },
  Falcon: { model: 'Xbox 360 original (Falcon)', glitch: 'RGH 1 / RGH 1.2 / RGH3' },
  Jasper: { model: 'Xbox 360 original (Jasper)', glitch: 'RGH 1 / RGH 1.2 / RGH3' },
  Trinity: { model: 'Xbox 360 S (Trinity)', glitch: 'RGH 2 / RGH 1.2 / RGH3' },
  Corona: { model: 'Xbox 360 S o E (Corona)', glitch: 'RGH 1.2 / RGH3 (EXT_CLK)' },
  Winchester: { model: 'Xbox 360 E (Winchester)', glitch: 'Sin RGH conocido' },
};
function parseIdentity(sysLines, extra = {}) {
  const kv = {};
  for (const l of sysLines || []) for (const m of String(l).matchAll(/(\w+)=([^\s]+)/g)) kv[m[1]] = m[2];
  const board = kv.System || null;
  const b = BOARDS[board] || null;
  return {
    board, model: b ? b.model : (board ? `Xbox 360 (${board})` : null), glitchCompatible: b ? b.glitch : null,
    kernel: kv.Krnl || null, baseKernel: kv.BaseKrnl || null, xdk: kv.XDK || null,
    // un xbdm que responde en una consola de tienda solo es posible con el arranque modificado (RGH o JTAG)
    modded: true, modType: 'RGH / JTAG (arranca código sin firmar: xbdm, DashLaunch y Aurora cargados)',
    ...extra, at: Date.now(),
  };
}
async function readIdentity() {
  const host = ftp.target.host;
  const si = await xbdm.command(host, 'systeminfo');
  const name = await xbdm.command(host, 'dbgname').catch(() => null);
  const id = await xbdm.command(host, 'getconsoleid').catch(() => null);
  const dl = (await activeIni().catch(() => null)) || null;
  const ident = parseIdentity(si.lines, { name: name && name.text, consoleId: id && /consoleid=(\w+)/.exec(id.text) ? /consoleid=(\w+)/.exec(id.text)[1] : null, dashlaunch: dl ? dl.path : null });
  const s = loadSettings(); s.consoleIdentity = { ...(s.consoleIdentity || {}), [host]: ident }; saveSettings(s);
  return ident;
}
handle('console:identity', async ({ refresh = false } = {}) => {
  if (!ftp.target) return null;
  const saved = (loadSettings().consoleIdentity || {})[ftp.target.host];
  if (saved && !refresh) return saved;
  try { return await readIdentity(); } catch (_) { return saved || null; }
});
/** Encender: por un emisor de infrarrojos en la red (Tasmota) desde el PC o el movil; el del telefono va por Android. */
function powerCfg() { return loadSettings().powerOn || { method: null, host: '', cmd: 'on' }; }
handle('power:config', ({ set } = {}) => {
  if (set) { const s = loadSettings(); s.powerOn = { ...powerCfg(), ...set }; saveSettings(s); }
  return { ...powerCfg(), platform: P.name };
});
/** Patron de infrarrojos de la proxima pulsacion (con el bit de alternancia cambiado, como un mando de verdad). */
handle('power:irPattern', ({ cmd } = {}) => {
  const s = loadSettings(); const tg = s.irToggle ? 0 : 1; s.irToggle = tg; saveSettings(s);
  return ir360.burst(cmd || powerCfg().cmd || 'on', tg);
});
async function consoleUp(host) { return (await portOpen(host, 730, 1200)) || (await portOpen(host, 21, 1200)); }
handle('power:wake', async ({ cmd } = {}) => {
  const cfg = powerCfg();
  if (cfg.method !== 'tasmota' || !cfg.host) { const e = new Error('Configura primero cómo encenderla (emisor de infrarrojos)'); e.code = 'NO_IR'; throw e; }
  const s = loadSettings(); const tg = s.irToggle ? 0 : 1; s.irToggle = tg; saveSettings(s);
  const one = ir360.rc6Pattern(ir360.code(cmd || cfg.cmd || 'on', tg));
  const url = `http://${String(cfg.host).replace(/^https?:\/\//, '').replace(/\/+$/, '')}/cm?cmnd=${encodeURIComponent(`IRsend ${ir360.FREQ},${one.join(',')}`)}`;
  for (let i = 0; i < 2; i++) {
    const r = await fetch(url, { signal: AbortSignal.timeout(5000) }).catch((e) => { throw Object.assign(new Error(`El emisor de infrarrojos (${cfg.host}) no responde: ${e.message}`), { code: 'IR_OFFLINE' }); });
    const t = await r.text().catch(() => '');
    if (!r.ok || /error|unknown/i.test(t)) throw new Error(`El emisor respondió: ${t.slice(0, 120) || r.status}`);
    await new Promise((q) => setTimeout(q, 120));
  }
  ftp.log(`encender: infrarrojo enviado por ${cfg.host} (${cmd || cfg.cmd || 'on'})`);
  return { sent: true };
});
// en el PC no hay emisor de infrarrojos propio (en Android lo responde el telefono, ver android-shim.js)
handle('power:phoneInfo', () => ({ hasEmitter: false }));
handle('power:phoneSend', () => { throw new Error('Este equipo no tiene emisor de infrarrojos'); });
/** Espera a que la consola responda (tras encenderla): { on, seconds }. */
handle('power:waitOn', async ({ host = null, timeout = 75000 } = {}) => {
  const h = host || (ftp.target && ftp.target.host) || ((loadSettings().consoles || [])[0] || {}).host;
  if (!h) return { on: false };
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (await consoleUp(h)) return { on: true, seconds: Math.round((Date.now() - t0) / 1000) };
    await new Promise((q) => setTimeout(q, 2000));
  }
  return { on: false };
});

handle('console:info', async () => {
  const host = ftp.target.host;
  const cached = ftpCache.get(host) || {};
  let drives = cached.drives || [];
  let ini = null;
  let hddTop = null;
  let ftpOk = true;
  try {
    drives = (await ftp.list('/')).filter((i) => i.isDir).map((i) => i.name);
    ini = await activeIni();
    hddTop = drives.includes('Hdd1') ? await ftp.list('/Hdd1').catch(() => []) : [];
  } catch (e) {
    if (e.code !== 'FTP_OFFLINE') throw e;
    ftpOk = false;
  }
  const r = ini ? dashlaunch.read(ini.text) : null;
  const def = r ? (r.options.find((o) => o.key === 'Default') || {}).value : cached.dashboard || null;
  if (ftpOk) {
    const has0 = (re) => (hddTop || []).filter((i) => re.test(i.name)).map((i) => i.name);
    ftpCache.set(host, {
      drives, dashboard: def, iniPath: ini ? ini.path : null, plugins: r ? r.plugins : [],
      dashlaunchDirs: has0(/dash.?launch/i), auroraDirs: has0(/aurora/i),
      xbdmFile: (hddTop || []).some((i) => /^xbdm\.xex$/i.test(i.name)), jrpcFile: (hddTop || []).some((i) => /^jrpc2?\.xex$/i.test(i.name)),
    });
  }
  const c = ftpCache.get(host) || {};
  let x = null;
  try { x = await xbdm.info(host); } catch (_) { x = null; }
  const lib = loadLib();
  return {
    host, server: 'FTP', ftpOffline: !ftpOk, drives,
    iniPath: c.iniPath || null, dashboard: def, dashboardFtp: toFtp(def),
    plugins: c.plugins || [],
    dashlaunchDirs: c.dashlaunchDirs || [], auroraDirs: c.auroraDirs || [],
    xbdmFile: !!c.xbdmFile, jrpcFile: !!c.jrpcFile,
    games: (lib.items || []).length, xbdm: x,
  };
});
handle('dashlaunch:read', async () => {
  const ini = await activeIni();
  if (!ini) throw new Error('No se encontro launch.ini en Hdd1 ni en los USB');
  return { iniPath: ini.path, ...dashlaunch.read(ini.text), recommended: dashlaunch.recommend(ini.text) };
});
handle('dashlaunch:apply', async (changes) => {
  const ini = await activeIni();
  if (!ini) throw new Error('No se encontro launch.ini');
  const next = dashlaunch.apply(ini.text, changes);
  await writeIni(ini, next, 'dashlaunch');
  return { iniPath: ini.path, ...dashlaunch.read(next), recommended: dashlaunch.recommend(next) };
});
handle('dashlaunch:enableXbdm', async ({ localPath } = {}) => {
  const ini = await activeIni();
  if (!ini) throw new Error('No se encontro launch.ini');
  if (localPath) await ftp.upload('/Hdd1/xbdm.xex', await fs.readFile(localPath));
  else if (!(await ftp.stat('/Hdd1/xbdm.xex'))) throw new Error('No hay xbdm.xex en Hdd1: elige tu archivo xbdm.xex');
  const r = dashlaunch.read(ini.text);
  if (r.plugins.some((p) => /xbdm\.xex$/i.test(p.value))) return { already: true, iniPath: ini.path };
  const used = new Set(r.plugins.filter((p) => p.value).map((p) => p.key.toLowerCase()));
  const free = [1, 2, 3, 4, 5].find((n) => !used.has(`plugin${n}`));
  if (!free) throw new Error('Los 5 huecos de plugins estan ocupados; libera uno en Blue360 > Plugins');
  const next = dashlaunch.apply(ini.text, [{ section: 'Plugins', key: `plugin${free}`, value: 'Hdd:\\xbdm.xex' }]);
  await writeIni(ini, next, 'activar_xbdm');
  return { slot: free, iniPath: ini.path };
});
handle('dashlaunch:pickXbdm', async () => {
  const r = await P.showOpenDialog({ title: 'Elige tu xbdm.xex', properties: ['openFile'], filters: [{ name: 'xbdm.xex', extensions: ['xex'] }] });
  return r.canceled ? null : r.filePaths[0];
});

handle('console:reboot', async ({ cold = true } = {}) => {
  if (!ftp.target) throw new Error('No hay consola conectada');
  const host = ftp.target.host;
  // primero la orden a la consola: el FTP puede estar colgado si hay un juego abierto
  const r = await xbdm.reboot(host, { cold });
  // solo se cierra la sesion FTP: la consola (y su contraseña) se recuerdan para reconectar sola cuando arranque.
  // Antes se usaba disconnect(), que olvidaba la consola, y la app se quedaba en "Reiniciando…" para siempre.
  ftp.dropSession();
  return r;
});
/** Vuelve a cargar Aurora aunque ya este abierto (para que lea las caratulas nuevas). Solo desde el panel. */
handle('aurora:reload', async () => {
  if (!ftp.target) throw new Error('No hay consola conectada');
  const p = await dashPath();
  if (!p) throw new Error('No se conoce la ruta de Aurora');
  const run = await xbdm.running(ftp.target.host);
  if (!run || !run.isDash) throw new Error('Hay un juego abierto: la carátula se verá al volver a Aurora.');
  await xbdm.xamLaunchEx(ftp.target.host, p);
  ftp.dropSession();
  return true;
});
handle('console:restartDash', async (hint) => {
  const p = await dashPath();
  if (!p) throw new Error('No se conoce la ruta del panel (Default de launch.ini). Abre Consola > Informacion estando en Aurora una vez.');
  return xbdm.smartLaunch(ftp.target.host, p, { hint });
});

handle('aurora:status', async () => {
  const ini = await activeIni();
  const inis = ini ? [ini.text] : [];
  const dir = await catalog.findAurora(ftp, inis);
  return aurora.status(ftp, dir);
});
const xzp = require('../core/xzp');
const previewDir = () => path.join(dataDir(), 'skins');
async function auroraDir() {
  const ini = await activeIni();
  return catalog.findAurora(ftp, ini ? [ini.text] : []);
}
/* ---------- Bases de datos de Aurora: lectura, analisis, rutas de busqueda, TU y cambios pendientes ----------
 * Aurora guarda sus juegos en Data/Databases/content.db y sus ajustes en settings.db, y los tiene abiertos mientras
 * corre. Leer: por FTP (Aurora abierta), por xbdm (con un juego abierto) o la ultima copia guardada en el equipo.
 * Cambiar: solo con Aurora cerrada (un juego abierto), por xbdm, con copia de seguridad y comprobando lo escrito.
 * Los cambios esperan en una cola y se aplican solos la proxima vez que se abre un juego; al volver, Aurora los ve
 * (y vuelve a buscar juegos). Probado en la consola de Roger (18-12-2026).
 */
const auroraDb = require('../core/auroradb');
const APP_RE = /\/(apps?|tools?|homebrew|utilidades|aplicaciones)\/|\/(aurora|fsd|freestyle|xexmenu|xm360|dashlaunch|launch)[^/]*\.xex$|\/aurora[^/]*\//i;
const AURORA_DBS = ['content.db', 'settings.db'];
let refreshingAuroraDb = false;
function auroraDbCopyAt() { try { return fss.statSync(path.join(auroraDbDir(), 'content.db')).mtimeMs; } catch (_) { return 0; } }
let auroraDbMem = null; // { at, fresh, dir, content: Buffer, settings: Buffer }
const auroraDbDir = () => path.join(dataDir(), 'aurora-db');
function lastAuroraDir() { return loadSettings().auroraDirLast || '/Hdd1/Aurora 0.7b.2'; }
async function readAuroraDbs({ maxAge = 90000 } = {}) {
  if (auroraDbMem && Date.now() - auroraDbMem.at < maxAge) return auroraDbMem;
  let dir = null;
  try { dir = await auroraDir(); } catch (_) { dir = null; }
  if (dir) { const st = loadSettings(); if (st.auroraDirLast !== dir) { st.auroraDirLast = dir; saveSettings(st); } }
  dir = dir || lastAuroraDir();
  const out = { at: Date.now(), fresh: false, dir };
  for (const name of AURORA_DBS) {
    let buf = null;
    try { buf = await ftp.download(`${dir}/Data/Databases/${name}`); } catch (_) { buf = null; }
    if ((!buf || buf.length < 1024) && ftp.target) {
      try { buf = await xbdm.getFile(ftp.target.host, xbdm.toConsolePath(`${dir}/Data/Databases/${name}`), { timeout: 30000 }); } catch (_) { buf = null; }
    }
    if (buf && buf.length >= 1024 && buf.toString('latin1', 0, 15) === 'SQLite format 3') {
      out[name.replace('.db', '')] = buf; out.fresh = true;
      await fs.mkdir(auroraDbDir(), { recursive: true });
      await fs.writeFile(path.join(auroraDbDir(), name), buf);
    } else {
      try { out[name.replace('.db', '')] = await fs.readFile(path.join(auroraDbDir(), name)); out.fresh = false; } catch (_) { /* nunca se leyo */ }
    }
  }
  if (!out.content) { const e = new Error('No se pudo leer la base de datos de Aurora (ni por FTP ni por xbdm)'); e.code = 'NO_AURORA_DB'; throw e; }
  auroraDbMem = out;
  if (out.fresh && !tuSyncing) setTimeout(() => syncActiveTus(), 2000);
  return out;
}
/**
 * La base de juegos de Aurora al momento, sin red: la de memoria o la copia guardada en el equipo. Si es vieja (o no
 * hay), se lee otra en segundo plano. Para fichas y datos que se muestran al instante (inicio, juego en marcha).
 */
let quickDb = null; // { buf, db }
let quickReading = false;
async function quickContentDb() {
  let buf = auroraDbMem && auroraDbMem.content;
  if (!buf) { try { buf = await fs.readFile(path.join(auroraDbDir(), 'content.db')); } catch (_) { buf = null; } }
  const stale = !auroraDbMem || Date.now() - auroraDbMem.at > 10 * 60000;
  if ((stale || !buf) && !quickReading && ftp.target && (!buf || Date.now() - auroraDbCopyAt() > 6 * 3600000)) { quickReading = true; readAuroraDbs({ maxAge: 10 * 60000 }).catch(() => {}).finally(() => { quickReading = false; }); }
  if (!buf && quickReading) { // primera vez: se espera un poco a la lectura
    for (let i = 0; i < 40 && quickReading && !(auroraDbMem && auroraDbMem.content); i++) await new Promise((r) => setTimeout(r, 250));
    buf = auroraDbMem && auroraDbMem.content;
  }
  if (!buf) return null;
  if (!quickDb || quickDb.buf !== buf) { const SQL = await auroraSql(); quickDb = { buf, db: new SQL.Database(buf) }; }
  return quickDb.db;
}
async function openAuroraDbs(opts) {
  const r = await readAuroraDbs(opts);
  const SQL = await auroraSql();
  return { ...r, cdb: new SQL.Database(r.content), sdb: r.settings ? new SQL.Database(r.settings) : null };
}
const pendingAurora = () => loadSettings().auroraPending || [];
function queueAurora(change) {
  const s = loadSettings();
  const list = (s.auroraPending || []).filter((c) => JSON.stringify(c) !== JSON.stringify(change));
  // un TU por juego: el ultimo pedido manda
  const keep = change.type === 'setTu' ? list.filter((c) => !(c.type === 'setTu' && c.titleId === change.titleId)) : list;
  s.auroraPending = [...keep, change];
  saveSettings(s);
  send('aurora:pending', { count: s.auroraPending.length });
}
let applyingAurora = null;
/** Aplica la cola en las bases de Aurora. Solo con Aurora cerrada (un juego abierto). */
async function applyAuroraPending({ force = false } = {}) {
  if (applyingAurora) return applyingAurora;
  const pending = pendingAurora();
  if (!pending.length || !ftp.target) return { applied: 0 };
  applyingAurora = (async () => {
    const host = ftp.target.host;
    const run = await xbdm.running(host).catch(() => null);
    if (!run || run.isDash || /aurora\.xex$/i.test(run.consolePath || '')) { if (force) throw new Error('Aurora esta abierta: los cambios se aplican solos al abrir un juego.'); return { applied: 0, waiting: true }; }
    const dir = lastAuroraDir();
    const SQL = await auroraSql();
    const bufs = {};
    for (const name of AURORA_DBS) bufs[name] = await xbdm.getFile(host, xbdm.toConsolePath(`${dir}/Data/Databases/${name}`), { timeout: 60000 });
    const cdb = new SQL.Database(bufs['content.db']);
    const sdb = new SQL.Database(bufs['settings.db']);
    const devId = (() => { try { return auroraDb.rows(cdb, "select DeviceId from MountedDevices where DeviceName = 'Hdd1'")[0].DeviceId; } catch (_) { return null; } })();
    let n = 0;
    for (const c of pending) {
      if (c.type === 'deleteItems' && c.ids && c.ids.length) { cdb.run(`delete from ContentItems where Id in (${c.ids.map(Number).join(',')})`); n++; }
      if (c.type === 'addScanPath' && devId) {
        const exists = auroraDb.rows(sdb, 'select Id from ScanPaths where lower(Path) = lower(?)', [c.path]);
        if (exists.length) sdb.run('update ScanPaths set Depth = ? where Id = ?', [Math.max(c.depth, 1), exists[0].Id]);
        else sdb.run('insert into ScanPaths (Path, DeviceId, Depth, ScriptData, OptionsFlag) values (?, ?, ?, ?, 1)', [c.path, c.deviceId || devId, c.depth, '']);
        n++;
      }
      if (c.type === 'setScanDepth') { sdb.run('update ScanPaths set Depth = ? where Id = ?', [c.depth, c.id]); n++; }
      if (c.type === 'moveItem' && c.id) {
        cdb.run('delete from ContentItems where lower(Directory) = lower(?) and lower(Executable) = lower(?) and Id != ?', [c.directory, c.executable, Number(c.id)]);
        cdb.run('update ContentItems set Directory = ?, ScanPathId = ? where Id = ?', [c.directory, Number(c.scanPathId), Number(c.id)]);
        n++;
      }
      if (c.type === 'relink' && c.keep && c.drop) {
        const keepRow = auroraDb.rows(cdb, 'select Id from ContentItems where Id = ?', [Number(c.keep)]);
        if (keepRow.length) {
          cdb.run('delete from ContentItems where Id = ?', [Number(c.drop)]);
          cdb.run('update ContentItems set Directory = ?, ScanPathId = ? where Id = ?', [c.directory, Number(c.scanPathId), Number(c.keep)]);
          n++;
        }
      }
      if (c.type === 'setTitleName' && c.name) { cdb.run('update ContentItems set TitleName = ? where Id = ?', [String(c.name).slice(0, 120), Number(c.id)]); n++; }
      if (c.type === 'removeScanPath') { sdb.run('delete from ScanPaths where Id = ?', [c.id]); n++; }
      if (c.type === 'setTu') {
        const ids = auroraDb.rows(cdb, 'select Id from TitleUpdates where TitleId = ?', [auroraDb.intTid(c.titleId)]).map((r) => r.Id);
        if (ids.length) sdb.run(`delete from ActiveTitleUpdates where TitleUpdateId in (${ids.join(',')})`);
        if (c.id) sdb.run('insert or ignore into ActiveTitleUpdates (TitleUpdateId) values (?)', [c.id]);
        n++;
      }
    }
    newBackupSession('aurora_bases');
    const outs = { 'content.db': Buffer.from(cdb.export()), 'settings.db': Buffer.from(sdb.export()) };
    for (const name of AURORA_DBS) {
      const target = xbdm.toConsolePath(`${dir}/Data/Databases/${name}`);
      if (outs[name].equals(bufs[name])) continue;
      await backupFile(name, bufs[name], `${dir}/Data/Databases/${name}`);
      await xbdm.sendFile(host, target, outs[name]);
      const back = await xbdm.getFile(host, target, { timeout: 60000 });
      if (!back.equals(outs[name])) { await xbdm.sendFile(host, target, bufs[name]); throw new Error(`${name} no quedó bien en la consola; se dejó como estaba`); }
    }
    const s = loadSettings(); s.auroraPending = []; saveSettings(s);
    auroraDbMem = null;
    ftp.log(`aurora: ${n} cambios aplicados en sus bases (copia en el equipo); Aurora los vera al volver`);
    send('aurora:pending', { count: 0, applied: n });
    return { applied: n };
  })().finally(() => { applyingAurora = null; });
  return applyingAurora;
}

/* ---- analisis: juegos que hay en disco y Aurora no muestra, y por que ---- */
const auroraScanRoot = (sp) => `/Hdd1${String(sp.Path || '').replace(/\\/g, '/').replace(/\/$/, '')}`;
async function analyzeAurora() {
  const { cdb, sdb, fresh, dir } = await openAuroraDbs({ maxAge: 15000 });
  const items = auroraDb.rows(cdb, 'select Id, Directory, Executable, TitleId, MediaId, BaseVersion, DiscNum, FileType, TitleName, ScanPathId from ContentItems');
  const scanPaths = sdb ? auroraDb.rows(sdb, 'select * from ScanPaths') : [];
  const libItems = ((await Promise.resolve(loadLib()).catch(() => null)) || { items: [] }).items || [];
  const lp = (g) => g.path.toLowerCase();
  const itemPath = (it) => `/hdd1${String(it.Directory).replace(/\\/g, '/').replace(/\/+$/, '')}/${String(it.Executable)}`.toLowerCase().replace(/\/+/g, '/');
  const libSet = new Set(libItems.map(lp));
  const itemSet = new Set(items.map(itemPath));
  const tidSet = new Set(items.map((i) => auroraDb.hexTid(i.TitleId)));
  // entradas de Aurora cuyo archivo ya no esta (se comprueban solo las que la biblioteca de la app no conoce)
  const orphans = [];
  const listCache = new Map();
  const listOf = async (d) => { if (!listCache.has(d)) listCache.set(d, await ftp.list(d).catch(() => null)); return listCache.get(d); };
  for (const it of items) {
    if (libSet.has(itemPath(it))) continue;
    const d = `/Hdd1${String(it.Directory).replace(/\\/g, '/').replace(/\/+$/, '')}`;
    const l = await listOf(d);
    if (l && !l.some((e) => e.name.toLowerCase() === String(it.Executable).toLowerCase())) orphans.push({ id: it.Id, name: it.TitleName || '', path: `${d}/${it.Executable}` });
  }
  // juegos movidos (Ordenar, o a mano): la entrada vieja se queda sin archivo y Aurora crea otra nueva sin caratula.
  // Se une: la vieja (con su caratula y datos en GameData) pasa a la ruta nueva y la nueva sobra.
  const relinks = [];
  const orphanIdSet = new Set(orphans.map((o) => o.id));
  for (const o of orphans) {
    const old = items.find((i) => i.Id === o.id);
    if (!old) continue;
    const twin = items.find((i) => i.Id !== old.Id && !orphanIdSet.has(i.Id) && i.TitleId === old.TitleId && Number(i.FileType) === Number(old.FileType)
      && String(i.Executable).toLowerCase() === String(old.Executable).toLowerCase() && Number(i.MediaId || 0) === Number(old.MediaId || 0)
      && !relinks.some((r) => r.drop === i.Id));
    if (twin) relinks.push({ keep: old.Id, drop: twin.Id, directory: twin.Directory, scanPathId: twin.ScanPathId, name: old.TitleName || twin.TitleName || '', from: o.path, to: itemPath(twin) });
  }
  // juegos de la app que Aurora no tiene, con el motivo
  const missing = [];
  const blockers = new Map();
  for (const g of libItems) {
    if (itemSet.has(lp(g)) || (g.titleId && tidSet.has(String(g.titleId).toUpperCase()) && !/^FFFE07D1/i.test(g.titleId))) continue;
    if (!/^\/hdd1\//i.test(g.path)) { missing.push({ ...pick(g), reason: 'device' }); continue; }
    const folder = g.path.replace(/\/[^/]+$/, '');
    const gameDir = g.kind === 'xex' ? folder : folder.replace(/\/[0-9A-F]{8}$/i, '').replace(/\/[0-9A-F]{8}$/i, ''); // GOD/Arcade: <TID>/<tipo>/<paquete>
    const sp = scanPaths.map((x) => ({ x, root: auroraScanRoot(x) })).filter(({ root }) => folder.toLowerCase().startsWith(`${root.toLowerCase()}/`) || folder.toLowerCase() === root.toLowerCase())
      .sort((a, b) => b.root.length - a.root.length)[0];
    if (!sp) { missing.push({ ...pick(g), reason: 'outside', suggest: suggestRoot(g.path) }); continue; }
    const depth = folder.slice(sp.root.length).split('/').filter(Boolean).length + (g.kind === 'xex' ? 0 : 0);
    if (depth > sp.x.Depth) { missing.push({ ...pick(g), reason: 'deep', scanPath: sp.x.Path, scanId: sp.x.Id, need: depth }); continue; }
    // un default.xex en una carpeta de por medio hace que Aurora no mire mas adentro
    let blocked = null;
    const parts = gameDir.slice(sp.root.length).split('/').filter(Boolean);
    for (let i = 0; i < parts.length; i++) {
      const anc = `${sp.root}${i ? '/' + parts.slice(0, i).join('/') : ''}`;
      const l = await listOf(anc);
      const f = l && l.find((e) => !e.isDir && e.name.toLowerCase() === 'default.xex');
      if (f && anc.toLowerCase() !== gameDir.toLowerCase()) { blocked = `${anc}/${f.name}`; break; }
    }
    if (blocked) { blockers.set(blocked.toLowerCase(), blocked); missing.push({ ...pick(g), reason: 'blocked', blocker: blocked }); continue; }
    missing.push({ ...pick(g), reason: 'pending' });
  }
  // repetidos (misma fila dos veces, o el mismo juego en dos carpetas)
  const ftpOf = (it) => `/Hdd1${String(it.Directory).replace(/\\/g, '/').replace(/\/+$/, '')}/${it.Executable}`.replace(/\/+/g, '/');
  const byId = new Map(items.map((i) => [i.Id, i]));
  const duplicates = auroraDb.duplicates(items, { isApp: (it) => APP_RE.test(ftpOf(it)) || RISKY_TOOL.test(ftpOf(it)) || /^FFFF/i.test(auroraDb.hexTid(it.TitleId)) })
    .map((g) => ({ ...g, items: g.items.map((x) => ({ ...x, ftpPath: ftpOf(byId.get(x.id)), keep: x.id === g.keep })) }));
  // juegos que Aurora muestra con un nombre que no dice nada (la carpeta "00007000", un TitleID, "default"...)
  const badNames = [];
  for (const it of items) {
    const nm = String(it.TitleName || '').trim();
    const folderName = String(it.Directory || '').replace(/\\+$/, '').split('\\').pop();
    if (!auroraDb.badTitleName(nm, folderName)) continue;
    const tid = auroraDb.hexTid(it.TitleId);
    const lib = libItems.find((g) => g.path.toLowerCase() === itemPath(it));
    let good = (lib && lib.officialName) || null;
    if (!good && tid && !/^(FFFF|0000)/.test(tid)) good = await art.titleName(tid).catch(() => null);
    if (good && !auroraDb.badTitleName(good, '')) badNames.push({ id: it.Id, titleId: tid, from: nm, to: good, path: ftpOf(it) });
  }
  function pick(g) { return { name: g.officialName || g.name, titleId: g.titleId, path: g.path, kind: g.kind, app: APP_RE.test(g.path || '') || /^(FFFF011D|FFFE07D1)$/i.test(g.titleId || ''), risky: RISKY_TOOL.test(`${g.path} ${g.name}`) }; }
  function suggestRoot(p) { const parts = p.split('/').filter(Boolean); return parts.length > 2 ? `\\${parts[1]}` : null; }
  return {
    fresh, dir,
    scanPaths: scanPaths.map((x) => ({ id: x.Id, path: x.Path, depth: x.Depth, count: items.filter((i) => i.ScanPathId === x.Id).length })),
    total: items.length, orphans: orphans.filter((o) => !relinks.some((r) => r.keep === o.id)), relinks, missing, blockers: [...blockers.values()], duplicates: duplicates.filter((g) => !g.items.some((x) => relinks.some((r) => r.drop === x.id || r.keep === x.id))), badNames, dupMoved: loadSettings().auroraDupMoved || [], pending: pendingAurora(),
  };
}
handle('aurora:analyze', () => analyzeAurora());

/**
 * Arreglo automatico: aparta los default.xex que tapan carpetas (a Hdd1/Apps, para que el acceso siga saliendo en
 * Aurora), y deja en cola borrar las entradas huerfanas y anadir rutas o profundidad para los juegos que faltan.
 * Con un juego abierto se aplica al momento; si no, al abrir el siguiente juego.
 */
async function repairAurora({ includeApps = false } = {}) {
  const a = await analyzeAurora();
  const done = { moved: [], queued: 0 };
  for (const b of a.blockers) {
    const folder = b.replace(/\/[^/]+$/, '');
    const nameHint = folder.split('/').pop();
    let label = /^0{16}$/.test(nameHint) ? 'Interfaz Xbox 360' : `Acceso ${nameHint}`;
    try { const hd = xi.readHeader(await ftp.download(b, 64 * 1024)); if (hd.titleId === 'FFFE07D1') label = 'Interfaz Xbox 360'; } catch (_) { /* nombre por carpeta */ }
    const dest = `/Hdd1/Apps/${label}`;
    await ftp.mkdir('/Hdd1/Apps').catch(() => {});
    await ftp.mkdir(dest).catch(() => {});
    const exists = (await ftp.list(dest).catch(() => [])).some((e) => e.name.toLowerCase() === 'default.xex');
    const buf = await ftp.download(b);
    newBackupSession('aurora_acceso');
    await backupFile('default.xex', buf, b);
    if (!exists) await ftp.upload(`${dest}/default.xex`, buf);
    await ftp.remove(b);
    done.moved.push({ from: b, to: `${dest}/default.xex` });
    ftp.log(`aurora: ${b} tapaba la busqueda de juegos; movido a ${dest}`);
  }
  // repetidos: la fila de mas en la base se borra; la copia de mas en el disco se aparta (no se borra)
  done.dups = { entries: 0, moved: [] };
  const dropIds = [];
  for (const g of a.duplicates) {
    if (g.kind === 'entry') { dropIds.push(...g.drop); done.dups.entries += g.drop.length; continue; }
    if (g.kind !== 'copy') continue;
    for (const id of g.drop) {
      const it = g.items.find((x) => x.id === id);
      try { const m = await moveDuplicate(g, it, a); dropIds.push(id); done.dups.moved.push(m); } catch (err) { ftp.log(`aurora: no se pudo apartar ${it.ftpPath}: ${err.message}`); }
    }
  }
  if (dropIds.length) { queueAurora({ type: 'deleteItems', ids: dropIds }); done.queued++; }
  // juegos movidos: se une la entrada vieja (con caratula) con la nueva
  done.relinked = 0;
  for (const r of a.relinks || []) {
    if (pendingAurora().some((c) => c.type === 'relink' && c.keep === r.keep)) continue;
    queueAurora({ type: 'relink', keep: r.keep, drop: r.drop, directory: r.directory, scanPathId: r.scanPathId }); done.queued++; done.relinked++;
  }
  // las entradas que apuntaban a esos accesos, y las huerfanas
  const orphanIds = a.orphans.map((o) => o.id);
  if (orphanIds.length) { queueAurora({ type: 'deleteItems', ids: orphanIds }); done.queued++; }
  // nombres sin sentido ("00007000"): se pone el nombre oficial del juego
  done.renamed = [];
  for (const b of a.badNames || []) {
    if (pendingAurora().some((c) => c.type === 'setTitleName' && c.id === b.id)) continue;
    queueAurora({ type: 'setTitleName', id: b.id, name: b.to }); done.queued++;
    done.renamed.push(b);
    ftp.log(`aurora: ${b.path} se veia como "${b.from}"; se llamara "${b.to}"`);
  }
  const roots = new Map();
  for (const m of a.missing) {
    if ((m.app || m.risky) && !includeApps) continue;
    if (m.reason === 'outside' && m.suggest) {
      const depth = m.path.split('/').filter(Boolean).length - 1 - m.suggest.split('\\').filter(Boolean).length;
      roots.set(m.suggest.toLowerCase(), { path: m.suggest, depth: Math.max(3, depth + 1, (roots.get(m.suggest.toLowerCase()) || {}).depth || 0) });
    }
    if (m.reason === 'deep') { queueAurora({ type: 'setScanDepth', id: m.scanId, depth: m.need + 1 }); done.queued++; }
  }
  for (const r of roots.values()) { queueAurora({ type: 'addScanPath', path: r.path, depth: r.depth }); done.queued++; }
  let applied = null;
  if (pendingAurora().length) applied = await applyAuroraPending().catch((e) => ({ error: e.message }));
  return { ...done, applied, pending: pendingAurora().length, before: { missing: a.missing.length, orphans: a.orphans.length } };
}
handle('aurora:repair', (o) => repairAurora(o || {}));

/* ---- juegos repetidos: la copia de mas se mueve a Hdd1/360Companion/Duplicados (fuera de las rutas de Aurora) ---- */
const DUP_DIR = '/Hdd1/360Companion/Duplicados';
const ftpExists = async (p) => { const dir = p.replace(/\/[^/]+$/, ''); const name = p.split('/').pop().toLowerCase(); const l = await ftp.list(dir).catch(() => null); return l ? l.find((e) => e.name.toLowerCase() === name) || null : null; };
async function mkdirs(p) { const parts = p.split('/'); for (let i = 3; i <= parts.length; i++) await ftp.mkdir(parts.slice(0, i).join('/')).catch(() => {}); }
async function moveDuplicate(g, it, a) {
  const keepIt = g.items.find((x) => x.keep);
  if (!keepIt || !(await ftpExists(keepIt.ftpPath))) throw new Error('la copia que se queda no esta en el disco');
  const src = it.ftpPath;
  if (!(await ftpExists(src))) throw new Error('ya no esta');
  const safe = (x) => String(x || '').replace(/[^A-Za-z0-9 ._-]+/g, '').trim().slice(0, 30) || 'juego';
  let base = `${DUP_DIR}/${g.titleId} ${safe(g.name)}`;
  for (let n = 2; await ftpExists(base); n++) base = `${DUP_DIR}/${g.titleId} ${safe(g.name)} ${n}`;
  await mkdirs(base);
  const moves = [];
  if (Number(g.fileType) === 1) {
    // XEX: la carpeta entera, si solo tiene este juego
    const folder = src.replace(/\/[^/]+$/, '');
    const roots = a.scanPaths.map((p) => `/hdd1${p.path.replace(/\\/g, '/')}`.toLowerCase().replace(/\/+$/, ''));
    const lf = folder.toLowerCase();
    if (roots.includes(lf) || lf.split('/').length < 4) throw new Error('la carpeta es una ruta de busqueda');
    const others = (await openAuroraDbs({ maxAge: 60000 })).cdb;
    const inside = auroraDb.rows(others, 'select Directory, Executable from ContentItems').filter((r) => `/hdd1${String(r.Directory).replace(/\\/g, '/').replace(/\/+$/, '')}`.toLowerCase().startsWith(`${lf}/`));
    if (inside.length) throw new Error('la carpeta tiene otros juegos dentro');
    moves.push([folder, `${base}/${folder.split('/').pop()}`]);
  } else {
    moves.push([src, `${base}/${src.split('/').pop()}`]);
    if (await ftpExists(`${src}.data`)) moves.push([`${src}.data`, `${base}/${src.split('/').pop()}.data`]);
  }
  for (const [f, t2] of moves) { await ftp.rename(f, t2); ftp.log(`aurora: repetido ${g.name || g.titleId}: ${f} -> ${t2}`); }
  const rec = { titleId: g.titleId, name: g.name, moves, at: Date.now() };
  const s = loadSettings(); s.auroraDupMoved = [...(s.auroraDupMoved || []), rec].slice(-50); saveSettings(s);
  // la biblioteca de la app tampoco debe mostrar la copia apartada
  try { const l = loadLib(); const lp = src.toLowerCase(); const before = l.items.length; l.items = l.items.filter((x) => String(x.path).toLowerCase() !== lp); if (l.items.length !== before) saveLib(l); } catch (_) { /* se ve en el siguiente escaneo */ }
  return rec;
}
/** Borra las copias repetidas apartadas (Hdd1/360Companion/Duplicados): libera su espacio. */
handle('aurora:purgeDups', async () => {
  const items = await ftp.list(DUP_DIR).catch(() => []);
  let freed = 0;
  const sizeOf = async (p) => { let t2 = 0; for (const e of await ftp.list(p).catch(() => [])) t2 += e.isDir ? await sizeOf(e.path) : (e.size || 0); return t2; };
  for (const e of items) { freed += e.isDir ? await sizeOf(e.path) : (e.size || 0); }
  await ftp.removeDir(DUP_DIR).catch((err) => { if (items.length) throw err; });
  const s2 = loadSettings(); s2.auroraDupMoved = []; saveSettings(s2);
  ftp.log(`aurora: repetidos apartados borrados (${(freed / 1073741824).toFixed(2)} GB)`);
  addHistory({ kind: 'purge', ok: true, bytes: freed, items: items.map((e) => ({ name: e.name, from: e.path, dest: null })) });
  return { freed, count: items.length };
});
/** Devuelve una copia apartada a su sitio (Aurora la vuelve a encontrar al escanear). */
handle('aurora:restoreDup', async ({ at } = {}) => {
  const s = loadSettings();
  const rec = (s.auroraDupMoved || []).find((r) => r.at === at);
  if (!rec) throw new Error('No está en la lista de copias apartadas');
  for (const [f, t2] of rec.moves.slice().reverse()) {
    if (await ftpExists(f)) throw new Error(`Ya hay algo en ${f}`);
    await mkdirs(f.replace(/\/[^/]+$/, ''));
    await ftp.rename(t2, f);
  }
  s.auroraDupMoved = s.auroraDupMoved.filter((r) => r !== rec); saveSettings(s);
  return true;
});
/** Aparta a mano una copia (de un grupo 'similar', o la que el usuario prefiera quitar). */
handle('aurora:dropDup', async ({ id } = {}) => {
  const a = await analyzeAurora();
  const g = a.duplicates.find((x) => x.items.some((i) => i.id === Number(id)));
  if (!g) throw new Error('Esa copia ya no sale repetida');
  const it = g.items.find((i) => i.id === Number(id));
  const other = g.items.find((i) => i.id !== it.id);
  const g2 = { ...g, items: g.items.map((i) => ({ ...i, keep: i.id === other.id })) };
  const rec = await moveDuplicate(g2, it, a);
  queueAurora({ type: 'deleteItems', ids: [it.id] });
  const applied = await applyAuroraPending().catch(() => null);
  return { ...rec, applied };
});
handle('aurora:applyPending', () => applyAuroraPending({ force: true }));
handle('aurora:scanPath', ({ action, path: p, depth = 3, id } = {}) => {
  if (action === 'add') { if (!/^\\[^:*?"<>|]+$/.test(String(p || ''))) throw new Error('Ruta no valida (ej.: \\Juegos)'); queueAurora({ type: 'addScanPath', path: p, depth: Math.max(1, Math.min(10, Number(depth) || 3)) }); }
  else if (action === 'remove') queueAurora({ type: 'removeScanPath', id: Number(id) });
  else if (action === 'depth') queueAurora({ type: 'setScanDepth', id: Number(id), depth: Math.max(1, Math.min(10, Number(depth) || 3)) });
  return applyAuroraPending().catch(() => ({ applied: 0, waiting: true }));
});
handle('aurora:pending', () => pendingAurora());

/* ---- actualizaciones (TU) de Aurora: cual esta activa, y activarla de verdad ---- */
async function liveTuPath(tu) {
  const lp = String(tu.livePath || '').replace(/\\/g, '/').replace(/\/+$/, '');
  return `/Hdd1${lp}/${tu.file}`;
}
async function tusOf(titleId = null, maxAge = 15000) {
  const { cdb, sdb, dir } = await openAuroraDbs({ maxAge });
  const list = auroraDb.titleUpdates(cdb, sdb, titleId);
  // lo pedido en la app y aun no escrito en Aurora (se escribe al abrir el siguiente juego) ya cuenta
  for (const c of pendingAurora().filter((x) => x.type === 'setTu')) {
    for (const tu of list) if (tu.titleId === c.titleId) { tu.active = c.id === tu.id; tu.pendingInAurora = true; }
  }
  const placed = loadSettings().tuPlaced || {};
  for (const tu of list) {
    tu.livePathFtp = await liveTuPath(tu);
    const parent = tu.livePathFtp.replace(/\/[^/]+$/, '');
    const l = await ftp.list(parent).catch(() => null);
    const f = l && l.find((e) => e.name.toLowerCase() === tu.file.toLowerCase());
    tu.live = !!(f && Math.abs(f.size - (Number(String(tu.size).replace(/[^\d.]/g, '')) * 1048576 || f.size)) < 2 * 1048576);
    tu.placedByApp = !!placed[tu.livePathFtp.toLowerCase()];
    tu.backupFtp = auroraDb.ftpPathOf(tu.backupPath, { auroraDir: dir });
  }
  return list;
}
handle('aurora:tus', ({ titleId = null } = {}) => tusOf(titleId));
/**
 * Activa una actualizacion (o ninguna con id null): la copia a su sitio (Content/.../000B0000 o Cache) para que la
 * consola la cargue la abra quien la abra (Aurora o la app), y deja en cola marcarla activa en Aurora.
 */
handle('aurora:setTu', async ({ titleId, id = null } = {}) => {
  const tid = String(titleId || '').toUpperCase();
  if (!/^[0-9A-F]{8}$/.test(tid)) throw new Error('TitleID no valido');
  const list = await tusOf(tid);
  const want = id ? list.find((t) => t.id === Number(id)) : null;
  if (id && !want) throw new Error('Esa actualización no está en Aurora');
  const s = loadSettings(); s.tuPlaced = s.tuPlaced || {};
  // quitar las otras de su sitio (solo si las puso la app o si son de este juego en Content)
  for (const t of list) {
    if (want && t.livePathFtp.toLowerCase() === want.livePathFtp.toLowerCase()) continue;
    if (t.live && (t.placedByApp || /\/Content\/0{16}\//i.test(t.livePathFtp))) {
      await ftp.remove(t.livePathFtp).catch(() => {});
      delete s.tuPlaced[t.livePathFtp.toLowerCase()];
    }
  }
  if (want) {
    const buf = await ftp.download(want.backupFtp);
    const parts = want.livePathFtp.split('/').slice(0, -1);
    for (let i = 3; i <= parts.length; i++) await ftp.mkdir(parts.slice(0, i).join('/')).catch(() => {});
    await ftp.upload(want.livePathFtp, buf);
    const st = await ftp.stat(want.livePathFtp);
    if (!st || st.size !== buf.length) throw new Error('La actualización no quedó completa en la consola');
    s.tuPlaced[want.livePathFtp.toLowerCase()] = { titleId: tid, id: want.id, at: Date.now() };
  }
  saveSettings(s);
  queueAurora({ type: 'setTu', titleId: tid, id: want ? want.id : null });
  ftp.log(`tu: ${tid} ${want ? `activada ${want.name} en ${want.livePathFtp}` : 'sin actualizacion'}`);
  const applied = await applyAuroraPending().catch(() => ({ applied: 0, waiting: true }));
  return { ok: true, applied };
});

/* ---------- Diseno de los avisos de la consola (plugins de DashLaunch) y layouts de Aurora ---------- */
const notifySkin = require('../core/notifyskin');
const launchIni = require('../core/launchini');
const PACKS = path.join(__dirname, '..', '..', 'data', 'packs');
const NOTIFY_FTP_DIR = '/Hdd1/360Companion/Avisos';
const NOTIFY_INI_DIR = 'Hdd:\\360Companion\\Avisos';
const NOTIFY_RE = /360Companion[\\/]Avisos[\\/]/i;
const NOTIFY_INFO = {
  'Notify.xex': { name: 'Azul eléctrico', credit: 'fullbanner' },
  'Notify2.xex': { name: 'Notify 2', credit: 'fullbanner' },
  'Beats.xex': { name: 'Beats', credit: 'its Decay (Full Banner)' },
  'weed.xex': { name: 'Hoja verde', credit: 'its Decay (Full Banner)' },
  'HalloweenNotify.xex': { name: 'Halloween', credit: 'IntenseMods' },
};
let notifyCache = null;
// paquetes: los incluidos en la app y los que importa el usuario (en la carpeta de datos de la app)
const userPacks = (kind) => path.join(dataDir(), 'paquetes', kind);
const packFiles = (kind, re) => [[path.join(PACKS, kind), false], [userPacks(kind), true]].flatMap(([dir, mine]) =>
  (fss.existsSync(dir) ? fss.readdirSync(dir).filter((f) => re.test(f)) : []).map((file) => ({ file, src: path.join(dir, file), mine })));
function notifyPack() {
  if (notifyCache) return notifyCache;
  const files = packFiles('avisos', /\.xex$/i).sort((a, b) => a.mine - b.mine || a.file.localeCompare(b.file));
  notifyCache = files.map(({ file, src, mine }) => {
    let info = null;
    try { info = notifySkin.inspect(fss.readFileSync(src)); } catch (e) { info = { error: e.message, images: {}, colors: [] }; }
    const meta = NOTIFY_INFO[file] || { name: file.replace(/\.xex$/i, ''), credit: info.author || (mine ? 'tuyo' : '') };
    return { file, src, mine, name: meta.name, credit: meta.credit, size: info.size, scene: info.scene, accent: info.accent, colors: info.colors, images: info.images, sound: info.sound ? { kind: info.sound.kind, data: info.sound.kind === 'wav' ? info.sound.data : null } : null };
  });
  return notifyCache;
}
/** Importa un plugin de avisos (.xex) o un layout (.cfljson) propio: { kind, name, data (base64) }. */
handle('packs:import', async ({ kind, name, data } = {}) => {
  const k = kind === 'layouts' ? 'layouts' : 'avisos';
  const buf = Buffer.from(String(data || ''), 'base64');
  if (!buf.length || buf.length > 8 * 1024 * 1024) throw new Error('Archivo vacío o demasiado grande (máximo 8 MB)');
  // nombre valido para FATX (42 caracteres, sin caracteres raros)
  const ext = k === 'layouts' ? '.cfljson' : '.xex';
  const stem = String(name || 'mio').replace(/\.(xex|cfljson)$/i, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w .()-]/g, '').trim().slice(0, 42 - ext.length) || 'mio';
  if (k === 'avisos') {
    if (buf.readUInt32BE(0) !== 0x58455832) throw new Error('No es un plugin de Xbox 360 (.xex)');
    const info = notifySkin.inspect(buf);
    if (!info || (!info.scene && !(info.images && Object.keys(info.images).length))) throw new Error('Este .xex no parece un plugin de avisos (no tiene su escena ni imágenes)');
  } else {
    let j = null;
    try { j = JSON.parse(buf.toString('utf8').replace(/^\uFEFF/, '')); } catch (_) { j = null; }
    if (!j || !Array.isArray(j.modes)) throw new Error('No es un layout de Aurora (.cfljson)');
  }
  await fs.mkdir(userPacks(k), { recursive: true });
  await fs.writeFile(path.join(userPacks(k), stem + ext), buf);
  notifyCache = null;
  return { added: 1, file: stem + ext };
});
/** Paquete de avisos incluido en la app y cual esta puesto en la consola. */
handle('notifySkins:list', async () => {
  const list = notifyPack();
  let active = null; let slot = 0; let iniPath = null;
  if (ftp.target) {
    const ini = await activeIni().catch(() => null);
    if (ini) {
      iniPath = ini.path;
      const p = launchIni.listPlugins(ini.text).find((x) => NOTIFY_RE.test(x.path));
      if (p && p.enabled) { active = p.path.split(/[\\/]/).pop(); slot = p.slot; }
    }
  }
  return { list, active, slot, iniPath };
});
/** Pone un diseno de avisos (o ninguno con file null): copia el plugin, cambia launch.ini (con copia) y pide reiniciar. */
handle('notifySkins:apply', async ({ file = null } = {}) => {
  if (!ftp.target) throw new Error('No hay consola conectada');
  const ini = await activeIni();
  if (!ini) throw new Error('No se encontró launch.ini de DashLaunch en la consola');
  let iniPath = null;
  if (file) {
    const item = notifyPack().find((x) => x.file === file);
    if (!item) throw new Error('Ese diseño no está en la app');
    const buf = fss.readFileSync(item.src);
    await ftp.mkdir('/Hdd1/360Companion').catch(() => {});
    await ftp.mkdir(NOTIFY_FTP_DIR).catch(() => {});
    await ftp.upload(`${NOTIFY_FTP_DIR}/${file}`, buf);
    const st = await ftp.stat(`${NOTIFY_FTP_DIR}/${file}`);
    if (!st || st.size !== buf.length) throw new Error('El plugin no quedó completo en la consola; vuelve a intentarlo');
    iniPath = `${NOTIFY_INI_DIR}\\${file}`;
  }
  const r = launchIni.setAppPlugin(ini.text, NOTIFY_RE, iniPath);
  if (r.changed) await writeIni(ini, r.text, file ? `avisos_${file}` : 'avisos_quitar');
  ftp.log(`avisos: ${file ? `diseño ${file} en plugin${r.slot}` : 'diseño de avisos quitado'} (${ini.path})`);
  return { changed: r.changed, slot: r.slot };
});

/** Layouts de portadas de Aurora (Media/Layouts): los del paquete de la app y los que ya hay en la consola. */
const layoutDir = async () => { const d = await auroraDir(); if (!d) throw new Error('No se encontró la carpeta de Aurora en la consola'); return `${d}/Media/Layouts`; };
function layoutPack() {
  return packFiles('layouts', /\.cfljson$/i).sort((a, b) => a.mine - b.mine || a.file.localeCompare(b.file)).map(({ file, src, mine }) => {
    let info = {}; let props = {}; let modes = 0;
    try { const j = JSON.parse(fss.readFileSync(src, 'utf8').replace(/^\uFEFF/, '')); info = j.info || {}; props = j.properties || {}; modes = (j.modes || []).length; } catch (_) {}
    return { file, src, mine, name: info.name || file.replace(/\.cfljson$/i, ''), author: info.author || '', rows: props.rows || 1, modes };
  });
}
handle('layouts:list', async () => {
  const pack = layoutPack();
  let installed = [];
  if (ftp.target) installed = (await ftp.list(await layoutDir()).catch(() => [])).filter((i) => !i.isDir && /\.cfljson$/i.test(i.name)).map((i) => i.name);
  const low = new Set(installed.map((n) => n.toLowerCase()));
  return { pack: pack.map((l) => ({ ...l, installed: low.has(l.file.toLowerCase()) })), installed };
});
/** Copia layouts a Aurora (files: lista, o todos si no se dice). Aurora los ve al volver a abrir el ajuste de portadas. */
handle('layouts:install', async ({ files = null } = {}) => {
  if (!ftp.target) throw new Error('No hay consola conectada');
  const dir = await layoutDir();
  const all = layoutPack();
  const want = files ? all.filter((l) => files.includes(l.file)) : all;
  let done = 0;
  for (const l of want) {
    const buf = fss.readFileSync(l.src);
    await ftp.upload(`${dir}/${l.file}`, buf);
    done++;
    send('layouts:progress', { done, total: want.length, name: l.name });
  }
  ftp.log(`aurora: ${done} layouts copiados a ${dir}`);
  return { done };
});

/* ---------- Caratulas de Aurora (.asset en Data/GameData) ---------- */
const auroraArt = require('../core/auroraart');
const auroraSql = () => { const init = require('sql.js'); return init({ locateFile: (f) => require.resolve(`sql.js/dist/${f}`) }); };
async function auroraGameData() {
  const dir = await auroraDir();
  if (!dir) throw new Error('No se encontró la carpeta de Aurora en la consola');
  return { dir, gameData: `${dir}/Data/GameData`, contentDb: `${dir}/Data/DataBases/Content.db` };
}
/** Juegos de Aurora (Content.db) y si ya tienen caratula. */
handle('aurora:covers', async () => {
  const { dir, gameData, contentDb } = await auroraGameData();
  const dirs = (await ftp.list(gameData).catch(() => [])).filter((i) => i.isDir && /^[0-9A-F]{8}_[0-9A-F]{8}$/i.test(i.name));
  const folders = new Map(dirs.map((i) => [i.name.toUpperCase(), i.name]));
  let list;
  try { list = await auroraArt.contentGames(auroraSql, await ftp.download(contentDb)); } catch (e) {
    if (e.code === 'FTP_OFFLINE') throw e;
    // sin Content.db (Aurora la tiene abierta o aun no existe): las carpetas de GameData, con el nombre de XboxUnity
    list = dirs.map((d) => ({ titleId: d.name.slice(0, 8).toUpperCase(), dbId: d.name.slice(9).toUpperCase(), name: d.name.slice(0, 8).toUpperCase(), folder: d.name }));
  }
  list = list.filter((g) => !/^(00000000|FFFE07D1|FFFF011D|FFED)/.test(g.titleId));
  for (const g of list) if (g.name === g.titleId) g.name = (await art.titleName(g.titleId).catch(() => null)) || g.titleId;
  const out = [];
  for (const g of list) {
    const real = folders.get(g.folder.toUpperCase());
    let cover = null;
    if (real) {
      const files = await ftp.list(`${gameData}/${real}`).catch(() => []);
      const f = files.find((i) => !i.isDir && i.name.toUpperCase() === auroraArt.assetName('cover', g.titleId).toUpperCase());
      if (f) cover = { size: f.size };
    }
    out.push({ ...g, folder: real || g.folder, hasCover: !!(cover && cover.size > auroraArt.DATA_START) });
  }
  out.sort((a, b) => Number(a.hasCover) - Number(b.hasCover) || a.name.localeCompare(b.name));
  return { dir, games: out };
});
/**
 * Portadas que se ven en la consola (Aurora), tambien las personalizadas: se leen de Data/GameData, se convierten a
 * PNG de 480x320 y se guardan en el PC/movil. Solo se descarga lo que cambio (por tamano y fecha del .asset).
 * Cada portada nueva se avisa a la interfaz con 'art:updated'. Se hace de una en una para no saturar el FTP.
 */
const pngLib = require('../core/png');
let auroraSyncJob = null;
let auroraSyncAt = 0;
async function syncAuroraCovers({ force = false } = {}) {
  const { gameData } = await auroraGameData();
  const keysFile = path.join(dataDir(), 'arte', 'aurora-claves.json');
  let keys = {};
  try { keys = JSON.parse(fss.readFileSync(keysFile, 'utf8')); } catch (_) { keys = {}; }
  const dirs = (await ftp.list(gameData)).filter((i) => i.isDir && /^[0-9A-F]{8}_[0-9A-F]{8}$/i.test(i.name) && !/^(00000000|FFFE07D1|FFFF011D)/i.test(i.name));
  let done = 0; let updated = 0;
  const best = new Map(); // TitleID -> { folder, file }
  for (const d of dirs) {
    if (!ftp.target) break;
    const tid = d.name.slice(0, 8).toUpperCase();
    const want = auroraArt.assetName('cover', tid).toUpperCase();
    const f = (await ftp.list(`${gameData}/${d.name}`).catch(() => [])).find((i) => !i.isDir && i.name.toUpperCase() === want && i.size > auroraArt.DATA_START);
    done++;
    if (done % 10 === 0) send('aurora:coverSync', { done, total: dirs.length, updated });
    if (!f) continue;
    const cur = best.get(tid);
    if (!cur || String(f.modified || '') > String(cur.file.modified || '')) best.set(tid, { folder: d.name, file: f });
  }
  for (const [tid, { folder, file }] of best) {
    if (!ftp.target) break;
    const key = `${folder}:${file.size}:${file.modified || ''}`;
    if (!force && keys[tid] === key && fss.existsSync(art.file(tid, 'aurora.png'))) continue;
    try {
      const buf = await ftp.download(`${gameData}/${folder}/${file.name}`);
      const d = auroraArt.decodeEntry(buf);
      if (!d) { keys[tid] = key; continue; } // formato que no se sabe leer (enlosado): se deja la de XboxUnity
      const w = Math.min(d.width, 480); const hgt = Math.round(d.height * w / d.width); // 480x320: nitida en la app y ~4 veces menos que la original
      const px = pngLib.resize(d.rgba, d.width, d.height, w, hgt);
      await art.putAurora(tid, pngLib.encodePng(px, w, hgt, { opaque: pngLib.isOpaque(px) }));
      keys[tid] = key;
      updated++;
      send('art:updated', { titleId: tid, source: 'aurora' });
    } catch (e) {
      if (e.code === 'FTP_OFFLINE') throw e;
      ftp.log(`aurora: no se pudo leer la caratula de ${tid}: ${e.message}`);
    }
    await new Promise((r) => setImmediate(r));
  }
  fss.mkdirSync(path.dirname(keysFile), { recursive: true });
  fss.writeFileSync(keysFile, JSON.stringify(keys));
  ftp.log(`aurora: portadas de la consola revisadas (${best.size} con portada, ${updated} nuevas o cambiadas)`);
  send('aurora:coverSync', { done: dirs.length, total: dirs.length, updated, finished: true });
  return { total: best.size, updated };
}
handle('aurora:syncCovers', ({ force = false } = {}) => {
  if (auroraSyncJob) return auroraSyncJob;
  if (!force && Date.now() - auroraSyncAt < 10 * 60000) return { skipped: true };
  auroraSyncAt = Date.now();
  auroraSyncJob = syncAuroraCovers({ force }).finally(() => { auroraSyncJob = null; });
  return auroraSyncJob;
});
/** La app vuelve a mostrar la portada de Aurora para ese juego (olvida la elegida en la app). */
handle('art:preferAurora', (tid) => art.preferAurora(okTid(tid)));
/** Caratula de Aurora de un juego como RGBA (solo las guardadas sin comprimir; las DXT devuelven { compressed }). */
handle('aurora:coverGet', async ({ titleId, folder }) => {
  const { gameData } = await auroraGameData();
  const buf = await ftp.download(`${gameData}/${folder}/${auroraArt.assetName('cover', titleId)}`).catch(() => null);
  if (!buf || !auroraArt.hasCover(buf)) return null;
  const d = auroraArt.decodeEntry(buf);
  if (!d) return { unreadable: true };
  return { width: d.width, height: d.height, rgba: d.rgba.toString('base64') };
});
/**
 * Pone la caratula de un juego en Aurora. La imagen llega ya en RGBA (la interfaz la decodifica y la ajusta a 900x600,
 * el tamano de caratula de Aurora). Se guarda una copia de la anterior en el PC. Aurora la muestra al volver a cargar
 * la lista de juegos (o al reiniciarla).
 */
handle('aurora:coverSet', async ({ titleId, folder, width, height, rgba }) => {
  if (!/^[0-9A-F]{8}$/i.test(titleId || '') || !/^[0-9A-F]{8}_[0-9A-F]{8}$/i.test(folder || '')) throw new Error('Juego de Aurora no válido');
  const px = Buffer.from(rgba, 'base64');
  // DXT4 como las caratulas de Aurora (640 KB en vez de 2,3 MB sin comprimir)
  const asset = auroraArt.buildAsset({ cover: auroraArt.encodeDxt(px, width, height) });
  const { gameData } = await auroraGameData();
  const target = `${gameData}/${folder}/${auroraArt.assetName('cover', titleId)}`;
  const old = await ftp.download(target).catch(() => null);
  if (old && old.length) { newBackupSession(`caratula_${titleId}`); await backupFile(auroraArt.assetName('cover', titleId), old, target); }
  await ftp.mkdir(`${gameData}/${folder}`).catch(() => {});
  await ftp.upload(target, asset);
  const check = (await ftp.list(`${gameData}/${folder}`)).find((i) => !i.isDir && i.name.toUpperCase() === auroraArt.assetName('cover', titleId).toUpperCase());
  if (!check || check.size !== asset.length) throw new Error('La caratula no quedó completa en la consola; vuelve a intentarlo');
  ftp.log(`aurora: caratula de ${titleId} (${width}x${height}, ${asset.length} bytes) en ${target}${old ? ' (copia de la anterior en el PC)' : ''}`);
  linkData('art', { titleId: String(titleId).toUpperCase(), aurora: true });
  return { size: asset.length, replaced: !!(old && old.length) };
});

/** Vista previa de una skin instalada: la imagen mas grande de su .xzp (se guarda en el PC). */
handle('aurora:preview', async ({ name, size }) => {
  const key = `${name.replace(/[^\w.-]/g, '_')}_${size}`;
  const cache = path.join(previewDir(), key);
  try {
    const meta = JSON.parse(await fs.readFile(`${cache}.json`, 'utf8'));
    if (!meta.mime) return null;
    return `data:${meta.mime};base64,${(await fs.readFile(cache)).toString('base64')}`;
  } catch (_) { /* no esta en cache */ }
  const dir = await auroraDir();
  const buf = await ftp.download(`${dir}/Skins/${name}`);
  const pv = xzp.preview(buf);
  await fs.mkdir(previewDir(), { recursive: true });
  await fs.writeFile(`${cache}.json`, JSON.stringify(pv ? { mime: pv.mime, w: pv.w, h: pv.h } : {}));
  if (!pv) return null;
  await fs.writeFile(cache, pv.data);
  return `data:${pv.mime};base64,${Buffer.from(pv.data).toString('base64')}`;
});
/** Prepara el script "Blue360 Skin" en Aurora con la skin elegida (Aurora bloquea settings.db mientras corre). */
handle('aurora:applySkin', async (skinFile) => {
  const dir = await auroraDir();
  if (!dir) throw new Error('No se encontro la carpeta de Aurora');
  const skins = await aurora.listSkins(ftp, dir);
  if (skinFile && !skins.some((k) => k.name === skinFile)) throw new Error(`${skinFile} no esta en ${dir}/Skins`);
  const label = (skinFile || 'predeterminada').replace(/\.xzp$/i, '');
  const sdir = `${dir}/${aurora.SCRIPT_DIR}`;
  await ftp.mkdir(sdir);
  await ftp.upload(`${sdir}/main.lua`, Buffer.from(aurora.skinScript(skinFile || '', label), 'utf8'));
  await ftp.upload(`${sdir}/icon.png`, await fs.readFile(path.join(P.assetsDir, 'script-icon.png')));
  return { scriptDir: sdir, label };
});
/* ---------------- Trucos (trainers de Aurora) ---------------- */
const trainers = require('../core/trainers');
const trainerCache = () => path.join(dataDir(), 'trainers.json');
let trainerIndex = null;
async function getTrainerIndex(force = false) {
  if (!trainerIndex) { try { trainerIndex = JSON.parse(await fs.readFile(trainerCache(), 'utf8')); } catch (_) { /* sin cache */ } }
  const stale = !trainerIndex || Date.now() - trainerIndex.at > 24 * 3600 * 1000;
  if (force || stale) {
    try {
      trainerIndex = await trainers.fetchIndex();
      await fs.writeFile(trainerCache(), JSON.stringify(trainerIndex));
    } catch (e) { if (!trainerIndex) throw new Error(`No se pudo leer la lista de trucos: ${e.message}`); }
  }
  return trainerIndex;
}
/** Juegos de la biblioteca con trainer disponible, y lo que ya hay instalado en la consola. */
handle('trainers:list', async ({ refresh = false } = {}) => {
  const idx = await getTrainerIndex(refresh);
  const lib = loadLib().items || [];
  const mine = new Map();
  for (const g of lib) if (g.titleId && idx.games[g.titleId.toUpperCase()] && !mine.has(g.titleId.toUpperCase())) mine.set(g.titleId.toUpperCase(), g);
  let installed = new Set();
  const updates = new Set();
  let dir = null;
  try {
    dir = await auroraDir();
    if (dir) {
      installed = new Set((await ftp.list(`${dir}/User/Trainers`).catch(() => [])).filter((i) => i.isDir).map((i) => i.name.toUpperCase()));
      // tambien cuentan como "mis juegos" los que Aurora tiene en su base de datos (carpetas de GameData)
      for (const d of await ftp.list(`${dir}/Data/GameData`).catch(() => [])) {
        const tid = d.isDir && /^[0-9A-F]{8}_[0-9A-F]{8}$/i.test(d.name) ? d.name.slice(0, 8).toUpperCase() : null;
        if (tid && idx.games[tid] && !mine.has(tid)) mine.set(tid, null);
      }
      // actualizacion: algun archivo del indice falta o tiene otro tamano en la consola
      for (const tid of installed) {
        if (!idx.games[tid]) continue;
        const have = new Map((await ftp.list(`${dir}/User/Trainers/${tid}`).catch(() => [])).filter((i) => !i.isDir).map((i) => [i.name.toLowerCase(), i.size]));
        if (idx.games[tid].files.some((f) => !f.rel.includes('/') && (!have.has(f.name.toLowerCase()) || (f.size && have.get(f.name.toLowerCase()) !== f.size)))) updates.add(tid);
      }
    }
  } catch (e) { if (e.code !== 'FTP_OFFLINE') throw e; }
  const row = (tid, g) => ({ titleId: tid, title: (g && (g.officialName || g.name)) || idx.games[tid].title || tid, inLibrary: mine.has(tid), installed: installed.has(tid), update: updates.has(tid),
    files: idx.games[tid].files.map((f) => ({ ...f, ...trainers.describe(f) })) });
  return {
    at: idx.at, source: trainers.HOME, auroraDir: dir, ftp: !!dir,
    total: Object.keys(idx.games).length,
    mine: [...mine.entries()].map(([tid, g]) => row(tid, g)).sort((a, b) => a.title.localeCompare(b.title)),
    all: Object.keys(idx.games).map((tid) => row(tid, mine.get(tid))).sort((a, b) => a.title.localeCompare(b.title)),
  };
});
/**
 * Trucos para todos: instala (o actualiza) los trainers de cada TitleID de la lista, uno tras otro, avisando del
 * progreso. Solo se copian a la carpeta de trainers de Aurora: Aurora no los carga hasta que se eligen al abrir el
 * juego (Y > Trainers), asi que quedan desactivados por defecto. Nada se ejecuta.
 */
let trainerBulk = null;
handle('trainers:installAll', async ({ titleIds } = {}) => {
  if (trainerBulk) throw new Error('Ya se están instalando trucos');
  const idx = await getTrainerIndex(false);
  const dir = await auroraDir();
  if (!dir) throw new Error('No se encontro la carpeta de Aurora');
  const list = [...new Set((titleIds || []).map((x) => String(x).toUpperCase()))].filter((tid) => idx.games[tid]);
  trainerBulk = { cancel: false };
  const report = { ok: [], failed: [] };
  try {
    for (const [i, tid] of list.entries()) {
      if (trainerBulk.cancel) break;
      send('trainersBulk', { i: i + 1, n: list.length, titleId: tid, title: idx.games[tid].title || tid });
      try {
        const r = await trainers.install(ftp, dir, tid, idx.games[tid].files);
        report.ok.push({ titleId: tid, files: r.files });
      } catch (e) { report.failed.push({ titleId: tid, error: e.message }); }
    }
  } finally { trainerBulk = null; }
  ftp.log(`trucos: instalacion masiva, ${report.ok.length} juegos bien, ${report.failed.length} con error (de ${trainers.HOME})`);
  send('trainersBulk', { done: true, ...report });
  linkData('trainers', { titleIds: report.ok.map((o) => o.titleId) });
  return report;
});
handle('trainers:cancelAll', () => { if (trainerBulk) trainerBulk.cancel = true; return true; });
handle('trainers:forGame', async (titleId) => {
  const idx = await getTrainerIndex(false).catch(() => null);
  const g = idx && titleId ? idx.games[String(titleId).toUpperCase()] : null;
  return g ? { titleId: String(titleId).toUpperCase(), files: g.files.map((f) => ({ ...f, ...trainers.describe(f) })) } : null;
});
handle('trainers:install', async (titleId) => {
  const tid = String(titleId || '').toUpperCase();
  const idx = await getTrainerIndex(false);
  const g = idx.games[tid];
  if (!g) throw new Error('No hay trucos para este juego');
  const dir = await auroraDir();
  if (!dir) throw new Error('No se encontro la carpeta de Aurora');
  const r = await trainers.install(ftp, dir, tid, g.files, (f, n) => send('progress', { name: f.name, bytes: n, type: 'trainer' }));
  ftp.log(`trucos: ${tid} instalados en ${r.dir} (${r.files} archivos, de ${trainers.HOME})`);
  return r;
});
/** Si el juego en marcha tiene su trainer cargado: Aurora solo lo carga si abre el juego el (Y > Trainers). */
handle('trainers:loaded', async (titleId) => {
  const tid = String(titleId || '').toUpperCase();
  if (!ftp.target) return { running: false };
  const host = ftp.target.host;
  const now = await xbdm.titleNow(host).catch(() => null);
  if (!now || now !== tid) return { running: false };
  const idx = await getTrainerIndex(false).catch(() => null);
  const files = idx && idx.games[tid] ? idx.games[tid].files.map((f) => f.name.split('/').pop().toLowerCase()) : [];
  const mods = await xbdm.modules(host).catch(() => []);
  const hit = mods.find((m) => files.includes(m.name.toLowerCase()) || /trainer/i.test(m.name));
  return { running: true, loaded: !!hit, module: hit ? hit.name : null };
});
handle('trainers:remove', async (titleId) => {
  const tid = String(titleId || '').toUpperCase();
  if (!/^[0-9A-F]{8}$/.test(tid)) throw new Error('TitleID no valido');
  const dir = await auroraDir();
  await ftp.removeDir(`${dir}/User/Trainers/${tid}`);
  return true;
});

/* ---------------- 360 Performance (FPS con XenonFPS, por xbdm) ---------------- */
const perf = require('../core/perf');
const { Session, summarize } = require('../core/perfstats');
const XENONFPS = {
  version: '3.00',
  url: (process.env.COMPANION_E2E === '1' && process.env.COMPANION_XENONFPS_URL) || 'https://github.com/pookatv/XenonFPS/releases/download/v3.00/XenonFPS.xex',
  sha256: '58a836b659e7bf3893ba639c749f9b2d35b8ae40c679c8b49e2eea76cb2e4b64',
  home: 'https://github.com/pookatv/XenonFPS',
};
const perfState = { subs: 0, timer: null, busy: false, reader: null, session: new Session(), bench: null, temps: null, tempsAt: 0,
  titleId: null, titleAt: 0, attachAt: 0, lastFrames: null, lastAt: 0, countFps: null, status: 'off', diag: null, error: null };
const benchDir = () => path.join(dataDir(), 'benchmarks');

async function perfTick() {
  const s = perfState;
  if (s.busy) return;
  s.busy = true;
  try {
    const host = ftp.target ? ftp.target.host : null;
    if (!host) { s.status = 'offline'; return emitPerf(); }
    if (!s.reader || s.reader.host !== host) { s.reader = new perf.XenonFpsReader(host); s.lastFrames = null; }
    const r = s.reader;
    if (!r.diagAddr) {
      if (Date.now() - s.attachAt < 5000) return emitPerf();
      s.attachAt = Date.now();
      // nunca "modules" mientras un juego arranca (congelo la consola en las pruebas): se espera a que lleve un rato
      const run = await xbdm.running(host).catch(() => null);
      const key = run ? (run.consolePath || run.path || '') : '';
      if (key !== s.bootKey) { s.bootKey = key; s.bootAt = Date.now(); }
      if (Date.now() - (s.bootAt || 0) < 12000) { s.status = 'starting'; return emitPerf(); }
      let st;
      try { st = await r.attach(); } catch (e) { s.status = e.code === 'NO_XBDM' ? 'noxbdm' : 'error'; s.error = e.message; return emitPerf(); }
      if (!st.installed) { s.status = 'missing'; return emitPerf(); }
      if (!st.diag) { s.status = 'starting'; return emitPerf(); }
    }
    let d;
    try { d = await r.readDiag(); } catch (e) { r.diagAddr = null; s.status = 'error'; s.error = e.message; return emitPerf(); }
    s.diag = d;
    s.status = d.patch === 0xbad ? 'kernel' : d.patch === 3 ? 'active' : 'starting';
    // juego en curso (cada 2 s): al cambiar de juego empieza una sesion nueva
    if (Date.now() - s.titleAt > 2000) {
      s.titleAt = Date.now();
      const tid = await xbdm.titleNow(host);
      if (tid && tid !== s.titleId) { s.titleId = tid; s.session.reset(); }
    }
    // FPS por recuento de VdSwap (siempre disponible)
    const now = Date.now();
    if (s.lastFrames !== null && now > s.lastAt) {
      const df = (d.frames - s.lastFrames) >>> 0;
      const fps = (df * 1000) / (now - s.lastAt);
      s.countFps = fps;
    }
    s.lastFrames = d.frames; s.lastAt = now;
    // anillo de frame times (con el overlay visible)
    if (s.status === 'active') {
      try { await r.locateRing(d); } catch (_) { /* se reintenta */ }
      const fresh = await r.readNewFrames().catch(() => null);
      if (fresh && fresh.length) { s.session.add(fresh); if (s.bench) s.bench.session.add(fresh); }
    }
    if (s.countFps !== null) s.session.mark(s.countFps, s.countFps ? 1000 / s.countFps : null);
    if (s.bench && s.bench.seconds && (now - s.bench.started) / 1000 >= s.bench.seconds) await finishBench();
    // temperaturas por JRPC2/OpenRPC (cada 5 s)
    if (now - s.tempsAt > 5000) { s.tempsAt = now; try { const j = await xbdm.jrpc(host); s.temps = j.available ? j.temps : null; } catch (_) { s.temps = null; } }
    return emitPerf();
  } finally { s.busy = false; }
}

function perfPayload() {
  const s = perfState;
  const recent = s.session.recent(240);
  const last10 = (() => { let acc = 0; const out = []; for (let i = recent.length - 1; i >= 0 && acc < 10000; i--) { out.unshift(recent[i]); acc += recent[i]; } return out; })();
  const lastHalf = (() => { let acc = 0; let n = 0; for (let i = recent.length - 1; i >= 0 && acc < 500; i--) { acc += recent[i]; n++; } return n ? (n * 1000) / acc : null; })();
  const ringOk = !!(s.reader && s.reader.ringAddr);
  const d = s.diag;
  return {
    v: 1, status: s.status, error: s.status === 'error' ? s.error : null, titleId: s.titleId,
    precision: ringOk && d && d.enabled ? 'frame' : 'count',
    fps: ringOk && d && d.enabled && lastHalf ? lastHalf : s.countFps,
    pluginFps: d ? d.fps : null,
    overlay: d ? { enabled: !!d.enabled, mode: d.mode, modeName: perf.MODES[d.mode] || '?', corner: d.corner } : null,
    live: summarize(last10), session: s.session.summary(), recent, history: s.session.history.slice(-240),
    temps: s.temps, cpu: null, gpu: null, ram: null,
    bench: s.bench ? { running: true, elapsed: (Date.now() - s.bench.started) / 1000, seconds: s.bench.seconds, label: s.bench.label } : null,
    source: { name: 'XenonFPS', home: XENONFPS.home, version: XENONFPS.version },
  };
}
function emitPerf() { send('perf', perfPayload()); }

function perfRun() {
  if (perfState.timer) return;
  perfState.timer = setInterval(() => { perfTick().catch(() => {}); }, 500);
  perfTick().catch(() => {});
}
function perfMaybeStop() {
  if (perfState.subs > 0 || perfState.bench) return;
  clearInterval(perfState.timer); perfState.timer = null;
}
async function finishBench() {
  const b = perfState.bench;
  if (!b) return null;
  perfState.bench = null;
  const sum = b.session.summary();
  const lib = loadLib().items || [];
  const g = lib.find((x) => (x.titleId || '').toUpperCase() === perfState.titleId);
  const result = { id: new Date(b.started).toISOString().replace(/[:.]/g, '-'), label: b.label || null, titleId: perfState.titleId, title: g ? (g.officialName || g.name) : null,
    started: new Date(b.started).toISOString(), seconds: (Date.now() - b.started) / 1000, precision: sum.frames ? 'frame' : 'count', summary: sum,
    fpsHistory: b.session.history.map((p) => [Math.round(p.t), Math.round(p.fps * 10) / 10]) };
  await fs.mkdir(benchDir(), { recursive: true });
  await fs.writeFile(path.join(benchDir(), `${result.id}.json`), JSON.stringify(result));
  await fs.writeFile(path.join(benchDir(), `${result.id}.csv`), b.session.csv());
  send('perf:bench', result);
  perfMaybeStop();
  return result;
}

handle('perf:start', () => { perfState.subs++; perfRun(); return perfPayload(); });
handle('perf:stop', () => { perfState.subs = Math.max(0, perfState.subs - 1); perfMaybeStop(); return true; });
handle('perf:reset', () => { perfState.session.reset(); return true; });
handle('perf:benchStart', ({ seconds = 60, label = null } = {}) => {
  perfState.bench = { started: Date.now(), seconds: Math.max(0, Math.min(3600, Number(seconds) || 0)), label, session: new Session() };
  perfRun();
  return true;
});
handle('perf:benchStop', () => finishBench());
handle('perf:benchList', async () => {
  const files = await fs.readdir(benchDir()).catch(() => []);
  const out = [];
  for (const f of files.filter((x) => x.endsWith('.json')).sort().reverse().slice(0, 50)) {
    try { const r = JSON.parse(await fs.readFile(path.join(benchDir(), f), 'utf8')); delete r.fpsHistory; out.push(r); } catch (_) { /* nada */ }
  }
  return out;
});
handle('perf:benchCsv', async (id) => {
  if (!/^[\w-]+$/.test(String(id))) throw new Error('id no valido');
  const csv = path.join(benchDir(), `${id}.csv`);
  const r = await P.showSaveDialog({ defaultPath: `360-benchmark-${id}.csv`, filters: [{ name: 'CSV', extensions: ['csv'] }] });
  if (r.canceled || !r.filePath) return null;
  await fs.copyFile(csv, r.filePath);
  return r.filePath;
});
/** Instala XenonFPS (version revisada, comprobada por SHA-256) en Hdd1 y en el primer hueco libre de DashLaunch. */
handle('perf:installXenonFps', async () => {
  const buf = await net.getBuffer(XENONFPS.url, { timeout: 60000, maxBytes: 1024 * 1024 });
  const sum = require('node:crypto').createHash('sha256').update(buf).digest('hex');
  if (sum !== XENONFPS.sha256) throw new Error(`XenonFPS.xex no coincide con la version revisada (${XENONFPS.version}); no se instala.`);
  const info = parseXex(buf.subarray(0, Math.min(buf.length, HEAD_BYTES)));
  if (!info.isDll) throw new Error('El archivo descargado no es un plugin .xex valido');
  const dest = '/Hdd1/XenonFPS.xex';
  const old = await ftp.stat(dest);
  if (old && !old.isDir) { newBackupSession('xenonfps'); await backupFile('Hdd1_XenonFPS.xex', await ftp.download(dest), dest); }
  await ftp.upload(dest, buf);
  const ini = await activeIni();
  if (!ini) throw new Error('No se encontro launch.ini');
  const r = dashlaunch.read(ini.text);
  if (r.plugins.some((p) => /(^|\\)xenonfps\.xex$/i.test(p.value || ''))) return { already: true, version: XENONFPS.version };
  const used = new Set(r.plugins.filter((p) => p.value).map((p) => p.key.toLowerCase()));
  const n = [1, 2, 3, 4, 5].find((x) => !used.has(`plugin${x}`));
  if (!n) throw new Error('Los 5 huecos de plugins estan ocupados; libera uno en Consola > DashLaunch');
  await writeIni(ini, dashlaunch.apply(ini.text, [{ section: 'Plugins', key: `plugin${n}`, value: 'Hdd:\\XenonFPS.xex' }]), 'xenonfps');
  ftp.log(`XenonFPS ${XENONFPS.version} instalado en /Hdd1/XenonFPS.xex (plugin${n})`);
  return { slot: `plugin${n}`, version: XENONFPS.version };
});
handle('perf:mini', () => (P.openMini ? P.openMini() : false));

/** Estado del asistente de xbdm. */
handle('xbdm:setName', (name) => xbdm.setName(ftp.target.host, name));
handle('console:jrpc', () => xbdm.jrpc(ftp.target.host));
handle('console:running', async () => { const r = await xbdm.running(ftp.target.host); return r && { ...r, at: Date.now() }; });
handle('console:shutdown', async () => {
  if (!ftp.target) throw new Error('No hay consola conectada');
  const host = ftp.target.host;
  const r = await xbdm.shutdown(host); // la orden va directa por xbdm, sin esperar al FTP
  ftp.disconnect().catch(() => {});
  return r;
});
handle('console:notify', (msg) => xbdm.notify(ftp.target.host, msg));

/* Aviso en la tele al abrir un juego: diseño (texto), icono y si se muestra */
const TV_TEMPLATES = {
  playing: { es: 'Jugando ahora · {game}', en: 'Now playing · {game}', pt: 'Jogando agora · {game}', fr: 'En cours · {game}' },
  clean: { es: '{game}', en: '{game}' },
  welcome: { es: 'Bienvenido a {game}', en: 'Welcome to {game}', pt: 'Bem-vindo a {game}', fr: 'Bienvenue dans {game}' },
  loading: { es: 'Cargando {game}...', en: 'Loading {game}...', pt: 'Carregando {game}...', fr: 'Chargement de {game}...' },
  brand: { es: '360 Companion · {game}', en: '360 Companion · {game}' },
  gamer: { es: '{gamertag} · {game}', en: '{gamertag} · {game}' },
};
const tvCfg = () => Object.assign({ enabled: true, icon: 27, template: 'playing', custom: '' }, loadSettings().tvNotify || {});
function tvText(cfg, game) {
  const s = loadSettings();
  const lang = s.lang || 'es';
  const base = cfg.template === 'custom' && cfg.custom ? cfg.custom : ((TV_TEMPLATES[cfg.template] || TV_TEMPLATES.playing)[lang] || (TV_TEMPLATES[cfg.template] || TV_TEMPLATES.playing).en);
  const gt = (watcher.state && watcher.state.profiles && (watcher.state.profiles.find((p) => p.gamertag) || {}).gamertag) || 'Player';
  return base.replace(/\{game\}/g, game || '').replace(/\{gamertag\}/g, gt).trim();
}
handle('tvNotify:get', () => ({ ...tvCfg(), templates: Object.keys(TV_TEMPLATES), icons: xbdm.NOTIFY_ICONS }));
handle('tvNotify:set', (cfg) => {
  const s = loadSettings();
  const cur = tvCfg();
  const next = { enabled: cfg.enabled !== undefined ? !!cfg.enabled : cur.enabled, icon: xbdm.NOTIFY_ICONS.includes(Number(cfg.icon)) ? Number(cfg.icon) : cur.icon,
    template: cfg.template && (cfg.template === 'custom' || TV_TEMPLATES[cfg.template]) ? cfg.template : cur.template, custom: cfg.custom !== undefined ? String(cfg.custom).slice(0, 100) : cur.custom };
  s.tvNotify = next; saveSettings(s);
  return next;
});
handle('tvNotify:preview', (game) => { if (!ftp.target) throw new Error('No hay consola conectada'); const c = tvCfg(); return xbdm.notifyEx(ftp.target.host, tvText(c, game || 'Gears of War 2'), c.icon); });
/** Tras abrir un juego: se espera a que termine de arrancar (nada de ordenes RPC durante el arranque). */
handle('tvNotify:launched', (game) => {
  const c = tvCfg();
  if (!c.enabled || !ftp.target) return false;
  const host = ftp.target.host;
  setTimeout(() => { xbdm.notifyEx(host, tvText(c, game), c.icon).catch(() => {}); }, 15000);
  return true;
});
handle('console:officialDash', () => xbdm.officialDash(ftp.target.host));
/** Anade cualquier .xex de la consola como plugin de DashLaunch (primer hueco libre), con copia. */
handle('dashlaunch:enablePlugin', async ({ ftpPath }) => {
  const ini = await activeIni();
  if (!ini) throw new Error('No se encontro launch.ini');
  const st = await ftp.stat(ftpPath);
  if (!st || st.isDir) throw new Error(`No existe ${ftpPath}`);
  const parts = st.path.split('/').filter(Boolean);
  const d = parts.shift();
  const dashPath = `${{ hdd1: 'Hdd', usb0: 'Usb' }[d.toLowerCase()] || d}:\\${parts.join('\\')}`;
  const r = dashlaunch.read(ini.text);
  const base = parts[parts.length - 1].toLowerCase();
  if (r.plugins.some((p) => (p.value || '').toLowerCase().endsWith(base))) return { already: true };
  const used = new Set(r.plugins.filter((p) => p.value).map((p) => p.key.toLowerCase()));
  const free = [1, 2, 3, 4, 5].find((n) => !used.has(`plugin${n}`));
  if (!free) throw new Error('Los 5 huecos de plugins estan ocupados; libera uno en Consola > DashLaunch');
  await writeIni(ini, dashlaunch.apply(ini.text, [{ section: 'Plugins', key: `plugin${free}`, value: dashPath }]), 'activar_plugin');
  return { slot: free, dashPath };
});
/* ---------------- Plugin RPC: JRPC2 u OpenRPC ----------------
 * OpenRPC (https://github.com/rovyn-win/OpenRPC, MIT) es una version de codigo abierto de JRPC2 con los mismos comandos.
 * Se descarga de su Release oficial y solo se acepta si coincide byte a byte con la version revisada (SHA-256 fijado).
 */
const OPENRPC = {
  version: '1.0.0',
  // COMPANION_OPENRPC_URL solo lo usan las pruebas automaticas (sirven el mismo archivo en local); el SHA-256 no cambia
  url: (process.env.COMPANION_E2E === '1' && process.env.COMPANION_OPENRPC_URL) || 'https://github.com/rovyn-win/OpenRPC/releases/download/v1.0.0/OpenRPC.xex',
  sha256: '2cf327b19df259b42bf1db5ac2ba509109e1d7d60dcfe189d24995015845ee09',
  size: 53248,
  home: 'https://github.com/rovyn-win/OpenRPC',
};
const RPC_FILES = { jrpc2: { file: 'JRPC2.xex', re: /(^|\\)jrpc2?\.xex$/i }, openrpc: { file: 'OpenRPC.xex', re: /(^|\\)openrpc\.xex$/i } };

handle('rpc:status', async () => {
  const ini = await activeIni();
  const r = ini ? dashlaunch.read(ini.text) : { plugins: [] };
  const loaded = (k) => r.plugins.find((p) => RPC_FILES[k].re.test(p.value || ''));
  const top = await ftp.list('/Hdd1').catch(() => []);
  const has = (k) => top.some((i) => !i.isDir && i.name.toLowerCase() === RPC_FILES[k].file.toLowerCase());
  let live = { available: false };
  try { live = await xbdm.jrpc(ftp.target.host); } catch (_) { /* sin xbdm */ }
  return {
    inIni: loaded('openrpc') ? 'openrpc' : loaded('jrpc2') ? 'jrpc2' : null,
    slot: (loaded('openrpc') || loaded('jrpc2') || {}).key || null,
    files: { jrpc2: has('jrpc2'), openrpc: has('openrpc') },
    responding: !!live.available,
    openrpc: { version: OPENRPC.version, home: OPENRPC.home },
  };
});

/** Pone el plugin RPC elegido en DashLaunch: en el mismo hueco del otro si ya habia uno, o en el primero libre. */
async function useRpc(kind) {
  const ini = await activeIni();
  if (!ini) throw new Error('No se encontro launch.ini');
  const r = dashlaunch.read(ini.text);
  const want = `Hdd:\\${RPC_FILES[kind].file}`;
  const other = kind === 'openrpc' ? 'jrpc2' : 'openrpc';
  if (r.plugins.some((p) => RPC_FILES[kind].re.test(p.value || ''))) return { already: true };
  const prev = r.plugins.find((p) => RPC_FILES[other].re.test(p.value || ''));
  let key = prev ? prev.key : null;
  if (!key) {
    const used = new Set(r.plugins.filter((p) => p.value).map((p) => p.key.toLowerCase()));
    const n = [1, 2, 3, 4, 5].find((x) => !used.has(`plugin${x}`));
    if (!n) throw new Error('Los 5 huecos de plugins estan ocupados; libera uno en Consola > DashLaunch');
    key = `plugin${n}`;
  }
  await writeIni(ini, dashlaunch.apply(ini.text, [{ section: 'Plugins', key, value: want }]), `usar_${kind}`);
  return { slot: key, replaced: prev ? prev.value : null, value: want };
}

handle('rpc:installOpenRpc', async () => {
  const buf = await net.getBuffer(OPENRPC.url, { timeout: 60000, maxBytes: 1024 * 1024 });
  const sum = require('node:crypto').createHash('sha256').update(buf).digest('hex');
  if (sum !== OPENRPC.sha256) throw new Error(`OpenRPC.xex no coincide con la version revisada (${OPENRPC.version}); no se instala. Su autor puede haberlo cambiado.`);
  const info = parseXex(buf.subarray(0, Math.min(buf.length, HEAD_BYTES)));
  if (!info.isDll) throw new Error('El archivo descargado no es un plugin .xex valido');
  const dest = '/Hdd1/OpenRPC.xex';
  const old = await ftp.stat(dest);
  if (old && !old.isDir) { newBackupSession('openrpc'); await backupFile('Hdd1_OpenRPC.xex', await ftp.download(dest), dest); }
  await ftp.upload(dest, buf);
  const back = await ftp.stat(dest);
  if (!back || back.size !== buf.length) throw new Error('OpenRPC.xex no quedo completo en la consola');
  const r = await useRpc('openrpc');
  ftp.log(`OpenRPC ${OPENRPC.version} instalado en ${dest} (${r.slot || 'ya estaba'})`);
  return { ...r, version: OPENRPC.version, sha256: sum };
});
handle('rpc:use', (kind) => {
  if (!RPC_FILES[kind]) throw new Error('Plugin RPC desconocido');
  return useRpc(kind);
});

handle('xbdm:wizard', async () => {
  const host = ftp.target.host;
  const running = await xbdm.probe(host);
  const file = await ftp.stat('/Hdd1/xbdm.xex');
  const ini = await activeIni();
  const r = ini ? dashlaunch.read(ini.text) : { plugins: [] };
  const line = r.plugins.find((p) => /xbdm\.xex$/i.test(p.value || ''));
  let overlaps = [];
  try {
    const insp = await b360.inspectPlugins(ftp);
    const me = insp.plugins.find((p) => /xbdm\.xex$/i.test(p.path || ''));
    if (me) overlaps = insp.overlaps.filter((o) => o.a === me.line || o.b === me.line).map((o) => insp.plugins.find((p) => p.line === (o.a === me.line ? o.b : o.a))).filter(Boolean).map((p) => p.path);
  } catch (_) { /* sin datos de memoria */ }
  const ini2 = await ftp.stat('/Hdd1/xbdm.ini');
  return { ini: ini2 ? { size: ini2.size } : null, running, file: file ? { size: file.size } : null, iniPath: ini ? ini.path : null, inIni: line ? line.key : null, overlaps };
});

/* ---------------- Actualizaciones de la app ---------------- */
handle('update:check', () => P.updater.check());
handle('update:download', () => P.updater.download());
handle('update:install', async () => { await ftp.disconnect(); return P.updater.install(); });
handle('settings:autoUpdate', (v) => { const s = loadSettings(); s.autoUpdate = !!v; saveSettings(s); return !!v; });

handle('app:open', (url) => { if (/^https:\/\//.test(url)) P.openExternal(url); return true; });
handle('app:fullscreen', () => P.fullscreen());
handle('app:log', (line) => { ftp.log(`ui: ${String(line).slice(0, 300)}`); return true; });
/* ---------------- Enlace en tiempo real PC <-> Android ---------------- */
const link = require('../core/link');
function deviceId() {
  const st = loadSettings();
  if (!st.deviceId) { st.deviceId = require('node:crypto').randomBytes(12).toString('hex'); saveSettings(st); }
  return st.deviceId;
}
let linkPeer = null;
const linkOnEvent = (msg) => {
  // datos que este lado puede rehacer por su cuenta: la variante de caratula elegida en el otro dispositivo
  if (msg.type === 'art' && msg.data && msg.data.titleId && msg.data.coverId) art.choose(String(msg.data.titleId).toUpperCase(), msg.data.coverId).then(() => send('link:event', msg)).catch(() => send('link:event', msg));
  else send('link:event', msg);
};
function linkSide() {
  if (linkPeer) return linkPeer;
  if (P.name === 'android') {
    linkPeer = new link.LinkClient({
      id: deviceId(), name: () => (loadSettings().linkSelf || {}).name || 'Android', kind: () => (loadSettings().linkSelf || {}).kind || 'phone', log: (l) => ftp.log(l),
      store: {
        get: () => { const l = loadSettings().link; return l && l.host ? { host: l.host, token: l.token ? decrypt(l.token) : null } : null; },
        set: (v) => { const st = loadSettings(); st.link = v ? { host: v.host, token: v.token ? encrypt(v.token) : null } : null; saveSettings(st); },
      },
      onEvent: linkOnEvent, onStatus: (stt) => send('link:status', stt),
    });
  } else {
    linkPeer = new link.LinkServer({
      id: deviceId(), name: require('node:os').hostname(), log: (l) => ftp.log(l),
      store: {
        tokens: () => (loadSettings().linkTokens || []),
        saveTokens: (list) => { const st = loadSettings(); st.linkTokens = list; saveSettings(st); },
      },
      onEvent: linkOnEvent, onPeers: () => send('link:status', linkPeer.info()),
    });
  }
  return linkPeer;
}
const linkStatus = () => {
  const l = linkSide(); const st = loadSettings();
  if (P.name === 'android') return { side: 'client', self: st.linkSelf || null, ...l.status() };
  const info = l.info(); const alias = st.linkAlias || {};
  return { side: 'server', enabled: !!st.linkEnabled, ...info, paired: (info.paired || []).map((p) => ({ ...p, alias: (alias[p.device] || {}).name || null, icon: (alias[p.device] || {}).icon || null })) };
};
/** Este movil o tableta: nombre (modelo, o el que ponga el usuario) y tipo, para que el PC lo distinga. */
handle('link:identity', ({ name, kind, user = false } = {}) => {
  const s = loadSettings(); const cur = s.linkSelf || {};
  if (cur.user && !user) { if (kind && kind !== cur.kind) { s.linkSelf = { ...cur, kind }; saveSettings(s); } return s.linkSelf; }
  s.linkSelf = { name: String(name || cur.name || 'Android').slice(0, 40), kind: /^(phone|tablet)$/.test(kind) ? kind : cur.kind || 'phone', user: !!(user || cur.user) };
  saveSettings(s);
  return s.linkSelf;
});
/** En el PC: nombre e icono propios para un dispositivo vinculado. */
handle('link:alias', ({ device, name = null, icon = null } = {}) => {
  const s = loadSettings(); s.linkAlias = { ...(s.linkAlias || {}) };
  if (!name && !icon) delete s.linkAlias[device]; else s.linkAlias[device] = { name: name ? String(name).slice(0, 40) : null, icon };
  saveSettings(s);
  return true;
});
/** Al abrir la app: el PC escucha si el enlace esta activado; el movil se conecta si esta vinculado. */
async function linkAutostart() {
  try {
    const l = linkSide();
    if (P.name === 'android') l.start();
    else if (loadSettings().linkEnabled) await l.start();
  } catch (e) { ftp.log(`enlace: ${e.message}`); }
}
linkAutostart();
handle('link:status', () => linkStatus());
handle('link:enable', async (on) => {
  if (P.name === 'android') throw new Error('En el movil el enlace se activa vinculandolo con el PC');
  const st = loadSettings(); st.linkEnabled = !!on; saveSettings(st);
  if (on) await linkSide().start(); else linkSide().stop();
  return linkStatus();
});
handle('link:code', async () => {
  if (P.name === 'android') throw new Error('El codigo lo muestra el PC');
  const st = loadSettings(); if (!st.linkEnabled) { st.linkEnabled = true; saveSettings(st); }
  await linkSide().start();
  linkSide().newCode();
  return linkStatus();
});
handle('link:pair', async ({ host, code }) => {
  if (P.name !== 'android') throw new Error('Se vincula desde el movil');
  if (!/^[\w.-]+$/.test(host || '') || !/^\d{6}$/.test(code || '')) throw new Error('Escribe la dirección del PC y el código de 6 cifras');
  if (!link.isLan(host) && !/^[\w-]+(\.local)?$/.test(host)) throw new Error('La dirección del PC debe ser de tu red local (192.168..., 10..., ...)');
  await linkSide().pair(host, code);
  return linkStatus();
});
/** Busqueda automatica de PCs en la red local (desde el movil). */
handle('link:discover', async () => {
  if (P.name !== 'android') throw new Error('La busqueda se hace desde el movil');
  return link.discover({ timeout: 1800 });
});
/** Codigo QR para vincular (en el PC): un SVG con direcciones, puerto y codigo. */
handle('link:qr', async () => {
  if (P.name === 'android') throw new Error('El QR lo muestra el PC');
  const st = loadSettings(); if (!st.linkEnabled) { st.linkEnabled = true; saveSettings(st); }
  await linkSide().start();
  const uri = linkSide().pairUri();
  const svg = await require('qrcode').toString(uri, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } });
  return { svg, ...linkStatus() };
});
/** Vincular con lo leido del QR (en el movil): prueba cada direccion del PC. */
handle('link:pairUri', async (uri) => {
  if (P.name !== 'android') throw new Error('Se vincula desde el movil');
  const q = link.parsePairUri(uri);
  if (!q) throw new Error('Ese código QR no es de 360 Companion');
  let last = null;
  for (const host of q.hosts) {
    try { await linkSide().pair(host, q.code); return linkStatus(); } catch (e) { last = e; }
  }
  throw last || new Error('No se pudo conectar con el PC');
});
handle('link:unpair', (device) => { if (P.name === 'android') linkSide().unpair(); else linkSide().unpair(device); return linkStatus(); });
handle('link:mode', (mode) => { if (!link.MODES.includes(mode)) throw new Error('Modo no valido'); linkSide().emit('mode', { mode }); send('link:status', linkStatus()); return linkStatus(); });
handle('link:emit', ({ type, data } = {}) => ({ sent: linkSide().emit(String(type), data) }));
const linkData = (type, data) => { try { linkSide().emit(type, data); } catch (_) { /* sin enlace */ } };

handle('app:info', () => ({ version: P.version, platform: P.name, electron: process.versions.electron || null }));

/* ---------------- Parches de Xenia (FPS, efectos...) para el juego elegido ---------------- */
const patchesLib = require('../core/patches');
const xi = require('../core/xeximage');
let patchIndex = null;
const patchIndexFile = () => path.join(dataDir(), 'parches-indice.json');
const patchTextCache = new Map(); // ruta del repositorio -> texto
const xexCache = new Map(); // ruta FTP del .xex -> { buf, header, image, hash, at }
/**
 * Hashes ya calculados, guardados en el PC: el de un .xex (por ruta, tamaño y fecha) y el del juego en memoria (por
 * TitleID y la firma del modulo que da xbdm: tamaño, checksum y fecha de compilacion). Con eso, comprobar un juego
 * otra vez es instantaneo en vez de leer ~20 MB (la consola da ~0,7 MB/s por xbdm, medido el 17-12).
 */
const hashCacheFile = () => path.join(dataDir(), 'hashes-parches.json');
let hashCache = null;
function hashCacheGet(key) {
  if (!hashCache) { try { hashCache = JSON.parse(require('fs').readFileSync(hashCacheFile(), 'utf8')); } catch (_) { hashCache = {}; } }
  return hashCache[key] || null;
}
function hashCacheSet(key, v) {
  hashCacheGet(key);
  hashCache[key] = { ...v, at: Date.now() };
  const keys = Object.keys(hashCache);
  if (keys.length > 400) keys.sort((a, b) => hashCache[a].at - hashCache[b].at).slice(0, keys.length - 400).forEach((k) => delete hashCache[k]);
  fs.writeFile(hashCacheFile(), JSON.stringify(hashCache)).catch(() => {});
}
const patchStage = (stage, done = 0, total = 0) => send('patchProgress', { stage, done, total });
let liveVerify = null; // { titleId, base, hash, at, originals: Map(addr -> Buffer) }
let liveApplied = []; // [{ address, bytes (originales) }] escrito en vivo en el juego actual

async function getPatchIndex(force = false) {
  if (!patchIndex) { try { patchIndex = JSON.parse(await fs.readFile(patchIndexFile(), 'utf8')); } catch (_) { /* sin cache */ } }
  if (force || !patchIndex || Date.now() - patchIndex.at > 24 * 3600 * 1000) {
    try {
      patchIndex = await patchesLib.fetchIndex();
      await fs.writeFile(patchIndexFile(), JSON.stringify(patchIndex));
      patchTextCache.clear();
    } catch (e) { if (!patchIndex) throw new Error(`No se pudo leer la lista de parches de Xenia: ${e.message}`); }
  }
  return patchIndex;
}
async function patchFilesFor(titleId) {
  const idx = await getPatchIndex(false);
  const list = idx.games[String(titleId || '').toUpperCase()] || [];
  const out = [];
  for (const f of list) {
    try {
      if (!patchTextCache.has(f.path)) patchTextCache.set(f.path, await patchesLib.fetchFile(f.path));
      // con las correcciones para consola real (XPatch360) y avisos de riesgo por tipo de parche
      out.push(require('../core/consolefixes').apply({ ...f, ...patchesLib.parsePatchFile(patchTextCache.get(f.path)) }));
    } catch (e) { ftp.log(`parches: no se pudo leer ${f.path}: ${e.message}`); }
  }
  return out;
}
/** Descarga el .xex (por FTP; dentro de un juego por xbdm), lo descifra y descomprime y calcula el hash de Xenia. */
async function xexImage(ftpPath, { allowXbdm = false, hashOnly = false } = {}) {
  const c = xexCache.get(ftpPath);
  if (c && Date.now() - c.at < 30 * 60 * 1000) return c;
  // Por FTP; por xbdm (getfile) solo si se pide y la consola esta en Aurora. Nunca con un juego abierto: ahi el
  // FTP esta cerrado y se comprueba la memoria.
  // ¿ya se calculo antes el hash de este mismo archivo? (misma ruta, tamaño y fecha)
  const st = await ftp.stat(ftpPath).catch(() => null);
  const ckey = st && st.size ? `xex:${ftpPath}:${st.size}:${st.modified || ''}` : null;
  const hit = ckey ? hashCacheGet(ckey) : null;
  if (hashOnly && hit && hit.hash && hit.titleId) return { buf: null, header: { titleId: hit.titleId }, image: null, hash: hit.hash, at: Date.now(), cached: true };
  let buf = null;
  patchStage('download', 0, st ? st.size : 0);
  // GOD: el default.xex se lee del disco que lleva dentro (solo los trozos necesarios, por FTP)
  if (xbdm.isPackage(ftpPath) && /\/00007000\//i.test(ftpPath)) {
    const god = require('../core/godread');
    let header;
    try { header = await ftp.download(ftpPath, 0xB000); } catch (e) {
      if (e.code === 'FTP_OFFLINE') { const x = new Error('Para comprobar un GOD sin abrirlo hace falta el FTP de Aurora (dentro de un juego está cerrado).'); x.code = 'FTP_OFFLINE'; throw x; }
      throw e;
    }
    let got = 0;
    const r = await god.readDefaultXex(header, async (part, off, len) => {
      const b = await ftp.downloadRange(`${ftpPath}.data/Data${String(part).padStart(4, '0')}`, off, len);
      got += b.length; patchStage('download', got, 0);
      return b;
    });
    buf = r.xex;
    ftp.log(`parches: leido el default.xex del GOD ${ftpPath} (${(r.size / 1048576).toFixed(1)} MB) sin abrir el juego`);
  }
  if (!buf) try { buf = await ftp.download(ftpPath, Infinity, (n) => patchStage('download', n, st ? st.size : 0)); } catch (e) {
    if (e.code !== 'FTP_OFFLINE') throw e;
    if (allowXbdm && ftp.target) {
      const run = await xbdm.running(ftp.target.host).catch(() => null);
      if (run && run.isDash) buf = await xbdm.getFile(ftp.target.host, xbdm.toConsolePath(ftpPath), { timeout: 300000, maxBytes: 256 * 1024 * 1024 });
    }
    if (!buf) { const x = new Error('Para comprobar el archivo del juego hace falta el FTP de Aurora (dentro de un juego está cerrado). Sal a Aurora o usa «Comprobar desde el juego».'); x.code = 'FTP_OFFLINE'; throw x; }
  }
  patchStage('hash', 0, 1);
  const { header, image } = xi.loadImage(buf);
  const hash = await xi.moduleHash(header, image, buf);
  patchStage('hash', 1, 1);
  const r = { buf, header, image, hash, at: Date.now() };
  if (ckey) hashCacheSet(ckey, { hash, titleId: header.titleId });
  xexCache.set(ftpPath, r);
  if (xexCache.size > 3) xexCache.delete(xexCache.keys().next().value);
  return r;
}
/**
 * Hash de Xenia con la actualizacion aplicada, sin abrir el juego: se toma la TU instalada (Content/.../000B0000,
 * la que carga la consola) y las que guarda Aurora (Data/TitleUpdates), se aplica cada una al .xex en el equipo y se
 * calcula el hash. Se guarda en la cache de hashes (por .xex y archivo de TU). [{ hash, name, version, installed }]
 */
async function tuHashes(titleId, xexPath) {
  const tid = String(titleId || '').toUpperCase();
  if (!/^[0-9A-F]{8}$/.test(tid) || !ftp.target) return [];
  const xexpatch = require('../core/xexpatch');
  const { StfsReader } = require('../core/stfsread');
  const cands = [];
  const inst = `/Hdd1/Content/0000000000000000/${tid}/000B0000`;
  for (const f of await ftp.list(inst).catch(() => [])) if (!f.isDir && f.size) cands.push({ path: `${inst}/${f.name}`, name: f.name, size: f.size, modified: f.modified, installed: true });
  const adir = await auroraDir().catch(() => null);
  if (adir) {
    for (const store of (await ftp.list(`${adir}/Data/TitleUpdates`).catch(() => [])).filter((d) => d.isDir && d.name !== 'Cache')) {
      for (const hd of (await ftp.list(`${adir}/Data/TitleUpdates/${store.name}/${tid}`).catch(() => [])).filter((d) => d.isDir)) {
        for (const f of await ftp.list(`${adir}/Data/TitleUpdates/${store.name}/${tid}/${hd.name}`).catch(() => [])) {
          if (!f.isDir && f.size && !cands.some((c) => c.name === f.name && c.size === f.size)) cands.push({ path: `${adir}/Data/TitleUpdates/${store.name}/${tid}/${hd.name}/${f.name}`, name: f.name, size: f.size, modified: f.modified, installed: false });
        }
      }
    }
  }
  // la activa en Aurora cuenta como instalada (Aurora la aplica al abrir el juego, y la app tambien)
  try {
    const act = (await tusOf(tid)).filter((t) => t.active).map((t) => t.backupFtp.toLowerCase());
    for (const c of cands) if (act.includes(c.path.toLowerCase())) c.installed = true;
  } catch (_) { /* sin base de Aurora */ }
  const out = [];
  let base = null;
  for (const c of cands) {
    const key = `tu:${tid}:${xexPath}:${c.name}:${c.size}`;
    const hit = hashCacheGet(key);
    if (hit && hit.hash) { out.push({ ...hit, name: c.name, installed: c.installed }); continue; }
    if (c.size > 128 * 1024 * 1024) continue;
    try {
      if (!base) base = (await xexImage(xexPath)).buf;
      if (!base) break;
      patchStage('tu', 0, c.size);
      const buf = await ftp.download(c.path, Infinity, (n) => patchStage('tu', n, c.size));
      let xexp = null;
      if (buf.toString('latin1', 0, 4) === 'XEX2') xexp = buf;
      else { const st = new StfsReader(buf); const e = st.find('default.xexp'); xexp = e ? st.read(e) : null; }
      if (!xexp) continue;
      const r = await xexpatch.patchedHash(base, xexp);
      const v = { hash: r.hash, version: r.version };
      hashCacheSet(key, v);
      out.push({ ...v, name: c.name, installed: c.installed });
    } catch (e) { ftp.log(`parches: no se pudo aplicar la actualizacion ${c.name} de ${tid}: ${e.message}`); }
  }
  return out;
}
/** Actualizacion (TU) instalada para el juego: la consola la aplica al arrancar y cambia el codigo. */
async function tuInstalled(titleId) {
  if (!ftp.target) return false;
  const l = await xbdm.dirlist(ftp.target.host, `Hdd1:\\Content\\0000000000000000\\${titleId}\\000B0000`).catch(() => []);
  if (l.some((f) => !f.isDir)) return true;
  // activa en Aurora (Aurora la carga al abrir el juego; la app la deja en su sitio antes de abrirlo)
  try { const { cdb, sdb } = await openAuroraDbs({ maxAge: 5 * 60000 }); return auroraDb.titleUpdates(cdb, sdb, titleId).some((t) => t.active); } catch (_) { return false; }
}
/** La TU activa en Aurora, puesta en su sitio para que la consola la cargue tambien al abrir el juego desde la app. */
/**
 * TU activas en Aurora que aun no estan en su sitio de la consola. Se revisa en segundo plano (al conectar y cada vez
 * que se lee la base de Aurora) para que abrir un juego no tenga que esperar al FTP.
 */
const tuNeedsPlace = new Set();
const tuSyncedHost = {};
let tuSyncing = false;
async function syncActiveTus() {
  if (tuSyncing || !ftp.target) return;
  tuSyncing = true;
  try {
    const list = await tusOf(null, 10 * 60000);
    tuNeedsPlace.clear();
    for (const t of list) if (t.active && !t.live) tuNeedsPlace.add(t.titleId);
    for (const tid of [...tuNeedsPlace]) { await ensureActiveTuLive(tid).catch(() => {}); tuNeedsPlace.delete(tid); }
  } catch (_) { /* sin base de Aurora todavia */ } finally { tuSyncing = false; }
}
async function ensureActiveTuLive(titleId) {
  const tid = String(titleId || '').toUpperCase();
  if (!/^[0-9A-F]{8}$/.test(tid) || !(await portOpen(ftp.target.host, ftp.target.port || 21, 1200))) return null;
  const list = await tusOf(tid, 10 * 60000).catch(() => []);
  const act = list.find((t) => t.active);
  // la que puso la app y en Aurora ya no esta activa (se desactivo desde Aurora): se quita para que coincidan
  for (const t of list) {
    if (t.live && t.placedByApp && (!act || t.livePathFtp.toLowerCase() !== act.livePathFtp.toLowerCase())) {
      await ftp.remove(t.livePathFtp).catch(() => {});
      const s0 = loadSettings(); if (s0.tuPlaced) { delete s0.tuPlaced[t.livePathFtp.toLowerCase()]; saveSettings(s0); }
      ftp.log(`tu: ${t.name} ya no esta activa en Aurora; quitada de ${t.livePathFtp}`);
    }
  }
  if (!act || act.live) return null;
  const buf = await ftp.download(act.backupFtp);
  const parts = act.livePathFtp.split('/').slice(0, -1);
  for (let i = 3; i <= parts.length; i++) await ftp.mkdir(parts.slice(0, i).join('/')).catch(() => {});
  await ftp.upload(act.livePathFtp, buf);
  const s = loadSettings(); s.tuPlaced = { ...(s.tuPlaced || {}), [act.livePathFtp.toLowerCase()]: { titleId: tid, id: act.id, at: Date.now() } }; saveSettings(s);
  ftp.log(`tu: ${act.name} (activa en Aurora) puesta en ${act.livePathFtp} antes de abrir el juego`);
  return act;
}
/**
 * Hash de Xenia del juego que esta en marcha, leyendo su codigo de la memoria (vale para carpeta, GOD, Arcade y con
 * actualizaciones). Lo escrito en vivo por la app se descuenta para obtener el del juego original.
 */
/* ---- juegos con parches: la app los reconoce aunque el codigo en memoria ya no sea el original ---- */
function rememberCopy(copyPath, rec) {
  const s = loadSettings(); s.patchCopies = { ...(s.patchCopies || {}), [String(copyPath).toLowerCase()]: { ...rec, at: Date.now() } };
  // como mucho 200 copias recordadas
  const keys = Object.keys(s.patchCopies); if (keys.length > 200) for (const k of keys.sort((a, b) => s.patchCopies[a].at - s.patchCopies[b].at).slice(0, keys.length - 200)) delete s.patchCopies[k];
  saveSettings(s);
}
const copyOf = (ftpPath) => (ftpPath ? (loadSettings().patchCopies || {})[String(ftpPath).toLowerCase()] || null : null);
/** Lo que la app sabe que cambio en el codigo de un juego (copias con parches y parches puestos al arrancar): direccion -> {orig, val}. */
async function knownPatchBytes(titleId, runPath) {
  const out = new Map();
  const cp = copyOf(runPath);
  if (cp) for (const w of cp.writes || []) out.set(w.address, { orig: Buffer.from(w.orig, 'hex'), val: Buffer.from(w.val, 'hex') });
  const pref = patchPrefs()[titleId];
  if (pref && pref.orig && pref.orig.length && pref.file) {
    const file = (await patchFilesFor(titleId).catch(() => [])).find((f) => f.path === pref.file);
    const vals = new Map(file ? patchesLib.writesFor(file, (pref.ids || []).map(Number)).map((w) => [w.address, w.bytes]) : []);
    for (const o of pref.orig) if (vals.has(o.address) && !out.has(o.address)) out.set(o.address, { orig: Buffer.from(o.orig, 'hex'), val: vals.get(o.address) });
  }
  return out;
}
async function verifyRunning(onProgress) {
  if (!ftp.target) throw new Error('No hay consola conectada');
  const host = ftp.target.host;
  const titleId = await xbdm.titleNow(host);
  if (!titleId || /^(00000000|FFFE07D1)$/.test(titleId)) { const e = new Error('No hay ningun juego abierto en la consola'); e.code = 'NO_GAME'; throw e; }
  const mods = await xbdm.modules(host);
  const run = await xbdm.running(host).catch(() => null);
  const exe = run && run.consolePath ? run.consolePath.split('\\').pop().toLowerCase() : 'default.xex';
  const inTitle = (m) => m.base >= 0x82000000 && m.base < 0x90000000;
  const mod = mods.find((m) => inTitle(m) && m.name.toLowerCase() === exe) || mods.find((m) => m.base === 0x82000000) || mods.find((m) => inTitle(m) && /\.xex$/i.test(m.name));
  if (!mod) throw new Error('No se encontro el ejecutable del juego en memoria');
  if (liveVerify && liveVerify.titleId === titleId && liveVerify.base === mod.base && liveVerify.size === mod.size) {
    // si el juego se reinicio, lo escrito en vivo ya no esta: se vuelve a comprobar todo
    const w = liveApplied[0];
    const still = !w || (await xbdm.getmem(host, w.address, w.bytes.length).then((r) => !r.buf.equals(w.bytes)).catch(() => false));
    if (still) return liveVerify;
  }
  liveVerify = null;
  liveApplied = [];
  // lo escrito en vivo en otra sesion de la app (si sigue en memoria, el juego no se ha reiniciado)
  const saved = loadSettings().patchLive;
  if (saved && saved.titleId === titleId && saved.base === mod.base && saved.size === mod.size) {
    for (const w of saved.writes || []) {
      const val = Buffer.from(w.val, 'hex');
      const cur = await xbdm.getmem(host, w.address, val.length).catch(() => null);
      if (cur && cur.buf.equals(val)) liveApplied.push({ address: w.address, bytes: Buffer.from(w.orig, 'hex'), val });
    }
  }
  const pe = (await xbdm.getmem(host, mod.base, 0x1000)).buf;
  const range = xi.codeRangeFromPe(pe, mod.base);
  if (!range) throw new Error('No se pudo leer la cabecera del ejecutable en memoria');
  // copia con parches hecha por la app: se sabe la version del original sin leer la memoria
  const runPath = run && run.path;
  const cp = copyOf(runPath);
  if (cp && cp.titleId === titleId && cp.hash) {
    liveVerify = { titleId, base: mod.base, size: mod.size, range, hash: cp.hash, thunks: 0, at: Date.now(), mem: null, cached: true, copy: runPath, copyIds: cp.ids, copyFile: cp.file };
    ftp.log(`parches: ${titleId} abierto desde su copia con parches (${runPath}); version del original ${cp.hash}`);
    return liveVerify;
  }
  // misma version del juego que una comprobada antes: el hash se reutiliza (sin leer los ~20 MB de codigo)
  const mkey = mod.check && mod.timestamp ? `mem:${titleId}:${mod.size}:${mod.check}:${mod.timestamp}:${range.start}:${range.end}` : null;
  const known = mkey ? hashCacheGet(mkey) : null;
  if (known && known.hash) {
    liveVerify = { titleId, base: mod.base, size: mod.size, range, hash: known.hash, thunks: known.thunks, at: Date.now(), mem: null, cached: true };
    ftp.log(`parches: ${titleId} ya comprobado antes (hash ${known.hash}), sin volver a leer la memoria`);
    return liveVerify;
  }
  const mem = await xbdm.readRange(host, range.start, range.end, { onProgress });
  for (const w of liveApplied) if (w.address >= range.start && w.address + w.bytes.length <= range.end) w.bytes.copy(mem, w.address - range.start);
  // parches puestos al arrancar o dentro de una copia: para calcular la version se miran los bytes originales
  let reverted = 0;
  for (const [address, k] of await knownPatchBytes(titleId, runPath)) {
    if (address < range.start || address + k.val.length > range.end || k.orig.length !== k.val.length) continue;
    const off = address - range.start;
    if (mem.subarray(off, off + k.val.length).equals(k.val)) { k.orig.copy(mem, off); reverted++; }
  }
  if (reverted) ftp.log(`parches: ${titleId} tiene ${reverted} cambios de parches en memoria; la version se calcula con los bytes originales`);
  const { hash, thunks } = await xi.memoryHashNoFile(mem);
  liveVerify = { titleId, base: mod.base, size: mod.size, range, hash, thunks, at: Date.now(), mem };
  if (mkey) hashCacheSet(mkey, { hash, thunks });
  ftp.log(`parches: ${titleId} en memoria, hash de Xenia ${hash} (${thunks} importaciones, ${((range.end - range.start) / 1048576).toFixed(1)} MB de codigo)`);
  return liveVerify;
}
const describeFiles = (files, hashes) => files.map((f) => {
  const cf = patchesLib.conflicts(f);
  return {
    path: f.path, name: f.name, hashes: f.hashes, matches: f.hashes.some((h) => hashes.includes(h)),
    patches: f.patches.map((p) => ({ id: p.id, name: p.name, desc: p.desc, author: p.author, enabled: p.enabled, writes: p.writes.length, conflicts: cf[p.id] || [] })),
  };
});
function patchPrefs() { return loadSettings().patches || {}; }
function savePatchPrefs(titleId, v) { const s = loadSettings(); s.patches = { ...(s.patches || {}), [titleId]: v }; saveSettings(s); }

/**
 * Parches disponibles para un juego. Con { path } (un .xex de carpeta) se comprueba el archivo; con { live: true } el
 * juego en marcha. Solo se marcan como aplicables los archivos cuyo hash coincide con tu copia.
 */
handle('patches:forGame', async ({ path: xexPath = null, titleId = null, live = false, checkTu = false } = {}) => {
  let tid = titleId ? String(titleId).toUpperCase() : null;
  let fileHash = null;
  let kind = xexPath ? (xbdm.isPackage(xexPath) ? 'package' : 'xex') : 'running';
  let error = null;
  // GOD y Arcade: el TitleID esta en la ruta (Content/0000000000000000/<TitleID>/...)
  if (!tid && kind === 'package') { const m = /\/([0-9A-F]{8})\/0000[0-9A-F]000\//i.exec(xexPath); if (m) tid = m[1].toUpperCase(); }
  // copia con parches hecha por la app: cuenta la version del original, con los parches que lleva
  const cpy = xexPath ? copyOf(xexPath) : null;
  const godOk = kind === 'package' && /\/00007000\//i.test(xexPath || '');
  if (cpy && cpy.hash) { fileHash = cpy.hash; tid = tid || cpy.titleId; } else if (xexPath && (kind === 'xex' || godOk)) {
    try { const x = await xexImage(xexPath, { hashOnly: true }); fileHash = x.hash; tid = tid || x.header.titleId; } catch (e) { if (kind === 'xex' || e.code !== 'FTP_OFFLINE') error = e.message; }
  }
  let running = null;
  if (ftp.target) {
    const now = await xbdm.titleNow(ftp.target.host).catch(() => null);
    if (now && (!tid || now === tid)) running = now;
  }
  if (live && running) tid = tid || running;
  if (!tid) throw new Error('No se sabe el TitleID del juego');
  const files = await patchFilesFor(tid);
  const lv = liveVerify && liveVerify.titleId === tid && running ? liveVerify : null;
  const tu = await tuInstalled(tid);
  // sin abrir el juego: si la copia no coincide tal cual (o tiene TU), se aplica la actualizacion en el equipo
  let tus = [];
  if (xexPath && (kind === 'xex' || godOk) && !cpy && fileHash && files.length && !running) {
    const plainMatch = files.some((f) => f.hashes.includes(fileHash));
    if (tu || !plainMatch || checkTu) tus = await tuHashes(tid, xexPath).catch(() => []);
  }
  const active = tus.find((x) => x.installed) || null;
  // con TU instalada la consola corre la version actualizada: esa es la que cuenta (no la del archivo)
  const hashes = [active ? active.hash : fileHash, lv && lv.hash].filter(Boolean);
  const described = describeFiles(files, hashes).map((f) => {
    const other = tus.find((x) => !x.installed && f.hashes.includes(x.hash));
    return { ...f, viaTu: active && f.hashes.includes(active.hash) ? active.name : null, ifTu: !f.matches && other ? other.name : null };
  });
  return {
    titleId: tid, kind, fileHash, liveHash: lv ? lv.hash : null, running: !!running, error, tuHash: active ? active.hash : null, tus,
    copyOf: cpy ? { orig: cpy.orig, ids: cpy.ids, file: cpy.file } : null,
    tu, source: patchesLib.HOME, files: described,
    applied: running && liveApplied.length ? liveApplied.length : 0, prefs: patchPrefs()[tid] || null,
  };
});

handle('patches:ids', async () => Object.keys((await getPatchIndex(false)).games));

/*
 * Optimizar mis juegos: para cada juego de la biblioteca con parches para SU version (comprobada sin abrirlo: XEX y
 * GOD desde Aurora), se eligen los que quitan trabajo a la consola y los probados en consola, nunca los arriesgados
 * (desbloquear FPS, mas resolucion, mas memoria de texturas, filtrado 16x, otras relaciones de aspecto), y se dejan
 * en «aplicar siempre». La consola tiene lo que tiene (512 MB compartidos, GPU Xenos): lo que mas ayuda es pedirle
 * menos trabajo y mantener un ritmo estable, no subir los FPS por encima de lo que aguanta.
 */
const LOCK_RE = /v-?sync|frame\s*(rate\s*)?(lock|limit|cap)|30\s*fps\s*(lock|cap|limit)|frame\s*pacing/i;
function recommendIds(file) {
  // estable antes que rapido: nada que suba los FPS (aunque este probado en consola) ni que pida mas a la GPU
  const pick = file.patches.filter((p) => !p.risk && !/\b(60|120)\s*fps\b|fps\s*(unlock|boost)/i.test(p.name) && (p.lighter || p.console || LOCK_RE.test(p.name)));
  const cf = patchesLib.conflicts(file);
  const out = [];
  // los probados en consola primero; un parche que choca con otro ya elegido se deja fuera
  for (const p of pick.sort((a, b) => (b.console ? 1 : 0) - (a.console ? 1 : 0))) {
    if ((cf[p.id] || []).some((x) => out.includes(x))) continue;
    out.push(p.id);
  }
  return out;
}
let optimizing = false;
handle('perf:optimizeAll', async ({ overwrite = false, dry = false } = {}) => {
  if (!ftp.target) throw new Error('No hay consola conectada');
  if (optimizing) throw new Error('Ya se están optimizando los juegos');
  optimizing = true;
  const rows = [];
  try {
    const run = await xbdm.running(ftp.target.host).catch(() => null);
    const inGame = run && !run.isDash;
    const lib = loadLib().items.filter((g) => g.titleId && !g.app && g.kind !== 'app');
    const withPatches = new Set(Object.keys((await getPatchIndex(false)).games || {}).map((x) => x.toUpperCase()));
    let i = 0;
    for (const g of lib) {
      i++;
      send('optimizeProgress', { done: i, total: lib.length, name: g.officialName || g.name });
      const tid = String(g.titleId).toUpperCase();
      const name = g.officialName || g.name;
      if (!withPatches.has(tid)) { rows.push({ name, titleId: tid, status: 'none' }); continue; }
      const pref = patchPrefs()[tid];
      if (pref && pref.file && !pref.optimized && !overwrite) { rows.push({ name, titleId: tid, status: 'kept' }); continue; }
      try {
        const files = await patchFilesFor(tid);
        let hashes = [];
        const pkg = xbdm.isPackage(g.path);
        const god = pkg && /\/00007000\//i.test(g.path);
        if (!pkg || god) {
          if (inGame) { rows.push({ name, titleId: tid, status: 'later' }); continue; } // con un juego abierto no hay FTP
          const x = await xexImage(g.path, { hashOnly: true });
          hashes.push(x.hash);
          if (await tuInstalled(tid)) { const tus = await tuHashes(tid, g.path).catch(() => []); const act = tus.find((u) => u.installed); if (act) hashes = [act.hash]; }
        } else {
          // Arcade: la version que se vio en memoria la ultima vez que se abrio
          hashCacheGet('');
          for (const [k, v] of Object.entries(hashCache || {})) if (k.startsWith(`mem:${tid}:`) && v && v.hash) hashes.push(v.hash);
        }
        const file = files.find((f) => f.hashes.some((h) => hashes.includes(h)));
        if (!file) { rows.push({ name, titleId: tid, status: hashes.length ? 'nomatch' : 'unknown' }); continue; }
        if (file.skip) { rows.push({ name, titleId: tid, status: 'fine', why: file.skip.reason }); continue; }
        const ids = recommendIds(file);
        if (!ids.length) { rows.push({ name, titleId: tid, status: 'nolight', file: file.name }); continue; }
        if (!dry) savePatchPrefs(tid, { ...(pref || {}), file: file.path, ids, auto: true, optimized: true, hash: hashes[0] });
        rows.push({ name, titleId: tid, status: 'optimized', file: file.name, patches: file.patches.filter((p) => ids.includes(p.id)).map((p) => p.name) });
      } catch (e) { rows.push({ name, titleId: tid, status: e.code === 'FTP_OFFLINE' ? 'later' : 'error', error: e.message }); }
    }
  } finally { optimizing = false; }
  ftp.log(`optimizar: ${rows.filter((r) => r.status === 'optimized').length} juegos con parches que aligeran la consola`);
  return { rows, inGame: rows.some((r) => r.status === 'later') };
});
handle('perf:unoptimize', async ({ titleId } = {}) => {
  const s = loadSettings(); const p = (s.patches || {})[String(titleId).toUpperCase()];
  if (p && p.optimized) { delete s.patches[String(titleId).toUpperCase()]; saveSettings(s); }
  return true;
});

/** Comprueba el juego en marcha leyendo su codigo de la memoria (unos 20 s). */
handle('patches:verifyLive', async () => {
  const v = await verifyRunning((done, total) => patchStage('memory', done, total));
  const files = await patchFilesFor(v.titleId);
  return { titleId: v.titleId, liveHash: v.hash, files: describeFiles(files, [v.hash]) };
});

/** Escribe los parches elegidos en el juego en marcha. Antes comprueba que su codigo es la version del parche. */
async function applyLive(filePath, ids) {
  const v = await verifyRunning((done, total) => patchStage('memory', done, total));
  const file = (await patchFilesFor(v.titleId)).find((f) => f.path === filePath);
  if (!file) throw new Error('No se encontro ese archivo de parches');
  if (!file.hashes.includes(v.hash)) { const e = new Error(`El juego en marcha es otra version (hash ${v.hash}); este archivo es para ${file.hashes.join(', ')}. No se aplica para no romper el juego.`); e.code = 'PATCH_HASH'; throw e; }
  const writes = patchesLib.writesFor(file, ids);
  if (!writes.length) throw new Error('Elige al menos un parche');
  const host = ftp.target.host;
  let ok = 0;
  // Sin pausar el juego: xbdm "stop" mientras el juego corre llego a congelar la consola entera (Red Dead). Cada
  // cambio de Xenia son palabras de 4 bytes alineadas, que la CPU escribe de una vez.
  for (const w of writes) {
    if (!liveApplied.some((a) => a.address === w.address)) {
      // el original sale de la memoria leida al comprobar (sin lo ya escrito), o de la consola si cae fuera del codigo
      const inCode = w.address >= v.range.start && w.address + w.bytes.length <= v.range.end;
      const orig = inCode && v.mem ? Buffer.from(v.mem.subarray(w.address - v.range.start, w.address - v.range.start + w.bytes.length)) : (await xbdm.getmem(host, w.address, w.bytes.length)).buf;
      liveApplied.push({ address: w.address, bytes: orig, val: w.bytes });
    } else {
      liveApplied.find((a) => a.address === w.address).val = w.bytes;
    }
    if (await xbdm.setmem(host, w.address, w.bytes)) ok++;
  }
  rememberLive(v);
  ftp.log(`parches: ${ok}/${writes.length} escrituras en vivo en ${v.titleId} (${file.name}: ${file.patches.filter((p) => ids.includes(p.id)).map((p) => p.name).join(', ')})`);
  if (ok < writes.length) throw new Error(`Solo se pudieron escribir ${ok} de ${writes.length} cambios`);
  return { titleId: v.titleId, writes: ok };
}
/**
 * Parches al arrancar, sin pausar nunca el juego (xbdm "stop" durante el arranque congelaba la consola entera):
 * 1. Antes de abrir, se comprueba la version. Un .xex de carpeta se comprueba con su archivo (hash de Xenia del
 *    ejecutable en el disco); un GOD/Arcade, o un .xex con actualizacion (TU), con la memoria la primera vez y despues
 *    con los bytes originales guardados.
 * 2. Se abre el juego (o se reinicia si ya estaba abierto) y, ya en marcha, se escriben los cambios, solo donde la
 *    memoria tiene exactamente los bytes originales. Nada de xbdm durante el arranque salvo lo justo para saber que
 *    arranco: "modules" o "stop" en pleno arranque congelaron la consola.
 * 3. Unos segundos despues se comprueba que siguen puestos (algunos juegos rehacen parte de su codigo al arrancar).
 */
async function startPatched(gamePath, { file: filePath, ids, titleId = null, auto = false } = {}) {
  if (!ftp.target) throw new Error('No hay consola conectada');
  const host = ftp.target.host;
  ids = (ids || []).map(Number);
  const exe = /\.xex$/i.test(gamePath) ? gamePath.split('/').pop().toLowerCase() : 'default.xex';
  const home = () => dashPath().catch(() => null);
  const isExe = (m) => m.name.toLowerCase() === exe && m.base >= 0x82000000 && m.base < 0x90000000;
  const sleep = (ms) => new Promise((q) => setTimeout(q, ms));
  const pkg = xbdm.isPackage(gamePath);

  // juego de carpeta (sin TU): se cierra el que este abierto, se hace (o se reutiliza) la copia con los parches y se
  // abre la copia. Nada toca la memoria del juego.
  const tidHint = titleId ? String(titleId).toUpperCase() : null;
  if (!pkg && !(tidHint && await tuInstalled(tidHint))) {
    const before0 = await xbdm.running(host).catch(() => null);
    if (before0 && !before0.isDash) {
      const h = await home();
      if (!h) throw new Error('No se pudo cerrar el juego abierto (no se sabe dónde está Aurora). Sal a Aurora y vuelve a intentarlo.');
      await xbdm.smartLaunch(host, h, {});
      await sleep(3000);
    }
    const copy = await makePatchedCopy(gamePath, filePath, ids, { allowXbdm: true });
    const prefC = patchPrefs()[copy.titleId];
    savePatchPrefs(copy.titleId, { ...(prefC || {}), file: filePath, ids, auto: !!(auto || (prefC && prefC.auto)), hash: copy.hash, copy: copy.path });
    const r = await xbdm.smartLaunch(host, copy.path, { home });
    ftp.log(`parches: ${copy.titleId} abierto desde la copia con parches ${copy.path}`);
    return { ...r, titleId: copy.titleId, writes: copy.writes, skipped: 0, atStart: true, paused: false, copy: copy.path };
  }

  // 1. version y cambios, antes de abrir nada (GOD/Arcade, o carpeta con TU)
  let tid = tidHint;
  let img = null;
  if (!pkg) {
    // con FTP (en Aurora) se comprueba el archivo; sin FTP, la memoria (nunca se lee el .xex por xbdm)
    img = await xexImage(gamePath).catch((e) => { if (e.code === 'FTP_OFFLINE') return null; throw e; });
    if (img) {
      tid = img.header.titleId || tid;
      if (await tuInstalled(tid)) img = null; // con TU el codigo en memoria no es el del archivo
    }
  }
  if (!tid) throw new Error('No se sabe el TitleID del juego');
  const file = (await patchFilesFor(tid)).find((f) => f.path === filePath);
  if (!file) throw new Error('No se encontro ese archivo de parches');
  const writes = patchesLib.writesFor(file, ids);
  if (!writes.length) throw new Error('Elige al menos un parche');
  const pref = patchPrefs()[tid];
  let hash = null;
  let origs = null; // bytes originales de cada cambio
  if (img) {
    if (!file.hashes.includes(img.hash)) { const e = new Error(`Este juego es otra version (hash ${img.hash}); el archivo de parches es para ${file.hashes.join(', ')}. No se aplica.`); e.code = 'PATCH_HASH'; throw e; }
    hash = img.hash;
    const base = img.header.base;
    origs = writes.map((w) => {
      const o = w.address - base;
      return o >= 0 && o + w.bytes.length <= img.image.length ? Buffer.from(img.image.subarray(o, o + w.bytes.length)) : null;
    });
  } else if (pref && pref.file === filePath && pref.hash && file.hashes.includes(pref.hash) && Array.isArray(pref.orig) &&
      writes.every((w) => pref.orig.some((o) => o.address === w.address))) {
    hash = pref.hash;
    origs = writes.map((w) => Buffer.from(pref.orig.find((o) => o.address === w.address).orig, 'hex'));
  }

  // 2. cerrar el juego abierto (si lo hay) y esperar a que salga de la memoria
  const before = await xbdm.running(host).catch(() => null);
  if (before && !before.isDash) {
    const h = await home();
    if (!h) throw new Error('No se pudo cerrar el juego abierto para reiniciarlo (no se sabe dónde está Aurora). Sal a Aurora y vuelve a intentarlo.');
    await xbdm.smartLaunch(host, h, {});
    await sleep(2500); // Aurora termina de cargar antes de preguntar nada
    let gone = false;
    for (let i = 0; i < 15 && !gone; i++) {
      gone = !(await xbdm.modules(host).catch(() => [])).some(isExe);
      if (!gone) await sleep(1000);
    }
    if (!gone) throw new Error('El juego anterior no terminó de cerrarse. Vuelve a intentarlo en unos segundos.');
  }

  // 3. abrir y, cuando la consola dice que el juego ya esta en marcha, buscar su ejecutable. Nunca se pregunta por los
  // modulos mientras el juego carga: "modules" en pleno arranque (Red Dead, 17-12) congelo la consola entera.
  const r = await xbdm.smartLaunch(host, gamePath, { home });
  await sleep(3000);
  let mod = null;
  for (let i = 0; i < 20 && !mod; i++) {
    mod = (await xbdm.modules(host).catch(() => [])).find(isExe);
    if (!mod) await sleep(1000);
  }
  if (!mod) throw new Error('El juego no termino de cargar su ejecutable');
  liveVerify = null; liveApplied = [];

  // sin comprobacion previa (GOD/Arcade la primera vez): hash de Xenia leyendo la memoria con el juego en marcha
  if (!origs) {
    const pe = (await xbdm.getmem(host, mod.base, 0x1000)).buf;
    const range = xi.codeRangeFromPe(pe, mod.base);
    if (!range) throw new Error('No se pudo leer la cabecera del ejecutable en memoria');
    const mkey = mod.check && mod.timestamp ? `mem:${String(titleId || '').toUpperCase()}:${mod.size}:${mod.check}:${mod.timestamp}:${range.start}:${range.end}` : null;
    const known = mkey && titleId ? hashCacheGet(mkey) : null;
    // version ya comprobada: no hace falta leer todo el codigo, solo los bytes que se van a cambiar
    const mem = known ? null : await xbdm.readRange(host, range.start, range.end, { onProgress: (done, total) => patchStage('memory', done, total) });
    if (known) hash = known.hash; else { const mh = await xi.memoryHashNoFile(mem); hash = mh.hash; if (mkey && titleId) hashCacheSet(mkey, { hash, thunks: mh.thunks }); }
    if (!file.hashes.includes(hash)) { const e = new Error(`Este juego es otra version (hash ${hash}); el archivo de parches es para ${file.hashes.join(', ')}. No se aplica.`); e.code = 'PATCH_HASH'; throw e; }
    origs = [];
    for (const w of writes) {
      const inCode = w.address >= range.start && w.address + w.bytes.length <= range.end;
      origs.push(inCode && mem ? Buffer.from(mem.subarray(w.address - range.start, w.address - range.start + w.bytes.length)) : (await xbdm.getmem(host, w.address, w.bytes.length)).buf);
    }
  }

  // 4. escribir solo donde estan los bytes originales; despues, comprobar que siguen
  const writeAll = async () => {
    let ok = 0; let skipped = 0;
    for (let i = 0; i < writes.length; i++) {
      const w = writes[i];
      const cur = (await xbdm.getmem(host, w.address, w.bytes.length).catch(() => null));
      if (cur && cur.buf.equals(w.bytes)) { ok++; continue; }
      if (origs[i] && cur && !cur.buf.equals(origs[i])) { skipped++; continue; }
      if (await xbdm.setmem(host, w.address, w.bytes)) ok++;
      if (!liveApplied.some((a) => a.address === w.address)) liveApplied.push({ address: w.address, bytes: origs[i] || cur.buf, val: w.bytes });
    }
    return { ok, skipped };
  };
  let res = await writeAll();
  await sleep(4000);
  const again = await writeAll();
  res = again.ok >= res.ok ? again : res;
  rememberLive({ titleId: tid, base: mod.base, size: mod.size });
  savePatchPrefs(tid, { file: filePath, ids, auto: !!(auto || (pref && pref.auto)), hash, orig: writes.map((w, i) => ({ address: w.address, orig: (origs[i] || Buffer.alloc(0)).toString('hex') })).filter((o) => o.orig) });
  ftp.log(`parches: ${res.ok}/${writes.length} cambios al arrancar ${tid} sin pausar (${res.skipped} omitidos por no coincidir; ${file.name}: ${file.patches.filter((p) => ids.includes(p.id)).map((p) => p.name).join(', ')})`);
  if (!res.ok) throw new Error('El juego cambió ese código al arrancar y no se pudo aplicar ningún parche. No se tocó nada.');
  return { ...r, titleId: tid, writes: res.ok, skipped: res.skipped, atStart: true, paused: false };
}
handle('patches:launchWith', ({ path: gamePath, file, ids, auto = false, titleId = null } = {}) => startPatched(gamePath, { file, ids, auto, titleId }));

/** Se guarda lo escrito en vivo para reconocerlo si la app se cierra con el juego abierto. */
function rememberLive(v) {
  const s = loadSettings();
  s.patchLive = liveApplied.length ? { titleId: v.titleId, base: v.base, size: v.size, writes: liveApplied.map((w) => ({ address: w.address, orig: w.bytes.toString('hex'), val: Buffer.from(w.val || []).toString('hex') })) } : null;
  saveSettings(s);
}
handle('patches:applyLive', async ({ file, ids, remember = false, auto = false } = {}) => {
  const r = await applyLive(file, (ids || []).map(Number));
  if (remember || auto) savePatchPrefs(r.titleId, { file, ids: (ids || []).map(Number), auto: !!auto, hash: liveVerify.hash });
  return r;
});
/** Deshace lo escrito en vivo (vuelve a los bytes originales). */
handle('patches:undoLive', async () => {
  if (!ftp.target || !liveApplied.length) return { restored: 0 };
  let n = 0;
  for (const w of liveApplied) if (await xbdm.setmem(ftp.target.host, w.address, w.bytes)) n++;
  ftp.log(`parches: deshechas ${n} escrituras en vivo`);
  liveApplied = [];
  if (liveVerify) rememberLive(liveVerify);
  return { restored: n };
});
/**
 * Parches uno a uno con el juego en marcha.
 * - liveState: que parches de un archivo estan puestos ahora (se mira la memoria en sus direcciones).
 * - toggleLive: pone o quita uno. Al quitarlo vuelven los bytes originales (los guardados al ponerlo, o los del
 *   arranque); donde otro parche que sigue puesto escribe lo mismo, queda el de ese otro.
 */
async function liveFile(filePath) {
  const host = ftp.target.host;
  const titleId = await xbdm.titleNow(host);
  if (!titleId || /^(00000000|FFFE07D1)$/.test(titleId)) { const e = new Error('No hay ningun juego abierto en la consola'); e.code = 'NO_GAME'; throw e; }
  const file = (await patchFilesFor(titleId)).find((f) => f.path === filePath);
  if (!file) throw new Error('No se encontro ese archivo de parches');
  return { host, titleId, file };
}
async function patchesOn(host, file) {
  const on = [];
  for (const p of file.patches) {
    let all = p.writes.length > 0;
    for (const w of p.writes) {
      const cur = await xbdm.getmem(host, w.address, w.bytes.length).catch(() => null);
      if (!cur || !cur.buf.equals(w.bytes)) { all = false; break; }
    }
    if (all) on.push(p.id);
  }
  return on;
}
handle('patches:liveState', async ({ file: filePath } = {}) => {
  const { host, titleId, file } = await liveFile(filePath);
  return { titleId, on: await patchesOn(host, file), conflicts: patchesLib.conflicts(file) };
});
handle('patches:toggleLive', async ({ file: filePath, id, on } = {}) => {
  id = Number(id);
  const { host, titleId, file } = await liveFile(filePath);
  const p = file.patches.find((x) => x.id === id);
  if (!p) throw new Error('Ese parche no esta en el archivo');
  const nowOn = await patchesOn(host, file);
  if (on) {
    const clash = (patchesLib.conflicts(file)[id] || []).filter((x) => nowOn.includes(x));
    if (clash.length) { const e = new Error(`No se puede junto con: ${clash.map((x) => (file.patches.find((q) => q.id === x) || {}).name).join(', ')}. Quítalo primero.`); e.code = 'PATCH_CONFLICT'; throw e; }
    const r = await applyLive(filePath, [id]);
    return { ...r, on: await patchesOn(host, file) };
  }
  // quitar: originales de lo escrito en vivo, o de los guardados al arrancar con parches
  const keep = new Map(patchesLib.writesFor(file, nowOn.filter((x) => x !== id)).map((w) => [w.address, w.bytes]));
  const pref = patchPrefs()[titleId];
  const prefOrig = new Map(((pref && pref.orig) || []).map((o) => [o.address, Buffer.from(o.orig, 'hex')]));
  const runNow = await xbdm.running(host).catch(() => null);
  for (const [a, k] of await knownPatchBytes(titleId, runNow && runNow.path)) if (!prefOrig.has(a)) prefOrig.set(a, k.orig);
  let restored = 0; let unknown = 0;
  for (const w of p.writes) {
    const a = liveApplied.find((x) => x.address === w.address);
    if (keep.has(w.address)) { await xbdm.setmem(host, w.address, keep.get(w.address)); restored++; continue; }
    const orig = a ? a.bytes : prefOrig.get(w.address);
    if (!orig || orig.length !== w.bytes.length) { unknown++; continue; }
    if (await xbdm.setmem(host, w.address, orig)) restored++;
    if (a) liveApplied = liveApplied.filter((x) => x !== a);
  }
  if (liveVerify) rememberLive(liveVerify);
  ftp.log(`parches: quitado en vivo «${p.name}» en ${titleId} (${restored} restaurados${unknown ? `, ${unknown} sin original` : ''})`);
  if (unknown && !restored) { const e = new Error('Este parche va dentro de la copia del juego que se abrió con parches: para quitarlo, abre el juego sin parches.'); e.code = 'PATCH_IN_COPY'; throw e; }
  return { restored, unknown, on: await patchesOn(host, file) };
});
handle('patches:savePrefs', ({ titleId, file, ids, auto }) => {
  const tid = String(titleId || '').toUpperCase();
  if (!/^[0-9A-F]{8}$/.test(tid)) throw new Error('TitleID no valido');
  if (!file) { const s = loadSettings(); if (s.patches) delete s.patches[tid]; saveSettings(s); return null; }
  savePatchPrefs(tid, { file, ids: (ids || []).map(Number), auto: !!auto });
  return true;
});
/** Al abrirse un juego con "aplicar siempre", la interfaz llama aqui: se comprueba la version y se aplican. */
handle('patches:auto', async (titleId) => {
  const tid = String(titleId || '').toUpperCase();
  const pref = patchPrefs()[tid];
  if (!pref || !pref.auto) return null;
  // la app ya lo abrio con los parches puestos al arrancar
  const saved = loadSettings().patchLive;
  if (liveApplied.length && saved && saved.titleId === tid) return null;
  liveVerify = null; liveApplied = [];
  // se espera a que el juego termine de cargar el ejecutable
  await new Promise((r) => setTimeout(r, 8000));
  return applyLive(pref.file, pref.ids);
});

/**
 * Copia del .xex con los parches ya escritos, sin cifrar ni comprimir (como xextool), en la misma carpeta: el
 * original no se toca y la copia se abre desde la app o desde el explorador de Aurora.
 */
/**
 * Copia del .xex con los parches ya escritos (sin cifrar ni comprimir), junto al original, que no se toca. Es la
 * forma fiable de jugar con parches en la consola: se abre como un juego normal, sin tocar su memoria (comprobado en
 * Red Dead Redemption con Unlock FPS: 60 FPS estables, cuando escribir en memoria al arrancar lo colgaba).
 */
async function makePatchedCopy(xexPath, filePath, ids, { name = null, allowXbdm = false } = {}) {
  if (!xexPath || xbdm.isPackage(xexPath)) throw new Error('La copia con parches solo se puede hacer con juegos de carpeta (.xex). Para GOD y Arcade usa "Aplicar en el juego".');
  ids = (ids || []).map(Number);
  const x = await xexImage(xexPath, { allowXbdm });
  const file = (await patchFilesFor(x.header.titleId)).find((f) => f.path === filePath);
  if (!file) throw new Error('No se encontro ese archivo de parches');
  if (!file.hashes.includes(x.hash)) { const e = new Error(`Este .xex es otra version (hash ${x.hash}); el archivo de parches es para ${file.hashes.join(', ')}.`); e.code = 'PATCH_HASH'; throw e; }
  const writes = patchesLib.writesFor(file, ids);
  if (!writes.length) throw new Error('Elige al menos un parche');
  const image = Buffer.from(x.image);
  xi.applyToImage(image, x.header.base, writes);
  const out = xi.buildPlainXex(x.buf, x.header, image);
  const dir = xexPath.replace(/\/[^/]+$/, '');
  const fname = patchesLib.copyName(name || xexPath.split('/').pop());
  const dest = `${dir}/${fname}`;
  try { await ftp.upload(dest, out); } catch (e) {
    // sin FTP (dentro de un juego, o recien vuelta a Aurora): se envia por xbdm
    if (e.code !== 'FTP_OFFLINE' || !ftp.target) throw e;
    await xbdm.sendFile(ftp.target.host, xbdm.toConsolePath(dest), out);
  }
  ftp.log(`parches: copia ${dest} (${out.length} bytes) con ${file.patches.filter((p) => ids.includes(p.id)).map((p) => p.name).join(', ')}`);
  // la copia se recuerda: al abrirla, la app sabe que juego, version (hash del original) y parches lleva
  rememberCopy(dest, { orig: xexPath, titleId: x.header.titleId, hash: x.hash, file: filePath, ids,
    writes: writes.map((w) => { const off = w.address - x.header.base; return { address: w.address, orig: Buffer.from(x.image.subarray(off, off + w.bytes.length)).toString('hex'), val: w.bytes.toString('hex') }; }) });
  return { path: dest, name: fname, bytes: out.length, titleId: x.header.titleId, hash: x.hash, writes: writes.length };
}
handle('patches:copy', ({ path: xexPath, file: filePath, ids, name } = {}) => makePatchedCopy(xexPath, filePath, ids, { name }));

return { ftp, loadSettings, saveSettings, handle, send };
}

module.exports = { register };
