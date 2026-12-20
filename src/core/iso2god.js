'use strict';
/*
 * ISO de Xbox 360 -> GOD (Games on Demand), sin archivos intermedios.
 *
 * Basado en iso2god-rs (MIT, (c) 2023 Ilia Pozdnyakov, https://github.com/iliazeus/iso2god-rs), reescrito en
 * JavaScript para que funcione igual en el PC y en Android y para subir el GOD a la consola mientras se genera.
 *
 * Un GOD es la particion de juego de la ISO (desde el volumen GDF) troceada en bloques de 4 KB:
 *   DataNNNN = [lista maestra de hashes 4 KB] + 0xCB x ([lista de hashes 4 KB] + 0xCC bloques de datos)
 * Cada lista de hashes lleva el SHA-1 de cada bloque (o de cada sublista, la maestra). La maestra de la parte N
 * termina con el SHA-1 de la maestra de la parte N+1, asi que antes de escribir hay una pasada que calcula
 * todas las maestras (solo lee la ISO). La cabecera (archivo con el MediaID por nombre) se hace al final.
 */
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { Readable } = require('node:stream');
const { parseXex } = require('./xex');

const SECTOR = 0x800;
const BLOCK = 0x1000;
const PER_SUB = 0xCC;
const SUBS = 0xCB;
const PER_PART = PER_SUB * SUBS; // 0xA1C4 bloques por DataNNNN
const SUB_BYTES = BLOCK * PER_SUB;
const FULL_PART = BLOCK + SUBS * (BLOCK + SUB_BYTES); // 0xA290000
const MAGIC = 'MICROSOFT*XBOX*MEDIA';
// Donde empieza la particion de juego segun el tipo de disco (XSF/extraida, XGD2, XGD1, XGD3)
const ROOTS = [['xsf', 0], ['xgd2', 0xFD90000], ['xgd1', 0x18300000], ['xgd3', 0x2080000]];
const TEMPLATE = path.join(__dirname, '..', '..', 'data', 'god-empty-live.bin');

const sha1 = (b) => crypto.createHash('sha1').update(b).digest();

/** Lo que se convierte: una ISO (ruta) o una imagen virtual (carpeta con default.xex, ver folderImage). */
async function openSource(src) {
  if (typeof src !== 'string') return src.open();
  const fh = await fsp.open(src, 'r');
  return { size: (await fh.stat()).size, read: (pos, len) => readAt(fh, pos, len), close: () => fh.close() };
}

async function readAt(fh, pos, len) {
  const buf = Buffer.alloc(len);
  let got = 0;
  while (got < len) {
    const { bytesRead } = await fh.read(buf, got, len - got, pos + got);
    if (!bytesRead) break;
    got += bytesRead;
  }
  return got === len ? buf : buf.subarray(0, got);
}

/** Entradas de un directorio XDVDFS (arbol guardado en sectores; se recorre entero). */
function parseDir(buf) {
  const out = [];
  let i = 0;
  while (i + 14 <= buf.length) {
    const l = buf.readUInt16LE(i); const r = buf.readUInt16LE(i + 2);
    if (l === 0xFFFF || r === 0xFFFF) { i = (Math.floor(i / SECTOR) + 1) * SECTOR; continue; }
    const sector = buf.readUInt32LE(i + 4); const size = buf.readUInt32LE(i + 8); const attr = buf[i + 12]; const nlen = buf[i + 13];
    if (!nlen || i + 14 + nlen > buf.length) { i = (Math.floor(i / SECTOR) + 1) * SECTOR; continue; }
    out.push({ name: buf.toString('latin1', i + 14, i + 14 + nlen), sector, size, dir: !!(attr & 0x10) });
    i += (14 + nlen + 3) & ~3;
  }
  return out;
}

/**
 * Lee lo necesario de una ISO: tipo, particion, arbol de archivos, tamano usado y datos del juego (default.xex).
 * Lanza un error claro si no es una ISO de Xbox 360.
 */
