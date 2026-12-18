'use strict';
/*
 * Actualizaciones de titulo (TU, archivo default.xexp): se aplican al .xex base igual que la consola o Xenia
 * (XexModule::ApplyPatch de Xenia, BSD). Sirve para saber, sin abrir el juego, con que hash de Xenia quedara el
 * codigo una vez cargada la actualizacion, y asi elegir los parches correctos de antemano.
 *
 * Pasos: (1) se parchea la cabecera del .xex base con el descriptor delta (0x5FF) del .xexp; (2) con la clave de la
 * cabecera nueva se descifra la clave del parche; (3) se descifran los bloques del parche, se comprueba su SHA-1 y se
 * aplican sus entradas delta (rellenar con ceros, copiar o LZX con el bloque viejo como ventana) sobre la imagen.
 */
const crypto = require('node:crypto');
const xi = require('./xeximage');
const lzx = require('./lzx');

const KEY_DELTA = 0x000005ff;
const DEVKIT_KEY = Buffer.alloc(16);

function fail(msg) { const e = new Error(msg); e.code = 'XEXP'; return e; }
function ecb(key, data) { const d = crypto.createDecipheriv('aes-128-ecb', key, null); d.setAutoPadding(false); return Buffer.concat([d.update(data), d.final()]); }
function cbc(key, data) {
  const n = data.length - (data.length % 16);
  const d = crypto.createDecipheriv('aes-128-cbc', key, Buffer.alloc(16)); d.setAutoPadding(false);
  const out = Buffer.concat([d.update(data.subarray(0, n)), d.final()]);
  return n === data.length ? out : Buffer.concat([out, data.subarray(n)]);
}

/** Entradas delta: { old, new, len, clen, data }. Termina en la entrada vacia o al final. */
function applyEntries(buf, start, end, windowSize, dest) {
  let o = start;
  while (o + 12 <= end) {
    const oldA = buf.readUInt32BE(o); const newA = buf.readUInt32BE(o + 4);
    const len = buf.readUInt16BE(o + 8); const clen = buf.readUInt16BE(o + 10);
    if (!oldA && !newA && !len && !clen) break;
    if (newA + len > dest.length) throw fail(`la actualizacion escribe fuera de la imagen (${newA.toString(16)})`);
    if (clen === 0) dest.fill(0, newA, newA + len);
    else if (clen === 1) dest.copyWithin(newA, oldA, oldA + len);
    else {
      const ref = Buffer.from(dest.subarray(oldA, Math.min(dest.length, oldA + len)));
      const out = lzx.decompress(buf.subarray(o + 12, o + 12 + clen), len, windowSize, ref);
      dest.set(out, newA);
    }
    o += 12 + (clen > 1 ? clen : 0);
  }
}

/** Cabecera de un .xexp (formato y descriptor delta) sin pasar por readHeader (compresion 3). */
function patchInfo(pbuf) {
  if (pbuf.toString('latin1', 0, 4) !== 'XEX2') throw fail('El archivo de la actualizacion no es un XEX2');
  const headerSize = pbuf.readUInt32BE(8); const secOff = pbuf.readUInt32BE(0x10); const count = pbuf.readUInt32BE(0x14);
  const opt = new Map();
  for (let i = 0; i < count; i++) opt.set(pbuf.readUInt32BE(0x18 + i * 8), pbuf.readUInt32BE(0x1c + i * 8));
  const ff = opt.get(0x000003ff);
  const d = opt.get(KEY_DELTA);
  if (ff === undefined || d === undefined) throw fail('No es una actualizacion (.xexp): falta el descriptor delta');
  const encryption = pbuf.readUInt16BE(ff + 4); const compression = pbuf.readUInt16BE(ff + 6);
  if (compression !== 3) throw fail(`Compresion de la actualizacion no esperada (${compression})`);
  const exec = opt.get(0x00040006);
  return {
    headerSize, secOff, encryption,
    windowSize: pbuf.readUInt32BE(ff + 8),
    firstBlock: { size: pbuf.readUInt32BE(ff + 12), hash: pbuf.subarray(ff + 16, ff + 36) },
    aesKey: pbuf.subarray(secOff + 0x150, secOff + 0x160),
    titleId: exec !== undefined ? pbuf.readUInt32BE(exec + 12).toString(16).toUpperCase().padStart(8, '0') : null,
    version: exec !== undefined ? pbuf.readUInt32BE(exec + 4) : null,
    delta: {
      offset: d,
      size: pbuf.readUInt32BE(d),
      target: pbuf.readUInt32BE(d + 4), source: pbuf.readUInt32BE(d + 8),
      imageKeySource: pbuf.subarray(d + 0x20, d + 0x30),
      sizeOfTargetHeaders: pbuf.readUInt32BE(d + 0x30),
      hSrcOff: pbuf.readUInt32BE(d + 0x34), hSrcSize: pbuf.readUInt32BE(d + 0x38), hTgtOff: pbuf.readUInt32BE(d + 0x3c),
      iSrcOff: pbuf.readUInt32BE(d + 0x40), iSrcSize: pbuf.readUInt32BE(d + 0x44), iTgtOff: pbuf.readUInt32BE(d + 0x48),
    },
  };
}

