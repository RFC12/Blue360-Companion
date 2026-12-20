'use strict';
/*
 * Lectura de la cabecera XEX2 (formato publico documentado por Free60) para saber donde se carga cada plugin.
 * Solo se necesitan los primeros KB del archivo: magic, flags del modulo, cabeceras opcionales y la
 * informacion de seguridad (tamano de la imagen y direccion de carga).
 */

const KEY_ENTRY_POINT = 0x00010100;
const KEY_IMAGE_BASE = 0x00010201;
const KEY_ORIGINAL_PE_NAME = 0x000183ff;
const KEY_EXECUTION_INFO = 0x00040006;

const MODULE_FLAGS = {
  0x01: 'titulo',
  0x02: 'exporta al titulo',
  0x04: 'depurador',
  0x08: 'DLL',
  0x10: 'parche',
  0x20: 'parche completo',
  0x40: 'parche delta',
  0x80: 'modo usuario',
};

/** Bytes que hay que descargar para leer la cabecera completa (se pide primero un trozo y se amplia si hace falta). */
const HEAD_BYTES = 8192;

function parseXex(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 24) throw new Error('Archivo demasiado corto para ser un XEX');
  const magic = buf.toString('latin1', 0, 4);
  if (magic !== 'XEX2') throw new Error(`No es un XEX2 (empieza por "${magic.replace(/[^\x20-\x7e]/g, '.')}")`);
  const moduleFlags = buf.readUInt32BE(4);
  const peOffset = buf.readUInt32BE(8);
  const securityOffset = buf.readUInt32BE(0x10);
  const count = buf.readUInt32BE(0x14);
  if (count > 64) throw new Error('Cabecera XEX con demasiadas entradas');
  const headers = {};
  for (let i = 0; i < count; i++) {
    const off = 0x18 + i * 8;
    if (off + 8 > buf.length) break;
    headers[buf.readUInt32BE(off)] = buf.readUInt32BE(off + 4);
  }
  let imageSize = null;
  let loadAddress = null;
  if (securityOffset + 0x114 <= buf.length) {
    imageSize = buf.readUInt32BE(securityOffset + 4);
    loadAddress = buf.readUInt32BE(securityOffset + 0x110);
  }
  const base = headers[KEY_IMAGE_BASE] !== undefined ? headers[KEY_IMAGE_BASE] : loadAddress;
  let originalName = null;
  const nameOff = headers[KEY_ORIGINAL_PE_NAME];
  if (nameOff && nameOff + 8 < buf.length) {
    const len = buf.readUInt32BE(nameOff);
    if (len > 4 && len < 256 && nameOff + len <= buf.length) {
      originalName = buf.toString('latin1', nameOff + 4, nameOff + len).replace(/\0.*$/, '');
    }
  }
  // Informacion de ejecucion: MediaID, version, version base, TitleID, plataforma, tipo, disco N de M
  let exec = null;
  const execOff = headers[KEY_EXECUTION_INFO];
  if (execOff && execOff + 0x18 <= buf.length) {
    exec = {
      mediaId: buf.readUInt32BE(execOff),
      version: buf.readUInt32BE(execOff + 4),
      baseVersion: buf.readUInt32BE(execOff + 8),
      titleId: buf.readUInt32BE(execOff + 12),
      platform: buf[execOff + 16],
      executableType: buf[execOff + 17],
      discNumber: buf[execOff + 18],
      discCount: buf[execOff + 19],
    };
  }
  return {
    moduleFlags,
    titleId: exec ? exec.titleId : null,
    titleIdHex: exec ? exec.titleId.toString(16).toUpperCase().padStart(8, '0') : null,
    exec,
    flags: Object.entries(MODULE_FLAGS).filter(([bit]) => moduleFlags & Number(bit)).map(([, n]) => n),
    isDll: (moduleFlags & 0x08) !== 0,
    base,
    imageSize,
    end: base !== null && imageSize !== null ? base + imageSize : null,
    entryPoint: headers[KEY_ENTRY_POINT] !== undefined ? headers[KEY_ENTRY_POINT] : null,
    originalName,
    headerBytesNeeded: Math.max(peOffset, securityOffset + 0x114, execOff ? execOff + 0x18 : 0),
  };
}

function hex(n) {
  return n === null || n === undefined ? '—' : '0x' + n.toString(16).toUpperCase().padStart(8, '0');
}

/**
 * Busca solapes entre plugins. items: [{id, base, end}]. Devuelve pares {a, b, from, to}.
 * Dos plugins que piden la misma memoria no pueden cargarse a la vez: si no se pueden reubicar, uno no carga.
 */
function findOverlaps(items) {
  const ranges = items.filter((i) => i.base !== null && i.end !== null).sort((x, y) => x.base - y.base);
  const out = [];
  for (let i = 0; i < ranges.length; i++) {
    for (let j = i + 1; j < ranges.length && ranges[j].base < ranges[i].end; j++) {
      out.push({ a: ranges[i].id, b: ranges[j].id, from: ranges[j].base, to: Math.min(ranges[i].end, ranges[j].end) });
    }
  }
  return out;
}

module.exports = { parseXex, findOverlaps, hex, HEAD_BYTES };
