'use strict';
const test = require('node:test');
const assert = require('node:assert');
const net = require('node:net');

test('lanza un .xex con magicboot y rutas de DashLaunch', async () => {
  const got = [];
  const srv = net.createServer((s) => {
    s.on('error', () => {});
    s.write('201- connected\r\n');
    s.on('data', (d) => { got.push(d.toString()); s.write('200- OK\r\n'); });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  process.env.BLUE360_XBDM_PORT = String(srv.address().port);
  delete require.cache[require.resolve('../src/core/xbdm')];
  const xbdm = require('../src/core/xbdm');
  assert.strictEqual(await xbdm.probe('127.0.0.1'), true);
  const r = await xbdm.launch('127.0.0.1', '/Hdd1/Games/Mi Juego/default.xex');
  assert.strictEqual(r.title, 'Hdd1:\\Games\\Mi Juego\\default.xex');
  assert.ok(got.some((c) => c === 'magicboot title="Hdd1:\\Games\\Mi Juego\\default.xex" directory="Hdd1:\\Games\\Mi Juego"\r\n'), got.join('|'));
  srv.close();
  delete process.env.BLUE360_XBDM_PORT;
});

test('sin xbdm da un error que la interfaz reconoce', async () => {
  process.env.BLUE360_XBDM_PORT = '1'; // nada escucha
  delete require.cache[require.resolve('../src/core/xbdm')];
  const xbdm = require('../src/core/xbdm');
  assert.strictEqual(await xbdm.probe('127.0.0.1'), false);
  await assert.rejects(xbdm.launch('127.0.0.1', '/Hdd1/x/default.xex'), (e) => e.code === 'NO_XBDM');
  delete process.env.BLUE360_XBDM_PORT;
});
