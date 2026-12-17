'use strict';
// Caratulas de Aurora (.asset): la textura A8R8G8B8 debe salir byte a byte como la de AuroraAsset.dll.
// Referencias (cabecera y SHA-256 de los datos) de las pruebas de Aurora Asset Editor (XboxUnity, dominio publico).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const art = require('../src/core/auroraart');

const DIR = path.join(__dirname, 'fixtures', 'aurora');
const golden = JSON.parse(fs.readFileSync(path.join(DIR, 'argb.json'), 'utf8'));

test('textura A8R8G8B8 igual que AuroraAsset.dll (cabecera y datos)', () => {
  for (const [name, g] of Object.entries(golden)) {
    const rgba = zlib.gunzipSync(fs.readFileSync(path.join(DIR, `${name}.rgba.gz`)));
    const t = art.encodeArgb(rgba, g.width, g.height);
    assert.strictEqual(t.header.toString('hex'), g.header, `${name}: cabecera`);
    assert.strictEqual(crypto.createHash('sha256').update(t.data).digest('hex'), g.sha256, `${name}: datos`);
  }
});

test('.asset de caratula: RXEA, entrada 2, se lee y se decodifica igual', () => {
  const w = 130; const h = 70;
  const rgba = zlib.gunzipSync(fs.readFileSync(path.join(DIR, 'odd_130x70.rgba.gz')));
  const buf = art.buildAsset({ cover: art.encodeArgb(rgba, w, h) });
  assert.strictEqual(buf.readUInt32BE(0), 0x52584541);
  assert.strictEqual(buf.readUInt32BE(4), 1);
  assert.strictEqual(buf.readUInt32BE(12), 1 << 2, 'solo la bandera de la caratula');
  assert.strictEqual(buf.readUInt32BE(8), buf.length - 2048, 'tamano de los datos');
  assert.ok(art.hasCover(buf));
  const info = art.inspectAsset(buf);
  assert.deepStrictEqual([info[2].width, info[2].height], [w, h]);
  const back = art.decodeArgb(buf);
  assert.ok(back.rgba.equals(rgba), 'ida y vuelta sin perdidas');
  assert.strictEqual(art.hasCover(Buffer.alloc(100)), false);
  assert.strictEqual(art.assetName('cover', '4D5307E6'), 'GC4D5307E6.asset');
});

test('juegos de Content.db de Aurora', async () => {
  const init = require('sql.js');
  const sqlInit = () => init({ locateFile: (f) => require.resolve(`sql.js/dist/${f}`) });
  const SQL = await sqlInit();
  const db = new SQL.Database();
  db.run('CREATE TABLE ContentItems (Id INTEGER, TitleId INTEGER, TitleName TEXT, MediaId INTEGER, DiscNum INTEGER)');
  db.run('INSERT INTO ContentItems VALUES (18, 1297287142, \'Halo 3\', 0, 1), (5, 1414793259, NULL, 0, 1)');
  const games = await art.contentGames(sqlInit, Buffer.from(db.export()));
  assert.deepStrictEqual(games, [
    { titleId: '4D5307E6', dbId: '00000012', name: 'Halo 3', folder: '4D5307E6_00000012' },
    { titleId: '5454082B', dbId: '00000005', name: '5454082B', folder: '5454082B_00000005' },
  ]);
});
