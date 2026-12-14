'use strict';
/*
 * Simulador del puente de Android: la interfaz de www/ (con android-shim.js y preload.js) en una ventana sin Node,
 * y www/nodejs/main.js en este proceso con un modulo "bridge" falso, unidos como lo hace CapacitorNodeJS.
 * Contra una consola simulada (FTP + xbdm). Comprueba conexion, contrasena cifrada, Internet por "Android" y juegos.
 *   xvfb-run -a node mobile/test/android-bridge.e2e.js
 */
const { _electron: electron } = require('playwright-core');
const Module = require('module');
const EventEmitter = require('events');
const path = require('path');
const fs = require('fs');
const os = require('os');
const net = require('net');
const ROOT = path.resolve(__dirname, '..', '..');
const { start, xexWithTitle } = require(path.join(ROOT, 'test', 'helpers', 'xboxserver'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (c, m) => { if (!c) throw new Error(m); };

(async () => {
  // consola simulada
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'x360a-'));
  const put = (p, d) => { const f = path.join(root, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, d); };
  put('Hdd1/launch.ini', '[Paths]\r\nDefault = Hdd:\\Aurora\\Aurora.xex\r\n[Plugins]\r\nplugin1 = Hdd:\\xbdm.xex\r\nplugin2 = Hdd:\\JRPC2.xex\r\n');
  put('Hdd1/Aurora/Aurora.xex', xexWithTitle(0xffff0055));
  put('Hdd1/Games/Nebula Drift/default.xex', xexWithTitle(0xd0000001));
  const { server, port } = await start(root);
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
  await new Promise((r) => xbdm.listen(0, '127.0.0.1', r));
  process.env.BLUE360_XBDM_PORT = String(xbdm.address().port);

  // modulo "bridge" falso para www/nodejs/main.js
  const toPage = [];
  let page = null;
  const channel = new EventEmitter();
  channel.send = (eventName, ...args) => { const msg = { eventName, args }; if (page) page.evaluate((x) => window.__fromNode(x), msg).catch(() => {}); else toPage.push(msg); };
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'android-data-'));
  const origResolve = Module._resolveFilename;
  Module._resolveFilename = function (req, ...rest) { return req === 'bridge' ? 'bridge' : origResolve.call(this, req, ...rest); };
  require.cache.bridge = { id: 'bridge', filename: 'bridge', loaded: true, exports: { channel, getDataPath: () => dataDir } };
  const httpLog = [];
  require(path.join(__dirname, '..', 'www', 'nodejs', 'main.js'));

  const appE = await electron.launch({ args: [path.join(__dirname, 'harness-main.js'), '--no-sandbox', '--disable-gpu'] });
  page = await appE.firstWindow();
  const errors = [];
  // Capacitor falso: CapacitorNodeJS <-> este proceso; CapacitorHttp responde desde aqui; SecureStorage en memoria
  await page.exposeFunction('__toNode', (eventName, args) => { channel.emit(eventName, ...(args || [])); });
  await page.exposeFunction('__http', async (url) => { httpLog.push(url); return { status: 200, data: Buffer.from(JSON.stringify({ tag_name: 'v1.0.0', assets: [] })).toString('base64') }; });
  await page.addInitScript(() => {
    const L = {};
    window.__fromNode = (msg) => (L[msg.eventName] || []).forEach((cb) => cb({ args: msg.args }));
    const mem = {};
    const base = {
      registerPlugin: (name) => {
        if (name === 'CapacitorNodeJS') return { addListener: (ev, cb) => { (L[ev] = L[ev] || []).push(cb); }, whenReady: async () => {}, send: ({ eventName, args }) => window.__toNode(eventName, args) };
        if (name === 'CapacitorHttp') return { request: async ({ url }) => window.__http(url) };
        if (name === 'SecureStorage') return { internalGetItem: async ({ prefixedKey }) => ({ data: mem[prefixedKey] || null }), internalSetItem: async ({ prefixedKey, data }) => { mem[prefixedKey] = data; } };
        return {}; // otros plugins (p. ej. WebView de capacitor.js) no se usan aqui
      },
    };
    // capacitor.js (el de verdad) intenta reemplazar o completar window.Capacitor: aqui manda el simulado
    const fake = new Proxy(base, { set: () => true, defineProperty: () => true });
    Object.defineProperty(window, 'Capacitor', { get: () => fake, set: () => {}, configurable: false });
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('file://' + path.join(__dirname, '..', 'www', 'index.html'));
  await page.waitForSelector('#connect:not([hidden])', { timeout: 15000 }).catch((e) => { console.error('errores:', errors); throw e; });
  check(await page.evaluate(() => App.isAndroid), 'la interfaz debe saber que esta en Android');
  check(await page.evaluate(() => document.documentElement.classList.contains('android')), 'falta la clase android');

  const r = await page.evaluate((p) => window.companion.ftp.connect({ host: '127.0.0.1', port: p, user: 'xboxftp', password: 'secreto', remember: true }), port);
  check(r.ok, 'no conecta por el puente: ' + JSON.stringify(r));
  const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'companion', 'ajustes.json'), 'utf8'));
  check(saved.consoles[0].password && saved.consoles[0].password.alg === 'aes-256-gcm', 'la contrasena debe guardarse cifrada');
  check(!JSON.stringify(saved).includes('secreto'), 'la contrasena no debe quedar en claro');
  await page.evaluate(() => { App.state.conn = { host: '127.0.0.1', server: 'Aurora' }; App.showShell(); });
  await page.waitForSelector('#shell:not([hidden])');
  await page.evaluate(() => App.go('games', { scan: true }));
  await page.waitForFunction(() => document.querySelectorAll('.shelf .game').length >= 2, null, { timeout: 30000 });
  await sleep(500);
  await page.screenshot({ path: path.join(ROOT, 'build', 'android-juegos.png') });
  // lanzar desde la biblioteca
  await page.evaluate(() => App.launchXex('/Hdd1/Games/Nebula Drift/default.xex', 'Nebula Drift'));
  await sleep(1500);
  check(cmds.some((c) => c.includes('magicboot title="Hdd1:\\Games\\Nebula Drift\\default.xex"') || (/ord=421/.test(c) && c.includes(Buffer.from('Nebula Drift').toString('hex').toUpperCase()))), 'no lanzo por xbdm desde Android');
  // Internet por la pila de Android (busqueda de actualizacion)
  await page.evaluate(() => window.companion.update.check());
  check(httpLog.some((u) => /api\.github\.com/.test(u)), 'las peticiones a Internet deben ir por CapacitorHttp');
  check(!(await page.locator('.piv[data-view="install"]').isVisible()), 'Instalar (archivos del PC) no debe verse en Android');
  // la conexion automatica funciona tambien aqui
  const auto = await page.evaluate(() => window.companion.ftp.auto());
  check(auto.ok && auto.data.mode, 'auto-conexion por el puente: ' + JSON.stringify(auto));

  await appE.close();
  server.close(); xbdm.close();
  if (errors.length) { console.error('Errores en la ventana:', errors); process.exit(1); }
  console.log('PUENTE ANDROID OK: conexion, contrasena cifrada (AES-GCM con clave del Keystore), biblioteca, lanzar, Internet por Android, auto-conexion');
  process.exit(0);
})().catch((e) => { console.error('PUENTE ANDROID FALLO:', e); process.exit(1); });
