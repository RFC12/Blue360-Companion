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
      // si vence el plazo se quita de la cola: si no, la linea siguiente se iria a esta espera ya abandonada
      const cb = (l) => { clearTimeout(t); res(l); };
      const t = setTimeout(() => { const k = waiting.indexOf(cb); if (k >= 0) waiting.splice(k, 1); rej(new Error('xbdm dejo de responder')); }, ms);
      waiting.push(cb);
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
/**
 * El plugin RPC (JRPC2/OpenRPC) guarda cada llamada en una tabla hasta que alguien recoge su resultado con
 * "consolefeatures buf_addr=...". Si nunca se recoge, tras ~34 llamadas contesta "RPC request limit reached" a todo
 * (ni cambiar de juego ni avisos) hasta reiniciar la consola: visto en el registro del 17-12-2026. Recogerlo lo libera
 * (comprobado en consola real: 48 llamadas seguidas sin error).
 */
const collecting = new Set();
function collectLater(host, token) {
  const key = `${host}:${token}`;
  if (collecting.has(key)) return;
  collecting.add(key);
  (async () => {
    try {
      for (let i = 0; i < 25; i++) {
        await new Promise((r) => setTimeout(r, i < 5 ? 300 : 1500));
        const r = await command(host, `consolefeatures buf_addr=0x${token}`, { timeout: 4000, quiet: true, collect: false }).catch(() => null);
        if (!r || !/buf_addr=/i.test(r.text || '')) return; // ya terminado (o caducado al cambiar de juego)
      }
    } finally { collecting.delete(key); }
  })();
}

