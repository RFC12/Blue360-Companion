'use strict';
// Parches al arrancar (patches:launchWith): el juego se pausa en cuanto su .xex esta en memoria, se comprueba la
// version con el juego en pausa, se escribe y se reanuda; la segunda vez basta con los bytes originales guardados.
const test = require('node:test');
const assert = require('node:assert');
const net = require('net');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeImage } = require('./helpers/fakexex');

const BASE = 0x82000000;
async function setup() {
  const img = makeImage();
  const xi = require('../src/core/xeximage');
  const r = xi.codeRangeFromPe(img.subarray(0, 0x1000), BASE);
  const { hash } = await xi.memoryHashNoFile(img.subarray(r.start - BASE, r.end - BASE));
  const toml = `title_name = "Prueba"\ntitle_id = "ABCD0001"\nhash = "${hash}"\n\n[[patch]]\n    name = "Unlock FPS"\n    is_enabled = false\n    [[patch.be32]]\n        address = 0x82010100\n        value = 0x38600001\n`;
  const web = http.createServer((q, s) => {
    if (q.url === '/pt/tree.json') return s.end(JSON.stringify({ tree: [{ type: 'blob', path: 'patches/ABCD0001 - Prueba.patch.toml' }] }));
    return s.end(toml);
  });
  await new Promise((ok) => web.listen(0, '127.0.0.1', ok));
  const st = { running: 'Hdd1:\\Aurora\\Aurora.xex', mem: null, stopped: false, log: [], writesWhileRunning: 0 };
  const inGame = () => !/aurora/i.test(st.running);
  const xb = net.createServer((s) => {
    s.on('error', () => {});
    s.write('201- connected\r\n');
    s.on('data', (d) => {
      for (const c of d.toString().split('\r\n').filter(Boolean)) {
        if (/^xbeinfo running/.test(c)) { s.write(`202- multiline response follows\r\nname="${st.running}"\r\n.\r\n`); continue; }
        if (/type=16 /.test(c)) { s.write(`200- ${inGame() ? 'ABCD0001' : '0'}\r\n`); continue; }
        if (/ord=421/.test(c)) {
          const m = /\\7\/\d+\\([0-9A-F]+)00\\/.exec(c);
          const p = Buffer.from(m[1], 'hex').toString('latin1').replace(/^\\Device\\Harddisk0\\Partition1/i, 'Hdd1:');
          st.log.push(`launch ${p}`);
          if (/aurora/i.test(p)) { st.running = p; st.mem = null; } else { st.running = p; setTimeout(() => { st.mem = Buffer.from(img); }, 300); }
          s.write('200- buf_addr=00000001\r\n'); continue;
        }
        if (/^modules/.test(c)) { s.write(`202- multiline response follows\r\nname="xboxkrnl.exe" base=0x80040000 size=0x1000\r\n${st.mem ? `name="default.xex" base=0x82000000 size=0x${img.length.toString(16)}\r\n` : ''}.\r\n`); continue; }
        if (/^getfile name="Hdd1:\\launch\.ini"/i.test(c)) {
          const ini = Buffer.from('[Paths]\r\nDefault = Hdd:\\Aurora\\Aurora.xex\r\n[Settings]\r\nlicpatch = false\r\n', 'latin1');
          const len = Buffer.alloc(4); len.writeUInt32LE(ini.length);
          s.write(Buffer.concat([Buffer.from('203- binary response follows\r\n'), len, ini])); continue;
        }
        if (c === 'stop') { st.stopped = true; st.log.push('stop'); s.write('200- OK\r\n'); continue; }
        if (c === 'go') { st.log.push('go'); s.write(st.stopped ? '200- OK\r\n' : '400- not stopped\r\n'); st.stopped = false; continue; }
        let m = /^getmemex addr=0x([0-9a-f]+) length=0x([0-9a-f]+)/i.exec(c);
        if (m) {
          const a = parseInt(m[1], 16) - BASE; const n = parseInt(m[2], 16);
          const parts = [Buffer.from('203- binary response follows\r\n')];
          for (let o = 0; o < n; o += 1024) { const len = Math.min(1024, n - o); const hd = Buffer.alloc(2); hd.writeUInt16LE(len); parts.push(hd, st.mem.subarray(a + o, a + o + len)); }
          s.write(Buffer.concat(parts)); continue;
        }
        m = /^getmem addr=0x([0-9a-f]+) length=0x([0-9a-f]+)/i.exec(c);
        if (m) { const a = parseInt(m[1], 16) - BASE; const n = parseInt(m[2], 16); const hex = st.mem.subarray(a, a + n).toString('hex').toUpperCase().match(/.{1,256}/g).join('\r\n'); s.write(`202- memory data follows\r\n${hex}\r\n.\r\n`); continue; }
        m = /^setmem addr=0x([0-9a-f]+) data=([0-9a-f]+)/i.exec(c);
        if (m) { if (!st.stopped) st.writesWhileRunning++; Buffer.from(m[2], 'hex').copy(st.mem, parseInt(m[1], 16) - BASE); st.log.push(`setmem ${m[1]}`); s.write('200- set\r\n'); continue; }
        s.write('200- OK\r\n');
      }
    });
  });
  await new Promise((ok) => xb.listen(0, '127.0.0.1', ok));
  process.env.BLUE360_XBDM_PORT = String(xb.address().port);
  process.env.COMPANION_E2E = '1';
  process.env.COMPANION_PATCHES_URL = `http://127.0.0.1:${web.address().port}/pt`;
  for (const k of Object.keys(require.cache)) if (/src[\\/](core|main)/.test(k)) delete require.cache[k];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), '360c-ps-'));
  const H = {};
  const P = { name: 'prueba', version: '0', dataDir: () => dir, encrypt: (v) => ({ v }), decrypt: (b) => b.v, send: () => {}, handle: (n, f) => { H[n] = async (...a) => { const r = await f(...a); if (!r.ok) { const e = new Error(r.error); e.code = r.code; throw e; } return r.data; }; } };
  const app = require('../src/main/handlers').register(P);
  app.ftp.target = { host: '127.0.0.1' };
  app.ftp.download = async () => { const e = new Error('cerrado'); e.code = 'FTP_OFFLINE'; throw e; };
  return { st, H, close: () => { xb.close(); web.close(); } };
}

