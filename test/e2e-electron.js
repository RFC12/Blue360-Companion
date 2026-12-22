'use strict';
/*
 * Prueba de punta a punta con la app Electron real contra una consola simulada (FTP con el formato de la Xbox 360
 * y un xbdm falso). Recorre todas las pestanas, navega carpetas, instala un GOD y un juego, lanza un .xex
 * y guarda capturas. Falla si la ventana registra cualquier error.
 *
 *   xvfb-run -a node test/e2e-electron.js [carpeta_capturas]     (necesita: npm install --no-save playwright-core)
 * Juegos y portadas inventados (tools/make_demo_art.py).
 */
const { _electron: electron } = require('playwright-core');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { start, xexWithTitle, stfs } = require('./helpers/xboxserver');
const { buildStfs, buildGpd } = require('./helpers/stfswrite');
const { fakeXenon } = require('./helpers/fakexenon');
const { makeImage, makeXex } = require('./helpers/fakexex');
const xeximage = require('../src/core/xeximage');

const out = path.resolve(process.argv[2] || 'build/e2e');
const ART = path.join(__dirname, 'fixtures', 'demo-art');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function check(cond, msg) { if (!cond) throw new Error(msg); }

(async () => {
  fs.mkdirSync(out, { recursive: true });
  /* ---------- consola simulada ---------- */
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'x360-'));
  const put = (p, data) => { const f = path.join(root, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); };
  const nebulaXex = makeXex(makeImage(), { encrypt: true, titleId: 0xd0000001 });
  const HEAD = fs.readFileSync(path.join(__dirname, 'fixtures', 'bt360_oficial_head.bin'));
  const plug = (base, size) => { const b = Buffer.alloc(20000); HEAD.copy(b); const sec = b.readUInt32BE(0x10); b.writeUInt32BE(size, sec + 4); b.writeUInt32BE(base, sec + 0x110); const n = b.readUInt32BE(0x14); for (let i = 0; i < n; i++) if (b.readUInt32BE(0x18 + i * 8) === 0x10201) b.writeUInt32BE(base, 0x1c + i * 8); return b; };
  put('Hdd1/launch.ini', '; launch.xex V3.0\r\n[Paths]\r\nDefault = Hdd:\\Aurora\\Aurora.xex\r\n[Plugins]\r\nplugin1 = Hdd:\\xbdm.xex\r\nplugin2 = Hdd:\\bt360.xex\r\nplugin3 = Hdd:\\otro.xex\r\n[Settings]\r\npingpatch = true\r\nliveblock = true\r\n');
  put('Hdd1/xbdm.xex', plug(0x91f00000, 0x80000));
  put('Hdd1/bt360.xex', plug(0x91430000, 0x100000));
  put('Hdd1/otro.xex', plug(0x91500000, 0x80000));
  put('Hdd1/bt360_20261213_143012.log', '==== BT360 v3.4.0\r\nHCI: CSR8510 listo\r\nUSB BULK OUT: Error status=0xC0051011\r\n');
  put('Hdd1/Aurora/Aurora.xex', xexWithTitle(0xffff0055));
  // .xzp de ejemplo con una imagen dentro (como las skins reales, que guardan sus PNG y JPEG tal cual)
  put('Hdd1/Aurora/Skins/Catppuccin-Mocha-Green.xzp', Buffer.concat([Buffer.from('XUIZ'), Buffer.alloc(500), fs.readFileSync(path.join(ART, 'D0000003_cover_hd.jpg')), Buffer.alloc(800)]));
  put('Hdd1/Aurora/Skins/Neon Blades.xzp', Buffer.alloc(5000));
  {
    const init = require('sql.js');
    const S = await init({ locateFile: (f) => require.resolve(`sql.js/dist/${f}`) });
    const db = new S.Database();
    db.run('CREATE TABLE SystemSettings (Id INTEGER PRIMARY KEY, Name TEXT, Value TEXT)');
    db.run("INSERT INTO SystemSettings (Name, Value) VALUES ('Skin', 'Neon Blades.xzp'), ('Language', 'es')");
    put('Hdd1/Aurora/User/Data/DataBases/settings.db', Buffer.from(db.export()));
    db.close();
  }
  put('Hdd1/XPLAY 500/0000000000000000/D0000006/00007000/1111222233334444', stfs({ titleId: 0xd0000006, name: 'Sunset Circuit' }));
  put('Hdd1/XPLAY 500/0000000000000000/D0000006/00007000/1111222233334444.data/Data0000', Buffer.alloc(100));
  ['Nebula Drift', 'Iron Harbor', 'Pixel Rally 2', 'Echoes of Vale'].forEach((n, i) => {
    // Nebula Drift: un .xex cifrado de verdad (sintetico) para probar los parches de Xenia
    put(`Hdd1/Games/${n}/default.xex`, i === 0 ? nebulaXex : xexWithTitle(0xd0000001 + i));
    put(`Hdd1/Games/${n}/media/data.pak`, Buffer.alloc(2048, i));
  });
  [['D0000005', 'Frostline'], ['D0000006', 'Sunset Circuit']].forEach(([tid, n]) => {
    put(`Hdd1/Content/0000000000000000/${tid}/00007000/0A1B2C3D4E5F${tid}`, stfs({ titleId: parseInt(tid, 16), name: n }));
    put(`Hdd1/Content/0000000000000000/${tid}/00007000/0A1B2C3D4E5F${tid}.data/Data0000`, Buffer.alloc(4096));
  });
  put('Hdd1/Content/0000000000000000/D0000007/000D0000/ABCDEF0011', stfs({ titleId: 0xd0000007, type: 0xd0000, name: 'Deep Signal', svod: false }));
  put('Hdd1/Apps/Kite Kingdom/default.xex', xexWithTitle(0xd0000008));
  put('Usb0/Juegos/.keep', '');
  put('Game/.keep', '');
  const { server, port } = await start(root);

  /* ---------- xbdm falso ---------- */
  // OpenRPC.xex (el de verdad, para que su SHA-256 coincida): de /tmp si ya esta, si no de su Release
  let openrpcBuf = null;
  try { openrpcBuf = fs.readFileSync('/tmp/dl-openrpc/OpenRPC.xex'); } catch (_) {
    openrpcBuf = await new Promise((res) => { const get = (u) => require('https').get(u, { headers: { 'User-Agent': 'e2e' } }, (r) => { if (r.statusCode >= 300 && r.headers.location) return get(r.headers.location); const c = []; r.on('data', (d) => c.push(d)); r.on('end', () => res(Buffer.concat(c))); }).on('error', () => res(null)); get('https://github.com/rovyn-win/OpenRPC/releases/download/v1.0.0/OpenRPC.xex'); });
  }
  // Servidor local: OpenRPC.xex y un repositorio de trainers con la estructura del real
  // repositorio de parches de Xenia falso: un archivo para Nebula Drift con el hash de su .xex
  const nebulaImg = xeximage.loadImage(nebulaXex);
  const nebulaHash = await xeximage.moduleHash(nebulaImg.header, nebulaImg.image, nebulaXex);
  const ptToml = `title_name = "Nebula Drift"\ntitle_id = "D0000001"\nhash = "${nebulaHash}" # default.xex\n\n[[patch]]\n    name = "Unlock FPS"\n    desc = "Quita el limite de 30 FPS."\n    author = "e2e"\n    is_enabled = false\n    [[patch.be32]]\n        address = 0x82010100\n        value = 0x38600001\n\n[[patch]]\n    name = "Disable Motion Blur"\n    author = "e2e"\n    is_enabled = false\n    [[patch.be8]]\n        address = 0x82010203\n        value = 0x00\n`;
  const ptOther = 'title_name = "Iron Harbor"\ntitle_id = "D0000002"\nhash = "0123456789ABCDEF"\n\n[[patch]]\n    name = "Unlock FPS"\n    is_enabled = false\n    [[patch.be8]]\n        address = 0x82000000\n        value = 0x01\n';
  const ptTree = { sha: 'e2e', tree: [{ type: 'blob', path: 'patches/D0000001 - Nebula Drift.patch.toml' }, { type: 'blob', path: 'patches/D0000002 - Iron Harbor.patch.toml' }] };
  const trTree = { sha: 'e2e', truncated: false, tree: [{ type: 'blob', path: 'Aurora/user/Trainers/D0000001/Trainer(E2E).xex', size: 4096 }] };
  const rpcSrv = require('http').createServer((q, r) => {
    if (q.url === '/pt/tree.json') { r.writeHead(200, { 'content-type': 'application/json' }); return r.end(JSON.stringify(ptTree)); }
    if (q.url.startsWith('/pt/raw/')) { r.writeHead(200); return r.end(/D0000001/.test(decodeURIComponent(q.url)) ? ptToml : ptOther); }
    if (q.url === '/tr/tree.json') { r.writeHead(200, { 'content-type': 'application/json' }); return r.end(JSON.stringify(trTree)); }
    if (q.url === '/tr/supported_games.md') { r.writeHead(200); return r.end('| D0000001 | Nebula Drift |\n'); }
    if (q.url.startsWith('/tr/raw/')) { r.writeHead(200); return r.end(Buffer.alloc(4096, 9)); }
    r.writeHead(openrpcBuf ? 200 : 404); r.end(openrpcBuf || '');
  });
  await new Promise((r) => rpcSrv.listen(0, '127.0.0.1', r));
  const xbdmCmds = [];
  const xen = fakeXenon({ spikeEvery: 45, spikeMs: 48, jitter: 0.4 });
  // perfil de la consola con los logros de Kite Kingdom (TitleID D0000002 en este xbdm falso)
  const medal = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'assets', 'icon.png'));
  const kiteAchs = [
    { id: 1, name: 'Primer vuelo', desc: 'Despegaste por primera vez', gs: 10, unlocked: true, image: medal },
    { id: 2, name: 'Rey del viento', desc: 'Ganaste la copa de cometas', locked: 'Gana la copa', gs: 50, unlocked: false, image: medal },
    { id: 3, name: 'Coleccionista', desc: '', locked: 'Reúne 100 cintas', gs: 30, unlocked: false },
  ];
  const profile = { ver: 1, pkg: null };
  const makeProfile = () => { profile.pkg = buildStfs([{ name: 'Account', data: Buffer.alloc(404, 1) }, { name: 'D0000002.gpd', data: buildGpd(kiteAchs, { titleName: 'Kite Kingdom' }) }], { displayName: 'RogerRGH', pad: 120 }); profile.ver++; };
  makeProfile();
  const xbdm = net.createServer((s) => { s.on('error', () => {}); s.write('201- connected\r\n'); s.on('data', (d) => {
    const c = d.toString(); xbdmCmds.push(c);
    const inGame = !/aurora/i.test(running);
    const m = c.match(/magicboot title="([^"]+)"/);
    // como la consola real: dentro de un juego magicboot contesta OK pero no hace nada
    if (m && !inGame) running = m[1];
    const j = c.match(/ord=420 .*params="A\\0\\A\\2\\7\/\d+\\([0-9A-F]+)00\\/);
    if (j) running = Buffer.from(j[1], 'hex').toString('latin1').replace(/^\\Device\\Harddisk0\\Partition1/i, 'Hdd1:');
    const k = c.match(/ord=599 .*params="A\\0\\A\\2\\7\/\d+\\([0-9A-F]+)00\\/);
    // XamLoaderLaunchTitleEx (421): ruta + carpeta montada; funciona en Aurora y dentro de los juegos
    const ex = c.match(/ord=421 .*params="A\\0\\A\\4\\7\/\d+\\([0-9A-F]+)00\\/);
    if (ex) running = Buffer.from(ex[1], 'hex').toString('latin1').replace(/^\\Device\\Harddisk0\\Partition1/i, 'Hdd1:');
    if (k) running = Buffer.from(k[1], 'hex').toString('latin1').replace(/^\\Device\\Harddisk0\\Partition1/i, 'Hdd1:');
    const xr = xen.handle(c.trim());
    if (xr) return s.write(xr);
    const dl = c.match(/^dirlist name="(.*)"/);
    if (dl) {
      const dir = dl[1].replace(/\\$/, '');
      if (/^Hdd1:\\Content$/i.test(dir)) return s.write('202- multiline response follows\r\nname="E0000ABCDEF12345" sizehi=0x0 sizelo=0x0 directory\r\n.\r\n');
      if (/00010000$/.test(dir)) return s.write(`202- multiline response follows\r\nname="E0000ABCDEF12345" sizehi=0x0 sizelo=0x${profile.pkg.length.toString(16)} changehi=0x01dc0000 changelo=0x${(profile.ver * 0x1000000).toString(16)}\r\n.\r\n`);
      return s.write('402- file not found\r\n');
    }
    if (/^getfile name=/.test(c)) { const len = Buffer.alloc(4); len.writeUInt32LE(profile.pkg.length); return s.write(Buffer.concat([Buffer.from('203- binary response follows\r\n'), len, profile.pkg])); }
    if (/^xbeinfo running/.test(c)) s.write(`202- multiline response follows\r\ntimestamp=0x00000000 checksum=0x00000000\r\nname="${running}"\r\n.\r\n`);
    else if (/type=16 /.test(c)) s.write(`200- ${inGame ? (/kite/i.test(running) ? 'D0000002' : /D0000005/.test(running) ? 'D0000005' : /0000000000000000/.test(running) ? 'D0000003' : 'D0000001') : '0'}\r\n`);
    else s.write('200- OK\r\n');
  }); });
  let running = 'Hdd1:\\Aurora 0.7b.2\\Aurora.xex';
  await new Promise((r) => xbdm.listen(0, '127.0.0.1', r));

  /* ---------- archivos "del PC" para instalar ---------- */
  const pc = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-'));
  const god = path.join(pc, '0123456789ABCDEF0123456789ABCDEF01234567');
  fs.writeFileSync(god, stfs({ titleId: 0xd0000002, name: 'Iron Harbor GOD' }));
  fs.mkdirSync(god + '.data');
  fs.writeFileSync(path.join(god + '.data', 'Data0000'), Buffer.alloc(900000, 3));
  const tu = path.join(pc, 'tu00000003_00000000');
  fs.writeFileSync(tu, stfs({ titleId: 0xd0000001, type: 0xb0000, name: 'Title Update 3', svod: false }));
  const newGame = path.join(pc, 'Frostline XEX');
  fs.mkdirSync(path.join(newGame, 'media'), { recursive: true });
  fs.writeFileSync(path.join(newGame, 'default.xex'), xexWithTitle(0xd0000005));
  fs.writeFileSync(path.join(newGame, 'media', 'level.pak'), Buffer.alloc(300000, 9));

  /* ---------- app ---------- */
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'companion-'));
  fs.mkdirSync(path.join(userData, 'arte'), { recursive: true });
  for (const f of fs.readdirSync(ART)) fs.copyFileSync(path.join(ART, f), path.join(userData, 'arte', f));
  // Steam de mentira para la seccion de español latino
  const steamDir = fs.mkdtempSync(path.join(os.tmpdir(), '360c-steam-'));
  for (const [id, name, lang, file, txt] of [[209000, 'Batman Arkham Origins', 'spanish', 'SinglePlayer/BMGame/Config/BmEngine.ini', '[Engine.Engine]\r\nLanguage=Esn\r\n'], [202970, 'Call of Duty Black Ops II', 'english', 'sound/zmb_common.all.sabs', 'x']]) {
    const f = path.join(steamDir, 'steamapps', 'common', name, file); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, txt);
    fs.writeFileSync(path.join(steamDir, 'steamapps', `appmanifest_${id}.acf`), `"AppState"\n{\n"appid" "${id}"\n"name" "${name}"\n"installdir" "${name}"\n"UserConfig"\n{\n"language" "${lang}"\n}\n}`);
  }
  const app = await electron.launch({
    args: [path.resolve(__dirname, '..'), `--user-data-dir=${userData}`, '--no-sandbox', '--disable-gpu', '--password-store=basic'],
    env: { ...process.env, COMPANION_E2E: '1', COMPANION_STEAM_DIR: steamDir, COMPANION_OPENRPC_URL: `http://127.0.0.1:${rpcSrv.address().port}/OpenRPC.xex`, COMPANION_TRAINERS_URL: `http://127.0.0.1:${rpcSrv.address().port}/tr`, COMPANION_PATCHES_URL: `http://127.0.0.1:${rpcSrv.address().port}/pt`, BLUE360_XBDM_PORT: String(xbdm.address().port) },
  });
  const win = await app.firstWindow();
  await win.setViewportSize({ width: 1360, height: 860 }).catch(() => {});
  const errors = [];
  win.on('pageerror', (e) => errors.push(String(e)));
  win.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const shot = async (name) => {
    await sleep(450);
    try { await win.screenshot({ path: path.join(out, name), timeout: 10000 }); } catch (e) { console.warn(`aviso: sin captura ${name}: ${e.message.split('\n')[0]}`); }
  };
  const go = async (view, arg) => { await win.evaluate(([v, a]) => App.go(v, a), [view, arg || null]); await sleep(500); };

  await win.waitForSelector('#connect:not([hidden])');
  await win.click('#latinoBtn');
  await win.waitForSelector('.lat-sheet .lat-card[data-id="black-ops-2"] .lat-warn');
  await shot('latino-sin-consola.png');
  await win.click('.lat-sheet > .dialog-actions .btn');
  await sleep(500);
  await win.fill('#host', '192.168.0.90');
  await shot('conectar.png');

  // Contrasena mala: mensaje claro
  const wrong = await win.evaluate((p) => window.companion.ftp.connect({ host: '127.0.0.1', port: p, user: 'xboxftp', password: 'mal', remember: false }), port);
  check(!wrong.ok && /contrasena/.test(wrong.error), 'contrasena mala sin mensaje claro: ' + JSON.stringify(wrong));
  const r = await win.evaluate((p) => window.companion.ftp.connect({ host: '127.0.0.1', port: p, user: 'xboxftp', password: 'secreto', remember: false }), port);
  check(r.ok, 'no conecta: ' + r.error);
  await win.evaluate(() => { App.state.conn = { host: '192.168.0.90', server: 'Aurora / DashLaunch' }; App.showShell(); });
  await win.waitForSelector('#shell:not([hidden])');
  await sleep(800);
  check(await win.evaluate(() => App.state.xbdm), 'no detecto el xbdm falso');
  await go('home');
  await shot('inicio-vacio.png');
  // Navegar dentro de Hdd1 como lo hace Aurora (LIST ignora la ruta): debe verse el contenido, no la raiz
  await go('files', { path: '/' });
  await win.locator('.fm-row', { hasText: 'Hdd1' }).dblclick();
  await win.waitForFunction(() => [...document.querySelectorAll('.fm-row')].some((r) => r.textContent.includes('launch.ini')), null, { timeout: 8000 });
  const inHdd = await win.locator('.fm-row').allTextContents();
  check(!inHdd.some((x) => /^\s*HddX/.test(x)), 'Hdd1 muestra la raiz otra vez: ' + inHdd.join('|'));

  // Juegos: escaneo completo
  await go('games', { scan: true });
  await win.waitForFunction(() => /encontrados/.test(document.querySelector('.scanbar').textContent), null, { timeout: 30000 });
  const nGames = await win.locator('.shelf .game').count();
  check(nGames === 10, `se esperaban 10 (8 juegos, Aurora y el GOD de XPLAY 500) y hay ${nGames}`);
  const names = await win.locator('.game-name').allTextContents();
  check(names.includes('Frostline') && names.includes('Nebula Drift'), 'faltan nombres: ' + names.join(', '));
  await win.waitForFunction(() => document.querySelectorAll('.shelf .cover img').length >= 6, null, { timeout: 8000 }).catch(() => {});
  await shot('juegos.png');
  await win.click('.seg button:nth-child(4)'); // carrusel (cuadricula, mosaico, lista, carrusel)
  await sleep(300);
  await win.locator('.flow').press('ArrowRight');
  await win.locator('.flow').press('ArrowRight');
  await shot('juegos-carrusel.png');

  // Inicio con el carrusel y los mosaicos
  await go('home');
  await win.waitForSelector('.home-top', { timeout: 10000 });
  await win.locator('.home .pal-field input').fill('nebu');
  await win.waitForSelector('.home .pal-row', { timeout: 5000 });
  check((await win.locator('.home .pal-row').first().textContent()).includes('Nebula'), 'el buscador del inicio no encuentra Nebula Drift');
  await win.locator('.home .pal-field input').fill('');
  await sleep(900);
  await shot('inicio.png');

  // Archivos: navegar carpetas (el error original) y lanzar un .xex
  await go('files', { path: '/Hdd1/Games' });
  const rows = await win.locator('.fm-row').allTextContents();
  check(rows.some((t) => t.includes('Nebula Drift')), 'no lista /Hdd1/Games: ' + rows.join('|'));
  await win.locator('.fm-row', { hasText: 'Nebula Drift' }).dblclick();
  await win.waitForFunction(() => [...document.querySelectorAll('.fm-row')].some((r) => r.textContent.includes('default.xex')), null, { timeout: 8000 });
  await win.locator('.fm-row', { hasText: 'default.xex' }).click();
  await shot('archivos.png');
  await win.locator('.fm-row', { hasText: 'default.xex' }).locator('.run-btn').click();
  // sin juego abierto se abre con un toque, sin preguntar
  await win.waitForFunction(() => /Iniciando|Abriendo/.test(document.querySelector('#toast').textContent), null, { timeout: 8000 });
  check(xbdmCmds.some((c) => c.includes('magicboot title="Hdd1:\\Games\\Nebula Drift\\default.xex"') || (/ord=421/.test(c) && c.includes(Buffer.from('Nebula Drift').toString('hex').toUpperCase()))), 'xbdm no recibio la orden de abrir: ' + xbdmCmds.join('|'));
  await go('files', { path: '/' });
  check((await win.locator('.fm-row').count()) === 3, 'la raiz debe tener Game, Hdd1 y Usb0');

  // Agregar a la consola: desde la cabecera, a una carpeta nueva, y aviso al reemplazar
  const addSrc = fs.mkdtempSync(path.join(os.tmpdir(), 'agregar-'));
  fs.writeFileSync(path.join(addSrc, 'nota.txt'), 'hola'); fs.mkdirSync(path.join(addSrc, 'saves')); fs.writeFileSync(path.join(addSrc, 'saves', 'uno.bin'), Buffer.alloc(3000, 7));
  await go('home');
  await win.locator('#addBtn').click();
  await win.waitForFunction(() => document.querySelectorAll('.add-row').length > 0, null, { timeout: 8000 });
  check(await win.locator('.add .lp-foot .btn.primary').last().isDisabled(), 'sin archivos no debe poder enviar');
  await win.evaluate((p) => App.addToConsole({ paths: p, dest: '/Hdd1' }), [path.join(addSrc, 'nota.txt'), path.join(addSrc, 'saves')]);
  await win.waitForFunction(() => document.querySelectorAll('.add-row').length > 0, null, { timeout: 8000 });
  await win.locator('.add .lp-foot .btn.ghost').first().click();
  await win.locator('.add form input').fill('Mis cosas');
  await win.locator('.add form .btn').click();
  await win.waitForFunction(() => /Mis cosas/.test(document.querySelector('.add .lp-foot .toolbar .primary').textContent) && !document.querySelector('.add .lp-foot .toolbar .primary').disabled, null, { timeout: 8000 });
  await shot('agregar.png');
  await win.locator('.add .lp-foot .toolbar .primary').click();
  await win.waitForFunction(() => /2 archivos enviados/.test(document.querySelector('#toast').textContent), null, { timeout: 10000 });
  check(fs.readFileSync(path.join(root, 'Hdd1/Mis cosas/nota.txt'), 'utf8') === 'hola' && fs.statSync(path.join(root, 'Hdd1/Mis cosas/saves/uno.bin')).size === 3000, 'Agregar no dejo los archivos en su sitio');
  await win.evaluate((p) => App.addToConsole({ paths: p, dest: '/Hdd1/Mis cosas' }), [path.join(addSrc, 'nota.txt')]);
  await win.waitForFunction(() => { const b = document.querySelector('.add .lp-foot .toolbar .primary'); return b && !b.disabled; }, null, { timeout: 8000 });
  await win.locator('.add .lp-foot .toolbar .primary').click();
  await win.locator('#confirmNo').click({ timeout: 5000 });
  await win.waitForFunction(() => document.querySelector('.add-item'), null, { timeout: 5000 });
  await win.evaluate((p) => App.addToConsole({ paths: p, dest: '/Hdd1' }), ['C:\\juego.iso']);
  await win.waitForFunction(() => /Instalar/.test(document.querySelector('.add .callout').textContent), null, { timeout: 5000 });
  await win.evaluate(() => document.querySelector('#sheet').close());
  fs.rmSync(path.join(root, 'Hdd1/Mis cosas'), { recursive: true, force: true });

  // Instalar: GOD + TU + juego XEX (como carpeta XEX: la opcion GOD por defecto se quita aqui)
  await win.evaluate(() => window.companion.settings.set('xexAsGod', false));
  await go('install');
  await win.evaluate((paths) => App.dropTarget.onDrop(paths), [god, tu, newGame]);
  await win.waitForFunction(() => document.querySelectorAll('.unit').length === 3, null, { timeout: 8000 });
  await shot('instalar.png');
  await win.locator('.install-bar .btn.primary').click();
  await win.waitForSelector('.callout.good', { timeout: 30000 });
  check(fs.statSync(path.join(root, 'Hdd1/Content/0000000000000000/D0000002/00007000', path.basename(god) + '.data', 'Data0000')).size === 900000, 'GOD mal instalado');
  check(fs.existsSync(path.join(root, 'Hdd1/Content/0000000000000000/D0000001/000B0000/tu00000003_00000000')), 'TU mal instalado');
  check(fs.statSync(path.join(root, 'Hdd1/Games/Frostline XEX/media/level.pak')).size === 300000, 'juego XEX mal instalado');

  // Consola: informacion, DashLaunch y skin de Aurora
  await go('consola', 'info');
  await win.waitForSelector('.cons-grid', { timeout: 15000 });
  await shot('consola.png');
  await go('consola', 'dashlaunch');
  await win.waitForSelector('.cons-opts', { timeout: 10000 });
  const opt = (k) => win.locator('.opt').filter({ has: win.locator('span.mono', { hasText: new RegExp(`^${k}$`) }) }).locator('.switch');
  await opt('pingpatch').click();
  await opt('contpatch').click();
  // plugin4: elegir el .xex dentro de la consola con el selector
  await win.locator('.plugins-card .opt', { hasText: 'plugin4' }).locator('.path-field .btn').click();
  await win.waitForSelector('#sheet[open] .picker-list .fm-row', { timeout: 8000 });
  await win.locator('#sheet .picker-list .fm-row', { hasText: 'bt360.xex' }).first().dblclick();
  await sleep(300);
  await shot('dashlaunch.png');
  await win.locator('.page-head .btn.primary').click();
  await win.waitForSelector('#confirm[open]');
  await win.click('#confirmYes');
  await win.waitForSelector('#confirm[open]', { timeout: 8000 }); // pregunta si reiniciar
  await win.click('#confirmNo');
  await sleep(600);
  const ini = fs.readFileSync(path.join(root, 'Hdd1/launch.ini'), 'latin1');
  check(/plugin4 = Hdd:\\bt360\.xex/.test(ini), 'plugin4 no se guardo: ' + ini);
  check(/pingpatch = false/.test(ini) && /contpatch = true/.test(ini) && /liveblock = true/.test(ini) && ini.startsWith('; launch.xex V3.0'), 'launch.ini mal editado: ' + ini);
  check(fs.existsSync(path.join(root, 'Hdd1/launch.ini.bak')), 'falta launch.ini.bak');
  await go('consola', 'skin');
  await win.waitForSelector('.skin-card', { timeout: 10000 });
  await win.waitForFunction(() => document.querySelector('.skin-card .skin-art.has-img img'), null, { timeout: 10000 });
  await sleep(400);
  await shot('skin.png');
  await win.locator('.skin-card', { hasText: 'Catppuccin' }).locator('button').click();
  await win.waitForSelector('#confirm[open]');
  await win.click('#confirmYes');
  await win.waitForSelector('#sheet[open] .wiz', { timeout: 8000 });
  await shot('skin-paso.png');
  const lua = fs.readFileSync(path.join(root, 'Hdd1/Aurora/User/Scripts/Utility/Blue360 Skin/main.lua'), 'utf8');
  check(lua.includes('Settings.SetSystem("Skin", skin)') && lua.includes('local skin = "Catppuccin-Mocha-Green.xzp"'), 'script de skin mal escrito: ' + lua);
  check(fs.existsSync(path.join(root, 'Hdd1/Aurora/User/Scripts/Utility/Blue360 Skin/icon.png')), 'falta el icono del script');
  // La consola ejecuta el script: Aurora guarda la skin en su base
  {
    const aur = require('../src/core/aurora');
    const dbp = path.join(root, 'Hdd1/Aurora/User/Data/DataBases/settings.db');
    fs.writeFileSync(dbp, await aur.writeSkin(fs.readFileSync(dbp), 'Catppuccin-Mocha-Green.xzp'));
  }
  await win.locator('#sheet .btn.primary').click();
  await win.waitForFunction(() => /Skin cambiada/.test(document.querySelector('#toast').textContent), null, { timeout: 8000 });
  // Asistente de xbdm (con xbdm activo marca los tres pasos)
  await win.evaluate(() => App.xbdmWizard());
  await win.waitForSelector('#sheet[open] .wiz-step', { timeout: 8000 });
  await sleep(600);
  await shot('asistente-xbdm.png');
  check((await win.locator('.wiz-step.ok').count()) >= 2, 'el asistente no detecta xbdm');
  await win.evaluate(() => document.getElementById('sheet').close());

  await go('consola', 'audio');
  await win.waitForSelector('.audio-meter', { timeout: 10000 });
  await shot('audio.png');

  // Blue360, tienda y ajustes
  await go('blue360', 'plugins');
  await win.waitForSelector('.memmap', { timeout: 10000 });
  await shot('blue360.png');
  // español latino: un Steam de mentira con dos juegos
  await go('latino');
  await win.waitForSelector('.lat-card[data-id="arkham-origins"] .btn.primary');
  await shot('latino.png');
  await win.click('.lat-card[data-id="arkham-origins"] .btn.primary');
  await win.waitForSelector('.lat-card[data-id="arkham-origins"] .lat-on');
  await shot('latino-activado.png');
  await go('store');
  await win.waitForSelector('.store-grid .item', { timeout: 15000 });
  await shot('tienda.png');
  await go('settings');
  await shot('ajustes.png');
  await win.locator('.theme-card', { hasText: 'NXE' }).click();
  await go('games');
  await shot('tema-nxe.png');

  // Juego en curso (Nebula Drift, lanzado antes) y cambio rapido a otro .xex
  await win.waitForSelector('.now-playing:not([hidden])', { timeout: 8000 });
  check(/Nebula Drift/.test(await win.locator('.now-playing').textContent()), 'no muestra el juego en curso');
  await shot('jugando.png');
  await win.locator('.now-playing .btn.primary').click();
  await win.waitForSelector('#sheet[open] .qs-item');
  check(!(await win.locator('.qs-item', { hasText: 'Nebula Drift' }).count()), 'el selector no debe ofrecer el juego en curso');
  await shot('cambiar-juego.png');
  await win.locator('.qs-item', { hasText: 'Kite Kingdom' }).click();
  await win.waitForSelector('#confirm[open]');
  check(/Nebula Drift/.test(await win.locator('#confirmBody').textContent()), 'la confirmacion debe nombrar el juego que se cierra');
  await win.click('#confirmYes');
  await win.waitForFunction(() => /Cambiando/.test(document.querySelector('#toast').textContent), null, { timeout: 8000 });
  await win.waitForFunction(() => /Cambiado a|Switched/.test(document.querySelector('#toast').textContent), null, { timeout: 20000 });
  check(/Kite Kingdom/.test(running), 'la consola no cambio de juego: ' + running);
  check(xbdmCmds.some((c) => /ord=421/.test(c)), 'dentro de un juego debe usar XamLoaderLaunchTitleEx (421)');
  await win.waitForFunction(() => /Kite Kingdom/.test(document.querySelector('#inGame').textContent) && !document.querySelector('#inGame').hidden, null, { timeout: 12000 })
    .catch(async () => check(false, 'la cabecera debe mostrar el juego en curso: ' + await win.locator('#inGame').textContent()));
  await shot('en-juego.png');

  // Logros: la tarjeta muestra el progreso y al conseguir uno aparece el aviso al momento
  await win.waitForSelector('.now-playing .ach-chip', { timeout: 15000 });
  check(/1\/3/.test(await win.locator('.now-playing .ach-chip').textContent()), 'el progreso de logros debe ser 1/3');
  kiteAchs[1].unlocked = true;
  makeProfile();
  await win.waitForSelector('#achPop:not([hidden])', { timeout: 15000 });
  check(/Rey del viento/.test(await win.locator('#achPop').textContent()), 'el aviso debe nombrar el logro');
  check(/50 G/.test(await win.locator('#achPop').textContent()), 'el aviso debe mostrar los puntos');
  await shot('logro.png');
  await win.locator('#achPop').click();
  await win.waitForSelector('#sheet[open] .ach-row');
  check((await win.locator('#sheet .ach-row.got').count()) === 2, 'la lista debe tener 2 conseguidos');
  await shot('logros-lista.png');
  await win.keyboard.press('Escape');

  console.log('paso: GOD');
  // GOD (Frostline) desde un juego: un toque, sin volver a preguntar, con XamContentLaunchImageFromFileInternal
  await win.locator('.now-playing .btn.primary').click();
  await win.waitForSelector('#sheet[open] .qs-item');
  console.log('paso: elegir Frostline');
  await win.locator('.qs-item', { hasText: 'Frostline' }).first().click();
  console.log('paso: confirmar');
  await win.waitForSelector('#confirm[open]');
  await win.locator('#confirmBody input[type=checkbox]').check();
  await win.click('#confirmYes');
  await win.waitForFunction(() => /Cambiado a/.test(document.querySelector('#toast').textContent), null, { timeout: 20000 });
  check(/D0000005/.test(running) && xbdmCmds.some((c) => /ord=599/.test(c)), 'el GOD debe abrirse con ord=599: ' + running);
  check(await win.evaluate(() => App.state.confirmSwitch === false), 'la casilla debe desactivar la pregunta');

  console.log('paso: OpenRPC');
  // OpenRPC: se descarga, se comprueba su SHA-256, se sube a Hdd1 y ocupa el hueco de JRPC2 en launch.ini
  if (openrpcBuf) {
    const before = fs.readFileSync(path.join(root, 'Hdd1', 'launch.ini'), 'latin1');
    if (!/JRPC2/i.test(before)) fs.writeFileSync(path.join(root, 'Hdd1', 'launch.ini'), before.replace(/\[Plugins\]\r?\n/i, '[Plugins]\r\nplugin4 = Hdd:\\JRPC2.xex\r\n'));
    fs.writeFileSync(path.join(root, 'Hdd1', 'JRPC2.xex'), Buffer.alloc(16));
    await win.evaluate(() => { App.enableJrpc(); });
    await win.waitForSelector('#sheet[open] .rpc-card.rec .btn');
    await shot('openrpc.png');
    await win.locator('#sheet .rpc-card.rec .btn').click();
    await win.waitForSelector('#confirm[open]', { timeout: 20000 });
    await win.click('#confirmNo').catch(() => win.keyboard.press('Escape'));
    const ini = fs.readFileSync(path.join(root, 'Hdd1', 'launch.ini'), 'latin1');
    check(/plugin4 = Hdd:\\OpenRPC\.xex/i.test(ini) && !/JRPC2/i.test(ini), 'OpenRPC debe ocupar el hueco de JRPC2: ' + ini);
    const up = fs.readFileSync(path.join(root, 'Hdd1', 'OpenRPC.xex'));
    check(require('crypto').createHash('sha256').update(up).digest('hex') === '2cf327b19df259b42bf1db5ac2ba509109e1d7d60dcfe189d24995015845ee09', 'OpenRPC.xex subido no coincide');
    console.log('openrpc: OK');
  } else console.log('openrpc: sin acceso a GitHub; se omite');
  await win.locator('.game').first().click();
  await win.waitForSelector('#sheet[open] .detail');
  await shot('ficha.png');

  // 360 Performance: FPS y frame time de XenonFPS leidos por xbdm (getmem), estadisticas y ventana flotante
  await win.evaluate(() => document.querySelectorAll('dialog[open]').forEach((d) => d.close()));
  await win.evaluate(() => App.go('perf'));
  await win.waitForFunction(() => { const b = document.querySelector('.pb-fps b'); return b && parseFloat(b.textContent) > 40; }, null, { timeout: 25000 })
    .catch(async (e) => { console.log('pagina de rendimiento:', await win.evaluate(() => (document.querySelector('#view') || document.body).innerText.slice(0, 600))); throw e; });
  await win.waitForFunction(() => /cada fotograma/.test(document.querySelector('.perf-head').textContent), null, { timeout: 25000 });
  await sleep(2500);
  const pv = await win.evaluate(() => ({ fps: parseFloat(document.querySelector('.pb-fps b').textContent), low: parseFloat(document.querySelector('[data-k="low1"] b').textContent), st: parseInt(document.querySelector('[data-k="stutter"] b').textContent, 10) }));
  check(pv.fps > 45 && pv.fps < 65, 'FPS en vivo ~58: ' + JSON.stringify(pv));
  check(pv.low > 15 && pv.low < 30, '1% low debe reflejar los tirones de 48 ms: ' + JSON.stringify(pv));
  check(pv.st >= 1, 'debe contar tirones: ' + JSON.stringify(pv));
  await shot('rendimiento.png');
  // benchmark corto
  await win.evaluate(() => { document.querySelector('.perf-bench select').value = '0'; });
  await win.locator('.perf-bench .btn.primary').click();
  await sleep(2500);
  await win.locator('.perf-bench .btn.primary').click();
  await win.waitForSelector('.bench-row', { timeout: 15000 });
  // ventana flotante
  await win.evaluate(() => window.companion.perf.mini());
  await sleep(2500);
  const miniWin = app.windows().find((w) => /#mini$/.test(w.url()));
  check(miniWin, 'debe abrirse la ventana flotante');
  await miniWin.waitForFunction(() => parseFloat(document.querySelector('.mini-fps b').textContent) > 40, null, { timeout: 15000 });
  await miniWin.screenshot({ path: path.join(out, 'mini-fps.png') });
  await win.evaluate(() => window.companion.perf.mini());
  console.log('rendimiento: OK', JSON.stringify(pv));

  // Trucos: la tienda lista los trainers de tus juegos y los instala en <Aurora>/User/Trainers/<TitleID>
  await win.evaluate(() => document.querySelectorAll('dialog[open]').forEach((d) => d.close()));
  await win.evaluate(() => App.go('store', { section: 'cheats' }));
  await win.waitForSelector('.tr-row', { timeout: 20000 });
  check(/Nebula Drift/.test(await win.locator('.tr-list').textContent()), 'la lista de trucos debe incluir tu juego');
  await shot('trucos.png');
  await win.locator('.tr-row', { hasText: 'Nebula Drift' }).locator('.btn').click();
  await win.waitForFunction(() => /instalados en Aurora/.test(document.querySelector('#toast').textContent), null, { timeout: 20000 });
  const trFile = (() => { const found = []; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (/Trainer\(E2E\)\.xex$/.test(f)) found.push(f); } }; walk(root); return found[0]; })();
  check(trFile && /User[\\/]Trainers[\\/]D0000001/i.test(trFile), 'el trainer debe quedar en User/Trainers/D0000001: ' + trFile);
  console.log('trucos: OK', path.relative(root, trFile));

  // Parches de Xenia: Nebula Drift (.xex cifrado) -> comprobar la version -> copia con "Unlock FPS"
  await win.evaluate(() => document.querySelectorAll('dialog[open]').forEach((d) => d.close()));
  await win.evaluate(() => App.loadPatchIds());
  await win.evaluate(() => App.go('games', { open: '/Hdd1/Games/Nebula Drift/default.xex' }));
  await win.waitForSelector('dialog[open] .pt-box', { timeout: 20000 });
  // la version se comprueba sola al abrir la ficha
  await win.waitForSelector('dialog[open] .pt-item', { timeout: 40000 });
  check(/Compatible/.test(await win.locator('dialog[open] .pt-box').textContent()), 'Nebula Drift debe salir compatible');
  await win.locator('dialog[open] .pt-item', { hasText: 'Unlock FPS' }).locator('input').check();
  await shot('parches.png');
  await win.locator('dialog[open] .pt-box .btn', { hasText: 'Crear copia' }).click();
  await win.locator('#confirmYes').click();
  await win.waitForSelector('dialog[open] .pt-done', { timeout: 40000 });
  const ptCopy = path.join(root, 'Hdd1/Games/Nebula Drift/default parches.xex');
  check(fs.existsSync(ptCopy), 'debe existir la copia con parches');
  const ptImg = xeximage.loadImage(fs.readFileSync(ptCopy));
  check(ptImg.header.format.encryption === 0 && ptImg.header.format.compression === 1, 'copia sin cifrar y en compresion basica');
  check(ptImg.image.readUInt32BE(0x10100) === 0x38600001, 'la copia debe llevar el parche');
  // la copia se reconoce: misma version que el original y los parches que lleva
  const cinfo = await win.evaluate(() => App.call(App.api.patches.forGame({ path: '/Hdd1/Games/Nebula Drift/default parches.xex' })));
  check(cinfo.copyOf && cinfo.files.some((f) => f.matches), 'la copia con parches debe reconocerse como el juego original');
  // Iron Harbor: los parches son de otra version -> aviso y nada que aplicar
  await win.evaluate(() => document.querySelectorAll('dialog[open]').forEach((d) => d.close()));
  await win.evaluate(() => App.go('games', { open: '/Hdd1/Games/Iron Harbor/default.xex' }));
  await win.waitForSelector('dialog[open] .pt-box', { timeout: 20000 });
  await win.waitForFunction(() => { const b = document.querySelector('dialog[open] .pt-box'); return b && /otra versión|No se pudo/.test(b.textContent); }, null, { timeout: 40000 });
  check(!(await win.locator('dialog[open] .pt-item').count()), 'con otra version no se deben ofrecer parches');
  console.log('parches: OK', path.relative(root, ptCopy));

  // biblioteca dinamica: un juego copiado a la consola aparece solo, y uno borrado desaparece
  await win.evaluate(() => document.querySelectorAll('dialog[open]').forEach((d) => d.close()));
  fs.mkdirSync(path.join(root, 'Hdd1/Games/Copiado Ahora'), { recursive: true });
  fs.writeFileSync(path.join(root, 'Hdd1/Games/Copiado Ahora/default.xex'), xexWithTitle(0xd00000aa));
  fs.rmSync(path.join(root, 'Hdd1/Games/Iron Harbor'), { recursive: true, force: true });
  const ch = await win.evaluate(() => new Promise((res) => { const off = App.api.library.onChanged((c) => { off && off(); res(c); }); App.call(App.api.library.autoScan()); setTimeout(() => res(null), 30000); }));
  check(ch && ch.added.some((g) => /Copiado Ahora/.test(g.path)), 'el juego nuevo debe aparecer solo: ' + JSON.stringify(ch));
  check(ch && ch.removed.some((g) => /Iron Harbor/.test(g.path)), 'el juego borrado debe desaparecer solo');
  check(!(await win.evaluate(async () => (await App.call(App.api.library.get())).items.some((g) => / parches\.xex$/i.test(g.path)))), 'las copias con parches no deben salir como juegos');
  console.log('biblioteca dinamica: OK', ch.added.length, 'nuevo,', ch.removed.length, 'quitado');

  // Reinicio de la consola: la app no vuelve a la pantalla de conexion, espera y se recupera sola
  const libBefore = await win.evaluate(async () => (await App.call(App.api.library.get())).items.length);
  await win.evaluate(() => App.awaitReboot());
  check(await win.evaluate(() => document.documentElement.classList.contains('console-lost')), 'debe marcar la consola como perdida');
  check(await win.evaluate(() => !!document.getElementById('lostBanner')), 'debe verse el aviso de reconexion');
  await win.waitForFunction(() => /volvi/.test(document.querySelector('#toast').textContent), null, { timeout: 15000 });
  check(!(await win.evaluate(() => document.documentElement.classList.contains('console-lost'))), 'debe recuperarse sola');
  check(!(await win.evaluate(() => !!document.getElementById('lostBanner'))), 'el aviso debe quitarse al volver');
  const libAfter = await win.evaluate(async () => (await App.call(App.api.library.get())).items.length);
  check(libAfter === libBefore && libAfter > 0, `la biblioteca no debe perderse (${libBefore} -> ${libAfter})`);
  check(await win.evaluate(() => !document.querySelector('#shell').hidden), 'debe seguir en la app, no en la pantalla de conexion');
  console.log('reinicio: OK');

  // Arrastrar archivos reales desde el sistema (como desde el Explorador de Windows) sobre Archivos y sobre una carpeta
  {
    const src = path.join(os.tmpdir(), `arrastrado-${Date.now()}.bin`); fs.writeFileSync(src, Buffer.alloc(3000, 5));
    fs.mkdirSync(path.join(root, 'Hdd1', 'Games', 'DropDir'), { recursive: true });
    const openDlg = await win.evaluate(() => [...document.querySelectorAll('dialog[open]')].map((d) => d.id));
    if (openDlg.length) console.log('dialogos abiertos antes de arrastrar:', openDlg);
    await win.evaluate(() => document.querySelectorAll('dialog[open]').forEach((d) => d.close()));
    await win.evaluate(() => App.go('files', { path: '/Hdd1/Games' }));
    await win.waitForSelector('.fm-row', { timeout: 15000 });
    await sleep(800);
    const cdp = await win.context().newCDPSession(win);
    const data = { items: [], files: [src], dragOperationsMask: 1 };
    const head = await win.locator('.fm-head').boundingBox();
    for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', { type, x: head.x + 200, y: head.y + head.height / 2, data });
    await win.waitForFunction(() => /subidos/.test(document.querySelector('#toast').textContent), null, { timeout: 15000 });
    check(fs.existsSync(path.join(root, 'Hdd1', 'Games', path.basename(src))), 'arrastrar sobre Archivos debe subir a la carpeta abierta');
    await sleep(1500); // la lista se vuelve a leer tras la subida
    await win.locator('.fm-row', { hasText: 'DropDir' }).scrollIntoViewIfNeeded();
    await sleep(300);
    const row = await win.locator('.fm-row', { hasText: 'DropDir' }).boundingBox();
    for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', { type, x: row.x + 60, y: row.y + row.height / 2, data });
    await win.waitForFunction(() => /dentro de la carpeta DropDir/.test(document.querySelector('#toast').textContent), null, { timeout: 15000 });
    check(fs.existsSync(path.join(root, 'Hdd1', 'Games', 'DropDir', path.basename(src))), 'arrastrar sobre una carpeta debe subir dentro');
    console.log('arrastrar: OK');
  }

  // Conexion automatica: se guarda la consola con contrasena y la app entra sola al abrirse otra vez
  const saved = await win.evaluate((p) => window.companion.ftp.connect({ host: '127.0.0.1', port: p, user: 'xboxftp', password: 'secreto', remember: true }), port);
  check(saved.ok, 'no conecta con recordar: ' + saved.error);
  await app.close();
  const app2 = await electron.launch({
    args: [path.resolve(__dirname, '..'), `--user-data-dir=${userData}`, '--no-sandbox', '--disable-gpu', '--password-store=basic'],
    env: { ...process.env, COMPANION_E2E: '1', COMPANION_OPENRPC_URL: `http://127.0.0.1:${rpcSrv.address().port}/OpenRPC.xex`, COMPANION_TRAINERS_URL: `http://127.0.0.1:${rpcSrv.address().port}/tr`, COMPANION_PATCHES_URL: `http://127.0.0.1:${rpcSrv.address().port}/pt`, BLUE360_XBDM_PORT: String(xbdm.address().port) },
  });
  const win2 = await app2.firstWindow();
  win2.on('pageerror', (e) => errors.push(String(e)));
  const hasPass = await win2.evaluate(async () => (await window.companion.settings.get()).data.consoles.some((c) => c.hasPassword));
  if (hasPass) {
    await win2.waitForSelector('#shell:not([hidden])', { timeout: 15000 });
    check(!(await win2.locator('#connectBtn').isVisible()), 'debe entrar sin pulsar Conectar');
    await sleep(600);
    await win2.screenshot({ path: path.join(out, 'auto-conectado.png') }).catch(() => {});
    console.log('auto-conexion: OK');
  } else {
    console.log('auto-conexion: este entorno no cifra contrasenas (sin llavero); se omite');
  }
  // vista movil (Android): mismo interfaz a 390 px
  if (hasPass) {
    await app2.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; w.setMinimumSize(300, 500); w.setSize(390, 844); });
    await sleep(800);
    for (const v of ['home', 'games', 'files', 'consola', 'store', 'settings']) {
      await win2.evaluate((x) => App.go(x), v);
      await sleep(900);
      await win2.screenshot({ path: path.join(out, `movil-${v}.png`) }).catch(() => {});
    }
    await win2.evaluate(() => App.showAchievements());
    await sleep(700);
    await win2.screenshot({ path: path.join(out, 'movil-logros.png') }).catch(() => {});
  }
  await app2.close();
  await server.close();
  rpcSrv.close();
  xbdm.close();
  if (errors.length) { console.error('Errores en la ventana:', errors); process.exit(1); }
  console.log(`E2E OK: ${nGames} juegos, navegacion, xbdm, instalacion GOD/TU/XEX, vistas; capturas en ${out}`);
})().catch((e) => { console.error('E2E FALLO:', e); process.exit(1); });
