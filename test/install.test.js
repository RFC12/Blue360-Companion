'use strict';
// Instalar de punta a punta con la logica real (handlers.js) y un FTP como el de Aurora:
// un RAR en partes con contrasena (juego XEX) y una ISO de Xbox 360 (se convierte a GOD mientras se sube).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { start, xexWithTitle } = require('./helpers/xboxserver');
const { buildXiso } = require('./helpers/xiso');

const FX = path.join(__dirname, 'fixtures', 'rar');
let srv; let root; let H; let app; let events; let tmp;

test.before(async () => {
  for (const k of Object.keys(require.cache)) if (/src[\\/](core|main)/.test(k)) delete require.cache[k];
  root = fs.mkdtempSync(path.join(os.tmpdir(), '360c-inst-'));
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), '360c-src-'));
  fs.mkdirSync(path.join(root, 'Hdd1', 'XPLAY 500'), { recursive: true });
  for (let i = 0; i < 8 && !srv; i++) { try { srv = await start(root, { port: 41000 + Math.floor(Math.random() * 15000) }); } catch (e) { if (!/EADDRINUSE/.test(e.message)) throw e; } }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), '360c-data-'));
  H = {}; events = [];
  const P = { name: 'prueba', version: '0', dataDir: () => dir, encrypt: (v) => ({ v }), decrypt: (b) => b.v, send: (ch, p) => events.push({ ch, p }), handle: (n, f) => { H[n] = async (...a) => { const r = await f(...a); if (!r.ok) { const e = new Error(r.error); e.code = r.code; throw e; } return r.data; }; } };
  app = require('../src/main/handlers').register(P);
  await app.ftp.connect({ host: '127.0.0.1', port: srv.port, user: 'xboxftp', password: 'secreto' });
});
test.after(async () => { await app.ftp.disconnect().catch(() => {}); await srv.server.close(); fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(tmp, { recursive: true, force: true }); });

test('RAR en partes con contrasena: se extrae, se sube el juego a su carpeta y se borra lo extraido', async () => {
  // las partes en una carpeta propia (como en Descargas)
  const dl = path.join(tmp, 'Descargas');
  fs.mkdirSync(dl, { recursive: true });
  for (const f of fs.readdirSync(FX).filter((n) => /^clave/.test(n))) fs.copyFileSync(path.join(FX, f), path.join(dl, f));
  const units = await H['content:analyze']({ paths: [path.join(dl, 'clave.part1.rar')], passwords: { [path.join(dl, 'clave.part1.rar')]: 'AnDreX' } });
  assert.strictEqual(units[0].type, 'archive');
  const r = await H['content:install']({ units, opts: { drive: 'Hdd1', gamesDir: '/Hdd1/XPLAY 500', folder: '/Hdd1' } });
  const game = path.join(root, 'Hdd1', 'XPLAY 500', 'Juego Prueba');
  assert.ok(fs.existsSync(path.join(game, 'default.xex')), `juego subido: ${JSON.stringify(r.destinations)}`);
  assert.strictEqual(crypto.createHash('sha1').update(fs.readFileSync(path.join(game, 'media', 'datos.bin'))).digest('hex').toUpperCase(), '0535D102759A9EC0BE349DC03867A36315445CF1');
  assert.ok(!fs.existsSync(path.join(dl, '360 Companion - extraido')), 'lo extraido se borra');
  assert.ok(events.some((e) => e.ch === 'transfer' && /Extrayendo/.test(e.p.label || '')), 'se ve el progreso de la extraccion');
  assert.ok(events.some((e) => e.ch === 'transfer' && e.p.state === 'done'));
});