async function command(host, cmd, { timeout = 6000, quiet = false, collect = true } = {}) {
  const log = quiet ? () => {} : logger;
  let c;
  try { c = await open(host); } catch (_) {
    const e = new Error('La consola no tiene xbdm activo (puerto 730).');
    e.code = 'NO_XBDM';
    throw e;
  }
  try {
    log(`xbdm> ${cmd}`);
    c.sock.write(`${cmd}\r\n`);
    const first = await c.readLine(timeout);
    log(`xbdm< ${first}`);
    const code = parseInt(first.slice(0, 3), 10);
    const lines = [];
    if (code === 202) {
      for (;;) { const l = await c.readLine(timeout); if (l === '.') break; lines.push(l); }
    }
    const text = first.slice(5);
    if (collect && /^consolefeatures /.test(cmd) && !/buf_addr=/.test(cmd)) {
      const m = /^buf_addr=([0-9A-Fa-f]+)\s*$/.exec(text.trim());
      if (m) collectLater(host, m[1]);
    }
    return { code, text, lines };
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
  if (!/\.xex$/i.test(ftpPath)) {
    // xbdm responde "200- OK" a un paquete GOD/Arcade pero no puede abrir contenedores: no se envia para no enganar
    const e = new Error('Los juegos GOD y Arcade son paquetes y xbdm no puede abrirlos (contesta OK, pero la consola no lo inicia). Abrelos desde Aurora.');
    e.code = 'PACKAGE';
    throw e;
  }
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

/* ---------------- JRPC2 (plugin que se carga junto a xbdm) ----------------
 * Comandos "consolefeatures ver=2" tal como los usa XeCLI: tipo 16 = TitleID en ejecucion, 15 = temperatura,
 * 11 = apagar, 12 = notificacion en pantalla. */
const hexText = (s) => Buffer.from(String(s), 'latin1').toString('hex').toUpperCase();

async function jrpc(host) {
  try {
    const r = await command(host, 'consolefeatures ver=2 type=16 params="A\\0\\A\\0\\"', { timeout: 4000 });
    const v = (r.text || '').trim().split(/\s+/).pop();
    if (r.code !== 200 || !/^(0x)?[0-9a-f]{1,8}$/i.test(v)) return { available: false };
    const out = { available: true, titleId: parseInt(v, 16).toString(16).toUpperCase().padStart(8, '0'), temps: {} };
    const names = ['cpu', 'gpu', 'edram', 'mb'];
    for (let i = 0; i < 4; i++) {
      const t = await command(host, `consolefeatures ver=2 type=15 params="A\\0\\A\\1\\1\\${i}\\"`, { timeout: 4000 }).catch(() => null);
      const tv = t && t.code === 200 ? parseInt((t.text || '').trim().split(/\s+/).pop(), 16) : NaN;
      if (tv >= 1 && tv <= 125) out.temps[names[i]] = tv;
    }
    return out;
  } catch (e) {
    if (e.code === 'NO_XBDM') return { available: false, noXbdm: true };
    return { available: false };
  }
}

async function shutdown(host) {
  const r = await command(host, 'consolefeatures ver=2 type=11 params="A\\0\\A\\0\\"', { timeout: 4000 }).catch((e) => {
    if (e.code === 'NO_XBDM') throw e;
    return { code: 200, text: 'apagando' }; // la consola corta la conexion al apagarse
  });
  if (r.code >= 400) throw new Error(`La consola no acepto el apagado (${r.code} ${r.text}). Hace falta JRPC2.`);
  return true;
}

async function notify(host, message) {
  const msg = String(message).replace(/[^\x20-\x7e]/g, '').slice(0, 120);
  if (!msg) return false;
  const r = await command(host, `consolefeatures ver=2 type=12 params="A\\0\\A\\2\\2/${msg.length}\\${hexText(msg)}\\1\\0\\"`, { timeout: 4000 }).catch(() => null);
  return !!(r && r.code < 400);
}

/**
 * Aviso en la tele con icono y texto Unicode: XNotifyQueueUI (xam.xex 656) con el texto en UTF-16.
 * Comprobado en consola real (17-12-2026) dentro de un juego y en Aurora. Iconos: tabla de XNotify (0 logo Xbox,
 * 14 cara feliz, 27 logro, 34 consola...). Si falla, se usa el aviso sencillo (solo ASCII).
 */
const NOTIFY_ICONS = [0, 4, 14, 16, 23, 27, 31, 34, 39, 42, 55, 59];
async function notifyEx(host, message, iconId = 0) {
  const msg = String(message).replace(/[\u0000-\u001f]/g, ' ').slice(0, 120);
  if (!msg) return false;
  const icon = NOTIFY_ICONS.includes(Number(iconId)) ? Number(iconId) : 0;
  const w = Buffer.alloc((msg.length + 1) * 2);
  for (let i = 0; i < msg.length; i++) w.writeUInt16BE(msg.charCodeAt(i), i * 2);
  const r = await command(host, `consolefeatures ver=2 type=0 module="xam.xex" ord=656 as=0 params="A\\0\\A\\5\\1\\${icon}\\1\\255\\1\\2\\7/${w.length}\\${w.toString('hex').toUpperCase()}\\1\\0\\"`, { timeout: 4000 }).catch(() => null);
  if (r && r.code < 400) return true;
  return notify(host, msg);
}

/** Panel oficial de Xbox (dash.xex en la flash). Experimental: no comprobado en consola. */
function officialDash(host) {
  return command(host, 'magicboot title="\\Device\\Flash\\dash.xex" directory="\\Device\\Flash"', { timeout: 5000 })
    .catch((e) => { if (e.code === 'NO_XBDM') throw e; return { code: 200, text: 'reiniciando' }; });
}

/** Ruta de la consola (Hdd1:\..., \Device\Harddisk0\Partition1\...) -> ruta FTP (/Hdd1/...). */
function fromConsolePath(p) {
  if (!p) return null;
  let s = String(p).replace(/\//g, '\\');
  const dev = [[/^\\Device\\Harddisk0\\Partition1\\?/i, 'Hdd1'], [/^\\Device\\Mass(\d)(?:\\[^\\]*Partition\d)?\\?/i, null], [/^\\Device\\Flash\\?/i, 'Flash'], [/^\\Device\\Cdrom0\\?/i, 'Dvd']];
  for (const [re, name] of dev) {
    const m = s.match(re);
    if (m) return `/${name || `Usb${m[1]}`}/${s.slice(m[0].length).split('\\').filter(Boolean).join('/')}`;
  }
  const m = s.match(/^([A-Za-z0-9]+):\\?(.*)$/);
  if (m) {
    const d = { hdd: 'Hdd1', usb: 'Usb0', game: 'Game' }[m[1].toLowerCase()] || m[1];
    return `/${d}/${m[2].split('\\').filter(Boolean).join('/')}`;
  }
  return null;
}

/**
 * Lo que se esta ejecutando ahora: "xbeinfo running" (ruta del .xex) y, si JRPC2 esta cargado, el TitleID.
 * Si es un juego GOD/Arcade, la ruta es la del paquete. Devuelve null si no hay xbdm.
 */
const PANEL_TITLES = new Set(['FFFE07D1', 'FFFE07DE', 'FFFF0055', 'FFFE0000']);
async function running(host) {
  let r;
  try { r = await command(host, 'xbeinfo running', { timeout: 4000, quiet: true }); } catch (e) { if (e.code === 'NO_XBDM') return null; throw e; }
  let name = null;
  for (const l of [r.text, ...(r.lines || [])]) { const kv = parseKv(l || ''); if (kv.name) { name = kv.name; break; } }
  const out = { consolePath: name, path: fromConsolePath(name), titleId: null };
  // El plugin RPC a veces esta ocupado justo al cargar un juego ("error=..."): se reintenta antes de darlo por ausente
  let v = '';
  let busy = false;
  for (let i = 0; i < 3; i++) {
    const j = await command(host, 'consolefeatures ver=2 type=16 params="A\\0\\A\\0\\"', { timeout: 3000, quiet: true }).catch(() => null);
    const txt = j && j.code === 200 ? (j.text || '').trim() : '';
    v = txt.split(/\s+/).pop();
    if (/^(0x)?[0-9a-f]{1,8}$/i.test(v)) { busy = false; break; }
    busy = /^error=|buf_addr=/i.test(txt);
    if (!busy) break; // sin plugin xbdm contesta "unknown command": no se insiste
    await wait(350);
  }
  const valid = /^(0x)?[0-9a-f]{1,8}$/i.test(v);
  out.jrpc = valid || busy;
  if (valid && parseInt(v, 16)) out.titleId = parseInt(v, 16).toString(16).toUpperCase().padStart(8, '0');
  const file = (out.path || '').split('/').pop().toLowerCase();
  const dashPath = /^(aurora|fsd|freestyle|dash|xshell)\.xex$/i.test(file) || /\/aurora[^/]*\//i.test(out.path || '');
  // Con JRPC2/OpenRPC manda el TitleID: un juego GOD/Arcade puede no dar una ruta util en xbeinfo.
  // TitleID 0 (Aurora/FSD) o los del panel = panel; cualquier otro = juego en curso. Plugin ocupado: por la ruta.
  out.isDash = valid ? (!out.titleId || PANEL_TITLES.has(out.titleId)) : (dashPath || /\\Device\\Flash\\dash\.xex$/i.test(name || ''));
  return out;
}

/**
 * Abre un .xex llamando a XamLoaderLaunchTitle (xam.xex, ordinal 0x1A4) por JRPC2.
 * Es como lo hacen los lanzadores caseros: funciona tambien con un juego abierto, donde magicboot contesta OK pero no hace nada.
 * Ruta en formato de dispositivo (\Device\Harddisk0\Partition1\...), con su 0 final.
 */
async function xamLaunch(host, ftpPath) {
  const dev = toDevicePath(ftpPath);
  const cmd = `consolefeatures ver=2 type=0 system module="xam.xex" ord=420 as=0 params="A\\0\\A\\2\\7/${dev.length + 1}\\${hexText(dev)}00\\1\\0\\"`;
  const r = await command(host, cmd, { timeout: 5000 }).catch((e) => {
    if (e.code === 'NO_XBDM') throw e;
    return { code: 200, text: 'cambiando' }; // al cerrarse el juego la respuesta puede no llegar
  });
  if (r.code >= 400) throw new Error(`JRPC2 no pudo abrir el juego (${r.code} ${r.text})`);
  return true;
}

/**
 * XamLoaderLaunchTitleEx (xam.xex 421): (ruta del .xex, carpeta que se monta como game:, linea de comandos, flags).
 * Es lo que usa Aurora. Comprobado en consola real (14-12-2026): cambia de un juego a otro en ~2,5 s y saca la consola
 * del panel de Xbox, donde magicboot y XamLoaderLaunchTitle (420, sin carpeta de montaje) no hacen nada.
 */
async function xamLaunchEx(host, ftpPath) {
  const dev = toDevicePath(ftpPath);
  const mnt = dev.replace(/\\[^\\]+$/, '');
  const cmd = `consolefeatures ver=2 type=1 system module="xam.xex" ord=421 as=0 params="A\\0\\A\\4\\7/${dev.length + 1}\\${hexText(dev)}00\\7/${mnt.length + 1}\\${hexText(mnt)}00\\1\\0\\1\\0\\"`;
  const r = await command(host, cmd, { timeout: 5000 }).catch((e) => {
    if (e.code === 'NO_XBDM') throw e;
    return { code: 200, text: 'cambiando' };
  });
  if (r.code >= 400) throw new Error(`El plugin RPC no pudo abrir el juego (${r.code} ${r.text})`);
  return true;
}

/**
 * Cierra Aurora pasando al panel oficial de Xbox (XamLoaderLaunchTitleEx con \Device\Flash\dash.xex). Sirve para
 * editar las bases de datos de Aurora (las tiene abiertas mientras corre). Devuelve el estado al llegar.
 */
async function toOfficialDash(host) {
  const dev = '\\Device\\Flash\\dash.xex'; const mnt = '\\Device\\Flash';
  const cmd = `consolefeatures ver=2 type=1 system module="xam.xex" ord=421 as=0 params="A\\0\\A\\4\\7/${dev.length + 1}\\${hexText(dev)}00\\7/${mnt.length + 1}\\${hexText(mnt)}00\\1\\0\\1\\0\\"`;
  await command(host, cmd, { timeout: 5000 }).catch((e) => { if (e.code === 'NO_XBDM') throw e; });
  const deadline = Date.now() + 25000;
  while (Date.now() < deadline) {
    await wait(1500);
    const r = await running(host).catch(() => null);
    if (r && r.consolePath && !/aurora\.xex$/i.test(r.consolePath)) return r;
  }
  throw new Error('La consola no salio de Aurora');
}

/** magicboot con ruta de dispositivo (no depende de que Hdd1: exista dentro del juego). */
async function launchDevice(host, ftpPath) {
  const dev = toDevicePath(ftpPath);
  const dir = dev.replace(/\\[^\\]+$/, '');
  return command(host, `magicboot title="${dev}" directory="${dir}"`, { timeout: 5000 }).catch((e) => {
    if (e.code === 'NO_XBDM') throw e;
    return { code: 200, text: 'cambiando' };
  });
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** TitleID en ejecucion por JRPC2 (una sola orden, rapida). null si no responde. */
async function titleNow(host) {
  const j = await command(host, 'consolefeatures ver=2 type=16 params="A\\0\\A\\0\\"', { timeout: 2000, quiet: true }).catch(() => null);
  const v = j && j.code === 200 ? (j.text || '').trim().split(/\s+/).pop() : '';
  return /^(0x)?[0-9a-f]{1,8}$/i.test(v) ? parseInt(v, 16).toString(16).toUpperCase().padStart(8, '0') : null;
}

/**
 * Espera a que cambie lo que se ejecuta. Con JRPC2 se mira solo el TitleID cada 400 ms (una orden);
 * sin JRPC2, la ruta del .xex cada segundo. Devuelve el nuevo estado o null si no cambio a tiempo.
 */
async function waitChange(host, before, ms) {
  const tid0 = (before && before.titleId) || '00000000';
  const path0 = ((before && before.path) || '').toLowerCase();
  const fast = !!(before && before.jrpc);
  const end = Date.now() + ms;
  let n = 0;
  while (Date.now() < end) {
    await wait(fast ? 400 : 1000);
    n++;
    if (fast) {
      const tid = await titleNow(host);
      // durante la carga xbdm a veces no contesta: se sigue esperando
      if (tid && tid !== tid0) return (await running(host).catch(() => null)) || { titleId: tid };
      if (n % 5 !== 0) continue; // cada 2 s se mira tambien la ruta (juegos con el mismo TitleID)
    }
    const now = await running(host).catch(() => null);
    if (now && now.path && now.path.toLowerCase() !== path0) return now;
  }
  return null;
}

/** Ultimos dos segmentos de una ruta (carpeta\archivo), en minusculas, sea ruta FTP, de consola o de dispositivo. */
function pathTail(p) { return String(p || '').replace(/\//g, '\\').toLowerCase().split('\\').filter(Boolean).slice(-2).join('\\'); }

/**
 * Espera a que la consola "aterrice" tras una orden de lanzar: devuelve { ok: true, now } cuando hay un juego distinto
 * del de antes (o la ruta pedida, si lo pedido es el panel); { ok: false, now } si acaba en el panel (Aurora o el
 * panel de Xbox) y se queda ahi unos segundos: eso es que el juego nuevo no arranco y la consola volvio al panel;
 * null si no cambio nada.
 */
async function waitLanded(host, before, ms, target) {
  const wantPanel = /(aurora|dash)\.xex$/i.test(String(target || ''));
  const tail = pathTail(target);
  const deadline = Date.now() + ms;
  let panelSince = 0;
  let last = null;
  while (Date.now() < deadline) {
    const now = await waitChange(host, last || before, Math.min(deadline - Date.now(), last ? 1500 : ms)) || (last ? await running(host).catch(() => null) : null);
    if (!now) { if (!last) return null; continue; }
    last = now;
    // entre un titulo y otro xbdm no da ni ruta ni TitleID, o da un ayudante del sistema (\Device\Flash\lhelper.xex):
    // no es haber llegado, se sigue esperando
    if ((!now.consolePath && !now.path && !now.titleId) || /^\\Device\\Flash\\(?!dash\.xex)/i.test(now.consolePath || '')) { await wait(500); continue; }
    const onTarget = tail && now.path && pathTail(now.path) === tail;
    if (onTarget || (!wantPanel && !now.isDash)) return { ok: true, now };
    if (now.isDash) {
      if (wantPanel && /(aurora|dash)\.xex$/i.test(now.consolePath || now.path || '')) return { ok: true, now };
      panelSince = panelSince || Date.now();
      if (Date.now() - panelSince >= 4500) return { ok: false, now };
      await wait(700);
    }
  }
  if (!last || (!last.consolePath && !last.path && !last.titleId)) return null;
  return { ok: !last.isDash || (wantPanel && !!(last.consolePath || last.path)), now: last };
}

/**
 * Abre un paquete GOD o Arcade (contenedor STFS) con XamContentLaunchImageFromFileInternal (xam.xex, ordinal 599):
 * (ruta del contenedor, "default.xex"). Es la funcion del sistema para lanzar contenido empaquetado.
 */
async function contentLaunch(host, ftpPath, form = 'device') {
  const p = form === 'device' ? toDevicePath(ftpPath) : toConsolePath(ftpPath);
  const xex = 'default.xex';
  const cmd = `consolefeatures ver=2 type=1 system module="xam.xex" ord=599 as=0 params="A\\0\\A\\2\\7/${p.length + 1}\\${hexText(p)}00\\7/${xex.length + 1}\\${hexText(xex)}00\\"`;
  // Se espera la respuesta de la funcion (codigo Win32): si el juego arranca, el titulo cambia y el testigo caduca
  const r = await rpcResult(host, cmd, { timeout: 4000 }).catch((e) => {
    if (e.code === 'NO_XBDM') throw e;
    return { code: 200, text: 'cambiando' };
  });
  if (r.code >= 400) throw new Error(`El plugin RPC no pudo abrir el paquete (${r.code} ${r.text})`);
  const n = /^[0-9A-Fa-f]{1,8}$/.test(r.text) ? parseInt(r.text, 16) : null;
  if (n === 5) {
    // Comprobado en consola real: un GOD con licencia de otra consola/perfil (no la "sin restricciones" de los GOD
    // hechos desde tu disco) da ERROR_ACCESS_DENIED. DashLaunch lo permite con licpatch.
    const e = new Error('La consola no deja abrir este paquete: su licencia es de otra consola o de otro perfil (no la libre de los GOD hechos desde tu disco). Se puede abrir activando "licpatch" en DashLaunch.');
    e.code = 'LICENSE'; throw e;
  }
  if (n === 2 || n === 3) { const e = new Error('La consola no encuentra el paquete o su carpeta .data (Data0000...).'); e.code = 'NOT_FOUND'; throw e; }
  return r;
}

/** Licencia de un paquete (cabecera CON/LIVE/PIRS): libre (FFFF...) o atada a una consola o perfil. */
function packageLicense(header) {
  if (!header || header.length < 0x22c + 16) return null;
  const entries = [];
  for (let i = 0; i < 16; i++) {
    const o = 0x22c + i * 16;
    const id = header.subarray(o, o + 8).toString('hex');
    if (/^0+$/.test(id)) continue;
    entries.push(id);
  }
  return { entries, free: entries.some((id) => id === 'ffffffffffffffff') };
}

const isPackage = (p) => !/\.xex$/i.test(p || '');
const fresh = (h) => h && h.at && Date.now() - h.at < 15000;

/**
 * Abre un juego aunque haya otro en marcha, lo mas rapido posible.
 * - .xex desde Aurora: magicboot (inmediato, comprobado en la consola).
 * - .xex dentro de un juego: JRPC2 XamLoaderLaunchTitle (magicboot se ignora alli); si no cambia, magicboot con ruta de dispositivo.
 * - GOD/Arcade: JRPC2 XamContentLaunchImageFromFileInternal, desde Aurora o desde un juego.
 * `hint` es el ultimo estado que ya conoce la interfaz (evita una consulta antes de lanzar).
 */
async function smartLaunch(host, ftpPath, { waitMs = 12000, hint = null, home = null, learned = null } = {}) {
  // El estado se consulta siempre al momento (2 ordenes, unos milisegundos): el que guarda la interfaz puede tener
  // varios segundos y ser de antes de que el juego terminara de cargar, que era lo que hacia fallar el cambio.
  let before = (await running(host).catch(() => null)) || (fresh(hint) ? hint : null);
  // sin respuesta del plugin RPC justo ahora (un juego recien cargado lo tiene ocupado): se vuelve a mirar
  if (before && !before.jrpc && (isPackage(ftpPath) || !before.isDash)) {
    for (let i = 0; i < 3 && !before.jrpc; i++) { await wait(900); before = (await running(host).catch(() => null)) || before; }
  }
  if (!before) { const e = new Error('xbdm no responde: comprueba que la consola esta encendida'); e.code = 'NO_XBDM'; throw e; }
  const inGame = !before.isDash;
  // ya esta abierto lo que se pide (p. ej. volver a Aurora estando en Aurora): nada que hacer
  if (before.path && pathTail(before.consolePath || before.path) === pathTail(ftpPath)) return { method: 'already', inGame, now: before, tries: [] };
  // un GOD/Arcade en marcha se ve como \Device\Package_...: se compara el TitleID de la cabecera del paquete
  // (abrir el mismo paquete otra vez hace que la consola conteste "no encontrado")
  if (isPackage(ftpPath) && inGame && before.titleId) {
    const inPath = /\/([0-9A-F]{8})\/[0-9A-F]{8}\/[^/]+$/i.exec(ftpPath);
    let same = inPath && inPath[1].toUpperCase() === before.titleId;
    if (!same && /^\\Device\\Package_/i.test(before.consolePath || '')) {
      // un paquete montado esta bloqueado: si no se puede leer, es el que esta en marcha
      const head = await getFilePart(host, toConsolePath(ftpPath), 0x360, 4).catch((e) => (e.code === 414 ? 'locked' : null));
      same = head === 'locked' || (Buffer.isBuffer(head) && head.length === 4 && head.readUInt32BE(0).toString(16).toUpperCase().padStart(8, '0') === before.titleId);
    }
    if (same) return { method: 'already', inGame, now: before, tries: [] };
  }
  const tries = [];
  let state = before; // donde esta la consola ahora (cambia si un intento la deja en el panel)
  let fellToPanel = false;
  const attempt = async (method, fn, ms) => {
    tries.push(method);
    await fn();
    const r = await waitLanded(host, state, ms, ftpPath);
    if (!r) return null; // nada cambio: se prueba el siguiente metodo
    if (r.ok) return { method, inGame, now: r.now, tries };
    // El juego anterior se cerro pero el nuevo no arranco y la consola volvio al panel (Aurora o el de Xbox).
    // Desde el panel magicboot si funciona: se sigue desde ahi.
    fellToPanel = true;
    state = r.now;
    return null;
  };
  // Con plugin RPC: XamLoaderLaunchTitleEx (funciona en Aurora, dentro de un juego y en el panel de Xbox);
  // magicboot (solo funciona en Aurora) y XamLoaderLaunchTitle quedan de respaldo.
  const fromPanel = async () => (state.jrpc
    ? (await attempt('jrpc-ex', () => xamLaunchEx(host, ftpPath), waitMs))
      || (await attempt('magicboot', () => launch(host, ftpPath), 7000))
    : await attempt('magicboot', () => launch(host, ftpPath), waitMs));
  const pair = `${before.isDash ? 'dash' : /^\\Device\\Package_/i.test(before.consolePath || '') ? 'pkg' : 'xex'}>${isPackage(ftpPath) ? 'pkg' : 'xex'}`;
  async function viaAurora() {
    try {
      // un paquete que de verdad no esta no justifica cerrar el juego
      if (isPackage(ftpPath)) {
        const parent = toConsolePath(ftpPath).replace(/\\[^\\]+$/, '');
        const name = ftpPath.split('/').pop().toLowerCase();
        const list = await dirlist(host, parent).catch(() => null);
        if (list && !list.some((f) => f.name.toLowerCase() === name)) { const e = new Error('La consola no encuentra el paquete.'); e.code = 'NOT_FOUND'; throw e; }
      }
      const h = typeof home === 'function' ? await home() : home;
      if (!h) return null;
      tries.push('via-aurora');
      await xamLaunchEx(host, h);
      const atHome = await waitLanded(host, state, 15000, h);
      if (!(atHome && atHome.now && atHome.now.isDash)) return null;
      state = atHome.now;
      await wait(6000); // nada de ordenes RPC mientras Aurora arranca
      state = (await running(host).catch(() => null)) || state;
      const rr = isPackage(ftpPath)
        ? await attempt('jrpc-content-aurora', () => contentLaunch(host, ftpPath, 'device'), waitMs)
        : await fromPanel();
      if (!rr) fellToPanel = true;
      return rr;
    } catch (e) { if (e.code === 'LICENSE' || e.code === 'NOT_FOUND') throw e; return null; }
  }
  let r = null;
  // lo aprendido en esta consola: si entre estos dos formatos solo funciono pasar por Aurora, se va directo (sin los
  // 12-20 s de esperar a que el intento directo no haga nada)
  if (inGame && home && (before.jrpc) && learned && learned[pair] === 'via-aurora') r = await viaAurora();
  if (r) return { ...r, pair };
  if (isPackage(ftpPath)) {
    if (!before.jrpc) {
      const e = new Error('Para abrir juegos GOD y Arcade desde la app hace falta un plugin RPC (JRPC2 u OpenRPC) cargado en DashLaunch.');
      e.code = 'NEED_JRPC'; throw e;
    }
    // si la consola rechaza el paquete (licencia, no existe) no tiene sentido probar mas formas
    const hard = (e) => { if (e.code === 'LICENSE' || e.code === 'NOT_FOUND') throw e; };
    r = (await attempt('jrpc-content', () => contentLaunch(host, ftpPath, 'device').catch(hard), waitMs))
      // dentro de un juego la forma "unidad" contesta "no encontrado" aunque el paquete exista (consola real, 17-12):
      // no se usa ahi; si la de dispositivo no cambia nada, se pasa por Aurora
      || (inGame ? null : await attempt('jrpc-content-drive', () => contentLaunch(host, ftpPath, 'drive'), 8000))
      || (fellToPanel ? await attempt('jrpc-content-panel', () => contentLaunch(host, ftpPath, 'device'), waitMs) : null);
  } else if (!inGame) {
    r = await fromPanel();
  } else {
    // Dentro de un juego: JRPC2/OpenRPC; si deja la consola en el panel, se abre desde ahi; si no hizo nada,
    // magicboot con ruta de dispositivo y un ultimo intento por JRPC
    if (before.jrpc) r = await attempt('jrpc-ex', () => xamLaunchEx(host, ftpPath), waitMs);
    if (!r && fellToPanel) r = await fromPanel();
    if (!r && !fellToPanel && before.jrpc) r = await attempt('jrpc', () => xamLaunch(host, ftpPath), waitMs);
    if (!r && fellToPanel && !tries.includes('magicboot')) r = await fromPanel();
    if (!r && !fellToPanel) r = await attempt('magicboot-device', () => launchDevice(host, ftpPath), before.jrpc ? 8000 : waitMs);
  }
  // Ultimo recurso entre formatos distintos (GOD -> XEX, Arcade -> GOD...): el juego en curso no solto el control.
  // Se pasa por Aurora (lo mismo que hace uno con el mando): se espera a que Aurora termine de cargar y se abre desde ahi.
  if (!r && inGame && !fellToPanel && home && (before.jrpc || state.jrpc)) r = await viaAurora();
  if (r) return { ...r, pair };
  // Nunca dejar la consola en el panel de Xbox: si el juego nuevo no arranco, de vuelta a Aurora
  let backHome = false;
  if (fellToPanel && home) {
    try {
      const h = typeof home === 'function' ? await home() : home;
      const cur = await running(host).catch(() => null);
      if (h && !(cur && cur.path && pathTail(cur.path) === pathTail(h))) {
        // en el panel de Xbox magicboot no hace nada: con plugin RPC se vuelve con XamLoaderLaunchTitleEx
        if (state.jrpc || before.jrpc) await xamLaunchEx(host, h); else await launch(host, h);
        backHome = true;
      }
    } catch { /* se informa abajo */ }
  }
  const e = new Error(fellToPanel
    ? `El juego anterior se cerro pero este no llego a arrancar (probado: ${tries.join(', ')}).${backHome ? ' La consola vuelve a Aurora.' : ''} Prueba a abrirlo otra vez desde Aurora; si sigue sin arrancar, el ejecutable puede estar danado o necesitar una actualizacion o DLC que no esta.`
    : before.jrpc
      ? `La consola no cambio de juego (probado: ${tries.join(', ')}). Puede estar en una pantalla de carga o guardando: espera unos segundos y vuelve a intentarlo, o sal a Aurora desde el mando.`
      : 'Dentro de un juego la consola ignora magicboot. Activa JRPC2 u OpenRPC (Consola > Informacion) para poder cambiar de juego, o sal a Aurora desde el mando.');
  e.code = fellToPanel ? 'NO_START' : before.jrpc ? 'NO_SWITCH' : 'NEED_JRPC';
  e.backHome = backHome;
  throw e;
}

/* ---------------- Archivos por xbdm (funciona tambien dentro de los juegos, cuando el FTP de Aurora esta cerrado) ---------------- */

/**
 * Hdd1:\x -> \Device\Harddisk0\Partition1\x (y Usb0..2). Dentro de un juego xbdm contesta "414 access denied" a las
 * rutas Hdd1: (son enlaces de DashLaunch/Aurora) pero acepta las de dispositivo (comprobado en consola real).
 */
function deviceAlias(consolePath) {
  const m = /^(hdd1|usb[0-2]):\\?(.*)$/i.exec(String(consolePath || ''));
  if (!m) return null;
  const dev = { hdd1: '\\Device\\Harddisk0\\Partition1', usb0: '\\Device\\Mass0', usb1: '\\Device\\Mass1', usb2: '\\Device\\Mass2' }[m[1].toLowerCase()];
  return `${dev}\\${m[2]}`;
}

/** Lista una carpeta: [{ name, size, isDir, changed (ms) }]. Ruta de consola: Hdd1:\Content\ */
async function dirlist(host, consoleDir, opts = {}) {
  const dir = consoleDir.endsWith('\\') ? consoleDir : `${consoleDir}\\`;
  let r = await command(host, `dirlist name="${dir}"`, { timeout: 5000, quiet: true, ...opts });
  if (r.code === 414 && deviceAlias(dir)) r = await command(host, `dirlist name="${deviceAlias(dir)}"`, { timeout: 5000, quiet: true, ...opts });
  if (r.code !== 202) { const e = new Error(`xbdm no pudo listar ${dir} (${r.code} ${r.text})`); e.code = r.code; throw e; }
  return r.lines.map((l) => {
    const kv = parseKv(l);
    if (!kv.name) return null;
    const n = (k) => (kv[k] ? parseInt(kv[k], 16) >>> 0 : 0);
    const ft = n('changehi') * 4294967296 + n('changelo');
    return { name: kv.name, size: n('sizehi') * 4294967296 + n('sizelo'), isDir: /\bdirectory\b/.test(l), changed: ft ? ft / 10000 - 11644473600000 : 0 };
  }).filter(Boolean);
}

/**
 * Descarga un archivo con "getfile": respuesta "203- binary response follows", 4 bytes de longitud (LE) y los datos.
 */
function getFileRaw(host, consolePath, { timeout = 20000, maxBytes = 64 * 1024 * 1024, port = PORT } = {}) {
  return new Promise((resolve, reject) => {
    const sock = net.connect({ host, port });
    let buf = Buffer.alloc(0);
    let stage = 'greet';
    let need = 0;
    const timer = setTimeout(() => fail(new Error('xbdm dejo de responder al leer el archivo')), timeout);
    function fail(e) { clearTimeout(timer); sock.destroy(); reject(e); }
    function line() {
      const i = buf.indexOf('\r\n');
      if (i < 0) return null;
      const l = buf.toString('latin1', 0, i);
      buf = buf.subarray(i + 2);
      return l;
    }
    sock.on('error', (e) => fail(Object.assign(new Error('La consola no tiene xbdm activo (puerto 730).'), { code: 'NO_XBDM', cause: e })));
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        if (stage === 'greet') {
          const l = line(); if (l === null) return;
          if (!/^20[01]-/.test(l)) return fail(new Error(`Saludo inesperado de xbdm: ${l}`));
          sock.write(`getfile name="${consolePath}"\r\n`);
          stage = 'resp';
        } else if (stage === 'resp') {
          const l = line(); if (l === null) return;
          if (!/^203-/.test(l)) { const e = new Error(`xbdm no entrego ${consolePath}: ${l}`); e.code = parseInt(l, 10); return fail(e); }
          stage = 'len';
        } else if (stage === 'len') {
          if (buf.length < 4) return;
          need = buf.readUInt32LE(0);
          buf = buf.subarray(4);
          // nunca se corta una lectura a medias: xbdm deja el archivo bloqueado hasta cambiar de juego
          if (need > maxBytes) return fail(new Error(`${consolePath} es demasiado grande (${need} bytes)`));
          stage = 'data';
        } else {
          if (buf.length < need) return;
          clearTimeout(timer);
          const out = Buffer.from(buf.subarray(0, need));
          sock.destroy();
          return resolve(out);
        }
      }
    });
  });
}

/* ---------------- Memoria (solo lectura) ---------------- */

/** Modulos cargados: [{ name, base, size }] */
async function modules(host) {
  const r = await command(host, 'modules', { timeout: 5000, quiet: true });
  if (r.code !== 202) throw new Error(`xbdm no listo los modulos (${r.code} ${r.text})`);
  return r.lines.map((l) => { const kv = parseKv(l); return kv.name ? { name: kv.name, base: parseInt(kv.base, 16) >>> 0, size: parseInt(kv.size, 16) >>> 0, check: kv.check || '', timestamp: kv.timestamp || '' } : null; }).filter(Boolean);
}

/**
 * Lee memoria con "getmem" (texto: 128 bytes por linea en hex, "??" = no legible), en trozos de 4 KB.
 * Devuelve { buf, readable } donde readable[i] = 0 si ese byte no se pudo leer (en buf queda 0).
 * Las respuestas binarias de getmemex no hacen falta: getmem es mas lento pero no tiene ambiguedad.
 */
async function getmem(host, addr, length, { chunk = 0x1000 } = {}) {
  if (length <= 0 || length > 0x100000) throw new Error('Lectura de memoria fuera de limites');
  const buf = Buffer.alloc(length);
  const readable = Buffer.alloc(length);
  for (let off = 0; off < length; off += chunk) {
    const n = Math.min(chunk, length - off);
    const r = await command(host, `getmem addr=0x${((addr + off) >>> 0).toString(16).toUpperCase().padStart(8, '0')} length=0x${n.toString(16).toUpperCase()}`, { timeout: 5000, quiet: true });
    if (r.code !== 202) { const e = new Error(`getmem fallo (${r.code} ${r.text})`); e.code = r.code; throw e; }
    const hex = r.lines.join('').replace(/\s+/g, '');
    for (let i = 0; i < n && i * 2 + 1 < hex.length; i++) {
      const pair = hex.substr(i * 2, 2);
      if (pair === '??') continue;
      const v = parseInt(pair, 16);
      if (Number.isNaN(v)) continue;
      buf[off + i] = v;
      readable[off + i] = 1;
    }
  }
  return { buf, readable };
}

/** getfile; si xbdm niega la ruta Hdd1: (dentro de un juego), se repite con la ruta de dispositivo. */
async function getFile(host, consolePath, opts = {}) {
  try { return await getFileRaw(host, consolePath, opts); } catch (e) {
    if (e.code === 414 && deviceAlias(consolePath)) return getFileRaw(host, deviceAlias(consolePath), opts);
    throw e;
  }
}

/**
 * Escribe en la memoria de la consola ("setmem", en trozos de 128 bytes) y lo comprueba leyendolo despues.
 * Devuelve true si la memoria queda con los bytes pedidos.
 */
async function setmem(host, addr, bytes, { verify = true } = {}) {
  for (let i = 0; i < bytes.length; i += 128) {
    const part = bytes.subarray(i, i + 128);
    const r = await command(host, `setmem addr=0x${(addr + i).toString(16)} data=${Buffer.from(part).toString('hex')}`, { timeout: 5000 });
    if (r.code >= 400) { const e = new Error(`xbdm no pudo escribir en 0x${(addr + i).toString(16)} (${r.code} ${r.text})`); e.code = 'SETMEM'; throw e; }
  }
  if (!verify) return true;
  const got = await getmem(host, addr, bytes.length);
  return Buffer.from(got.buf).equals(Buffer.from(bytes));
}

/**
 * Lectura binaria de memoria ("getmemex"): "203- binary response follows" y bloques de hasta 1024 bytes, cada uno con
 * una cabecera de 2 bytes little-endian (longitud; el bit 0x8000 marca memoria no legible). Formato comprobado en
 * consola real: unas 3 veces mas rapido que getmem, que devuelve texto hexadecimal.
 */
function getmemBin(host, addr, length, { timeout = 30000, port = PORT } = {}) {
  return new Promise((resolve, reject) => {
    const sock = net.connect({ host, port });
    const out = Buffer.alloc(length);
    const readable = Buffer.alloc(length, 1);
    let buf = Buffer.alloc(0);
    let stage = 'greet';
    let got = 0;
    const timer = setTimeout(() => fail(new Error('xbdm dejo de responder al leer memoria')), timeout);
    function fail(e) { clearTimeout(timer); sock.destroy(); reject(e); }
    sock.on('error', (e) => fail(Object.assign(new Error('La consola no tiene xbdm activo (puerto 730).'), { code: 'NO_XBDM', cause: e })));
    sock.on('data', (d) => {
      buf = buf.length ? Buffer.concat([buf, d]) : d;
      for (;;) {
        if (stage === 'greet' || stage === 'resp') {
          const i = buf.indexOf('\r\n');
          if (i < 0) return;
          const l = buf.toString('latin1', 0, i);
          buf = buf.subarray(i + 2);
          if (stage === 'greet') { sock.write(`getmemex addr=0x${(addr >>> 0).toString(16)} length=0x${length.toString(16)}\r\n`); stage = 'resp'; continue; }
          if (!/^203-/.test(l)) { const e = new Error(`getmemex fallo: ${l}`); e.code = parseInt(l, 10); return fail(e); }
          stage = 'data';
        } else {
          if (got >= length) { clearTimeout(timer); sock.destroy(); return resolve({ buf: out, readable }); }
          if (buf.length < 2) return;
          const h = buf.readUInt16LE(0);
          const n = Math.min(h & 0x7fff, length - got);
          if (buf.length < 2 + n) return;
          buf.copy(out, got, 2, 2 + n);
          if (h & 0x8000) readable.fill(0, got, got + n);
          got += n;
          buf = buf.subarray(2 + n);
          if (!n) return fail(new Error('getmemex: bloque vacio'));
        }
      }
    });
  });
}

/** Lee un tramo grande de memoria con varias conexiones a la vez (xbdm atiende varias); onProgress(leidos, total). */
async function readRange(host, start, end, { workers = 1, block = 0x40000, onProgress } = {}) {
  const total = end - start;
  const out = Buffer.alloc(total);
  let next = start;
  let done = 0;
  const worker = async () => {
    for (;;) {
      const a = next;
      if (a >= end) return;
      next += block;
      const n = Math.min(block, end - a);
      const r = await getmemBin(host, a, n).catch(() => getmem(host, a, n, { chunk: 0x10000 }));
      r.buf.copy(out, a - start);
      done += n;
      if (onProgress) onProgress(done, total);
    }
  };
  await Promise.all(Array.from({ length: workers }, worker));
  return out;
}

/** Envia un archivo a la consola ("sendfile"): 204 y los datos en binario. Si niega la ruta Hdd1:, con la de dispositivo. */
function sendFileRaw(host, consolePath, data, { timeout = 300000, port = PORT } = {}) {
  return new Promise((resolve, reject) => {
    const sock = net.connect({ host, port });
    let buf = Buffer.alloc(0);
    let stage = 'greet';
    const timer = setTimeout(() => fail(new Error('xbdm dejo de responder al enviar el archivo')), timeout);
    function fail(e) { clearTimeout(timer); sock.destroy(); reject(e); }
    sock.on('error', (e) => fail(Object.assign(new Error('La consola no tiene xbdm activo (puerto 730).'), { code: 'NO_XBDM', cause: e })));
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        const i = buf.indexOf('\r\n');
        if (i < 0) return;
        const l = buf.toString('latin1', 0, i);
        buf = buf.subarray(i + 2);
        if (stage === 'greet') { sock.write(`sendfile name="${consolePath}" length=0x${data.length.toString(16)}\r\n`); stage = 'ask'; continue; }
        if (stage === 'ask') {
          if (!/^204-/.test(l)) { const e = new Error(`xbdm no acepto ${consolePath}: ${l}`); e.code = parseInt(l, 10); return fail(e); }
          sock.write(data); stage = 'done'; continue;
        }
        clearTimeout(timer); sock.end();
        if (/^200-/.test(l)) return resolve(true);
        const e = new Error(`xbdm no guardo ${consolePath}: ${l}`); e.code = parseInt(l, 10); return fail(e);
      }
    });
  });
}
async function sendFile(host, consolePath, data, opts = {}) {
  try { return await sendFileRaw(host, consolePath, data, opts); } catch (e) {
    if ((e.code === 413 || e.code === 414) && deviceAlias(consolePath)) return sendFileRaw(host, deviceAlias(consolePath), data, opts);
    throw e;
  }
}

