'use strict';
const test = require('node:test');
const assert = require('node:assert');
const aurora = require('../src/core/aurora');

async function makeDb(sqlRows) {
  const init = require('sql.js');
  const S = await init({ locateFile: (f) => require.resolve(`sql.js/dist/${f}`) });
  const db = new S.Database();
  db.run('CREATE TABLE SystemSettings (Id INTEGER PRIMARY KEY, Name TEXT, Value TEXT)');
  db.run('CREATE TABLE Otro (a TEXT)');
  for (const [n, v] of sqlRows) db.run('INSERT INTO SystemSettings (Name, Value) VALUES (?, ?)', [n, v]);
  const buf = Buffer.from(db.export());
  db.close();
  return buf;
}

test('lee y cambia la skin sin conocer el esquema exacto', async () => {
  const buf = await makeDb([['Language', 'es'], ['Skin', 'Default.xzp'], ['BackgroundFile', 'x.jpg']]);
  const loc = await aurora.readSkin(buf);
  assert.deepStrictEqual({ t: loc.table, k: loc.keyCol, v: loc.valCol, val: loc.value }, { t: 'SystemSettings', k: 'Name', v: 'Value', val: 'Default.xzp' });
  const out = await aurora.writeSkin(buf, 'Catppuccin-Mocha-Green.xzp');
  assert.strictEqual((await aurora.readSkin(out)).value, 'Catppuccin-Mocha-Green.xzp');
  const lang = await makeDb([]);
  assert.strictEqual(await aurora.readSkin(lang), null);
  await assert.rejects(aurora.writeSkin(lang, 'x.xzp'), /Skin/);
});
