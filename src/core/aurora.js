'use strict';
/*
 * Skin de Aurora por FTP.
 *
 * Aurora guarda la skin activa como ajuste de sistema "Skin" (sus propios scripts usan Settings.SetSystem("Skin", archivo))
 * en su base de datos SQLite de ajustes. La app:
 *   - busca la carpeta de Aurora y su settings.db,
 *   - lista las skins (.xzp) instaladas en <Aurora>/Skins,
 *   - lee la skin activa buscando la fila "Skin" en cualquier tabla (no depende del esquema exacto),
 *   - para cambiarla guarda una copia en el PC, cambia ese valor, sube la base y comprueba el resultado.
 * Aurora lee la skin al arrancar: hay que reiniciar Aurora para verla.
 */



let SQL = null;
async function sql() {
  if (!SQL) {
    const init = require('sql.js');
    SQL = await init({ locateFile: (f) => require.resolve(`sql.js/dist/${f}`) });
  }
  return SQL;
}

async function findFile(ftp, dir, name, depth = 0) {
  if (depth > 4) return null;
  let list;
  try { list = await ftp.list(dir); } catch (_) { return null; }
  const hit = list.find((i) => !i.isDir && i.name.toLowerCase() === name);
  if (hit) return hit.path;
  // primero las rutas habituales
  const order = list.filter((i) => i.isDir && !/^(gamedata|skins|media|plugins|screenshots|cache)$/i.test(i.name))
    .sort((a, b) => Number(/user|data/i.test(b.name)) - Number(/user|data/i.test(a.name)));
  for (const d of order) {
    const r = await findFile(ftp, d.path, name, depth + 1);
    if (r) return r;
  }
  return null;
}

async function settingsDb(ftp, auroraDir) {
  for (const p of [`${auroraDir}/User/Data/DataBases/settings.db`, `${auroraDir}/Data/DataBases/settings.db`]) {
    if (await ftp.stat(p)) return p;
  }
  return findFile(ftp, auroraDir, 'settings.db');
}

async function listSkins(ftp, auroraDir) {
  try {
    return (await ftp.list(`${auroraDir}/Skins`)).filter((i) => !i.isDir && /\.xzp$/i.test(i.name)).map((i) => ({ name: i.name, size: i.size, path: i.path }));
  } catch (_) { return []; }
}

/** Busca la fila "Skin" en la base: {table, keyCol, valCol, value} o null. */
function locate(db) {
  const tables = db.exec("SELECT name FROM sqlite_master WHERE type='table'");
  const names = tables.length ? tables[0].values.map((v) => v[0]) : [];
  for (const t of names) {
    const cols = db.exec(`PRAGMA table_info("${t.replace(/"/g, '""')}")`)[0];
    if (!cols) continue;
    const colNames = cols.values.map((c) => c[1]);
    for (const k of colNames) {
      const r = db.exec(`SELECT * FROM "${t.replace(/"/g, '""')}" WHERE lower(CAST("${k.replace(/"/g, '""')}" AS TEXT)) = 'skin' LIMIT 1`);
      if (!r.length || !r[0].values.length) continue;
      const row = r[0].values[0];
      const idx = r[0].columns.indexOf(k);
      // la columna del valor: la de texto que no es la clave ni un id
      const valIdx = r[0].columns.findIndex((c, i) => i !== idx && !/^(id|rowid|_id)$/i.test(c) && /value|data|setting|val/i.test(c));
      const fallback = r[0].columns.findIndex((c, i) => i !== idx && typeof row[i] === 'string');
      const vi = valIdx >= 0 ? valIdx : fallback;
      if (vi < 0) continue;
      return { table: t, keyCol: k, valCol: r[0].columns[vi], value: row[vi] };
    }
  }
  return null;
}

async function readSkin(buf) {
  const S = await sql();
  const db = new S.Database(new Uint8Array(buf));
  try { return locate(db); } finally { db.close(); }
}

async function writeSkin(buf, skinFile) {
  const S = await sql();
  const db = new S.Database(new Uint8Array(buf));
  try {
    const loc = locate(db);
    if (!loc) throw new Error('No se encontro el ajuste "Skin" en la base de datos de Aurora');
    const q = (s) => `"${s.replace(/"/g, '""')}"`;
    db.run(`UPDATE ${q(loc.table)} SET ${q(loc.valCol)} = ? WHERE lower(CAST(${q(loc.keyCol)} AS TEXT)) = 'skin'`, [skinFile]);
    return Buffer.from(db.export());
  } finally { db.close(); }
}

/** Estado completo: carpeta, base, skin activa y skins instaladas. */
async function status(ftp, auroraDir) {
  if (!auroraDir) throw new Error('No se encontro la carpeta de Aurora (revisa la ruta Default de launch.ini)');
  const db = await settingsDb(ftp, auroraDir);
  const skins = await listSkins(ftp, auroraDir);
  let current = null;
  let found = false;
  if (db) {
    const loc = await readSkin(await ftp.download(db));
    if (loc) { found = true; current = loc.value || null; }
  }
  return { auroraDir, db, skins, current, found };
}

module.exports = { status, readSkin, writeSkin, listSkins, settingsDb, locate };

/*
 * Aurora bloquea settings.db mientras esta abierta (el FTP responde "550 Could not create file"), asi que la skin
 * se aplica desde dentro de Aurora: la app instala un script de utilidad que llama a Settings.SetSystem("Skin", ...)
 * igual que los scripts oficiales de XboxUnity, y el usuario lo ejecuta una vez desde Aurora.
 */
const SCRIPT_DIR = 'User/Scripts/Utility/Blue360 Skin';

function luaString(s) {
  return `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ')}"`;
}

function skinScript(skinFile, label) {
  return [
    'scriptTitle = "Blue360 Skin"',
    'scriptAuthor = "Blue360 Companion"',
    'scriptVersion = 1',
    `scriptDescription = ${luaString(`Aplica la skin elegida en Blue360 Companion: ${label}`)}`,
    'scriptIcon = "icon.png"',
    'scriptPermissions = {"settings"}',
    '',
    `local skin = ${luaString(skinFile)}`,
    `local label = ${luaString(label)}`,
    '',
    'function main()',
    '    Settings.SetSystem("Skin", skin)',
    '    local r = Script.ShowMessageBox("Blue360 Companion", "Skin aplicada: " .. label .. "\\n\\nReiniciar Aurora ahora para verla?", "Si", "No")',
    '    if r.Button == 1 then',
    '        Aurora.Restart()',
    '    end',
    'end',
    '',
  ].join('\r\n');
}

module.exports.SCRIPT_DIR = SCRIPT_DIR;
module.exports.skinScript = skinScript;
module.exports.luaString = luaString;
