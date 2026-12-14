'use strict';
/*
 * Imagen de un .xex: descifrado (AES-128), descompresion (ninguna, basica o LZX), hash de modulo de Xenia y copia
 * con parches. Es lo mismo que hacen "xextool -e u" y "xextool -c u", sin depender de ese programa.
 *
 * Formato XEX2 documentado por Free60 y por el cargador de Xenia (BSD). La clave AES publica de retail es la que
 * usa Xenia (src/xenia/cpu/xex_module.cc).
 */
const crypto = require('node:crypto');
const lzx = require('./lzx');

const KEY_FILE_FORMAT = 0x000003ff;
const KEY_IMAGE_BASE = 0x00010201;
const KEY_EXECUTION_INFO = 0x00040006;
const RETAIL_KEY = Buffer.from('20B185A59D28FDC340583FBB0896BF91', 'hex');
const DEVKIT_KEY = Buffer.alloc(16);
const SECTION = { 1: 'code', 2: 'data', 3: 'readonly' };

function fail(msg, code = 'XEX') { const e = new Error(msg); e.code = code; return e; }

/** Cabecera completa: offsets, formato del archivo, seguridad y descriptores de pagina. */
function readHeader(buf) {
  if (buf.length < 0x18 || buf.toString('latin1', 0, 4) !== 'XEX2') throw fail('No es un XEX2');
  const moduleFlags = buf.readUInt32BE(4);
  const headerSize = buf.readUInt32BE(8);
  const secOff = buf.readUInt32BE(0x10);
  const count = buf.readUInt32BE(0x14);
  if (count > 64 || headerSize > buf.length || secOff + 0x184 > buf.length) throw fail('Cabecera XEX incompleta o danada');
  const opt = new Map();
  for (let i = 0; i < count; i++) opt.set(buf.readUInt32BE(0x18 + i * 8), buf.readUInt32BE(0x1c + i * 8));

  const ffOff = opt.get(KEY_FILE_FORMAT);
  if (ffOff === undefined) throw fail('El XEX no tiene informacion de formato');
  const ffSize = buf.readUInt32BE(ffOff);
  const encryption = buf.readUInt16BE(ffOff + 4);
  const compression = buf.readUInt16BE(ffOff + 6);
  const format = { offset: ffOff, size: ffSize, encryption, compression };
  if (compression === 1) {
    format.blocks = [];
    for (let o = ffOff + 8; o + 8 <= ffOff + ffSize; o += 8) format.blocks.push({ data: buf.readUInt32BE(o), zero: buf.readUInt32BE(o + 4) });
  } else if (compression === 2) {
    format.windowSize = buf.readUInt32BE(ffOff + 8);
    format.firstBlock = { size: buf.readUInt32BE(ffOff + 12), hash: buf.subarray(ffOff + 16, ffOff + 36) };
  }

  const imageSize = buf.readUInt32BE(secOff + 4);
  const imageFlags = buf.readUInt32BE(secOff + 0x10c);
  const loadAddress = buf.readUInt32BE(secOff + 0x110);
  const aesKey = Buffer.from(buf.subarray(secOff + 0x150, secOff + 0x160));
  const pdCount = buf.readUInt32BE(secOff + 0x180);
  if (secOff + 0x184 + pdCount * 24 > buf.length) throw fail('Descriptores de pagina cortados');
  const pages = [];
  for (let i = 0; i < pdCount; i++) {
    const v = buf.readUInt32BE(secOff + 0x184 + i * 24);
    pages.push({ type: v & 0xf, count: v >>> 4 });
  }
  const base = opt.has(KEY_IMAGE_BASE) ? opt.get(KEY_IMAGE_BASE) : loadAddress;
  let titleId = null;
  let exec = null;
  const eo = opt.get(KEY_EXECUTION_INFO);
  if (eo && eo + 0x18 <= buf.length) {
    exec = { mediaId: buf.readUInt32BE(eo), version: buf.readUInt32BE(eo + 4), baseVersion: buf.readUInt32BE(eo + 8), titleId: buf.readUInt32BE(eo + 12) };
    titleId = exec.titleId.toString(16).toUpperCase().padStart(8, '0');
  }
  return { moduleFlags, headerSize, secOff, opt, format, imageSize, imageFlags, loadAddress, base, aesKey, pages, titleId, exec };
}

