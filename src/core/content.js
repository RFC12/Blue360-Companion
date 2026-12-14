'use strict';
/*
 * Instalacion de contenido desde el PC a la consola.
 *
 *  - Paquetes STFS (GOD, Arcade, Title Updates, DLC, temas...): se leen la cabecera y se colocan en
 *    <unidad>/Content/0000000000000000/<TitleID>/<Tipo>/<archivo>, con su carpeta <archivo>.data si la tienen (GOD).
 *  - Juegos extraidos (carpeta con default.xex): se copian enteros a la carpeta de juegos elegida.
 *  - Un .xex suelto o cualquier otra carpeta: se copian tal cual a la carpeta elegida.
 */
const fs = require('node:fs/promises');
const fss = require('node:fs');
const path = require('node:path');
const posix = path.posix;
const { parseStfs, isStfs, contentPath, HEADER_BYTES } = require('./stfs');
const { parseXex } = require('./xex');

async function readHead(file, n) {
  const fh = await fs.open(file, 'r');
  try {
    const buf = Buffer.alloc(n);
    const { bytesRead } = await fh.read(buf, 0, n, 0);
    return buf.subarray(0, bytesRead);
  } finally { await fh.close(); }
}

async function dirSize(dir) {
  let total = 0;
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    total += e.isDirectory() ? await dirSize(p) : (await fs.stat(p)).size;
  }
  return total;
}

async function stfsUnit(file) {
  const head = await readHead(file, HEADER_BYTES);
  if (!isStfs(head)) return null;
  const info = parseStfs(head);
  const dataDir = `${file}.data`;
  const hasData = fss.existsSync(dataDir) && fss.statSync(dataDir).isDirectory();
  const size = (await fs.stat(file)).size + (hasData ? await dirSize(dataDir) : 0);
  return {
    type: 'stfs', local: file, dataDir: hasData ? dataDir : null, size,
    kind: info.type, kindName: info.typeName, titleId: info.titleIdHex, contentType: info.contentTypeHex,
    name: info.displayName || info.titleName || path.basename(file),
    icon: info.titleThumbnail || info.thumbnail ? `data:image/png;base64,${(info.titleThumbnail || info.thumbnail).toString('base64')}` : null,
    warning: info.isSvod && !hasData ? `Falta la carpeta ${path.basename(file)}.data junto al archivo` : null,
  };
}

/** Busca default.xex en la carpeta o un nivel por debajo (zips que traen una carpeta dentro). */
async function findDefaultXex(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const hit = entries.find((e) => e.isFile() && e.name.toLowerCase() === 'default.xex');
  if (hit) return path.join(dir, hit.name);
  const dirs = entries.filter((e) => e.isDirectory());
  if (dirs.length === 1) {
    const sub = path.join(dir, dirs[0].name);
    const inner = (await fs.readdir(sub)).find((n) => n.toLowerCase() === 'default.xex');
    if (inner) return path.join(sub, inner);
  }
  return null;
}

/** Busca paquetes STFS dentro de una carpeta (por ejemplo una copia de Content\0000000000000000). */
async function findStfs(dir, depth = 0, out = []) {
  if (depth > 4 || out.length > 500) return out;
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!/\.data$/i.test(e.name)) await findStfs(p, depth + 1, out); }
    else if (e.isFile() && !path.extname(e.name)) {
      const u = await stfsUnit(p).catch(() => null);
      if (u) out.push(u);
    }
  }
  return out;
}

/** Analiza lo que el usuario arrastro o eligio y dice que es cada cosa y a donde ira. */
async function analyze(localPaths) {
  const units = [];
  for (const p of localPaths) {
    const st = await fs.stat(p);
    if (st.isFile()) {
      if (/\.iso$/i.test(p)) {
        units.push({ type: 'unsupported', local: p, name: path.basename(p), size: st.size, warning: 'Las ISO no se pueden copiar tal cual: conviertela a GOD (por ejemplo con Iso2God) o extraela.' });
        continue;
      }
      const s = await stfsUnit(p).catch(() => null);
      if (s) { units.push(s); continue; }
      let titleId = null;
      if (/\.xex$/i.test(p)) {
        try { titleId = parseXex(await readHead(p, 65536)).titleIdHex; } catch (_) { /* no es XEX2 valido */ }
      }
      units.push({ type: 'file', local: p, name: path.basename(p), size: st.size, titleId, kind: /\.xex$/i.test(p) ? 'xex' : 'file' });
    } else if (st.isDirectory()) {
      const xex = await findDefaultXex(p);
      if (xex) {
        let titleId = null;
        try { titleId = parseXex(await readHead(xex, 65536)).titleIdHex; } catch (_) { /* nada */ }
        const root = path.dirname(xex);
        units.push({ type: 'game', local: root, name: path.basename(root === p ? p : root), size: await dirSize(root), titleId, kind: 'xex' });
        continue;
      }
      const pk = await findStfs(p);
      if (pk.length) { units.push(...pk); continue; }
      units.push({ type: 'folder', local: p, name: path.basename(p), size: await dirSize(p), kind: 'folder' });
    }
  }
  return units;
}

/** Donde cae cada unidad en la consola. */
function destinationOf(u, { drive = 'Hdd1', gamesDir = '/Hdd1/Games', folder = '/Hdd1' } = {}) {
  if (u.type === 'stfs') return contentPath(drive, { titleIdHex: u.titleId, contentTypeHex: u.contentType }, path.basename(u.local));
  if (u.type === 'game') return posix.join(gamesDir, u.name);
  return posix.join(folder, u.name);
}

/** Convierte las unidades en un plan de subida (lista de archivos con su destino) para XboxFtp.uploadPlan. */
async function plan(units, opts) {
  const files = [];
  const dirs = new Set();
  async function walk(local, remote) {
    const st = await fs.stat(local);
    if (st.isDirectory()) {
      dirs.add(remote);
      for (const n of (await fs.readdir(local)).sort()) await walk(path.join(local, n), posix.join(remote, n));
    } else files.push({ local, remote, size: st.size });
  }
  for (const u of units) {
    if (u.type === 'unsupported') continue;
    const dest = destinationOf(u, opts);
    if (u.type === 'stfs') {
      dirs.add(posix.dirname(dest));
      files.push({ local: u.local, remote: dest, size: (await fs.stat(u.local)).size });
      if (u.dataDir) await walk(u.dataDir, `${dest}.data`);
    } else {
      await walk(u.local, dest);
    }
  }
  const dirList = [...dirs].sort((a, b) => a.length - b.length);
  return { files, dirs: dirList, total: files.reduce((a, f) => a + f.size, 0) };
}

module.exports = { analyze, plan, destinationOf, readHead };
