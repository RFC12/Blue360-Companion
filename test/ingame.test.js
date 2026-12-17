'use strict';
const test = require('node:test');
const assert = require('node:assert');
const net = require('net');

/** xbdm falso que imita la consola real: dentro de un juego magicboot contesta OK pero no hace nada. */
function fakeConsole({ jrpc = true, start = 'Hdd1:\\Aurora 0.7b.2\\Aurora.xex' } = {}) {
  const state = { running: start, cmds: [] };
  const srv = net.createServer((s) => {
    s.on('error', () => {});
    s.write('201- connected\r\n');
    s.on('data', (d) => {
      const c = d.toString().trim();
      state.cmds.push(c);
      const panel = (r) => /aurora|dash\.xex/i.test(r);
      const inGame = !panel(state.running);
      const m = c.match(/magicboot title="([^"]+)"/);
      // un juego que no arranca (ejecutable danado): la consola vuelve al panel de Xbox
      const start = (pth) => {
        const dest = state.broken && state.broken.test(pth) ? '\\Device\\Flash\\dash.xex' : pth;
        // como en la consola real: un ayudante del sistema aparece un momento mientras carga el juego
        if (state.lhelper) { state.running = '\\Device\\Flash\\lhelper.xex'; setTimeout(() => { state.running = dest; }, 1500); } else state.running = dest;
      };
      // magicboot solo funciona en Aurora: dentro de un juego y en el panel de Xbox se ignora (comprobado en consola real)
      if (m && /aurora/i.test(state.running) && !state.ignoreMagic) start(m[1]);
      const ex = c.match(/ord=421 .*params="A\\0\\A\\4\\7\/(\d+)\\([0-9A-F]+)\\7\/(\d+)\\([0-9A-F]+)\\1\\0\\1\\0\\"/);
      if (ex && jrpc && !state.noEx) {
        const pth = Buffer.from(ex[2], 'hex').toString('latin1').slice(0, -1);
        const mnt = Buffer.from(ex[4], 'hex').toString('latin1').slice(0, -1);
        assert.strictEqual(mnt, pth.replace(/\\[^\\]+$/, ''), 'la carpeta montada es la del .xex');
        if (inGame && state.stuck && !panel(pth)) { /* el juego no suelta: se ignora */ } else if (inGame && state.exToDash) state.running = '\\Device\\Flash\\dash.xex'; else start(pth);
      }
      const j = c.match(/ord=420 .*params="A\\0\\A\\2\\7\/(\d+)\\([0-9A-F]+)\\1\\0\\"/);
      if (j && jrpc) {
        const txt = Buffer.from(j[2], 'hex').toString('latin1');
        assert.strictEqual(Number(j[1]), txt.length, 'la longitud debe contar el 0 final');
        assert.ok(txt.endsWith('\0'));
        // como en la consola real (registro del 14-12): desde un juego, XamLoaderLaunchTitle cierra el juego y a veces
        // el nuevo no arranca y se queda en el panel de Xbox (FFFE07D1)
        if (inGame && state.stuck) { /* ignorado */ } else if (inGame && state.jrpcToDash) state.running = '\\Device\\Flash\\dash.xex';
        else start(txt.slice(0, -1));
      }
      const k = c.match(/ord=599 .*params="A\\0\\A\\2\\7\/(\d+)\\([0-9A-F]+)\\7\/(\d+)\\([0-9A-F]+)\\"/);
      if (k && jrpc && inGame && state.pkgInGameFail) {
        // consola real (17-12): dentro de un juego la ruta de dispositivo no hace nada y la de unidad dice "no encontrado"
        const pth = Buffer.from(k[2], 'hex').toString('latin1');
        s.write(/^Hdd1:/i.test(pth) ? '200- 2\r\n' : '200- 0\r\n');
        return;
      }
      if (k && jrpc) {
        const pth = Buffer.from(k[2], 'hex').toString('latin1');
        const xex = Buffer.from(k[4], 'hex').toString('latin1');
        assert.strictEqual(xex, 'default.xex\0');
        state.running = pth.slice(0, -1); state.pkg = true;
      }
      if (/^xbeinfo running/.test(c)) s.write(`202- multiline response follows\r\nname="${state.running}"\r\n.\r\n`);
      else if (/type=16 /.test(c)) {
        const tid = panel(state.running) ? 'FFFE07D1' : (state.pkg ? '58410A6E' : /batman/i.test(state.running) ? '57520802' : '4156084E');
        s.write(jrpc ? `200- ${tid}\r\n` : '400- unknown command\r\n');
      }
      else s.write('200- OK\r\n');
    });
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => { process.env.BLUE360_XBDM_PORT = String(srv.address().port); r({ srv, state }); }));
}
const fresh = () => { delete require.cache[require.resolve('../src/core/xbdm')]; return require('../src/core/xbdm'); };

