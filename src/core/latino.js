'use strict';
/*
 * Español latino en la version de PC de juegos que en consola si lo traen.
 *
 * - Busca los juegos instalados en Steam y los cruza con data/latino.json.
 * - Configura solo lo que se puede configurar (archivos .ini, parametros de inicio).
 * - Instala un paquete de voces que el usuario ya tiene (RAR, ZIP, 7z o carpeta): copia cada archivo a su sitio,
 *   guarda los originales y deja deshacerlo.
 * No descarga voces ni las incluye: son de cada editora.
 */
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const archive = require('./archive');

const CATALOG = require('../../data/latino.json');
const KEEP = '_360c-latino'; // copia de los originales, dentro de la carpeta del juego

const err = (msg, code) => Object.assign(new Error(msg), { code });

/* ---------- Steam ---------- */
/** VDF/ACF de Steam a objeto (claves en minuscula). */
function parseVdf(text) {
  const root = {}; const stack = [root]; let key = null;
  const re = /"((?:[^"\\]|\\.)*)"|([{}])|\/\/[^\n]*/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const top = stack[stack.length - 1];
    if (m[2] === '{') { const o = {}; if (key !== null) top[key] = o; stack.push(o); key = null; }
    else if (m[2] === '}') { if (stack.length > 1) stack.pop(); key = null; }
    else if (m[1] !== undefined) {
      const v = m[1].replace(/\\(.)/g, '$1');
      if (key === null) key = v.toLowerCase(); else { top[key] = v; key = null; }
    }
  }
  return root;
}

function regSteam() {
  return new Promise((resolve) => {
    if (process.env.COMPANION_STEAM_DIR) { resolve(process.env.COMPANION_STEAM_DIR); return; } // pruebas
    if (process.platform !== 'win32') { resolve(null); return; }
    execFile('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { windowsHide: true }, (e, out) => {
      const m = !e && /SteamPath\s+REG_SZ\s+(.+)/i.exec(out);
      resolve(m ? path.normalize(m[1].trim()) : null);
    });
  });
}

async function steamGames(steamDir) {
  const root = steamDir || await regSteam();
  if (!root) return [];
  const libs = new Set([root]);
  try {
    const v = parseVdf(await fsp.readFile(path.join(root, 'steamapps', 'libraryfolders.vdf'), 'utf8'));
    for (const l of Object.values(v.libraryfolders || {})) if (l && l.path) libs.add(path.normalize(l.path));
  } catch (_) { /* solo la carpeta principal */ }
  const out = new Map();
  for (const lib of libs) {
    const dir = path.join(lib, 'steamapps');
    let names = []; try { names = await fsp.readdir(dir); } catch (_) { continue; } // disco no conectado
    for (const n of names.filter((x) => /^appmanifest_\d+\.acf$/i.test(x))) {
      try {
        const a = parseVdf(await fsp.readFile(path.join(dir, n), 'utf8')).appstate || {};
        const g = path.join(dir, 'common', a.installdir || '');
        if (!a.installdir || !fs.existsSync(g)) continue;
        out.set(Number(a.appid), { appid: Number(a.appid), name: a.name, dir: g, language: ((a.userconfig || {}).language || '').toLowerCase() });
      } catch (_) { /* manifiesto a medias */ }
    }
  }
  return [...out.values()];
}

/* ---------- Catalogo ---------- */
const inside = (dir, rel) => {
  const p = path.resolve(dir, rel);
  if (p !== path.resolve(dir) && !p.startsWith(path.resolve(dir) + path.sep)) throw err('Ruta fuera del juego', 'BAD_PATH');
  return p;
};

async function iniState(entry, dir) {
  let found = 0; let ok = 0;
  for (const i of (entry.auto && entry.auto.ini) || []) {
    let t; try { t = await fsp.readFile(inside(dir, i.file), 'latin1'); } catch (_) { continue; }
    const m = new RegExp(`^${i.key}[ \\t]*=[ \\t]*([^\\r\\n]*)`, 'im').exec(t);
    if (!m) continue;
    found++; if (m[1].trim().toLowerCase() === i.value.toLowerCase()) ok++;
  }
  return { found, ok };
}

