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
  // Carpetas propias del usuario fuera de Games/Content
  mk('Hdd1/XPLAY 500/0000000000000000/4D530919/00007000/ABCDEF9999', stfs({ titleId: 0x4d530919, name: 'Pack Uno' }));
  mk('Hdd1/XPLAY 500/0000000000000000/4D530919/00007000/ABCDEF9999.data/Data0000', Buffer.alloc(10));
  mk('Hdd1/Packs/Accion/5848085B/00007000/1234567890ABCDEF', stfs({ titleId: 0x5848085b, name: 'Pack Dos' }));
  mk('Hdd1/Packs/Sueltos/0011223344556677889900AABBCCDDEEFF001122', stfs({ titleId: 0x41560817, name: 'Suelto GOD' }));
  mk('Hdd1/Packs/Sueltos/0011223344556677889900AABBCCDDEEFF001122.data/Data0000', Buffer.alloc(10));
  mk('Hdd1/E0000ABCDEF12345/4D5307E6/00000001/partida', Buffer.alloc(10));
  mk('Hdd1/Aurora 0.7b.2/Aurora.xex', xexWithTitle(0xffff0055));
  mk('Hdd1/Aurora 0.7b.2/Data/GameData/x/default.xex', xexWithTitle(0x11111111));
  mk('Hdd1/Cache/default.xex', xexWithTitle(0x22222222));
  mk('Game/.keep', '');
  // Lo que habia en la consola de Roger: un juego extraido dentro de "00007000" y un GOD sin carpeta de TitleID
  mk('Hdd1/XPLAY 500/00007000/Default.xex', xexWithTitle(0x43430841));
  mk('Hdd1/XPLAY 500/00007000/nxeart', Buffer.alloc(10));
  mk('Hdd1/XPLAY 500/FC24/00007000/EC764352C729B0F0D50D', stfs({ titleId: 0x454109f4, name: 'EA SPORTS FC 24' }));
  mk('Hdd1/XPLAY 500/FC24/00007000/EC764352C729B0F0D50D.data/Data0000', Buffer.alloc(10));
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

test('recorre todo el disco: Games, Content, carpetas propias, GOD sueltos y paneles', async () => {
  const roots = await games.defaultRoots(ftp);
  assert.deepStrictEqual(roots, ['/Hdd1', '/Usb0']);
  const found = await games.scan(ftp, roots);
  const by = Object.fromEntries(found.map((g) => [g.titleId, g]));
  assert.strictEqual(by['4D5307E6'].kind, 'xex');
  assert.strictEqual(by['4D5307E6'].path, '/Hdd1/Games/Halo 3 (Disco 1)/default.xex');
  assert.strictEqual(by['545107D1'].kind, 'god');
  assert.strictEqual(by['545107D1'].name, 'Forza Motorsport 4');
  assert.ok(by['545107D1']._thumb, 'saca la miniatura del paquete');
  assert.ok(by['415607E6'], 'busca tambien en el USB');
  assert.strictEqual(by['4D530919'].name, 'Pack Uno', 'carpeta 0000000000000000 dentro de una carpeta propia');
  assert.strictEqual(by['5848085B'].name, 'Pack Dos', 'carpeta TitleID suelta');
  assert.strictEqual(by['41560817'].name, 'Suelto GOD', 'GOD suelto con su .data');
  assert.ok(by['FFFF0055'], 'Aurora aparece como app');
  assert.ok(!by['11111111'] && !by['22222222'], 'no entra en Aurora ni en Cache');
  assert.ok(!found.some((g) => g.path.includes('E0000ABCDEF12345')), 'no mezcla partidas de perfiles');
  assert.strictEqual(found.filter((g) => g.titleId === '545107D1').length, 1, 'el Title Update no es un juego');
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

test('encuentra un juego dentro de una carpeta "00007000" y un GOD sin carpeta de TitleID', async () => {
  const found = await games.scan(ftp, ['/Hdd1']);
  const re = found.find((g) => g.titleId === '43430841');
  assert.ok(re, 'el juego extraido en XPLAY 500/00007000 aparece');
  assert.strictEqual(re.path, '/Hdd1/XPLAY 500/00007000/Default.xex');
  const fc = found.find((g) => g.titleId === '454109F4');
  assert.ok(fc && fc.kind === 'god', 'el GOD suelto en FC24/00007000 aparece');
  assert.strictEqual(found.filter((g) => g.titleId === '545107D1').length, 1, 'sin duplicados');
});

test('ordenar: los GOD sueltos van a Content y la carpeta "00007000" toma el nombre del juego', () => {
  const organize = require('../src/core/organize');
  const m = organize.plan([
    { path: '/Hdd1/XPLAY 500/FC24/00007000/EC764352C729B0F0D50D', kind: 'god', titleId: '454109F4', name: 'FC 24' },
    { path: '/Hdd1/XPLAY 500/LEFT 4 DEAD/Content/0000000000000000/45410830/00007000/DFB19F72249033F55D09', kind: 'god', titleId: '45410830' },
    { path: '/Hdd1/XPLAY 500/RE2/content/0000000000000000/5841144C/000D0000/8F6A9A98', kind: 'xbla', titleId: '5841144C' },
    { path: '/Hdd1/Content/0000000000000000/4D53082D/00007000/C3F9141EEEAB02D2FE3C', kind: 'god', titleId: '4D53082D' },
    { path: '/Hdd1/XPLAY 500/00007000/Default.xex', kind: 'xex', titleId: '43430841', officialName: 'Resident Evil' },
    { path: '/Hdd1/XPLAY 500/Halo 3/default.xex', kind: 'xex', titleId: '4D5307E6', officialName: 'Halo 3' },
  ]);
  const to = Object.fromEntries(m.map((x) => [x.from, x.to]));
  assert.strictEqual(to['/Hdd1/XPLAY 500/FC24/00007000/EC764352C729B0F0D50D'], '/Hdd1/Content/0000000000000000/454109F4/00007000/EC764352C729B0F0D50D');
  assert.strictEqual(to['/Hdd1/XPLAY 500/LEFT 4 DEAD/Content/0000000000000000/45410830/00007000/DFB19F72249033F55D09'], '/Hdd1/Content/0000000000000000/45410830/00007000/DFB19F72249033F55D09');
  assert.strictEqual(to['/Hdd1/XPLAY 500/RE2/content/0000000000000000/5841144C/000D0000/8F6A9A98'], '/Hdd1/Content/0000000000000000/5841144C/000D0000/8F6A9A98');
  assert.strictEqual(to['/Hdd1/XPLAY 500/00007000'], '/Hdd1/XPLAY 500/Resident Evil');
  assert.strictEqual(m.length, 4, 'lo que ya esta bien no se mueve');
});

test('una carpeta que no se puede leer (aun reintentando) queda anotada para no perder sus juegos', async () => {
  let calls = 0;
  const stub = {
    list: async (dir) => {
      if (dir === '/Hdd1') return [{ name: 'XPLAY 500', isDir: true, path: '/Hdd1/XPLAY 500' }];
      if (dir === '/Hdd1/XPLAY 500') { calls++; throw new Error('timeout'); }
      return [];
    },
  };
  const found = await games.scan(stub, ['/Hdd1']);
  assert.strictEqual(calls, 2, 'se reintenta una vez');
  assert.deepStrictEqual(found.failed, ['/Hdd1/XPLAY 500']);
});