function aesCbc(key, data) {
  const n = data.length - (data.length % 16);
  const d = crypto.createDecipheriv('aes-128-cbc', key, Buffer.alloc(16));
  d.setAutoPadding(false);
  const out = Buffer.concat([d.update(data.subarray(0, n)), d.final()]);
  return n === data.length ? out : Buffer.concat([out, data.subarray(n)]);
}

function sessionKey(h, master) {
  const d = crypto.createDecipheriv('aes-128-ecb', master, null);
  d.setAutoPadding(false);
  return Buffer.concat([d.update(h.aesKey), d.final()]);
}

function buildImage(buf, h, key) {
  const raw = buf.subarray(h.headerSize);
  const f = h.format;
  if (f.compression === 0) {
    const data = f.encryption ? aesCbc(key, raw) : Buffer.from(raw);
    const img = Buffer.alloc(h.imageSize);
    data.copy(img, 0, 0, Math.min(data.length, img.length));
    return img;
  }
  if (f.compression === 1) {
    // bloques "datos + ceros"; el cifrado CBC sigue de un bloque al siguiente
    const total = f.blocks.reduce((a, b) => a + b.data, 0);
    const data = f.encryption ? aesCbc(key, raw.subarray(0, total)) : raw.subarray(0, total);
    const img = Buffer.alloc(h.imageSize);
    let src = 0; let dst = 0;
    for (const b of f.blocks) {
      data.copy(img, dst, src, src + b.data);
      src += b.data; dst += b.data + b.zero;
    }
    return img;
  }
  if (f.compression === 2) {
    const data = f.encryption ? aesCbc(key, raw) : raw;
    const parts = [];
    let p = 0;
    let block = f.firstBlock;
    while (block.size) {
      if (p + block.size > data.length) throw fail('Bloque comprimido cortado (archivo incompleto)');
      const calc = crypto.createHash('sha1').update(data.subarray(p, p + block.size)).digest();
      if (!calc.equals(block.hash)) throw fail('El hash de un bloque no coincide (clave equivocada o archivo danado)', 'XEX_HASH');
      const next = { size: data.readUInt32BE(p), hash: Buffer.from(data.subarray(p + 4, p + 24)) };
      let q = p + 24;
      for (;;) {
        const n = data.readUInt16BE(q); q += 2;
        if (!n) break;
        parts.push(data.subarray(q, q + n)); q += n;
      }
      p += block.size;
      block = next;
    }
    return Buffer.from(lzx.decompress(Buffer.concat(parts), h.imageSize, f.windowSize).buffer);
  }
  throw fail(`Compresion XEX no soportada (${f.compression}): es un parche delta (.xexp)`, 'XEX_DELTA');
}

/** Descifra y descomprime: { header, image (Buffer, empieza en la direccion base), devkit } */
function loadImage(buf) {
  buf = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  const h = readHeader(buf);
  if (h.format.encryption === 0) return { header: h, image: buildImage(buf, h, null), devkit: false };
  let lastErr = null;
  for (const [master, devkit] of [[RETAIL_KEY, false], [DEVKIT_KEY, true]]) {
    try {
      const img = buildImage(buf, h, sessionKey(h, master));
      if (img.toString('latin1', 0, 2) === 'MZ') return { header: h, image: img, devkit };
    } catch (e) { if (e.code !== 'XEX_HASH' && e.code !== 'LZX') throw e; lastErr = e; }
  }
  throw lastErr || fail('No se pudo descifrar el XEX (no empieza por MZ con ninguna clave)');
}

/** Tamano de pagina del heap donde carga el modulo (como Xenia: 64 KB en 0x80000000-0x8FFFFFFF, 4 KB en el resto). */
function heapPageSize(base) { return base >= 0x80000000 && base < 0x90000000 ? 0x10000 : 0x1000; }

/**
 * Hash de modulo de Xenia (el "hash" de los .patch.toml): XXH3-64 del tramo de codigo de la imagen cargada,
 * calculado igual que UserModule::CalculateHash de Xenia Canary.
 */
