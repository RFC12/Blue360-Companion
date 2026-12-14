'use strict';
/*
 * Ejecutar un .xex en la consola desde el PC.
 *
 * El FTP no puede lanzar programas. Hace falta el plugin xbdm.xex (Xbox Debug Monitor) cargado por DashLaunch:
 * escucha en el puerto TCP 730 y acepta el comando de texto "magicboot". La app no trae xbdm.xex: es un archivo
 * de Microsoft y lo pone el usuario. Sin xbdm, la app lo detecta y lo explica en lugar de fallar.
 */
const net = require('node:net');

const PORT = Number(process.env.BLUE360_XBDM_PORT) || 730; // el entorno solo se usa en las pruebas

/** Abre una conexion, espera el saludo "201- connected" y devuelve el socket con un lector de lineas. */
function open(host, { port = PORT, timeout = 2500 } = {}) {
  return new Promise((resolve, reject) => {
    const sock = net.connect({ host, port });
    let buf = '';
    const waiting = [];
    const lines = [];
    const finish = (err) => { sock.destroy(); reject(err); };
    const timer = setTimeout(() => finish(new Error('xbdm no respondio')), timeout);
    sock.on('error', (e) => { clearTimeout(timer); finish(e); });
    sock.on('data', (d) => {
      buf += d.toString('latin1');
      let i;
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        if (waiting.length) waiting.shift()(line); else lines.push(line);
      }
    });
    const readLine = (ms = 5000) => new Promise((res, rej) => {
      if (lines.length) return res(lines.shift());
      const t = setTimeout(() => rej(new Error('xbdm dejo de responder')), ms);
      waiting.push((l) => { clearTimeout(t); res(l); });
    });
    readLine(timeout).then((greet) => {
      clearTimeout(timer);
      if (!/^20[01]-/.test(greet)) return finish(new Error(`Saludo inesperado de xbdm: ${greet}`));
      resolve({ sock, readLine, greet });
    }, (e) => { clearTimeout(timer); finish(e); });
  });
}

/** true si xbdm responde en la consola. */
async function probe(host) {
  try {
    const c = await open(host, { timeout: 1500 });
    c.sock.end('bye\r\n');
    c.sock.destroy();
    return true;
  } catch (_) {
    return false;
  }
}

/**
 * /Hdd1/Games/X/default.xex -> Hdd1:\Games\X\default.xex
 * xbdm usa los mismos nombres de unidad que el FTP (Hdd1, Usb0...), no los de DashLaunch (Hdd:). Asi lo hace XeCLI.
 */
function toConsolePath(ftpPath) {
  const parts = ftpPath.split('/').filter(Boolean);
  if (!parts.length) throw new Error('Ruta vacia');
  const drive = parts.shift();
  return `${drive}:\\${parts.join('\\')}`;
}

let logger = () => {};
function setLogger(fn) { logger = typeof fn === 'function' ? fn : () => {}; }

/** Ruta de dispositivo para paquetes (GOD/Arcade): \Device\Harddisk0\Partition1\... */
function toDevicePath(ftpPath) {
  const parts = ftpPath.split('/').filter(Boolean);
  const drive = parts.shift().toLowerCase();
  const dev = { hdd1: '\\Device\\Harddisk0\\Partition1', usb0: '\\Device\\Mass0', usb1: '\\Device\\Mass1', usb2: '\\Device\\Mass2' }[drive];
  if (!dev) throw new Error(`No se puede lanzar desde ${drive}`);
  return `${dev}\\${parts.join('\\')}`;
}

/** Envia un comando y devuelve {code, text, lines} (las respuestas 202 traen varias lineas hasta "."). */
async function command(host, cmd, { timeout = 6000 } = {}) {
  let c;
  try { c = await open(host); } catch (_) {
    const e = new Error('La consola no tiene xbdm activo (puerto 730).');
    e.code = 'NO_XBDM';
    throw e;
  }
  try {
    logger(`xbdm> ${cmd}`);
    c.sock.write(`${cmd}\r\n`);
    const first = await c.readLine(timeout);
    logger(`xbdm< ${first}`);
    const code = parseInt(first.slice(0, 3), 10);
    const lines = [];
    if (code === 202) {
      for (;;) { const l = await c.readLine(timeout); if (l === '.') break; lines.push(l); }
    }
    return { code, text: first.slice(5), lines };
  } finally { c.sock.destroy(); }
}

/** key=value o key="valor con espacios" -> objeto. */
function parseKv(text) {
  const out = {};
  const re = /(\w+)=("([^"]*)"|\S+)/g;
  let m;
  while ((m = re.exec(text))) out[m[1].toLowerCase()] = m[3] !== undefined ? m[3] : m[2];
  return out;
}

