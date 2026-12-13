'use strict';
/*
 * Todo lo que es especifico de Blue360 en la consola: estado de la instalacion, mapa de memoria de los plugins,
 * instalacion con respaldo, registros y fuentes de descarga (Releases de GitHub).
 */
const https = require('node:https');
const crypto = require('node:crypto');
const posix = require('node:path').posix;
const ini = require('./launchini');
const { parseXex, findOverlaps, HEAD_BYTES } = require('./xex');

/** Donde busca DashLaunch su launch.ini: primero las memorias USB y despues el disco (igual que el Manager). */
const INI_CANDIDATES = ['/Usb0/launch.ini', '/Usb1/launch.ini', '/Usb2/launch.ini', '/Hdd1/launch.ini'];
const PLUGIN_TARGET = '/Hdd1/bt360.xex';
const PLUGIN_INI_PATH = 'Hdd:\\bt360.xex';
const APP_DIR = '/Hdd1/Apps/Blue360';
const APP_TARGET = `${APP_DIR}/default.xex`;
const LOG_DIRS = ['/Hdd1'];
const LOG_PATTERNS = [/^bt360.*\.(log|txt)$/i, /^blue360.*\.(log|txt)$/i];

const SOURCES = [
  { id: 'oficial', repo: 'sebastian09781/Blue360', name: 'Blue360 oficial', author: 'sebastian09781',
    note: 'Compilado con el XDK por su autor y probado en consolas reales.' },
  { id: 'ultimate', repo: 'RFC12/Blue360-Ultimate', name: 'Blue360 Ultimate', author: 'RFC12',
    note: 'Tu fork. Aparece aqui cuando publiques un Release con bt360.xex y default.xex.' },
];

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function stamp() {
  return new Date().toISOString().replace(/[:T]/g, '-').replace(/\..+$/, '');
}

/** Lee todos los launch.ini que existan. El primero de la lista es el que usa DashLaunch. */
async function readLaunchInis(ftp) {
  const out = [];
  for (const p of INI_CANDIDATES) {
    const st = await ftp.stat(p);
    if (st && !st.isDir) out.push({ path: st.path, text: await ftp.readText(st.path), size: st.size });
  }
  return out;
}

/** Plugins del launch.ini activo con su cabecera XEX y los solapes de memoria. */
async function inspectPlugins(ftp) {
  const inis = await readLaunchInis(ftp);
  const active = inis[0] || null;
  const plugins = active ? ini.listPlugins(active.text) : [];
  for (const p of plugins) {
    p.ftpPath = ini.toFtpPath(p.path);
    p.exists = false;
    if (!p.ftpPath) { p.error = 'Ruta no accesible por FTP'; continue; }
    const st = await ftp.stat(p.ftpPath);
    if (!st) { p.error = 'El archivo no existe en la consola'; continue; }
    p.exists = true;
    p.size = st.size;
    try {
      let head = await ftp.download(st.path, HEAD_BYTES);
      let x = parseXex(head);
      if (x.headerBytesNeeded > head.length && x.headerBytesNeeded < 1024 * 1024) {
        head = await ftp.download(st.path, x.headerBytesNeeded + 16);
        x = parseXex(head);
      }
      Object.assign(p, { base: x.base, end: x.end, imageSize: x.imageSize, isDll: x.isDll, flags: x.flags, originalName: x.originalName });
    } catch (err) {
      p.error = err.message;
    }
  }
  const loaded = plugins.filter((p) => p.enabled && p.base !== undefined && p.base !== null);
  const overlaps = findOverlaps(loaded.map((p) => ({ id: p.line, base: p.base, end: p.end })));
  return { inis: inis.map(({ path, size }) => ({ path, size })), activeIni: active ? active.path : null, iniText: active ? active.text : null, plugins, overlaps };
}

async function status(ftp) {
  const [plugin, app] = [await ftp.stat(PLUGIN_TARGET), await ftp.stat(APP_TARGET)];
  const inis = await readLaunchInis(ftp);
  const activeText = inis[0] ? inis[0].text : '';
  const lines = ini.listPlugins(activeText);
  const ours = lines.find((p) => p.isBlue360);
  return {
    plugin: plugin ? { size: plugin.size } : null,
    app: app ? { size: app.size } : null,
    iniPath: inis[0] ? inis[0].path : null,
    inLaunchIni: ours ? (ours.enabled ? 'activo' : 'desactivado') : 'no',
    conflicts: lines.filter((p) => p.enabled && p.isConflict).map((p) => p.path),
    logs: (await findLogs(ftp)).length,
  };
}

