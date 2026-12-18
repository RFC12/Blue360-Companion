'use strict';
/* PNG minimo (RGBA de 8 bits, sin filtros) y reduccion de tamano por promedio de cajas. Solo zlib de Node. */
const zlib = require('node:zlib');

const CRC = new Int32Array(256);
for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c; }
function crc32(buf) { let c = -1; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

/** RGBA -> PNG. opaque: guarda RGB (un 25 % menos) cuando la imagen no tiene transparencia. */
function encodePng(rgba, width, height, { opaque = false, level = 6 } = {}) {
  const bpp = opaque ? 3 : 4;
  const raw = Buffer.alloc((width * bpp + 1) * height);
  for (let y = 0, o = 0, s = 0; y < height; y++) {
    raw[o++] = 0;
    if (opaque) { for (let x = 0; x < width; x++, s += 4) { raw[o++] = rgba[s]; raw[o++] = rgba[s + 1]; raw[o++] = rgba[s + 2]; } }
    else { rgba.copy ? rgba.copy(raw, o, s, s + width * 4) : raw.set(rgba.subarray(s, s + width * 4), o); o += width * 4; s += width * 4; }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = opaque ? 2 : 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level })), chunk('IEND', Buffer.alloc(0))]);
}

/** Reduce RGBA a w x h promediando (calidad buena para reducir, sin dependencias). */
function resize(rgba, sw, sh, w, h) {
  if (w === sw && h === sh) return rgba;
  const out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * sh / h); const y1 = Math.max(y0 + 1, Math.floor((y + 1) * sh / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * sw / w); const x1 = Math.max(x0 + 1, Math.floor((x + 1) * sw / w));
      let r = 0; let g = 0; let b = 0; let a = 0; let n = 0;
      for (let yy = y0; yy < y1; yy++) for (let xx = x0, s = (yy * sw + x0) * 4; xx < x1; xx++, s += 4) { r += rgba[s]; g += rgba[s + 1]; b += rgba[s + 2]; a += rgba[s + 3]; n++; }
      const d = (y * w + x) * 4; out[d] = r / n; out[d + 1] = g / n; out[d + 2] = b / n; out[d + 3] = a / n;
    }
  }
  return out;
}

const isOpaque = (rgba) => { for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) return false; return true; };

module.exports = { encodePng, resize, isOpaque, crc32 };
