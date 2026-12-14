'use strict';
/*
 * Memoria simulada de XenonFPS para las pruebas: un modulo de 0x11000 bytes con g_diag (magic 0xD1A60100) y el
 * anillo g_ftRing[512] + g_ftIdx en la misma disposicion que el original. Un "juego" presenta fotogramas de
 * `ftMs` ms con un tiron de `spikeMs` cada `spikeEvery` fotogramas.
 */
const TB = 49875000;
function fakeXenon({ base = 0x91d80000, diagOff = 0x9000, ringOff = 0xa000, ftMs = 1000 / 60, spikeEvery = 60, spikeMs = 50, overlay = true, patch = 3, idxGap = 0, idx0 = 0, jitter = 0 } = {}) {
  const size = 0x11000;
  const img = Buffer.alloc(size);
  // algo de "codigo" con el magic suelto para que no baste con buscar el primer magic
  img.writeUInt32BE(0xd1a60100, 0x400); img.writeUInt32BE(0x7, 0x404);
  const st = { frames: 0, idx: idx0, t0: Date.now(), overlay, mode: 0 };
  const diag = (i, v) => img.writeUInt32BE(v >>> 0, diagOff + i * 4);
  diag(0, 0xd1a60100); diag(1, 2); diag(2, patch);
  const ftOf = (n) => (spikeEvery && n % spikeEvery === spikeEvery - 1 ? spikeMs : ftMs);
  let tAcc = 0;
  function advance() {
    const now = Date.now() - st.t0;
    while (tAcc + ftOf(st.frames) <= now) {
      const ft = ftOf(st.frames);
      tAcc += ft;
      st.frames++;
      // jitter: en la consola real cada frame time varia unos ticks (nunca se repite exacto)
      const ticks = Math.round(((ft + (jitter ? (Math.random() - 0.5) * 2 * jitter : 0)) / 1000) * TB);
      if (st.overlay) { img.writeUInt32BE(ticks, ringOff + (st.idx & 511) * 4); st.idx++; }
    }
    diag(5, st.frames); diag(6, Math.round(1000 / ftMs)); diag(11, st.overlay ? 1 : 0); diag(17, st.mode);
    img.writeUInt32BE(st.idx >>> 0, ringOff + 512 * 4 + idxGap);
  }
  /** Respuesta xbdm para "modules" y "getmem"; null si no es suya. */
  function handle(cmd) {
    if (/^modules/.test(cmd)) {
      return `202- multiline response follows\r\nname="xboxkrnl.exe" base=0x80040000 size=0x001b0000\r\nname="XenonFPS.xex" base=0x${base.toString(16)} size=0x${size.toString(16)} check=0x0\r\n.\r\n`;
    }
    const m = cmd.match(/^getmem addr=0x([0-9a-f]+) length=0x([0-9a-f]+)/i);
    if (m) {
      advance();
      const a = parseInt(m[1], 16); const n = parseInt(m[2], 16);
      let hex = '';
      for (let i = 0; i < n; i++) { const o = a + i - base; hex += o >= 0 && o < size ? img[o].toString(16).padStart(2, '0').toUpperCase() : '??'; }
      const lines = hex.match(/.{1,256}/g) || [];
      return `202- memory data follows\r\n${lines.join('\r\n')}\r\n.\r\n`;
    }
    return null;
  }
  return { handle, st, img, advance };
}
module.exports = { fakeXenon, TB };
