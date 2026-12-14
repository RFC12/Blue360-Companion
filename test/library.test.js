'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { XboxFtp } = require('../src/core/xboxftp');
const games = require('../src/core/games');
const content = require('../src/core/content');
const { start, xexWithTitle, stfs } = require('./helpers/xboxserver');

let srv; let root; let ftp;
test.before(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'xbox360-'));
  const mk = (p, data) => { fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true }); if (data !== undefined) fs.writeFileSync(path.join(root, p), data); };
  mk('Hdd1/Games/Halo 3 (Disco 1)/default.xex', xexWithTitle(0x4d5307e6));
  mk('Hdd1/Games/Halo 3 (Disco 1)/media/a.bin', Buffer.alloc(100));
  mk('Hdd1/Apps/XeXMenu/default.xex', xexWithTitle(0xc0de9999));
  mk('Hdd1/Content/0000000000000000/545107D1/00007000/ABCDEF0123', stfs({ titleId: 0x545107d1, name: 'Forza Motorsport 4' }));
  mk('Hdd1/Content/0000000000000000/545107D1/00007000/ABCDEF0123.data/Data0000', Buffer.alloc(4096));
  mk('Hdd1/Content/0000000000000000/545107D1/000B0000/tu00000001_00000000', stfs({ titleId: 0x545107d1, type: 0xb0000, name: 'TU', svod: false }));
  mk('Usb0/Juegos/Otro/default.xex', xexWithTitle(0x415607e6));
  mk('Game/.keep', '');
  srv = await start(root);
  ftp = new XboxFtp();
  await ftp.connect({ host: '127.0.0.1', port: srv.port, user: 'xboxftp', password: 'secreto' });
});
test.after(async () => { await ftp.disconnect(); await srv.server.close(); });

test('navega carpetas con el listado real de la Xbox (fechas 2009-01-01-10:10)', async () => {
  const top = await ftp.list('/');
  assert.deepStrictEqual(top.filter((i) => i.isDir).map((i) => i.name).sort(), ['Game', 'Hdd1', 'Usb0']);
  const games = await ftp.list('/Hdd1/Games');
  assert.strictEqual(games[0].name, 'Halo 3 (Disco 1)');
  assert.ok(games[0].isDir);
  const inside = await ftp.list(games[0].path);
  assert.ok(inside.find((i) => i.name === 'default.xex' && !i.isDir && i.size === 0x2000));
  assert.ok(ftp.logLines.some((l) => /PASS ###/.test(l)), 'el registro oculta la contrasena');
  assert.ok(!ftp.logLines.some((l) => /secreto/.test(l)), 'la contrasena no aparece en el registro');
});

test('encuentra juegos XEX y GOD en las rutas predeterminadas', async () => {
  const roots = await games.defaultRoots(ftp);
  assert.deepStrictEqual(roots, ['/Hdd1/Games', '/Hdd1/Apps', '/Hdd1/Content/0000000000000000', '/Usb0/Juegos']);
  const found = await games.scan(ftp, roots);
  const by = Object.fromEntries(found.map((g) => [g.titleId, g]));
  assert.strictEqual(by['4D5307E6'].kind, 'xex');
  assert.strictEqual(by['4D5307E6'].path, '/Hdd1/Games/Halo 3 (Disco 1)/default.xex');
  assert.strictEqual(by['545107D1'].kind, 'god');
  assert.strictEqual(by['545107D1'].name, 'Forza Motorsport 4');
  assert.ok(by['545107D1']._thumb, 'saca la miniatura del paquete');
  assert.ok(by['415607E6'], 'busca tambien en el USB');
  assert.strictEqual(found.length, 4, 'el Title Update no es un juego');
});

test('instala un GOD y un juego extraido en sus carpetas correctas', async () => {
  const pc = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-'));
  const god = path.join(pc, '0123456789ABCDEF');
  fs.writeFileSync(god, stfs({ titleId: 0x58410a5d, name: 'Juego GOD' }));
  fs.mkdirSync(god + '.data');
  fs.writeFileSync(path.join(god + '.data', 'Data0000'), Buffer.alloc(300000, 7));
  fs.writeFileSync(path.join(god + '.data', 'Data0001'), Buffer.alloc(1000, 8));
  const tu = path.join(pc, 'tu00000002_00000000');
  fs.writeFileSync(tu, stfs({ titleId: 0x58410a5d, type: 0xb0000, name: 'Actualizacion', svod: false }));
  const game = path.join(pc, 'Mi Juego');
  fs.mkdirSync(path.join(game, 'data'), { recursive: true });
  fs.writeFileSync(path.join(game, 'default.xex'), xexWithTitle(0x12345678));
  fs.writeFileSync(path.join(game, 'data', 'x.pak'), Buffer.alloc(5000, 1));

  const units = await content.analyze([god, tu, game]);
  assert.deepStrictEqual(units.map((u) => [u.type, u.kind, u.titleId]), [['stfs', 'god', '58410A5D'], ['stfs', 'tu', '58410A5D'], ['game', 'xex', '12345678']]);
  const opts = { drive: 'Hdd1', gamesDir: '/Hdd1/Games' };
  const plan = await content.plan(units, opts);
  const events = [];
  await ftp.uploadPlan(plan, (p) => events.push(p));
  const base = path.join(root, 'Hdd1/Content/0000000000000000/58410A5D');
  assert.strictEqual(fs.statSync(path.join(base, '00007000/0123456789ABCDEF.data/Data0000')).size, 300000);
  assert.ok(fs.existsSync(path.join(base, '000B0000/tu00000002_00000000')));
  assert.strictEqual(fs.statSync(path.join(root, 'Hdd1/Games/Mi Juego/data/x.pak')).size, 5000);
  assert.ok(!fs.readdirSync(path.join(base, '00007000')).some((n) => n.endsWith('.part')), 'no quedan .part');
  const last = events[events.length - 1];
  assert.strictEqual(last.done, plan.total);
});

test('descarga una carpeta completa al PC', async () => {
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'bajar-'));
  const plan = await ftp.planDownload([{ path: '/Hdd1/Games/Halo 3 (Disco 1)', isDir: true }], dest);
  await ftp.downloadPlan(plan);
  assert.strictEqual(fs.statSync(path.join(dest, 'Halo 3 (Disco 1)', 'media', 'a.bin')).size, 100);
});
