'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const L = require('../src/core/launchini');
const N = require('../src/core/notifyskin');
const P = require('../src/core/png');
const lzx = require('../src/core/lzx');

const RE = /360Companion[\\/]Avisos[\\/]/i;
const INI = '[Settings]\r\nnooobe = true\r\n[Plugins]\r\nplugin1 = Hdd:\\xbdm.xex\r\nplugin2 = Hdd:\\OpenRPC.xex\r\nplugin3 = Hdd:\\XenonFPS.xex\r\n';

test('diseno de avisos: una sola linea, primera ranura libre, se cambia y se quita', () => {
  let r = L.setAppPlugin(INI, RE, 'Hdd:\\360Companion\\Avisos\\Beats.xex');
  assert.strictEqual(r.slot, 4);
  assert.match(r.text, /plugin4 = Hdd:\\360Companion\\Avisos\\Beats\.xex\r\n/);
  assert.match(r.text, /plugin3 = Hdd:\\XenonFPS\.xex\r\n/);
  r = L.setAppPlugin(r.text, RE, 'Hdd:\\360Companion\\Avisos\\weed.xex');
  assert.strictEqual((r.text.match(/360Companion/g) || []).length, 1);
  assert.strictEqual(r.slot, 4);
  r = L.setAppPlugin(r.text, RE, null);
  assert.match(r.text, /; plugin4 = Hdd:\\360Companion\\Avisos\\weed\.xex/);
  r = L.setAppPlugin(r.text, RE, 'Hdd:\\360Companion\\Avisos\\Notify.xex');
  assert.match(r.text, /\r\nplugin4 = Hdd:\\360Companion\\Avisos\\Notify\.xex\r\n/);
  // sin ranuras libres: error claro y nada cambia
  const full = INI + 'plugin4 = Hdd:\\a.xex\r\nplugin5 = Hdd:\\b.xex\r\n';
  assert.throws(() => L.setAppPlugin(full, RE, 'Hdd:\\360Companion\\Avisos\\x.xex'), /ranuras libres/);
  // sin [Plugins]
  assert.match(L.setAppPlugin('[Settings]\r\n', RE, 'Hdd:\\360Companion\\Avisos\\x.xex').text, /\[Plugins\]\r\nplugin1 = /);
});

test('paquete de avisos: se leen colores, imagenes y sonido de cada plugin', () => {
  const dir = path.join(__dirname, '..', 'data', 'packs', 'avisos');
  const got = Object.fromEntries(fs.readdirSync(dir).map((f) => [f, N.inspect(fs.readFileSync(path.join(dir, f)))]));
  assert.strictEqual(got['HalloweenNotify.xex'].accent, '#ff5700');
  assert.strictEqual(got['HalloweenNotify.xex'].sound.kind, 'wav');
  assert.ok(got['Beats.xex'].images.background && got['Beats.xex'].images.logo);
  assert.strictEqual(got['Notify.xex'].accent, '#0038ff');
  assert.strictEqual(got['Notify2.xex'].scene, false);
});

test('layouts del paquete: JSON valido con autor', () => {
  const dir = path.join(__dirname, '..', 'data', 'packs', 'layouts');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.cfljson'));
  assert.ok(files.length >= 40);
  for (const f of files) { const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8').replace(/^\uFEFF/, '')); assert.ok(j.info && Array.isArray(j.modes), f); }
});

test('PNG propio: se decodifica igual (zlib) y reduce por promedio', () => {
  const w = 6; const h = 4; const px = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) { px[i * 4] = i * 10; px[i * 4 + 1] = 200; px[i * 4 + 2] = 7; px[i * 4 + 3] = 255; }
  const png = P.encodePng(px, w, h, { opaque: true });
  assert.strictEqual(png.readUInt32BE(16), w);
  const idat = png.subarray(png.indexOf('IDAT') + 4, png.indexOf('IEND') - 8);
  const raw = zlib.inflateSync(idat);
  assert.strictEqual(raw.length, (w * 3 + 1) * h);
  assert.strictEqual(raw[1 + 3 * 5], 50);
  const half = P.resize(px, w, h, 3, 2);
  assert.strictEqual(half[0], 35); // primera caja: pixeles 0,1,6,7 -> 0,10,60,70 -> 35
});