async function moduleHash(header, image, buf) {
  const { xxhash3 } = require('hash-wasm');
  const codeIdx = header.pages.map((p, i) => (p.type === 1 ? i : -1)).filter((i) => i >= 0);
  if (!codeIdx.length) return null;
  const ps = heapPageSize(header.base);
  const start = codeIdx[0] * ps;
  const end = (codeIdx[codeIdx.length - 1] + 1) * ps;
  const slice = Buffer.alloc(end - start);
  image.copy(slice, 0, start, Math.min(end, image.length));
  // Xenia calcula el hash despues de resolver las importaciones: hay que reescribir los thunks igual que el
  if (buf) xeniaImports(buf, header, slice, header.base + start);
  return (await xxhash3(slice)).toUpperCase().padStart(16, '0');
}

/** Tramo de codigo que entra en el hash de Xenia: { start, end } como direcciones virtuales. */
function codeRange(header) {
  const codeIdx = header.pages.map((p, i) => (p.type === 1 ? i : -1)).filter((i) => i >= 0);
  if (!codeIdx.length) return null;
  const ps = heapPageSize(header.base);
  return { start: header.base + codeIdx[0] * ps, end: header.base + (codeIdx[codeIdx.length - 1] + 1) * ps };
}

/**
 * Hash de Xenia calculado con la memoria del juego en marcha (sirve aunque haya una actualizacion aplicada): se
 * normalizan los thunks de importacion como haria Xenia, usando las importaciones del archivo .xex base.
 */
async function memoryHash(header, buf, fileImage, memSlice) {
  const { xxhash3 } = require('hash-wasm');
  const r = codeRange(header);
  const slice = Buffer.from(memSlice);
  xeniaImports(buf, header, slice, r.start, fileImage);
  return (await xxhash3(slice)).toUpperCase().padStart(16, '0');
}

/**
 * Hash de Xenia desde la memoria sin el archivo .xex (juegos GOD y Arcade): los thunks de importacion que la consola
 * ya resolvio se reconocen por su forma (lis r11,hi / addi r11,r11,lo / mtctr r11 / bctr, con destino en el kernel
 * o en xam; comprobado en consola real) y se reescriben como Xenia ("sc 2; blr; nop; nop").
 */
async function memoryHashNoFile(memSlice) {
  const { xxhash3 } = require('hash-wasm');
  const slice = Buffer.from(memSlice);
  let thunks = 0;
  for (let o = 0; o + 16 <= slice.length; o += 4) {
    if ((slice.readUInt32BE(o) >>> 16) !== 0x3d60 || (slice.readUInt32BE(o + 4) >>> 16) !== 0x396b) continue;
    if (slice.readUInt32BE(o + 8) !== 0x7d6903a6 || slice.readUInt32BE(o + 12) !== 0x4e800420) continue;
    const target = (((slice.readUInt32BE(o) & 0xffff) << 16) + slice.readInt16BE(o + 6)) >>> 0;
    if (target < 0x80000000 || target >= 0x82000000) continue; // xboxkrnl (0x8007xxxx) y xam (0x816xxxxx)
    slice.writeUInt32BE(0x44000042, o); slice.writeUInt32BE(0x4e800020, o + 4);
    slice.writeUInt32BE(0x60000000, o + 8); slice.writeUInt32BE(0x60000000, o + 12);
    thunks++;
    o += 12;
  }
  return { hash: (await xxhash3(slice)).toUpperCase().padStart(16, '0'), thunks };
}

/**
 * Tramo de codigo leido de la cabecera PE que hay al principio de la imagen en memoria (sin el .xex): de la primera
 * a la ultima seccion ejecutable, redondeado a paginas como hace el cargador.
 */
