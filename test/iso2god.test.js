'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const iso2god = require('../src/core/iso2god');
const godread = require('../src/core/godread');
const { buildXiso } = require('./helpers/xiso');
const { xexWithTitle } = require('./helpers/xboxserver');

const sha1 = (b) => crypto.createHash('sha1').update(b).digest();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iso2god-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

function readPartFrom(dir) {
  return async (part, offset, length) => {
    const fd = fs.openSync(path.join(dir, `Data${String(part).padStart(4, '0')}`), 'r');
    try { const b = Buffer.alloc(length); const n = fs.readSync(fd, b, 0, length, offset); return b.subarray(0, n); } finally { fs.closeSync(fd); }
  };
}

for (const [label, rootOffset, bigSize] of [['xsf, una parte', 0, 3 * 1024 * 1024 + 123], ['xgd2, dos partes', 0xFD90000, 175 * 1024 * 1024]]) {
  test(`ISO -> GOD (${label}): el GOD se lee igual que la ISO y las listas de hashes cuadran`, async () => {
    const xex = xexWithTitle(0x4D5307E6, 0x3000);
    const iso = await buildXiso(path.join(tmp, `${label}.iso`), [
      { name: 'default.xex', data: xex },
      { name: 'datos.big', size: bigSize, fill: 3 },
      { name: 'Media.txt', data: Buffer.from('hola consola') },
    ], { rootOffset });
    const info = await iso2god.inspect(iso);
    assert.strictEqual(info.titleId, '4D5307E6');
    assert.strictEqual(info.mediaId, '11223344');
    assert.strictEqual(info.root, rootOffset);
    assert.strictEqual(info.parts, rootOffset ? 2 : 1);

    const out = path.join(tmp, `god-${rootOffset}`);
    const { header } = await iso2god.convertToDir(iso, out, { title: 'Halo 3 Prueba' });
    const base = path.join(out, '4D5307E6', '00007000');
    const dataDir = path.join(base, '11223344.data');
    const names = fs.readdirSync(dataDir).sort();
    assert.deepStrictEqual(names, rootOffset ? ['Data0000', 'Data0001'] : ['Data0000']);
    names.forEach((n, p) => assert.strictEqual(fs.statSync(path.join(dataDir, n)).size, iso2god.partSize(info, p), `tamano de ${n}`));

    // cabecera: tipo GOD, ids, nombre, numero de partes, hash de la cabecera
    assert.strictEqual(header.toString('latin1', 0, 4), 'LIVE');
    assert.strictEqual(header.readUInt32BE(0x344), 0x7000);
    assert.strictEqual(header.readUInt32BE(0x360), 0x4D5307E6);
    assert.strictEqual(header.readUInt32LE(0x3A0), info.parts);
    assert.ok(sha1(header.subarray(0x344, 0x344 + 0xACBC)).equals(header.subarray(0x32C, 0x340)), 'hash de cabecera');
    let name = ''; for (let i = 0x411; header.readUInt16BE(i); i += 2) name += String.fromCharCode(header.readUInt16BE(i));
    assert.strictEqual(name, 'Halo 3 Prueba');

    // la consola (y godread) encuentran el default.xex dentro del GOD
    const got = await godread.readDefaultXex(header, readPartFrom(dataDir));
    assert.ok(got.xex.equals(xex), 'default.xex identico');

    // listas de hashes: cada bloque, cada sublista y la cadena entre partes
    const parts = names.map((n) => fs.readFileSync(path.join(dataDir, n)));
    parts.forEach((buf, p) => {
      const mht = buf.subarray(0, 0x1000);
      let o = 0x1000; let s = 0;
      while (o < buf.length) {
        const list = buf.subarray(o, o + 0x1000);
        const data = buf.subarray(o + 0x1000, Math.min(buf.length, o + 0x1000 + 0xCC * 0x1000));
        assert.ok(sha1(list).equals(mht.subarray(s * 20, s * 20 + 20)), `sublista ${s} de la parte ${p}`);
        for (let b = 0; b * 0x1000 < data.length; b++) assert.ok(sha1(data.subarray(b * 0x1000, (b + 1) * 0x1000)).equals(list.subarray(b * 20, b * 20 + 20)));
        o += 0x1000 + data.length; s++;
      }
      if (p < parts.length - 1) assert.ok(sha1(parts[p + 1].subarray(0, 0x1000)).equals(mht.subarray(s * 20, s * 20 + 20)), 'cadena de maestras');
    });
    assert.ok(sha1(parts[0].subarray(0, 0x1000)).equals(header.subarray(0x37D, 0x37D + 20)), 'hash de la maestra en la cabecera');
  });
}

test('una ISO que no es de Xbox 360 da un aviso claro', async () => {
  const f = path.join(tmp, 'ps2.iso');
  fs.writeFileSync(f, Buffer.alloc(0x40000));
  await assert.rejects(iso2god.inspect(f), (e) => e.code === 'NOT_X360_ISO' && /no es una iso de xbox 360/i.test(e.message));
});

test('carpeta con default.xex -> GOD (sin copiar nada): los archivos de subcarpetas se leen igual desde el GOD', async () => {
  const { folderImage } = require('../src/core/folderimage');
  const dir = path.join(tmp, 'Juego XEX');
  const xex = xexWithTitle(0x415608CB, 0x2400);
  fs.mkdirSync(path.join(dir, 'media', 'sonido'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'vacia'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'Default.xex'), xex);
  const big = Buffer.alloc(900000); for (let i = 0; i < big.length; i++) big[i] = (i * 13) & 0xFF;
  fs.writeFileSync(path.join(dir, 'media', 'sonido', 'musica.bin'), big);
  fs.writeFileSync(path.join(dir, 'media', '_indice.txt'), 'indice');
  fs.writeFileSync(path.join(dir, 'Zeta.dat'), Buffer.alloc(0));
  for (let i = 0; i < 60; i++) fs.writeFileSync(path.join(dir, `nivel_${String(i).padStart(2, '0')}_con_un_nombre_largo.pak`), Buffer.from(`nivel ${i}`));
  const img = await folderImage(dir);
  const info = await iso2god.inspect(img);
  assert.strictEqual(info.titleId, '415608CB');
  const out = path.join(tmp, 'god-carpeta');
  const { header } = await iso2god.convertToDir(img, out, { title: 'Carpeta' });
  const dataDir = path.join(out, '415608CB', '00007000', '11223344.data');
  const readPart = readPartFrom(dataDir);
  const got = await godread.readDefaultXex(header, readPart);
  assert.ok(got.xex.equals(xex));
  // recorrer media/sonido/musica.bin dentro del GOD
  const S = 0x800;
  const vol = await godread.readImage(readPart, 32 * S, S, 0);
  let ents = godread.parseDir(await godread.readImage(readPart, vol.readUInt32LE(0x14) * S, Math.max(S, vol.readUInt32LE(0x18)), 0));
  assert.strictEqual(ents.length, 64, 'todas las entradas de la raiz (varias en otro sector)');
  for (const name of ['media', 'sonido']) { const d = ents.find((e) => e.name === name); ents = godread.parseDir(await godread.readImage(readPart, d.sector * S, Math.max(S, d.size), 0)); }
  const m = ents.find((e) => e.name === 'musica.bin');
  assert.ok((await godread.readImage(readPart, m.sector * S, m.size, 0)).equals(big), 'el archivo sale identico');
});
