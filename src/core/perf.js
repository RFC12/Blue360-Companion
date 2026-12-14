'use strict';
/*
 * 360 Performance: lectura del rendimiento de los juegos en la consola.
 *
 * Fuente: el plugin XenonFPS (https://github.com/pookatv/XenonFPS, MIT, de Pooka). Engancha VdSwap del kernel y deja
 * en su memoria un bloque de diagnostico (g_diag, magic 0xD1A60100) pensado para leerse con getmem, y un anillo con
 * los ultimos 512 intervalos entre fotogramas (g_ftRing + g_ftIdx, en ticks del timebase de 49,875 MHz).
 * La app solo LEE esa memoria por xbdm (getmem): no escribe nada en la consola ni abre puertos nuevos.
 *
 * Localizacion (una vez por sesion, sin barridos periodicos):
 *  1. "modules" de xbdm da la base y el tamano del modulo XenonFPS.xex.
 *  2. Se lee su imagen (unos 70 KB) y se busca el magic con campos coherentes -> direccion de g_diag.
 *  3. El anillo no tiene magic: se compara la imagen dos veces con el overlay visible y se busca un contador que
 *     avance como D_FRAMES junto a 512 valores con forma de frame time. Si no se encuentra (overlay oculto),
 *     se usa D_FRAMES: FPS reales de presentacion, sin frame time por fotograma.
 * Ver docs/PERFORMANCE_PROTOCOL.md.
 */
const xbdm = require('./xbdm');

const TB_HZ = 49875000;
const DIAG_MAGIC = 0xd1a60100;
// Bloque de la version de publicacion (DIAG_ENABLED 0), en orden: 23 palabras de 32 bits big-endian
const DIAG_FIELDS = ['magic', 'state', 'patch', 'hookAddr', 'tramp', 'frames', 'fps', 'cmdVa', 'cmdPhys', 'builds', 'version',
  'enabled', 'toggles', 'pads', 'runs', 'streamLen', 'corner', 'mode', 'modeSw', 'detMem', 'wstage', 'wbeat', 'smcN'];
const DIAG_BYTES = DIAG_FIELDS.length * 4;
const RING = 512;
const MAX_TICKS = 24937500; // 0,5 s: el plugin no apunta huecos mas largos
const MIN_TICKS = 24937; // 0,5 ms: ningun juego presenta mas rapido
const MODULE_RE = /^xenonfps\.xex$/i;

const MODES = ['FPS', 'FPS + frame time', 'Estadisticas + graficas', 'Sensores'];

function parseDiag(buf) {
  const d = {};
  DIAG_FIELDS.forEach((k, i) => { d[k] = buf.readUInt32BE(i * 4); });
  return d;
}
const diagLooksValid = (d) => d.magic === DIAG_MAGIC && d.state <= 2 && [0, 2, 3, 0xbad].includes(d.patch) && d.mode <= 3 && d.corner <= 3 && d.enabled <= 1;

/** Busca g_diag en la imagen del modulo. */
function findDiag(img, readable) {
  for (let o = 0; o + DIAG_BYTES <= img.length; o += 4) {
    if (img.readUInt32BE(o) !== DIAG_MAGIC || !readable[o]) continue;
    const d = parseDiag(img.subarray(o, o + DIAG_BYTES));
    if (diagLooksValid(d)) return o;
  }
  return -1;
}

const ringShaped = (img, o) => {
  let nonzero = 0;
  for (let i = 0; i < RING; i++) {
    const v = img.readUInt32BE(o + i * 4);
    if (v === 0) continue;
    if (v < MIN_TICKS || v >= MAX_TICKS) return false;
    nonzero++;
  }
  return nonzero > 0;
};

/**
 * Busca el anillo comparando dos lecturas de la imagen separadas por `framesDelta` fotogramas.
 * Candidatos: g_ftIdx justo detras del anillo (orden de declaracion) o justo delante.
 */
