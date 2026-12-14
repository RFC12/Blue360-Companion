'use strict';
/* Servidor FTP de prueba que responde como la Xbox 360: saludo "FtpDll Ready" y listados con fecha 2009-01-01-10:10. */
const { FtpSrv } = require('ftp-srv');
const { AuroraFS } = require('./aurorafs');

function xboxFormat(st) {
  const d = new Date(st.mtime || Date.now());
  const p = (n) => String(n).padStart(2, '0');
  const date = `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}-${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
  return `${st.isDirectory() ? 'drwxrwxrwx' : '-rw-rw-rw-'}   1 root  root  ${String(st.isDirectory() ? 0 : st.size).padStart(10)} ${date} ${st.name}`;
}

async function start(root, { port, user = 'xboxftp', password = 'secreto', host = '127.0.0.1', pasvUrl = '127.0.0.1', pasvMin } = {}) {
  port = port || 20000 + Math.floor(Math.random() * 20000);
  const pmin = pasvMin || port + 1;
  const server = new FtpSrv({
    url: `ftp://${host}:${port}`, pasv_url: pasvUrl, pasv_min: pmin, pasv_max: pmin + 59,
    greeting: 'FtpDll Ready', anonymous: false, file_format: xboxFormat,
    log: require('bunyan').createLogger({ name: 'xbox-ftp', level: 'fatal' }),
  });
  // Como Aurora: LIST ignora la ruta que se le pasa
  server.on('login', ({ connection, username, password: pass }, ok, ko) => (username === user && pass === password
    ? ok({ fs: new AuroraFS(connection, { root, cwd: '/' }) }) : ko(new Error('530 Login incorrect'))));
  await server.listen();
  return { server, port };
}

/** XEX2 minimo con TitleID en la informacion de ejecucion. */
function xexWithTitle(titleId, size = 0x2000) {
  const b = Buffer.alloc(size);
  b.write('XEX2', 0, 'latin1');
  b.writeUInt32BE(0x01, 4); // titulo
  b.writeUInt32BE(0x1000, 8);
  b.writeUInt32BE(0x200, 0x10);
  b.writeUInt32BE(1, 0x14);
  b.writeUInt32BE(0x00040006, 0x18);
  b.writeUInt32BE(0x100, 0x1c);
  b.writeUInt32BE(0x11223344, 0x100);
  b.writeUInt32BE(titleId, 0x10c);
  b[0x112] = 1; b[0x113] = 1;
  b.writeUInt32BE(0x00500000, 0x204);
  b.writeUInt32BE(0x82000000, 0x310);
  return b;
}

/** Cabecera STFS (LIVE) con nombre y miniatura. */
function stfs({ titleId, type = 0x7000, name = 'Juego', svod = true }) {
  const b = Buffer.alloc(0xb000);
  b.write('LIVE', 0, 'latin1');
  b.writeUInt32BE(type, 0x344);
  b.writeUInt32BE(1, 0x348);
  b.writeUInt32BE(titleId, 0x360);
  b.writeUInt32BE(svod ? 1 : 0, 0x3a9);
  b.writeUInt32BE(svod ? 2 : 0, 0x39d);
  for (let i = 0; i < name.length; i++) b.writeUInt16BE(name.charCodeAt(i), 0x411 + i * 2);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  b.writeUInt32BE(png.length, 0x1712);
  png.copy(b, 0x171a);
  return b;
}

module.exports = { start, xboxFormat, xexWithTitle, stfs };