/** Informacion de la consola por xbdm (lo que responda; cada comando es opcional). */
async function info(host) {
  const out = {};
  const tryCmd = async (cmd) => { try { return await command(host, cmd); } catch (e) { if (e.code === 'NO_XBDM') throw e; return null; } };
  const name = await tryCmd('dbgname');
  if (name && name.code < 400) out.name = name.text;
  const sys = await tryCmd('systeminfo');
  if (sys && sys.code < 400) out.system = parseKv([sys.text, ...sys.lines].join(' '));
  const ver = await tryCmd('dmversion');
  if (ver && ver.code < 400) out.xbdmVersion = ver.text;
  const type = await tryCmd('consoletype');
  if (type && type.code < 400) out.consoleType = type.text;
  const drives = [];
  const dl = await tryCmd('drivelist');
  for (const l of (dl && dl.lines) || []) { const kv = parseKv(l); if (kv.drivename) drives.push(kv.drivename); }
  out.drives = [];
  for (const d of drives) {
    const fs = await tryCmd(`drivefreespace name="${d}:\\"`);
    if (!fs || fs.code >= 400) continue;
    const kv = parseKv([fs.text, ...fs.lines].join(' '));
    const n = (hi, lo) => (parseInt(kv[hi] || '0', 16) * 4294967296) + parseInt(kv[lo] || '0', 16);
    out.drives.push({ name: d, free: n('freetocallerhi', 'freetocallerlo'), total: n('totalbyteshi', 'totalbyteslo') });
  }
  return out;
}

/** Reinicia la consola (cold = reinicio completo; si no, vuelve al panel por defecto). */
async function reboot(host, { cold = true } = {}) {
  try {
    const r = await command(host, cold ? 'magicboot cold' : 'magicboot', { timeout: 3000 });
    return r;
  } catch (e) {
    if (e.code === 'NO_XBDM') throw e;
    return { code: 200, text: 'reiniciando' }; // la consola corta la conexion al reiniciar
  }
}

async function launch(host, ftpPath) {
  if (!/\.xex$/i.test(ftpPath)) return launchPackage(host, ftpPath);
  const title = toConsolePath(ftpPath);
  const dir = title.replace(/\\[^\\]+$/, ''); // carpeta sin barra final, como XeCLI
  let c;
  try {
    c = await open(host);
  } catch (_) {
    const e = new Error('La consola no tiene xbdm activo (puerto 730), asi que no se puede ejecutar desde el PC.');
    e.code = 'NO_XBDM';
    throw e;
  }
  try {
    const cmd = `magicboot title="${title}" directory="${dir}"`;
    logger(`xbdm> ${cmd}`);
    c.sock.write(`${cmd}\r\n`);
    const reply = await c.readLine(8000).catch(() => '200- (la consola se reinicio para lanzar el titulo)');
    logger(`xbdm< ${reply}`);
    if (!/^2\d\d-/.test(reply)) throw new Error(`La consola rechazo el lanzamiento: ${reply}`);
    return { title, reply };
  } finally {
    c.sock.destroy();
  }
}

/** Paquetes GOD/Arcade: magicboot con la ruta de dispositivo del contenedor (experimental). */
async function launchPackage(host, ftpPath) {
  const title = toConsolePath(ftpPath);
  const dir = title.replace(/\\[^\\]+$/, '');
  const r = await command(host, `magicboot title="${title}" directory="${dir}"`, { timeout: 8000 }).catch((e) => {
    if (e.code === 'NO_XBDM') throw e;
    return { code: 200, text: 'la consola se reinicio para lanzar el titulo' };
  });
  if (r.code >= 400) throw new Error(`La consola rechazo el paquete (${r.code} ${r.text}). Los GOD se inician desde Aurora.`);
  return { title, reply: r.text, experimental: true };
}

/** Cambia el nombre con el que la consola aparece en la red (xbdm lo guarda en xbdm.ini). */
async function setName(host, name) {
  const clean = String(name).replace(/["\r\n]/g, '').trim().slice(0, 20);
  if (!clean) throw new Error('Escribe un nombre');
  const r = await command(host, `dbgname name="${clean}"`);
  if (r.code >= 400) throw new Error(`xbdm no acepto el nombre (${r.code} ${r.text})`);
  return clean;
}

module.exports = { setLogger, setName, probe, launch, launchPackage, command, info, reboot, parseKv, toConsolePath, toDevicePath, PORT };
