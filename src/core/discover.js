'use strict';
/*
 * Busca consolas en la red local: prueba el puerto FTP (21) en cada IPv4 de las redes /24 del PC y lee el saludo.
 * El FTP de Aurora/DashLaunch saluda con "FtpDll"; XeXMenu y otros servidores de la consola tambien se reconocen.
 * Solo abre una conexion TCP y lee el saludo: no inicia sesion ni envia nada.
 */
const net = require('node:net');
const os = require('node:os');

const XBOX_BANNERS = [
  { re: /ftpdll/i, name: 'Aurora / DashLaunch' },
  { re: /xexmenu|xex menu/i, name: 'XeXMenu' },
  { re: /freestyle|fsd/i, name: 'FreeStyle Dash' },
  { re: /xbox/i, name: 'Xbox' },
];

function localSubnets() {
  const out = [];
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      if (/^169\.254\./.test(a.address)) continue; // sin DHCP
      const prefix = a.address.split('.').slice(0, 3).join('.');
      if (!out.some((s) => s.prefix === prefix)) out.push({ prefix, self: a.address });
    }
  }
  return out;
}

function probe(host, port = 21, timeout = 1500) {
  return new Promise((resolve) => {
    const sock = net.createConnection({ host, port });
    let banner = '';
    let done = false;
    const finish = (open) => {
      if (done) return;
      done = true;
      sock.destroy();
      resolve(open ? { host, port, banner: banner.trim() } : null);
    };
    sock.setTimeout(timeout, () => finish(banner.length > 0 || sock.readyState === 'open'));
    sock.on('data', (d) => {
      banner += d.toString('latin1');
      if (banner.includes('\n')) finish(true);
    });
    sock.on('error', () => finish(false));
    sock.on('close', () => finish(banner.length > 0));
  });
}

function classify(banner) {
  const hit = XBOX_BANNERS.find((b) => b.re.test(banner));
  return hit ? { isXbox: true, server: hit.name } : { isXbox: false, server: banner.replace(/^220[- ]?/, '').slice(0, 60) || 'FTP' };
}

/** Escanea las redes del PC. onFound se llama en cuanto aparece cada servidor. */
async function scan({ port = 21, onFound, onProgress, concurrency = 64 } = {}) {
  const hosts = [];
  for (const { prefix, self } of localSubnets()) {
    for (let i = 1; i <= 254; i++) {
      const ip = `${prefix}.${i}`;
      if (ip !== self) hosts.push(ip);
    }
  }
  const found = [];
  let next = 0;
  let doneCount = 0;
  async function worker() {
    while (next < hosts.length) {
      const ip = hosts[next++];
      const r = await probe(ip, port);
      doneCount++;
      if (onProgress && doneCount % 16 === 0) onProgress(doneCount / hosts.length);
      if (r) {
        const item = { ...r, ...classify(r.banner) };
        found.push(item);
        if (onFound) onFound(item);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, hosts.length || 1) }, worker));
  if (onProgress) onProgress(1);
  return found.sort((a, b) => Number(b.isXbox) - Number(a.isXbox));
}

module.exports = { scan, probe, classify, localSubnets };