test('desde Aurora sin plugin RPC abre con magicboot', async () => {
  const { srv, state } = await fakeConsole({ jrpc: false });
  const x = fresh();
  const r = await x.smartLaunch('127.0.0.1', '/Hdd1/XPLAY 500/PROTOTYPE/default.xex', { waitMs: 3000 });
  assert.strictEqual(r.method, 'magicboot');
  assert.match(state.running, /PROTOTYPE/);
  srv.close();
});

test('dentro de un juego cambia con XamLoaderLaunchTitleEx (421) montando la carpeta del juego', async () => {
  const { srv, state } = await fakeConsole({ start: 'Hdd1:\\XPLAY 500\\PROTOTYPE\\default.xex' });
  const x = fresh();
  const r = await x.smartLaunch('127.0.0.1', '/Hdd1/XPLAY 500/Batman Arkham City/Default.xex', { waitMs: 4000 });
  assert.strictEqual(r.method, 'jrpc-ex');
  assert.strictEqual(state.running, '\\Device\\Harddisk0\\Partition1\\XPLAY 500\\Batman Arkham City\\Default.xex');
  assert.ok(state.cmds.some((c) => c.includes('module="xam.xex" ord=421')));
  srv.close();
});

test('si 421 no esta disponible, dentro de un juego usa XamLoaderLaunchTitle (420)', async () => {
  const { srv, state } = await fakeConsole({ start: 'Hdd1:\\XPLAY 500\\PROTOTYPE\\default.xex' });
  state.noEx = true;
  const x = fresh();
  const r = await x.smartLaunch('127.0.0.1', '/Hdd1/XPLAY 500/Batman Arkham City/Default.xex', { waitMs: 3000 });
  assert.strictEqual(r.method, 'jrpc');
  assert.deepStrictEqual(r.tries, ['jrpc-ex', 'jrpc']);
  srv.close();
});

test('sin JRPC2 dentro de un juego no finge: da un error claro', async () => {
  const { srv } = await fakeConsole({ jrpc: false, start: 'Hdd1:\\XPLAY 500\\PROTOTYPE\\default.xex' });
  const x = fresh();
  await assert.rejects(x.smartLaunch('127.0.0.1', '/Hdd1/XPLAY 500/Batman/default.xex', { waitMs: 2000 }), (e) => e.code === 'NEED_JRPC');
  srv.close();
});

test('FTP cerrado (juego abierto): error rapido FTP_OFFLINE, sin colgarse', async () => {
  const { XboxFtp } = require('../src/core/xboxftp');
  const f = new XboxFtp();
  const dead = net.createServer(); await new Promise((r) => dead.listen(0, '127.0.0.1', r));
  const port = dead.address().port; dead.close();
  f.target = { host: '127.0.0.1', port, user: 'x' }; f._password = 'x';
  const t0 = Date.now();
  await assert.rejects(f.run(async () => 1), (e) => e.code === 'FTP_OFFLINE');
  assert.ok(Date.now() - t0 < 2500);
});

test('GOD/Arcade: abre el contenedor con XamContentLaunchImageFromFileInternal', async () => {
  const { srv, state } = await fakeConsole();
  const x = fresh();
  const t0 = Date.now();
  const r = await x.smartLaunch('127.0.0.1', '/Hdd1/XPLAY 500/JUEGOSARCADE XBOX360/584108D1/000D0000/642E9DAF', { waitMs: 4000 });
  assert.strictEqual(r.method, 'jrpc-content');
  assert.strictEqual(state.running, '\\Device\\Harddisk0\\Partition1\\XPLAY 500\\JUEGOSARCADE XBOX360\\584108D1\\000D0000\\642E9DAF');
  assert.ok(Date.now() - t0 < 2000, 'el cambio debe detectarse en menos de 2 s');
  srv.close();
});

test('GOD sin JRPC2: pide activarlo, no finge', async () => {
  const { srv } = await fakeConsole({ jrpc: false });
  const x = fresh();
  await assert.rejects(x.smartLaunch('127.0.0.1', '/Hdd1/Content/0000000000000000/4D5307E6/00007000/ABC', { waitMs: 1500 }), (e) => e.code === 'NEED_JRPC');
  srv.close();
});