async function inspect(file) {
  const fh = await openSource(file);
  try {
    const size = fh.size;
    let root = null; let type = null;
    for (const [t, off] of ROOTS) {
      if (off + 33 * SECTOR > size) continue;
      if (file && file.virtual && off) continue;
      const v = await fh.read(off + 32 * SECTOR, 32);
      if (v.toString('latin1', 0, 20) === MAGIC) { root = off; type = t; break; }
    }
    if (root === null) {
      const e = new Error('No es una ISO de Xbox 360 (no tiene el volumen MICROSOFT*XBOX*MEDIA). Si es de PS2, PSP o PC no se puede instalar como juego de Xbox 360.');
      e.code = 'NOT_X360_ISO'; throw e;
    }
    const vd = await fh.read(root + 32 * SECTOR, SECTOR);
    const rootSector = vd.readUInt32LE(20); const rootSize = vd.readUInt32LE(24);
    let used = Math.max(33 * SECTOR, rootSector * SECTOR + rootSize);
    const files = [];
    const seen = new Set();
    async function walk(sector, dsize, prefix, depth) {
      if (depth > 32 || seen.has(sector)) return;
      seen.add(sector);
      const buf = await fh.read(root + sector * SECTOR, Math.max(SECTOR, Math.ceil(dsize / SECTOR) * SECTOR));
      for (const e of parseDir(buf)) {
        used = Math.max(used, e.sector * SECTOR + e.size);
        const p = prefix ? `${prefix}\\${e.name}` : e.name;
        if (e.dir) await walk(e.sector, e.size, p, depth + 1);
        else files.push({ path: p, sector: e.sector, size: e.size });
      }
    }
    await walk(rootSector, rootSize, '', 0);
    const xexEnt = files.find((f) => f.path.toLowerCase() === 'default.xex');
    if (!xexEnt) {
      const xbe = files.find((f) => f.path.toLowerCase() === 'default.xbe');
      const e = new Error(xbe ? 'Es una ISO de Xbox clásica (default.xbe): por ahora solo se convierten juegos de Xbox 360.' : 'La ISO no tiene default.xex en la raíz.');
      e.code = 'NO_XEX'; throw e;
    }
    // la cabecera del xex cabe de sobra en su "code offset"; con 1 MB basta para la info de ejecucion
    const head = await fh.read(root + xexEnt.sector * SECTOR, Math.min(xexEnt.size, 1024 * 1024));
    const xi = parseXex(head);
    if (!xi.exec) throw new Error('El default.xex de la ISO no trae TitleID (información de ejecución).');
    const dataSize = Math.min(Math.ceil(used / BLOCK) * BLOCK, size - root);
    const blocks = Math.ceil(dataSize / BLOCK);
    const parts = Math.ceil(blocks / PER_PART);
    const lastBlocks = blocks - (parts - 1) * PER_PART;
    const lastSubs = Math.ceil(lastBlocks / PER_SUB);
    const lastDataBytes = dataSize - (parts - 1) * PER_PART * BLOCK;
    const lastPartSize = BLOCK + lastSubs * BLOCK + lastDataBytes;
    const hex = (n) => (n >>> 0).toString(16).toUpperCase().padStart(8, '0');
    return {
      file, size, type, root, dataSize, blocks, parts, files: files.length,
      exec: xi.exec, titleId: hex(xi.exec.titleId), mediaId: hex(xi.exec.mediaId),
      disc: xi.exec.discNumber || 1, discs: xi.exec.discCount || 1,
      godSize: (parts - 1) * FULL_PART + lastPartSize + 0xB000,
      lastPartSize,
    };
  } finally { await fh.close(); }
}

/** Bloques [first, first+count) de la particion, leidos de la ISO (el ultimo puede quedar corto). */
async function readBlocks(fh, info, first, count) {
  const start = first * BLOCK;
  const len = Math.max(0, Math.min(count * BLOCK, info.dataSize - start));
  return len ? fh.read(info.root + start, len) : Buffer.alloc(0);
}

/** Lista de hashes de una subparte (SHA-1 de cada bloque de 4 KB, el ultimo tal cual aunque sea corto). */
function subHashList(data) {
  const list = Buffer.alloc(BLOCK);
  for (let o = 0, i = 0; o < data.length; o += BLOCK, i++) sha1(data.subarray(o, Math.min(o + BLOCK, data.length))).copy(list, i * 20);
  return list;
}

/**
 * Primera pasada: la lista maestra de cada parte, con la cadena hacia atras (la maestra N lleva el SHA-1 de la N+1).
 * onProgress(bytesLeidos, total). Devuelve las maestras definitivas.
 */
async function masterHashes(info, { onProgress, cancelled = () => false } = {}) {
  const fh = await openSource(info.file);
  const masters = [];
  try {
    let done = 0;
    for (let p = 0; p < info.parts; p++) {
      const mht = Buffer.alloc(BLOCK);
      let n = 0;
      for (let s = 0; s < SUBS; s++) {
        if (cancelled()) { const e = new Error('Cancelado'); e.code = 'CANCELLED'; throw e; }
        const first = p * PER_PART + s * PER_SUB;
        if (first >= info.blocks) break;
        const data = await readBlocks(fh, info, first, PER_SUB);
        if (!data.length) break;
        sha1(subHashList(data)).copy(mht, n * 20); n++;
        done += data.length;
        if (onProgress) onProgress(done, info.dataSize);
        if (data.length < SUB_BYTES) break;
      }
      masters.push({ mht, n });
    }
  } finally { await fh.close(); }
  // la cadena: de la ultima a la primera
  for (let p = info.parts - 2; p >= 0; p--) sha1(masters[p + 1].mht).copy(masters[p].mht, masters[p].n * 20);
  return masters.map((m) => m.mht);
}

