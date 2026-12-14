'use strict';
const test = require('node:test');
const assert = require('node:assert');
const net = require('net');
const zlib = require('zlib');
const { buildStfs, buildGpd } = require('./helpers/stfswrite');
const { StfsReader } = require('../src/core/stfsread');
const { parseGpd } = require('../src/core/gpd');

const big = (n, seed) => Buffer.from(Array.from({ length: n }, (_, i) => (i * 31 + seed) & 0xff));
const png = () => {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([sig, zlib.deflateSync(Buffer.alloc(16))]);
};

for (const [sex, pad, copy, label] of [[0, 0, 0, 'female nivel 0'], [1, 0, 1, 'male nivel 0, segunda copia'], [0, 300, 0, 'female nivel 1'], [1, 300, 1, 'male nivel 1, segunda copia']]) {
  test(`STFS: lee archivos fragmentados (${label})`, () => {
    const a = big(9000, 1);
    const b = big(300, 7);
    const c = big(70000, 3);
    const pkg = new StfsReader(buildStfs([{ name: 'Account', data: a }, { name: 'FFFE07D1.gpd', data: b }, { name: '4156084E.gpd', data: c }], { sex, pad, copy, displayName: 'RogerRGH' }));
    assert.strictEqual(pkg.displayName, 'RogerRGH');
    assert.deepStrictEqual(pkg.files.map((f) => f.name), ['Account', 'FFFE07D1.gpd', '4156084E.gpd']);
    assert.ok(pkg.read('Account').equals(a));
    assert.ok(pkg.read('fffe07d1.gpd').equals(b));
    assert.ok(pkg.read('4156084E.gpd').equals(c));
  });
}

test('GPD: logros, imagenes, ignora sincronizacion', () => {
  const g = parseGpd(buildGpd([
    { id: 1, name: 'Primer paso', desc: 'Lo hiciste', locked: 'Haz algo', gs: 10, unlocked: true, image: png() },
    { id: 2, name: 'Experto', desc: 'Bien', locked: 'Sigue', gs: 50, unlocked: false },
  ], { titleName: 'PROTOTYPE' }));
  assert.strictEqual(g.titleName, 'PROTOTYPE');
  assert.strictEqual(g.total, 2);
  assert.strictEqual(g.unlockedCount, 1);
  assert.strictEqual(g.gamerscore, 10);
  assert.strictEqual(g.gamerscoreTotal, 60);
  assert.strictEqual(g.achievements[0].name, 'Primer paso');
  assert.strictEqual(g.achievements[0].unlockedAt.toISOString(), '2026-12-14T05:00:00.000Z');
  assert.strictEqual(g.achievements[1].lockedDescription, 'Sigue');
  assert.ok(g.images.get(101));
});

/* xbdm falso con un perfil en Hdd1:\Content\E000...\FFFE07D1\00010000\E000... */
function fakeXbdm(state) {
  const srv = net.createServer((s) => {
    s.on('error', () => {});
    s.write('201- connected\r\n');
    s.on('data', (d) => {
      const c = d.toString().trim();
      if (/type=16 /.test(c)) return s.write(`200- ${state.title}\r\n`);
      let m = c.match(/^dirlist name="(.*)"$/);
      if (m) {
        const dir = m[1].replace(/\\$/, '');
        if (/^Hdd1:\\Content$/i.test(dir)) return s.write('202- multiline response follows\r\nname="E000123456789ABC" sizehi=0x0 sizelo=0x0 directory\r\nname="0000000000000000" sizehi=0x0 sizelo=0x0 directory\r\n.\r\n');
        if (/00010000$/.test(dir)) return s.write(`202- multiline response follows\r\nname="E000123456789ABC" sizehi=0x0 sizelo=0x${state.pkg.length.toString(16)} changehi=0x01db0000 changelo=0x${(state.version * 0x1000000).toString(16)}\r\n.\r\n`);
        return s.write('402- file not found\r\n');
      }
      m = c.match(/^getfile name="(.*)"$/);
      if (m) {
        state.reads++;
        const len = Buffer.alloc(4); len.writeUInt32LE(state.pkg.length);
        return s.write(Buffer.concat([Buffer.from('203- binary response follows\r\n'), len, state.pkg]));
      }
      s.write('200- OK\r\n');
    });
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => { process.env.BLUE360_XBDM_PORT = String(srv.address().port); r(srv); }));
}

test('Logros en tiempo real: avisa solo de los nuevos, con icono', async (t) => {
  const achs = [
    { id: 1, name: 'Primer paso', desc: 'Lo hiciste', gs: 10, unlocked: true, image: png() },
    { id: 2, name: 'Imparable', desc: 'Ganaste 10 combates', locked: 'Gana combates', gs: 25, unlocked: false, image: png() },
  ];
  const mk = () => buildStfs([{ name: 'Account', data: big(404, 2) }, { name: '4156084E.gpd', data: buildGpd(achs, { titleName: 'PROTOTYPE' }) }], { displayName: 'RogerRGH', pad: 200 });
  const state = { title: '4156084E', pkg: mk(), version: 1, reads: 0 };
  const srv = await fakeXbdm(state);
  t.after(() => srv.close());
  for (const k of Object.keys(require.cache)) if (/src[\\/]core/.test(k)) delete require.cache[k];
  const { AchievementWatcher } = require('../src/core/achievements');
  const got = [];
  let last = null;
  const w = new AchievementWatcher({ host: () => '127.0.0.1', onUnlock: (e) => got.push(e), onState: (s) => { last = s; } });
  await w.tick();
  assert.strictEqual(got.length, 0, 'lo ya conseguido no se anuncia');
  assert.strictEqual(last.profiles[0].gamertag, 'RogerRGH');
  assert.strictEqual(last.profiles[0].unlockedCount, 1);
  assert.strictEqual(last.profiles[0].list.length, 2);
  // sin cambios en el archivo: no se vuelve a descargar
  const reads = state.reads;
  await w.tick();
  assert.strictEqual(state.reads, reads);
  // la consola guarda un logro nuevo
  achs[1].unlocked = true;
  state.pkg = mk(); state.version++;
  await w.tick();
  assert.strictEqual(got.length, 1, JSON.stringify(w.state.profiles.map((p) => ({ u: p.unlockedCount, e: p.error }))) + ' reads=' + state.reads);
  assert.strictEqual(got[0].name, 'Imparable');
  assert.strictEqual(got[0].gamerscore, 25);
  assert.match(got[0].icon, /^data:image\/png;base64,/);
  assert.strictEqual(got[0].unlockedCount, 2);
  // en el panel (Aurora) no hace nada
  state.title = '0';
  await w.tick();
  assert.strictEqual(w.state.titleId, null);
  srv.close();
});