test('ISO de Xbox 360: se instala como GOD en Content/0000000000000000/<TID>/00007000 y se puede leer', async () => {
  const xex = xexWithTitle(0x4D5307E6, 0x3000);
  const iso = await buildXiso(path.join(tmp, 'Halo.iso'), [{ name: 'default.xex', data: xex }, { name: 'datos.big', size: 2 * 1024 * 1024 + 77, fill: 9 }]);
  const units = await H['content:analyze']([iso]);
  assert.strictEqual(units[0].type, 'iso');
  assert.strictEqual(units[0].titleId, '4D5307E6');
  const r = await H['content:install']({ units, opts: { drive: 'Hdd1', gamesDir: '/Hdd1/XPLAY 500', folder: '/Hdd1' } });
  const base = path.join(root, 'Hdd1', 'Content', '0000000000000000', '4D5307E6', '00007000');
  const hdr = fs.readFileSync(path.join(base, '11223344'));
  assert.strictEqual(hdr.toString('latin1', 0, 4), 'LIVE');
  assert.ok(fs.existsSync(path.join(base, '11223344.data', 'Data0000')));
  assert.ok(!fs.readdirSync(base).some((n) => /\.part$/.test(n)), 'sin restos .part');
  const godread = require('../src/core/godread');
  const readPart = async (p, o, l) => { const fd = fs.openSync(path.join(base, '11223344.data', `Data${String(p).padStart(4, '0')}`), 'r'); try { const b = Buffer.alloc(l); const n = fs.readSync(fd, b, 0, l, o); return b.subarray(0, n); } finally { fs.closeSync(fd); } };
  const got = await godread.readDefaultXex(hdr, readPart);
  assert.ok(got.xex.equals(xex), 'el default.xex sale igual del GOD subido');
  assert.deepStrictEqual(r.destinations, ['/Hdd1/Content/0000000000000000/4D5307E6/00007000/11223344']);
});

test('carpeta XEX instalada como GOD (opcion xexAsGod); un RAR con un xex sin TitleID se queda como XEX', async () => {
  const dir = path.join(tmp, 'Mi Juego');
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
  const xex = xexWithTitle(0x58410A1B, 0x2000);
  fs.writeFileSync(path.join(dir, 'default.xex'), xex);
  fs.writeFileSync(path.join(dir, 'data', 'a.bin'), Buffer.alloc(300000, 5));
  const units = await H['content:analyze']([dir]);
  assert.strictEqual(units[0].type, 'game');
  const r = await H['content:install']({ units, opts: { drive: 'Hdd1', gamesDir: '/Hdd1/XPLAY 500', folder: '/Hdd1', xexAsGod: true } });
  const base = path.join(root, 'Hdd1', 'Content', '0000000000000000', '58410A1B', '00007000');
  assert.ok(fs.existsSync(path.join(base, '11223344')), `GOD creado: ${JSON.stringify(r.destinations)}`);
  assert.strictEqual(r.installed[0].type, 'xex→god');
  assert.ok(!fs.existsSync(path.join(root, 'Hdd1', 'XPLAY 500', 'Mi Juego')), 'no se copia ademas como XEX');
});

test('un juego XEX que ya esta en la consola pasa a GOD y su carpeta XEX se borra', async () => {
  const old = path.join(root, 'Hdd1', 'XPLAY 500', 'Juego Viejo');
  fs.mkdirSync(path.join(old, 'media'), { recursive: true });
  const xex = xexWithTitle(0x4D530919, 0x2000);
  fs.writeFileSync(path.join(old, 'default.xex'), xex);
  fs.writeFileSync(path.join(old, 'media', 'nivel.bin'), Buffer.alloc(500000, 7));
  await H['library:scan']();
  const check = await H['library:toGodCheck']();
  const item = check.find((c) => /Juego Viejo/.test(c.path));
  assert.ok(item && !item.reason, `se puede pasar: ${JSON.stringify(item)}`);
  const r = await H['library:toGod']({ paths: [item.path] });
  assert.ok(r.results[0].ok, JSON.stringify(r.results));
  assert.ok(fs.existsSync(path.join(root, 'Hdd1', 'Content', '0000000000000000', '4D530919', '00007000', '11223344')), 'GOD en Content');
  assert.ok(!fs.existsSync(old), 'la carpeta XEX se borro');
  const lib = await H['library:get']();
  assert.ok(!lib.items.some((x) => /Juego Viejo/.test(x.path)), 'fuera de la biblioteca (el GOD entra en el siguiente escaneo)');
});

test('los discos de la consola salen del FTP (sin xbdm, sin espacio)', async () => {
  const d = await H['content:drives']({ fresh: true });
  assert.ok(d.some((x) => x.name === 'Hdd1' && x.kind === 'hdd'));
});

test('archivos locales: raices y listado con tamanos', async () => {
  const roots = await H['local:roots']();
  assert.ok(Array.isArray(roots));
  const l = await H['local:list'](tmp);
  assert.ok(l.entries.some((e) => e.name === 'Halo.iso' && e.size > 0));
  assert.ok(l.entries.some((e) => e.name === 'Descargas' && e.isDir));
});
test.after(() => setTimeout(() => process.exit(0), 50).unref());
