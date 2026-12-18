'use strict';
/*
 * Descompresor LZX (el formato "normal" de los .xex de Xbox 360).
 *
 * Adaptacion a JavaScript de lzxd.c de libmspack (https://github.com/kyz/libmspack), que es el que usa Xenia.
 * Copyright (C) 2003-2023 Stuart Caie. Este archivo, como el original, se distribuye bajo la licencia
 * GNU LGPL 2.1 (https://www.gnu.org/licenses/old-licenses/lgpl-2.1.html); el resto de la app sigue siendo MIT.
 *
 * Solo descompresion, sin el formato LZX DELTA de CAB; si admite una ventana inicial (ref) como hace Xenia para
 * aplicar las actualizaciones (.xexp): el bloque viejo se pone al final de la ventana y las coincidencias lo leen.
 * Las tablas de Huffman se decodifican con una tabla directa de 16 bits.
 */

const FRAME = 32768;
const NUM_CHARS = 256;
const MIN_MATCH = 2;
const NUM_PRIMARY_LENGTHS = 7;
const NUM_SECONDARY_LENGTHS = 249;
const PRETREE_SYMS = 20;
const MAINTREE_MAX = NUM_CHARS + 290 * 8;
const LENGTH_SYMS = NUM_SECONDARY_LENGTHS + 1;
const ALIGNED_SYMS = 8;
const BT_VERBATIM = 1;
const BT_ALIGNED = 2;
const BT_UNCOMPRESSED = 3;

const POSITION_SLOTS = [30, 32, 34, 36, 38, 42, 50, 66, 98, 162, 290];
const EXTRA_BITS = new Uint8Array(290);
const POSITION_BASE = new Uint32Array(290);
for (let i = 0, j = 0; i < 290; i++) {
  EXTRA_BITS[i] = i < 36 ? Math.max(0, (i >> 1) - 1) : 17;
  POSITION_BASE[i] = j;
  j += 1 << EXTRA_BITS[i];
}

class LzxError extends Error {
  constructor(msg) { super(`LZX: ${msg}`); this.code = 'LZX'; }
}

/** Tabla de decodificacion directa (16 bits) para codigos canonicos MSB. Devuelve null si el arbol esta vacio. */
function buildTable(lens, nsyms, allowEmpty = false) {
  const table = new Uint32Array(65536);
  let pos = 0;
  let used = 0;
  for (let len = 1; len <= 16; len++) {
    const span = 1 << (16 - len);
    for (let s = 0; s < nsyms; s++) {
      if (lens[s] !== len) continue;
      if (pos + span > 65536) throw new LzxError('tabla de Huffman desbordada');
      table.fill((len << 16) | s, pos, pos + span);
      pos += span;
      used++;
    }
  }
  if (!used && allowEmpty) return null;
  if (pos !== 65536) {
    // arbol con un solo simbolo: libmspack lo rechaza salvo que este vacio
    throw new LzxError('tabla de Huffman incompleta');
  }
  return table;
}

/**
 * Descomprime un flujo LZX (sin reinicios, como los .xex) a outLen bytes.
 * @param {Uint8Array} input flujo LZX
 * @param {number} outLen tamano de la salida
 * @param {number} windowSize tamano de la ventana (potencia de 2 entre 32 KB y 2 MB)
 */
