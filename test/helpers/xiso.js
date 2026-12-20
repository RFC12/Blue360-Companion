'use strict';
/*
 * Crea una ISO XDVDFS minima (como las "xiso" extraidas) a partir de una lista de archivos.
 * Solo para pruebas: un nivel de carpetas, arbol de directorio como cadena ordenada hacia la derecha.
 *   files: [{ name: 'default.xex', data: Buffer }] o [{ name, size, fill }] (contenido repetido, sin tenerlo en memoria)
 *   rootOffset: 0 (xsf) o 0xFD90000 (xgd2) para probar los tipos de disco.
 */
const fs = require('node:fs');

const SECTOR = 0x800;

function dirTable(entries) {
  // ordenadas por nombre sin mayusculas; cada una apunta a la siguiente por la derecha (busqueda binaria valida)
  const sorted = [...entries].sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  const recs = [];
  let off = 0;
  for (const e of sorted) {
    const len = (14 + e.name.length + 3) & ~3;
    if (Math.floor(off / SECTOR) !== Math.floor((off + len - 1) / SECTOR)) off = (Math.floor(off / SECTOR) + 1) * SECTOR;
    recs.push({ e, off, len });
    off += len;
  }
  const size = Math.max(SECTOR, Math.ceil(off / SECTOR) * SECTOR);
  const buf = Buffer.alloc(size, 0xFF);
  recs.forEach((r, i) => {
    const next = recs[i + 1];
    buf.writeUInt16LE(0, r.off);
    buf.writeUInt16LE(next ? next.off / 4 : 0, r.off + 2);
    buf.writeUInt32LE(r.e.sector, r.off + 4);
    buf.writeUInt32LE(r.e.size, r.off + 8);
    buf[r.off + 12] = r.e.dir ? 0x10 : 0x20;
    buf[r.off + 13] = r.e.name.length;
    buf.write(r.e.name, r.off + 14, 'latin1');
    for (let p = r.off + 14 + r.e.name.length; p < r.off + r.len; p++) buf[p] = 0;
  });
  return { buf, used: off };
}

async function buildXiso(out, files, { rootOffset = 0 } = {}) {
  // sectores: 32 = descriptor, 33.. = directorio raiz, luego los datos
  let next = 34 + Math.ceil(files.length * 64 / SECTOR);
  const entries = files.map((f) => {
    const size = f.data ? f.data.length : f.size;
    const e = { name: f.name, size, sector: next, src: f };
    next += Math.max(1, Math.ceil(size / SECTOR));
    return e;
  });
  const root = dirTable(entries);
  const fd = fs.openSync(out, 'w');
  try {
    const vd = Buffer.alloc(SECTOR);
    vd.write('MICROSOFT*XBOX*MEDIA', 0, 'latin1');
    vd.writeUInt32LE(33, 20); vd.writeUInt32LE(root.buf.length, 24);
    vd.write('MICROSOFT*XBOX*MEDIA', 0x7EC, 'latin1');
    fs.writeSync(fd, vd, 0, SECTOR, rootOffset + 32 * SECTOR);
    fs.writeSync(fd, root.buf, 0, root.buf.length, rootOffset + 33 * SECTOR);
    for (const e of entries) {
      const pos = rootOffset + e.sector * SECTOR;
      if (e.src.data) fs.writeSync(fd, e.src.data, 0, e.src.data.length, pos);
      else {
        const chunk = Buffer.alloc(1024 * 1024);
        for (let i = 0; i < chunk.length; i++) chunk[i] = (e.src.fill + i * 7) & 0xFF;
        for (let o = 0; o < e.size; o += chunk.length) fs.writeSync(fd, chunk, 0, Math.min(chunk.length, e.size - o), pos + o);
      }
    }
    const end = rootOffset + next * SECTOR;
    fs.ftruncateSync(fd, end);
  } finally { fs.closeSync(fd); }
  return out;
}

module.exports = { buildXiso };
