'use strict';
/*
 * Una carpeta de juego (con default.xex) vista como si fuera un disco de Xbox 360 (XDVDFS), sin copiar nada:
 * los directorios se generan en memoria y los datos se leen de los archivos al momento. Con esto la carpeta se
 * convierte a GOD igual que una ISO (iso2god.inspect / masterHashes / partStream aceptan esta imagen).
 *
 * Disposicion: sector 32 = descriptor del volumen, luego las tablas de directorio y despues los datos de los
 * archivos, cada uno en sectores de 2 KB. Las entradas de cada directorio forman un arbol binario de busqueda
 * (ordenado como compara el kernel: mayusculas, byte a byte), encadenado hacia la derecha.
 */
const fsp = require('node:fs/promises');
const path = require('node:path');

const SECTOR = 0x800;
const MAGIC = 'MICROSOFT*XBOX*MEDIA';
const MAX_FILE = 0xFFFFFFFF;

const cmp = (a, b) => { const x = a.toUpperCase(); const y = b.toUpperCase(); return x < y ? -1 : x > y ? 1 : 0; };

async function walk(dir, depth = 0) {
  if (depth > 24) throw new Error('Demasiadas carpetas anidadas');
  const out = [];
  for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (Buffer.byteLength(e.name, 'latin1') > 255 || /[^\x20-\xff]/.test(e.name)) throw new Error(`Nombre no válido para un disco de Xbox: ${e.name}`);
    if (e.isDirectory()) out.push({ name: e.name, dir: true, children: await walk(p, depth + 1) });
    else if (e.isFile()) {
      const size = (await fsp.stat(p)).size;
      if (size > MAX_FILE) throw new Error(`${e.name} pesa más de 4 GB: no cabe en un GOD (instálalo como XEX)`);
      out.push({ name: e.name, dir: false, size, file: p });
    }
  }
  out.sort((a, b) => cmp(a.name, b.name));
  return out;
}

/** Tamano de la tabla de un directorio (las entradas no cruzan de sector). */
function tableLayout(entries) {
  let off = 0;
  const offs = [];
  for (const e of entries) {
    const len = (14 + Buffer.byteLength(e.name, 'latin1') + 3) & ~3;
    if (Math.floor(off / SECTOR) !== Math.floor((off + len - 1) / SECTOR)) off = (Math.floor(off / SECTOR) + 1) * SECTOR;
    offs.push(off); off += len;
  }
  return { offs, size: Math.max(SECTOR, Math.ceil(off / SECTOR) * SECTOR) };
}

function tableBuffer(entries, layout) {
  const buf = Buffer.alloc(layout.size, 0xFF);
  entries.forEach((e, i) => {
    const o = layout.offs[i];
    const nlen = Buffer.byteLength(e.name, 'latin1');
    buf.writeUInt16LE(0, o);
    buf.writeUInt16LE(i + 1 < entries.length ? layout.offs[i + 1] / 4 : 0, o + 2);
    buf.writeUInt32LE(e.sector, o + 4);
    buf.writeUInt32LE(e.dir ? e.tableSize : e.size, o + 8);
    buf[o + 12] = e.dir ? 0x10 : 0x20;
    buf[o + 13] = nlen;
    buf.write(e.name, o + 14, 'latin1');
    const end = (14 + nlen + 3) & ~3;
    buf.fill(0, o + 14 + nlen, o + end);
  });
  return buf;
}

/**
 * Imagen virtual de la carpeta. Devuelve { virtual, name, size, files, open() } donde open() da
 * { size, read(pos, len), close() } como una ISO abierta.
 */
async function folderImage(dir) {
  const tree = await walk(dir);
  if (!tree.some((e) => !e.dir && e.name.toLowerCase() === 'default.xex')) throw new Error('La carpeta no tiene default.xex en la raíz');
  // 1) tablas de directorio a partir del sector 33
  let next = 33;
  const tables = []; // { sector, buf }
  const rootLayout = tableLayout(tree);
  const root = { entries: tree, layout: rootLayout, sector: next };
  next += rootLayout.size / SECTOR;
  const queue = [root];
  const allFiles = [];
  for (let qi = 0; qi < queue.length; qi++) {
    for (const e of queue[qi].entries) {
      if (e.dir) {
        const lay = tableLayout(e.children);
        e.sector = next; e.tableSize = lay.size; next += lay.size / SECTOR;
        queue.push({ entries: e.children, layout: lay, sector: e.sector });
      } else allFiles.push(e);
    }
  }
  // 2) datos de los archivos
  for (const f of allFiles) { f.sector = f.size ? next : 0; next += Math.ceil(f.size / SECTOR); }
  for (const q of queue) tables.push({ start: q.sector * SECTOR, buf: tableBuffer(q.entries, q.layout) });
  const vd = Buffer.alloc(SECTOR);
  vd.write(MAGIC, 0, 'latin1');
  vd.writeUInt32LE(root.sector, 20); vd.writeUInt32LE(rootLayout.size, 24);
  vd.write(MAGIC, 0x7EC, 'latin1');
  const size = next * SECTOR;
  // segmentos ordenados para leer: [inicio, fin, de donde]
  const segs = [{ start: 32 * SECTOR, end: 33 * SECTOR, buf: vd }, ...tables.map((t) => ({ start: t.start, end: t.start + t.buf.length, buf: t.buf })),
    ...allFiles.filter((f) => f.size).map((f) => ({ start: f.sector * SECTOR, end: f.sector * SECTOR + f.size, file: f.file }))];
  segs.sort((a, b) => a.start - b.start);
  const total = allFiles.reduce((a, f) => a + f.size, 0);

  return {
    virtual: true, name: path.basename(dir), dir, size, files: allFiles.length, bytes: total,
    async open() {
      const fds = new Map();
      const fdOf = async (f) => { if (!fds.has(f)) fds.set(f, await fsp.open(f, 'r')); return fds.get(f); };
      let lastFile = null;
      return {
        size,
        async read(pos, len) {
          const end = Math.min(size, pos + len);
          const out = Buffer.alloc(Math.max(0, end - pos));
          if (!out.length) return out;
          // primer segmento que puede tocar
          let lo = 0; let hi = segs.length - 1;
          while (lo < hi) { const m = (lo + hi) >> 1; if (segs[m].end <= pos) lo = m + 1; else hi = m; }
          for (let i = lo; i < segs.length && segs[i].start < end; i++) {
            const sg = segs[i];
            const a = Math.max(pos, sg.start); const b = Math.min(end, sg.end);
            if (a >= b) continue;
            if (sg.buf) sg.buf.copy(out, a - pos, a - sg.start, b - sg.start);
            else {
              // un archivo abierto a la vez basta (se lee en orden); se cierra el anterior
              if (lastFile && lastFile !== sg.file && fds.has(lastFile)) { await fds.get(lastFile).close(); fds.delete(lastFile); }
              lastFile = sg.file;
              const fh = await fdOf(sg.file);
              let got = 0;
              while (got < b - a) {
                const { bytesRead } = await fh.read(out, a - pos + got, b - a - got, a - sg.start + got);
                if (!bytesRead) break;
                got += bytesRead;
              }
            }
          }
          return out;
        },
        async close() { for (const fh of fds.values()) await fh.close().catch(() => {}); fds.clear(); },
      };
    },
  };
}

module.exports = { folderImage };
