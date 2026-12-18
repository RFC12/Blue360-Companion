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
 * Las texturas se escriben como las de Aurora: DXT4/BC3 lineal con orden de bytes 8in16 (la caratula de 900x600 ocupa
 * 640 KB, igual que las que descarga Aurora), o sin comprimir (A8R8G8B8 lineal) si se pide.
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

/* ---------- DXT4/BC3 lineal (8in16), el formato de las caratulas de Aurora ---------- */

/** Cabecera D3DBaseTexture DXT4 lineal (la de AuroraAsset.dll). */
function dxtHeader(width, height) {
  if (!(width >= 1 && height >= 1 && width <= MAX_DIMENSION && height <= MAX_DIMENSION)) throw new Error(`Tamano de imagen no valido: ${width}x${height}`);
  const bw = Math.ceil(width / 4); const bh = Math.ceil(height / 4);
  const rowPitch = align(align(bw, 32) * 16, 256);
  const h = Buffer.alloc(52);
  const w = (i, v) => h.writeUInt32BE(v >>> 0, i * 4);
  w(0, 3); w(1, 1); w(5, 0xffff0000); w(6, 0xffff0000);
  w(7, ((rowPitch / 128) << 22) | 2);
  w(8, (1 << 6) | 0x14); // endian 8in16, DXT4_5
  w(9, ((height - 1) << 13) | (width - 1));
  w(10, (0 << 1) | (1 << 4) | (2 << 7) | (3 << 10)); // R,G,B,A
  w(12, (1 << 11) | (1 << 9));
  return { header: h, rowPitch, rows: align(bh, 32), bw, bh };
}

const swap16 = (buf) => { const out = Buffer.from(buf); for (let i = 0; i + 1 < out.length; i += 2) { const t = out[i]; out[i] = out[i + 1]; out[i + 1] = t; } return out; };
const to565 = (r, g, b) => ((Math.round(r * 31 / 255) << 11) | (Math.round(g * 63 / 255) << 5) | Math.round(b * 31 / 255)) & 0xffff;
const from565 = (c) => [((c >> 11) & 31) * 255 / 31, ((c >> 5) & 63) * 255 / 63, (c & 31) * 255 / 31];