function codeRangeFromPe(peHead, base) {
  if (peHead.toString('latin1', 0, 2) !== 'MZ') return null;
  const pe = peHead.readUInt32LE(0x3c);
  if (pe + 24 > peHead.length || peHead.toString('latin1', pe, pe + 4) !== 'PE\0\0') return null;
  const nsec = peHead.readUInt16LE(pe + 6);
  const optSize = peHead.readUInt16LE(pe + 20);
  const ps = heapPageSize(base);
  let lo = Infinity; let hi = 0;
  for (let i = 0; i < nsec; i++) {
    const o = pe + 24 + optSize + i * 40;
    if (o + 40 > peHead.length) break;
    const vsize = peHead.readUInt32LE(o + 8);
    const va = peHead.readUInt32LE(o + 12);
    const ch = peHead.readUInt32LE(o + 36);
    if (!(ch & 0x20000020)) continue; // IMAGE_SCN_CNT_CODE | IMAGE_SCN_MEM_EXECUTE
    lo = Math.min(lo, va); hi = Math.max(hi, va + vsize);
  }
  if (!hi) return null;
  return { start: base + Math.floor(lo / ps) * ps, end: base + Math.ceil(hi / ps) * ps };
}

const KEY_IMPORT_LIBRARIES = 0x000103ff;
const KERNEL_MODULES = new Set(['xboxkrnl.exe', 'xam.xex', 'xbdm.xex']);

/** Bibliotecas importadas: [{ name, records: [direccion, ...] }] (cabecera opcional 0x000103FF). */
function importLibraries(buf, header) {
  const off = header.opt.get(KEY_IMPORT_LIBRARIES);
  if (off === undefined) return [];
  const total = buf.readUInt32BE(off);
  const stSize = buf.readUInt32BE(off + 4);
  const stCount = buf.readUInt32BE(off + 8);
  const names = [];
  for (let i = 0; i < stSize && names.length < stCount;) {
    const s = off + 12 + i;
    const z = buf.indexOf(0, s);
    names.push(buf.toString('latin1', s, z));
    i += z - s + 1;
    if (i % 4) i += 4 - (i % 4);
  }
  const libs = [];
  for (let lo = stSize + 12; lo < total;) {
    const p = off + lo;
    const size = buf.readUInt32BE(p);
    if (!size) break;
    const nameIndex = buf.readUInt16BE(p + 0x24) & 0xff;
    const count = buf.readUInt16BE(p + 0x26);
    const records = [];
    for (let i = 0; i < count; i++) records.push(buf.readUInt32BE(p + 0x28 + i * 4));
    libs.push({ name: names[nameIndex] || '', records });
    lo += size;
  }
  return libs;
}

/**
 * Lo que Xenia (XexModule::SetupLibraryImports) escribe en memoria antes de calcular el hash: los thunks de funciones
 * del kernel pasan a "sc 2; blr; nop; nop" y los registros de funciones del kernel a 0xDEADC0DE. Las variables del
 * kernel reciben punteros propios de Xenia (no reproducibles), pero estan en las secciones de datos.
 */
function xeniaImports(buf, header, slice, sliceAddr, typeImage = null) {
  for (const lib of importLibraries(buf, header)) {
    if (!KERNEL_MODULES.has(lib.name.toLowerCase())) continue;
    for (const addr of lib.records) {
      const o = addr - sliceAddr;
      if (o < 0 || o + 4 > slice.length) continue;
      // en memoria de la consola los thunks ya estan reescritos: el tipo se lee de la imagen del archivo
      const type = typeImage ? typeImage.readUInt32BE(addr - header.base) >>> 24 : slice.readUInt32BE(o) >>> 24;
      if (type === 1 && o + 16 <= slice.length) {
        slice.writeUInt32BE(0x44000042, o); slice.writeUInt32BE(0x4e800020, o + 4);
        slice.writeUInt32BE(0x60000000, o + 8); slice.writeUInt32BE(0x60000000, o + 12);
      } else if (type === 0) {
        slice.writeUInt32BE(0xdeadc0de, o);
      }
    }
  }
}

/**
 * XEX sin cifrar con la imagen dada, en compresion "basica" (bloques de datos + ceros), que es lo que genera
 * "xextool -e u -c u" y la consola RGH ejecuta (comprobado: el formato "sin compresion" (0) no arranca).
 *  - Si el original ya era basico (la mayoria), se mantienen sus bloques y solo se quita el cifrado.
 *  - Si era LZX, la informacion de formato (36 bytes) se reescribe en su sitio como basica con bloques de datos y
 *    tramos de ceros calculados de la imagen.
 */
