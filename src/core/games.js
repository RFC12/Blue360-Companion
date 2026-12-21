'use strict';
/*
 * Biblioteca de juegos de la consola.
 *
 * Busca en las rutas habituales (y en las que elija el usuario):
 *   - carpetas con default.xex (juegos extraidos y homebrew), hasta 3 niveles por debajo de la ruta
 *   - Content/0000000000000000/<TitleID>/<tipo>/ (GOD, Arcade, juegos instalados, Xbox original)
 * De cada juego lee solo la cabecera (unos KB): TitleID del XEX, o nombre y miniatura del paquete STFS.
 * Los nombres y portadas que faltan se piden a XboxUnity por TitleID y se guardan en el PC.
 */
const fs = require('node:fs/promises');
const path = require('node:path');
const posix = path.posix;
const { parseXex } = require('./xex');
const { parseStfs, HEADER_BYTES } = require('./stfs');
const { getBuffer, getJson } = require('./net');

const GAME_TYPES = { '00007000': 'god', '000D0000': 'xbla', '00004000': 'installed', '00005000': 'xbox-classic', '00080000': 'demo' };
const DRIVES = ['Hdd1', 'Usb0', 'Usb1', 'Usb2', 'HddX', 'UsbMu0', 'Mu0'];
const XEX_HEAD = 16384;

/**
 * Rutas predeterminadas: cada disco entero (Hdd1, Usb0...). El escaneo recorre todo el disco buscando juegos,
 * sin depender de que esten en Games o Content: hay quien los guarda en carpetas propias (packs, "XPLAY 500"...).
 */
async function defaultRoots(ftp) {
  let drives = [];
  try { drives = (await ftp.list('/')).filter((i) => i.isDir).map((i) => i.name); } catch (_) { drives = ['Hdd1']; }
  return DRIVES.map((d) => drives.find((x) => x.toLowerCase() === d.toLowerCase())).filter(Boolean).map((d) => `/${d}`);
}

const isTid = (n) => /^[0-9A-F]{8}$/i.test(n);
const isProfileRoot = (n) => /^[0-9A-F]{16}$/i.test(n);
const isGodName = (n) => /^[0-9A-F]{16,42}$/i.test(n);
// Carpetas que nunca tienen juegos y pueden tener miles de archivos
const SKIP = /^(\$?\$systemupdate|\$\$ystemupdate|cache\d*|compatibility|mindex|gamedata|screenshots|downloads|backgrounds|skins|layouts|databases|\..*)$/i;
const MAX_DEPTH = 6;

/**
 * Recorre las rutas y emite cada juego en cuanto lo encuentra.
 * cache: Map ruta -> datos ya leidos (se reutilizan si el tamano no cambio).
 */
async function scan(ftp, roots, { cache = new Map(), onItem, onStatus, cancelled = () => false } = {}) {
  const items = [];
  const seen = new Set();
  const visited = new Set();
  const emit = (it) => {
    if (seen.has(it.path.toLowerCase())) return;
    seen.add(it.path.toLowerCase());
    items.push(it);
    if (onItem) onItem(it);
  };
  const ctx = { cache, emit, onStatus, cancelled, visited, failed: [] };
  for (const root of roots) {
    if (cancelled()) break;
    await walk(ftp, root, 0, ctx);
  }
  // carpetas que no se pudieron leer (la consola tardo, abriste un juego...): quien guarda conserva lo que habia
  items.failed = ctx.failed;
  return items;
}

/** Listar con un reintento: un fallo suelto no puede hacer desaparecer una carpeta entera de juegos. */
async function listRetry(ftp, dir) {
  try { return await ftp.list(dir); } catch (e) {
    await new Promise((r) => setTimeout(r, 700));
    return ftp.list(dir);
  }
}