/** Contenido de DataNNNN como stream (segunda pasada). */
function partStream(info, masters, p, { onBytes } = {}) {
  async function* gen() {
    const fh = await openSource(info.file);
    try {
      yield Buffer.from(masters[p]);
      for (let s = 0; s < SUBS; s++) {
        const first = p * PER_PART + s * PER_SUB;
        if (first >= info.blocks) break;
        const data = await readBlocks(fh, info, first, PER_SUB);
        if (!data.length) break;
        const list = subHashList(data);
        yield list;
        yield data;
        if (onBytes) onBytes(data.length + BLOCK);
        if (data.length < SUB_BYTES) break;
      }
    } finally { await fh.close(); }
  }
  return Readable.from(gen(), { objectMode: false, highWaterMark: 2 });
}

function partSize(info, p) { return p < info.parts - 1 ? FULL_PART : info.lastPartSize; }

/** Cabecera LIVE del GOD (el archivo que Aurora y el panel leen: nombre, TitleID, disco...). */
function header(info, masters, { title = '', icon = null } = {}) {
  const b = Buffer.from(fs.readFileSync(TEMPLATE));
  const e = info.exec;
  b.writeUInt32BE(0x7000, 0x344); // Games on Demand
  b.writeUInt32BE(e.mediaId >>> 0, 0x354);
  b.writeUInt32BE(e.titleId >>> 0, 0x360);
  b[0x364] = e.platform || 0; b[0x365] = e.executableType || 0;
  b[0x366] = e.discNumber || 1; b[0x367] = e.discCount || 1;
  // bloques usados (24 bits) y no usados (16 bits)
  b.writeUIntBE(info.blocks, 0x392, 3); b.writeUInt16BE(0, 0x395);
  // numero de partes (sic: little endian) y tamano total de los DataNNNN / 0x100
  b.writeUInt32LE(info.parts, 0x3A0);
  const total = (info.parts - 1) * FULL_PART + info.lastPartSize;
  b.writeUInt32BE(Math.floor(total / 0x100) >>> 0, 0x3A4);
  sha1(masters[0]).copy(b, 0x37D);
  const name = String(title || '').slice(0, 63);
  for (const off of [0x411, 0x1691]) {
    b.fill(0, off, off + 0x80);
    let i = 0;
    for (const ch of name) { const c = ch.charCodeAt(0); b.writeUInt16BE(c > 0xFFFF ? 0x3F : c, off + i * 2); i++; if (i >= 63) break; }
  }
  if (icon && icon.length <= 0x4000 - 0x10) {
    b.writeUInt32BE(icon.length, 0x1712); b.writeUInt32BE(icon.length, 0x1716);
    icon.copy(b, 0x171A); icon.copy(b, 0x571A);
  }
  b[0x35B] = 0; b[0x35F] = 0; b[0x391] = 0;
  sha1(b.subarray(0x344, 0x344 + 0xACBC)).copy(b, 0x32C);
  return b;
}

/** Donde va el GOD en la consola: <unidad>/Content/0000000000000000/<TID>/00007000/<MediaID>[.data] */
function destination(info, drive = 'Hdd1') {
  return `/${drive}/Content/0000000000000000/${info.titleId}/00007000/${info.mediaId}`;
}

/** Convierte a una carpeta local (para pruebas o para guardar el GOD en el PC). */
async function convertToDir(file, outDir, opts = {}) {
  const info = await inspect(file);
  const masters = await masterHashes(info, opts);
  const dataDir = path.join(outDir, info.titleId, '00007000', `${info.mediaId}.data`);
  await fsp.mkdir(dataDir, { recursive: true });
  for (let p = 0; p < info.parts; p++) {
    await new Promise((resolve, reject) => {
      const out = fs.createWriteStream(path.join(dataDir, `Data${String(p).padStart(4, '0')}`));
      partStream(info, masters, p).on('error', reject).pipe(out).on('finish', resolve).on('error', reject);
    });
  }
  const hdr = header(info, masters, opts);
  await fsp.writeFile(path.join(outDir, info.titleId, '00007000', info.mediaId), hdr);
  return { info, header: hdr };
}

module.exports = { inspect, masterHashes, partStream, partSize, header, destination, convertToDir, parseDir, BLOCK, PER_PART, FULL_PART, SECTOR };
