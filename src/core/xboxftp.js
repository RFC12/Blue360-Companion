'use strict';
/*
 * Cliente FTP para el servidor de Aurora / DashLaunch ("FtpDll") de la Xbox 360.
 *
 * - El servidor de la consola solo admite una conexion de datos a la vez: todas las operaciones pasan por una
 *   cola y nunca hay dos transferencias simultaneas.
 * - Los listados usan el lector tolerante de ftplist.js (la consola escribe fechas como 2009-01-01-10:10).
 * - El FTP de Aurora IGNORA la ruta de "LIST /Hdd1" y siempre devuelve la raiz. Por eso todas las operaciones
 *   entran primero en la carpeta (CWD) y luego usan nombres relativos: LIST sin argumentos, RETR nombre, STOR nombre.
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

/** Comprueba rapido si el puerto acepta conexiones (el FTP de Aurora se cierra al entrar en un juego). */
function portOpen(host, port, ms = 1500) {
  return new Promise((resolve) => {
    const s = require('net').connect({ host, port });
    const done = (v) => { clearTimeout(timer); s.destroy(); resolve(v); };
    const timer = setTimeout(() => done(false), ms);
    s.once('connect', () => done(true));
    s.once('error', () => done(false));
  });
}
function offline() {
  const e = new Error('El FTP no responde: es parte de Aurora y se cierra mientras juegas. Vuelve a Aurora para usar archivos, instalar o temas; cambiar de juego, reiniciar y apagar siguen funcionando.');
  e.code = 'FTP_OFFLINE';
  return e;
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

  /**
   * La consola se reinicio o se apago: la conexion vieja puede quedar medio abierta (sin aviso de cierre) y colgaria
   * la siguiente orden hasta su tiempo limite. Se cierra ya; la siguiente orden reconecta sola si el FTP esta abierto.
   */
  dropSession() {
    if (this.client) { try { this.client.close(); } catch (_) { /* nada */ } }
    this._cwd = null;
  }

  log(line) {
    const stamp = new Date().toISOString().slice(11, 19);
    let body = String(line).replace(/\r?\n$/, '');
    // los listados de carpetas (cientos de lineas cada vez) llenaban el registro y lo hacian lento: se resumen
    const lines = body.split(/\r?\n/);
    if (lines.length > 4) body = `${lines.slice(0, 2).join('\n')}\n... (${lines.length} lineas)`;
    const text = `${stamp} ${body}`;
    this.logLines.push(text);
    if (this.logLines.length > LOG_LINES) this.logLines.splice(0, this.logLines.length - LOG_LINES);
    if (this.logFile) {
      fs.appendFile(this.logFile, text + '\n', () => {});
      // registro de como mucho ~8 MB (se guarda el anterior como .1)
      if (!this._logCheck || Date.now() - this._logCheck > 60000) {
        this._logCheck = Date.now();
        fs.stat(this.logFile, (err, st) => { if (!err && st.size > 8 * 1048576) fs.rename(this.logFile, `${this.logFile}.1`, () => {}); });
      }
    }
  }

  /** Ejecuta fn en orden con el resto de operaciones. */
  run(fn) {
    const dropped = (e) => /ECONNRESET|EPIPE|ETIMEDOUT|ECONNABORTED|Client is closed|socket|421|Not connected|timeout/i.test(String(e && e.message));
    const job = this.queue.then(async () => {
      if (!this.connected) {
        if (this.target && this._password) {
          if (!(await portOpen(this.target.host, this.target.port || 21))) throw offline();
          await this._open(); // reconexion silenciosa si la consola corto
        }
        else throw new Error('No hay conexion con la consola');
      }
      try {
        return await fn(this.client);
      } catch (err) {
        // La consola corto la conexion (reinicio, juego lanzado, inactividad): se reconecta y se repite una vez
        if (this._cancel || !dropped(err) || !this.target || !this._password) throw err;
        this.log(`... conexion perdida (${err.message}); reconectando`);
        try { this.client.close(); } catch (_) { /* nada */ }
        if (!(await portOpen(this.target.host, this.target.port || 21))) { this.log('... el puerto 21 esta cerrado (juego en marcha)'); throw offline(); }
        let lastErr = err;
        for (let i = 0; i < 3; i++) {
          try { await this._open(); lastErr = null; break; } catch (e) { lastErr = e; await new Promise((r) => setTimeout(r, 1500)); }
        }
        if (lastErr) throw new Error('Se perdio la conexion con la consola y no responde. Comprueba que este encendida y con Aurora abierto.');
        return fn(this.client);
      }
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
    this._cwd = null;
  }

  /** Entra en dir. Primero con la ruta completa; si la consola no queda alli, carpeta a carpeta desde la raiz. */
  async _cd(c, dir) {
    const target = (posix.normalize(dir || '/').replace(/\/+$/, '') || '/');
    if (this._cwd === target) return;
    this._cwd = null;
    const here = async () => { try { return (await c.pwd()).replace(/\/+$/, '') || '/'; } catch (_) { return null; } };
    let ok = false;
    try { await c.cd(target); const p = await here(); ok = p === null || p.toLowerCase() === target.toLowerCase(); } catch (_) { ok = false; }
    if (!ok) {
      this.log(`... CWD ${target} no funciono directo; entrando carpeta a carpeta`);
      await c.cd('/');
      for (const part of target.split('/').filter(Boolean)) await c.cd(part);
    }
    this._cwd = target;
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
    this._cwd = null;
    this._rootNames = null;
    this.target = { host, port, user };
    this._password = password; // solo en memoria, para reconectar
    this.queue = Promise.resolve();
    return { host, port, user };
  }

  /**
   * Deja la consola como destino sin abrir el FTP (por ejemplo, porque hay un juego abierto y Aurora cerro su FTP).
   * La primera operacion de FTP conectara sola cuando el puerto vuelva a estar abierto.
   */
  attach({ host, port = 21, user, password }) {
    if (this.client) { try { this.client.close(); } catch (_) { /* nada */ } }
    this.client = null;
    this._cwd = null;
    this._rootNames = null;
    this.target = { host, port, user };
    this._password = password;
    this.queue = Promise.resolve();
    this.log(`--- ${host}: FTP cerrado (juego abierto); se conectara al volver a Aurora`);
    return this.target;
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
    this._cwd = null;
    if (this.client) { try { this.client.close(); } catch (_) { /* nada */ } }
  }

  async _list(c, dir) {
    const key = (items) => items.map((i) => i.name).filter((n) => n !== '.' && n !== '..').sort().join('|');
    await this._cd(c, dir);
    let items = await c.list();
    if (this._cwd === '/') { this._rootNames = key(items); return items; }
    if (this._rootNames && key(items) && key(items) === this._rootNames) {
      // La consola devolvio la raiz otra vez: se vuelve a entrar carpeta a carpeta y se repite
      this.log(`... ${dir} devolvio la raiz; reintentando carpeta a carpeta`);
      await c.cd('/');
      for (const part of dir.split('/').filter(Boolean)) await c.cd(part);
      this._cwd = posix.normalize(dir);
      items = await c.list();
      if (key(items) === this._rootNames) {
        this._cwd = null;
        throw new Error(`La consola no deja entrar en ${dir} (responde con la raiz). Revisa el registro en Ajustes > Diagnostico.`);
      }
    }
    return items;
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
  download(file, maxBytes = Infinity, onProgress = null) {
    return this.run(async (c) => {
      const chunks = [];
      let total = 0;
      if (onProgress) c.trackProgress((info) => onProgress(info.bytes));
      let aborted = false;
      const sink = new Writable({
        write(chunk, _enc, cb) {
          if (total < maxBytes) { chunks.push(chunk); total += chunk.length; }
          if (total >= maxBytes && !aborted) { aborted = true; cb(new Error('__enough__')); return; }
          cb();
        },
      });
      try {
        await this._cd(c, posix.dirname(file));
        await c.downloadTo(sink, posix.basename(file));
        if (onProgress) c.trackProgress();
      } catch (err) {
        if (onProgress) c.trackProgress();
        if (!aborted) throw err;
        await this._reopen(); // se corto a proposito: se reconecta para seguir con un canal limpio
      }
      const buf = Buffer.concat(chunks);
      return maxBytes === Infinity ? buf : buf.subarray(0, maxBytes);
    });
  }

  /** Un trozo de un archivo (REST): [start, start+length). Para leer el disco de un GOD sin bajarlo entero. */
  downloadRange(file, start, length) {
    return this.run(async (c) => {
      const chunks = []; let total = 0; let aborted = false;
      const sink = new Writable({
        write(chunk, _enc, cb) {
          if (total < length) { chunks.push(chunk); total += chunk.length; }
          if (total >= length && !aborted) { aborted = true; cb(new Error('__enough__')); return; }
          cb();
        },
      });
      try {
        await this._cd(c, posix.dirname(file));
        await c.downloadTo(sink, posix.basename(file), start);
      } catch (err) {
        if (!aborted) throw err;
        await this._reopen();
      }
      return Buffer.concat(chunks).subarray(0, length);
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
      await this._cd(c, posix.dirname(file));
      await c.uploadFrom(Readable.from([Buffer.isBuffer(data) ? data : Buffer.from(data, 'latin1')]), posix.basename(file));
    });
  }

  rename(from, to) {
    return this.run(async (c) => {
      await this._cd(c, posix.dirname(from));
      const sameDir = posix.dirname(from) === posix.dirname(to);
      await c.rename(posix.basename(from), sameDir ? posix.basename(to) : to);
    });
  }

  remove(file) {
    return this.run(async (c) => { await this._cd(c, posix.dirname(file)); await c.remove(posix.basename(file)); });
  }

  removeDir(dir) {
    return this.run(async (c) => {
      this._cwd = null;
      try { await c.removeDir(dir); } finally { this._cwd = null; }
    });
  }

  mkdir(dir) {
    return this.run(async (c) => {
      this._cwd = null;
      await c.cd('/');
      for (const part of dir.split('/').filter(Boolean)) {
        try { await c.cd(part); } catch (_) { await c.send(`MKD ${part}`); await c.cd(part); }
      }
      this._cwd = posix.normalize(dir).replace(/\/+$/, '') || '/';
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
  /**
   * Sube un plan. Con varios archivos grandes usa varias conexiones a la vez (la consola acepta varias sesiones y
   * por Wi-Fi una sola conexion se queda muy por debajo de lo que da la red). Los archivos marcados `last` (la
   * cabecera de un GOD) se suben al final, cuando todo lo demas ya esta. Cada archivo va como .part y se renombra.
   */
  async uploadPlan(plan, onProgress, { parallel = this.parallel || 3 } = {}) {
    this._cancel = false;
    for (const d of plan.dirs) await this.mkdir(d);
    const files = plan.files.map((f, i) => ({ ...f, i }));
    // varios archivos grandes, o muchos pequenos (un juego XEX tiene miles: cada uno son varias ordenes de ida y vuelta)
    const big = files.filter((f) => f.size >= 8 * 1048576).length;
    const workers = Math.max(1, Math.min(parallel, files.length > 24 ? parallel : (big || 1), files.length));
    if (workers === 1 || !this._password || !this.target) return this._uploadSerial(plan, files, onProgress);
    return this._pool({ files, total: plan.total, onProgress, workers, verb: 'subida' }, async (c, f, cdOn) => {
      const name = posix.basename(f.remote);
      await cdOn(c, posix.dirname(f.remote));
      const src = f.stream ? f.stream() : fs.createReadStream(f.local, { highWaterMark: 1048576 });
      // los pequenos van directos (sin .part ni renombrar: 3 ordenes menos por archivo); los grandes, con .part
      if (f.size < 4 * 1048576 && !f.last) { await c.uploadFrom(src, name); return; }
      await c.uploadFrom(src, `${name}.part`);
      try { await c.remove(name); } catch (_) { /* no existia */ }
      await c.rename(`${name}.part`, name);
    });
  }

  /**
   * Varias conexiones FTP a la vez sobre una lista de archivos (los mas grandes primero; los `last`, al final).
   * job(client, archivo, cdOn) hace la transferencia; el progreso suma lo de todas las conexiones.
   */
  async _pool({ files, total, onProgress, workers, verb }, job) {
    const finished = { bytes: 0, count: 0 };
    const live = new Map();
    const report = (f) => {
      if (!onProgress) return;
      let cur = 0; for (const v of live.values()) cur += v;
      onProgress({ done: finished.bytes + cur, total, file: f.remote, index: finished.count + 1, count: files.length, streams: live.size });
    };
    const clients = [];
    const open = async () => {
      const c = this._newClient(30000);
      await c.access({ host: this.target.host, port: this.target.port || 21, user: this.target.user, password: this._password, secure: false });
      c.availableListCommands = ['LIST'];
      clients.push(c);
      return c;
    };
    const cdOn = async (c, dir) => {
      const target = posix.normalize(dir || '/').replace(/\/+$/, '') || '/';
      if (c.__cwd === target) return;
      c.__cwd = null;
      let ok = false;
      try { await c.cd(target); const p = (await c.pwd()).replace(/\/+$/, '') || '/'; ok = p.toLowerCase() === target.toLowerCase(); } catch (_) { ok = false; }
      if (!ok) { await c.cd('/'); for (const part of target.split('/').filter(Boolean)) await c.cd(part); }
      c.__cwd = target;
    };
    const run1 = async (c, f, w) => {
      c.trackProgress((info) => { live.set(w, info.bytes); report(f); });
      try { await job(c, f, cdOn); } finally { c.trackProgress(); live.delete(w); }
    };
    const queue = files.filter((f) => !f.last).sort((x, y) => y.size - x.size);
    const tail = files.filter((f) => f.last);
    this.log(`--- ${verb} con ${workers} conexiones (${files.length} archivos)`);
    let opened = 0;
    const worker = async (w) => {
      let c = null;
      try { c = await open(); opened++; } catch (e) { if (w === 0) throw e; this.log(`... conexion extra ${w} no disponible: ${e.message}`); return; }
      for (;;) {
        if (this._cancel) throw new Cancelled();
        const f = queue.shift();
        if (!f) break;
        try { await run1(c, f, w); } catch (err) {
          if (this._cancel) throw new Cancelled();
          this.log(`... ${f.remote}: ${err.message}; se repite`);
          try { c.close(); } catch (_) { /* nada */ }
          c = await open();
          await run1(c, f, w);
        }
        finished.bytes += f.size; finished.count++;
        report(f);
      }
    };
    const stopAll = () => { for (const c of clients) { try { c.close(); } catch (_) { /* nada */ } } };
    const onCancel = setInterval(() => { if (this._cancel) stopAll(); }, 300);
    try {
      await Promise.all(Array.from({ length: workers }, (_, w) => worker(w)));
      if (queue.length) throw new Error('No se pudieron pasar todos los archivos');
      for (const f of tail) {
        const c = clients.find((x) => !x.closed) || await open();
        await run1(c, f, 0);
        finished.bytes += f.size; finished.count++; report(f);
      }
    } catch (err) {
      throw this._cancel ? new Cancelled() : err;
    } finally { clearInterval(onCancel); stopAll(); }
    return { files: files.length, bytes: total, streams: opened };
  }

  async _uploadSerial(plan, files, onProgress) {
    let doneBefore = 0;
    const order = [...files.filter((f) => !f.last), ...files.filter((f) => f.last)];
    for (let i = 0; i < order.length; i++) {
      if (this._cancel) throw new Cancelled();
      const f = order[i];
      await this.run(async (c) => {
        c.trackProgress((info) => {
          if (onProgress) onProgress({ done: doneBefore + info.bytes, total: plan.total, file: f.remote, index: i + 1, count: order.length });
        });
        const name = posix.basename(f.remote);
        try {
          await this._cd(c, posix.dirname(f.remote));
          await c.uploadFrom(f.stream ? f.stream() : fs.createReadStream(f.local, { highWaterMark: 1048576 }), `${name}.part`);
        } finally {
          c.trackProgress((info) => { if (this.onProgress) this.onProgress(info); });
        }
        try { await c.remove(name); } catch (_) { /* no existia */ }
        await c.rename(`${name}.part`, name);
      }).catch((err) => { throw this._cancel ? new Cancelled() : err; });
      doneBefore += f.size;
      if (onProgress) onProgress({ done: doneBefore, total: plan.total, file: f.remote, index: i + 1, count: order.length });
    }
    return { files: order.length, bytes: plan.total };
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

  async downloadPlan(plan, onProgress, { parallel = this.parallel || 3 } = {}) {
    this._cancel = false;
    let doneBefore = 0;
    for (const d of plan.dirs) await fsp.mkdir(d, { recursive: true });
    const big = plan.files.filter((f) => f.size >= 8 * 1048576).length;
    const workers = Math.max(1, Math.min(parallel, plan.files.length > 24 ? parallel : (big || 1), plan.files.length));
    if (workers > 1 && this._password && this.target) {
      return this._pool({ files: plan.files, total: plan.total, onProgress, workers, verb: 'descarga' }, async (c, f, cdOn) => {
        await fsp.mkdir(path.dirname(f.local), { recursive: true });
        await cdOn(c, posix.dirname(f.remote));
        await c.downloadTo(f.local + '.part', posix.basename(f.remote));
        await fsp.rename(f.local + '.part', f.local);
      });
    }
    for (let i = 0; i < plan.files.length; i++) {
      if (this._cancel) throw new Cancelled();
      const f = plan.files[i];
      await fsp.mkdir(path.dirname(f.local), { recursive: true });
      await this.run(async (c) => {
        c.trackProgress((info) => {
          if (onProgress) onProgress({ done: doneBefore + info.bytes, total: plan.total, file: f.remote, index: i + 1, count: plan.files.length });
        });
        try { await this._cd(c, posix.dirname(f.remote)); await c.downloadTo(f.local + '.part', posix.basename(f.remote)); } finally {
          c.trackProgress((info) => { if (this.onProgress) this.onProgress(info); });
        }
      }).catch((err) => { throw this._cancel ? new Cancelled() : err; });
      await fsp.rename(f.local + '.part', f.local);
      doneBefore += f.size;
    }
    return { files: plan.files.length, bytes: plan.total };
  }
}

module.exports = { portOpen, XboxFtp, Cancelled };
