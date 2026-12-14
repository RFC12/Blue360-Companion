'use strict';
const test = require('node:test');
const assert = require('node:assert');
const net = require('net');
const { summarize, percentile, lowFps, Session } = require('../src/core/perfstats');
const { fakeXenon } = require('./helpers/fakexenon');

test('estadisticas: media, percentiles, 1%/0.1% low, tirones', () => {
  // 990 fotogramas de 16,67 ms y 10 de 50 ms
  const ms = [...Array(990).fill(1000 / 60), ...Array(10).fill(50)];
  const s = summarize(ms);
  assert.strictEqual(s.frames, 1000);
  assert.ok(Math.abs(s.ftAvg - (990 * 1000 / 60 + 500) / 1000) < 1e-9);
  assert.ok(Math.abs(s.low1 - 20) < 1e-9, '1% low = media del 1% peor (10 x 50 ms) = 20 FPS');
  assert.ok(Math.abs(s.low01 - 20) < 1e-9);
  assert.strictEqual(s.stutters, 10);
  assert.strictEqual(s.long, 0);
  assert.ok(Math.abs(s.fpsMax - 60) < 1e-6);
  assert.strictEqual(percentile([1, 2, 3, 4], 50), 2.5);
  assert.strictEqual(lowFps([10, 20, 40], 1), 25);
  // V-Sync alternando 16,7/33,3 no es tiron (no supera la mediana + 8 ms al doble)
  const vs = summarize(Array.from({ length: 200 }, (_, i) => (i % 2 ? 33.3 : 16.7)));
  assert.strictEqual(vs.stutters, 0);
  const sess = new Session({ max: 5 }); sess.add([1, 2, 3, 4, 5, 6, 7]);
  assert.strictEqual(sess.summary().totalFrames, 7); assert.strictEqual(sess.dropped, 2);
  assert.match(sess.csv(), /^frame,frametime_ms,fps\n1,1\.000,1000\.00/);
});

function fakeConsole(xen) {
  const srv = net.createServer((s) => {
    s.on('error', () => {});
    s.write('201- connected\r\n');
    s.on('data', (d) => { const c = d.toString().trim(); const r = xen.handle(c); s.write(r || (/type=16/.test(c) ? '200- 4156084E\r\n' : '200- OK\r\n')); });
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => { process.env.BLUE360_XBDM_PORT = String(srv.address().port); r(srv); }));
}
const fresh = () => { for (const k of Object.keys(require.cache)) if (/src[\\/]core/.test(k)) delete require.cache[k]; return require('../src/core/perf'); };

test('XenonFPS: encuentra g_diag (sin confundirse con un magic suelto) y el anillo, y lee cada fotograma', async (t) => {
  const xen = fakeXenon({ spikeEvery: 30, spikeMs: 50 });
  const srv = await fakeConsole(xen);
  t.after(() => srv.close());
  const perf = fresh();
  const r = new perf.XenonFpsReader('127.0.0.1');
  const st = await r.attach();
  assert.deepStrictEqual([st.installed, st.diag], [true, true]);
  assert.strictEqual(r.diagAddr, 0x91d80000 + 0x9000);
  await new Promise((res) => setTimeout(res, 400));
  const d = await r.readDiag();
  assert.strictEqual(d.patch, 3); assert.strictEqual(d.enabled, 1);
  assert.ok(await r.locateRing(d), 'debe localizar el anillo');
  assert.strictEqual(r.ringAddr, 0x91d80000 + 0xa000);
  assert.strictEqual(r.idxAddr, 0x91d80000 + 0xa000 + 2048);
  await new Promise((res) => setTimeout(res, 1100));
  const fr = await r.readNewFrames();
  assert.ok(fr.length >= 50 && fr.length <= 80, `~66 fotogramas en 1,1 s, hay ${fr.length}`);
  assert.ok(fr.every((v) => Math.abs(v - 1000 / 60) < 0.01 || Math.abs(v - 50) < 0.01), 'los frame times deben salir en ms exactos');
  assert.ok(fr.some((v) => v === 50 || Math.abs(v - 50) < 0.01), 'debe ver los tirones');
});

test('XenonFPS: anillo e indice separados como en la consola real (0x700 bytes, indice ya avanzado)', async (t) => {
  // disposicion medida en la consola del usuario: anillo en +0xf710, indice en +0x10610, indice ~158000
  const xen = fakeXenon({ ringOff: 0xf710, idxGap: 0x700, idx0: 158007, ftMs: 1000 / 30, spikeEvery: 0 });
  const srv = await fakeConsole(xen);
  t.after(() => srv.close());
  const perf = fresh();
  const r = new perf.XenonFpsReader('127.0.0.1');
  await r.attach();
  await new Promise((res) => setTimeout(res, 400));
  assert.ok(await r.locateRing(await r.readDiag()), 'debe localizar el anillo aunque el indice no este al lado');
  assert.strictEqual(r.ringAddr, 0x91d80000 + 0xf710);
  assert.strictEqual(r.idxAddr, 0x91d80000 + 0x10610);
  await new Promise((res) => setTimeout(res, 1100));
  const fr = await r.readNewFrames();
  assert.ok(fr.length >= 25 && fr.length <= 45, `~33 fotogramas en 1,1 s a 30 FPS, hay ${fr.length}`);
  assert.ok(fr.every((v) => Math.abs(v - 1000 / 30) < 0.01));
});

test('XenonFPS: con el overlay oculto no hay anillo, pero D_FRAMES da los FPS; kernel no compatible = 0xBAD', async (t) => {
  const xen = fakeXenon({ overlay: false, patch: 0xbad });
  const srv = await fakeConsole(xen);
  t.after(() => srv.close());
  const perf = fresh();
  const r = new perf.XenonFpsReader('127.0.0.1');
  await r.attach();
  const d = await r.readDiag();
  assert.strictEqual(d.patch, 0xbad);
  assert.strictEqual(await r.locateRing(d), false);
  assert.strictEqual(await r.readNewFrames(), null);
});

test('XenonFPS no cargado: se informa, sin leer memoria', async (t) => {
  const srv = net.createServer((s) => { s.on('error', () => {}); s.write('201- connected\r\n'); s.on('data', () => s.write('202- multiline response follows\r\nname="xboxkrnl.exe" base=0x80040000 size=0x001b0000\r\n.\r\n')); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  process.env.BLUE360_XBDM_PORT = String(srv.address().port);
  t.after(() => srv.close());
  const perf = fresh();
  assert.deepStrictEqual(await new perf.XenonFpsReader('127.0.0.1').attach(), { installed: false });
});
