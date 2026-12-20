'use strict';
const test = require('node:test');
const assert = require('node:assert');
const god = require('../src/core/godread');

/** GOD de prueba: imagen GDF con default.xex, repartida en archivos Data con sus bloques de hash. */
function makeGod(xex, { blockOffset = 0 } = {}) {
  const SECTOR = 0x800;
  const imgLen = 0x10000 + SECTOR * 4 + xex.length + 0x400000; // que cruce varios grupos de bloques
  const img = Buffer.alloc(imgLen + blockOffset * 0x1000);
  const at = blockOffset * 0x1000;
  const vol = at + 32 * SECTOR;
  img.write('MICROSOFT*XBOX*MEDIA', vol, 'latin1');
  const rootSector = 40; const xexSector = 64 + Math.floor(0x300000 / SECTOR); // xex lejos: cruza grupos
  img.writeUInt32LE(rootSector, vol + 0x14); img.writeUInt32LE(SECTOR, vol + 0x18);
  const ent = (o, name, sector, size, attr) => { img.writeUInt16LE(0, o); img.writeUInt16LE(0, o + 2); img.writeUInt32LE(sector, o + 4); img.writeUInt32LE(size, o + 8); img[o + 12] = attr; img[o + 13] = name.length; img.write(name, o + 14, 'latin1'); return (14 + name.length + 3) & ~3; };
  let o = at + rootSector * SECTOR;
  o += ent(o, 'media', 50, SECTOR, 0x10);
  o += ent(o, 'default.xex', xexSector, xex.length, 0);
  img.fill(0xFF, o, at + rootSector * SECTOR + SECTOR);
  const big = Buffer.alloc(at + xexSector * SECTOR + xex.length + 0x1000);
  img.copy(big, 0, 0, Math.min(img.length, big.length));
  xex.copy(big, at + xexSector * SECTOR);
  // repartir en partes con bloques de hash (llenos de 0xEE para notar si se cuelan)
  const parts = [];
  const blocks = Math.ceil(big.length / 0x1000);
  for (let b = 0; b < blocks; b++) {
    const loc = god.locate(b * 0x1000);
    if (!parts[loc.part]) parts[loc.part] = Buffer.alloc(god.PART_SIZE, 0xEE);
    big.copy(parts[loc.part], loc.offset, b * 0x1000, b * 0x1000 + 0x1000);
  }
  const header = Buffer.alloc(0xB000);
  header.write('LIVE', 0, 'latin1');
  header[0x379] = 0x24; header.writeUIntBE(blocks, 0x379 + 25, 3); header.writeUIntBE(blockOffset, 0x379 + 28, 3); header.writeUInt32BE(parts.length, 0x39D);
  return { header, parts };
}

test('GOD: se lee el default.xex saltando los bloques de hash', async () => {
  const xex = Buffer.alloc(0x2A1234); for (let i = 0; i < xex.length; i++) xex[i] = (i * 7 + (i >> 9)) & 0xFF;
  xex.write('XEX2', 0, 'latin1');
  for (const blockOffset of [0, 0x30]) {
    const { header, parts } = makeGod(xex, { blockOffset });
    let reads = 0;
    const r = await god.readDefaultXex(header, async (p, off, len) => { reads++; return parts[p].subarray(off, off + len); });
    assert.strictEqual(r.size, xex.length);
    assert.ok(r.xex.equals(xex), `xex igual (desplazamiento ${blockOffset})`);
    assert.ok(reads < 12, `pocas lecturas (${reads})`);
  }
});

test('GOD: posiciones dentro de los archivos de datos', () => {
  assert.deepStrictEqual(god.locate(0), { part: 0, offset: 0x2000 });
  assert.deepStrictEqual(god.locate(0xCC * 0x1000), { part: 0, offset: 0x2000 + 0xCD000 });
  assert.deepStrictEqual(god.locate(0xA1C4 * 0x1000 + 5), { part: 1, offset: 0x2005 });
});
