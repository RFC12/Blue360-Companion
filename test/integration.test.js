'use strict';
/* Flujo completo contra un servidor FTP local que imita el de Aurora (carpetas /Hdd1, /Usb0...). */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { FtpSrv } = require('ftp-srv');
const { XboxFtp } = require('../src/core/xboxftp');
const b360 = require('../src/core/blue360');
const { probe, classify } = require('../src/core/discover');

const HEAD = fs.readFileSync(path.join(__dirname, 'fixtures', 'bt360_oficial_head.bin'));

/** XEX de prueba: cabecera real del bt360 oficial con otra direccion de carga. */
function fakeXex(base, size = 0x100000, total = 20000) {
  const b = Buffer.alloc(total);
  HEAD.copy(b);
  const sec = b.readUInt32BE(0x10);
  b.writeUInt32BE(size, sec + 4);
  b.writeUInt32BE(base, sec + 0x110);
  // cabecera opcional de base (0x10201): se sobreescribe su valor
  const n = b.readUInt32BE(0x14);
  for (let i = 0; i < n; i++) if (b.readUInt32BE(0x18 + i * 8) === 0x10201) b.writeUInt32BE(base, 0x1c + i * 8);
  return b;
}

let server, root, port;
test.before(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'xbox-'));
  fs.mkdirSync(path.join(root, 'Hdd1', 'Apps'), { recursive: true });
  fs.writeFileSync(path.join(root, 'Hdd1', 'launch.ini'),
    '[Paths]\r\nDefault = Hdd:\\Aurora\\Aurora.xex\r\n[Plugins]\r\nplugin1 = Hdd:\\xbdm.xex\r\nplugin2 = Hdd:\\UsbdSecPatch.xex\r\nplugin3 = Hdd:\\otro.xex\r\n');
  fs.writeFileSync(path.join(root, 'Hdd1', 'xbdm.xex'), fakeXex(0x91d00000, 0x40000));
  fs.writeFileSync(path.join(root, 'Hdd1', 'UsbdSecPatch.xex'), fakeXex(0x91c00000, 0x10000));
  fs.writeFileSync(path.join(root, 'Hdd1', 'otro.xex'), fakeXex(0x91d20000, 0x40000)); // choca con xbdm
  fs.writeFileSync(path.join(root, 'Hdd1', 'bt360_20261213_101010.log'), 'BT360 log de prueba\r\n');
  port = 20000 + Math.floor(Math.random() * 20000);
  server = new FtpSrv({ url: `ftp://127.0.0.1:${port}`, pasv_url: '127.0.0.1', pasv_min: port + 1, pasv_max: port + 40,
    greeting: 'FtpDll Ready', anonymous: false, file_format: require('./helpers/xboxserver').xboxFormat, log: require('bunyan').createLogger({ name: 'ftp-prueba', level: 'fatal' }) });
  server.on('login', ({ connection, username, password }, resolve, reject) =>
    (username === 'xboxftp' && password === 'secreto' ? resolve({ fs: new (require('./helpers/aurorafs').AuroraFS)(connection, { root, cwd: '/' }) }) : reject(new Error('530 Login incorrect'))));
  await server.listen();
});
test.after(async () => { await server.close(); });

test('detecta el FTP de la consola por su saludo', async () => {
  const r = await probe('127.0.0.1', port);
  assert.ok(r && /FtpDll/.test(r.banner), JSON.stringify(r));
  assert.deepStrictEqual(classify(r.banner), { isXbox: true, server: 'Aurora / DashLaunch' });
});

test('contrasena incorrecta da un error claro', async () => {
  const f = new XboxFtp();
  await assert.rejects(f.connect({ host: '127.0.0.1', port, user: 'xboxftp', password: 'mal' }), /contrasena incorrectos/);
});

test('inspecciona plugins, direcciones y choques de memoria', async () => {
  const f = new XboxFtp();
  await f.connect({ host: '127.0.0.1', port, user: 'xboxftp', password: 'secreto' });
  const r = await b360.inspectPlugins(f);
  assert.strictEqual(r.activeIni, '/Hdd1/launch.ini');
  assert.deepStrictEqual(r.plugins.map((p) => p.base.toString(16)), ['91d00000', '91c00000', '91d20000']);
  assert.strictEqual(r.overlaps.length, 1);
  assert.ok(r.plugins[1].isConflict);
  const st = await b360.status(f);
  assert.strictEqual(st.inLaunchIni, 'no');
  assert.deepStrictEqual(st.conflicts, ['Hdd:\\UsbdSecPatch.xex']);
  assert.strictEqual(st.logs, 1);
  await f.disconnect();
});

test('instala Blue360 con respaldo, sustituye y actualiza launch.ini', async () => {
  const f = new XboxFtp();
  await f.connect({ host: '127.0.0.1', port, user: 'xboxftp', password: 'secreto' });
  fs.writeFileSync(path.join(root, 'Hdd1', 'bt360.xex'), fakeXex(0x81e60000, 0x100000, 9000)); // version anterior
  const backups = [];
  const steps = [];
  const plugin = fakeXex(0x81e60000, 0x100000, 50000);
  const app = fakeXex(0x82000000, 0x700000, 70000);
  const rep = await b360.install(f, { plugin, app }, { backup: async (n, b) => backups.push([n, b.length]), onStep: (s) => steps.push(s) });
  assert.deepStrictEqual(steps, ['backup', 'plugin', 'app', 'launchini', 'verify', 'done']);
  assert.deepStrictEqual(backups.map((b) => b[0]), ['Hdd1_bt360.xex', 'Hdd1_launch.ini']);
  assert.strictEqual(fs.statSync(path.join(root, 'Hdd1', 'bt360.xex')).size, 50000);
  assert.strictEqual(fs.statSync(path.join(root, 'Hdd1', 'Apps', 'Blue360', 'default.xex')).size, 70000);
  const iniText = fs.readFileSync(path.join(root, 'Hdd1', 'launch.ini'), 'latin1');
  assert.match(iniText, /plugin2 = Hdd:\\bt360\.xex\r\n; plugin2 = Hdd:\\UsbdSecPatch\.xex/);
  assert.ok(fs.existsSync(path.join(root, 'Hdd1', 'launch.ini.bak')));
  assert.ok(!fs.existsSync(path.join(root, 'Hdd1', 'bt360.xex.new')) && !fs.existsSync(path.join(root, 'Hdd1', 'bt360.xex.old')));
  assert.strictEqual(rep.inis[0].slot, 2);
  // segunda vez: no duplica la linea
  const rep2 = await b360.install(f, { plugin }, { backup: async () => {} });
  assert.strictEqual(rep2.inis[0].changed, false);
  await f.disconnect();
});

test('activar y desactivar un plugin deja launch.ini.bak', async () => {
  const f = new XboxFtp();
  await f.connect({ host: '127.0.0.1', port, user: 'xboxftp', password: 'secreto' });
  const r = await b360.inspectPlugins(f);
  const xbdm = r.plugins.find((p) => /xbdm/i.test(p.path));
  await b360.setPluginEnabled(f, r.activeIni, xbdm.line, false, { backup: async () => {} });
  const after = await b360.inspectPlugins(f);
  assert.strictEqual(after.plugins.find((p) => /xbdm/i.test(p.path)).enabled, false);
  await f.disconnect();
});
