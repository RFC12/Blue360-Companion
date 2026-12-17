'use strict';
/*
 * Lectura de archivos dentro de un paquete STFS (CON/LIVE/PIRS) de la Xbox 360: perfiles, partidas, DLC...
 *
 * Sigue la misma logica que Velocity (XboxInternals/Stfs/StfsPackage.cpp): bloques de 0x1000 bytes,
 * una tabla de hash cada 0xAA bloques (1 bloque en paquetes "female", 2 en "male"), tablas de nivel 1 cada
 * 0x70E4 bloques, y la copia activa de cada tabla elegida por los bits 0x40 de la tabla superior.
 * Solo lectura: nunca se escribe en el paquete.
 */

const BLOCK = 0x1000;
const PER_TABLE = 0xaa;
const PER_L1 = 0x70e4;

const int24le = (b, o) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
const int24be = (b, o) => (b[o] << 16) | (b[o + 1] << 8) | b[o + 2];

function utf16be(buf, start, max) {
  let out = '';
  for (let i = start; i + 1 < Math.min(buf.length, start + max); i += 2) {
    const c = buf.readUInt16BE(i);
    if (c === 0) break;
    out += String.fromCharCode(c);
  }
  return out.trim();
}

class StfsReader {
  constructor(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 0xa000) throw new Error('Paquete STFS demasiado corto');
    const magic = buf.toString('latin1', 0, 4);
    if (!['CON ', 'LIVE', 'PIRS'].includes(magic)) throw new Error('No es un paquete STFS');
    this.buf = buf;
    this.magic = magic.trim();
    this.headerSize = buf.readUInt32BE(0x340);
    this.contentType = buf.readUInt32BE(0x344);
    this.titleId = buf.readUInt32BE(0x360).toString(16).toUpperCase().padStart(8, '0');
    this.displayName = utf16be(buf, 0x411, 0x80);
    // miniatura de la cabecera: en un perfil es la imagen de jugador (gamerpic), PNG de 64x64
    const thumbLen = buf.readUInt32BE(0x1712);
    this.thumbnail = thumbLen > 8 && thumbLen <= 0x4000 ? buf.subarray(0x171a, 0x171a + thumbLen) : null;
    const sep = buf[0x37b];
    this.blockSeparation = sep;
    this.sex = (~sep) & 1; // 0 = female (tablas de 1 bloque), 1 = male (2 bloques)
    this.fileTableBlockCount = buf.readUInt16LE(0x37c);
    this.fileTableBlockNum = int24le(buf, 0x37e);
    this.allocated = buf.readUInt32BE(0x395);
    this.step = this.sex === 0 ? [0xab, 0x718f] : [0xac, 0x723a];
    this.firstHashTable = (this.headerSize + 0x0fff) & 0xfffff000;
    this.topLevel = this.allocated <= PER_TABLE ? 0 : this.allocated <= PER_L1 ? 1 : 2;
    if (this.topLevel === 2) throw new Error('Paquete STFS demasiado grande para leerlo aqui');
    this._readTopTable();
    this.files = this._readFileTable();
  }

  _backingData(n) {
    const s = this.sex;
    const r = (((n + PER_TABLE) / PER_TABLE | 0) << s) + n;
    if (n < PER_TABLE) return r;
    if (n < PER_L1) return r + (((n + PER_L1) / PER_L1 | 0) << s);
    return (1 << s) + r + (((n + PER_L1) / PER_L1 | 0) << s);
  }
  _backingL0(n) {
    if (n < PER_TABLE) return 0;
    let num = (n / PER_TABLE | 0) * this.step[0];
    num += ((n / PER_L1 | 0) + 1) << this.sex;
    return (n / PER_L1 | 0) === 0 ? num : num + (1 << this.sex);
  }
  _backingL1(n) { return n < PER_L1 ? this.step[0] : (1 << this.sex) + (n / PER_L1 | 0) * this.step[1]; }

  blockAddress(n) {
    if (n >= this.allocated) throw new Error(`Bloque STFS fuera de rango (${n})`);
    return (this._backingData(n) * BLOCK) + this.firstHashTable;
  }

  _readTopTable() {
    this.top = [];
    if (this.topLevel === 0) return;
    const base = (this._backingL1(0) * BLOCK) + this.firstHashTable;
    const addr = base + ((this.blockSeparation & 2) << 0xb);
    const count = Math.ceil(this.allocated / PER_TABLE);
    for (let i = 0; i < count; i++) this.top.push({ status: this.buf[addr + i * 0x18 + 0x14] });
  }

  hashEntry(n) {
    if (n >= this.allocated) throw new Error(`Bloque STFS fuera de rango (${n})`);
    let addr = (this._backingL0(n) * BLOCK) + this.firstHashTable + (n % PER_TABLE) * 0x18;
    if (this.topLevel === 0) addr += (this.blockSeparation & 2) << 0xb;
    else addr += (this.top[(n / PER_TABLE) | 0].status & 0x40) << 6;
    return { status: this.buf[addr + 0x14], next: int24be(this.buf, addr + 0x15) };
  }

  _readFileTable() {
    const entries = [];
    let block = this.fileTableBlockNum;
    for (let x = 0; x < this.fileTableBlockCount; x++) {
      const at = this.blockAddress(block);
      for (let i = 0; i < 0x40; i++) {
        const o = at + i * 0x40;
        const nameLen = this.buf[o + 0x28];
        if ((nameLen & 0x3f) === 0) continue;
        const name = this.buf.toString('latin1', o, o + (nameLen & 0x3f));
        if (!name) break;
        entries.push({
          index: x * 0x40 + i,
          name,
          isDir: !!(nameLen & 0x80),
          consecutive: !!(nameLen & 0x40),
          blocks: int24le(this.buf, o + 0x29),
          start: int24le(this.buf, o + 0x2f),
          parent: this.buf.readUInt16BE(o + 0x32),
          size: this.buf.readUInt32BE(o + 0x34),
        });
      }
      if (x + 1 < this.fileTableBlockCount) block = this.hashEntry(block).next;
    }
    const byIndex = new Map(entries.map((e) => [e.index, e]));
    for (const e of entries) {
      const parts = [e.name];
      let p = e.parent;
      for (let guard = 0; p !== 0xffff && guard < 64; guard++) {
        const parent = byIndex.get(p);
        if (!parent) break;
        parts.unshift(parent.name);
        p = parent.parent;
      }
      e.path = parts.join('/');
    }
    return entries;
  }

  find(name) {
    const n = name.toLowerCase();
    return this.files.find((f) => !f.isDir && (f.path.toLowerCase() === n || f.name.toLowerCase() === n)) || null;
  }

  read(entryOrName) {
    const e = typeof entryOrName === 'string' ? this.find(entryOrName) : entryOrName;
    if (!e) return null;
    const out = Buffer.alloc(e.size);
    let left = e.size;
    let block = e.start;
    let pos = 0;
    for (let guard = 0; left > 0 && guard <= e.blocks + 1; guard++) {
      const len = Math.min(BLOCK, left);
      const at = this.blockAddress(block);
      this.buf.copy(out, pos, at, at + len);
      pos += len;
      left -= len;
      if (left > 0) block = e.consecutive ? block + 1 : this.hashEntry(block).next;
    }
    if (left > 0) throw new Error(`No se pudo leer ${e.name} completo`);
    return out;
  }
}

module.exports = { StfsReader, BLOCK };