async function status(entry, game) {
  const s = { id: entry.id, dir: game.dir, appid: game.appid, language: game.language, langOk: !entry.steamLang || game.language === entry.steamLang };
  if (entry.auto && entry.auto.ini) { const i = await iniState(entry, game.dir); s.ini = i; s.configured = i.found > 0 && i.ok === i.found; }
  try { const m = JSON.parse(await fsp.readFile(path.join(game.dir, KEEP, 'manifiesto.json'), 'utf8')); s.pack = { files: m.files.length, date: m.date, source: m.source }; } catch (_) { s.pack = null; }
  return s;
}

/** Todo el catalogo, con el estado de los juegos que estan instalados. */
async function list({ steamDir } = {}) {
  const games = await steamGames(steamDir);
  const out = [];
  for (const e of CATALOG.games) {
    const g = games.find((x) => e.appids.includes(x.appid));
    out.push({ ...e, installed: g ? await status(e, g) : null });
  }
  return { games: out, steam: games.length > 0, updated: CATALOG.updated };
}

async function target(id, steamDir) {
  const entry = CATALOG.games.find((e) => e.id === id);
  if (!entry) throw err('Ese juego no está en la lista', 'NOT_FOUND');
  const game = (await steamGames(steamDir)).find((x) => entry.appids.includes(x.appid));
  if (!game) throw err(`${entry.name} no está instalado en Steam`, 'NOT_INSTALLED');
  return { entry, game };
}

/* ---------- Manifiesto (que se cambio y donde esta el original) ---------- */
const mfPath = (dir) => path.join(dir, KEEP, 'manifiesto.json');
function readMf(dir) { try { return JSON.parse(fs.readFileSync(mfPath(dir), 'utf8')); } catch (_) { return { date: null, source: null, files: [] }; } }
function writeMf(dir, m) { fs.mkdirSync(path.join(dir, KEEP), { recursive: true }); const t = `${mfPath(dir)}.tmp`; fs.writeFileSync(t, JSON.stringify(m, null, 2)); fs.renameSync(t, mfPath(dir)); }

function friendly(e) {
  if (e && (e.code === 'EBUSY' || e.code === 'EPERM' || e.code === 'EACCES')) return err('Windows no deja cambiar los archivos: cierra el juego y vuelve a intentarlo.', 'BUSY');
  if (e && e.code === 'ENOSPC') return err('No queda espacio en el disco del juego.', 'NO_SPACE');
  return e;
}

/** Aparta el original (una sola vez) y pone el nuevo en su sitio. */
async function replaceFile(dir, rel, from, mf, { move = false } = {}) {
  const dst = inside(dir, rel); const keep = inside(dir, path.join(KEEP, 'originales', rel));
  const known = mf.files.find((f) => f.rel === rel);
  if (!known) {
    const had = fs.existsSync(dst);
    if (had) { await fsp.mkdir(path.dirname(keep), { recursive: true }); await fsp.rename(dst, keep); }
    mf.files.push({ rel, had }); writeMf(dir, mf); // anotado antes de copiar: si algo falla, se puede deshacer
  } else if (fs.existsSync(dst)) await fsp.unlink(dst);
  await fsp.mkdir(path.dirname(dst), { recursive: true });
  if (move) { try { await fsp.rename(from, dst); return; } catch (e) { if (e.code !== 'EXDEV') throw e; } }
  await fsp.copyFile(from, dst);
}

