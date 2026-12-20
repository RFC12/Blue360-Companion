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
const archive = require('./archive');
const iso2god = require('./iso2god');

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

/** Una ISO: si es de Xbox 360 se instala como GOD (se convierte mientras se sube). */
async function isoUnit(p, size) {
  try {
    const info = await iso2god.inspect(p);
    return {
      type: 'iso', local: p, name: path.basename(p).replace(/\.iso$/i, ''), size: info.godSize, isoSize: size, kind: 'god', kindName: 'ISO → GOD',
      titleId: info.titleId, mediaId: info.mediaId, disc: info.disc, discs: info.discs, contentType: '00007000',
    };
  } catch (e) {
    return { type: 'unsupported', local: p, name: path.basename(p), size, warning: e.code ? e.message : `No se pudo leer la ISO: ${e.message}` };
  }
}

/** Un RAR (o sus partes): que trae dentro, o que pide contrasena. */
async function archiveUnit(a, password) {
  const packed = a.volumes.reduce((n, v) => { try { return n + fss.statSync(v).size; } catch (_) { return n; } }, 0);
  const name = path.basename(a.file).replace(/(\.part0*1)?\.rar$/i, '').replace(/\.r\d\d$/i, '');
  const base = { type: 'archive', local: a.file, volumes: a.volumes, name, packed, kind: 'rar', kindName: a.volumes.length > 1 ? `RAR · ${a.volumes.length} partes` : 'RAR' };
  if (a.missingFirst) return { ...base, size: packed, error: 'Falta la primera parte del archivo (part1 o .rar) en la misma carpeta.' };
  try {
    const l = await archive.list(a.file, { password });
    if (l.encrypted && password) await archive.checkPassword(a.file, password);
    const inner = archive.describe(l.entries);
    return { ...base, size: l.total, entries: l.entries.length, inner, encrypted: l.encrypted || l.headerEncrypted, password: password || null, needsPassword: l.encrypted && !password };
  } catch (e) {
    if (e.code === 'NEEDS_PASSWORD') return { ...base, size: packed, needsPassword: true };
    if (e.code === 'BAD_PASSWORD') return { ...base, size: packed, needsPassword: true, badPassword: true };
    return { ...base, size: packed, error: e.message };
  }
}

/** Analiza lo que el usuario arrastro o eligio y dice que es cada cosa y a donde ira. */
async function analyze(localPaths, { passwords = {} } = {}) {
  const units = [];
  const { archives, others } = archive.groupVolumes(localPaths);
  for (const a of archives) units.push(await archiveUnit(a, passwords[a.file] || passwords[path.basename(a.file)]));
  for (const p of others) {
    const st = await fs.stat(p);
    if (st.isFile()) {
      if (/\.iso$/i.test(p)) { units.push(await isoUnit(p, st.size)); continue; }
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
        units.push({ type: 'game', local: root, name: path.basename(root === p ? p : root), size: await dirSize(root), titleId, kind: 'xex', big: await bigFiles(root) });
        continue;
      }
      const pk = await findStfs(p);
      // una carpeta de descargas: RAR e ISO de dentro (un nivel)
      const inner = [];
      try {
        for (const e of await fs.readdir(p, { withFileTypes: true })) if (e.isFile() && /\.(rar|iso)$/i.test(e.name)) inner.push(path.join(p, e.name));
      } catch (_) { /* sin permiso */ }
      if (pk.length || inner.length) {
        units.push(...pk);
        if (inner.length) units.push(...await analyze(inner, { passwords }));
        continue;
      }
      units.push({ type: 'folder', local: p, name: path.basename(p), size: await dirSize(p), kind: 'folder' });
    }
  }
  return units;
}

/** Archivos de mas de 4 GB: la Xbox 360 (FATX) no los admite. */
async function bigFiles(dir, out = [], depth = 0) {
  if (depth > 6) return out;
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) await bigFiles(p, out, depth + 1);
    else if ((await fs.stat(p)).size >= 0xFFFFFFFF) out.push(path.relative(dir, p));
  }
  return out;
}

/** Nombre valido en el disco de la Xbox (FATX): 42 caracteres como mucho y sin < > : " / \\ | ? * */
function fatxName(name) {
  let n = String(name || 'Juego').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/[^\x20-\x7e]/g, '').replace(/\s+/g, ' ').trim();
  if (n.length > 42) n = n.slice(0, 42).trim();
  return n.replace(/[. ]+$/, '') || 'Juego';
}

/** Donde cae cada unidad en la consola. */
function destinationOf(u, { drive = 'Hdd1', gamesDir = '/Hdd1/Games', folder = '/Hdd1' } = {}) {
  if (u.type === 'stfs') return contentPath(drive, { titleIdHex: u.titleId, contentTypeHex: u.contentType }, path.basename(u.local));
  if (u.type === 'iso') return `/${drive}/Content/0000000000000000/${u.titleId}/00007000/${u.mediaId}`;
  if (u.type === 'archive') return `(${u.name})`;
  if (u.type === 'game') return posix.join(gamesDir, fatxName(u.name));
  return posix.join(folder, fatxName(u.name));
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
    if (u.type === 'unsupported' || u.type === 'archive') continue;
    const dest = destinationOf(u, opts);
    if (u.type === 'iso') {
      // GOD generado al vuelo: las maestras se calculan antes (opts.godPrepared[u.local])
      const prep = opts.godPrepared && opts.godPrepared[u.local];
      if (!prep) throw new Error(`Falta preparar el GOD de ${u.name}`);
      const { info, masters, header } = prep;
      dirs.add(posix.dirname(dest)); dirs.add(`${dest}.data`);
      for (let pi = 0; pi < info.parts; pi++) {
        files.push({ remote: `${dest}.data/Data${String(pi).padStart(4, '0')}`, size: iso2god.partSize(info, pi), stream: () => iso2god.partStream(info, masters, pi), label: `${u.name} (GOD ${pi + 1}/${info.parts})` });
      }
      // la cabecera al final: si se corta la subida, Aurora no ve un GOD a medias
      files.push({ remote: dest, size: header.length, stream: () => require('node:stream').Readable.from([header]), label: u.name, last: true });
      continue;
    }
    if (u.type === 'stfs') {
      dirs.add(posix.dirname(dest));
      // la cabecera de un paquete al final: Aurora no ve un GOD a medias
      if (u.dataDir) await walk(u.dataDir, `${dest}.data`);
      files.push({ local: u.local, remote: dest, size: (await fs.stat(u.local)).size, last: !!u.dataDir });
    } else {
      await walk(u.local, dest);
    }
  }
  const dirList = [...dirs].sort((a, b) => a.length - b.length);
  return { files, dirs: dirList, total: files.reduce((a, f) => a + f.size, 0) };
}

module.exports = { fatxName, analyze, plan, destinationOf, readHead, isoUnit, archiveUnit, bigFiles };
