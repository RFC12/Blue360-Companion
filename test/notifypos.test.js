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
