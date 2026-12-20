'use strict';
// Instalar de punta a punta con la logica real (handlers.js) y un FTP como el de Aurora:
// un RAR en partes con contrasena (juego XEX) y una ISO de Xbox 360 (se convierte a GOD mientras se sube).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { start, xexWithTitle, stfs } = require('./helpers/xboxserver');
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
  // queda en el historial y se puede comprobar en la consola
  const hist = await H['history:list']();
  assert.strictEqual(hist[0].kind, 'install');
  assert.ok(hist[0].ok);
  assert.strictEqual(hist[0].items[0].dest, '/Hdd1/XPLAY 500/Juego Prueba');
  const v = await H['history:verify'](hist[0].id);
  assert.strictEqual(v.items[0].state, 'ok');
  await assert.rejects(H['history:removePartial']({ id: hist[0].id, dest: '/Hdd1/XPLAY 500/Juego Prueba' }), /no termin/);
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

test('varios archivos grandes se suben por varias conexiones a la vez y llegan enteros', async () => {
  const dir = path.join(tmp, 'Juego Grande');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'default.xex'), xexWithTitle(0x4D5307F0, 0x2000));
  const sums = {};
  for (let i = 0; i < 4; i++) { const b = crypto.randomBytes(9 * 1048576 + i * 1000); fs.writeFileSync(path.join(dir, `parte${i}.bin`), b); sums[`parte${i}.bin`] = crypto.createHash('sha1').update(b).digest('hex'); }
  const units = await H['content:analyze']([dir]);
  const r = await H['content:install']({ units, opts: { drive: 'Hdd1', gamesDir: '/Hdd1/XPLAY 500', folder: '/Hdd1' } });
  assert.ok(r.streams >= 2, `varias conexiones: ${r.streams}`);
  for (const [n, h] of Object.entries(sums)) assert.strictEqual(crypto.createHash('sha1').update(fs.readFileSync(path.join(root, 'Hdd1', 'XPLAY 500', 'Juego Grande', n))).digest('hex'), h, n);
  assert.ok(!fs.readdirSync(path.join(root, 'Hdd1', 'XPLAY 500', 'Juego Grande')).some((n) => /\.part$/.test(n)));
});

test('ordenar: un GOD suelto en XPLAY 500 pasa a Content y su carpeta vacia desaparece', async () => {
  const base = path.join(root, 'Hdd1', 'XPLAY 500', 'FC24', '00007000');
  fs.mkdirSync(path.join(base, 'EC764352C729B0F0D50D.data'), { recursive: true });
  fs.writeFileSync(path.join(base, 'EC764352C729B0F0D50D'), stfs({ titleId: 0x454109f4, name: 'EA SPORTS FC 24' }));
  fs.writeFileSync(path.join(base, 'EC764352C729B0F0D50D.data', 'Data0000'), Buffer.alloc(4096, 1));
  // un arcade con su TU al lado: el TU va con el
  const arc = path.join(root, 'Hdd1', 'XPLAY 500', 'ARCADE', '584107D1');
  fs.mkdirSync(path.join(arc, '000D0000'), { recursive: true }); fs.mkdirSync(path.join(arc, '000B0000'), { recursive: true });
  fs.writeFileSync(path.join(arc, '000D0000', '584107D100000001'), stfs({ titleId: 0x584107d1, type: 0xd0000, name: 'Hexic HD', svod: false }));
  fs.writeFileSync(path.join(arc, '000B0000', 'tu00000002_00000000'), stfs({ titleId: 0x584107d1, type: 0xb0000, name: 'TU', svod: false }));
  await H['library:scan']();
  const moves = (await H['library:organizePlan']()).filter((m) => /FC24|ARCADE/.test(m.from));
  assert.strictEqual(moves.length, 2);
  const r = await H['library:organize']({ moves });
  assert.strictEqual(r.done.length, 2, JSON.stringify(r.failed));
  assert.ok(fs.existsSync(path.join(root, 'Hdd1', 'Content', '0000000000000000', '584107D1', '000B0000', 'tu00000002_00000000')), 'el TU va con su juego');
  assert.ok(!fs.existsSync(path.join(root, 'Hdd1', 'XPLAY 500', 'ARCADE')), 'la carpeta del arcade queda vacia y se quita');
  const dest = path.join(root, 'Hdd1', 'Content', '0000000000000000', '454109F4', '00007000');
  assert.ok(fs.existsSync(path.join(dest, 'EC764352C729B0F0D50D')));
  assert.ok(fs.existsSync(path.join(dest, 'EC764352C729B0F0D50D.data', 'Data0000')));
  assert.ok(!fs.existsSync(path.join(root, 'Hdd1', 'XPLAY 500', 'FC24')), 'la carpeta vacia se quita');
  assert.ok(fs.existsSync(path.join(root, 'Hdd1', 'XPLAY 500')), 'la carpeta de juegos se queda');
  const lib = await H['library:get']();
  assert.ok(lib.items.some((x) => x.path === '/Hdd1/Content/0000000000000000/454109F4/00007000/EC764352C729B0F0D50D'));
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
