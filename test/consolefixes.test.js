'use strict';
const test = require('node:test');
const assert = require('node:assert');
const cf = require('../src/core/consolefixes');

test('riesgos por nombre', () => {
  assert.strictEqual(cf.riskOf('Unlock FPS'), 'fps');
  assert.strictEqual(cf.riskOf('60 FPS'), 'fps');
  assert.strictEqual(cf.riskOf('60 FPS V-Sync'), null);
  assert.strictEqual(cf.riskOf('Texture Streaming Fix'), 'memory');
  assert.strictEqual(cf.riskOf('21:9 Ultrawide Aspect Ratio Support'), 'aspect');
  assert.strictEqual(cf.riskOf('16x Anisotropic Filtering'), 'gpu');
  assert.strictEqual(cf.riskOf('Ambient Occlusion - Option A: Upscaling Fix'), null);
  assert.strictEqual(cf.riskOf('Disable Motion Blur'), null);
  assert.ok(cf.lighterOf('Disable Motion Blur'));
  assert.ok(cf.lighterOf('Performance Patch: Optimized Settings (Smart Shadow Cuts)'));
  assert.ok(!cf.lighterOf('Show FPS'));
});

test('arreglos de XPatch360 cargados', () => {
  const fx = cf.loadFixes();
  assert.ok(fx.length >= 9);
  assert.ok(fx.some((f) => f.titleId === '415607E6' && f.skip));
});

test('RDR: quita Unlock FPS y agrega los probados en consola', () => {
  const rdr = cf.loadFixes().find((f) => f.titleId === '5454082B');
  const out = cf.apply({ titleId: '5454082B', hashes: rdr.hashes.slice(0, 1), patches: [{ id: 0, name: 'Unlock FPS' }, { id: 1, name: 'Disable Motion Blur' }] });
  assert.ok(out.removed.some((r) => r.name === 'Unlock FPS'));
  assert.ok(!out.patches.some((p) => p.name === 'Unlock FPS'));
  assert.ok(out.patches.some((p) => p.console));
  assert.ok(out.patches.find((p) => p.name === 'Disable Motion Blur').lighter);
  const other = cf.apply({ titleId: '5454082B', hashes: ['0000000000000000'], patches: [{ id: 0, name: 'Unlock FPS' }] });
  assert.strictEqual(other.removed.length, 0);
  assert.strictEqual(other.patches[0].risk, 'fps');
});

test('DashLaunch: ajustes recomendados', () => {
  const dl = require('../src/core/dashlaunch');
  const ini = '[Settings]\r\ndebugout = true\r\nliveblock = false\r\nxblapatch = true\r\n';
  const rec = dl.recommend(ini);
  assert.ok(rec.some((c) => c.key === 'debugout' && c.value === false && c.from === true));
  assert.ok(!rec.some((c) => c.key === 'xblapatch'));
  const next = dl.apply(ini, rec);
  assert.match(next, /debugout = false/);
  assert.strictEqual(dl.recommend(next).length, 0);
});
