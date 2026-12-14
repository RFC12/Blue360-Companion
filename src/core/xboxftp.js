'use strict';
/*
 * Cliente FTP para el servidor de Aurora / DashLaunch ("FtpDll") de la Xbox 360.
 *
 * - El servidor de la consola solo admite una conexion de datos a la vez: todas las operaciones pasan por una
 *   cola y nunca hay dos transferencias simultaneas.
 * - Los listados usan el lector tolerante de ftplist.js (la consola escribe fechas como 2009-01-01-10:10).
 * - Se manda "LIST" a secas: "LIST -a" lo interpretan algunos servidores como una carpeta llamada "-a".
 * - Las transferencias van en streaming desde y hacia el disco del PC: un juego GOD ocupa varios GB.
 * - Se guarda un registro del protocolo (la contrasena aparece como ###) para diagnosticar problemas.
 */
const ftp = require('basic-ftp');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { Writable, Readable } = require('node:stream');
const posix = path.posix;
const { parseList } = require('./ftplist');

const LOG_LINES = 400;

class Cancelled extends Error {
  constructor() { super('Transferencia cancelada'); this.cancelled = true; }
}

class XboxFtp {
  constructor() {
    this.client = null;
    this.target = null;
    this.queue = Promise.resolve();
    this.onProgress = null; // ({bytes, name, type}) de basic-ftp
    this.logLines = [];
    this.logFile = null;
    this._cancel = false;
  }

  get connected() { return !!this.client && !this.client.closed; }

  log(line) {
    const stamp = new Date().toISOString().slice(11, 19);
    const text = `${stamp} ${String(line).replace(/\r?\n$/, '')}`;
    this.logLines.push(text);
    if (this.logLines.length > LOG_LINES) this.logLines.splice(0, this.logLines.length - LOG_LINES);
    if (this.logFile) fs.appendFile(this.logFile, text + '\n', () => {});
  }

  /** Ejecuta fn en orden con el resto de operaciones. */
  run(fn) {
    const job = this.queue.then(async () => {
      if (!this.connected) {
        if (this.target && this._password) await this._open(); // reconexion silenciosa si la consola corto
        else throw new Error('No hay conexion con la consola');
      }
      return fn(this.client);
    });
    this.queue = job.catch(() => {});
    return job;
  }

  _newClient(timeout) {
    const client = new ftp.Client(timeout);
    client.parseList = parseList;
    client.availableListCommands = ['LIST'];
    client.ftp.verbose = true;
    client.ftp.log = (m) => this.log(m);
    return client;
  }

  async _open() {
    const { host, port, user } = this.target;
    const client = this._newClient(15000);
    await client.access({ host, port, user, password: this._password, secure: false });
    client.availableListCommands = ['LIST']; // access() lo reescribe tras FEAT
    client.trackProgress((info) => { if (this.onProgress) this.onProgress(info); });
    this.client = client;
  }

  async connect({ host, port = 21, user, password, timeout = 10000 }) {
    await this.disconnect();
    this.log(`--- Conectando a ${host}:${port} como ${user}`);
    const client = this._newClient(timeout);
    try {
      await client.access({ host, port, user, password, secure: false });
    } catch (err) {
      client.close();
      const msg = String((err && err.message) || err);
      this.log(`!!! ${msg}`);
      if (/530|login|password|incorrect/i.test(msg)) throw new Error('Usuario o contrasena incorrectos para el FTP de la consola');
      if (/ECONNREFUSED/.test(msg)) throw new Error(`La consola ${host} no acepta conexiones FTP en el puerto ${port}. Activa el servidor FTP en Aurora.`);
      if (/timeout|ETIMEDOUT|EHOSTUNREACH/i.test(msg)) throw new Error(`No hay respuesta de ${host}. Comprueba que la consola esta encendida y en la misma red.`);
      throw new Error(msg);
    }
    client.availableListCommands = ['LIST'];
    client.trackProgress((info) => { if (this.onProgress) this.onProgress(info); });
    this.client = client;
    this.target = { host, port, user };
    this._password = password; // solo en memoria, para reconectar
    this.queue = Promise.resolve();
    return { host, port, user };
  }

