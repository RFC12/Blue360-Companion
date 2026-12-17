'use strict';
const test = require('node:test');
const assert = require('node:assert');
const xbdm = require('../src/core/xbdm');
const np = require('../src/core/notifypos');

test('posiciones y llamada a XNotifyPositionUI (xam 652)', async () => {
  assert.strictEqual(np.value('bottom-center'), 2);
  assert.strictEqual(np.value('top-right'), 9);
  assert.throws(() => np.value('x'));
  const sent = [];
  const orig = xbdm.command;
  xbdm.command = async (h, c) => { sent.push(c); return { code: 200, text: 'ok' }; };
  try { await np.set('1.2.3.4', 'top-left'); } finally { xbdm.command = orig; }
  assert.match(sent[0], /module="xam.xex" ord=652 .*params="A\\0\\A\\1\\1\\5\\"/);
});

test('el vigilante espera 20 s tras cambiar de juego y no repite', async () => {
  const origT = xbdm.titleNow; const origC = xbdm.command;
  let tid = '4D53082D'; const sent = [];
  xbdm.titleNow = async () => tid;
  xbdm.command = async (h, c) => { sent.push(c); return { code: 200 }; };
  try {
    const k = new np.Keeper({ host: () => 'h', pick: () => 'top-right' });
    await k.tick();
    assert.strictEqual(sent.length, 0, 'no durante el arranque');
    k.changedAt -= 21000;
    await k.tick(); await k.tick();
    assert.strictEqual(sent.length, 1);
    tid = '454108EF'; await k.tick();
    assert.strictEqual(sent.length, 1);
    k.changedAt -= 21000; await k.tick();
    assert.strictEqual(sent.length, 2);
  } finally { xbdm.titleNow = origT; xbdm.command = origC; }
});

test('aviso con icono y texto Unicode (xam 656) y respaldo ASCII', async () => {
  const net = require('net');
  const sent = [];
  const srv = net.createServer((sk) => { sk.on('error', () => {}); sk.write('201- connected\r\n'); sk.on('data', (d) => { const c = d.toString().trim(); sent.push(c); sk.write(/ord=656/.test(c) ? '400- error\r\n' : '200- OK\r\n'); }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  process.env.BLUE360_XBDM_PORT = String(srv.address().port);
  delete require.cache[require.resolve('../src/core/xbdm')];
  const x = require('../src/core/xbdm');
  try { assert.ok(await x.notifyEx('127.0.0.1', 'Jugando · Ñu', 27)); } finally { srv.close(); }
  const hex = Buffer.from('Jugando · Ñu', 'utf16le').swap16().toString('hex').toUpperCase() + '0000';
  const c656 = sent.find((c) => /ord=656/.test(c));
  assert.ok(c656 && c656.includes(`params="A\\0\\A\\5\\1\\27\\1\\255\\1\\2\\7/${hex.length / 2}\\${hex}\\1\\0\\"`), c656);
  assert.ok(sent.some((c) => /type=12 /.test(c)), 'si 656 falla usa el aviso sencillo');
});

test('las llamadas RPC con testigo se recogen solas (la tabla del plugin no se llena)', async () => {
  const net = require('net');
  const sent = [];
  let polls = 0;
  const srv = net.createServer((sk) => { sk.on('error', () => {}); sk.write('201- connected\r\n'); sk.on('data', (d) => {
    const c = d.toString().trim(); sent.push(c);
    if (/buf_addr=0x00000007/.test(c)) { polls++; sk.write(polls < 2 ? '200- buf_addr=00000007\r\n' : '200- S_OK\r\n'); } else sk.write('200- buf_addr=00000007\r\n');
  }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  process.env.BLUE360_XBDM_PORT = String(srv.address().port);
  delete require.cache[require.resolve('../src/core/xbdm')];
  const x = require('../src/core/xbdm');
  try {
    await x.command('127.0.0.1', 'consolefeatures ver=2 type=0 module="xam.xex" ord=652 as=0 params="A\\0\\A\\1\\1\\2\\"');
    await new Promise((r) => setTimeout(r, 1200));
    assert.strictEqual(polls, 2, 'pide el resultado hasta que termina');
    await x.command('127.0.0.1', 'consolefeatures ver=2 type=16 params="A\\0\\A\\0\\"', { collect: false });
  } finally { srv.close(); }
});
