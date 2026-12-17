'use strict';
// Enlace PC <-> movil: vinculacion por codigo, token, version, modos, sin rebotes y latencia (en este equipo).
const test = require('node:test');
const assert = require('node:assert');
const { LinkServer, LinkClient, LINK_VERSION, sharedIn, isLan } = require('../src/core/link');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let port = 36400;
function pair() {
  const p = port++;
  let tokens = [];
  const got = { pc: [], phone: [] };
  const server = new LinkServer({ id: 'pc', name: 'PC-prueba', port: p, store: { tokens: () => tokens, saveTokens: (l) => { tokens = l; } }, onEvent: (m) => got.pc.push(m) });
  let saved = null;
  const client = new LinkClient({ id: 'movil1234', name: 'Movil', port: p, store: { get: () => saved, set: (v) => { saved = v; } }, onEvent: (m) => got.phone.push(m) });
  return { server, client, got, tokens: () => tokens, saved: () => saved };
}
const until = async (fn, ms = 3000) => { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return true; await sleep(20); } return false; };

test('vincula con el codigo del PC (un solo uso) y despues entra con su token', async () => {
  const { server, client, tokens, saved } = pair();
  await server.start();
  await assert.rejects(client.pair('127.0.0.1', '000000'), /codigo no es valido/i);
  const { code } = server.newCode();
  await client.pair('127.0.0.1', code);
  assert.strictEqual(client.status().state, 'connected');
  assert.strictEqual(tokens().length, 1, 'el PC guarda la vinculacion');
  assert.notStrictEqual(tokens()[0].hash, saved().token, 'el PC solo guarda el hash del token');
  assert.ok(saved().token.length >= 40);
  // el codigo ya no sirve otra vez
  assert.strictEqual(server.info().code, null);
  // reconexion con el token (sin codigo)
  client.close();
  client.start();
  assert.ok(await until(() => client.status().state === 'connected'), 'vuelve a entrar con el token');
  client.close(); server.stop();
});

test('modos: independiente solo datos; sincronizado + seleccion; espejo + navegacion y desplazamiento', () => {
  assert.ok(sharedIn('independent', 'art') && !sharedIn('independent', 'select') && !sharedIn('independent', 'scroll'));
  assert.ok(sharedIn('synced', 'select') && sharedIn('synced', 'filter') && !sharedIn('synced', 'nav'));
  assert.ok(sharedIn('mirror', 'nav') && sharedIn('mirror', 'scroll'));
  assert.ok(isLan('192.168.0.10') && isLan('::ffff:10.0.0.2') && !isLan('8.8.8.8'));
});

test('eventos en los dos sentidos, sin rebotes ni duplicados, y latencia medida', async () => {
  const { server, client, got } = pair();
  await server.start();
  await client.pair('127.0.0.1', server.newCode().code);
  server.emit('mode', { mode: 'mirror' });
  assert.ok(await until(() => client.status().mode === 'mirror'));
  // movil -> PC
  const t0 = Date.now();
  client.emit('nav', { view: 'games' });
  assert.ok(await until(() => got.pc.some((m) => m.type === 'nav')));
  const lat1 = Date.now() - t0;
  // PC -> movil
  const t1 = Date.now();
  server.emit('select', { key: '/Hdd1/Games/A/default.xex' });
  assert.ok(await until(() => got.phone.some((m) => m.type === 'select')));
  const lat2 = Date.now() - t1;
  // lo recibido no vuelve al que lo envio
  await sleep(100);
  assert.ok(!got.phone.some((m) => m.type === 'nav'), 'el movil no recibe su propio evento');
  assert.ok(!got.pc.some((m) => m.type === 'select'), 'el PC no recibe su propio evento');
  // rafaga de desplazamiento (20 por segundo durante 1 s): llegan todas, en orden
  const before = got.pc.length;
  for (let i = 0; i < 20; i++) { client.emit('scroll', { view: 'games', key: `k${i}`, ratio: 0.5 }); await sleep(50); }
  assert.ok(await until(() => got.pc.length - before === 20));
  const keys = got.pc.slice(before).map((m) => m.data.key);
  assert.deepStrictEqual(keys, Array.from({ length: 20 }, (_, i) => `k${i}`));
  // version del protocolo
  assert.ok(got.pc.every((m) => m.v === LINK_VERSION));
  console.log(`latencia local: movil->PC ${lat1} ms, PC->movil ${lat2} ms`);
  assert.ok(lat1 < 200 && lat2 < 200, 'menos de 200 ms en local');
  client.close(); server.stop();
});

test('en modo independiente no se comparte la navegacion; desvincular corta la conexion', async () => {
  const { server, client, got } = pair();
  await server.start();
  await client.pair('127.0.0.1', server.newCode().code);
  client.emit('mode', { mode: 'independent' });
  assert.ok(await until(() => server.mode === 'independent'));
  client.emit('nav', { view: 'files' });
  client.emit('art', { titleId: '4D5307E6' });
  assert.ok(await until(() => got.pc.some((m) => m.type === 'art')));
  assert.ok(!got.pc.some((m) => m.type === 'nav'), 'la navegacion no viaja en modo independiente');
  server.unpair('movil1234');
  assert.ok(await until(() => client.status().state !== 'connected'));
  client.close(); server.stop();
});

test('busqueda automatica (UDP) y enlace del QR', async () => {
  const { discover, parsePairUri } = require('../src/core/link');
  const { server, client } = pair();
  process.env.COMPANION_LINK_DISCOVERY = '0';
  await server.start();
  const udpPort = server.udp && server.udp.address().port;
  const found = await discover({ timeout: 600, port: udpPort, targets: ['127.0.0.1'] });
  assert.strictEqual(found.length, 1, 'encuentra el PC');
  assert.strictEqual(found[0].name, 'PC-prueba');
  assert.strictEqual(found[0].port, server.port);
  // QR: direcciones de red local, puerto y codigo de un solo uso
  const uri = server.pairUri();
  const q = parsePairUri(uri);
  assert.ok(q && /^\d{6}$/.test(q.code) && q.port === server.port);
  assert.strictEqual(parsePairUri('https://evil.example/?c=123456'), null);
  assert.strictEqual(parsePairUri('companion360://link?h=8.8.8.8&c=123456'), null, 'solo direcciones de red local');
  await client.pair('127.0.0.1', q.code);
  assert.strictEqual(client.status().state, 'connected');
  client.close(); server.stop();
});
