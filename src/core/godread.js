'use strict';
/*
 * Leer el default.xex de un juego GOD (Games on Demand) sin abrirlo, para saber su version.
 *
 * Un GOD es un paquete LIVE/PIRS con descriptor SVOD (la cabecera, unos 44 KB) y una carpeta <paquete>.data con
 * archivos Data0000, Data0001... de 0xA290000 bytes. Cada archivo de datos es:
 *   [bloque de hash maestro 0x1000] + 0xCB x ( [bloque de hash 0x1000] + 0xCC bloques de datos de 0x1000 )
 * Juntando los bloques de datos de todos los archivos sale la imagen del disco (GDF / XDVDFS) desde la particion
 * del juego: el descriptor de volumen («MICROSOFT*XBOX*MEDIA») esta en el sector 32 (0x10000), mas el desplazamiento
 * de bloques que indica el descriptor SVOD.
 */
const BLOCK = 0x1000;
const PER_SUB = 0xCC; // bloques de datos por grupo
const SUBS = 0xCB; // grupos por archivo
const PER_PART = PER_SUB * SUBS; // 0xA1C4 bloques de datos por archivo
const PART_SIZE = BLOCK * (1 + SUBS * (1 + PER_SUB)); // 0xA290000
const SECTOR = 0x800;
const MAGIC = 'MICROSOFT*XBOX*MEDIA';

/** Descriptor SVOD de la cabecera del paquete. */
function svodInfo(header) {
  if (!header || header.length < 0x3B0) throw new Error('Cabecera de paquete incompleta');
  const magic = header.toString('latin1', 0, 4);
  if (!/^(LIVE|PIRS|CON )$/.test(magic)) throw new Error('No es un paquete de Xbox 360');
  const d = 0x379;
  const features = header[d + 24];
  const blockCount = header.readUIntBE(d + 25, 3);
  const blockOffset = header.readUIntBE(d + 28, 3);
  const dataFiles = header.readUInt32BE(0x39D);
  return { features, blockCount, blockOffset, dataFiles, enhanced: !!(features & 0x40) };
}

/** Donde esta un byte de la imagen: { part, offset } (archivo DataNNNN y posicion dentro). */
function locate(imageOffset) {
  const block = Math.floor(imageOffset / BLOCK);
  const part = Math.floor(block / PER_PART);
  const within = block % PER_PART;
  const sub = Math.floor(within / PER_SUB);
  const b = within % PER_SUB;
  return { part, offset: BLOCK + sub * BLOCK * (1 + PER_SUB) + BLOCK + b * BLOCK + (imageOffset % BLOCK) };
}

/**
 * Trozos contiguos en los archivos de datos para leer [start, start+len) de la imagen: cada trozo es
 * { part, offset, length, skip: [[desde, hasta]...] } — se lee de una vez y luego se quitan los bloques de hash.
 */
function plan(start, len) {
  const out = [];
  let pos = start; const end = start + len;
  while (pos < end) {
    const loc = locate(pos);
    const blockInPart = Math.floor(pos / BLOCK) % PER_PART;
    const lastInPart = Math.min(end, pos + (PER_PART - blockInPart) * BLOCK - (pos % BLOCK));
    const endLoc = locate(lastInPart - 1);
    out.push({ part: loc.part, offset: loc.offset, length: endLoc.offset + 1 - loc.offset, from: pos, to: lastInPart });
    pos = lastInPart;
  }
  return out;
}

/** Quita los bloques de hash de un trozo leido (data empieza en el offset del archivo indicado). */
function strip(chunk, data) {
  const parts = [];
  let pos = chunk.from;
  while (pos < chunk.to) {
    const loc = locate(pos);
    const n = Math.min(chunk.to - pos, BLOCK - (pos % BLOCK));
    const i = loc.offset - chunk.offset;
    parts.push(data.subarray(i, i + n));
    pos += n;
  }
  return Buffer.concat(parts);
}

/**
 * Lee de la imagen del disco. readPart(part, offset, length) -> Buffer (por FTP con REST, por ejemplo).
 * base: desplazamiento de la imagen (bloques SVOD * 0x1000) que se suma.
 */
async function readImage(readPart, start, len, base = 0) {
  const bufs = [];
  for (const c of plan(base + start, len)) bufs.push(strip(c, await readPart(c.part, c.offset, c.length)));
  return Buffer.concat(bufs);
}

/** Entradas de un directorio GDF (arbol binario guardado en sectores; se recorre entero). */
function parseDir(buf) {
  const out = [];
  let i = 0;
  while (i + 14 <= buf.length) {
    if (buf.readUInt16LE(i) === 0xFFFF && buf.readUInt16LE(i + 2) === 0xFFFF) { i = (Math.floor(i / SECTOR) + 1) * SECTOR; continue; }
    const sector = buf.readUInt32LE(i + 4); const size = buf.readUInt32LE(i + 8); const attr = buf[i + 12]; const nlen = buf[i + 13];
    if (!nlen || i + 14 + nlen > buf.length) { i = (Math.floor(i / SECTOR) + 1) * SECTOR; continue; }
    out.push({ name: buf.toString('latin1', i + 14, i + 14 + nlen), sector, size, dir: !!(attr & 0x10) });
    i += (14 + nlen + 3) & ~3;
  }
  return out;
}

/**
 * El default.xex de un GOD. header: cabecera del paquete; readPart como en readImage.
 * Devuelve { xex: Buffer, size, base } o lanza un error claro.
 */
async function readDefaultXex(header, readPart, { name = 'default.xex', maxSize = 256 * 1024 * 1024 } = {}) {
  const sv = svodInfo(header);
  // el volumen puede empezar en 0 o tras el desplazamiento SVOD; se prueba donde esta la firma
  const bases = [...new Set([sv.blockOffset * BLOCK, 0, sv.blockOffset * BLOCK * 2])];
  let vol = null; let base = 0;
  for (const b of bases) {
    const v = await readImage(readPart, 32 * SECTOR, SECTOR, b).catch((e) => { if (e.code === 'FTP_OFFLINE') throw e; return null; });
    if (v && v.toString('latin1', 0, MAGIC.length) === MAGIC) { vol = v; base = b; break; }
  }
  if (!vol) throw new Error('No se encontró el disco dentro del GOD (formato no reconocido)');
  const rootSector = vol.readUInt32LE(0x14); const rootSize = vol.readUInt32LE(0x18);
  const root = parseDir(await readImage(readPart, rootSector * SECTOR, Math.max(rootSize, SECTOR), base));
  const ent = root.find((e) => !e.dir && e.name.toLowerCase() === name.toLowerCase());
  if (!ent) throw new Error(`El GOD no tiene ${name} en la raíz`);
  if (ent.size > maxSize) throw new Error('El ejecutable del juego es demasiado grande para leerlo');
  const xex = await readImage(readPart, ent.sector * SECTOR, ent.size, base);
  return { xex, size: ent.size, base };
}

module.exports = { svodInfo, locate, plan, strip, readImage, parseDir, readDefaultXex, PART_SIZE, BLOCK, PER_PART };
