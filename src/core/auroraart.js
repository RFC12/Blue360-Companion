'use strict';
/*
 * Caratulas de Aurora (archivos .asset).
 *
 * Aurora guarda el arte de cada juego en <Aurora>/Data/GameData/<TitleID>_<Id de su base de datos>/, un archivo por
 * tipo: GC<TitleID>.asset (caratula), BK (fondo), GL (icono y banner), SS (capturas). Los juegos y su Id estan en
 * <Aurora>/Data/DataBases/Content.db (tabla ContentItems).
 *
 * Formato .asset (big-endian), segun Aurora Asset Editor de Swizzy / XboxUnity (dominio publico, formato explicado
 * por MaesterRowen):
 *   0   "RXEA" (0x52584541), version 1, tamano de los datos, banderas (bit = entrada presente), n.º de capturas
 *   20  25 entradas de 64 bytes: desplazamiento, tamano, 0, cabecera D3DBaseTexture de 52 bytes
 *   2048 datos de las texturas, seguidos, en el orden de las entradas
 * Entradas: 0 icono, 1 banner, 2 caratula, 3 (sin uso), 4 fondo, 5..24 capturas.
 * La textura se escribe sin comprimir (A8R8G8B8 lineal), como hace el editor con la compresion desactivada.
 */

const MAGIC = 0x52584541;
const ENTRY_COUNT = 25;
const ENTRY_LEN = 12 + 52;
const DATA_START = 2048;
const SLOT = { icon: 0, banner: 1, cover: 2, background: 4 };
const PREFIX = { cover: 'GC', background: 'BK', icon: 'GL', banner: 'GL' };
const MAX_DIMENSION = 8192;

const align = (v, a) => Math.ceil(v / a) * a;

/** Cabecera D3DBaseTexture de una textura lineal A8R8G8B8 (la misma que escribe AuroraAsset.dll). */
function argbHeader(width, height) {
  if (!(width >= 1 && height >= 1 && width <= MAX_DIMENSION && height <= MAX_DIMENSION)) throw new Error(`Tamano de imagen no valido: ${width}x${height}`);
  const rowPitch = align(align(width, 32) * 4, 256);
  const h = Buffer.alloc(52);
  const w = (i, v) => h.writeUInt32BE(v >>> 0, i * 4);
  w(0, 3); // textura comun
  w(1, 1); // referencias
  w(5, 0xffff0000); w(6, 0xffff0000);
  w(7, ((rowPitch / 128) << 22) | 2); // no enlosada, pitch en unidades de 128 bytes, constante de textura
  w(8, (2 << 6) | 0x06); // endian 8in32, formato 8_8_8_8
  w(9, ((height - 1) << 13) | (width - 1));
  w(10, (2 << 1) | (1 << 4) | (0 << 7) | (3 << 10)); // swizzle B,G,R,A
  w(12, (1 << 11) | (1 << 9)); // mips empaquetados, 2D
  return { header: h, rowPitch, rows: align(height, 32) };
}

/** RGBA (4 bytes por pixel, sin relleno) -> datos de la textura A8R8G8B8 con su relleno. */
function encodeArgb(rgba, width, height) {
  if (rgba.length !== width * height * 4) throw new Error('Los pixeles no coinciden con el tamano de la imagen');
  const { header, rowPitch, rows } = argbHeader(width, height);
  const data = Buffer.alloc(rowPitch * rows);
  for (let y = 0; y < height; y++) {
    let s = y * width * 4;
    let d = y * rowPitch;
    for (let x = 0; x < width; x++, s += 4, d += 4) {
      data[d] = rgba[s + 3]; data[d + 1] = rgba[s]; data[d + 2] = rgba[s + 1]; data[d + 3] = rgba[s + 2];
    }
  }
  return { header, data };
}