function decompress(input, outLen, windowSize, ref = null) {
  const windowBits = Math.log2(windowSize);
  if (!Number.isInteger(windowBits) || windowBits < 15 || windowBits > 21) throw new LzxError(`ventana no valida (${windowSize})`);
  const numOffsets = POSITION_SLOTS[windowBits - 15] << 3;
  const window = new Uint8Array(windowSize);
  if (ref && ref.length) { const r = ref.length > windowSize ? ref.subarray(ref.length - windowSize) : ref; window.set(r, windowSize - r.length); }
  const out = new Uint8Array(outLen);
  const inLen = input.length;

  // lector de bits MSB con palabras de 16 bits little-endian
  let ip = 0;
  let bitBuf = 0;
  let bitsLeft = 0;
  const inject = () => {
    const b0 = ip < inLen ? input[ip] : 0;
    const b1 = ip + 1 < inLen ? input[ip + 1] : 0;
    ip += 2;
    bitBuf = (bitBuf | (((b1 << 8) | b0) << (16 - bitsLeft))) >>> 0;
    bitsLeft += 16;
  };
  const ensure = (n) => { while (bitsLeft < n) inject(); };
  const peek = (n) => bitBuf >>> (32 - n);
  const remove = (n) => { bitBuf = (bitBuf << n) >>> 0; bitsLeft -= n; };
  const readBits = (n) => {
    if (n === 0) return 0;
    if (n > 16) { const hi = readBits(16); return (hi << (n - 16)) | readBits(n - 16); }
    ensure(n); const v = peek(n); remove(n); return v;
  };
  const sym = (table) => {
    ensure(16);
    const e = table[peek(16)];
    const len = e >>> 16;
    if (!len) throw new LzxError('codigo de Huffman no valido');
    remove(len);
    return e & 0xffff;
  };

  const mainLen = new Uint8Array(MAINTREE_MAX);
  const lengthLen = new Uint8Array(LENGTH_SYMS);
  const alignedLen = new Uint8Array(ALIGNED_SYMS);
  const preLen = new Uint8Array(PRETREE_SYMS);
  let mainTable = null;
  let lengthTable = null;
  let alignedTable = null;

  const readLens = (lens, first, last) => {
    for (let x = 0; x < PRETREE_SYMS; x++) preLen[x] = readBits(4);
    const pre = buildTable(preLen, PRETREE_SYMS);
    for (let x = first; x < last;) {
      let z = sym(pre);
      if (z === 17) { let y = readBits(4) + 4; while (y--) lens[x++] = 0; }
      else if (z === 18) { let y = readBits(5) + 20; while (y--) lens[x++] = 0; }
      else if (z === 19) {
        let y = readBits(1) + 4;
        z = sym(pre);
        z = lens[x] - z; if (z < 0) z += 17;
        while (y--) lens[x++] = z;
      } else {
        z = lens[x] - z; if (z < 0) z += 17;
        lens[x++] = z;
      }
    }
  };

  let R0 = 1; let R1 = 1; let R2 = 1;
  let blockType = 0;
  let blockRemaining = 0;
  let blockLength = 0;
  let windowPosn = 0;
  let framePosn = 0;
  let offset = 0;
  let intelFilesize = 0;
  let intelStarted = false;

  // cabecera: 1 bit; si es 1, tamano para la traduccion E8 de Intel (32 bits)
  if (readBits(1)) { const hi = readBits(16); const lo = readBits(16); intelFilesize = ((hi << 16) | lo) | 0; }

  let frame = 0;
  while (offset < outLen) {
    const frameSize = Math.min(FRAME, outLen - offset);
    let todo = framePosn + frameSize - windowPosn;
    while (todo > 0) {
      if (blockRemaining === 0) {
        if (blockType === BT_UNCOMPRESSED && (blockLength & 1)) ip++;
        blockType = readBits(3);
        const hi = readBits(16); const lo = readBits(8);
        blockRemaining = blockLength = (hi << 8) | lo;
        if (blockType === BT_ALIGNED || blockType === BT_VERBATIM) {
          if (blockType === BT_ALIGNED) {
            for (let i = 0; i < 8; i++) alignedLen[i] = readBits(3);
            alignedTable = buildTable(alignedLen, ALIGNED_SYMS);
          }
          readLens(mainLen, 0, 256);
          readLens(mainLen, 256, NUM_CHARS + numOffsets);
          mainTable = buildTable(mainLen, NUM_CHARS + numOffsets);
          if (mainLen[0xe8] !== 0) intelStarted = true;
          readLens(lengthLen, 0, NUM_SECONDARY_LENGTHS);
          lengthTable = buildTable(lengthLen, LENGTH_SYMS, true);
        } else if (blockType === BT_UNCOMPRESSED) {
          intelStarted = true;
          if (bitsLeft === 0) ensure(16);
          // se descartan los bits que queden: los bytes siguientes se leen tal cual
          bitsLeft = 0; bitBuf = 0;
          const rd = () => (input[ip] | (input[ip + 1] << 8) | (input[ip + 2] << 16) | (input[ip + 3] << 24)) >>> 0;
          R0 = rd(); ip += 4; R1 = rd(); ip += 4; R2 = rd(); ip += 4;
          if (R0 >= windowSize || R1 >= windowSize || R2 >= windowSize) throw new LzxError('desplazamiento R0/R1/R2 no valido');
        } else {
          throw new LzxError(`tipo de bloque no valido (${blockType})`);
        }
      }

      let run = Math.min(blockRemaining, todo);
      todo -= run;
      blockRemaining -= run;

      if (blockType === BT_UNCOMPRESSED) {
        if (ip + run > inLen) throw new LzxError('datos sin comprimir cortados');
        window.set(input.subarray(ip, ip + run), windowPosn);
        ip += run; windowPosn += run; run = 0;
      } else {
        while (run > 0) {
          let main = sym(mainTable);
          if (main < NUM_CHARS) { window[windowPosn++] = main; run--; continue; }
          main -= NUM_CHARS;
          let matchLength = main & NUM_PRIMARY_LENGTHS;
          if (matchLength === NUM_PRIMARY_LENGTHS) {
            if (!lengthTable) throw new LzxError('falta el arbol de longitudes');
            matchLength += sym(lengthTable);
          }
          matchLength += MIN_MATCH;
          let matchOffset = main >>> 3;
          if (matchOffset === 0) matchOffset = R0;
          else if (matchOffset === 1) { matchOffset = R1; R1 = R0; R0 = matchOffset; }
          else if (matchOffset === 2) { matchOffset = R2; R2 = R0; R0 = matchOffset; }
          else {
            const extra = EXTRA_BITS[matchOffset];
            matchOffset = POSITION_BASE[matchOffset] - 2;
            if (extra >= 3 && blockType === BT_ALIGNED) {
              if (extra > 3) matchOffset += readBits(extra - 3) << 3;
              matchOffset += sym(alignedTable);
            } else if (extra) {
              matchOffset += readBits(extra);
            }
            R2 = R1; R1 = R0; R0 = matchOffset;
          }
          if (windowPosn + matchLength > windowSize) throw new LzxError('la coincidencia pasa el final de la ventana');
          let dst = windowPosn;
          let n = matchLength;
          if (matchOffset > windowPosn) {
            // referencia a datos de antes del inicio del flujo (sin ventana previa, como lzxd con ref_data_size = 0)
            if (matchOffset > offset && !ref) throw new LzxError('desplazamiento fuera del flujo');
            let j = matchOffset - windowPosn;
            if (j > windowSize) throw new LzxError('desplazamiento fuera de la ventana');
            let src = windowSize - j;
            if (j < n) { n -= j; while (j-- > 0) window[dst++] = window[src++]; src = 0; }
            while (n-- > 0) window[dst++] = window[src++];
          } else {
            let src = dst - matchOffset;
            while (n-- > 0) window[dst++] = window[src++];
          }
          run -= matchLength;
          windowPosn += matchLength;
        }
        if (run < 0) {
          if (-run > blockRemaining) throw new LzxError('el bloque se paso de su final');
          blockRemaining -= -run;
        }
      }
    }

    if (windowPosn - framePosn !== frameSize) throw new LzxError('el marco no cuadra con su tamano');
    // realinear a 16 bits al final de cada marco
    if (bitsLeft > 0) ensure(16);
    if (bitsLeft & 15) remove(bitsLeft & 15);

    const chunk = window.subarray(framePosn, framePosn + frameSize);
    if (intelStarted && intelFilesize && frame < 32768 && frameSize > 10) {
      const data = Uint8Array.from(chunk);
      let curpos = offset;
      for (let i = 0; i < frameSize - 10;) {
        if (data[i++] !== 0xe8) { curpos++; continue; }
        const abs = (data[i] | (data[i + 1] << 8) | (data[i + 2] << 16) | (data[i + 3] << 24)) | 0;
        if (abs >= -curpos && abs < intelFilesize) {
          const rel = abs >= 0 ? abs - curpos : abs + intelFilesize;
          data[i] = rel & 0xff; data[i + 1] = (rel >> 8) & 0xff; data[i + 2] = (rel >> 16) & 0xff; data[i + 3] = (rel >> 24) & 0xff;
        }
        i += 4; curpos += 5;
      }
      out.set(data, offset);
    } else {
      out.set(chunk, offset);
    }
    offset += frameSize;
    framePosn += frameSize;
    frame++;
    if (windowPosn === windowSize) windowPosn = 0;
    if (framePosn === windowSize) framePosn = 0;
  }
  return out;
}

module.exports = { decompress, LzxError };