/* ---------- Configuracion automatica ---------- */
async function configure(id, { steamDir } = {}) {
  const { entry, game } = await target(id, steamDir);
  const list2 = (entry.auto && entry.auto.ini) || [];
  if (!list2.length) throw err('Este juego no se configura con archivos', 'NO_AUTO');
  const mf = readMf(game.dir); let changed = 0; let found = 0;
  try {
    for (const i of list2) {
      const p = inside(game.dir, i.file);
      let t; try { t = await fsp.readFile(p, 'latin1'); } catch (_) { continue; }
      const re = new RegExp(`^(${i.key}[ \\t]*=[ \\t]*)([^\\r\\n]*)`, 'gim');
      if (!re.test(t)) continue;
      found++; re.lastIndex = 0;
      const n = t.replace(re, (_, a) => a + i.value);
      if (n === t) continue;
      const tmp = path.join(game.dir, KEEP, 'nuevo.tmp');
      await fsp.mkdir(path.dirname(tmp), { recursive: true });
      await fsp.writeFile(tmp, n, 'latin1');
      await replaceFile(game.dir, i.file, tmp, mf, { move: true });
      changed++;
    }
  } catch (e) { throw friendly(e); }
  if (!found) throw err('No encontré el archivo de idioma del juego. Ábrelo una vez y vuelve a intentarlo.', 'NO_INI');
  if (changed) { mf.date = new Date().toISOString(); writeMf(game.dir, mf); }
  return { changed, status: await status(entry, game) };
}

/* ---------- Paquete de voces que aporta el usuario ---------- */
async function walk(dir, out = [], depth = 0) {
  if (depth > 8) return out;
  for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) await walk(p, out, depth + 1); else if (e.isFile()) out.push({ path: p, size: (await fsp.stat(p)).size });
  }
  return out;
}

/** Que archivo del paquete va a que ruta del juego. Solo cuentan los que encajan con las reglas del catalogo. */
function mapFiles(entry, names) {
  const out = [];
  for (const n of names) {
    const base = String(n).replace(/\\/g, '/').split('/').pop();
    for (const r of entry.pack.rules) if (new RegExp(r.match, 'i').test(base)) { out.push({ from: n, rel: path.join(r.to, base) }); break; }
  }
  return out;
}

const tar = (args) => new Promise((resolve, reject) => {
  execFile(process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar', args, { windowsHide: true, maxBuffer: 64 * 1048576 }, (e, out, se) => {
    if (!e) { resolve(out); return; }
    reject(/passphrase|password|encrypt/i.test(se) ? err('El archivo tiene contraseña. Extráelo tú y elige la carpeta.', 'NEEDS_EXTRACT') : err(`No se pudo abrir el archivo: ${String(se || e.message).split('\n')[0]}`, 'BAD_ARCHIVE'));
  });
});