/** Un bloque BC3 (16 bytes, little-endian) de 16 pixeles RGBA. */
function encodeBlock(px, out, o) {
  // alfa: extremos min/max, 8 niveles
  let amin = 255; let amax = 0;
  for (let i = 0; i < 16; i++) { const a = px[i * 4 + 3]; if (a < amin) amin = a; if (a > amax) amax = a; }
  out[o] = amax; out[o + 1] = amin;
  let abits = 0n;
  if (amax !== amin) {
    const pal = [amax, amin]; for (let k = 1; k <= 6; k++) pal.push(((7 - k) * amax + k * amin) / 7);
    for (let i = 0; i < 16; i++) {
      const a = px[i * 4 + 3]; let best = 0; let bd = 1e9;
      for (let k = 0; k < 8; k++) { const d = Math.abs(pal[k] - a); if (d < bd) { bd = d; best = k; } }
      abits |= BigInt(best) << BigInt(3 * i);
    }
  }
  for (let k = 0; k < 6; k++) out[o + 2 + k] = Number((abits >> BigInt(8 * k)) & 0xffn);
  // color: eje principal (PCA) y extremos con un poco de recorte
  let mr = 0; let mg = 0; let mb = 0;
  for (let i = 0; i < 16; i++) { mr += px[i * 4]; mg += px[i * 4 + 1]; mb += px[i * 4 + 2]; }
  mr /= 16; mg /= 16; mb /= 16;
  let crr = 0; let crg = 0; let crb = 0; let cgg = 0; let cgb = 0; let cbb = 0;
  for (let i = 0; i < 16; i++) {
    const r = px[i * 4] - mr; const g = px[i * 4 + 1] - mg; const b = px[i * 4 + 2] - mb;
    crr += r * r; crg += r * g; crb += r * b; cgg += g * g; cgb += g * b; cbb += b * b;
  }
  let vr = 1; let vg = 1; let vb = 1;
  for (let it = 0; it < 8; it++) {
    const nr = crr * vr + crg * vg + crb * vb; const ng = crg * vr + cgg * vg + cgb * vb; const nb = crb * vr + cgb * vg + cbb * vb;
    const m = Math.max(Math.abs(nr), Math.abs(ng), Math.abs(nb)) || 1; vr = nr / m; vg = ng / m; vb = nb / m;
  }
  let lo = Infinity; let hi = -Infinity;
  for (let i = 0; i < 16; i++) { const t = (px[i * 4] - mr) * vr + (px[i * 4 + 1] - mg) * vg + (px[i * 4 + 2] - mb) * vb; if (t < lo) lo = t; if (t > hi) hi = t; }
  const inset = (hi - lo) / 16; lo += inset; hi -= inset;
  const n2 = vr * vr + vg * vg + vb * vb || 1;
  const clamp = (v) => Math.max(0, Math.min(255, v));
  // t es la proyeccion sobre v sin normalizar: el punto sobre el eje es media + v * t / |v|^2
  const ep0 = [clamp(mr + vr * hi / n2), clamp(mg + vg * hi / n2), clamp(mb + vb * hi / n2)];
  const ep1 = [clamp(mr + vr * lo / n2), clamp(mg + vg * lo / n2), clamp(mb + vb * lo / n2)];
  let c0 = to565(...ep0); let c1 = to565(...ep1);
  if (c0 < c1) { const t = c0; c0 = c1; c1 = t; }
  let idx = 0;
  if (c0 === c1) {
    // un solo color: se separa un paso para seguir en el modo de 4 colores (c0 > c1); los indices eligen c0
    if (c0 > 0) c1 = c0 - 1; else c0 = 1;
  }
  const a = from565(c0); const b = from565(c1);
  const pal = [a, b, a.map((v, k) => (2 * v + b[k]) / 3), a.map((v, k) => (v + 2 * b[k]) / 3)];
  for (let i = 0; i < 16; i++) {
    const r = px[i * 4]; const g = px[i * 4 + 1]; const bl = px[i * 4 + 2];
    let best = 0; let bd = Infinity;
    for (let k = 0; k < 4; k++) { const d = (pal[k][0] - r) ** 2 + (pal[k][1] - g) ** 2 + (pal[k][2] - bl) ** 2; if (d < bd) { bd = d; best = k; } }
    idx |= best << (2 * i);
  }
  out.writeUInt16LE(c0, o + 8); out.writeUInt16LE(c1, o + 10); out.writeUInt32LE(idx >>> 0, o + 12);
}

/** RGBA -> textura DXT4 lineal 8in16 con su relleno ({ header, data }). */
function encodeDxt(rgba, width, height) {
  if (rgba.length !== width * height * 4) throw new Error('Los pixeles no coinciden con el tamano de la imagen');
  const { header, rowPitch, rows, bw, bh } = dxtHeader(width, height);
  const data = Buffer.alloc(rowPitch * rows);
  const px = new Uint8Array(64);
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      for (let y = 0; y < 4; y++) {
        for (let x = 0; x < 4; x++) {
          const sx = Math.min(bx * 4 + x, width - 1); const sy = Math.min(by * 4 + y, height - 1);
          const s = (sy * width + sx) * 4; const d = (y * 4 + x) * 4;
          px[d] = rgba[s]; px[d + 1] = rgba[s + 1]; px[d + 2] = rgba[s + 2]; px[d + 3] = rgba[s + 3];
        }
      }
      encodeBlock(px, data, by * rowPitch + bx * 16);
    }
  }
  return { header, data: swap16(data) };
}