  async disconnect() {
    if (this.client) { try { this.client.close(); } catch (_) { /* ya cerrado */ } }
    this.client = null;
    this.target = null;
    this._password = null;
  }

  /** Corta la transferencia en curso. La siguiente operacion reconecta sola. */
  cancel() {
    this._cancel = true;
    if (this.client) { try { this.client.close(); } catch (_) { /* nada */ } }
  }

  async _list(c, dir) {
    try {
      return await c.list(dir);
    } catch (err) {
      // Algunos servidores solo listan la carpeta actual: CWD y luego LIST sin argumentos
      if (err.rawListing) throw err;
      this.log(`... LIST ${dir} fallo (${err.message}); probando CWD + LIST`);
      await c.cd(dir);
      const r = await c.list();
      await c.cd('/').catch(() => {});
      return r;
    }
  }

  list(dir) {
    return this.run(async (c) => {
      const items = await this._list(c, dir);
      return items
        .filter((i) => i.name !== '.' && i.name !== '..')
        .map((i) => ({
          name: i.name,
          path: posix.join(dir, i.name),
          isDir: i.isDirectory,
          size: i.size,
          modified: i.modifiedAt ? i.modifiedAt.toISOString() : (i.rawModifiedAt || null),
        }))
        .sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name, undefined, { numeric: true }) : a.isDir ? -1 : 1));
    });
  }

  /** null si no existe; si existe, {size,isDir}. Lista la carpeta padre (FtpDll no siempre implementa SIZE). */
  async stat(file) {
    const dir = posix.dirname(file);
    const name = posix.basename(file).toLowerCase();
    let items;
    try { items = await this.list(dir); } catch (_) { return null; }
    const hit = items.find((i) => i.name.toLowerCase() === name);
    return hit || null;
  }

  /** Descarga a memoria. maxBytes corta la transferencia en cuanto hay suficiente (cabeceras). */
  download(file, maxBytes = Infinity) {
    return this.run(async (c) => {
      const chunks = [];
      let total = 0;
      let aborted = false;
      const sink = new Writable({
        write(chunk, _enc, cb) {
          if (total < maxBytes) { chunks.push(chunk); total += chunk.length; }
          if (total >= maxBytes && !aborted) { aborted = true; cb(new Error('__enough__')); return; }
          cb();
        },
      });
      try {
        await c.downloadTo(sink, file);
      } catch (err) {
        if (!aborted) throw err;
        await this._reopen(); // se corto a proposito: se reconecta para seguir con un canal limpio
      }
      const buf = Buffer.concat(chunks);
      return maxBytes === Infinity ? buf : buf.subarray(0, maxBytes);
    });
  }

  async _reopen() {
    try { this.client.close(); } catch (_) { /* nada */ }
    await this._open();
  }

  async readText(file) {
    return (await this.download(file)).toString('latin1');
  }

  upload(file, data) {
    return this.run(async (c) => {
      await c.uploadFrom(Readable.from([Buffer.isBuffer(data) ? data : Buffer.from(data, 'latin1')]), file);
    });
  }

  rename(from, to) { return this.run((c) => c.rename(from, to)); }
  remove(file) { return this.run((c) => c.remove(file)); }
  removeDir(dir) { return this.run((c) => c.removeDir(dir)); }

  mkdir(dir) {
    return this.run(async (c) => {
      await c.ensureDir(dir);
      await c.cd('/');
    });
  }

  /* ---------------- Transferencias grandes desde y hacia el PC ---------------- */

  /**
   * Plan de subida: lista de {local, remote, size} para archivos y carpetas del PC.
   * dest es la carpeta de la consola donde caen (cada carpeta elegida se crea dentro con su nombre).
   */
  static async planUpload(localPaths, dest) {
    const files = [];
    const dirs = [];
    async function walk(local, remote) {
      const st = await fsp.stat(local);
      if (st.isDirectory()) {
        dirs.push(remote);
        for (const name of (await fsp.readdir(local)).sort()) await walk(path.join(local, name), posix.join(remote, name));
      } else if (st.isFile()) {
        files.push({ local, remote, size: st.size });
      }
    }
    for (const p of localPaths) await walk(p, posix.join(dest, path.basename(p)));
    return { files, dirs, total: files.reduce((a, f) => a + f.size, 0) };
  }

  /**
   * Ejecuta un plan de subida con progreso global: onProgress({done,total,file,index,count}).
   * Antes de reemplazar, cada archivo se sube como .part y se renombra al final: si se corta, no queda un juego roto
   * con el nombre bueno.
   */
  async uploadPlan(plan, onProgress) {
    this._cancel = false;
    let doneBefore = 0;
    for (const d of plan.dirs) await this.mkdir(d);
    for (let i = 0; i < plan.files.length; i++) {
      if (this._cancel) throw new Cancelled();
      const f = plan.files[i];
      const tmp = `${f.remote}.part`;
      await this.run(async (c) => {
        c.trackProgress((info) => {
          if (onProgress) onProgress({ done: doneBefore + info.bytes, total: plan.total, file: f.remote, index: i + 1, count: plan.files.length });
        });
        try {
          await c.uploadFrom(fs.createReadStream(f.local), tmp);
        } finally {
          c.trackProgress((info) => { if (this.onProgress) this.onProgress(info); });
        }
        try { await c.remove(f.remote); } catch (_) { /* no existia */ }
        await c.rename(tmp, f.remote);
      }).catch((err) => { throw this._cancel ? new Cancelled() : err; });
      doneBefore += f.size;
      if (onProgress) onProgress({ done: doneBefore, total: plan.total, file: f.remote, index: i + 1, count: plan.files.length });
    }
    return { files: plan.files.length, bytes: plan.total };
  }

  /** Plan de descarga recursivo desde la consola. */
  async planDownload(remotePaths, localDest) {
    const files = [];
    const dirs = [];
    const walk = async (remote, local, isDir, size) => {
      if (!isDir) { files.push({ remote, local, size: size || 0 }); return; }
      dirs.push(local);
      for (const it of await this.list(remote)) await walk(it.path, path.join(local, it.name), it.isDir, it.size);
    };
    for (const r of remotePaths) await walk(r.path, path.join(localDest, posix.basename(r.path)), r.isDir, r.size);
    return { files, dirs, total: files.reduce((a, f) => a + f.size, 0) };
  }

  async downloadPlan(plan, onProgress) {
    this._cancel = false;
    let doneBefore = 0;
    for (const d of plan.dirs) await fsp.mkdir(d, { recursive: true });
    for (let i = 0; i < plan.files.length; i++) {
      if (this._cancel) throw new Cancelled();
      const f = plan.files[i];
      await fsp.mkdir(path.dirname(f.local), { recursive: true });
      await this.run(async (c) => {
        c.trackProgress((info) => {
          if (onProgress) onProgress({ done: doneBefore + info.bytes, total: plan.total, file: f.remote, index: i + 1, count: plan.files.length });
        });
        try { await c.downloadTo(f.local + '.part', f.remote); } finally {
          c.trackProgress((info) => { if (this.onProgress) this.onProgress(info); });
        }
      }).catch((err) => { throw this._cancel ? new Cancelled() : err; });
      await fsp.rename(f.local + '.part', f.local);
      doneBefore += f.size;
    }
    return { files: plan.files.length, bytes: plan.total };
  }
}

module.exports = { XboxFtp, Cancelled };