/**
 * Aplica la actualizacion: devuelve { header, image, headerBuf } del modulo actualizado (headerBuf sirve como "buf"
 * para moduleHash / importLibraries). Lanza Error con code XEXP si algo no cuadra (clave, SHA-1, tamanos).
 */
function applyPatch(baseBuf, patchBuf) {
  const base = xi.loadImage(baseBuf);
  const p = patchInfo(patchBuf);
  const d = p.delta;
  const origSize = base.header.imageSize;
  const origSession = ecb(base.devkit ? DEVKIT_KEY : xi.RETAIL_KEY, base.header.aesKey);

  // 1) cabecera
  const hsz = base.header.headerSize;
  if (d.hSrcOff > hsz || d.hSrcSize > hsz - d.hSrcOff) throw fail('La actualizacion no corresponde a la cabecera de este .xex');
  const targetSize = d.sizeOfTargetHeaders || d.hTgtOff + d.hSrcSize;
  const head = Buffer.alloc(Math.max(hsz, targetSize));
  baseBuf.copy(head, 0, 0, hsz);
  if (d.hSrcOff) head.copyWithin(d.hTgtOff, d.hSrcOff, d.hSrcOff + d.hSrcSize);
  if (targetSize < head.length) head.fill(0, targetSize);
  applyEntries(patchBuf, d.offset + 0x4c, d.offset + 0x4c + d.size, p.windowSize, head);
  const newHead = head.subarray(0, targetSize);
  const nh = xi.readHeader(Buffer.concat([newHead, Buffer.alloc(Math.max(0, newHead.readUInt32BE(0x10) + 0x400 - newHead.length))]));

  // 2) claves
  const master = base.devkit ? DEVKIT_KEY : xi.RETAIL_KEY;
  const baseSession = ecb(master, nh.aesKey);
  const patchSession = ecb(baseSession, p.aesKey);
  if (!ecb(baseSession, d.imageKeySource).equals(origSession)) throw fail('La actualizacion es de otra version del juego (la clave no coincide)');

  // 3) imagen
  let data = patchBuf.subarray(p.headerSize);
  if (p.encryption === 1) data = cbc(patchSession, data);
  const image = Buffer.alloc(Math.max(origSize, nh.imageSize));
  base.image.copy(image, 0, 0, Math.min(base.image.length, origSize));
  if (d.iSrcOff) image.copyWithin(d.iTgtOff, d.iSrcOff, d.iSrcOff + d.iSrcSize);
  const imgTarget = d.iTgtOff + d.iSrcSize;
  if (imgTarget < origSize) image.fill(0, imgTarget, origSize);
  let cur = p.firstBlock; let o = 0;
  while (cur.size) {
    if (o + cur.size > data.length) throw fail('Actualizacion cortada');
    const next = { size: data.readUInt32BE(o), hash: data.subarray(o + 4, o + 24) };
    const dig = crypto.createHash('sha1').update(data.subarray(o, o + cur.size)).digest();
    if (!dig.equals(cur.hash)) throw fail('La actualizacion esta danada (SHA-1 de un bloque)');
    applyEntries(data, o + 24, o + cur.size, p.windowSize, image);
    o += cur.size;
    cur = next;
  }
  return { header: nh, image: image.subarray(0, nh.imageSize), headerBuf: newHead, version: p.version, titleId: p.titleId };
}

/** Hash de Xenia del juego con la actualizacion aplicada. */
async function patchedHash(baseBuf, patchBuf) {
  const r = applyPatch(baseBuf, patchBuf);
  const hash = await xi.moduleHash(r.header, r.image, r.headerBuf);
  return { hash, version: r.version, titleId: r.titleId };
}

module.exports = { applyPatch, patchedHash, patchInfo };
