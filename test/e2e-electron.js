'use strict';
/* Prueba de punta a punta con la app Electron real contra un FTP que imita Aurora (sin consola).
 *   xvfb-run node test/e2e-electron.js   (Linux)   |   node test/e2e-electron.js   (Windows)
 * Necesita: npm install --no-save playwright-core */
const { _electron: electron } = require('playwright-core');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { FtpSrv } = require('ftp-srv');

const HEAD = fs.readFileSync(path.join(__dirname, 'fixtures', 'bt360_oficial_head.bin'));
function fakeXex(base, size, total = 20000) {
  const b = Buffer.alloc(total); HEAD.copy(b);
  const sec = b.readUInt32BE(0x10); b.writeUInt32BE(size, sec + 4); b.writeUInt32BE(base, sec + 0x110);
  const n = b.readUInt32BE(0x14);
  for (let i = 0; i < n; i++) if (b.readUInt32BE(0x18 + i * 8) === 0x10201) b.writeUInt32BE(base, 0x1c + i * 8);
  return b;
}

(async () => {
  const out = path.resolve(process.argv[2] || 'build/e2e');
  fs.mkdirSync(out, { recursive: true });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xbox-'));
  fs.mkdirSync(path.join(root, 'Hdd1'), { recursive: true });
  fs.writeFileSync(path.join(root, 'Hdd1', 'launch.ini'), '[Plugins]\r\nplugin1 = Hdd:\\xbdm.xex\r\nplugin2 = Hdd:\\bt360.xex\r\nplugin3 = Hdd:\\otro.xex\r\n');
  fs.writeFileSync(path.join(root, 'Hdd1', 'xbdm.xex'), fakeXex(0x91f00000, 0x80000));
  fs.writeFileSync(path.join(root, 'Hdd1', 'bt360.xex'), fakeXex(0x91430000, 0x100000));
  fs.writeFileSync(path.join(root, 'Hdd1', 'otro.xex'), fakeXex(0x91500000, 0x80000));
  fs.writeFileSync(path.join(root, 'Hdd1', 'blue360_xsdk_prueba.log'), '==== Blue360 xsdk: plugin de prueba cargado\r\nlatido 1\r\n');
  const port = 2121;
  const server = new FtpSrv({ url: `ftp://127.0.0.1:${port}`, pasv_url: '127.0.0.1', pasv_min: 30000, pasv_max: 30050, greeting: 'FtpDll Ready',
    log: require('bunyan').createLogger({ name: 'e2e', level: 'fatal' }) });
  server.on('login', ({ username, password }, ok, ko) => (username === 'xboxftp' && password === 'prueba' ? ok({ root }) : ko(new Error('530'))));
  await server.listen();

  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'companion-'));
  const app = await electron.launch({ args: [path.resolve(__dirname, '..'), `--user-data-dir=${userData}`, '--no-sandbox', '--disable-gpu'] });
  const win = await app.firstWindow();
  const errors = [];
  win.on('pageerror', (e) => errors.push(String(e)));
  win.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await win.waitForSelector('#connect:not([hidden])');
  // Las capturas son de ayuda: en algunos servidores de CI sin GPU fallan sin que la app tenga la culpa.
  const shot = async (name) => {
    try { await win.screenshot({ path: path.join(out, name), timeout: 10000 }); } catch (e) { console.warn(`aviso: sin captura ${name}: ${e.message.split('\n')[0]}`); }
  };
  await shot('1_conectar.png');
  await win.fill('#host', `127.0.0.1`);
  // el puerto 2121 no es el de la consola: se conecta por el puente con un puerto distinto
  await win.evaluate(() => { window.__port = 2121; });
  const r = await win.evaluate(() => window.companion.ftp.connect({ host: '127.0.0.1', port: 2121, user: 'xboxftp', password: 'prueba', remember: false }));
  if (!r.ok) throw new Error('conexion: ' + r.error);
  const wrong = await win.evaluate(() => window.companion.ftp.connect({ host: '127.0.0.1', port: 2121, user: 'xboxftp', password: 'mal', remember: false }));
  if (wrong.ok || !/contrasena/.test(wrong.error)) throw new Error('la contrasena mala deberia fallar con un mensaje claro: ' + JSON.stringify(wrong));
  await win.evaluate(() => window.companion.ftp.connect({ host: '127.0.0.1', port: 2121, user: 'xboxftp', password: 'prueba', remember: false }));
  // mostrar la app conectada como lo haria el formulario
  await win.evaluate(() => { document.querySelector('#connect').hidden = true; document.querySelector('#shell').hidden = false; document.querySelector('#consoleHost').textContent = '127.0.0.1'; });
  for (const v of ['home', 'plugins', 'files', 'logs', 'install']) {
    await win.click(`.nav[data-view="${v}"]`);
    await win.waitForTimeout(v === 'install' ? 2500 : 900);
    await shot(`2_${v}.png`);
  }
  const insp = await win.evaluate(() => window.companion.plugins.inspect());
  if (!insp.ok || insp.data.overlaps.length !== 1) throw new Error('inspect: ' + JSON.stringify(insp).slice(0, 300));
  await app.close();
  await server.close();
  if (errors.length) { console.error('Errores en la ventana:', errors); process.exit(1); }
  console.log(`E2E OK: conectado, ${insp.data.plugins.length} plugins, ${insp.data.overlaps.length} choque; capturas en ${out}`);
})().catch((e) => { console.error('E2E FALLO:', e); process.exit(1); });
