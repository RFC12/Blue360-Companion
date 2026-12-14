'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const xi = require('../src/core/xeximage');
const patches = require('../src/core/patches');
const lzx = require('../src/core/lzx');

const { makeImage, makeXex, BASE, PAGE } = require('./helpers/fakexex');

test('XEX: descifra (clave de retail) y descomprime la compresion basica', () => {
  const img = makeImage();
  for (const encrypt of [false, true]) {
    const { header, image } = xi.loadImage(makeXex(img, { encrypt }));
    assert.strictEqual(header.titleId, '12345678');
    assert.strictEqual(header.base, BASE);
    assert.ok(image.equals(img), `imagen identica (cifrado=${encrypt})`);
  }
});

test('XEX: hash de Xenia; el de memoria (thunk ya resuelto por la consola) da lo mismo con y sin el archivo', async () => {
  const img = makeImage();
  const buf = makeXex(img, { encrypt: true });
  const { header, image } = xi.loadImage(buf);
  const fileHash = await xi.moduleHash(header, image, buf);
  assert.match(fileHash, /^[0-9A-F]{16}$/);
  assert.deepStrictEqual(xi.codeRange(header), { start: BASE + PAGE, end: BASE + PAGE * 3 });
  assert.deepStrictEqual(xi.codeRangeFromPe(img.subarray(0, 0x1000), BASE), xi.codeRange(header));
  // en la consola el thunk queda como lis r11 / addi r11 / mtctr / bctr hacia el kernel
  const mem = Buffer.from(img.subarray(PAGE, PAGE * 3));
  const t = 0x1fff0 - PAGE;
  mem.writeUInt32BE(0x3d608007, t); mem.writeUInt32BE(0x396b6f60, t + 4);
  assert.strictEqual(await xi.memoryHash(header, buf, image, mem), fileHash);
  const nf = await xi.memoryHashNoFile(mem);
  assert.strictEqual(nf.hash, fileHash);
  assert.strictEqual(nf.thunks, 1);
});

test('XEX: la copia con parches queda sin cifrar, en compresion basica, con resumen de cabecera valido y el parche', () => {
  const img = makeImage();
  const buf = makeXex(img, { encrypt: true });
  const { header, image } = xi.loadImage(buf);
  const patched = Buffer.from(image);
  xi.applyToImage(patched, BASE, [{ address: BASE + PAGE + 0x100, bytes: Buffer.from('38600001', 'hex') }]);
  const out = xi.buildPlainXex(buf, header, patched);
  const h2 = xi.readHeader(out);
  assert.strictEqual(h2.format.encryption, 0);
  assert.strictEqual(h2.format.compression, 1);
  const s = h2.secOff; const info = out.readUInt32BE(s + 0x108);
  const d = crypto.createHash('sha1').update(out.subarray(s + 8 + info, h2.headerSize)).update(out.subarray(0, s + 8)).digest();
  assert.ok(d.equals(out.subarray(s + 0x164, s + 0x178)), 'header_digest rehecho');
  assert.ok(out.subarray(s + 8, s + 0x108).equals(Buffer.alloc(0x100)), 'firma RSA a cero, como xextool');
  assert.ok(xi.loadImage(out).image.equals(patched));
  // un parche en la zona que el formato guarda como ceros no se puede meter en la copia
  const bad = Buffer.from(image); bad[PAGE * 3 + 0x900] = 1;
  assert.throws(() => xi.buildPlainXex(buf, header, bad), (e) => e.code === 'PATCH_ZERO');
});

test('XEX: tramos de ceros para la compresion basica', () => {
  const img = Buffer.alloc(0x40000, 7); img.fill(0, 0x10000, 0x20000); img.fill(0, 0x30000);
  assert.deepStrictEqual(xi.zeroBlocks(img, 3), [{ data: 0x10000, zero: 0x10000 }, { data: 0x10000, zero: 0x10000 }]);
  const one = xi.zeroBlocks(img, 1);
  assert.strictEqual(one.length, 1);
  assert.strictEqual(one[0].data + one[0].zero, img.length);
});

test('LZX: bloques sin comprimir, marcos de 32 KB y realineado', () => {
  // flujo LZX con un bloque sin comprimir de 40000 bytes (cruza un marco)
  const data = crypto.randomBytes(40000);
  const bits = [];
  const put = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >> i) & 1); };
  put(0, 1); // sin traduccion E8
  put(3, 3); put(40000 >> 8, 16); put(40000 & 0xff, 8); // tipo 3, longitud
  while (bits.length % 16) bits.push(0); // alinear (con 16 bits de relleno si ya lo estaba no hace falta aqui)
  const words = [];
  for (let i = 0; i < bits.length; i += 16) { let w = 0; for (let j = 0; j < 16; j++) w = (w << 1) | bits[i + j]; words.push(w & 0xff, w >> 8); }
  const r = Buffer.alloc(12); r.writeUInt32LE(1, 0); r.writeUInt32LE(1, 4); r.writeUInt32LE(1, 8);
  const stream = Buffer.concat([Buffer.from(words), r, data]);
  const out = lzx.decompress(stream, data.length, 0x8000);
  assert.ok(Buffer.from(out).equals(data));
  assert.throws(() => lzx.decompress(Buffer.from([0xff, 0xff, 0xff, 0xff]), 100, 0x8000), (e) => e.code === 'LZX');
});

test('Parches: lee los .patch.toml de Xenia (todos los tipos, hashes comentados fuera, enteros de 64 bits)', () => {
  const f = patches.parsePatchFile(`title_name = "Juego"
title_id = "12345678"
hash = "D61EAED8BB6A1365" # default.xex
#hash = "6A7504D7D0275AA5" # otra version

[[patch]]
    name = "Unlock FPS"
    desc = "60 FPS"
    author = "alguien"
    is_enabled = false
    [[patch.be32]]
        address = 0x82591de8
        value = 0x60000000
    [[patch.be8]]
        address = 0x82c7bb5f
        value = 0x01

[[patch]]
    name = "Todo"
    is_enabled = true
    [[patch.be16]]
        address = 0x82000010
        value = 0x4800
    [[patch.be64]]
        address = 0x82000020
        value = 0xFFFFFFFFFFFFFFFF
    [[patch.f32]]
        address = 0x82000030
        value = 1.5
    [[patch.array]]
        address = 0x82000040
        value = "0x0102 0304"
    [[patch.string]]
        address = 0x82000050
        value = "hola"
`);
  assert.deepStrictEqual(f.hashes, ['D61EAED8BB6A1365']);
  assert.strictEqual(f.patches.length, 2);
  assert.strictEqual(f.patches[1].enabled, true);
  const w = patches.writesFor(f, [0, 1]).map((x) => `${x.address.toString(16)}=${x.bytes.toString('hex')}`);
  assert.deepStrictEqual(w.sort(), ['82000010=4800', '82000020=ffffffffffffffff', '82000030=3fc00000', '82000040=01020304', '82000050=686f6c61', '82591de8=60000000', '82c7bb5f=01'].sort());
  assert.strictEqual(patches.copyName('default.xex'), 'default parches.xex');
  assert.ok(patches.copyName('un nombre de ejecutable larguisimo para fatx.xex').length <= 42);
});
