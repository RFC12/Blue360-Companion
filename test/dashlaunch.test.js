'use strict';
const test = require('node:test');
const assert = require('node:assert');
const dl = require('../src/core/dashlaunch');

const INI = '; launch.xex V3.0 config file\r\n[Paths]\r\nDefault = Hdd:\\Aurora\\Aurora.xex\r\nBUT_A =\r\n\r\n[Plugins]\r\nplugin1 = Hdd:\\xbdm.xex\r\n\r\n[Settings]\r\n; si true se quita el limite\r\npingpatch = true ; comentario\r\nliveblock = false\r\nrarezas = 7\r\n\r\n[Externals]\r\nftpport = 21\r\n';

test('lee opciones conocidas, plugins y desconocidas', () => {
  const r = dl.read(INI);
  const o = Object.fromEntries(r.options.map((x) => [x.key, x]));
  assert.strictEqual(o.Default.value, 'Hdd:\\Aurora\\Aurora.xex');
  assert.strictEqual(o.pingpatch.value, true);
  assert.strictEqual(o.liveblock.value, false);
  assert.strictEqual(o.contpatch.present, false);
  assert.deepStrictEqual(r.plugins, [{ key: 'plugin1', value: 'Hdd:\\xbdm.xex' }]);
  assert.deepStrictEqual(r.other.map((e) => e.key), ['rarezas', 'ftpport']);
});

test('cambia solo la linea del valor y anade lo que falta en su seccion', () => {
  const out = dl.apply(INI, [
    { section: 'Settings', key: 'pingpatch', value: false },
    { section: 'Settings', key: 'contpatch', value: true },
    { section: 'Paths', key: 'BUT_A', value: 'Hdd:\\XeXMenu\\default.xex' },
  ]);
  assert.ok(out.includes('pingpatch = false ; comentario\r\n'), out);
  assert.ok(out.includes('BUT_A = Hdd:\\XeXMenu\\default.xex\r\n'));
  assert.ok(/rarezas = 7\r\ncontpatch = true\r\n\r\n\[Externals\]/.test(out), out);
  assert.ok(out.startsWith('; launch.xex V3.0 config file\r\n'), 'conserva comentarios');
  assert.strictEqual(dl.read(out).options.find((x) => x.key === 'contpatch').value, true);
  assert.throws(() => dl.apply(INI, [{ section: 'Paths', key: 'Default', value: 'a\nb' }]));
});