test('LZX con ventana inicial (como las actualizaciones): bloque sin comprimir que no usa la referencia', () => {
  // cabecera: sin E8 (bit 0), bloque tipo 3 (sin comprimir) de 4 bytes: R0..R2 = 1 y los datos
  const bits = [0, 0, 1, 1]; // traduccion E8 no + tipo 3
  const len = 4;
  const all = [...bits, ...len.toString(2).padStart(24, '0').split('').map(Number)];
  while (all.length % 16) all.push(0);
  const words = [];
  for (let i = 0; i < all.length; i += 16) { const v = parseInt(all.slice(i, i + 16).join(''), 2); words.push(v & 0xff, v >> 8); }
  const r = Buffer.alloc(12); r.writeUInt32LE(1, 0); r.writeUInt32LE(1, 4); r.writeUInt32LE(1, 8);
  const input = Buffer.concat([Buffer.from(words), r, Buffer.from([9, 8, 7, 6])]);
  const out = lzx.decompress(input, 4, 32768, Buffer.from([1, 2, 3, 4]));
  assert.deepStrictEqual([...out], [9, 8, 7, 6]);
});

test('layouts del paquete: nombres validos en el disco de la Xbox (FATX: 42 caracteres, sin + ni acentos)', () => {
  const dir = path.join(__dirname, '..', 'data', 'packs', 'layouts');
  for (const f of fs.readdirSync(dir)) { assert.ok(f.length <= 42, f); assert.match(f, /^[A-Za-z0-9 !#$%&'()\-.@[\]^_`{}~]+$/, f); }
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'data', 'packs', 'avisos'))) assert.ok(f.length <= 42, f);
});

test('aurora: juegos repetidos (fila doble, copia en otra carpeta, discos no)', () => {
  const { duplicates } = require('../src/core/auroradb');
  const r = (Id, Directory, Executable, TitleId, extra = {}) => ({ Id, Directory, Executable, TitleId, MediaId: 1, BaseVersion: 2, DiscNum: 0, FileType: 3, ScanPathId: 8, ...extra });
  const g = duplicates([
    r(631, '\\XPLAY 500\\ARCADE\\584108B7\\000D0000', 'F9', 0x584108B7), r(747, '\\content\\0000000000000000\\cc\\584108b7\\000d0000', 'f9', 0x584108B7, { ScanPathId: 7 }),
    r(719, '\\XPLAY 500\\cv\\Content\\0000000000000000\\58410847\\000D0000', '9F', 0x58410847), r(756, '\\content\\0000000000000000\\58410847\\000d0000', '9f', 0x58410847),
    r(534, '\\Content\\0000000000000000\\', 'default.xex', 0x4D530001, { ScanPathId: 0 }), r(538, '\\content\\0000000000000000', 'default.xex', 0x4D530001),
    r(1, '\\x\\d1', 'default.xex', 0x4D530002, { DiscNum: 1 }), r(2, '\\x\\d2', 'default.xex', 0x4D530002, { DiscNum: 2 }),
    r(3, '\\apps\\a', 'a.xex', 0), r(4, '\\apps\\b', 'b.xex', 0),
  ]).map((x) => [x.kind, x.keep, x.drop.join()]);
  assert.deepStrictEqual(g, [['entry', 538, '534'], ['copy', 631, '747'], ['copy', 756, '719']]);
});

test('parches: incompatibles cuando escriben en los mismos bytes', () => {
  const { conflicts } = require('../src/core/patches');
  const w = (address, n) => ({ address, bytes: Buffer.alloc(n) });
  assert.deepStrictEqual(conflicts({ patches: [{ id: 1, writes: [w(100, 4)] }, { id: 2, writes: [w(102, 4)] }, { id: 3, writes: [w(200, 4)] }, { id: 4, writes: [w(104, 4)] }] }),
    { 1: [2], 2: [1, 4], 4: [2] });
});
