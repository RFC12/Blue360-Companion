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

/** Rutas predeterminadas que existen en esta consola. */
async function defaultRoots(ftp) {
  let drives = [];
  try { drives = (await ftp.list('/')).filter((i) => i.isDir).map((i) => i.name); } catch (_) { drives = ['Hdd1']; }
  const want = DRIVES.filter((d) => drives.some((x) => x.toLowerCase() === d.toLowerCase()));
  const roots = [];
  for (const d of want) {
    let top = [];
    try { top = await ftp.list(`/${d}`); } catch (_) { continue; }
    const has = (n) => top.find((i) => i.isDir && i.name.toLowerCase() === n.toLowerCase());
    for (const n of ['Games', 'Juegos', 'Apps', 'Homebrew', 'Emulators', 'Emuladores']) {
      const hit = has(n);
      if (hit) roots.push(hit.path);
    }
    const content = has('Content');
    if (content) roots.push(posix.join(content.path, '0000000000000000'));
  }
  return roots;
}

const isTid = (n) => /^[0-9A-F]{8}$/i.test(n);

/**
 * Recorre las rutas y emite cada juego en cuanto lo encuentra.
 * cache: Map ruta -> datos ya leidos (se reutilizan si el tamano no cambio).
 */
async function scan(ftp, roots, { cache = new Map(), onItem, onStatus, cancelled = () => false } = {}) {
  const items = [];
  const seen = new Set();
  const emit = (it) => {
    if (seen.has(it.path.toLowerCase())) return;
    seen.add(it.path.toLowerCase());
    items.push(it);
    if (onItem) onItem(it);
  };

  for (const root of roots) {
    if (cancelled()) break;
    if (onStatus) onStatus(root);
    if (/\/content\/0{16}$/i.test(root)) await scanContent(ftp, root, { cache, emit, onStatus, cancelled });
    else await scanFolders(ftp, root, 0, { cache, emit, onStatus, cancelled });
  }
  return items;
}

async function scanContent(ftp, root, ctx) {
  let tids = [];
  try { tids = (await ftp.list(root)).filter((i) => i.isDir && isTid(i.name)); } catch (_) { return; }
  for (const t of tids) {
    if (ctx.cancelled()) return;
    let types = [];
    try { types = (await ftp.list(t.path)).filter((i) => i.isDir && GAME_TYPES[i.name.toUpperCase()]); } catch (_) { continue; }
    for (const ty of types) {
      let files = [];
      try { files = (await ftp.list(ty.path)).filter((i) => !i.isDir && !/\.part$/i.test(i.name)); } catch (_) { continue; }
      for (const f of files) {
        if (ctx.onStatus) ctx.onStatus(f.path);
        const base = { path: f.path, dir: ty.path, kind: GAME_TYPES[ty.name.toUpperCase()], titleId: t.name.toUpperCase(), size: f.size, name: null };
        const cached = ctx.cache.get(f.path);
        if (cached && cached.size === f.size) { ctx.emit({ ...base, ...cached }); continue; }
        try {
          const info = parseStfs(await ftp.download(f.path, f.size && f.size <= 262144 ? Infinity : HEADER_BYTES)); // pequeno: entero, sin cortar la conexion
          const it = { ...base, titleId: info.titleIdHex, name: info.displayName || info.titleName || null, hasThumb: !!(info.thumbnail || info.titleThumbnail) };
          it._thumb = info.titleThumbnail || info.thumbnail || null;
          ctx.emit(it);
        } catch (_) {
          ctx.emit(base);
        }
      }
    }
  }
}

async function scanFolders(ftp, dir, depth, ctx) {
  if (ctx.cancelled()) return;
  let list = [];
  try { list = await ftp.list(dir); } catch (_) { return; }
  const xex = list.find((i) => !i.isDir && i.name.toLowerCase() === 'default.xex');
  if (xex) {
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
    return; // dentro de un juego no se buscan mas juegos
  }
  if (depth >= 3) return;
  for (const sub of list.filter((i) => i.isDir)) {
    if (/^(\$systemupdate|cache|content|\.|_)/i.test(sub.name) || /\.data$/i.test(sub.name)) continue;
    await scanFolders(ftp, sub.path, depth + 1, ctx);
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
  async get(tid) {
    if (!tid) return { icon: null, cover: null };
    if (this.pending.has(tid)) return this.pending.get(tid);
    const job = this._get(tid).finally(() => this.pending.delete(tid));
    this.pending.set(tid, job);
    return job;
  }

  async _get(tid) {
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
    const coverFile = this.file(tid, 'cover.jpg');
    let cover = await this._cached(coverFile);
    if (!cover && !(await this._cached(coverFile + '.none'))) {
      try {
        const info = await getJson(`https://xboxunity.net/Resources/Lib/CoverInfo.php?titleid=${tid}`, { timeout: 8000 });
        const covers = (info.Covers || []).slice().sort((a, b) => Number(b.Official) - Number(a.Official) || Number(b.Rating) - Number(a.Rating));
        if (covers.length) {
          cover = await getBuffer(`https://xboxunity.net/Resources/Lib/Cover.php?size=small&cid=${covers[0].CoverID}`, { timeout: 12000, maxBytes: 4e6 });
          await fs.writeFile(coverFile, cover);
        } else {
          await fs.writeFile(coverFile + '.none', '');
        }
      } catch (_) { /* sin red: se intentara otro dia */ }
    }
    if (cover && cover.length > 100) out.cover = `data:${cover[0] === 0x89 ? 'image/png' : 'image/jpeg'};base64,${cover.toString('base64')}`;
    return out;
  }
}

module.exports = { scan, defaultRoots, Art, GAME_TYPES };
