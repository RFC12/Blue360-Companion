'use strict';
const crypto = require('node:crypto');
const xi = require('../../src/core/xeximage');

/*
 * XEX2 sintetico (sin datos de ningun juego): imagen de 4 paginas de 64 KB en 0x82000000 (rdata, code, code, data),
 * un PE minimo con dos secciones, un thunk del kernel en el codigo y compresion basica, cifrada o no.
 */
const BASE = 0x82000000;
const PAGE = 0x10000;
function makeImage() {
  const img = Buffer.alloc(PAGE * 4);
  img.write('MZ', 0, 'latin1');
  img.writeUInt32LE(0x80, 0x3c);
  img.write('PE\0\0', 0x80, 'latin1');
  img.writeUInt16LE(2, 0x86); // secciones
  img.writeUInt16LE(0xe0, 0x94); // tamano de la cabecera opcional
  const sec = (i, va, size, ch) => { const o = 0x80 + 24 + 0xe0 + i * 40; img.write(i ? '.data' : '.text', o, 'latin1'); img.writeUInt32LE(size, o + 8); img.writeUInt32LE(va, o + 12); img.writeUInt32LE(ch, o + 36); };
  sec(0, PAGE, PAGE * 2 - 0x100, 0x60000020); // .text: codigo
  sec(1, PAGE * 3, 0x800, 0xc0000040); // .data
  for (let i = PAGE; i < PAGE * 3; i += 4) img.writeUInt32BE(0x60000000 + (i & 0xffff), i); // "instrucciones"
  // thunk de importacion (registro tipo 1: 01 + biblioteca + ordinal) en 0x8201FFF0
  img.writeUInt32BE(0x01000153, 0x1fff0); img.writeUInt32BE(0x02000153, 0x1fff4); img.writeUInt32BE(0x7d6903a6, 0x1fff8); img.writeUInt32BE(0x4e800420, 0x1fffc);
  img.fill(0, PAGE * 3 + 0x800); // ceros al final
  return img;
}

function makeXex(img, { encrypt = false, sessionKey = crypto.randomBytes(16), titleId = 0x12345678 } = {}) {
  const headerSize = 0x1000;
  const head = Buffer.alloc(headerSize);
  head.write('XEX2', 0, 'latin1');
  head.writeUInt32BE(1, 4);
  head.writeUInt32BE(headerSize, 8);
  const sec = 0x100;
  head.writeUInt32BE(sec, 0x10);
  const opts = [[0x000003ff, 0x400], [0x00010201, BASE], [0x00040006, 0x480], [0x000103ff, 0x500]];
  head.writeUInt32BE(opts.length, 0x14);
  opts.forEach(([k, v], i) => { head.writeUInt32BE(k, 0x18 + i * 8); head.writeUInt32BE(v, 0x1c + i * 8); });
  // seguridad
  head.writeUInt32BE(img.length, sec + 4);
  head.writeUInt32BE(0x174, sec + 0x108);
  head.writeUInt32BE(BASE, sec + 0x110);
  const types = [3, 1, 1, 2];
  head.writeUInt32BE(types.length, sec + 0x180);
  types.forEach((t, i) => head.writeUInt32BE((1 << 4) | t, sec + 0x184 + i * 24));
  const aes = crypto.createCipheriv('aes-128-ecb', xi.RETAIL_KEY, null); aes.setAutoPadding(false);
  Buffer.concat([aes.update(sessionKey), aes.final()]).copy(head, sec + 0x150);
  // formato: basica, bloques {datos, ceros}
  const blocks = [{ data: PAGE * 3 + 0x800, zero: PAGE - 0x800 }];
  head.writeUInt32BE(8 + blocks.length * 8, 0x400);
  head.writeUInt16BE(encrypt ? 1 : 0, 0x404);
  head.writeUInt16BE(1, 0x406);
  blocks.forEach((b, i) => { head.writeUInt32BE(b.data, 0x408 + i * 8); head.writeUInt32BE(b.zero, 0x40c + i * 8); });
  // ejecucion: TitleID
  head.writeUInt32BE(titleId, 0x480 + 12);
  // importaciones: una biblioteca (xboxkrnl.exe) con el registro del thunk
  const name = Buffer.from('xboxkrnl.exe\0\0\0\0', 'latin1');
  const lib = Buffer.alloc(0x28 + 4); lib.writeUInt32BE(lib.length, 0); lib.writeUInt16BE(0, 0x24); lib.writeUInt16BE(1, 0x26); lib.writeUInt32BE(BASE + 0x1fff0, 0x28);
  const imp = Buffer.concat([Buffer.alloc(12), name, lib]);
  imp.writeUInt32BE(imp.length, 0); imp.writeUInt32BE(name.length, 4); imp.writeUInt32BE(1, 8);
  imp.copy(head, 0x500);
  let data = img.subarray(0, blocks[0].data);
  if (encrypt) { const c = crypto.createCipheriv('aes-128-cbc', sessionKey, Buffer.alloc(16)); c.setAutoPadding(false); data = Buffer.concat([c.update(data), c.final()]); }
  xi.fixHeaderDigest(head, { secOff: sec, headerSize });
  return Buffer.concat([head, data]);
}

module.exports = { makeImage, makeXex, BASE, PAGE };
