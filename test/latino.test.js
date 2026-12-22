'use strict';
const test = require('node:test'); const assert = require('node:assert');
const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os');
const { execFileSync } = require('node:child_process');
const L = require('../src/core/latino');

function steam(games) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'latino-')); const lib = path.join(root, 'otra');
  fs.mkdirSync(path.join(root, 'steamapps'), { recursive: true }); fs.mkdirSync(path.join(lib, 'steamapps'), { recursive: true });
  fs.writeFileSync(path.join(root, 'steamapps', 'libraryfolders.vdf'), `"libraryfolders"\n{\n "0"\n {\n  "path" "${root.replace(/\\/g, '\\\\')}"\n }\n "1"\n {\n  "path" "${lib.replace(/\\/g, '\\\\')}"\n }\n "2" { "path" "Z:\\\\NoExiste" }\n}`);
  const dirs = {};
  for (const [id, name, lang] of games) {
    dirs[id] = path.join(lib, 'steamapps', 'common', name); fs.mkdirSync(dirs[id], { recursive: true });
    fs.writeFileSync(path.join(lib, 'steamapps', `appmanifest_${id}.acf`), `"AppState"\n{\n "appid" "${id}"\n "name" "${name}"\n "installdir" "${name}"\n "UserConfig"\n {\n  "language" "${lang}"\n }\n}`);
  }
  return { steamDir: root, dirs };
}
const put = (d, rel, txt) => { const p = path.join(d, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, txt); return p; };
const get = (d, rel) => fs.readFileSync(path.join(d, rel), 'latin1');

test('latino: catalogo coherente', () => {
  const ids = new Set();
  for (const g of L.CATALOG.games) {
    assert.ok(!ids.has(g.id)); ids.add(g.id);
    assert.ok(g.appids.length && g.es && g.en && /^https:\/\//.test(g.source), g.id);
    assert.ok(['auto', 'menu', 'args', 'pack', 'none'].includes(g.group), g.id);
    if (g.group === 'pack') for (const r of g.pack.rules) { new RegExp(r.match); assert.ok(!path.isAbsolute(r.to) && !r.to.includes('..')); }
  }
});

test('latino: Arkham Origins se configura y se deshace, en otra biblioteca de Steam', async () => {
  const s = steam([[209000, 'Batman Arkham Origins', 'english']]); const d = s.dirs[209000];
  const ini = 'SinglePlayer/BMGame/Config/BmEngine.ini'; const base = 'SinglePlayer/Engine/Config/BaseEngine.ini';
  const orig = '[Engine.Engine]\r\nLanguage=Esn\r\nLanguageX=INT\r\n'; put(d, ini, orig); put(d, base, '[E]\r\nLanguage = INT\r\n');
  let g = (await L.list(s)).games.find((x) => x.id === 'arkham-origins');
  assert.equal(g.installed.configured, false); assert.equal(g.installed.langOk, false);
  const r = await L.configure('arkham-origins', s);
  assert.equal(r.changed, 2); assert.equal(r.status.configured, true);
  assert.equal(get(d, ini), '[Engine.Engine]\r\nLanguage=Esm\r\nLanguageX=INT\r\n');
  assert.equal((await L.configure('arkham-origins', s)).changed, 0);
  await L.undo('arkham-origins', s);
  assert.equal(get(d, ini), orig); assert.ok(!fs.existsSync(path.join(d, '_360c-latino')));
});

test('latino: paquete de Black Ops II desde carpeta; salta lo que el juego no tiene y se deshace', async () => {
  const s = steam([[202970, 'Call of Duty Black Ops II', 'spanish']]); const d = s.dirs[202970];
  put(d, 'sound/zmb_common.spanish.sabs', 'ESPANA'); put(d, 'sound/zmb_common.all.sabs', 'COMUN');
  const pk = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-'));
  put(pk, 'TRANZIT LATINO/zmb_common.spanish.sabs', 'LATINO'); put(pk, 'TRANZIT LATINO/zmb_dlc.spanish.sabs', 'DLC'); put(pk, 'leeme.exe', 'x'); put(pk, 'zmb_common.all.sabs', 'NO');
  const r = await L.installPack('black-ops-2', pk, s);
  assert.equal(r.installed, 1); assert.deepEqual(r.skipped, ['zmb_dlc.spanish.sabs']);
  assert.equal(get(d, 'sound/zmb_common.spanish.sabs'), 'LATINO'); assert.equal(get(d, 'sound/zmb_common.all.sabs'), 'COMUN');
  assert.ok(!fs.existsSync(path.join(d, 'leeme.exe'))); assert.ok(fs.existsSync(path.join(pk, 'TRANZIT LATINO/zmb_common.spanish.sabs')));
  await L.installPack('black-ops-2', pk, s); // repetir no pisa la copia del original
  await L.undo('black-ops-2', s); assert.equal(get(d, 'sound/zmb_common.spanish.sabs'), 'ESPANA');
});

test('latino: sin el español de España avisa y no toca nada', async () => {
  const s = steam([[311210, 'Call of Duty Black Ops III', 'english']]); const d = s.dirs[311210];
  const pk = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-')); put(pk, 'a.es.sabl', 'L');
  await assert.rejects(L.installPack('black-ops-3', pk, s), { code: 'NEEDS_BASE' });
  assert.deepEqual(fs.readdirSync(d), []);
});

test('latino: comprimido, y un RAR que no corresponde', async () => {
  const s = steam([[612880, 'Wolfenstein.II.The.New.Colossus', 'latam']]); const d = s.dirs[612880];
  const pk = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-')); put(pk, 'x/latin_spanish.pack', 'VOZ');
  const zip = path.join(pk, 'p.zip');
  let made = true;
  try { execFileSync(process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'bsdtar', ['-a', '-cf', zip, '-C', pk, 'x'], { stdio: 'ignore' }); } catch (_) { made = false; }
  if (made) { await L.installPack('wolfenstein-2', zip, s); assert.equal(get(d, 'base/sound/soundbanks/pc/latin_spanish.pack'), 'VOZ'); assert.ok(!fs.existsSync(path.join(d, '_360c-latino', 'extraer'))); await L.undo('wolfenstein-2', s); assert.ok(!fs.existsSync(path.join(d, 'base/sound/soundbanks/pc/latin_spanish.pack'))); }
  await assert.rejects(L.installPack('wolfenstein-2', path.join(__dirname, 'fixtures/rar/abierto.rar'), s), { code: 'NO_MATCH' });
});

test('latino: abre con los parametros del catalogo', async () => {
  const s = steam([[612880, 'W2', 'latam']]); let got;
  await L.launch('wolfenstein-2', { ...s, spawn: (exe, a) => { got = a; return { unref() {} }; } });
  assert.deepEqual(got, ['-applaunch', '612880', '+sys_languages', 'latin_spanish']);
});