function buildPlainXex(buf, header, image) {
  const head = Buffer.from(buf.subarray(0, header.headerSize));
  const fo = header.format.offset;
  head.writeUInt16BE(0, fo + 4); // sin cifrar
  let blocks;
  if (header.format.compression === 1) {
    blocks = header.format.blocks;
  } else {
    blocks = zeroBlocks(image, Math.floor((header.format.size - 8) / 8));
    head.writeUInt32BE(8 + blocks.length * 8, fo);
    head.writeUInt16BE(1, fo + 6);
    blocks.forEach((b, i) => { head.writeUInt32BE(b.data, fo + 8 + i * 8); head.writeUInt32BE(b.zero, fo + 12 + i * 8); });
  }
  fixHeaderDigest(head, header);
  const parts = [head];
  let pos = 0;
  for (const b of blocks) {
    parts.push(image.subarray(pos, pos + b.data));
    for (let i = pos + b.data; i < Math.min(pos + b.data + b.zero, image.length); i++) {
      if (image[i]) throw fail(`Un parche cae en una zona que el formato guarda como ceros (0x${(header.base + i).toString(16)}): usa "Aplicar en el juego"`, 'PATCH_ZERO');
    }
    pos += b.data + b.zero;
  }
  return Buffer.concat(parts);
}

/**
 * Tras cambiar la cabecera hay que rehacer su resumen (header_digest, seguridad+0x164): la consola lo comprueba aunque
 * sea RGH. Es SHA-1 de [seguridad+8+info_size, fin de cabecera) seguido de [0, seguridad+8); comprobado con 3 .xex
 * (originales y una copia de xextool). La firma RSA se pone a cero como hace xextool.
 */
function fixHeaderDigest(head, header) {
  const s = header.secOff;
  const info = head.readUInt32BE(s + 0x108);
  head.fill(0, s + 8, s + 0x108);
  const d = crypto.createHash('sha1').update(head.subarray(s + 8 + info, header.headerSize)).update(head.subarray(0, s + 8)).digest();
  d.copy(head, s + 0x164);
}

/** Hasta max bloques {data, zero}: los tramos de ceros mas largos (alineados a 4 KB) se guardan como ceros. */
function zeroBlocks(image, max) {
  const runs = [];
  const P = 0x1000;
  for (let i = 0; i < image.length;) {
    if (image[i] !== 0) { i++; continue; }
    let j = i; while (j < image.length && image[j] === 0) j++;
    const s = Math.ceil(i / P) * P; const e = j === image.length ? j : Math.floor(j / P) * P;
    if (e - s >= P) runs.push([s, e]);
    i = j;
  }
  runs.sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]));
  const keep = runs.slice(0, Math.max(0, max)).sort((a, b) => a[0] - b[0]);
  const blocks = [];
  let pos = 0;
  for (const [s, e] of keep) { blocks.push({ data: s - pos, zero: e - s }); pos = e; }
  if (pos < image.length || !blocks.length) blocks.push({ data: image.length - pos, zero: 0 });
  // como mucho max bloques: si sobra uno, el ultimo tramo de ceros se une a los datos
  while (blocks.length > max) { const last = blocks.pop(); const prev = blocks[blocks.length - 1]; prev.data += prev.zero + last.data; prev.zero = last.zero; }
  return blocks;
}

/** Escribe valores de parche en la imagen; addr es direccion virtual. Devuelve los bytes originales por si se deshace. */
function applyToImage(image, base, writes) {
  const undo = [];
  for (const w of writes) {
    const off = w.address - base;
    if (off < 0 || off + w.bytes.length > image.length) throw fail(`El parche escribe fuera del ejecutable (0x${w.address.toString(16)})`, 'PATCH_RANGE');
    undo.push({ address: w.address, bytes: Buffer.from(image.subarray(off, off + w.bytes.length)) });
    w.bytes.copy(image, off);
  }
  return undo;
}

module.exports = { fixHeaderDigest, zeroBlocks, codeRangeFromPe, memoryHashNoFile, codeRange, memoryHash, importLibraries, readHeader, loadImage, moduleHash, buildPlainXex, applyToImage, heapPageSize, SECTION, RETAIL_KEY };
