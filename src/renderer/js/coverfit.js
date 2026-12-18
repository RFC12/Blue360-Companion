'use strict';
/*
 * Encaje de carátulas en el formato de Aurora (900x600: trasera, lomo y portada).
 * - Una imagen vertical es solo la portada.
 * - Una imagen apaisada es una carátula completa (de Xbox 360, PS2, DVD...): se busca el lomo (la franja estrecha
 *   cerca del centro con bordes verticales marcados a los dos lados y otro color) y se separan trasera y portada.
 * Funciona igual en el navegador (window.CoverFit) y en Node (pruebas).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CoverFit = factory();
}(typeof self !== 'undefined' ? self : this, () => {
  const AURORA = { width: 900, height: 600, spineX: 430, spineW: 40 }; // la portada empieza en 470

  /**
   * Analiza una imagen RGBA ({ width, height, data }) y devuelve:
   * { kind: 'front' | 'wrap', spine: { x, w } (en pixeles de la imagen), confidence: 0..1 }
   */
  function analyze(img) {
    const { width: W, height: H, data } = img;
    const ratio = W / H;
    if (ratio < 1.15) return { kind: 'front', spine: null, confidence: 1 };
    // columnas: brillo medio, color medio y fuerza de borde vertical (en el 80 % central de la altura)
    const y0 = Math.floor(H * 0.1); const y1 = Math.ceil(H * 0.9); const step = Math.max(1, Math.floor((y1 - y0) / 160));
    const lum = (x, y) => { const i = (y * W + x) * 4; return 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]; };
    const edge = new Float32Array(W); const mean = new Float32Array(W * 3);
    for (let x = 0; x < W; x++) {
      let e = 0; let r = 0; let g = 0; let b = 0; let n = 0;
      for (let y = y0; y < y1; y += step) {
        const i = (y * W + x) * 4;
        r += data[i]; g += data[i + 1]; b += data[i + 2]; n++;
        if (x > 0 && x < W - 1) e += Math.abs(lum(x + 1, y) - lum(x - 1, y));
      }
      edge[x] = e / n; mean[x * 3] = r / n; mean[x * 3 + 1] = g / n; mean[x * 3 + 2] = b / n;
    }
    // cambio de color entre un lado y otro de cada columna (franjas de 3 columnas)
    const side = (x0, x1) => { let r = 0; let g = 0; let b = 0; let n = 0; for (let x = Math.max(0, x0); x < Math.min(W, x1); x++) { r += mean[x * 3]; g += mean[x * 3 + 1]; b += mean[x * 3 + 2]; n++; } return n ? [r / n, g / n, b / n] : [0, 0, 0]; };
    const dist = (a, c) => Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]);
    const k = Math.max(2, Math.round(W / 300));
    const score = new Float32Array(W);
    for (let x = k; x < W - k; x++) score[x] = edge[x] + 0.6 * dist(side(x - k, x), side(x + 1, x + 1 + k));
    // pares de bordes (inicio y fin del lomo) cerca del centro
    const lo = Math.floor(W * 0.36); const hi = Math.ceil(W * 0.64);
    const wMin = Math.max(3, Math.floor(W * 0.022)); const wMax = Math.ceil(W * 0.12);
    const sorted = Array.from(score.subarray(lo, hi)).sort((a, c) => a - c);
    const median = sorted[Math.floor(sorted.length / 2)] || 1;
    let best = null;
    for (let x1 = lo; x1 < hi; x1++) {
      for (let w = wMin; w <= wMax && x1 + w < hi; w++) {
        const x2 = x1 + w;
        const centre = Math.abs((x1 + x2) / 2 - W / 2) / W;
        const s = Math.min(score[x1], score[x2]) * 2 - centre * median * 6;
        if (!best || s > best.s) best = { s, x: x1, w };
      }
    }
    const confidence = best ? Math.max(0, Math.min(1, (best.s / 2 / median - 1.6) / 3)) : 0;
    if (!best || confidence < 0.15) {
      const w = Math.round(W * 0.045);
      return { kind: 'wrap', spine: { x: Math.round(W / 2 - w / 2), w }, confidence: 0 };
    }
    return { kind: 'wrap', spine: { x: best.x, w: best.w }, confidence };
  }

  /**
   * Rectangulos de origen para componer la carátula de Aurora: { back, spine, front } en pixeles de la imagen
   * (back null si solo hay portada). spineX/spineW permiten corregir a mano.
   */
  function regions(img, a) {
    const { width: W, height: H } = img;
    if (a.kind === 'front') return { back: null, spine: null, front: { x: 0, y: 0, w: W, h: H } };
    const s = a.spine;
    return { back: { x: 0, y: 0, w: s.x, h: H }, spine: { x: s.x, y: 0, w: s.w, h: H }, front: { x: s.x + s.w, y: 0, w: W - s.x - s.w, h: H } };
  }

  const hex = (r, g, b) => `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
  function hsv(r, g, b) {
    const mx = Math.max(r, g, b); const mn = Math.min(r, g, b); const d = mx - mn;
    let hh = 0;
    if (d) hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: (hh * 60 + 360) % 360, s: mx ? d / mx : 0, v: mx / 255 };
  }
  /**
   * Colores de la portada: la consola de origen por la franja de arriba (PS2 negra, Xbox verde, Wii/DS blanca,
   * Switch roja, GameCube morada, PS4 azul...) y el color dominante de la ilustracion, para elegir el marco y la caja
   * automaticamente. front = { x, y, w, h } (la portada).
   */
  function palette(img, front) {
    const { width: W, data } = img;
    const px = (x, y) => { const i = (y * W + x) * 4; return [data[i], data[i + 1], data[i + 2]]; };
    // franja de arriba: 7 % de la altura
    const bh = Math.max(2, Math.round(front.h * 0.07));
    let n = 0; let R = 0; let G = 0; let B = 0; const vals = [];
    const sx = Math.max(1, Math.floor(front.w / 80)); const sy = Math.max(1, Math.floor(bh / 6));
    for (let y = front.y; y < front.y + bh; y += sy) for (let x = front.x; x < front.x + front.w; x += sx) { const c = px(x, y); R += c[0]; G += c[1]; B += c[2]; n++; vals.push(c); }
    R /= n; G /= n; B /= n;
    // que parte de la franja es "fondo" (cerca del color medio): si es alta, la franja es uniforme
    const near = vals.filter((c) => Math.abs(c[0] - R) + Math.abs(c[1] - G) + Math.abs(c[2] - B) < 110).length / vals.length;
    const hb = hsv(R, G, B);
    let platform = null;
    if (near > 0.55) {
      if (hb.v < 0.3) platform = 'playstation';
      else if (hb.s < 0.15 && hb.v > 0.78) platform = 'nintendo-white';
      else if (hb.s > 0.35 && hb.h >= 75 && hb.h <= 160) platform = 'xbox';
      else if (hb.s > 0.4 && (hb.h < 15 || hb.h > 345)) platform = 'switch';
      else if (hb.s > 0.3 && hb.h >= 250 && hb.h <= 300) platform = 'gamecube';
      else if (hb.s > 0.35 && hb.h >= 195 && hb.h < 250) platform = 'ps-blue';
      else if (hb.s < 0.2) platform = 'silver';
    }
    // color dominante de la ilustracion: el tono vivo mas frecuente (en 24 grupos de tono)
    const bins = Array.from({ length: 24 }, () => ({ n: 0, r: 0, g: 0, b: 0 }));
    const st = Math.max(1, Math.floor(Math.sqrt((front.w * front.h) / 6000)));
    for (let y = front.y + bh; y < front.y + front.h; y += st) for (let x = front.x; x < front.x + front.w; x += st) {
      const c = px(x, y); const q = hsv(c[0], c[1], c[2]);
      if (q.s < 0.35 || q.v < 0.25) continue;
      const k = Math.floor(q.h / 15) % 24; const w = q.s * q.v;
      bins[k].n += w; bins[k].r += c[0] * w; bins[k].g += c[1] * w; bins[k].b += c[2] * w;
    }
    const top = bins.reduce((a, c) => (c.n > a.n ? c : a), { n: 0 });
    const dominant = top.n ? hex(top.r / top.n, top.g / top.n, top.b / top.n) : '#5dc21e';
    return { platform, header: hex(R, G, B), dominant };
  }

  return { AURORA, analyze, regions, palette };
}));