async function findLogs(ftp) {
  const out = [];
  for (const dir of LOG_DIRS) {
    let items = [];
    try { items = await ftp.list(dir); } catch (_) { continue; }
    for (const i of items) {
      if (!i.isDir && LOG_PATTERNS.some((re) => re.test(i.name))) out.push(i);
    }
  }
  return out.sort((a, b) => String(b.modified).localeCompare(String(a.modified)));
}

/**
 * Instala Blue360. files: { plugin: Buffer, app?: Buffer }. backup(name, buf) guarda copias en el PC.
 * Pasos, en este orden para que un corte nunca deje launch.ini apuntando a un archivo que no existe:
 *  1. respaldar en el PC lo que se va a sustituir; 2. subir el plugin a un .new y comprobar tamano;
 *  3. sustituir el plugin; 4. subir la app; 5. actualizar cada launch.ini (con copia launch.ini.bak en la consola).
 */
async function install(ftp, files, { backup, onStep = () => {} } = {}) {
  if (!files.plugin) throw new Error('Falta bt360.xex');
  parseXex(files.plugin.subarray(0, HEAD_BYTES)); // que de verdad sea un XEX
  if (files.app) parseXex(files.app.subarray(0, HEAD_BYTES));
  const report = { backedUp: [], wrote: [], inis: [] };

  onStep('backup');
  const inis = await readLaunchInis(ftp);
  for (const target of [PLUGIN_TARGET, APP_TARGET]) {
    const st = await ftp.stat(target);
    if (st && !st.isDir) {
      const buf = await ftp.download(st.path);
      await backup(posix.basename(posix.dirname(target)) + '_' + posix.basename(target), buf, st.path);
      report.backedUp.push(target);
    }
  }
  for (const i of inis) {
    await backup(i.path.replace(/^\//, '').replace(/\//g, '_'), Buffer.from(i.text, 'latin1'), i.path);
  }

  onStep('plugin');
  await putVerified(ftp, PLUGIN_TARGET, files.plugin);
  report.wrote.push(PLUGIN_TARGET);

  if (files.app) {
    onStep('app');
    await ftp.mkdir(APP_DIR);
    await putVerified(ftp, APP_TARGET, files.app);
    report.wrote.push(APP_TARGET);
  }

  onStep('launchini');
  const targets = inis.length ? inis : [{ path: '/Hdd1/launch.ini', text: '' }];
  // primero se calculan todos: si alguno no tiene ranura, no se escribe ninguno
  const patched = targets.map((i) => ({ ...i, result: ini.patchForBlue360(i.text, PLUGIN_INI_PATH) }));
  for (const p of patched) {
    if (!p.result.changed) { report.inis.push({ path: p.path, changed: false }); continue; }
    if (p.text) await ftp.upload(p.path + '.bak', Buffer.from(p.text, 'latin1'));
    await ftp.upload(p.path, Buffer.from(p.result.text, 'latin1'));
    report.inis.push({ path: p.path, changed: true, slot: p.result.slot, disabled: p.result.disabled });
  }

  onStep('verify');
  const check = await ftp.stat(PLUGIN_TARGET);
  if (!check || check.size !== files.plugin.length) throw new Error('El plugin no quedo bien copiado en la consola');
  onStep('done');
  return report;
}

/** Sube a archivo.new, comprueba el tamano y despues sustituye (el original queda como .old hasta el final). */
async function putVerified(ftp, target, buf) {
  const tmp = `${target}.new`;
  const old = `${target}.old`;
  await ftp.upload(tmp, buf);
  const st = await ftp.stat(tmp);
  if (!st || st.size !== buf.length) throw new Error(`La copia de ${posix.basename(target)} llego incompleta (${st ? st.size : 0} de ${buf.length} bytes)`);
  const existing = await ftp.stat(target);
  if (existing) {
    if (await ftp.stat(old)) await ftp.remove(old);
    await ftp.rename(target, old);
  }
  await ftp.rename(tmp, target);
  if (existing) await ftp.remove(old);
}

/** Cambia una linea de plugin en el launch.ini activo (con respaldo local y launch.ini.bak). */
async function setPluginEnabled(ftp, iniPath, line, enabled, { backup }) {
  const text = await ftp.readText(iniPath);
  const next = ini.setPluginEnabled(text, line, enabled);
  if (next === text) return false;
  await backup(iniPath.replace(/^\//, '').replace(/\//g, '_'), Buffer.from(text, 'latin1'), iniPath);
  await ftp.upload(iniPath + '.bak', Buffer.from(text, 'latin1'));
  await ftp.upload(iniPath, Buffer.from(next, 'latin1'));
  return true;
}

/* ---------------- GitHub Releases ---------------- */

function getJson(url) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'Blue360-Companion', Accept: 'application/vnd.github+json' } }, (res) => {
      let body = '';
      res.on('data', (d) => { body += d; });
      res.on('end', () => {
        if (res.statusCode === 404) return resolve(null);
        if (res.statusCode === 403 || res.statusCode === 429) return reject(new Error('limite de consultas de GitHub'));
        if (res.statusCode !== 200) return reject(new Error(`codigo ${res.statusCode}`));
        try { resolve(JSON.parse(body)); } catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
}

function getBuffer(url, onProgress, redirects = 5) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'Blue360-Companion', Accept: 'application/octet-stream' } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects > 0) {
        res.resume();
        return resolve(getBuffer(res.headers.location, onProgress, redirects - 1));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`Descarga fallida (${res.statusCode})`)); }
      const total = Number(res.headers['content-length'] || 0);
      const chunks = [];
      let got = 0;
      res.on('data', (d) => { chunks.push(d); got += d.length; if (onProgress && total) onProgress(got / total); });
      res.on('end', () => resolve(Buffer.concat(chunks)));
    }).on('error', reject);
  });
}