/** Textura DXT (BC3/DXT4-5 o BC1) lineal -> RGBA. Lee la cabecera del .asset. */
function decodeTexture(header, data) {
  const f0 = header.readUInt32BE(28); const f1 = header.readUInt32BE(32); const size = header.readUInt32BE(36);
  const width = (size & 0x1fff) + 1; const height = ((size >>> 13) & 0x1fff) + 1;
  const fmt = f1 & 0x3f; const endian = (f1 >>> 6) & 3;
  if (fmt === 0x06) {
    const pitch = ((f0 >>> 22) & 0x1ff) * 128;
    const rgba = Buffer.alloc(width * height * 4);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const s = y * pitch + x * 4; const d = (y * width + x) * 4; rgba[d] = data[s + 1]; rgba[d + 1] = data[s + 2]; rgba[d + 2] = data[s + 3]; rgba[d + 3] = data[s]; }
    return { width, height, rgba };
  }
  if (fmt !== 0x14 && fmt !== 0x12) return null;
  const bc1 = fmt === 0x12; const bsz = bc1 ? 8 : 16;
  const pitch = ((f0 >>> 22) & 0x1ff) * (bc1 ? 64 : 128);
  let buf = data;
  if (endian === 1) buf = swap16(data);
  else if (endian === 2) { buf = Buffer.from(data); for (let i = 0; i + 3 < buf.length; i += 4) buf.writeUInt32LE(data.readUInt32BE(i), i); }
  const divide = !bc1 && endian === 1 && ((header.readUInt32BE(40) >>> 1) & 0xfff) === ((0) | (1 << 3) | (2 << 6) | (3 << 9)) && ((f0 >>> 2) & 0xff) === 0;
  const rgba = Buffer.alloc(width * height * 4);
  const bw = Math.ceil(width / 4); const bh = Math.ceil(height / 4);
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      const o = by * pitch + bx * bsz;
      const alpha = new Array(16).fill(255);
      let co = o;
      if (!bc1) {
        const a0 = buf[o]; const a1 = buf[o + 1];
        const pal = [a0, a1];
        if (a0 > a1) for (let k = 1; k <= 6; k++) pal.push(Math.round(((7 - k) * a0 + k * a1) / 7));
        else { for (let k = 1; k <= 4; k++) pal.push(Math.round(((5 - k) * a0 + k * a1) / 5)); pal.push(0, 255); }
        // 48 bits de indices en dos mitades de 24 (sin BigInt: mucho mas rapido en moviles)
        const lo = buf[o + 2] | (buf[o + 3] << 8) | (buf[o + 4] << 16); const hi = buf[o + 5] | (buf[o + 6] << 8) | (buf[o + 7] << 16);
        for (let i = 0; i < 8; i++) { alpha[i] = pal[(lo >>> (3 * i)) & 7]; alpha[i + 8] = pal[(hi >>> (3 * i)) & 7]; }
        co = o + 8;
      }
      const c0 = buf.readUInt16LE(co); const c1 = buf.readUInt16LE(co + 2); const idx = buf.readUInt32LE(co + 4);
      const a = from565(c0); const b = from565(c1);
      const pal = c0 > c1 ? [a, b, a.map((v, k) => (2 * v + b[k]) / 3), a.map((v, k) => (v + 2 * b[k]) / 3)] : [a, b, a.map((v, k) => (v + b[k]) / 2), [0, 0, 0]];
      for (let i = 0; i < 16; i++) {
        const x = bx * 4 + (i & 3); const y = by * 4 + (i >> 2);
        if (x >= width || y >= height) continue;
        const c = pal[(idx >>> (2 * i)) & 3]; const d = (y * width + x) * 4; const al = bc1 && c0 <= c1 && ((idx >>> (2 * i)) & 3) === 3 ? 0 : alpha[i];
        // DXT4 (alfa premultiplicado): la DLL divide por el alfa; con alfa 0 el color queda en negro
        const k = divide ? (al === 0 ? 0 : 255 / al) : 1;
        rgba[d] = Math.min(255, Math.round(c[0] * k)); rgba[d + 1] = Math.min(255, Math.round(c[1] * k)); rgba[d + 2] = Math.min(255, Math.round(c[2] * k)); rgba[d + 3] = al;
      }
    }
  }
  return { width, height, rgba };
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

/** Decodifica una entrada (caratula por defecto) a RGBA: A8R8G8B8, DXT4/5 o DXT1 lineal. null si no se puede. */
function decodeEntry(buf, slot = SLOT.cover) {
  const a = inspectAsset(buf);
  if (!a || !a[slot] || !a[slot].complete) return null;
  let cursor = DATA_START;
  for (let i = 0; i < slot; i++) if (a[i]) cursor += a[i].size;
  const o = 20 + slot * ENTRY_LEN + 12;
  return decodeTexture(buf.subarray(o, o + 52), buf.subarray(cursor, cursor + a[slot].size));
}
const decodeArgb = decodeEntry;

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

module.exports = { dxtHeader, encodeDxt, decodeTexture, decodeEntry, argbHeader, encodeArgb, buildAsset, inspectAsset, hasCover, decodeArgb, contentGames, assetName, SLOT, MAGIC, DATA_START };
