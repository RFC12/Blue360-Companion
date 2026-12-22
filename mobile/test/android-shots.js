'use strict';
/*
 * Capturas de la interfaz de Android (390x844, como un movil) con el puente simulado, una consola simulada con
 * juegos de TitleID reales y portadas de prueba. Sirve para revisar el diseño movil:
 *   xvfb-run -a node mobile/test/android-shots.js <carpeta-de-portadas-jpg> <carpeta-de-salida>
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
const until = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(50); } return false; };
process.env.COMPANION_LINK_PORT = '36399';
const [coversDir, outDir] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });

const GAMES_N = 6;
const GAMES = [['Gears of War 2', 0x4d53082d], ['Red Dead Redemption', 0x5454082b], ['Devil May Cry', 0x434307f8], ['Halo 3', 0x4d5307e6], ['Forza Motorsport 4', 0x4d530910], ['Bayonetta', 0x534507d6]];
// PERF=1: biblioteca grande (como la del usuario, ~210 juegos) y medicion de fluidez con la CPU frenada
const PERF = process.env.PERF ? Number(process.env.PERF) || 210 : 0;
if (PERF) for (let i = GAMES.length; i < PERF; i++) GAMES.push([`Juego de prueba ${i}`, 0x41560000 + i]);
(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'x360s-'));
  const put = (p, d) => { const f = path.join(root, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, d); };
  put('Hdd1/launch.ini', '[Paths]\r\nDefault = Hdd:\\Aurora\\Aurora.xex\r\n[Plugins]\r\nplugin1 = Hdd:\\xbdm.xex\r\n');
  put('Hdd1/Aurora/Aurora.xex', xexWithTitle(0xffff0055));
  for (const [n, t] of GAMES) put(`Hdd1/Games/${n}/default.xex`, xexWithTitle(t));
  // base de datos de Aurora con los juegos; uno ya con caratula
  {
    const init = require(path.join(ROOT, 'node_modules', 'sql.js'));
    const SQL = await init({ locateFile: (f) => path.join(ROOT, 'node_modules', 'sql.js', 'dist', f) });
    const db = new SQL.Database();
    db.run('CREATE TABLE ContentItems (Id INTEGER, TitleId INTEGER, TitleName TEXT, MediaId INTEGER, DiscNum INTEGER, Directory TEXT, Executable TEXT, BaseVersion INTEGER, FileType INTEGER, ScanPathId INTEGER, Description TEXT, Developer TEXT, Publisher TEXT, LiveRating REAL, LiveRaters INTEGER, ReleaseDate TEXT, GenreFlag INTEGER)');
    GAMES.forEach(([n, t], i) => db.run('INSERT INTO ContentItems VALUES (?, ?, ?, 0, 1, ?, ?, 1, 1, 1, ?, ?, ?, 4.5, 1200, ?, 258)', [i + 1, t, n, `\\Games\\${n}`, 'default.xex', `${n}: descripcion de prueba de Aurora.`, 'Estudio', 'Editora', '2008-11-07']));
    // un juego repetido en otra carpeta (para el analisis de Aurora)
    db.run('INSERT INTO ContentItems VALUES (?, ?, ?, 0, 1, ?, ?, 1, 1, 1, ?, ?, ?, 4.5, 1200, ?, 258)', [99, GAMES[0][1], GAMES[0][0], `\\Games\\Copia\\${GAMES[0][0]}`, 'default.xex', '', '', '', '']);
    put(`Hdd1/Games/Copia/${GAMES[0][0]}/default.xex`, xexWithTitle(GAMES[0][1]));
    db.run('CREATE TABLE TitleUpdates (Id INTEGER, DisplayName TEXT, FileName TEXT, LiveDeviceId TEXT, LivePath TEXT, TitleId INTEGER, MediaId INTEGER, BaseVersion INTEGER, Version INTEGER, Hash TEXT, BackupPath TEXT, FileSize TEXT)');
    db.run('INSERT INTO TitleUpdates VALUES (1, ?, ?, ?, ?, ?, 0, 1, 6, ?, ?, ?)', ['Gears of War 2 Title Update 6', 'tu00000006_00000000', 'x', '\\Cache\\', 0x4D53082D, 'h', 'Game:\\Data\\TitleUpdates\\x\\4D53082D\\h\\tu00000006_00000000', '3.2 MB']);
    db.run('CREATE TABLE MountedDevices (DeviceId TEXT, DeviceName TEXT, MountPoint TEXT)');
    const cbuf = Buffer.from(db.export());
    put('Hdd1/Aurora/Data/DataBases/Content.db', cbuf);
    put('Hdd1/Aurora/Data/Databases/content.db', cbuf);
    const sdb = new SQL.Database();
    sdb.run('CREATE TABLE ScanPaths (Id INTEGER, Path TEXT, DeviceId TEXT, Depth INTEGER, ScriptData TEXT, OptionsFlag INTEGER)');
    sdb.run("INSERT INTO ScanPaths VALUES (1, '\\Games', 'x', 3, '', 0)");
    sdb.run('CREATE TABLE ActiveTitleUpdates (TitleUpdateId INTEGER)'); sdb.run('INSERT INTO ActiveTitleUpdates VALUES (1)');
    sdb.run('CREATE TABLE UserSettings (Name TEXT, Value TEXT, ProfileId TEXT)');
    put('Hdd1/Aurora/Data/Databases/settings.db', Buffer.from(sdb.export()));
    const art = require(path.join(ROOT, 'src', 'core', 'auroraart'));
    put('Hdd1/Aurora/Data/GameData/4D53082D_00000001/GC4D53082D.asset', art.buildAsset({ cover: art.encodeArgb(Buffer.alloc(900 * 600 * 4, 200), 900, 600) }));
  }
  const { server, port } = await start(root);
  let running = 'Hdd1:\\Games\\Gears of War 2\\default.xex';
  const xbdm = net.createServer((s) => { s.on('error', () => {}); s.write('201- connected\r\n'); s.on('data', (d) => {
    const c = d.toString();
    if (/^xbeinfo running/.test(c)) s.write(`202- multiline response follows\r\nname="${running}"\r\n.\r\n`);
    else if (/type=16 /.test(c)) s.write(`200- ${/aurora/i.test(running) ? '0' : '4D53082D'}\r\n`);
    else if (/^dirlist/.test(c)) s.write('402- file not found\r\n');
    else s.write('200- OK\r\n');
  }); });
  await new Promise((r) => xbdm.listen(0, '127.0.0.1', r));
  process.env.BLUE360_XBDM_PORT = String(xbdm.address().port);

  const channel = new EventEmitter();
  let page = null;
  channel.send = (eventName, ...args) => { if (page) page.evaluate((x) => window.__fromNode(x), { eventName, args }).catch(() => {}); };
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'android-data-'));
  const orig = Module._resolveFilename;
  Module._resolveFilename = function (req, ...rest) { return req === 'bridge' ? 'bridge' : orig.call(this, req, ...rest); };
  require.cache.bridge = { id: 'bridge', filename: 'bridge', loaded: true, exports: { channel, getDataPath: () => dataDir } };
  require(path.join(__dirname, '..', 'www', 'nodejs', 'main.js'));

  const covers = fs.readdirSync(coversDir).filter((f) => /\.jpe?g$/i.test(f)).sort().map((f) => fs.readFileSync(path.join(coversDir, f)));
  const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64');
  const appE = await electron.launch({ args: [path.join(__dirname, 'harness-main.js'), '--no-sandbox', '--disable-gpu'] });
  page = await appE.firstWindow();
  const errors = [];
  await page.exposeFunction('__toNode', (eventName, args) => { channel.emit(eventName, ...(args || [])); });
  await page.exposeFunction('__http', async (url) => {
    let m = /CoverInfo\.php\?titleid=([0-9A-F]+)/i.exec(url);
    if (m) {
      const gi = GAMES.findIndex((g) => g[1].toString(16).toUpperCase() === m[1].toUpperCase());
      return { status: 200, headers: { 'Content-Type': 'text/html' }, data: b64({ Covers: [1, 2, 3].map((k) => ({ CoverID: String(k * 1000 + Math.max(gi, 0)), Official: k === 1 ? '1' : '0', Rating: String(5 - k), Username: `fan${k}` })) }) };
    }
    // como XboxUnity: Cover.php redirige a http://assets.xboxunity.net (la app debe seguirla por https)
    m = /Cover\.php\?size=(large|small)&cid=(\d+)/i.exec(url);
    if (m) return { status: 301, data: '', headers: { Location: `http://assets.xboxunity.net/web/Covers/X/${m[2]}/Cover.jpg` } };
    m = /^https:\/\/assets\.xboxunity\.net\/web\/Covers\/X\/(\d+)\//i.exec(url);
    if (m) { const cid = Number(m[1]); const i = (cid % 1000) + Math.floor(cid / 1000) - 1; return { status: 200, data: covers[i % covers.length].toString('base64'), headers: { 'Content-Type': 'image/jpeg' } }; }
    if (/^http:/.test(url)) throw new Error('Android no permite http: ' + url);
    m = /TitleList\.php.*search=([0-9A-F]+)/i.exec(url);
    if (m) { const g = GAMES.find((x) => x[1].toString(16).toUpperCase() === m[1].toUpperCase()); return { status: 200, data: b64({ Items: g ? [{ TitleID: m[1], Name: g[0] }] : [] }) }; }
    if (/api\.github\.com/.test(url)) return { status: 200, headers: {}, data: b64({ tag_name: 'v9.9.9', body: '## Novedades\n- Prueba', assets: [{ name: '360-Companion-9.9.9.apk', browser_download_url: 'https://github.com/RFC12/Blue360-Companion/releases/download/v9.9.9/360-Companion-9.9.9.apk' }] }) };
    return { status: 404, data: '' };
  });
  await page.addInitScript(() => {
    const L = {};
    window.__fromNode = (msg) => (L[msg.eventName] || []).forEach((cb) => cb({ args: msg.args }));
    const mem = {};
    const base = {
      registerPlugin: (name) => {
        if (name === 'CapacitorNodeJS') return { addListener: (ev, cb) => { (L[ev] = L[ev] || []).push(cb); }, whenReady: async () => {}, send: ({ eventName, args }) => window.__toNode(eventName, args) };
        if (name === 'CapacitorHttp') return { request: async ({ url }) => window.__http(url) };
        if (name === 'SecureStorage') return { internalGetItem: async ({ prefixedKey }) => ({ data: mem[prefixedKey] || null }), internalSetItem: async ({ prefixedKey, data }) => { mem[prefixedKey] = data; } };
        if (name === 'BackgroundWork') return { start: async (o) => { (window.__bg = window.__bg || []).push(['start', o]); }, update: async (o) => { (window.__bg = window.__bg || []).push(['update', o]); }, finish: async (o) => { (window.__bg = window.__bg || []).push(['finish', o]); } };
        if (name === 'StorageAccess') return { status: async () => ({ granted: true, kind: 'all-files' }), request: async () => ({ granted: true }) };
        if (name === 'ApkUpdater') {
          const PL = {};
          return {
            addListener: async (ev, cb) => { (PL[ev] = PL[ev] || []).push(cb); return { remove: () => { PL[ev] = []; } }; },
            download: async () => { for (let i = 1; i <= 4; i++) { (PL.progress || []).forEach((cb) => cb({ transferred: i * 25e6, total: 100e6, bytesPerSecond: 8e6 })); await new Promise((r) => setTimeout(r, 120)); } window.__dl = true; return { size: 100e6 }; },
            install: async () => { window.__installed = true; return { needsPermission: false }; },
          };
        }
        return {};
      },
    };
    const fake = new Proxy(base, { set: () => true, defineProperty: () => true });
    Object.defineProperty(window, 'Capacitor', { get: () => fake, set: () => {}, configurable: false });
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('file://' + path.join(__dirname, '..', 'www', 'index.html'));
  await page.waitForSelector('#connect:not([hidden])', { timeout: 15000 });
  await sleep(600);
  await page.screenshot({ path: path.join(outDir, '0-conectar.png') });
  const r = await page.evaluate((p) => window.companion.ftp.connect({ host: '127.0.0.1', port: p, user: 'xboxftp', password: 'secreto', remember: true }), port);
  if (!r.ok) throw new Error('conexion: ' + JSON.stringify(r));
  await page.evaluate(() => { App.state.conn = { host: '127.0.0.1', server: 'Aurora' }; App.showShell(); });
  await page.waitForSelector('#shell:not([hidden])');
  await page.evaluate(() => App.go('games', { scan: true }));
  await page.waitForFunction((n) => document.querySelectorAll('.shelf .game').length >= n, Math.min(GAMES.length, PERF ? 40 : GAMES.length), { timeout: 60000 });
  if (process.env.AUDIT) {
    await require('./responsive-audit')({ page, appE, outDir, errors, sleep });
    server.close(); xbdm.close();
    if (errors.length) { console.error('ERRORES:', errors); process.exit(1); }
    process.exit(0);
  }
  if (PERF) {
    await sleep(4000);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.THROTTLE || 4) });
    await page.evaluate(() => {
      window.__lt = [];
      try { new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__lt.push(e.duration))).observe({ type: 'longtask', buffered: false }); } catch (_) {}
    });
    const frames = async (fn, ms) => page.evaluate(async ({ code, ms }) => {
      const ft = []; let last = performance.now(); let run = true;
      const loop = (t) => { ft.push(t - last); last = t; if (run) requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
      window.__lt = [];
      await (0, eval)(code)();
      await new Promise((r) => setTimeout(r, ms));
      run = false;
      ft.sort((a, b) => a - b);
      const p = (q) => ft[Math.min(ft.length - 1, Math.floor(ft.length * q))] || 0;
      return { frames: ft.length, p50: +p(0.5).toFixed(1), p95: +p(0.95).toFixed(1), max: +p(1).toFixed(1), janky: ft.filter((x) => x > 50).length, longTasks: window.__lt.length, longMax: Math.round(Math.max(0, ...window.__lt)) };
    }, { code: fn, ms });
    const out = {};
    for (const v of ['home', 'games', 'perf', 'files', 'consola', 'store', 'settings', 'blue360']) {
      const t0 = Date.now();
      await page.evaluate((x) => App.go(x), v);
      out[`ir-${v}`] = Date.now() - t0;
      await sleep(1500);
    }
    await page.evaluate(() => App.go('games')); await sleep(2500);
    out.scrollJuegos = await frames("async () => { const v = document.querySelector('#view'); for (let i = 0; i < 40; i++) { v.scrollTop += 120; await new Promise((r) => requestAnimationFrame(r)); } }", 600);
    await page.evaluate(() => App.go('home')); await sleep(2500);
    out.inicioQuieto = await frames('async () => {}', 7000);
    out.abrirInicio = await frames("async () => { App.go('games'); await new Promise((r) => setTimeout(r, 1200)); App.go('home'); }", 2500);
    out.buscar = await frames("async () => { const i = document.querySelector('.home .pal-field input'); i.focus(); for (const ch of 'gear') { i.value += ch; i.dispatchEvent(new Event('input')); await new Promise((r) => setTimeout(r, 120)); } }", 1500);
    out.scrollInicio = await frames("async () => { const v = document.querySelector('#view'); for (let i = 0; i < 30; i++) { v.scrollTop += 90; await new Promise((r) => requestAnimationFrame(r)); } }", 600);
    out.abrirFicha = await frames("async () => { App.go('games'); await new Promise((r) => setTimeout(r, 1500)); document.querySelector('button.game').click(); }", 1500);
    out.tier = await page.evaluate(() => document.documentElement.className);
    console.log('RENDIMIENTO', JSON.stringify(out, null, 1));
    await appE.close(); server.close(); xbdm.close(); process.exit(0);
  }
  await sleep(2500);
  const closeSheets = () => page.evaluate(() => document.querySelectorAll('dialog[open]').forEach((d) => d.close()));
  const shotFull = async (name) => {
    await closeSheets();
    await page.screenshot({ path: path.join(outDir, `${name}.png`) });
    const h = await page.evaluate(() => { const v = document.querySelector('#view'); return v ? v.scrollHeight : 0; });
    if (h > 900) { await page.evaluate(() => { const v = document.querySelector('#view'); v.scrollTop = v.scrollHeight; }); await sleep(400); await page.screenshot({ path: path.join(outDir, `${name}-abajo.png`) }); await page.evaluate(() => { document.querySelector('#view').scrollTop = 0; }); }
  };
  await shotFull('1-juegos');
  for (const [i, v] of ['home', 'perf', 'files', 'consola', 'store', 'settings', 'blue360'].entries()) {
    await page.evaluate((x) => App.go(x), v);
    await sleep(1800);
    await shotFull(`${i + 2}-${v}`);
    const w = await page.evaluate(() => ({ doc: document.querySelector('#shell').scrollWidth, vw: innerWidth }));
    if (w.doc > w.vw + 1) errors.push(`la pantalla ${v} es mas ancha que el movil (${w.doc} > ${w.vw})`);
  }
  // caratulas de Aurora: la lista y poner la de XboxUnity a un juego que no tiene
  await page.evaluate(() => App.go('consola', 'covers'));
  await page.waitForSelector('.cov-row', { timeout: 20000 }).catch(() => errors.push('no aparecio la lista de caratulas de Aurora'));
  await sleep(1500);
  await shotFull('8b-caratulas');
  const rows = await page.evaluate(() => document.querySelectorAll('.cov-row').length);
  if (rows !== GAMES_N + 1) errors.push(`caratulas: ${rows} juegos en la lista (esperados ${GAMES_N + 1}, con el repetido)`);
  await page.evaluate(() => { const r = [...document.querySelectorAll('.cov-row')].find((x) => /5454082B/.test(x.textContent)); r.querySelector('.cov-actions .btn').click(); });
  const gc = path.join(root, 'Hdd1/Aurora/Data/GameData/5454082B_00000002/GC5454082B.asset');
  for (let i = 0; i < 30 && !fs.existsSync(gc); i++) await sleep(500);
  await sleep(800);
  if (!fs.existsSync(gc)) errors.push('la caratula no se subio a la consola');
  else {
    const art = require(path.join(ROOT, 'src', 'core', 'auroraart'));
    const info = art.inspectAsset(fs.readFileSync(gc));
    if (!info || !info[2] || info[2].width !== 900 || info[2].height !== 600) errors.push('la caratula subida no es un .asset 900x600: ' + JSON.stringify(info));
    else console.log('caratula de Aurora OK:', fs.statSync(gc).size, 'bytes');
  }
  await shotFull('8c-caratula-puesta');
  // variantes: elegir la tercera de Halo 3 (se usa en la app y en Aurora)
  await page.evaluate(() => { const r = [...document.querySelectorAll('.cov-row')].find((x) => /4D5307E6/.test(x.textContent)); r.querySelectorAll('.cov-actions .btn')[1].click(); });
  await page.waitForFunction(() => document.querySelectorAll('.var-item img').length >= 3, null, { timeout: 15000 }).catch(() => errors.push('no se ven las variantes'));
  await sleep(500);
  await page.screenshot({ path: path.join(outDir, '8d-variantes.png') });
  await page.evaluate(() => document.querySelectorAll('.var-item')[2].click());
  const gc2 = path.join(root, 'Hdd1/Aurora/Data/GameData/4D5307E6_00000004/GC4D5307E6.asset');
  for (let i = 0; i < 30 && !fs.existsSync(gc2); i++) await sleep(500);
  if (!fs.existsSync(gc2)) errors.push('la variante elegida no llego a Aurora');
  else console.log('variante en Aurora OK');
  await sleep(800);
  await shotFull('8e-variante-puesta');
  // selector sin variantes: buscador, "usar una imagen mia" y consejos de tamaño
  await page.evaluate(() => { App.pickCoverVariant('1CED2911', 'GAMEBOY'); });
  await page.waitForSelector('.var-search input', { timeout: 10000 }).catch(() => errors.push('el selector de caratulas no tiene buscador'));
  await page.evaluate(() => { const d = document.querySelector('.var-tips'); if (d) d.open = true; });
  await sleep(600);
  await page.screenshot({ path: path.join(outDir, '8f-selector-buscar.png') });
  const pick = await page.evaluate(() => ({ own: !!document.querySelector('#sheet [data-own], #sheet .var-own') || [...document.querySelectorAll('#sheet button')].some((b) => /imagen m/i.test(b.textContent)), w: document.querySelector('#sheet').scrollWidth, vw: innerWidth }));
  if (!pick.own) errors.push('el selector no ofrece usar una imagen propia');
  if (pick.w > pick.vw + 1) errors.push(`el selector es mas ancho que el movil (${pick.w})`);
  await page.evaluate(() => document.querySelector('#sheet').close());
  await sleep(400);
  // ficha de un juego en el movil: nada se sale por la derecha
  await page.evaluate(() => App.go('games'));
  await sleep(1200);
  await page.evaluate(() => { const c = document.querySelector('button.game'); if (c) c.click(); });
  await sleep(1500);
  await page.screenshot({ path: path.join(outDir, '8g-ficha-movil.png') });
  const det = await page.evaluate(() => { const b = document.querySelector('#sheetBody'); return b ? { w: b.scrollWidth, cw: b.clientWidth } : null; });
  if (!det) errors.push('no se abrio la ficha del juego');
  else if (det.w > det.cw + 1) errors.push(`la ficha del juego se sale por la derecha (${det.w} > ${det.cw})`);
  await page.evaluate(() => document.querySelector('#sheet').close());
  // buscar y borrar deprisa en la biblioteca: no se traba (antes se rehacian 200 tarjetas por tecla)
  await page.evaluate(() => App.go('games'));
  await page.waitForSelector('.page-head input[type=search], .search input', { timeout: 8000 });
  const typing = await page.evaluate(async () => {
    const inp = document.querySelector('.search input');
    const t0 = performance.now(); let worst = 0;
    const step = async (v) => { const a = performance.now(); inp.value = v; inp.dispatchEvent(new Event('input')); worst = Math.max(worst, performance.now() - a); await new Promise((r) => setTimeout(r, 15)); };
    for (const v of ['g', 'ge', 'gea', 'gear', 'gears']) await step(v);
    for (const v of ['gear', 'gea', 'ge', 'g', '']) await step(v);
    await new Promise((r) => setTimeout(r, 400));
    return { worst, total: performance.now() - t0, cards: document.querySelectorAll('.shelf .game').length };
  });
  if (typing.worst > 50) errors.push(`escribir en el buscador traba: ${typing.worst.toFixed(0)} ms por tecla`);
  if (!typing.cards) errors.push('al borrar la busqueda no vuelven los juegos');
  console.log('buscador:', JSON.stringify(typing));
  // Instalar desde el telefono: explorador de archivos, RAR con contrasena, discos con espacio
  const dl = fs.mkdtempSync(path.join(os.tmpdir(), 'Download-'));
  for (const f of fs.readdirSync(path.join(ROOT, 'test', 'fixtures', 'rar'))) fs.copyFileSync(path.join(ROOT, 'test', 'fixtures', 'rar', f), path.join(dl, f));
  await page.evaluate((d) => { localStorage.setItem('lp.last', d); App.go('install'); }, dl);
  await page.waitForSelector('.dropzone', { timeout: 8000 });
  await sleep(500);
  await page.screenshot({ path: path.join(outDir, '20-instalar.png') });
  await page.evaluate(() => document.querySelector('.dropzone .btn.primary').click());
  await page.waitForSelector('.lp-row', { timeout: 8000 }).catch(() => errors.push('el explorador de archivos del telefono no se abrio'));
  await sleep(300);
  await page.screenshot({ path: path.join(outDir, '20b-explorar-telefono.png') });
  await page.evaluate(() => { const r = [...document.querySelectorAll('.lp-row')].find((x) => /clave\.part1/.test(x.textContent)); r.querySelector('input').click(); });
  await page.evaluate(() => [...document.querySelectorAll('.lp-foot .btn.primary')][0].click());
  await page.waitForSelector('.pw-row', { timeout: 10000 }).catch(() => errors.push('el RAR con contrasena no pide la clave'));
  await sleep(300);
  await page.screenshot({ path: path.join(outDir, '20c-rar-clave.png') });
  await page.evaluate(() => { const i = document.querySelector('.pw-row input'); i.value = 'AnDreX'; document.querySelector('.pw-row .btn').click(); });
  await page.waitForFunction(() => !document.querySelector('.pw-row') && /juego XEX/.test(document.querySelector('.units').textContent), null, { timeout: 10000 }).catch(() => errors.push('con la clave correcta no dice que trae el RAR'));
  await sleep(300);
  await page.screenshot({ path: path.join(outDir, '20d-rar-listo.png'), fullPage: false });
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (wide > 1) errors.push(`Instalar se sale por la derecha (${wide}px)`);
  // Agregar a la consola desde el telefono
  await page.evaluate(() => document.querySelector('#addBtn').click());
  await page.waitForSelector('.add-row', { timeout: 8000 }).catch(() => errors.push('Agregar no muestra las carpetas de la consola'));
  await page.evaluate(() => document.querySelector('.add-what .btn').click());
  await page.waitForSelector('.lp-row', { timeout: 8000 }).catch(() => errors.push('Agregar no abre los archivos del telefono'));
  await page.evaluate(() => document.querySelector('.lp-row input').click());
  await page.evaluate(() => document.querySelector('.lp-foot .btn.primary').click());
  await page.waitForSelector('.add-item', { timeout: 8000 }).catch(() => errors.push('Agregar pierde lo elegido en el telefono'));
  await sleep(500);
  await page.screenshot({ path: path.join(outDir, '21-agregar.png') });
  const addWide = await page.evaluate(() => { const r = document.querySelector('.add').getBoundingClientRect(); return r.right > innerWidth || r.left < 0; });
  if (addWide) errors.push('Agregar se sale de la pantalla');
  await closeSheets();
  // menu de energia (boton de arriba a la derecha)
  await page.evaluate(() => document.querySelector('#disconnect').click());
  await page.waitForSelector('.pw-tile', { timeout: 5000 }).catch(() => errors.push('el boton de energia no abre el menu'));
  await sleep(400);
  await page.screenshot({ path: path.join(outDir, '10-energia.png') });
  const tiles = await page.evaluate(() => [...document.querySelectorAll('.pw-tile b')].map((b) => b.textContent));
  if (!tiles.some((x) => /Apagar/.test(x))) errors.push('el menu de energia no tiene Apagar: ' + tiles.join(', '));
  await closeSheets();
  // inicio: el carrusel pasa solo
  await page.evaluate(() => App.go('home'));
  await sleep(1500);
  const c1 = await page.evaluate(() => (document.querySelector('.flow-caption h3') || {}).textContent);
  await sleep(3600);
  const c2 = await page.evaluate(() => (document.querySelector('.flow-caption h3') || {}).textContent);
  if (!c1 || c1 === c2) errors.push(`el carrusel de inicio no pasa solo (${c1} -> ${c2})`);
  else console.log('carrusel automatico OK:', c1, '->', c2);
  // estilo de los avisos de logros: ejemplo con destellos dorados abajo
  await page.evaluate(() => { App.state.achStyle = { tone: 'gold', effect: 'burst', place: 'bottom', sound: false }; App.previewAchievement(); });
  await sleep(500);
  await page.screenshot({ path: path.join(outDir, '13-aviso-logro.png') });
  const pop = await page.evaluate(() => { const e = document.querySelector('#achPop'); return e && !e.hidden ? e.className : null; });
  if (!pop || !/fx-burst/.test(pop) || !/at-bottom/.test(pop)) errors.push('el aviso de logro no usa el estilo elegido: ' + pop);
  // aviso en la tele: diseños e iconos
  await page.evaluate(() => App.go('settings'));
  await page.waitForSelector('.tvn-design', { timeout: 8000 }).catch(() => errors.push('no aparece el diseño del aviso en la tele'));
  await page.evaluate(() => document.querySelector('.tvn-card').scrollIntoView());
  await sleep(500);
  await page.screenshot({ path: path.join(outDir, '14-aviso-tele.png') });
  await page.evaluate(() => document.querySelector('.tvn-icons').scrollIntoView({ block: 'center' }));
  await sleep(300);
  await page.screenshot({ path: path.join(outDir, '14b-aviso-tele-iconos.png') });
  // posicion de los avisos (tele) y ajuste de una carátula completa (se detecta el lomo)
  await page.evaluate(() => document.querySelector('.np-card').scrollIntoView());
  await sleep(400);
  await page.screenshot({ path: path.join(outDir, '16-posicion-avisos.png') });
  const wrapFile = process.env.WRAP || '';
  if (wrapFile && fs.existsSync(wrapFile)) {
    const durl = 'data:image/jpeg;base64,' + fs.readFileSync(wrapFile).toString('base64');
    await page.evaluate(() => localStorage.setItem('coverFrame.on', '1'));
    await page.evaluate((u) => { App.fitCoverSheet(u).then((r) => { window.__fit = r ? r.width + 'x' + r.height : 'null'; }); }, durl);
    await page.waitForSelector('.fit-out', { timeout: 8000 }).catch(() => errors.push('no se abrio el ajuste de caratula'));
    await sleep(800);
    await page.screenshot({ path: path.join(outDir, '17-ajuste-caratula.png') });
    const out = await page.evaluate(() => document.querySelector('.fit-out').toDataURL('image/png'));
    fs.writeFileSync(path.join(outDir, '17b-aurora-900x600.png'), Buffer.from(out.split(',')[1], 'base64'));
    for (const [i, st] of ['green', 'dark', 'silver'].entries()) {
      await page.evaluate((k) => document.querySelectorAll('.frame-opt')[k].click(), i + 2);
      await sleep(300);
      const o2 = await page.evaluate(() => document.querySelector('.fit-out').toDataURL('image/png'));
      fs.writeFileSync(path.join(outDir, `17c-marco-${st}.png`), Buffer.from(o2.split(',')[1], 'base64'));
    }
    await page.evaluate(() => document.querySelector('.frame-grid').scrollIntoView());
    await sleep(300);
    await page.screenshot({ path: path.join(outDir, '17d-elegir-marco.png') });
    await page.evaluate(() => [...document.querySelectorAll('.fit-sheet .btn.primary')].pop().click());
    await sleep(500);
    const fit = await page.evaluate(() => window.__fit);
    if (fit !== '900x600') errors.push('el ajuste de caratula no devolvio 900x600: ' + fit);
  }
  // horizontal
  await appE.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; w.setContentSize(844, 390); });
  await sleep(1200);
  for (const v of ['home', 'games', 'consola']) {
    await page.evaluate((x) => App.go(x), v);
    await sleep(1500);
    await page.screenshot({ path: path.join(outDir, `12-horizontal-${v}.png`) });
    const w = await page.evaluate(() => ({ doc: document.querySelector('#shell').scrollWidth, vw: innerWidth }));
    if (w.doc > w.vw + 1) errors.push(`en horizontal la pantalla ${v} se sale (${w.doc} > ${w.vw})`);
  }
  // PC: ajustes a 1920x1080 (dos columnas)
  await appE.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].setContentSize(1920, 1080); });
  await sleep(1000);
  await page.evaluate(() => App.go('settings'));
  await sleep(1800);
  await page.screenshot({ path: path.join(outDir, '18-ajustes-pc.png') });
  await page.evaluate(() => document.querySelector('.about-card').scrollIntoView());
  await sleep(400);
  await page.screenshot({ path: path.join(outDir, '18b-acerca-pc.png') });
  await page.evaluate(() => App.go('perf'));
  await sleep(1800);
  await page.screenshot({ path: path.join(outDir, '18c-rendimiento-pc.png') });
  // inicio en PC: todo a la vista y buscador
  await page.evaluate(() => App.go('home'));
  await sleep(2200);
  await page.evaluate(() => { document.querySelectorAll('*').forEach((el) => { if (el.scrollTop) el.scrollTop = 0; }); window.scrollTo(0, 0); });
  await sleep(300);
  console.log('inicio PC:', await page.evaluate(() => { const f = document.querySelector('.home .flow'); return JSON.stringify({ vw: innerWidth, vh: innerHeight, dpr: devicePixelRatio, flow: f && f.getBoundingClientRect().height, cls: f && f.parentElement.className, tiles: Math.round(document.querySelector('.mini-tiles').getBoundingClientRect().bottom) }); }));
  await page.screenshot({ path: path.join(outDir, '19-inicio-pc.png') });
  {
    const below = await page.evaluate(() => { const m = document.querySelector('.mini-tiles'); return m ? Math.round(m.getBoundingClientRect().bottom) : -1; });
    if (below < 0 || below > 1080) errors.push('en PC los accesos rapidos del inicio no caben sin bajar: ' + below);
    await page.click('.home .pal-field input'); await page.keyboard.type('ap'); await sleep(600);
    await page.screenshot({ path: path.join(outDir, '19b-buscador-pc.png') });
    const rows = await page.evaluate(() => document.querySelectorAll('.home .pal-row').length);
    if (!rows) errors.push('el buscador del inicio no da resultados');
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    await page.keyboard.press('Control+k'); await sleep(500);
    if (!(await page.evaluate(() => !!document.querySelector('.pal-sheet')))) errors.push('Ctrl+K no abre el buscador');
    await page.keyboard.type('jue'); await sleep(500);
    await page.screenshot({ path: path.join(outDir, '19c-ctrlk-pc.png') });
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await sleep(400);
  }
  for (const m of ['compact', 'list']) {
    await page.evaluate((x) => { localStorage.setItem('games.view', x); App.go('games'); }, m);
    await sleep(1800);
    await page.screenshot({ path: path.join(outDir, `19d-juegos-${m}-pc.png`) });
  }
  await page.evaluate(() => localStorage.setItem('games.view', 'grid'));
  for (const [tab, shot] of [['aurora', '21-aurora-pc'], ['tus', '21b-tus-pc']]) {
    await page.evaluate((x) => App.go('consola', x), tab);
    await sleep(2500);
    await page.screenshot({ path: path.join(outDir, `${shot}.png`), fullPage: true });
    if (tab === 'aurora' && !(await page.evaluate(() => document.querySelectorAll('.aur-dup').length >= 1))) errors.push('Consola > Juegos en Aurora no muestra el repetido');
    if (tab === 'tus' && !(await page.evaluate(() => document.querySelectorAll('.tu-card').length >= 1))) errors.push('Consola > Actualizaciones no muestra la TU');
  }
  for (const [tab, shot] of [['avisos', '20-avisos-pc'], ['layouts', '20b-layouts-pc']]) {
    await page.evaluate((x) => App.go('consola', x), tab);
    await sleep(1800);
    await page.screenshot({ path: path.join(outDir, `${shot}.png`) });
    if (tab === 'avisos' && !(await page.evaluate(() => document.querySelectorAll('.nsk-card').length >= 5))) errors.push('Consola > Avisos no muestra los 5 disenos');
    if (tab === 'layouts' && !(await page.evaluate(() => document.querySelectorAll('.lay-item').length >= 40))) errors.push('Consola > Layouts no muestra el paquete');
  }
  // tableta en vertical y en horizontal
  for (const [w, hgt] of [[800, 1280], [1280, 800]]) {
    await appE.evaluate(({ BrowserWindow }, sz) => { BrowserWindow.getAllWindows()[0].setContentSize(sz[0], sz[1]); }, [w, hgt]);
    await sleep(1000);
    for (const v of ['home', 'games']) {
      await page.evaluate((x) => App.go(x), v);
      await sleep(1500);
      await page.screenshot({ path: path.join(outDir, `15-tableta-${w}x${hgt}-${v}.png`) });
      const ww = await page.evaluate(() => ({ doc: document.querySelector('#shell').scrollWidth, vw: innerWidth }));
      if (ww.doc > ww.vw + 1) errors.push(`tableta ${w}x${hgt}: ${v} se sale (${ww.doc} > ${ww.vw})`);
    }
  }
  await appE.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; w.setContentSize(390, 844); });
  await sleep(800);
  // modo consola (con teclado: flecha derecha, pestaña siguiente)
  await page.evaluate(() => App.go('games'));
  await sleep(1200);
  await page.evaluate(() => App.consoleMode());
  await page.waitForSelector('.cm .cm-item', { timeout: 10000 }).catch(() => errors.push('el modo consola no muestra juegos'));
  await sleep(1500);
  await page.keyboard.press('ArrowRight'); await sleep(700);
  await page.screenshot({ path: path.join(outDir, '11-modo-consola.png') });
  await page.keyboard.press('e'); await sleep(900); await page.keyboard.press('e'); await sleep(900);
  await page.screenshot({ path: path.join(outDir, '11b-modo-consola-consola.png') });
  await page.keyboard.press('Escape'); await sleep(400);
  if (await page.evaluate(() => !!document.querySelector('.cm'))) errors.push('el modo consola no se cierra con Escape');

  // enlace con el PC: un "PC" (servidor del enlace) en este proceso; se vincula desde Ajustes del movil
  {
    const { LinkServer } = require(path.join(ROOT, 'src', 'core', 'link'));
    let tokens = []; const pcGot = [];
    const pc = new LinkServer({ id: 'pc-prueba', name: 'PC de prueba', port: 36399, store: { tokens: () => tokens, saveTokens: (l) => { tokens = l; } }, onEvent: (m) => pcGot.push(m) });
    await pc.start();
    const { code } = pc.newCode();
    await page.evaluate(() => App.go('settings'));
    await page.waitForSelector('.link-card input', { timeout: 10000 });
    await shotFull('10-enlace-sin-vincular');
    await page.evaluate(([c]) => { const ins = document.querySelectorAll('.link-card input'); ins[0].value = '127.0.0.1'; ins[1].value = c; }, [code]);
    const r0 = await page.evaluate(() => window.companion.link.status());
    if (!r0.ok) errors.push('link:status no responde: ' + JSON.stringify(r0));
    await page.evaluate(() => document.querySelector('.link-card .link-pair .btn.primary').click());
    const ok = await until(() => pc.peers.size > 0, 6000);
    if (!ok) errors.push('el movil no se vinculo con el PC');
    else {
      await sleep(600);
      await shotFull('10b-enlace-vinculado');
      pc.emit('mode', { mode: 'mirror' });
      await sleep(300);
      const t0 = Date.now();
      pc.emit('nav', { view: 'games' });
      const nav = await until(async () => (await page.evaluate(() => App.state.current)) === 'games', 5000);
      console.log(nav ? `espejo PC -> movil: navegacion aplicada en ${Date.now() - t0} ms` : 'espejo: la navegacion no llego');
      if (!nav) errors.push('la navegacion del PC no llego al movil');
      await sleep(800);
      const t1 = Date.now();
      await page.evaluate(() => App.go('files'));
      const back = await until(() => pcGot.some((m) => m.type === 'nav' && m.data.view === 'files'), 5000);
      console.log(back ? `espejo movil -> PC: evento recibido en ${Date.now() - t1} ms` : 'espejo: el movil no envio la navegacion');
      if (!back) errors.push('la navegacion del movil no llego al PC');
      // sin rebote: la navegacion que llego del PC no se devolvio
      if (pcGot.some((m) => m.type === 'nav' && m.data.view === 'games')) errors.push('rebote: el movil devolvio la navegacion del PC');
    }
    pc.stop();
  }

  // actualizacion dentro de la app
  await page.evaluate(() => App.checkUpdates({ silent: false }));
  await sleep(800);
  await page.screenshot({ path: path.join(outDir, '9-actualizacion.png') });
  await page.evaluate(() => { const b = [...document.querySelectorAll('.update-sheet .btn.primary')].pop(); b.click(); });
  await page.waitForFunction(() => window.__installed === true, null, { timeout: 8000 }).catch(() => errors.push('la actualizacion no llego al instalador de Android'));
  await page.screenshot({ path: path.join(outDir, '9-actualizacion-instalando.png') });
  await appE.close();
  server.close(); xbdm.close();
  if (errors.length) { console.error('ERRORES:', errors); process.exit(1); }
  console.log('capturas en', outDir);
  process.exit(0);
})().catch((e) => { console.error('FALLO:', e); process.exit(1); });
