'use strict';
/*
 * Vista previa de una skin de Aurora (.xzp). El paquete XUIZ guarda dentro las imagenes de la skin tal cual
 * (PNG y JPEG). La mas grande suele ser el fondo o la pantalla de inicio: se usa como vista previa.
 */
function scanPng(buf) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const out = [];
  let i = 0;
  while ((i = buf.indexOf(sig, i)) >= 0) {
    const end = buf.indexOf('IEND', i + 8, 'latin1');
    if (end < 0) break;
    if (i + 24 <= buf.length) {
      const w = buf.readUInt32BE(i + 16);
      const h = buf.readUInt32BE(i + 20);
      if (w > 0 && h > 0 && w < 8192 && h < 8192) out.push({ type: 'png', start: i, end: end + 8, w, h });
    }
    i = end + 8;
  }
  return out;
}

function jpegSize(buf, start, limit) {
  let p = start + 2;
  while (p + 9 < limit) {
    if (buf[p] !== 0xff) return null;
    const m = buf[p + 1];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: buf.readUInt16BE(p + 5), w: buf.readUInt16BE(p + 7) };
    p += 2 + buf.readUInt16BE(p + 2);
  }
  return null;
}

function scanJpeg(buf) {
  const out = [];
  let i = 0;
  const soi = Buffer.from([0xff, 0xd8, 0xff]);
  const eoi = Buffer.from([0xff, 0xd9]);
  while ((i = buf.indexOf(soi, i)) >= 0) {
    const end = buf.indexOf(eoi, i + 3);
    if (end < 0) break;
    const sz = jpegSize(buf, i, end);
    if (sz && sz.w > 0 && sz.h > 0) out.push({ type: 'jpeg', start: i, end: end + 2, w: sz.w, h: sz.h });
    i = end + 2;
  }
  return out;
}

/** {mime, data, w, h} de la imagen mas grande (prefiere formato panoramico), o null. */
function preview(buf) {
  const all = [...scanPng(buf), ...scanJpeg(buf)].filter((x) => x.w >= 160 && x.h >= 90);
  if (!all.length) return null;
  const score = (x) => x.w * x.h * (x.w / x.h > 1.2 ? 1.5 : 1);
  all.sort((a, b) => score(b) - score(a));
  const best = all[0];
  return { mime: best.type === 'png' ? 'image/png' : 'image/jpeg', data: buf.subarray(best.start, best.end), w: best.w, h: best.h, count: all.length };
}

module.exports = { preview };
