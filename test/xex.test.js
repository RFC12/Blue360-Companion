'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { parseXex, findOverlaps, hex } = require('../src/core/xex');

test('lee la cabecera del bt360.xex oficial v3.4.0 (XDK)', () => {
  const x = parseXex(fs.readFileSync(path.join(__dirname, 'fixtures', 'bt360_oficial_head.bin')));
  assert.strictEqual(hex(x.base), '0x81E60000');
  assert.strictEqual(x.imageSize, 0x100000);
  assert.strictEqual(hex(x.end), '0x81F60000');
  assert.ok(x.isDll);
  assert.strictEqual(hex(x.entryPoint), '0x81EDD290');
});

test('rechaza archivos que no son XEX2', () => {
  assert.throws(() => parseXex(Buffer.from('MZ esto no es un xex, es un exe de Windows')), /No es un XEX2/);
  assert.throws(() => parseXex(Buffer.alloc(4)), /corto/);
});

test('findOverlaps detecta plugins que piden la misma memoria', () => {
  const o = findOverlaps([
    { id: 'a', base: 0x91430000, end: 0x91530000 },
    { id: 'b', base: 0x91500000, end: 0x91600000 },
    { id: 'c', base: 0x81e60000, end: 0x81f60000 },
  ]);
  assert.deepStrictEqual(o, [{ a: 'a', b: 'b', from: 0x91500000, to: 0x91530000 }]);
});