/** Archivo .asset con las texturas dadas: { cover: {header, data}, ... }. */
function buildAsset(textures) {
  const entries = new Array(ENTRY_COUNT).fill(null);
  for (const [k, t] of Object.entries(textures)) if (t) entries[SLOT[k]] = t;
  let flags = 0; let offset = 0;
  const head = Buffer.alloc(DATA_START);
  head.writeUInt32BE(MAGIC, 0);
  head.writeUInt32BE(1, 4);
  entries.forEach((t, i) => {
    const o = 20 + i * ENTRY_LEN;
    if (!t) return;
    flags |= 1 << i;
    head.writeUInt32BE(offset, o);
    head.writeUInt32BE(t.data.length, o + 4);
    t.header.copy(head, o + 12);
    offset += t.data.length;
  });
  head.writeUInt32BE(offset, 8);
  head.writeUInt32BE(flags >>> 0, 12);
  head.writeUInt32BE(0, 16);
  return Buffer.concat([head, ...entries.filter(Boolean).map((t) => t.data)]);
}

/** Que entradas tiene un .asset (sin decodificar las texturas). null si no es un .asset valido. */
function inspectAsset(buf) {
  if (!buf || buf.length < DATA_START || buf.readUInt32BE(0) !== MAGIC || buf.readUInt32BE(4) !== 1) return null;
  const out = {};
  let cursor = DATA_START;
  for (let i = 0; i < ENTRY_COUNT; i++) {
    const o = 20 + i * ENTRY_LEN;
    const size = buf.readUInt32BE(o + 4);
    if (!size) continue;
    const size2 = buf.readUInt32BE(o + 12 + 36);
    const width = (size2 & 0x1fff) + 1;
    const height = ((size2 >>> 13) & 0x1fff) + 1;
    out[i] = { size, width, height, complete: cursor + size <= buf.length };
    cursor += size;
  }
  return out;
}
const hasCover = (buf) => { const a = inspectAsset(buf); return !!(a && a[SLOT.cover] && a[SLOT.cover].complete); };

/** Decodifica una entrada A8R8G8B8 lineal a RGBA (para la vista previa). null si es otro formato (DXT). */
function decodeArgb(buf, slot = SLOT.cover) {
  const a = inspectAsset(buf);
  if (!a || !a[slot]) return null;
  let cursor = DATA_START;
  for (let i = 0; i < slot; i++) if (a[i]) cursor += a[i].size;
  const o = 20 + slot * ENTRY_LEN + 12;
  const f1 = buf.readUInt32BE(o + 32);
  if ((f1 & 0x3f) !== 0x06) return null;
  const pitch = ((buf.readUInt32BE(o + 28) >>> 22) & 0x1ff) * 128;
  const { width, height } = a[slot];
  const rgba = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const s = cursor + y * pitch + x * 4; const d = (y * width + x) * 4;
      rgba[d] = buf[s + 1]; rgba[d + 1] = buf[s + 2]; rgba[d + 2] = buf[s + 3]; rgba[d + 3] = buf[s];
    }
  }
  return { width, height, rgba };
}

const hex8 = (n) => (Number(n) >>> 0).toString(16).toUpperCase().padStart(8, '0');

/** Juegos de Content.db de Aurora: [{ titleId, dbId, name, folder }] (folder = "<TitleID>_<Id>"). */
async function contentGames(sqlInit, dbBuf) {
  const SQL = await sqlInit();
  const db = new SQL.Database(new Uint8Array(dbBuf));
  try {
    const r = db.exec('SELECT Id, TitleId, TitleName FROM ContentItems');
    if (!r.length) return [];
    return r[0].values.map(([id, tid, name]) => {
      const titleId = hex8(tid); const dbId = hex8(id);
      return { titleId, dbId, name: name || titleId, folder: `${titleId}_${dbId}` };
    });
  } finally { db.close(); }
}

const assetName = (kind, titleId) => `${PREFIX[kind]}${titleId}.asset`;

module.exports = { argbHeader, encodeArgb, buildAsset, inspectAsset, hasCover, decodeArgb, contentGames, assetName, SLOT, MAGIC, DATA_START };
