'use strict';
/*
 * Archivos RAR (tambien en varias partes y con contrasena): listar y extraer.
 *
 * Usa node-unrar-js (UnRAR oficial compilado a WebAssembly, MIT), asi funciona igual en el PC y en Android sin
 * programas externos. La extraccion va en un hilo aparte para que la app no se quede congelada con archivos de
 * varios GB.
 *
 * Partes: "juego.part1.rar, juego.part2.rar..." o "juego.rar, juego.r00, juego.r01...". Se abre la primera y UnRAR
 * va pidiendo las siguientes de la misma carpeta.
 */
const fs = require('node:fs');
const path = require('node:path');
const { Worker } = require('node:worker_threads');

/** Ruta del modulo node-unrar-js (fuera del .asar en la app instalada: los hilos no leen dentro del .asar). */
function unrarModule() {
  const p = require.resolve('node-unrar-js');
  return p.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
}

/** Si el archivo es una parte de un RAR, devuelve { first, index, group } (group: nombre comun de las partes). */
function volumeInfo(file) {
  const base = path.basename(file);
  let m = base.match(/^(.*)\.part0*(\d+)\.rar$/i);
  if (m) return { group: m[1].toLowerCase(), index: Number(m[2]) - 1, style: 'part' };
  m = base.match(/^(.*)\.r(\d\d)$/i);
  if (m) return { group: m[1].toLowerCase(), index: Number(m[2]) + 1, style: 'old' };
  m = base.match(/^(.*)\.rar$/i);
  if (m) return { group: m[1].toLowerCase(), index: 0, style: 'single' };
  return null;
}

const isArchive = (file) => /\.(rar|r\d\d)$/i.test(file);

/**
 * Agrupa una lista de rutas: de cada RAR en partes queda solo la primera, con la lista de sus partes.
 * Devuelve { archives: [{ file, volumes }], others: [rutas que no son RAR] }.
 */