async function walk(ftp, dir, depth, ctx) {
  const key = dir.toLowerCase();
  if (ctx.cancelled() || ctx.visited.has(key)) return;
  ctx.visited.add(key);
  if (ctx.onStatus) ctx.onStatus(dir);
  let list = [];
  try { list = await listRetry(ftp, dir); } catch (_) { ctx.failed.push(dir); return; }
  const names = new Set(list.map((i) => i.name.toLowerCase()));

  // 1) Juego o app extraida: no se mira dentro
  const xex = list.find((i) => !i.isDir && i.name.toLowerCase() === 'default.xex');
  if (xex) { await xexItem(ftp, dir, xex, ctx); return; }
  // Paneles (Aurora, FSD...): se anotan como app y no se recorren (tienen miles de archivos)
  const dash = list.find((i) => !i.isDir && /^(aurora|fsd|freestyle|default_fsd)\.xex$/i.test(i.name));
  if (dash) { await xexItem(ftp, dir, dash, ctx); return; }

  // 2) Paquetes GOD/STFS sueltos: archivo con nombre hexadecimal y su carpeta .data al lado
  for (const f of list) {
    if (!f.isDir && isGodName(f.name) && names.has(`${f.name.toLowerCase()}.data`)) {
      await stfsItem(ftp, dir, f, null, ctx);
    }
  }

  for (const sub of list.filter((i) => i.isDir)) {
    if (ctx.cancelled()) return;
    if (SKIP.test(sub.name) || /\.data$/i.test(sub.name)) continue;
    if (isProfileRoot(sub.name)) {
      // Solo la carpeta comun de todos los perfiles tiene juegos; las de cada perfil son partidas guardadas
      if (/^0{16}$/.test(sub.name)) await contentRoot(ftp, sub.path, ctx);
      continue;
    }
    // Una carpeta con nombre de 8 cifras hexadecimales suele ser un TitleID, pero no siempre: un juego extraido
    // dentro de "00007000" (Aurora lo muestra con ese nombre) o un GOD suelto. Si no tiene tipos de contenido,
    // se recorre como cualquier otra carpeta.
    if (isTid(sub.name)) {
      if (await titleDir(ftp, sub.path, sub.name.toUpperCase(), ctx)) continue;
      ctx.visited.delete(sub.path.toLowerCase());
    }
    if (depth + 1 <= MAX_DEPTH) await walk(ftp, sub.path, depth + 1, ctx);
  }
}

async function contentRoot(ftp, dir, ctx) {
  if (ctx.visited.has(dir.toLowerCase())) return;
  ctx.visited.add(dir.toLowerCase());
  let tids = [];
  try { tids = (await ftp.list(dir)).filter((i) => i.isDir && isTid(i.name)); } catch (_) { return; }
  for (const t of tids) {
    if (ctx.cancelled()) return;
    await titleDir(ftp, t.path, t.name.toUpperCase(), ctx);
  }
}

/** <TitleID>/<tipo>/<paquete>: emite los tipos que son juegos. */
async function titleDir(ftp, dir, tid, ctx) {
  if (ctx.visited.has(dir.toLowerCase())) return true;
  ctx.visited.add(dir.toLowerCase());
  if (ctx.onStatus) ctx.onStatus(dir);
  let types = [];
  let all = [];
  try { all = await listRetry(ftp, dir); } catch (_) { ctx.failed.push(dir); return true; }
  types = all.filter((i) => i.isDir && GAME_TYPES[i.name.toUpperCase()]);
  // sin tipos de contenido y con un default.xex u otras carpetas: no es un TitleID de verdad
  if (!types.length && all.some((i) => !i.isDir && /\.xex$/i.test(i.name) || (i.isDir && !/^[0-9A-F]{8}$/i.test(i.name)))) return false;
  if (!types.length && all.some((i) => !i.isDir && isGodName(i.name) && all.some((d) => d.isDir && d.name.toLowerCase() === `${i.name.toLowerCase()}.data`))) return false;
  for (const ty of types) {
    let files = [];
    try { files = (await ftp.list(ty.path)).filter((i) => !i.isDir && !/\.part$/i.test(i.name)); } catch (_) { continue; }
    for (const f of files) await stfsItem(ftp, ty.path, f, { tid, kind: GAME_TYPES[ty.name.toUpperCase()] }, ctx);
  }
  return true;
}

async function stfsItem(ftp, dir, f, hint, ctx) {
  if (ctx.onStatus) ctx.onStatus(f.path);
  const base = { path: f.path, dir, kind: hint ? hint.kind : 'god', titleId: hint ? hint.tid : null, size: f.size, name: null };
  const cached = ctx.cache.get(f.path);
  if (cached && cached.size === f.size) { ctx.emit({ ...base, ...cached }); return; }
  try {
    // pequeno: entero, sin cortar la conexion
    const info = parseStfs(await ftp.download(f.path, f.size && f.size <= 262144 ? Infinity : HEADER_BYTES));
    const kind = hint ? hint.kind : (GAME_TYPES[info.contentTypeHex] || null);
    if (!kind) return; // TU, DLC, temas... no son juegos
    const it = { ...base, kind, titleId: info.titleIdHex, name: info.displayName || info.titleName || null, hasThumb: !!(info.titleThumbnail || info.thumbnail) };
    it._thumb = info.titleThumbnail || info.thumbnail || null;
    ctx.emit(it);
  } catch (_) {
    if (hint) ctx.emit(base);
  }
}