function findRing(a, b, framesDelta, diagOff = -1) {
  if (framesDelta < 3) return null;
  // dwords que cambiaron entre las dos lecturas
  const changed = new Set();
  for (let o = 0; o + 4 <= b.length; o += 4) if (a.readUInt32BE(o) !== b.readUInt32BE(o)) changed.add(o);
  const plausible = (o) => { const v = b.readUInt32BE(o); return v >= MIN_TICKS && v < MAX_TICKS; };
  let best = null;
  // Candidato a indice: un contador que avanzo mas o menos lo mismo que los fotogramas. No se supone donde esta el
  // anillo respecto al indice (en la consola real hay 0x700 bytes entre ambos): se deduce de lo que cambio.
  for (const k of changed) {
    // el contador general de fotogramas (dentro de g_diag) avanza igual que el indice: no es el indice
    if (diagOff >= 0 && k >= diagOff && k < diagOff + DIAG_FIELDS.length * 4) continue;
    const i0 = a.readUInt32BE(k);
    const i1 = b.readUInt32BE(k);
    const d = (i1 - i0) >>> 0;
    if (d < 3 || d > RING || d > framesDelta * 1.5 + 8 || d < framesDelta * 0.4) continue;
    const first = (i0 & (RING - 1)) * 4;
    const tried = new Set();
    for (const c of changed) {
      const ringOff = c - first;
      if (ringOff < 0 || ringOff + RING * 4 > b.length || tried.has(ringOff)) continue;
      if (k >= ringOff && k < ringOff + RING * 4) continue; // el indice no puede estar dentro del anillo
      tried.add(ringOff);
      let hits = 0;
      for (let j = 0; j < d; j++) {
        const o = ringOff + (((i0 + j) & (RING - 1)) * 4);
        if (changed.has(o) && plausible(o)) hits++;
      }
      if (hits < d * 0.7) continue;
      const score = hits / d - Math.abs(d - framesDelta) / (framesDelta + 1) / 10;
      if (!best || score > best.score) best = { ringOff, idxOff: k, delta: d, score };
    }
  }
  return best;
}

class XenonFpsReader {
  constructor(host) {
    this.host = host;
    this.mod = null;
    this.diagAddr = null;
    this.ringAddr = null;
    this.idxAddr = null;
    this.lastIdx = null;
    this.lastFrames = null;
    this.lastAt = 0;
    this.ringTriedAt = 0;
  }

  /** Encuentra el modulo y su bloque de diagnostico. Devuelve un estado. */
  async attach() {
    const mods = await xbdm.modules(this.host);
    this.mod = mods.find((m) => MODULE_RE.test(m.name)) || null;
    if (!this.mod) return { installed: false };
    if (this.mod.size > 0x80000) throw new Error('Modulo XenonFPS demasiado grande: no se lee');
    const { buf, readable } = await xbdm.getmem(this.host, this.mod.base, this.mod.size);
    const off = findDiag(buf, readable);
    if (off < 0) return { installed: true, loaded: true, diag: false };
    this.diagAddr = this.mod.base + off;
    this.image = buf;
    return { installed: true, loaded: true, diag: true, diagAddr: this.diagAddr };
  }

  async readDiag() {
    const { buf } = await xbdm.getmem(this.host, this.diagAddr, DIAG_BYTES);
    const d = parseDiag(buf);
    if (d.magic !== DIAG_MAGIC) { this.diagAddr = null; throw Object.assign(new Error('El bloque de XenonFPS cambio de sitio'), { code: 'LOST' }); }
    return d;
  }

  /** Intenta localizar el anillo (solo con el overlay visible: es cuando el plugin lo rellena). */
  async locateRing(diag) {
    if (this.ringAddr || !diag.enabled || Date.now() - this.ringTriedAt < 8000) return false;
    this.ringTriedAt = Date.now();
    const f0 = diag.frames;
    const a = (await xbdm.getmem(this.host, this.mod.base, this.mod.size)).buf;
    await new Promise((r) => setTimeout(r, 700));
    const b = (await xbdm.getmem(this.host, this.mod.base, this.mod.size)).buf;
    const d1 = await this.readDiag();
    const hit = findRing(a, b, (d1.frames - f0) >>> 0, this.diagAddr ? this.diagAddr - this.mod.base : -1);
    if (!hit) return false;
    this.ringAddr = this.mod.base + hit.ringOff;
    this.idxAddr = this.mod.base + hit.idxOff;
    this.lastIdx = b.readUInt32BE(hit.idxOff);
    return true;
  }

  /** Frame times nuevos (ms) desde la ultima lectura; null si no hay anillo. */
  async readNewFrames() {
    if (!this.ringAddr) return null;
    const lo = Math.min(this.ringAddr, this.idxAddr);
    const len = Math.max(this.ringAddr + RING * 4, this.idxAddr + 4) - lo;
    const { buf } = await xbdm.getmem(this.host, lo, len);
    const idx = buf.readUInt32BE(this.idxAddr - lo);
    const prev = this.lastIdx;
    this.lastIdx = idx;
    if (prev === null) return [];
    let n = idx >= prev ? idx - prev : idx; // el plugin reinicia el anillo al volver a mostrar el overlay
    if (n > RING) n = RING;
    const out = [];
    for (let i = n; i >= 1; i--) {
      const v = buf.readUInt32BE(this.ringAddr - lo + ((idx - i) & (RING - 1)) * 4);
      if (v >= MIN_TICKS && v < MAX_TICKS) out.push((v / TB_HZ) * 1000);
    }
    return out;
  }
}

module.exports = { XenonFpsReader, parseDiag, findDiag, findRing, diagLooksValid, DIAG_MAGIC, DIAG_FIELDS, TB_HZ, RING, MODES, MAX_TICKS };
