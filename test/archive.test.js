'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const archive = require('../src/core/archive');
const content = require('../src/core/content');

const FX = path.join(__dirname, 'fixtures', 'rar');
const DATOS_SHA1 = '0535D102759A9EC0BE349DC03867A36315445CF1';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rar-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const sha1 = (f) => crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex').toUpperCase();

test('agrupa las partes de un RAR y se queda con la primera', () => {
  const g = archive.groupVolumes([path.join(FX, 'clave.part2.rar'), path.join(FX, 'clave.part3.rar'), path.join(FX, 'abierto.rar'), '/x/juego.iso']);
  const clave = g.archives.find((a) => /clave/.test(a.file));
  assert.strictEqual(path.basename(clave.file), 'clave.part1.rar', 'la primera parte aunque no se eligiera');
  assert.deepStrictEqual(clave.volumes.map((v) => path.basename(v)), ['clave.part1.rar', 'clave.part2.rar', 'clave.part3.rar']);
  assert.ok(g.archives.some((a) => path.basename(a.file) === 'abierto.rar'));
  assert.deepStrictEqual(g.others, ['/x/juego.iso']);
});

test('RAR sin contrasena: lista y extrae', async () => {
  const l = await archive.list(path.join(FX, 'abierto.rar'));
  assert.strictEqual(l.encrypted, false);
  assert.ok(l.entries.some((e) => e.name === 'Juego Prueba/default.xex'));
  const out = path.join(tmp, 'abierto');
  const r = await archive.extract(path.join(FX, 'abierto.rar'), out, { total: l.total });
  assert.ok(r.files >= 2);
  assert.strictEqual(sha1(path.join(out, 'Juego Prueba', 'media', 'datos.bin')), DATOS_SHA1);
});

test('RAR en partes con la cabecera cifrada: pide contrasena, rechaza la mala y extrae con la buena', async () => {
  const first = path.join(FX, 'clave.part1.rar');
  await assert.rejects(archive.list(first), (e) => e.code === 'NEEDS_PASSWORD');
  await assert.rejects(archive.list(first, { password: 'mala' }), (e) => e.code === 'BAD_PASSWORD');
  const l = await archive.list(first, { password: 'AnDreX' });
  assert.strictEqual(l.volume, true);
  assert.deepStrictEqual(archive.describe(l.entries).kinds, ['xex']);
  const out = path.join(tmp, 'clave');
  const seen = [];
  await archive.extract(first, out, { password: 'AnDreX', total: l.total, onProgress: (p) => seen.push(p.done) });
  assert.strictEqual(sha1(path.join(out, 'Juego Prueba', 'media', 'datos.bin')), DATOS_SHA1);
  assert.ok(seen.length >= 1, 'avisa del progreso');
});

test('RAR con los archivos cifrados (la lista se ve): la contrasena se comprueba antes de instalar', async () => {
  const f = path.join(FX, 'soloclave.rar');
  const l = await archive.list(f);
  assert.strictEqual(l.encrypted, true);
  await assert.rejects(archive.checkPassword(f, 'mala'), (e) => e.code === 'BAD_PASSWORD');
  assert.strictEqual(await archive.checkPassword(f, 'AnDreX'), true);
});

test('el instalador ve el RAR, pide la contrasena y luego dice que trae un juego XEX', async () => {
  const [u] = await content.analyze([path.join(FX, 'clave.part1.rar')]);
  assert.strictEqual(u.type, 'archive');
  assert.strictEqual(u.needsPassword, true);
  assert.strictEqual(u.volumes.length, 3);
  const [bad] = await content.analyze([path.join(FX, 'clave.part1.rar')], { passwords: { [path.join(FX, 'clave.part1.rar')]: 'mala' } });
  assert.strictEqual(bad.badPassword, true);
  const [ok] = await content.analyze([path.join(FX, 'clave.part1.rar')], { passwords: { [path.join(FX, 'clave.part1.rar')]: 'AnDreX' } });
  assert.ok(!ok.needsPassword);
  assert.deepStrictEqual(ok.inner.kinds, ['xex']);
  assert.strictEqual(ok.name, 'clave');
});