/**
 * Llamada RPC (JRPC2/OpenRPC) esperando el resultado: la primera respuesta es "buf_addr=XXXXXXXX" y el resultado se
 * pide reenviando "consolefeatures buf_addr=XXXXXXXX" hasta que deja de devolver el testigo. Devuelve el texto.
 */
async function rpcResult(host, cmd, { timeout = 8000, quiet = false } = {}) {
  let r = await command(host, cmd, { timeout: 5000, quiet, collect: false });
  const end = Date.now() + timeout;
  let m = /buf_addr=([0-9A-Fa-f]+)/.exec(r.text || '');
  while (m && Date.now() < end) {
    await wait(150);
    r = await command(host, `consolefeatures buf_addr=0x${m[1]}`, { timeout: 5000, quiet: true });
    m = /buf_addr=([0-9A-Fa-f]+)/.exec(r.text || '');
  }
  if (m) collectLater(host, m[1]); // sigue en marcha: se recoge despues para no llenar la tabla del plugin
  return { code: r.code, text: (r.text || '').trim(), pending: !!m };
}

/** Trozo de un archivo de la consola (getfile con offset/size); con la ruta de dispositivo si se niega la Hdd1:. */
function getFilePartRaw(host, consolePath, offset, size, { timeout = 10000, port = PORT } = {}) {
  return new Promise((resolve, reject) => {
    const sock = net.connect({ host, port });
    let buf = Buffer.alloc(0); let stage = 'greet'; let need = 0;
    const timer = setTimeout(() => fail(new Error('xbdm dejo de responder')), timeout);
    function fail(e) { clearTimeout(timer); sock.destroy(); reject(e); }
    sock.on('error', (e) => fail(Object.assign(new Error('La consola no tiene xbdm activo (puerto 730).'), { code: 'NO_XBDM', cause: e })));
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        if (stage === 'greet' || stage === 'resp') {
          const i = buf.indexOf('\r\n'); if (i < 0) return;
          const l = buf.toString('latin1', 0, i); buf = buf.subarray(i + 2);
          if (stage === 'greet') { sock.write(`getfile name="${consolePath}" offset=0x${offset.toString(16)} size=0x${size.toString(16)}\r\n`); stage = 'resp'; continue; }
          if (!/^203-/.test(l)) { const e = new Error(`getfile: ${l}`); e.code = parseInt(l, 10); return fail(e); }
          stage = 'len';
        } else if (stage === 'len') {
          if (buf.length < 4) return; need = buf.readUInt32LE(0); buf = buf.subarray(4); stage = 'data';
        } else {
          if (buf.length < need) return;
          clearTimeout(timer); sock.destroy(); return resolve(buf.subarray(0, need));
        }
      }
    });
  });
}
async function getFilePart(host, consolePath, offset, size, opts) {
  try { return await getFilePartRaw(host, consolePath, offset, size, opts); } catch (e) {
    if (e.code === 414 && deviceAlias(consolePath)) return getFilePartRaw(host, deviceAlias(consolePath), offset, size, opts);
    throw e;
  }
}

module.exports = {
  toOfficialDash, notifyEx, NOTIFY_ICONS, getFilePart, packageLicense, rpcResult, sendFile, getmemBin, readRange, setmem, deviceAlias, xamLaunchEx, pathTail, waitLanded, modules, getmem, dirlist, getFile, contentLaunch, titleNow, isPackage, smartLaunch, xamLaunch, running, fromConsolePath, jrpc, shutdown, notify, officialDash, setLogger, setName, probe, launch, launchPackage, command, info, reboot, parseKv, toConsolePath, toDevicePath, PORT };