test('consulta el estado real antes de lanzar aunque la interfaz tenga uno guardado (Aurora viejo)', async () => {
  const { srv, state } = await fakeConsole({ start: 'Hdd1:\\XPLAY 500\\PROTOTYPE\\default.xex' });
  const x = fresh();
  // la interfaz cree que sigue en Aurora (dato de hace segundos), pero ya hay un juego cargado
  const hint = { path: '/Hdd1/Aurora 0.7b.2/Aurora.xex', isDash: true, jrpc: true, titleId: null, at: Date.now() };
  try {
    const r = await x.smartLaunch('127.0.0.1', '/Hdd1/XPLAY 500/Batman Arkham City/Default.xex', { waitMs: 4000, hint });
    assert.strictEqual(r.method, 'jrpc-ex', 'dentro de un juego debe usar el plugin RPC, no magicboot');
    assert.ok(!state.cmds.some((c) => /^magicboot/.test(c)), 'no debe intentar magicboot primero');
  } finally { srv.close(); }
});

test('OpenRPC: la app fija la version revisada (SHA-256) y el hueco de JRPC2 se reutiliza', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'main', 'handlers.js'), 'utf8');
  assert.match(src, /sha256: '2cf327b19df259b42bf1db5ac2ba509109e1d7d60dcfe189d24995015845ee09'/);
  assert.match(src, /releases\/download\/v1\.0\.0\/OpenRPC\.xex/);
  const dl = require('../src/core/dashlaunch');
  const ini = '[Plugins]\r\nplugin1 = Hdd:\\xbdm.xex\r\nplugin2 = Hdd:\\JRPC2.xex\r\n';
  const out = dl.apply(ini, [{ section: 'Plugins', key: 'plugin2', value: 'Hdd:\\OpenRPC.xex' }]);
  assert.match(out, /plugin2 = Hdd:\\OpenRPC\.xex/);
  assert.match(out, /plugin1 = Hdd:\\xbdm\.xex/);
});

test('juego GOD/Arcade con ruta rara: el TitleID decide que es un juego y cambia por JRPC', async () => {
  const { srv, state } = await fakeConsole({ start: 'game:\\default.xex' });
  const x = fresh();
  try {
    const r = await x.smartLaunch('127.0.0.1', '/Hdd1/XPLAY 500/PROTOTYPE/default.xex', { waitMs: 4000 });
    assert.strictEqual(r.method, 'jrpc-ex');
    assert.match(state.running, /PROTOTYPE/);
  } finally { srv.close(); }
});

test('en Aurora con plugin RPC abre con 421 aunque magicboot se ignore', async () => {
  const { srv, state } = await fakeConsole();
  state.ignoreMagic = true;
  const x = fresh();
  try {
    const r = await x.smartLaunch('127.0.0.1', '/Hdd1/XPLAY 500/PROTOTYPE/default.xex', { waitMs: 4000 });
    assert.strictEqual(r.method, 'jrpc-ex');
  } finally { srv.close(); }
});

test('dentro de un juego, si JRPC cierra el juego y la consola cae al panel de Xbox, abre el juego desde ahi', async () => {
  const { srv, state } = await fakeConsole({ start: 'Hdd1:\\XPLAY 500\\Gears of War 2\\default2.xex' });
  state.exToDash = true; // como 420 en la consola real: cierra el juego y el nuevo no arranca
  const x = fresh();
  const r = await x.smartLaunch('127.0.0.1', '/Hdd1/XPLAY 500/PROTOTYPE/default.xex', { waitMs: 9000 });
  // desde el panel de Xbox magicboot se ignora: sale con 421
  assert.strictEqual(r.method, 'jrpc-ex');
  assert.deepStrictEqual(r.tries, ['jrpc-ex', 'jrpc-ex']);
  assert.match(state.running, /PROTOTYPE/);
  srv.close();
});

test('si el juego nuevo no arranca, no deja la consola en el panel de Xbox: vuelve a Aurora y lo explica', async () => {
  const { srv, state } = await fakeConsole({ start: 'Hdd1:\\XPLAY 500\\Gears of War 2\\default2.xex' });
  state.broken = /PROTOTYPE/;
  const x = fresh();
  await assert.rejects(
    x.smartLaunch('127.0.0.1', '/Hdd1/XPLAY 500/PROTOTYPE/default.xex', { waitMs: 7000, home: async () => '/Hdd1/Aurora 0.7b.2/Aurora.xex' }),
    (e) => e.code === 'NO_START' && e.backHome === true,
  );
  assert.match(state.running, /Aurora\.xex$/);
  assert.ok(!state.cmds.some((c) => /dash\.xex/.test(c)), 'nunca debe pedir el panel de Xbox');
  srv.close();
});

