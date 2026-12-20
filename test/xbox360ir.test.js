'use strict';
const test = require('node:test');
const assert = require('node:assert');
const ir = require('../src/core/xbox360ir');

test('IR Xbox 360: codigos MCE (encender, apagar, alternar) con el bit de alternancia', () => {
  assert.strictEqual(ir.code('on').toString(16), '800f742a');
  assert.strictEqual(ir.code('on', 1).toString(16), '800ff42a');
  assert.strictEqual(ir.code('off').toString(16), '800f7429');
  assert.strictEqual(ir.code('toggle').toString(16), '800f740c');
});

test('IR Xbox 360: tren RC6 modo 6 (cabecera, modo 110, trailer doble, 32 bits)', () => {
  const p = ir.rc6Pattern(ir.code('on'));
  assert.deepStrictEqual(p.slice(0, 11), [2664, 888, 444, 444, 444, 444, 444, 888, 444, 888, 1332]);
  assert.strictEqual(p.length % 2, 1, 'empieza y termina en marca');
  assert.ok(p.every((v) => v % 444 === 0 && v <= 2664));
  // decodificar de vuelta: medios periodos de 444 us
  const halves = []; p.forEach((d, i) => { for (let k = 0; k < d / 444; k++) halves.push(i % 2 === 0 ? 1 : 0); });
  const body = halves.slice(8); // tras la cabecera 6+2
  const bits = []; let i = 0;
  const take = (w) => { const a = body.slice(i, i + w); const b = body.slice(i + w, i + 2 * w); i += 2 * w; return a.every((x) => x === 1) && b.every((x) => x === 0) ? 1 : 0; };
  assert.strictEqual(take(1), 1); // inicio
  assert.deepStrictEqual([take(1), take(1), take(1)], [1, 1, 0]); // modo 6
  assert.strictEqual(take(2), 0); // trailer
  for (let k = 0; k < 32; k++) bits.push(take(1));
  assert.strictEqual(parseInt(bits.join(''), 2).toString(16), '800f742a');
  const b = ir.burst('on', 0, 3);
  assert.strictEqual(b.frequency, 36000);
  assert.strictEqual(b.pattern.length, p.length * 3 + 2);
});