let job = null;
async function installPack(id, source, { steamDir, password, onProgress = () => {} } = {}) {
  if (job) throw err('Ya hay una instalación en marcha', 'BUSY_JOB');
  job = {};
  let tmp = null;
  try {
    const { entry, game } = await target(id, steamDir);
    if (!entry.pack) throw err('Este juego no usa un paquete de voces', 'NO_PACK');
    const st = await fsp.stat(source);
    let files; let move = false;
    if (st.isDirectory()) {
      files = await walk(source);
    } else {
      // se extrae en el mismo disco del juego: luego solo hay que mover
      const free = await fsp.statfs(game.dir).then((s) => s.bavail * s.bsize, () => null);
      let need = st.size;
      tmp = path.join(game.dir, KEEP, 'extraer'); await fsp.rm(tmp, { recursive: true, force: true });
      if (/\.rar$|\.r\d\d$/i.test(source)) {
        const l = await archive.list(source, { password }); need = l.entries.reduce((a, e) => a + (e.size || 0), 0);
        if (!mapFiles(entry, l.entries.filter((e) => !e.dir).map((e) => e.name)).length) throw err(`Ese archivo no trae voces de ${entry.name}.`, 'NO_MATCH');
        if (free !== null && free < need * 1.02) throw err(`Faltan ${Math.ceil((need - free) / 1073741824 * 10) / 10} GB libres en el disco del juego.`, 'NO_SPACE');
        await archive.extract(source, tmp, { password, total: need, onProgress: (p) => onProgress({ step: 'extract', done: p.done, total: need }) });
      } else if (/\.(zip|7z)$/i.test(source)) {
        const names = (await tar(['-tf', source])).split(/\r?\n/).filter(Boolean);
        if (!mapFiles(entry, names).length) throw err(`Ese archivo no trae voces de ${entry.name}.`, 'NO_MATCH');
        if (free !== null && free < need * 1.5) throw err('Falta espacio libre en el disco del juego.', 'NO_SPACE');
        await fsp.mkdir(tmp, { recursive: true }); onProgress({ step: 'extract', done: 0, total: 0 });
        await tar(['-xf', source, '-C', tmp]);
      } else throw err('Elige un RAR, ZIP, 7z o la carpeta ya extraída.', 'BAD_KIND');
      files = await walk(tmp); move = true;
    }
    const plan = mapFiles(entry, files.map((f) => f.path));
    if (!plan.length) throw err(`Ahí no hay voces de ${entry.name}.`, 'NO_MATCH');
    // las voces latinas reemplazan a las españolas: si no estan, el juego no las busca
    const missing = entry.pack.replaces ? plan.filter((p) => !fs.existsSync(inside(game.dir, p.rel))) : [];
    if (missing.length === plan.length) throw err(`Primero pon ${entry.name} en Español - España en Steam y deja que descargue ese idioma.`, 'NEEDS_BASE');
    const use = plan.filter((p) => !missing.includes(p));
    if (!move) {
      const total = use.reduce((a, p) => a + files.find((f) => f.path === p.from).size, 0);
      const free = await fsp.statfs(game.dir).then((s) => s.bavail * s.bsize, () => null);
      if (free !== null && free < total * 1.02) throw err('Falta espacio libre en el disco del juego.', 'NO_SPACE');
    }
    const mf = readMf(game.dir); mf.source = path.basename(source); let n = 0;
    for (const p of use) { onProgress({ step: 'copy', done: n, total: use.length, file: path.basename(p.rel) }); await replaceFile(game.dir, p.rel, p.from, mf, { move }); n++; }
    mf.date = new Date().toISOString(); writeMf(game.dir, mf);
    onProgress({ step: 'done', done: n, total: n });
    return { installed: n, skipped: missing.map((p) => path.basename(p.rel)), status: await status(entry, game) };
  } catch (e) { throw friendly(e); } finally {
    job = null;
    if (tmp) await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
}

/** Devuelve los archivos originales. */
async function undo(id, { steamDir } = {}) {
  const { entry, game } = await target(id, steamDir);
  const mf = readMf(game.dir);
  if (!mf.files.length) throw err('No hay nada que deshacer', 'NOTHING');
  try {
    while (mf.files.length) {
      const f = mf.files[mf.files.length - 1];
      const dst = inside(game.dir, f.rel); const keep = inside(game.dir, path.join(KEEP, 'originales', f.rel));
      if (!f.had) await fsp.rm(dst, { force: true });
      else if (fs.existsSync(keep)) { await fsp.rm(dst, { force: true }); await fsp.rename(keep, dst); }
      mf.files.pop(); writeMf(game.dir, mf);
    }
    await fsp.rm(path.join(game.dir, KEEP), { recursive: true, force: true });
  } catch (e) { throw friendly(e); }
  return { status: await status(entry, game) };
}

/** Abre el juego desde Steam con los parametros que activan el latino. Solo parametros del catalogo. */
async function launch(id, { steamDir, spawn = require('node:child_process').spawn } = {}) {
  const { entry, game } = await target(id, steamDir);
  const exe = path.join(steamDir || await regSteam(), 'steam.exe');
  const args = ['-applaunch', String(game.appid), ...(entry.args || [])];
  spawn(exe, args, { detached: true, stdio: 'ignore' }).unref();
  return { args };
}

module.exports = { launch, parseVdf, steamGames, regSteam, list, configure, installPack, undo, mapFiles, CATALOG };
