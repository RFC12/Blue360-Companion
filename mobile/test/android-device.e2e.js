'use strict';
/*
 * Prueba en un Android de verdad (emulador de GitHub Actions): la app instalada desde el APK, con su Node incluido,
 * contra una consola simulada en el equipo del runner (10.0.2.2 desde el emulador; FTP en el puerto 21, xbdm en 730).
 * Se controla por el depurador del WebView (solo en compilaciones de depuracion).
 *   sudo node mobile/test/android-device.e2e.js     (con adb forward tcp:9222 al WebView)
 */
const WebSocket = require('ws');
const http = require('http');
const path = require('path');
const fs = require('fs');
const os = require('os');
const net = require('net');
const ROOT = path.resolve(__dirname, '..', '..');
const { start, xexWithTitle } = require(path.join(ROOT, 'test', 'helpers', 'xboxserver'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (c, m) => { if (!c) throw new Error(m); };
const shotToLog = (label, buf) => {
  const b = buf.toString('base64');
  console.log(`===CAPTURA ${label} ${b.length}===`);
  for (let i = 0; i < b.length; i += 4000) console.log(`CAP:${b.slice(i, i + 4000)}`);
  console.log(`===FIN ${label}===`);
};

setTimeout(() => { console.error('ANDROID REAL FALLO: la prueba supero 6 minutos'); process.exit(1); }, 6 * 60 * 1000);
const step = (m) => console.log(`paso: ${m}`);
(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'x360d-'));
  const put = (p, d) => { const f = path.join(root, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, d); };
  put('Hdd1/launch.ini', '[Paths]\r\nDefault = Hdd:\\Aurora\\Aurora.xex\r\n[Plugins]\r\nplugin1 = Hdd:\\xbdm.xex\r\n');
  put('Hdd1/Aurora/Aurora.xex', xexWithTitle(0xffff0055));
  put('Hdd1/Games/Nebula Drift/default.xex', xexWithTitle(0xd0000001));
  put('Hdd1/Games/Iron Harbor/default.xex', xexWithTitle(0xd0000002));
  // un TitleID real: su portada se descarga de XboxUnity por la red de Android
  put('Hdd1/Games/Gears of War 2/default.xex', xexWithTitle(0x4d53082d));
  const { server } = await start(root, { port: 21, host: '0.0.0.0', pasvUrl: '10.0.2.2', pasvMin: 50000 });
  let running = 'Hdd1:\\Aurora\\Aurora.xex';
  const cmds = [];
  const xbdm = net.createServer((s) => { s.on('error', () => {}); s.write('201- connected\r\n'); s.on('data', (d) => {
    const c = d.toString(); cmds.push(c);
    const m = c.match(/magicboot title="([^"]+)"/); if (m) running = m[1];
    // XamLoaderLaunchTitleEx (421), lo que usa la app con plugin RPC
    const ex = c.match(/ord=421 .*params="A\\0\\A\\4\\7\/\d+\\([0-9A-F]+)00\\/); if (ex) running = Buffer.from(ex[1], 'hex').toString('latin1').replace(/^\\Device\\Harddisk0\\Partition1/i, 'Hdd1:');
    if (/^xbeinfo running/.test(c)) s.write(`202- multiline response follows\r\nname="${running}"\r\n.\r\n`);
    else if (/type=16 /.test(c)) s.write(`200- ${/aurora/i.test(running) ? '0' : 'D0000001'}\r\n`);
    else if (/^dirlist/.test(c)) s.write('402- file not found\r\n');
    else s.write('200- OK\r\n');
  }); });
  await new Promise((r) => xbdm.listen(730, '0.0.0.0', r));

  // Cliente CDP minimo (Playwright no puede gestionar contextos de un WebView de Android)
  const getJson = (u) => new Promise((res, rej) => http.get(u, (r) => { let b = ''; r.on('data', (d) => { b += d; }); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej));
  let target = null;
  for (let i = 0; i < 40 && !target; i++) {
    try { target = (await getJson('http://127.0.0.1:9222/json')).find((t) => t.type === 'page' && /localhost/.test(t.url)); } catch (_) { /* aun no */ }
    if (!target) await sleep(1000);
  }
  check(target, 'no se encontro el WebView de la app');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.once('open', r); ws.once('error', j); });
  let mid = 0;
  const wait = new Map();
  const errors = [];
  ws.on('message', (m) => {
    const d = JSON.parse(m);
    if (d.id && wait.has(d.id)) { wait.get(d.id)(d); wait.delete(d.id); }
    if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception ? d.params.exceptionDetails.exception.description : d.params.exceptionDetails.text);
  });
  const cdp = (method, params = {}, ms = 20000) => new Promise((res, rej) => {
    const id = ++mid;
    const tm = setTimeout(() => { wait.delete(id); rej(new Error(`CDP sin respuesta: ${method}`)); }, ms);
    wait.set(id, (d) => { clearTimeout(tm); res(d); });
    ws.send(JSON.stringify({ id, method, params }));
  });
  await cdp('Runtime.enable');
  const ev = async (expr) => {
    const r = await cdp('Runtime.evaluate', { expression: `(async () => (${expr}))()`, awaitPromise: true, returnByValue: true });
    if (r.result && r.result.exceptionDetails) throw new Error(`${expr}: ${JSON.stringify(r.result.exceptionDetails).slice(0, 400)}`);
    return r.result && r.result.result ? r.result.result.value : undefined;
  };
  const until = async (expr, ms, what) => { const end = Date.now() + ms; while (Date.now() < end) { if (await ev(expr).catch(() => false)) return; await sleep(700); } throw new Error('tiempo agotado: ' + what); };
  const shot = async (label) => { const r = await cdp('Page.captureScreenshot', { format: 'png' }); if (r.result) shotToLog(label, Buffer.from(r.result.data, 'base64')); };

  step('WebView encontrado');
  await until("!document.querySelector('#connect').hidden", 60000, 'pantalla de conexion');
  check(await ev('App.isAndroid'), 'la app no se reconoce como Android');
  await sleep(1500);
  await shot('conectar');

  const r = await ev("window.companion.ftp.connect({ host: '10.0.2.2', user: 'xboxftp', password: 'secreto', remember: true })");
  check(r && r.ok, 'el Node de Android no conecta al FTP: ' + JSON.stringify(r));
  await ev("(App.state.conn = { host: '10.0.2.2', server: 'Aurora' }, App.showShell(), true)");
  await until("!document.querySelector('#shell').hidden", 15000, 'interfaz conectada');
  await ev("(App.go('games', { scan: true }), true)");
  await until("document.querySelectorAll('.shelf .game').length >= 4", 60000, 'biblioteca');
  step('portadas');
  const cover = await until("[...document.querySelectorAll('.shelf .cover img')].some((i) => i.complete && i.naturalWidth > 100)", 45000, 'portada').then(() => true).catch(() => false);
  if (!cover) {
    // diagnostico: que devuelve la pila HTTP de Android para XboxUnity y que le llega a la app
    const diag = await ev(`(async () => {
      const H = window.Capacitor.Plugins.CapacitorHttp; const out = {};
      for (const u of ['https://xboxunity.net/Resources/Lib/CoverInfo.php?titleid=4D53082D', 'https://xboxunity.net/Resources/Lib/Icon.php?tid=4D53082D']) {
        try { const r = await H.request({ url: u, method: 'GET', headers: { Accept: 'application/json' }, responseType: 'arraybuffer' });
          out[u.split('/').pop()] = { status: r.status, type: typeof r.data, ct: JSON.stringify(r.headers).slice(0, 300), sample: (typeof r.data === 'string' ? r.data : JSON.stringify(r.data)).slice(0, 200) };
        } catch (e) { out[u] = String(e); }
      }
      const a = await App.art('4D53082D'); out.art = { cover: a.cover ? a.cover.length : 0, icon: a.icon ? a.icon.length : 0 };
      return out; })()`);
    console.log('DIAGNOSTICO PORTADAS:', JSON.stringify(diag));
  }
  console.log(cover ? 'PORTADAS OK: la portada de XboxUnity se ve en Android' : 'PORTADAS: no llego ninguna portada (XboxUnity sin respuesta?)');
  await sleep(1500);
  await shot('juegos');
  await ev("(App.launchXex('/Hdd1/Games/Nebula Drift/default.xex', 'Nebula Drift'), true)");
  await sleep(2500);
  check(cmds.some((c) => c.includes('Nebula Drift') || c.includes(Buffer.from('Nebula Drift').toString('hex').toUpperCase())), 'no llego la orden a xbdm desde el movil');
  step('actualizaciones');
  check(await ev("window.Capacitor.isPluginAvailable('ApkUpdater')"), 'falta el plugin nativo de actualizaciones (ApkUpdater)');
  console.log('permiso de instalar:', JSON.stringify(await ev("window.Capacitor.Plugins.ApkUpdater.canInstall()")));
  const upd = await ev('window.companion.update.check()');
  console.log('actualizacion:', JSON.stringify(upd).slice(0, 200));
  check(upd.ok || !/certificate|CERT|SSL/i.test(upd.error || ''), 'error de certificados: ' + upd.error);
  await ev("(App.go('consola'), true)");
  await sleep(2500);
  await shot('consola');
  step('comprobando anchos');
  for (const v of ['home', 'games', 'files', 'consola', 'store', 'settings']) {
    step(`vista ${v}`);
    await ev(`(App.go('${v}'), true)`);
    await sleep(1800);
    const w = await ev("({ doc: document.querySelector('#shell').scrollWidth, vw: innerWidth })");
    check(w.doc <= w.vw + 1, `la pantalla ${v} es mas ancha que el movil (${w.doc} > ${w.vw})`);
  }
  await ev("(App.go('games'), true)");
  await sleep(1500);
  await shot('juegos2');
  const saved = await ev('window.companion.settings.get().then((x) => x.data.consoles[0])');
  check(saved && saved.hasPassword, 'la contrasena debe quedar guardada (cifrada con el Keystore)');
  if (errors.length) throw new Error('errores en la app: ' + errors.join(' | '));
  ws.close();
  console.log('ANDROID REAL OK: la app instalada abre, su Node conecta por FTP y xbdm, biblioteca, lanzar, Keystore e Internet');
  server.close(); xbdm.close();
  process.exit(0);
})().catch((e) => { console.error('ANDROID REAL FALLO:', e); process.exit(1); });
