'use strict';
/*
 * Construye paquetes STFS y GPD de prueba con la misma geometria que Velocity (female o male, nivel 0 o 1),
 * para comprobar el lector. Los bloques de datos se reparten DESORDENADOS a proposito para que haya que
 * seguir la cadena de "siguiente bloque" de las tablas de hash.
 */
const BLOCK = 0x1000;

function geometry(sex, allocated) {
  const step = sex === 0 ? [0xab, 0x718f] : [0xac, 0x723a];
  const backingData = (n) => { const r = (((n + 0xaa) / 0xaa | 0) << sex) + n; return n < 0xaa ? r : r + (((n + 0x70e4) / 0x70e4 | 0) << sex); };
  const backingL0 = (n) => (n < 0xaa ? 0 : (n / 0xaa | 0) * step[0] + (((n / 0x70e4 | 0) + 1) << sex));
  const topLevel = allocated <= 0xaa ? 0 : 1;
  return { step, backingData, backingL0, topLevel };
}

function utf16(s) { const b = Buffer.alloc(s.length * 2 + 2); for (let i = 0; i < s.length; i++) b.writeUInt16BE(s.charCodeAt(i), i * 2); return b; }

/**
 * files: [{ name, data }] en la raiz. opts: { sex: 0|1, displayName, shuffle, pad (bloques extra para forzar nivel 1), copy: 0|1 }
 */
function buildStfs(files, { sex = 0, displayName = 'Tester', shuffle = true, pad = 0, copy = 0 } = {}) {
  const headerSize = 0x971a;
  const first = (headerSize + 0xfff) & 0xfffff000;
  // reparto de bloques: 0 = tabla de archivos, luego datos
  const need = files.map((f) => Math.max(1, Math.ceil(f.data.length / BLOCK)));
  const total = 1 + need.reduce((a, b) => a + b, 0) + pad;
  const order = Array.from({ length: total - 1 }, (_, i) => i + 1);
  if (shuffle) order.reverse(); // datos en orden inverso: obliga a seguir la cadena
  const g = geometry(sex, total);
  const chains = [];
  let k = 0;
  for (const n of need) { chains.push(order.slice(k, k + n)); k += n; }
  const lastData = Math.max(...Array.from({ length: total }, (_, i) => g.backingData(i)));
  const lastHash = g.backingL0(total - 1) + (g.topLevel ? 0 : 0);
  const size = first + (Math.max(lastData, lastHash, g.step[0]) + 4) * BLOCK;
  const buf = Buffer.alloc(size);
  buf.write('CON ', 0, 'latin1');
  buf.writeUInt32BE(headerSize, 0x340);
  buf.writeUInt32BE(0x00010000, 0x344);
  buf.writeUInt32BE(0xfffe07d1, 0x360);
  buf[0x379] = 0x24;
  // separacion: bit0 = 1 -> female; bit1 elige la copia de la tabla (male)
  buf[0x37b] = (sex === 0 ? 1 : 0) | (copy ? 2 : 0);
  buf.writeUInt16LE(1, 0x37c);
  buf.writeUIntLE(0, 0x37e, 3);
  buf.writeUInt32BE(total, 0x395);
  utf16(displayName).copy(buf, 0x411);
  const addr = (n) => g.backingData(n) * BLOCK + first;
  const copyOff = sex === 1 ? 0x1000 : 0; // en male la segunda copia va en el bloque siguiente
  // tabla superior (nivel 1): status 0x40 elige la copia
  if (g.topLevel === 1) {
    const topAddr = g.step[0] * BLOCK + first + ((buf[0x37b] & 2) << 0xb);
    for (let i = 0; i < Math.ceil(total / 0xaa); i++) buf[topAddr + i * 0x18 + 0x14] = copy && sex === 1 ? 0x40 : 0;
  }
  const hashAddr = (n) => {
    let a = g.backingL0(n) * BLOCK + first + (n % 0xaa) * 0x18;
    if (g.topLevel === 0) a += (buf[0x37b] & 2) << 0xb; else a += copy && sex === 1 ? copyOff : 0;
    return a;
  };
  const setNext = (n, next) => { const a = hashAddr(n); buf[a + 0x14] = 0x80; buf.writeUIntBE(next, a + 0x15, 3); };
  // tabla de archivos
  const ft = addr(0);
  files.forEach((f, i) => {
    const o = ft + i * 0x40;
    buf.write(f.name, o, 'latin1');
    buf[o + 0x28] = f.name.length & 0x3f; // no consecutivo
    buf.writeUIntLE(need[i], o + 0x29, 3);
    buf.writeUIntLE(need[i], o + 0x2c, 3);
    buf.writeUIntLE(chains[i][0], o + 0x2f, 3);
    buf.writeUInt16BE(0xffff, o + 0x32);
    buf.writeUInt32BE(f.data.length, o + 0x34);
  });
  setNext(0, 0xffffff);
  files.forEach((f, i) => {
    const ch = chains[i];
    ch.forEach((b, j) => {
      f.data.copy(buf, addr(b), j * BLOCK, Math.min(f.data.length, (j + 1) * BLOCK));
      setNext(b, j + 1 < ch.length ? ch[j + 1] : 0xffffff);
    });
  });
  return buf;
}

