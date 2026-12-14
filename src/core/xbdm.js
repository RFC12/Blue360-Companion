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

/** /Hdd1/Games/X/default.xex -> Hdd:\Games\X\default.xex (nombres de unidad que usan DashLaunch y xbdm). */
function toConsolePath(ftpPath) {
  const parts = ftpPath.split('/').filter(Boolean);
  if (!parts.length) throw new Error('Ruta vacia');
  const drive = parts.shift();
  const map = { hdd1: 'Hdd', hdd: 'Hdd', game: 'Game', flash: 'Flash' };
  const d = map[drive.toLowerCase()] || drive; // Usb0, Usb1, HddX... se quedan igual
  return `${d}:\\${parts.join('\\')}`;
}

async function launch(host, ftpPath) {
  if (!/\.xex$/i.test(ftpPath)) throw new Error('Solo se pueden ejecutar archivos .xex');
  const title = toConsolePath(ftpPath);
  const dir = title.replace(/[^\\]+$/, '');
  let c;
  try {
    c = await open(host);
  } catch (_) {
    const e = new Error('La consola no tiene xbdm activo (puerto 730), asi que no se puede ejecutar desde el PC.');
    e.code = 'NO_XBDM';
    throw e;
  }
  try {
    c.sock.write(`magicboot title="${title}" directory="${dir}"\r\n`);
    const reply = await c.readLine(8000).catch(() => '200- (la consola se reinicio para lanzar el titulo)');
    if (!/^2\d\d-/.test(reply)) throw new Error(`La consola rechazo el lanzamiento: ${reply}`);
    return { title, reply };
  } finally {
    c.sock.destroy();
  }
}

module.exports = { probe, launch, toConsolePath, PORT };
