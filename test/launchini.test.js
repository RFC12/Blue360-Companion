'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { listPlugins, patchForBlue360, setPluginEnabled, toFtpPath } = require('../src/core/launchini');

// Los mismos casos que manager/installer.c (ini_check) de Blue360, para comportarse igual que el Manager.
const cases = [
  ['[Plugins]\r\nplugin1 = Hdd:\\UsbdSecPatch.xex\r\nplugin2 = Hdd:\\xbdm.xex\r\n',
   '[Plugins]\r\nplugin1 = Hdd:\\bt360.xex\r\n; plugin1 = Hdd:\\UsbdSecPatch.xex\r\nplugin2 = Hdd:\\xbdm.xex\r\n', 1],
  ['[Plugins]\r\nplugin1 = Hdd:\\bt360.xex\r\n', '[Plugins]\r\nplugin1 = Hdd:\\bt360.xex\r\n', 0],
  ['[QuickLaunchButtons]\r\nDefault = Hdd:\\Aurora\\Aurora.xex\r\n[Plugins]\r\nplugin1 = Hdd:\\a.xex\r\nplugin2 = \r\n[Settings]\r\nnohud = true\r\n',
   '[QuickLaunchButtons]\r\nDefault = Hdd:\\Aurora\\Aurora.xex\r\n[Plugins]\r\nplugin1 = Hdd:\\a.xex\r\nplugin2 = Hdd:\\bt360.xex\r\n[Settings]\r\nnohud = true\r\n', 0],
  ['[Settings]\nnohud = true', '[Settings]\nnohud = true\n[Plugins]\nplugin1 = Hdd:\\bt360.xex\n', 0],
  ['[plugins]\n; plugin1 = old\nplugin1 = Hdd:\\bt360.xex\nplugin3 = Hdd:\\hiddriver360.xex\n',
   '[plugins]\n; plugin1 = old\nplugin1 = Hdd:\\bt360.xex\n; plugin3 = Hdd:\\hiddriver360.xex\n', 1],
];

test('patchForBlue360 se comporta como el instalador del Manager', () => {
  for (const [input, expected, disabled] of cases) {
    const r = patchForBlue360(input);
    assert.strictEqual(r.text, expected, JSON.stringify(input));
    assert.strictEqual(r.disabled, disabled);
  }
});

test('sin ranuras libres no se toca el archivo', () => {
  assert.throws(() => patchForBlue360('[Plugins]\r\nplugin1 = a\r\nplugin2 = b\r\nplugin3 = c\r\nplugin4 = d\r\nplugin5 = e\r\n'), /ranuras/);
});

test('listPlugins ve activos, comentados, Blue360 y conflictos', () => {
  const p = listPlugins('[Paths]\nDefault = x\n[Plugins]\nplugin1 = Hdd:\\bt360.xex\n; plugin2 = Hdd:\\xbdm.xex\nplugin3 = Usb:\\UsbdSecPatch.xex\n[Settings]\nplugin4 = no\n');
  assert.deepStrictEqual(p.map((x) => [x.slot, x.enabled, x.isBlue360, x.isConflict]), [[1, true, true, false], [2, false, false, false], [3, true, false, true]]);
});

test('setPluginEnabled comenta y descomenta sin tocar el resto', () => {
  const t = '[Plugins]\r\nplugin1 = Hdd:\\a.xex\r\nplugin2 = Hdd:\\b.xex\r\n';
  const off = setPluginEnabled(t, 2, false);
  assert.strictEqual(off, '[Plugins]\r\nplugin1 = Hdd:\\a.xex\r\n; plugin2 = Hdd:\\b.xex\r\n');
  assert.strictEqual(setPluginEnabled(off, 2, true), t);
});

test('toFtpPath traduce rutas de DashLaunch a rutas del FTP de Aurora', () => {
  assert.strictEqual(toFtpPath('Hdd:\\bt360.xex'), '/Hdd1/bt360.xex');
  assert.strictEqual(toFtpPath('Hdd1:\\Plugins\\x.xex'), '/Hdd1/Plugins/x.xex');
  assert.strictEqual(toFtpPath('Usb:\\xbdm.xex'), '/Usb0/xbdm.xex');
  assert.strictEqual(toFtpPath('Usb1:\\a.xex'), '/Usb1/a.xex');
  assert.strictEqual(toFtpPath('Flash:\\x.xex'), null);
});