/** GPD con logros: [{ id, name, desc, locked, gs, unlocked, image (Buffer) }] */
function buildGpd(achs, { titleName = 'Juego de prueba' } = {}) {
  const entries = [];
  for (const a of achs) {
    const head = Buffer.alloc(0x1c);
    head.writeUInt32BE(0x1c, 0); head.writeUInt32BE(a.id, 4); head.writeUInt32BE(a.id + 100, 8); head.writeInt32BE(a.gs, 12);
    head.writeUInt32BE(a.unlocked ? 0x20000 | 2 : 2, 16);
    if (a.unlocked) { const ft = BigInt(Date.UTC(2026, 11, 14, 5, 0, 0) + 11644473600000) * 10000n; head.writeUInt32BE(Number(ft >> 32n), 0x14); head.writeUInt32BE(Number(ft & 0xffffffffn), 0x18); }
    entries.push({ ns: 1, id: a.id, data: Buffer.concat([head, utf16(a.name), utf16(a.desc || ''), utf16(a.locked || '')]) });
    if (a.image) entries.push({ ns: 2, id: a.id + 100, data: a.image });
  }
  entries.push({ ns: 1, idHi: 1, id: 0, data: Buffer.alloc(16) }); // entrada de sincronizacion: debe ignorarse
  entries.push({ ns: 5, id: 0x8000, data: utf16(titleName) });
  const tableLen = entries.length + 4;
  const freeLen = 2;
  const dataStart = 0x18 + tableLen * 0x12 + freeLen * 8;
  const parts = [];
  let off = 0;
  const table = Buffer.alloc(tableLen * 0x12);
  entries.forEach((e, i) => {
    const o = i * 0x12;
    table.writeUInt16BE(e.ns, o); table.writeUInt32BE(e.idHi || 0, o + 2); table.writeUInt32BE(e.id, o + 6);
    table.writeUInt32BE(off, o + 10); table.writeUInt32BE(e.data.length, o + 14);
    parts.push(e.data); off += e.data.length;
  });
  const head = Buffer.alloc(0x18);
  head.writeUInt32BE(0x58444246, 0); head.writeUInt32BE(0x10000, 4); head.writeUInt32BE(tableLen, 8);
  head.writeUInt32BE(entries.length, 12); head.writeUInt32BE(freeLen, 16); head.writeUInt32BE(1, 20);
  const out = Buffer.concat([head, table, Buffer.alloc(freeLen * 8), ...parts]);
  if (out.length < dataStart) throw new Error('gpd mal formado');
  return out;
}

module.exports = { buildStfs, buildGpd };