/** true si la URL existe (sigue redirecciones). */
function headOk(url, redirects = 5) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, { method: 'HEAD', headers: { 'User-Agent': 'Blue360-Companion' } }, (res) => {
      res.resume();
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects > 0) return resolve(headOk(res.headers.location, redirects - 1));
      resolve(res.statusCode === 200);
    });
    req.on('error', reject);
    req.setTimeout(8000, () => req.destroy(new Error('timeout')));
    req.end();
  });
}

/** Ultimo Release (incluye pre-releases) de cada fuente con sus .xex. */
async function releases() {
  const out = [];
  for (const s of SOURCES) {
    try {
      const list = await getJson(`https://api.github.com/repos/${s.repo}/releases?per_page=5`);
      const rel = (list || []).find((r) => !r.draft && r.assets.some((a) => a.name.toLowerCase() === 'bt360.xex'));
      if (!rel) { out.push({ ...s, available: false }); continue; }
      const asset = (n) => rel.assets.find((a) => a.name.toLowerCase() === n);
      out.push({
        ...s, available: true, tag: rel.tag_name, title: rel.name, prerelease: rel.prerelease,
        published: rel.published_at, notes: rel.body || '', url: rel.html_url,
        plugin: asset('bt360.xex') && { url: asset('bt360.xex').browser_download_url, size: asset('bt360.xex').size },
        app: asset('default.xex') && { url: asset('default.xex').browser_download_url, size: asset('default.xex').size },
      });
    } catch (err) {
      // Sin API (limite de 60 consultas por hora o red filtrada): enlaces fijos del ultimo Release
      const latest = `https://github.com/${s.repo}/releases/latest/download`;
      const ok = await headOk(`${latest}/bt360.xex`).catch(() => false);
      if (ok) {
        out.push({ ...s, available: true, tag: 'latest', title: 'Ultimo Release', prerelease: false, notes: '', url: `https://github.com/${s.repo}/releases/latest`,
          plugin: { url: `${latest}/bt360.xex`, size: null }, app: { url: `${latest}/default.xex`, size: null }, viaFallback: true });
      } else {
        out.push({ ...s, available: false, error: `GitHub no respondio (${err.message}). Revisa la conexion o prueba en unos minutos.` });
      }
    }
  }
  return out;
}

async function downloadRelease(rel, onProgress) {
  const plugin = await getBuffer(rel.plugin.url, (f) => onProgress && onProgress(rel.app ? f * 0.15 : f));
  let app = null;
  if (rel.app) {
    try { app = await getBuffer(rel.app.url, (f) => onProgress && onProgress(0.15 + f * 0.85)); } catch (err) { if (!rel.viaFallback) throw err; }
  }
  return { plugin, app };
}

module.exports = {
  INI_CANDIDATES, PLUGIN_TARGET, APP_TARGET, SOURCES,
  readLaunchInis, inspectPlugins, status, findLogs, install, setPluginEnabled, releases, downloadRelease, sha256, stamp,
};