async function xexItem(ftp, dir, xex, ctx) {
  if (ctx.onStatus) ctx.onStatus(xex.path);
  const base = { path: xex.path, dir, kind: 'xex', titleId: null, size: xex.size, name: posix.basename(dir) };
  const cached = ctx.cache.get(xex.path);
  if (cached && cached.size === xex.size) { ctx.emit({ ...base, ...cached }); return; }
  try {
    let head = await ftp.download(xex.path, XEX_HEAD);
    let x = parseXex(head);
    if (x.headerBytesNeeded > head.length && x.headerBytesNeeded < 1024 * 1024) {
      head = await ftp.download(xex.path, x.headerBytesNeeded + 16);
      x = parseXex(head);
    }
    ctx.emit({ ...base, titleId: x.titleIdHex, version: x.exec ? x.exec.version : null, disc: x.exec && x.exec.discCount > 1 ? `${x.exec.discNumber}/${x.exec.discCount}` : null });
  } catch (_) {
    ctx.emit(base);
  }
}

/* ---------------- Nombres y portadas (XboxUnity) ---------------- */

class Art {
  constructor(dir) {
    this.dir = dir;
    this.titlesFile = path.join(dir, 'titulos.json');
    this.titles = null;
    this.pending = new Map();
  }

  async _loadTitles() {
    if (this.titles) return;
    try { this.titles = JSON.parse(await fs.readFile(this.titlesFile, 'utf8')); } catch (_) { this.titles = {}; }
  }

  async _saveTitles() {
    await fs.mkdir(this.dir, { recursive: true });
    await fs.writeFile(this.titlesFile, JSON.stringify(this.titles));
  }

  /** Nombre oficial por TitleID (null si XboxUnity no lo conoce o no hay red). */
  async titleName(tid) {
    if (!tid) return null;
    await this._loadTitles();
    if (this.titles[tid] !== undefined) return this.titles[tid];
    try {
      const r = await getJson(`https://xboxunity.net/Resources/Lib/TitleList.php?page=0&count=1&search=${tid}&sort=3&direction=1&category=0&filter=0`, { timeout: 8000 });
      const hit = (r.Items || []).find((i) => String(i.TitleID).toUpperCase() === tid);
      this.titles[tid] = hit ? hit.Name : null;
      await this._saveTitles();
    } catch (_) {
      return null; // sin red: no se guarda, se reintenta otro dia
    }
    return this.titles[tid];
  }

  file(tid, kind) { return path.join(this.dir, `${tid}_${kind}`); }

  async _cached(f) {
    try { return await fs.readFile(f); } catch (_) { return null; }
  }

  /** Guarda la miniatura sacada del paquete STFS. */
  async putIcon(tid, png) {
    if (!tid || !png) return;
    await fs.mkdir(this.dir, { recursive: true });
    await fs.writeFile(this.file(tid, 'icon.png'), png);
  }

  /** {icon, cover} como data: URL. Descarga lo que falte una sola vez (las faltas quedan anotadas). */
  async get(tid, { files = false } = {}) {
    if (!tid) return { icon: null, cover: null };
    const k = `${tid}:${files ? 'f' : 'd'}`;
    if (this.pending.has(k)) return this.pending.get(k);
    const job = this._get(tid, files).finally(() => this.pending.delete(k));
    this.pending.set(k, job);
    return job;
  }

  /**
   * files: en vez de mandar la portada como data: URL (cientos de KB en base64 por cada juego, lento por el puente
   * de Android) se devuelve la ruta del archivo para que la interfaz la cargue directamente.
   * Si hay portada de Aurora guardada (la que se ve en la consola, tambien las personalizadas) tiene preferencia.
   */
  async _get(tid, files = false) {
    await fs.mkdir(this.dir, { recursive: true });
    const out = { icon: null, cover: null };
    // Icono
    const iconFile = this.file(tid, 'icon.png');
    let icon = await this._cached(iconFile);
    if (!icon && !(await this._cached(iconFile + '.none'))) {
      try {
        icon = await getBuffer(`https://xboxunity.net/Resources/Lib/Icon.php?tid=${tid}`, { timeout: 8000, maxBytes: 2e6 });
        if (icon.length < 100) icon = null;
        await fs.writeFile(icon ? iconFile : iconFile + '.none', icon || '');
      } catch (e) { if (e.status === 404) await fs.writeFile(iconFile + '.none', ''); }
    }
    if (icon) out.icon = `data:image/png;base64,${icon.toString('base64')}`;
    // Portada: la oficial si existe, si no la mejor valorada
    const auroraFile = this.file(tid, 'aurora.png');
    if (!(await this._cached(this.file(tid, 'mine'))) && (await fs.stat(auroraFile).then((st) => st.size > 100).catch(() => false))) {
      if (files) out.coverFile = auroraFile;
      else out.cover = `data:image/png;base64,${(await fs.readFile(auroraFile)).toString('base64')}`;
      out.source = 'aurora';
      return out;
    }
    const coverFile = this.file(tid, 'cover_hd.jpg'); // portada grande (la pequena se veia borrosa)
    if (files) {
      const ok = await fs.stat(coverFile).then((st) => st.size > 100).catch(() => false);
      if (ok) { out.coverFile = coverFile; return out; }
    }
    let cover = await this._cached(coverFile);
    if (!cover && !(await this._cached(coverFile + '.none'))) {
      try {
        const info = await getJson(`https://xboxunity.net/Resources/Lib/CoverInfo.php?titleid=${tid}`, { timeout: 8000 });
        const covers = (info.Covers || []).slice().sort((a, b) => Number(b.Official) - Number(a.Official) || Number(b.Rating) - Number(a.Rating));
        if (covers.length) {
          cover = await getBuffer(`https://xboxunity.net/Resources/Lib/Cover.php?size=large&cid=${covers[0].CoverID}`, { timeout: 20000, maxBytes: 12e6 });
          await fs.writeFile(coverFile, cover);
        } else {
          await fs.writeFile(coverFile + '.none', '');
        }
      } catch (_) { /* sin red: se intentara otro dia */ }
    }
    if (cover && cover.length > 100) {
      if (files) out.coverFile = coverFile;
      else out.cover = `data:${cover[0] === 0x89 ? 'image/png' : 'image/jpeg'};base64,${cover.toString('base64')}`;
    }
    return out;
  }