test('parches al arrancar: pausa, comprueba, escribe en pausa y reanuda; la segunda vez, comprobacion rapida', async () => {
  const { st, H, close } = await setup();
  try {
    const file = 'patches/ABCD0001 - Prueba.patch.toml';
    const r = await H['patches:launchWith']({ path: '/Hdd1/Games/Prueba/default.xex', file, ids: [0], titleId: 'ABCD0001' });
    assert.strictEqual(r.writes, 1);
    assert.strictEqual(r.paused, true);
    assert.strictEqual(st.writesWhileRunning, 0, 'nunca se escribe con el juego en marcha');
    assert.strictEqual(st.mem.readUInt32BE(0x10100), 0x38600001);
    const i = st.log.indexOf('stop'); const j = st.log.findIndex((l) => l.startsWith('setmem')); const k = st.log.lastIndexOf('go');
    assert.ok(i >= 0 && i < j && j < k, `orden stop -> setmem -> go: ${st.log.join(', ')}`);
    // segunda vez con el juego abierto: vuelve a Aurora, espera a que el viejo salga y reabre (instancia limpia)
    st.log.length = 0;
    const r2 = await H['patches:launchWith']({ path: '/Hdd1/Games/Prueba/default.xex', file, ids: [0], titleId: 'ABCD0001' });
    assert.strictEqual(r2.writes, 1);
    assert.ok(st.log[0].startsWith('launch Hdd1:\\Aurora'), `primero a Aurora: ${st.log.join(', ')}`);
    assert.ok(!st.log.some((l) => /getmemex/.test(l)));
    assert.strictEqual(st.writesWhileRunning, 0);
  } finally { close(); }
});

// los temporizadores de fondo de la app (logros, rendimiento) no dejan terminar el proceso
test.after(() => setTimeout(() => process.exit(0), 50).unref());
