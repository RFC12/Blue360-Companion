'use strict';
/*
 * Prueba en un Android de verdad (emulador de GitHub Actions): la app instalada desde el APK, con su Node incluido,
 * contra una consola simulada en el equipo del runner (10.0.2.2 desde el emulador; FTP en el puerto 21, xbdm en 730).
 * Se controla por el depurador del WebView (solo en compilaciones de depuracion).
 *   sudo node mobile/test/android-device.e2e.js     (con adb forward tcp:9222 al WebView)
 */
const { chromium } = require('playwright-core');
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

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'x360d-'));
  const put = (p, d) => { const f = path.join(root, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, d); };
  put('Hdd1/launch.ini', '[Paths]\r\nDefault = Hdd:\\Aurora\\Aurora.xex\r\n[Plugins]\r\nplugin1 = Hdd:\\xbdm.xex\r\n');
  put('Hdd1/Aurora/Aurora.xex', xexWithTitle(0xffff0055));
  put('Hdd1/Games/Nebula Drift/default.xex', xexWithTitle(0xd0000001));
  put('Hdd1/Games/Iron Harbor/default.xex', xexWithTitle(0xd0000002));
  const { server } = await start(root, { port: 21, host: '0.0.0.0', pasvUrl: '10.0.2.2', pasvMin: 50000 });
  let running = 'Hdd1:\\Aurora\\Aurora.xex';
  const cmds = [];
  const xbdm = net.createServer((s) => { s.on('error', () => {}); s.write('201- connected\r\n'); s.on('data', (d) => {
    const c = d.toString(); cmds.push(c);
    const m = c.match(/magicboot title="([^"]+)"/); if (m) running = m[1];
    if (/^xbeinfo running/.test(c)) s.write(`202- multiline response follows\r\nname="${running}"\r\n.\r\n`);
    else if (/type=16 /.test(c)) s.write(`200- ${/aurora/i.test(running) ? '0' : 'D0000001'}\r\n`);
    else if (/^dirlist/.test(c)) s.write('402- file not found\r\n');
    else s.write('200- OK\r\n');
  }); });
  await new Promise((r) => xbdm.listen(730, '0.0.0.0', r));

  const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
  let page = null;
  for (let i = 0; i < 30 && !page; i++) {
    page = browser.contexts().flatMap((c) => c.pages()).find((p) => /localhost/.test(p.url())) || null;
    if (!page) await sleep(1000);
  }
  check(page, 'no se encontro el WebView de la app');
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.waitForSelector('#connect:not([hidden])', { timeout: 60000 });
  check(await page.evaluate(() => App.isAndroid), 'la app no se reconoce como Android');
  await sleep(1500);
  shotToLog('conectar', await page.screenshot());

  const r = await page.evaluate(() => window.companion.ftp.connect({ host: '10.0.2.2', user: 'xboxftp', password: 'secreto', remember: true }));
  check(r.ok, 'el Node de Android no conecta al FTP: ' + JSON.stringify(r));
  await page.evaluate(() => { App.state.conn = { host: '10.0.2.2', server: 'Aurora' }; App.showShell(); });
  await page.waitForSelector('#shell:not([hidden])');
  await page.evaluate(() => App.go('games', { scan: true }));
  await page.waitForFunction(() => document.querySelectorAll('.shelf .game').length >= 3, null, { timeout: 60000 });
  await sleep(1500);
  shotToLog('juegos', await page.screenshot());
  await page.evaluate(() => App.launchXex('/Hdd1/Games/Nebula Drift/default.xex', 'Nebula Drift'));
  await sleep(2500);
  check(cmds.some((c) => c.includes('Nebula Drift')), 'no llego la orden a xbdm desde el movil');
  // Internet por la pila HTTP de Android (GitHub): no debe fallar por certificados
  const upd = await page.evaluate(() => window.companion.update.check());
  console.log('actualizacion:', JSON.stringify(upd).slice(0, 200));
  check(upd.ok || !/certificate|CERT|SSL/i.test(upd.error || ''), 'error de certificados: ' + upd.error);
  await page.evaluate(() => App.go('consola'));
  await sleep(2500);
  shotToLog('consola', await page.screenshot());
  const saved = await page.evaluate(async () => (await window.companion.settings.get()).data.consoles[0]);
  check(saved && saved.hasPassword, 'la contrasena debe quedar guardada (cifrada con el Keystore)');
  if (errors.length) throw new Error('errores en la app: ' + errors.join(' | '));
  console.log('ANDROID REAL OK: la app instalada abre, su Node conecta por FTP y xbdm, biblioteca, lanzar, Keystore e Internet');
  await browser.close().catch(() => {});
  server.close(); xbdm.close();
  process.exit(0);
})().catch((e) => { console.error('ANDROID REAL FALLO:', e); process.exit(1); });