  /** Portada sacada de Aurora (PNG). La interfaz la prefiere a la de XboxUnity salvo que el usuario haya elegido otra. */
  async putAurora(tid, png) {
    await fs.mkdir(this.dir, { recursive: true });
    await fs.writeFile(this.file(tid, 'aurora.png'), png);
  }

  /** Olvida la eleccion propia en la app: vuelve a mandar la portada de Aurora. */
  async preferAurora(tid) { await fs.rm(this.file(tid, 'mine'), { force: true }); }

  /** Buscar juegos por nombre en XboxUnity (para dar caratula a homebrew o a juegos sin TitleID conocido). */
  async search(q) {
    const r = await getJson(`https://xboxunity.net/Resources/Lib/TitleList.php?page=0&count=24&search=${encodeURIComponent(String(q).slice(0, 60))}&sort=3&direction=1&category=0&filter=0`, { timeout: 10000 });
    return (r.Items || []).filter((i) => Number(i.Covers) > 0).map((i) => ({ titleId: String(i.TitleID).toUpperCase(), name: i.Name, covers: Number(i.Covers) || 0, type: i.TitleType }));
  }

  /** Caratula propia (imagen elegida por el usuario) para la app. */
  async setCustom(tid, buf) {
    await fs.mkdir(this.dir, { recursive: true });
    await fs.writeFile(this.file(tid, 'mine'), '');
    await fs.writeFile(this.file(tid, 'cover_hd.jpg'), buf);
    await fs.rm(this.file(tid, 'cover_hd.jpg') + '.none', { force: true });
  }

  /** Todas las caratulas de XboxUnity para un juego (variantes): oficiales primero, despues las mejor valoradas. */
  async variants(tid) {
    const info = await getJson(`https://xboxunity.net/Resources/Lib/CoverInfo.php?titleid=${tid}`, { timeout: 10000 });
    return (info.Covers || []).slice()
      .sort((a, b) => Number(b.Official) - Number(a.Official) || Number(b.Rating) - Number(a.Rating))
      .map((c) => ({ id: String(c.CoverID), official: String(c.Official) === '1', rating: Number(c.Rating) || 0, user: c.Username || '' }));
  }

  /** Una variante como data: URL (size: small para elegir, large para usarla). */
  async variant(cid, size = 'small') {
    if (!/^\d+$/.test(String(cid))) throw new Error('Caratula no valida');
    const buf = await getBuffer(`https://xboxunity.net/Resources/Lib/Cover.php?size=${size === 'large' ? 'large' : 'small'}&cid=${cid}`, { timeout: 20000, maxBytes: 12e6 });
    return `data:${buf[0] === 0x89 ? 'image/png' : 'image/jpeg'};base64,${buf.toString('base64')}`;
  }

  /** Usa esa variante como caratula del juego en la app (sustituye la guardada). */
  async choose(tid, cid) {
    if (!/^\d+$/.test(String(cid))) throw new Error('Caratula no valida');
    const buf = await getBuffer(`https://xboxunity.net/Resources/Lib/Cover.php?size=large&cid=${cid}`, { timeout: 20000, maxBytes: 12e6 });
    await fs.mkdir(this.dir, { recursive: true });
    await fs.writeFile(this.file(tid, 'cover_hd.jpg'), buf);
    await fs.writeFile(this.file(tid, 'mine'), '');
    await fs.rm(this.file(tid, 'cover_hd.jpg') + '.none', { force: true });
    return `data:${buf[0] === 0x89 ? 'image/png' : 'image/jpeg'};base64,${buf.toString('base64')}`;
  }
}

module.exports = { scan, defaultRoots, Art, GAME_TYPES };