function groupVolumes(paths) {
  const groups = new Map();
  const others = [];
  for (const p of paths) {
    const v = isArchive(p) && volumeInfo(p);
    if (!v) { others.push(p); continue; }
    const key = `${path.dirname(p).toLowerCase()}|${v.group}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ p, ...v });
  }
  const archives = [];
  for (const list of groups.values()) {
    // tambien las partes que estan en la carpeta aunque no se eligieran
    const dir = path.dirname(list[0].p);
    let all = list;
    try {
      const names = fs.readdirSync(dir);
      all = names.map((n) => path.join(dir, n)).filter((p) => isArchive(p)).map((p) => ({ p, ...volumeInfo(p) }))
        .filter((v) => v.group === list[0].group && (v.style === list[0].style || (list[0].style !== 'part' && v.style !== 'part')));
      if (!all.length) all = list;
    } catch (_) { /* carpeta sin permiso de lectura: lo elegido */ }
    all.sort((a, b) => a.index - b.index);
    archives.push({ file: all[0].p, volumes: all.map((v) => v.p), missingFirst: all[0].index !== 0 });
  }
  return { archives, others };
}

function rarError(e) {
  const reason = e && e.reason;
  if (reason === 'ERAR_MISSING_PASSWORD') return Object.assign(new Error('Este archivo tiene contraseña. Escríbela para continuar.'), { code: 'NEEDS_PASSWORD' });
  if (reason === 'ERAR_BAD_PASSWORD') return Object.assign(new Error('La contraseña no es correcta.'), { code: 'BAD_PASSWORD' });
  if (reason === 'ERAR_EOPEN') return Object.assign(new Error('Falta una de las partes del archivo (todas deben estar en la misma carpeta).'), { code: 'MISSING_VOLUME' });
  if (reason === 'ERAR_BAD_DATA' || reason === 'ERAR_BAD_ARCHIVE') return Object.assign(new Error('El archivo está dañado o incompleto (¿terminó la descarga?).'), { code: 'BAD_ARCHIVE' });
  if (reason === 'ERAR_UNKNOWN_FORMAT') return Object.assign(new Error('No es un archivo RAR válido.'), { code: 'BAD_ARCHIVE' });
  return e instanceof Error ? e : new Error(String(e));
}

const safeName = (name) => {
  const parts = String(name).replace(/\\/g, '/').split('/').filter((x) => x && x !== '.' && x !== '..');
  return parts.join(path.sep);
};

/** Lista el contenido: { entries: [{ name, size, dir, encrypted }], total, encrypted, headerEncrypted, volume }. */
async function list(file, { password } = {}) {
  const unrar = require(unrarModule());
  try {
    const ex = await unrar.createExtractorFromFile({ filepath: file, password: password || undefined });
    const l = ex.getFileList();
    const entries = [...l.fileHeaders].map((h) => ({ raw: h.name, name: String(h.name).replace(/\\/g, '/'), size: Number(h.unpSize) || 0, dir: !!h.flags.directory, encrypted: !!h.flags.encrypted }));
    const files = entries.filter((e) => !e.dir);
    return {
      entries, total: files.reduce((a, e) => a + e.size, 0),
      encrypted: files.some((e) => e.encrypted), headerEncrypted: !!l.arcHeader.flags.headerEncrypted, volume: !!l.arcHeader.flags.volume,
    };
  } catch (e) { throw rarError(e); }
}

/** Comprueba la contrasena sin extraer nada (prueba con el archivo mas pequeno). */
async function checkPassword(file, password) {
  const l = await list(file, { password });
  if (!l.encrypted) return true;
  const small = l.entries.filter((e) => !e.dir).sort((a, b) => a.size - b.size)[0];
  if (!small || small.size > 8 * 1048576) return true; // se vera al extraer
  const unrar = require(unrarModule());
  const tmp = require('node:os').tmpdir();
  const probe = `.360c-prueba-${process.pid}`;
  try {
    const fx = await unrar.createExtractorFromFile({ filepath: file, password, targetPath: tmp, filenameTransform: () => probe });
    const r = fx.extract({ files: [small.raw] });
    for (const f of r.files) void f;
    return true;
  } catch (e) { throw rarError(e); } finally { try { fs.unlinkSync(path.join(tmp, probe)); } catch (_) { /* nada */ } }
}

const WORKER = `
const { parentPort, workerData } = require('worker_threads');
const path = require('path');
const unrar = require(workerData.mod);
(async () => {
  try {
    const ex = await unrar.createExtractorFromFile({
      filepath: workerData.file, targetPath: workerData.target, password: workerData.password || undefined,
      filenameTransform: (n) => String(n).replace(/\\\\/g, '/').split('/').filter((x) => x && x !== '.' && x !== '..').join(path.sep),
    });
    let done = 0; let last = 0;
    const w = ex.write.bind(ex);
    ex.write = (fd, buf, size) => {
      const ok = w(fd, buf, size);
      done += size;
      const now = Date.now();
      if (now - last > 250) { last = now; parentPort.postMessage({ t: 'p', done }); }
      return ok;
    };
    const r = ex.extract();
    let n = 0;
    for (const f of r.files) { n++; parentPort.postMessage({ t: 'f', name: f.fileHeader.name, done }); }
    parentPort.postMessage({ t: 'end', done, n });
  } catch (e) { parentPort.postMessage({ t: 'err', reason: e && e.reason, message: e && e.message }); }
})();
`;

/**
 * Extrae todo en target (carpeta nueva). onProgress({ done, total, file }). cancel(): para el hilo.
 * Devuelve { files, bytes }.
 */
function extract(file, target, { password, total = 0, onProgress } = {}) {
  fs.mkdirSync(target, { recursive: true });
  let worker;
  let stop = false;
  const p = new Promise((resolve, reject) => {
    try {
      worker = new Worker(WORKER, { eval: true, workerData: { mod: unrarModule(), file, target, password } });
    } catch (_) {
      // sin hilos (algun Node empotrado): en este mismo, archivo por archivo
      worker = null;
      (async () => {
        const unrar = require(unrarModule());
        const ex = await unrar.createExtractorFromFile({ filepath: file, targetPath: target, password: password || undefined, filenameTransform: safeName });
        let done = 0; const w = ex.write.bind(ex);
        ex.write = (fd, buf, size) => { done += size; return w(fd, buf, size); };
        let n = 0;
        for (const f of ex.extract().files) {
          n++; if (onProgress) onProgress({ done, total, file: f.fileHeader.name });
          await new Promise((r) => setImmediate(r));
          if (stop) throw Object.assign(new Error('Extracción cancelada'), { code: 'CANCELLED' });
        }
        return { files: n, bytes: done };
      })().then(resolve, (e) => reject(rarError(e)));
      return;
    }
    let current = '';
    worker.on('message', (m) => {
      if (m.t === 'p' && onProgress) onProgress({ done: m.done, total, file: current });
      else if (m.t === 'f') { current = m.name; if (onProgress) onProgress({ done: m.done, total, file: m.name }); }
      else if (m.t === 'end') { resolve({ files: m.n, bytes: m.done }); worker.terminate(); }
      else if (m.t === 'err') { reject(rarError(Object.assign(new Error(m.message || 'Error al extraer'), { reason: m.reason }))); worker.terminate(); }
    });
    worker.on('error', (e) => reject(rarError(e)));
    worker.on('exit', (code) => { if (code !== 0) reject(Object.assign(new Error('Extracción cancelada'), { code: 'CANCELLED' })); });
  });
  p.cancel = () => { stop = true; if (worker) worker.terminate(); };
  return p;
}

/** Que hay dentro, a grandes rasgos, para decir que se va a instalar antes de extraer. */
function describe(entries) {
  const files = entries.filter((e) => !e.dir);
  const lower = (s) => s.toLowerCase();
  const xex = files.filter((e) => /(^|\/)default\.xex$/i.test(e.name));
  const isos = files.filter((e) => /\.iso$/i.test(e.name));
  const datas = new Set(files.filter((e) => /\.data\/data\d{4}$/i.test(e.name)).map((e) => lower(e.name.replace(/\.data\/data\d{4}$/i, ''))));
  const gods = files.filter((e) => datas.has(lower(e.name)));
  const pkgs = files.filter((e) => !/\.[a-z0-9]{1,5}$/i.test(e.name.split('/').pop()) && /\/0000[0-9a-f]000\/[^/]+$|\/000b0000\/|\/00000002\//i.test(e.name) && !datas.has(lower(e.name)));
  const kinds = [];
  if (gods.length) kinds.push('god');
  if (isos.length) kinds.push('iso');
  if (xex.length) kinds.push('xex');
  if (pkgs.length) kinds.push('pkg');
  return { kinds, gods: gods.length, isos: isos.map((e) => e.name), xex: xex.map((e) => e.name), pkgs: pkgs.length };
}

module.exports = { list, extract, checkPassword, groupVolumes, volumeInfo, isArchive, describe, safeName, unrarModule };
