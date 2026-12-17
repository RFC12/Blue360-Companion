'use strict';
const test = require('node:test');
const assert = require('node:assert');
const cf = require('../src/renderer/js/coverfit');

function wrap(W, H, spineX, spineW, noise = 0) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    const part = x < spineX ? [40, 90, 160] : x < spineX + spineW ? [230, 200, 40] : [200, 60, 40];
    // algo de "dibujo" en trasera y portada para que no sean planas
    const tex = x < spineX || x >= spineX + spineW ? ((x * 7 + y * 3) % 23) * 2 : 0;
    const n = noise ? Math.round((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453 % 1) * noise) : 0;
    data[i] = part[0] + tex + n; data[i + 1] = part[1] + tex + n; data[i + 2] = part[2] + n; data[i + 3] = 255;
  }
  return { width: W, height: H, data };
}

test('vertical: solo portada', () => {
  const a = cf.analyze({ width: 300, height: 420, data: new Uint8ClampedArray(300 * 420 * 4) });
  assert.strictEqual(a.kind, 'front');
});

test('carátula completa de Xbox 360 (900x600, lomo 430-470)', () => {
  const a = cf.analyze(wrap(900, 600, 430, 40));
  assert.strictEqual(a.kind, 'wrap');
  assert.ok(Math.abs(a.spine.x - 430) <= 3 && Math.abs(a.spine.w - 40) <= 4, JSON.stringify(a));
});

test('carátula de otra consola con el lomo descentrado (1000x665, lomo 473-526)', () => {
  const a = cf.analyze(wrap(1000, 665, 473, 53, 10));
  assert.ok(Math.abs(a.spine.x - 473) <= 4 && Math.abs(a.spine.x + a.spine.w - 526) <= 4, JSON.stringify(a));
  const r = cf.regions({ width: 1000, height: 665 }, a);
  assert.strictEqual(r.back.x, 0); assert.strictEqual(r.front.x + r.front.w, 1000);
});
