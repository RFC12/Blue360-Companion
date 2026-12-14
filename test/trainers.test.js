'use strict';
const test = require('node:test');
const assert = require('node:assert');
const tr = require('../src/core/trainers');

const tree = { sha: 'x', truncated: false, tree: [
  { type: 'tree', path: 'Aurora/user/Trainers/57520802' },
  { type: 'blob', path: 'Aurora/user/Trainers/57520802/Trainer(RETROBYTE)NotGoty.xex', size: 69632 },
  { type: 'blob', path: 'Aurora/user/Trainers/57520802/Trainer(RETROBYTE)Goty.xex', size: 69632 },
  { type: 'blob', path: 'Aurora/user/Trainers/415608A4/00000001/CheckPoint0.sav', size: 10 },
  { type: 'blob', path: 'Aurora/user/Trainers/4156084e/Trainer(RETROBYTE).xex', size: 5 },
  { type: 'blob', path: 'readme.md', size: 5 },
] };
const md = '| Title ID | Game Title |\n|---|---|\n| 57520802 | Batman - Arkham City |\n| 4156084E | Prototype |\n';

test('trucos: indice por TitleID con nombres, variantes y subcarpetas', () => {
  const idx = tr.buildIndex(tree, tr.parseSupported(md));
  assert.deepStrictEqual(Object.keys(idx).sort(), ['4156084E', '415608A4', '57520802']);
  assert.strictEqual(idx['57520802'].title, 'Batman - Arkham City');
  assert.deepStrictEqual(idx['57520802'].files.map((f) => tr.describe(f).variant), ['Goty', 'NotGoty']);
  assert.strictEqual(tr.describe(idx['4156084E'].files[0]).author, 'RETROBYTE');
  assert.strictEqual(idx['415608A4'].files[0].rel, '00000001/CheckPoint0.sav');
  assert.match(tr.rawUrl('Aurora/user/Trainers/57520802/Trainer(RETROBYTE)Goty.xex'), /Trainers\/57520802\/Trainer\(RETROBYTE\)Goty\.xex$/);
});

test('trucos: se instalan en <Aurora>/User/Trainers/<TitleID>/ conservando subcarpetas', async () => {
  const net = require('../src/core/net');
  const sizes = { 'CheckPoint0.sav': 10 };
  net.setTransport(async (url) => Buffer.alloc(sizes[decodeURIComponent(url.split('/').pop())] || 0));
  const made = []; const put = [];
  const ftp = { mkdir: async (d) => made.push(d), upload: async (p, b) => put.push([p, b.length]) };
  const idx = tr.buildIndex(tree);
  const r = await tr.install(ftp, '/Hdd1/Aurora 0.7b.2', '415608A4', idx['415608A4'].files);
  net.setTransport(null);
  assert.strictEqual(r.files, 1);
  assert.deepStrictEqual(put, [['/Hdd1/Aurora 0.7b.2/User/Trainers/415608A4/00000001/CheckPoint0.sav', 10]]);
  assert.deepStrictEqual(made, ['/Hdd1/Aurora 0.7b.2/User/Trainers/415608A4/00000001']);
});
