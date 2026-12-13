'use strict';
/*
 * Cliente FTP para el servidor de Aurora / DashLaunch ("FtpDll") de la Xbox 360.
 * El servidor de la consola solo admite una conexion de datos a la vez, asi que todas las operaciones pasan
 * por una cola: nunca hay dos transferencias simultaneas.
 */
const ftp = require('basic-ftp');
const { Writable, Readable } = require('node:stream');
const posix = require('node:path').posix;

class XboxFtp {
  constructor() {
    this.client = null;
    this.target = null;
    this.queue = Promise.resolve();
    this.onProgress = null;
  }

  get connected() {
    return !!this.client && !this.client.closed;
  }

  /** Ejecuta fn en orden con el resto de operaciones. */
  run(fn) {
    const job = this.queue.then(() => {
      if (!this.connected) throw new Error('No hay conexion con la consola');
      return fn(this.client);
    });
    this.queue = job.catch(() => {});
    return job;
  }

  async connect({ host, port = 21, user, password, timeout = 10000 }) {
    await this.disconnect();
    const client = new ftp.Client(timeout);
    client.ftp.verbose = false;
    try {
      await client.access({ host, port, user, password, secure: false });
    } catch (err) {
      client.close();
      const msg = String(err && err.message || err);
      if (/530|login|password|incorrect/i.test(msg)) throw new Error('Usuario o contrasena incorrectos para el FTP de la consola');
      if (/ECONNREFUSED/.test(msg)) throw new Error(`La consola ${host} no acepta conexiones FTP en el puerto ${port}. Activa el servidor FTP en Aurora.`);
      if (/timeout|ETIMEDOUT|EHOSTUNREACH/i.test(msg)) throw new Error(`No hay respuesta de ${host}. Comprueba que la consola esta encendida y en la misma red.`);
      throw new Error(msg);
    }
    client.trackProgress((info) => { if (this.onProgress) this.onProgress(info); });
    this.client = client;
    this.target = { host, port, user };
    this._password = password; // solo en memoria, para reconectar tras cortar una descarga parcial
    this.queue = Promise.resolve();
    return { host, port, user };
  }

  async disconnect() {
    if (this.client) {
      try { this.client.close(); } catch (_) { /* ya cerrado */ }
    }
    this.client = null;
    this.target = null;
    this._password = null;
  }

  list(dir) {
    return this.run(async (c) => {
      const items = await c.list(dir);
      return items
        .filter((i) => i.name !== '.' && i.name !== '..')
        .map((i) => ({
          name: i.name,
          path: posix.join(dir, i.name),
          isDir: i.isDirectory,
          size: i.size,
          modified: i.modifiedAt ? i.modifiedAt.toISOString() : (i.rawModifiedAt || null),
        }))
        .sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name) : a.isDir ? -1 : 1));
    });
  }

  /** null si no existe; si existe, {size}. Lista la carpeta padre (FtpDll no siempre implementa SIZE). */
  stat(file) {
    return this.run(async (c) => {
      const dir = posix.dirname(file);
      const name = posix.basename(file).toLowerCase();
      let items;
      try { items = await c.list(dir); } catch (_) { return null; }
      const hit = items.find((i) => i.name.toLowerCase() === name);
      return hit ? { name: hit.name, size: hit.size, isDir: hit.isDirectory, path: posix.join(dir, hit.name) } : null;
    });
  }

  /** Descarga a memoria. maxBytes corta la transferencia en cuanto hay suficiente (cabeceras XEX). */
  download(file, maxBytes = Infinity) {
    return this.run(async (c) => {
      const chunks = [];
      let total = 0;
      let aborted = false;
      const sink = new Writable({
        write(chunk, _enc, cb) {
          if (total < maxBytes) {
            chunks.push(chunk);
            total += chunk.length;
          }
          if (total >= maxBytes && !aborted) {
            aborted = true;
            cb(new Error('__enough__'));
            return;
          }
          cb();
        },
      });
      try {
        await c.downloadTo(sink, file);
      } catch (err) {
        if (!aborted) throw err;
        // Se corto a proposito: el servidor queda en un estado incierto, se reconecta para seguir limpio
        await this.reconnectInside();
      }
      const buf = Buffer.concat(chunks);
      return maxBytes === Infinity ? buf : buf.subarray(0, maxBytes);
    });
  }

  async reconnectInside() {
    const { host, port, user } = this.target;
    try { this.client.close(); } catch (_) { /* nada */ }
    const client = new ftp.Client(10000);
    await client.access({ host, port, user, password: this._password, secure: false });
    client.trackProgress((info) => { if (this.onProgress) this.onProgress(info); });
    this.client = client;
  }

  async readText(file) {
    const buf = await this.download(file);
    return buf.toString('latin1');
  }

  upload(file, data) {
    return this.run(async (c) => {
      await c.uploadFrom(Readable.from([Buffer.isBuffer(data) ? data : Buffer.from(data, 'latin1')]), file);
    });
  }

  rename(from, to) {
    return this.run((c) => c.rename(from, to));
  }

  remove(file) {
    return this.run((c) => c.remove(file));
  }

  removeDir(dir) {
    return this.run((c) => c.removeDir(dir));
  }

  mkdir(dir) {
    return this.run(async (c) => {
      await c.ensureDir(dir);
      await c.cd('/');
    });
  }
}

module.exports = { XboxFtp };