test('el ayudante lhelper.xex que aparece al cargar no cuenta como haber llegado', async () => {
  const { srv, state } = await fakeConsole({ start: 'Hdd1:\\XPLAY 500\\PROTOTYPE\\default.xex' });
  state.lhelper = true;
  const x = fresh();
  const r = await x.smartLaunch('127.0.0.1', '/Hdd1/XPLAY 500/Bulletstorm 360/default parches.xex', { waitMs: 6000 });
  assert.strictEqual(r.method, 'jrpc-ex');
  assert.match(r.now.consolePath || r.now.path, /parches\.xex$/);
  srv.close();
});

test('GOD con licencia de otra consola: la consola contesta 5 (acceso denegado) y la app lo explica sin reintentar', async () => {
  const net2 = require('net');
  let calls = 0;
  const srv = net2.createServer((s) => {
    s.on('error', () => {}); s.write('201- connected\r\n');
    s.on('data', (d) => {
      const c = d.toString().trim();
      if (/^xbeinfo running/.test(c)) return s.write('202- multiline response follows\r\nname="Hdd1:\\Aurora 0.7b.2\\Aurora.xex"\r\n.\r\n');
      if (/type=16 /.test(c)) return s.write('200- FFFE07D1\r\n');
      if (/ord=599/.test(c)) { calls++; return s.write('200- buf_addr=00000020\r\n'); }
      if (/buf_addr=0x00000020/.test(c)) return s.write('200- 5\r\n');
      return s.write('200- OK\r\n');
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  process.env.BLUE360_XBDM_PORT = String(srv.address().port);
  const x = fresh();
  await assert.rejects(x.smartLaunch('127.0.0.1', '/Hdd1/XPLAY 500/JUEGOSARCADE XBOX360/53450813/00007000/2672A735FFF7A11D7F2C706A18D6CE8B53', { waitMs: 3000 }), (e) => e.code === 'LICENSE');
  assert.strictEqual(calls, 1, 'no debe reintentar con otras formas');
  assert.deepStrictEqual(x.packageLicense(Buffer.concat([Buffer.alloc(0x22c), Buffer.from('ffffffffffffffff', 'hex'), Buffer.alloc(0x200)])).free, true);
  srv.close();
});

test('pedir Aurora estando ya en Aurora no hace nada y es un exito', async () => {
  const { srv, state } = await fakeConsole();
  const x = fresh();
  const r = await x.smartLaunch('127.0.0.1', '/Hdd1/Aurora 0.7b.2/Aurora.xex', { waitMs: 2000 });
  assert.strictEqual(r.method, 'already');
  assert.ok(!state.cmds.some((c) => /ord=42|magicboot/.test(c)));
  srv.close();
});

test('juego que no suelta el control: pasa por Aurora y abre el nuevo desde alli', async () => {
  const { srv, state } = await fakeConsole({ start: 'Hdd1:\\XPLAY 500\\PROTOTYPE\\default.xex' });
  state.stuck = true;
  const x = fresh();
  try {
    const r = await x.smartLaunch('127.0.0.1', '/Hdd1/XPLAY 500/Batman Arkham City/Default.xex', { waitMs: 2500, home: '/Hdd1/Aurora 0.7b.2/Aurora.xex' });
    assert.ok(r.tries.includes('via-aurora'), JSON.stringify(r.tries));
    assert.match(state.running, /Batman Arkham City/);
  } finally { srv.close(); }
});

test('Arcade desde dentro de otro paquete: "no encontrado" falso, pasa por Aurora y lo abre', async () => {
  const { srv, state } = await fakeConsole({ start: '\\Device\\Package_066381C0\\default.xex' });
  state.pkg = true; state.pkgInGameFail = true;
  const x = fresh();
  try {
    const r = await x.smartLaunch('127.0.0.1', '/Hdd1/Content/0000000000000000/58410847/000D0000/9F2DAA064D494AA8', { waitMs: 2500, home: '/Hdd1/Aurora 0.7b.2/Aurora.xex' });
    assert.ok(r.tries.includes('via-aurora'), JSON.stringify(r.tries));
    assert.match(state.running, /58410847/);
  } finally { srv.close(); }
});

test('lanzar va en un hilo del sistema para que la llamada termine y no llene la tabla del plugin', async () => {
  const { srv, state } = await fakeConsole();
  const x = fresh();
  try {
    await x.smartLaunch('127.0.0.1', '/Hdd1/XPLAY 500/PROTOTYPE/default.xex', { waitMs: 3000 });
    await x.smartLaunch('127.0.0.1', '/Hdd1/XPLAY 500/JUEGOSARCADE XBOX360/584108D1/000D0000/642E9DAF', { waitMs: 3000 });
    const calls = state.cmds.filter((c) => /ord=(420|421|599) /.test(c));
    assert.ok(calls.length >= 2);
    assert.ok(calls.every((c) => / system module=/.test(c)), calls.join('\n'));
  } finally { srv.close(); }
});
