'use strict';
/*
 * Carátulas de Aurora: lista los juegos de la base de datos de Aurora (Content.db), marca los que no tienen carátula
 * y la pone desde XboxUnity o desde una imagen tuya. La imagen se decodifica aquí (canvas) y se ajusta a 900x600,
 * el tamaño de carátula de Aurora (trasera, lomo y portada); una portada vertical se coloca en la parte delantera.
 */
(() => {
  const { api, h, t, call, icon } = App;
  const W = 900; const H = 600;
  const FRONT_X = 470; // la portada ocupa la parte derecha de la carátula completa

  function loadImage(src) {
    return new Promise((ok, fail) => {
      const img = new Image();
      img.onload = () => ok(img);
      img.onerror = () => fail(new Error(t('cov.badImage')));
      img.src = src;
    });
  }
  /** Imagen -> RGBA 900x600 en base64 (listo para el .asset). */
  function toCoverRgba(img) {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    const ratio = img.naturalWidth / img.naturalHeight;
    if (ratio > 1.15) {
      g.drawImage(img, 0, 0, W, H); // carátula completa (trasera + lomo + portada)
    } else {
      // solo portada: fondo con la misma imagen difuminada y la portada a la derecha
      g.filter = 'blur(18px) brightness(0.45)';
      g.drawImage(img, -40, -40, W + 80, H + 80);
      g.filter = 'none';
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(FRONT_X - 30, 0, 30, H);
      g.drawImage(img, FRONT_X, 0, W - FRONT_X, H);
    }
    const px = g.getImageData(0, 0, W, H).data;
    let s = '';
    for (let i = 0; i < px.length; i += 0x8000) s += String.fromCharCode.apply(null, px.subarray(i, i + 0x8000));
    return { width: W, height: H, rgba: btoa(s), preview: c.toDataURL('image/jpeg', 0.8) };
  }
  function pickFile() {
    return new Promise((ok) => {
      const input = h('input', { type: 'file', accept: 'image/*', style: 'display:none' });
      input.addEventListener('change', () => {
        const f = input.files && input.files[0];
        input.remove();
        if (!f) return ok(null);
        const rd = new FileReader();
        rd.onload = () => ok(rd.result);
        rd.onerror = () => ok(null);
        rd.readAsDataURL(f);
      });
      document.body.append(input);
      input.click();
    });
  }

  /**
   * Elegir variante de XboxUnity: rejilla con todas las caratulas del juego (oficiales primero). Devuelve la elegida
   * en grande (data: URL) y ya guardada como caratula del juego en la app, o null.
   */

  /* ---------- Imagen propia: detectar trasera / lomo / portada y componer la carátula de Aurora ---------- */
  /** Dibuja la region (sx,sy,sw,sh) de img en (dx,dy,dw,dh) reduciendo a mitades: mas nitido que un solo salto. */
  function drawFine(g, img, sx, sy, sw, sh, dx, dy, dw, dh) {
    let src = img; let x = sx; let y = sy; let w = sw; let hh = sh;
    while (w / 2 >= dw && hh / 2 >= dh) {
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w / 2)); c.height = Math.max(1, Math.round(hh / 2));
      const cg = c.getContext('2d'); cg.imageSmoothingQuality = 'high';
      cg.drawImage(src, x, y, w, hh, 0, 0, c.width, c.height);
      src = c; x = 0; y = 0; w = c.width; hh = c.height;
    }
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(src, x, y, w, hh, dx, dy, dw, dh);
  }
  /** Rellena el destino como "cover" (sin deformar: recorta lo que sobra, centrado). */
  function drawCover(g, img, r, dx, dy, dw, dh) {
    const k = Math.max(dw / r.w, dh / r.h);
    const cw = dw / k; const ch = dh / k;
    drawFine(g, img, r.x + (r.w - cw) / 2, r.y + (r.h - ch) / 2, cw, ch, dx, dy, dw, dh);
  }
  /** Carátula de Aurora 900x600 a partir de la imagen y el análisis (con lo que el usuario haya corregido). */
  function composeAurora(img, a) {
    const A = window.CoverFit.AURORA;
    const c = document.createElement('canvas'); c.width = A.width; c.height = A.height;
    const g = c.getContext('2d');
    const im = { width: img.naturalWidth || img.width, height: img.naturalHeight || img.height };
    const R = window.CoverFit.regions(im, a);
    const fx = A.spineX + A.spineW;
    if (!R.back) {
      // solo portada: trasera con la misma imagen difuminada y oscurecida, lomo con su color y la portada nitida
      g.filter = 'blur(22px) brightness(0.42)';
      drawCover(g, img, R.front, -40, -40, fx + 40, A.height + 80);
      g.filter = 'none';
      g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(A.spineX, 0, A.spineW, A.height);
    } else {
      drawCover(g, img, R.back, 0, 0, A.spineX, A.height);
      // el lomo se estira a lo alto y ancho del de Aurora (es texto vertical: no se recorta)
      drawFine(g, img, R.spine.x, R.spine.y, R.spine.w, R.spine.h, A.spineX, 0, A.spineW, A.height);
    }
    drawCover(g, img, R.front, fx, 0, A.width - fx, A.height);
    drawFrame(g, A, a.frame, a.frameImgs || {}, resolveColor(a.accent, a, 'accent'));
    drawCase(g, A, resolveColor(a.caseColor, a, 'case'));
    return c;
  }
  /*
   * Marcos estilo Xbox 360 para carátulas de otras consolas: franja arriba de la portada y bloque arriba del lomo
   * (tapan la cabecera de PS2, DVD...). Los dibuja la app, sin logos de Microsoft. Diseños:
   *   classic (franja blanca con brillo y orbe verde), green (todo verde), dark (negro con filo verde),
   *   silver (plata), custom (las imágenes de franja y lomo que guarde el usuario).
   */
  const FRAMES = ['none', 'classic', 'green', 'dark', 'silver', 'white', 'black', 'blue', 'platinum', 'classics', 'metal', 'gold', 'minimal', 'retro', 'arcade', 'digital', 'custom'];
  /** Color de la caja: el filo que Aurora muestra alrededor de la carátula (en las de Xbox 360 es verde). */
  const CASES = { none: null, green: ['#2f8f0c', '#6fd42a'], black: ['#0b0b0b', '#3a3a3a'], white: ['#c9cdd1', '#ffffff'], blue: ['#0b4fa8', '#3d8ef0'], red: ['#8f0e14', '#e23a3a'], purple: ['#4a1a8a', '#9b6bff'], gold: ['#8a6200', '#f2c033'] };
  /** Borde de caja alrededor de toda la carátula (trasera y portada), con un poco de relieve. */
  function drawCase(g, A, color) {
    const c = CASES[color] || (/^#[0-9a-f]{6}$/i.test(color || '') ? [shade(color, -0.45), color] : null);
    if (!c) return;
    const b = Math.round(A.height * 0.016);
    const ring = (x, y, w, hh) => {
      g.fillStyle = c[0]; g.fillRect(x, y, w, b); g.fillRect(x, y + hh - b, w, b); g.fillRect(x, y, b, hh); g.fillRect(x + w - b, y, b, hh);
      g.strokeStyle = c[1]; g.lineWidth = Math.max(1, b * 0.35);
      g.strokeRect(x + b * 0.55, y + b * 0.55, w - b * 1.1, hh - b * 1.1);
    };
    ring(0, 0, A.spineX, A.height);
    ring(A.spineX + A.spineW, 0, A.width - A.spineX - A.spineW, A.height);
    g.fillStyle = c[0]; g.fillRect(A.spineX, 0, A.spineW, b); g.fillRect(A.spineX, A.height - b, A.spineW, b);
  }
  /** 'auto' -> color segun la portada (consola de origen o color dominante); nombre o #hex -> tal cual. */
  const PLATFORM_COLORS = { xbox: '#5dc21e', playstation: '#2b6fd6', 'ps-blue': '#2b6fd6', 'nintendo-white': '#e4002b', switch: '#e60012', gamecube: '#6a4fb3', silver: '#8b9096' };
  function resolveColor(v, a, kind) {
    if (v !== 'auto') return kind === 'case' ? v : (CASES[v] ? CASES[v][1] : v);
    const pal = a.palette || {};
    // consola reconocida: su color de marca; si no, el color principal de la ilustracion
    const c = (pal.platform && PLATFORM_COLORS[pal.platform]) || pal.dominant || '#5dc21e';
    return c;
  }
  function shade(hex, k) {
    const n = parseInt(hex.slice(1), 16); const f = (v) => Math.max(0, Math.min(255, Math.round(v + (k < 0 ? v * k : (255 - v) * k))));
    return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map(f).map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  }
  const FRAME_STYLE = {
    classic: { band: ['#ffffff', '#f1f1f1', '#d9d9d9', '#c4c4c4'], text: '#3f3f3f', edge: '#57b81c', spine: ['#2d8a0c', '#5fcb1f', '#2d8a0c'], spineText: '#ffffff' },
    green: { band: ['#7ee03a', '#4fb515', '#3a9a0c', '#2b7a07'], text: '#ffffff', edge: '#1f5c05', spine: ['#2d8a0c', '#5fcb1f', '#2d8a0c'], spineText: '#ffffff' },
    dark: { band: ['#3a3a3a', '#1e1e1e', '#121212', '#0a0a0a'], text: '#ffffff', edge: '#5dc21e', spine: ['#0d0d0d', '#262626', '#0d0d0d'], spineText: '#7fe03a' },
    silver: { band: ['#fbfbfb', '#dcdfe2', '#b8bdc2', '#a3a9af'], text: '#2b2f33', edge: '#8b9096', spine: ['#8d939a', '#d4d8dc', '#8d939a'], spineText: '#24282c' },
    white: { band: ['#ffffff', '#ffffff', '#f4f5f6', '#e9ebed'], text: '#2a2a2a', edge: '#d0d3d6', spine: ['#f2f3f4', '#ffffff', '#f2f3f4'], spineText: '#2a2a2a' },
    black: { band: ['#1c1c1c', '#0f0f0f', '#080808', '#000000'], text: '#f2f2f2', edge: '#2a2a2a', spine: ['#000000', '#151515', '#000000'], spineText: '#f2f2f2' },
    blue: { band: ['#4aa3ff', '#1f7fe0', '#1666bd', '#0d4a8f'], text: '#ffffff', edge: '#0a3566', spine: ['#0d4a8f', '#2e8cf0', '#0d4a8f'], spineText: '#ffffff' },
    platinum: { band: ['#ffffff', '#eceef0', '#c9ced3', '#b3b9bf'], text: '#1f2327', edge: '#9aa1a8', spine: ['#aeb5bc', '#eef0f2', '#aeb5bc'], spineText: '#1f2327', stripe: '#8e959c' },
    classics: { band: ['#2b2b2b', '#161616', '#0d0d0d', '#050505'], text: '#e8e8e8', edge: '#b9bec4', spine: ['#0a0a0a', '#1f1f1f', '#0a0a0a'], spineText: '#d6dade', stripe: '#c9ced3' },
    metal: { band: ['#9aa3ab', '#6f7880', '#525a61', '#3d444a'], text: '#ffffff', edge: '#2b3136', spine: ['#3d444a', '#8c959d', '#3d444a'], spineText: '#ffffff' },
    gold: { band: ['#fff2b8', '#f0cc5a', '#c99a1e', '#8f6a0a'], text: '#3a2a00', edge: '#6b4f00', spine: ['#8f6a0a', '#f0cc5a', '#8f6a0a'], spineText: '#2a1e00' },
    minimal: { band: ['#111111', '#111111', '#111111', '#111111'], text: '#ffffff', edge: '#5dc21e', spine: ['#111111', '#1a1a1a', '#111111'], spineText: '#ffffff', thin: true },
    retro: { band: ['#ffcf66', '#ff9d2e', '#e2651b', '#a83f0e'], text: '#2a1200', edge: '#5b1f05', spine: ['#a83f0e', '#ff9d2e', '#a83f0e'], spineText: '#fff4d6' },
    arcade: { band: ['#ffb347', '#ff8a00', '#e57200', '#b35900'], text: '#ffffff', edge: '#6b3500', spine: ['#b35900', '#ff9d1f', '#b35900'], spineText: '#ffffff' },
    digital: { band: ['#1a2a44', '#0f1d33', '#0a1526', '#050b16'], text: '#9fd4ff', edge: '#2e8cf0', spine: ['#050b16', '#14294a', '#050b16'], spineText: '#9fd4ff' },
  };
  /** Orbe verde con brillo (generico, sin el logo de la consola). */
  let ACC = '#5dc21e'; // color del marco en uso (orbe, filos y lomo)
  function orb(g, cx, cy, r) {
    const base = g.createRadialGradient(cx - r * 0.35, cy - r * 0.45, r * 0.08, cx, cy, r);
    base.addColorStop(0, shade(ACC, 0.85)); base.addColorStop(0.28, shade(ACC, 0.3)); base.addColorStop(0.7, shade(ACC, -0.3)); base.addColorStop(1, shade(ACC, -0.7));
    g.fillStyle = base; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = Math.max(1, r * 0.09);
    g.beginPath(); g.arc(cx, cy, r * 0.62, Math.PI * 0.15, Math.PI * 0.85); g.stroke();
    g.beginPath(); g.arc(cx, cy, r * 0.62, Math.PI * 1.15, Math.PI * 1.85); g.stroke();
    const hl = g.createLinearGradient(0, cy - r, 0, cy);
    hl.addColorStop(0, 'rgba(255,255,255,0.75)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = hl; g.beginPath(); g.ellipse(cx, cy - r * 0.45, r * 0.62, r * 0.36, 0, 0, Math.PI * 2); g.fill();
  }
  /** Estilo con el color de marco elegido (los diseños usan verde Xbox si no se cambia). */
  function tinted(style) {
    const S = { ...(FRAME_STYLE[style] || FRAME_STYLE.classic) };
    const c = ACC;
    const sp = [shade(c, -0.45), shade(c, 0.05), shade(c, -0.45)];
    if (style === 'classic') Object.assign(S, { edge: c, spine: sp });
    if (style === 'green') Object.assign(S, { band: [shade(c, 0.35), c, shade(c, -0.18), shade(c, -0.38)], edge: shade(c, -0.6), spine: sp });
    if (style === 'dark') Object.assign(S, { edge: c, spineText: shade(c, 0.25) });
    return S;
  }
  function drawFrame(g, A, style, imgs, accent) {
    if (!style || style === 'none') return;
    ACC = /^#[0-9a-f]{6}$/i.test(accent || '') ? accent : '#5dc21e';
    const fx = A.spineX + A.spineW; const fw = A.width - fx;
    const bh = Math.round(A.height * 0.092);
    const sh = Math.round(A.height * 0.27);
    if (style === 'custom') {
      if (imgs.banner) g.drawImage(imgs.banner, fx, 0, fw, bh);
      if (imgs.spine) g.drawImage(imgs.spine, A.spineX, 0, A.spineW, sh);
      if (imgs.banner && imgs.spine) return;
      style = 'classic'; // lo que falte se completa con el diseño clasico
      if (imgs.banner) { drawSpine(g, A, tinted('classic'), sh); return; }
      if (imgs.spine) { drawBand(g, A, tinted('classic'), fx, fw, bh); return; }
    }
    const S = tinted(style);
    drawBand(g, A, S, fx, fw, S.thin ? Math.round(bh * 0.45) : bh);
    drawSpine(g, A, S, S.thin ? Math.round(sh * 0.6) : sh);
    if (S.stripe) { g.fillStyle = S.stripe; g.fillRect(fx, Math.round(bh * 0.78), fw, Math.max(2, Math.round(bh * 0.06))); }
  }
  function drawBand(g, A, S, fx, fw, bh) {
    g.save();
    const gr = g.createLinearGradient(0, 0, 0, bh);
    gr.addColorStop(0, S.band[0]); gr.addColorStop(0.48, S.band[1]); gr.addColorStop(0.52, S.band[2]); gr.addColorStop(1, S.band[3]);
    g.fillStyle = gr; g.fillRect(fx, 0, fw, bh);
    // filo inferior y sombra sobre la portada
    g.fillStyle = S.edge; g.fillRect(fx, bh - 3, fw, 3);
    const sd = g.createLinearGradient(0, bh, 0, bh + 10);
    sd.addColorStop(0, 'rgba(0,0,0,0.35)'); sd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = sd; g.fillRect(fx, bh, fw, 10);
    const cy = (bh - 3) / 2; const r = bh * 0.33;
    orb(g, fx + 16 + r, cy, r);
    g.fillStyle = S.text; g.textBaseline = 'middle';
    g.font = `700 ${Math.round(bh * 0.4)}px "Segoe UI", "Helvetica Neue", Arial, sans-serif`;
    if ('letterSpacing' in g) g.letterSpacing = '1px';
    g.fillText('XBOX 360', fx + 26 + r * 2, cy + 1);
    g.restore();
  }
  function drawSpine(g, A, S, sh) {
    g.save();
    const x = A.spineX; const w = A.spineW;
    const sg = g.createLinearGradient(x, 0, x + w, 0);
    sg.addColorStop(0, S.spine[0]); sg.addColorStop(0.5, S.spine[1]); sg.addColorStop(1, S.spine[2]);
    g.fillStyle = sg; g.fillRect(x, 0, w, sh);
    const gl = g.createLinearGradient(x, 0, x + w, 0);
    gl.addColorStop(0, 'rgba(255,255,255,0)'); gl.addColorStop(0.45, 'rgba(255,255,255,0.22)'); gl.addColorStop(0.55, 'rgba(255,255,255,0)');
    g.fillStyle = gl; g.fillRect(x, 0, w, sh);
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x, sh - 2, w, 2);
    orb(g, x + w / 2, w * 0.62, w * 0.3);
    g.translate(x + w / 2, w * 1.15 + (sh - w * 1.15) / 2); g.rotate(Math.PI / 2);
    g.fillStyle = S.spineText; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `700 ${Math.round(w * 0.4)}px "Segoe UI", "Helvetica Neue", Arial, sans-serif`;
    if ('letterSpacing' in g) g.letterSpacing = '1px';
    g.fillText('XBOX 360', 0, 1);
    g.restore();
  }
  /** Imágenes de marco guardadas por el usuario (franja y lomo), como data: URL. */
  const frameStore = {
    get: (k) => { try { return localStorage.getItem(`coverFrame.${k}`); } catch (_) { return null; } },
    set: (k, v) => { try { if (v) localStorage.setItem(`coverFrame.${k}`, v); else localStorage.removeItem(`coverFrame.${k}`); } catch (_) { /* sin almacenamiento */ } },
  };
  async function frameImages() {
    const out = {};
    for (const k of ['banner', 'spine']) { const v = frameStore.get(k); if (v) out[k] = await loadImage(v).catch(() => null); }
    return out;
  }
  /**
   * Hoja para ajustar una imagen propia: muestra lo que se detectó (trasera, lomo y portada), deja moverlo y
   * ensanchar el lomo, o tratarla como solo portada, con la vista previa de cómo quedará en Aurora.
   * Devuelve { dataUrl (JPEG 900x600), width, height } o null.
   */
  async function fitSheet(src) {
    const img = await loadImage(src);
    const W0 = img.naturalWidth; const H0 = img.naturalHeight;
    // análisis sobre una copia pequeña (rápido) y vuelta a la escala real
    const k = Math.min(1, 600 / W0);
    const sc = document.createElement('canvas'); sc.width = Math.round(W0 * k); sc.height = Math.round(H0 * k);
    const sg = sc.getContext('2d', { willReadFrequently: true }); sg.drawImage(img, 0, 0, sc.width, sc.height);
    const found = window.CoverFit.analyze({ width: sc.width, height: sc.height, data: sg.getImageData(0, 0, sc.width, sc.height).data });
    const a = found.kind === 'front' ? { kind: 'front', spine: null } : { kind: 'wrap', spine: { x: Math.round(found.spine.x / k), w: Math.max(4, Math.round(found.spine.w / k)) } };
    a.frame = FRAMES.includes(frameStore.get('style')) ? frameStore.get('style') : (frameStore.get('on') === '1' ? 'classic' : 'none');
    a.frameImgs = await frameImages();
    a.caseColor = frameStore.get('case') || 'green';
    a.accent = frameStore.get('accent') || 'green';
    // consola de origen y color dominante (para los colores automaticos)
    {
      const smallImg = { width: sc.width, height: sc.height, data: sg.getImageData(0, 0, sc.width, sc.height).data };
      const R0 = window.CoverFit.regions(smallImg, found);
      a.palette = window.CoverFit.palette(smallImg, R0.front);
    }
    const autoA = { kind: a.kind, spine: a.spine ? { ...a.spine } : null };
    return new Promise((resolve) => {
      let done = false;
      const finish = (v) => { if (!done) { done = true; resolve(v); } };
      App.sheet((close) => {
        const srcBox = h('div', { class: 'fit-src' }, h('img', { src, alt: '' }));
        const marks = h('div', { class: 'fit-marks' });
        srcBox.append(marks);
        const out = h('canvas', { class: 'fit-out', width: 900, height: 600 });
        const note = h('p', { class: 'muted small' });
        const pos = h('input', { type: 'range', min: '20', max: '80', step: '0.1' });
        const wid = h('input', { type: 'range', min: '1', max: '14', step: '0.1' });
        const sliders = h('div', { class: 'fit-sliders' }, h('label', {}, h('span', {}, t('fit.spinePos')), pos), h('label', {}, h('span', {}, t('fit.spineW')), wid));
        const mode = h('div', { class: 'seg' });
        const frameGrid = h('div', { class: 'frame-grid' });
        // miniatura: solo la esquina de arriba (lomo + franja), que es donde cambia el diseño
        const thumb = (st) => {
          const A0 = window.CoverFit.AURORA;
          const big = document.createElement('canvas'); big.width = A0.width; big.height = A0.height;
          const bg = big.getContext('2d');
          bg.fillStyle = '#5b6a7a'; bg.fillRect(0, 0, A0.spineX, A0.height);
          bg.fillStyle = '#c9a227'; bg.fillRect(A0.spineX, 0, A0.spineW, A0.height);
          const fr = bg.createLinearGradient(0, 0, 0, A0.height); fr.addColorStop(0, '#d0583c'); fr.addColorStop(1, '#7a2a1a');
          bg.fillStyle = fr; bg.fillRect(A0.spineX + A0.spineW, 0, A0.width, A0.height);
          drawFrame(bg, A0, st, a.frameImgs || {}, resolveColor(a.accent, a, 'accent'));
          const c = h('canvas', { width: 240, height: 80 });
          const cg = c.getContext('2d'); cg.imageSmoothingQuality = 'high';
          cg.drawImage(big, A0.spineX - 30, 0, 330, 110, 0, 0, 240, 80);
          return c;
        };
        const paintFrames = () => frameGrid.replaceChildren(...FRAMES.map((st) => h('button', {
          class: 'frame-opt' + (a.frame === st ? ' on' : ''), 'aria-pressed': String(a.frame === st),
          onclick: async () => {
            if (st === 'custom' && !(a.frameImgs && (a.frameImgs.banner || a.frameImgs.spine))) { const ok2 = await pickFrame('banner')(); if (!ok2) return; }
            a.frame = st; frameStore.set('style', st); paintFrames(); paint();
          } }, thumb(st), h('span', {}, t(`fit.fr.${st}`)))));
        const pickFrame = (k) => async () => {
          const src2 = await pickFile();
          if (!src2) return false;
          frameStore.set(k, src2); a.frameImgs = await frameImages(); a.frame = 'custom'; frameStore.set('style', 'custom'); paintFrames(); paint();
          return true;
        };
        /** Fila de colores: Automático, colores fijos y uno a mano con el selector. key = 'case' | 'accent'. */
        const colorRow = (key, withNone) => {
          const row = h('div', { class: 'seg case-seg' });
          const prop = key === 'case' ? 'caseColor' : 'accent';
          const custom = h('input', { type: 'color', value: /^#/.test(a[prop]) ? a[prop] : '#5dc21e', title: t('fit.caseCustom'), 'aria-label': t('fit.caseCustom') });
          const set = (v) => { a[prop] = v; frameStore.set(key, v); paintRow(); paint(); if (key === 'accent') paintFrames(); };
          const paintRow = () => row.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === a[prop]));
          row.append(h('button', { 'data-v': 'auto', class: 'case-chip case-auto', onclick: () => set('auto') }, h('i', { style: `background:${resolveColor('auto', a, key)}` }), h('span', {}, t('fit.auto'))));
          Object.keys(CASES).filter((k) => withNone || k !== 'none').forEach((k) => row.append(h('button', { 'data-v': k, class: `case-chip case-${k}`, onclick: () => set(k) }, h('i'), h('span', {}, t(`fit.case.${k}`)))));
          custom.addEventListener('input', () => set(custom.value));
          row.append(h('label', { class: 'case-custom' }, custom, h('span', {}, t('fit.caseCustom'))));
          paintRow();
          return row;
        };
        const plat = a.palette && a.palette.platform;
        const detected = h('p', { class: 'small fit-detected' }, icon('bolt'), plat ? t('fit.platform', { p: t(`fit.pl.${plat}`) }) : t('fit.platformNone'));
        const accentRow = colorRow('accent', false);
        const caseRow = colorRow('case', true);
        const frameRow = h('div', { class: 'fit-frame' },
          h('b', {}, t('fit.frame')), h('small', { class: 'muted' }, t('fit.frameSub')), frameGrid,
          detected,
          h('b', {}, t('fit.accent')), h('small', { class: 'muted' }, t('fit.accentSub')), accentRow,
          h('b', {}, t('fit.case')), h('small', { class: 'muted' }, t('fit.caseSub')), caseRow,
          h('div', { class: 'toolbar' },
            h('button', { class: 'btn ghost small', onclick: pickFrame('banner') }, icon('image'), t('fit.frameBanner')),
            h('button', { class: 'btn ghost small', onclick: pickFrame('spine') }, icon('image'), t('fit.frameSpine')),
            h('button', { class: 'btn ghost small', onclick: async () => { frameStore.set('banner', null); frameStore.set('spine', null); a.frameImgs = {}; if (a.frame === 'custom') { a.frame = 'classic'; frameStore.set('style', 'classic'); } paintFrames(); paint(); } }, icon('refresh'), t('fit.frameDefault'))));
        paintFrames();
        const paint = () => {
          mode.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === a.kind));
          sliders.hidden = a.kind === 'front';
          if (a.kind === 'wrap') {
            pos.value = String(((a.spine.x + a.spine.w / 2) / W0) * 100);
            wid.value = String((a.spine.w / W0) * 100);
            const L = (a.spine.x / W0) * 100; const Wd = (a.spine.w / W0) * 100;
            marks.replaceChildren(h('i', { class: 'fit-back', style: `left:0;width:${L}%` }, h('b', {}, t('fit.back'))),
              h('i', { class: 'fit-spine', style: `left:${L}%;width:${Wd}%` }),
              h('i', { class: 'fit-front', style: `left:${L + Wd}%;right:0` }, h('b', {}, t('fit.front'))));
          } else marks.replaceChildren(h('i', { class: 'fit-front', style: 'left:0;right:0' }, h('b', {}, t('fit.front'))));
          const c = composeAurora(img, a);
          out.getContext('2d').drawImage(c, 0, 0);
          const frontW = a.kind === 'front' ? W0 : W0 - a.spine.x - a.spine.w;
          note.textContent = [found.kind === 'wrap' ? (found.confidence >= 0.3 ? t('fit.detected') : t('fit.guess')) : t('fit.frontOnly'),
            frontW < 400 ? t('fit.small', { w: frontW }) : t('fit.size', { w: W0, h: H0 })].join(' ');
        };
        const setKind = (v) => { if (v === 'wrap' && !a.spine) { const w = Math.round(W0 * 0.045); a.spine = autoA.spine || { x: Math.round(W0 / 2 - w / 2), w }; } a.kind = v; paint(); };
        mode.append(h('button', { 'data-v': 'wrap', onclick: () => setKind('wrap') }, t('fit.wrap')), h('button', { 'data-v': 'front', onclick: () => setKind('front') }, t('fit.frontBtn')));
        const upd = () => { const w = Math.max(2, Math.round((Number(wid.value) / 100) * W0)); const cx = (Number(pos.value) / 100) * W0; a.spine = { x: Math.max(1, Math.round(cx - w / 2)), w }; paint(); };
        pos.addEventListener('input', upd); wid.addEventListener('input', upd);
        const reset = h('button', { class: 'btn ghost', onclick: () => { a.kind = autoA.kind; a.spine = autoA.spine ? { ...autoA.spine } : null; paint(); } }, icon('refresh'), t('fit.reset'));
        const ok = h('button', { class: 'btn primary', onclick: () => { const c = composeAurora(img, a); finish({ dataUrl: c.toDataURL('image/jpeg', 0.92), width: 900, height: 600 }); close(); } }, icon('check'), t('fit.use'));
        paint();
        return h('div', { class: 'fit-sheet' }, h('h2', {}, t('fit.title')), h('p', { class: 'muted' }, t('fit.sub')),
          mode, frameRow, h('div', { class: 'fit-grid' }, h('div', {}, h('b', { class: 'small' }, t('fit.yours')), srcBox, sliders), h('div', {}, h('b', { class: 'small' }, t('fit.aurora')), out)),
          note, h('div', { class: 'dialog-actions' }, reset, h('button', { class: 'btn ghost', onclick: close }, t('common.cancel')), ok));
      }, { onClose: () => finish(null) });
    });
  }
  App.fitCoverSheet = fitSheet;

  /**
   * Pone una carátula (data: URL) también en Aurora si el juego está en su base de datos, y ofrece reiniciar Aurora
   * para verla (Aurora solo vuelve a leer las carátulas al cargar). Necesita el FTP de Aurora.
   */
  App.applyCoverToAurora = async (titleId, src) => {
    let list;
    try { list = await call(api.consola.auroraCovers()); } catch (e) { App.toast(t('cov.auroraLater'), true); return false; }
    const g = (list.games || list || []).find((x) => String(x.titleId).toUpperCase() === String(titleId).toUpperCase());
    if (!g) { App.toast(t('cov.notInAurora'), true); return false; }
    await setCover(g, src);
    if (App.state.xbdm && await App.confirm(t('cov.reloadQ'), t('cov.reloadBody'), t('cov.reloadBtn'))) {
      try { await call(api.consola.reloadAurora()); App.toast(t('cov.reloading')); } catch (e) { App.toast(e.message, true); }
    } else App.toast(t('cov.inAurora'));
    return true;
  };

  /**
   * Elegir caratula: las variantes de XboxUnity del juego (oficiales primero), un buscador por nombre (para homebrew,
   * juegos sin caratula o con otro TitleID) y una imagen propia. Devuelve { cover } ya guardada en la app, o null.
   */
  App.pickCoverVariant = (titleId, name) => new Promise((resolve) => {
    let done = false;
    let handingOver = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    App.sheet((close) => {
      const grid = h('div', { class: 'var-grid' }, App.loading());
      const status = h('p', { class: 'muted small', style: 'min-height:18px' });
      const titleLine = h('p', { class: 'muted small var-from' });
      const lock = (on) => grid.querySelectorAll('button').forEach((b) => { b.disabled = on; });
      const showVariants = async (tid, label) => {
        grid.replaceChildren(App.loading());
        titleLine.textContent = tid === titleId ? '' : t('cov.fromOther', { name: label });
        const list = await call(api.art.variants(tid)).catch(() => []);
        if (!list.length) { grid.replaceChildren(h('div', { class: 'var-empty' }, icon('image'), h('p', {}, t('cov.noOnlineSearch')))); return; }
        // miniaturas de 4 en 4 (XboxUnity se atasca con muchas a la vez); si una falla, se puede reintentar
        let active = 0; const waiting = [];
        const pump = () => { while (active < 4 && waiting.length) { active++; waiting.shift()().finally(() => { active--; pump(); }); } };
        const loadThumb = (v, holder) => {
          holder.replaceChildren(h('i', { class: 'var-spin' }));
          waiting.push(() => call(api.art.variant({ id: v.id, size: 'small' }))
            .then((src) => holder.replaceChildren(h('img', { src, alt: '' })))
            .catch(() => holder.replaceChildren(h('span', { class: 'var-retry', role: 'button', tabindex: '0', onclick: (e) => { e.stopPropagation(); loadThumb(v, holder); pump(); } }, icon('refresh'), t('common.retry')))));
          pump();
        };
        grid.replaceChildren(...list.map((v) => {
          const holder = h('div', { class: 'var-img' });
          const box = h('button', { class: 'var-item', 'aria-label': `${t('cov.variant')} ${v.id}` }, holder,
            h('span', { class: 'small' }, v.official ? t('cov.official') : (v.user || t('cov.community'))));
          loadThumb(v, holder);
          box.addEventListener('click', async () => {
            lock(true); status.textContent = t('cov.downloading');
            try {
              const large = await call(api.art.choose({ titleId, id: v.id }));
              App.setArtCover(titleId, large);
              finish({ id: v.id, cover: large }); close();
            } catch (err) { status.textContent = err.message; lock(false); }
          });
          return box;
        }));
      };
      // buscador por nombre en XboxUnity
      const q = h('input', { type: 'search', value: name || '', placeholder: t('cov.searchPh') });
      const results = h('div', { class: 'var-results' });
      const doSearch = async () => {
        const text = q.value.trim();
        if (text.length < 2) return;
        results.replaceChildren(App.loading());
        try {
          const found = await call(api.art.search(text));
          results.replaceChildren(...(found.length ? found.map((r) => h('button', { class: 'chip', onclick: () => showVariants(r.titleId, r.name) }, `${r.name} · ${r.covers}`)) : [h('span', { class: 'muted small' }, t('cov.noResults'))]));
        } catch (err) { results.replaceChildren(h('span', { class: 'form-error small' }, err.message)); }
      };
      q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doSearch(); } });
      // imagen propia
      const own = h('button', { class: 'btn' }, icon('image'), t('cov.ownImage'));
      own.addEventListener('click', async () => {
        const src = await pickFile();
        if (!src) return;
        // el ajuste usa su propia hoja: esta se cierra sin dar la elección por cancelada
        handingOver = true; close();
        try {
          const n = await fitSheet(src);
          if (!n) { finish(null); return; }
          await call(api.art.setCustom({ titleId, dataUrl: n.dataUrl }));
          App.setArtCover(titleId, n.dataUrl);
          App.toast(t('fit.saved'));
          finish({ cover: n.dataUrl, custom: true, width: n.width, height: n.height });
        } catch (err) { App.toast(err.message, true); finish(null); }
      });
      showVariants(titleId, name);
      // la carátula que tiene ahora el juego
      const current = h('div', { class: 'var-current' }, h('div', { class: 'var-cur-img' }, h('i', { class: 'var-spin' })), h('div', {}, h('b', {}, t('cov.current')), h('p', { class: 'muted small' }, t('cov.currentSub'))));
      App.art(titleId).then((art) => {
        const holder = current.firstChild;
        if (art && art.cover) holder.replaceChildren(h('img', { src: art.cover, alt: '' }));
        else { holder.replaceChildren(icon('image')); current.querySelector('p').textContent = t('cov.currentNone'); }
      }).catch(() => current.firstChild.replaceChildren(icon('image')));
      return h('div', { class: 'var-sheet' }, h('h2', {}, t('cov.variantsTitle', { name })), h('p', { class: 'muted' }, t('cov.variantsSub')), current,
        h('div', { class: 'toolbar var-search' }, h('div', { class: 'search' }, icon('search'), q), h('button', { class: 'btn', onclick: doSearch }, t('cov.search')), own),
        results, titleLine, grid, status,
        h('details', { class: 'var-tips' }, h('summary', {}, t('cov.tipsTitle')), h('ul', {}, ...['cov.tip1', 'cov.tip2', 'cov.tip3', 'cov.tip4'].map((k) => h('li', {}, t(k))))),
        h('div', { class: 'dialog-actions' }, h('button', { class: 'btn ghost', onclick: close }, t('common.cancel'))));
    }, { onClose: () => { if (!handingOver) finish(null); } });
  });

  async function setCover(game, src) {
    const img = await loadImage(src);
    const c = toCoverRgba(img);
    await call(api.consola.auroraCoverSet({ titleId: game.titleId, folder: game.folder, width: c.width, height: c.height, rgba: c.rgba }));
    game.hasCover = true;
    game.preview = c.preview;
  }

  /**
   * Biblioteca completa en un paso: carátulas que faltan y trucos para todos los juegos. Primero muestra lo que hay
   * (datos reales de la consola) y lo que va a hacer; el usuario elige y confirma.
   */
  App.maintenance = () => App.sheet((close) => {
    const body = h('div', { class: 'mnt' }, App.loading());
    (async () => {
      const [cov, tr] = await Promise.all([call(api.consola.auroraCovers()).catch((e) => ({ error: e })), call(api.trainers.list()).catch((e) => ({ error: e }))]);
      const games = cov.games || [];
      const missing = games.filter((g) => !g.hasCover);
      const trTodo = tr.mine ? tr.mine.filter((r) => !r.installed || r.update) : [];
      const stat = (n, label) => h('div', { class: 'stat' }, h('b', {}, String(n)), h('span', {}, label));
      const cbCov = h('input', { type: 'checkbox', checked: missing.length > 0, disabled: !missing.length });
      const cbTr = h('input', { type: 'checkbox', checked: trTodo.length > 0, disabled: !trTodo.length });
      const status = h('p', { class: 'muted small', style: 'min-height:18px' });
      const go = h('button', { class: 'btn primary' }, icon('bolt'), t('mnt.go'));
      go.addEventListener('click', async () => {
        go.disabled = true; cbCov.disabled = true; cbTr.disabled = true;
        let covOk = 0; let covFail = 0;
        if (cbCov.checked) {
          for (const [i, g] of missing.entries()) {
            status.textContent = t('cov.progress', { i: i + 1, n: missing.length, name: g.name });
            try { const a = await App.art(g.titleId); if (!a.cover) { covFail++; continue; } await setCover(g, a.cover); covOk++; } catch (_) { covFail++; }
          }
        }
        let trRes = null;
        if (cbTr.checked) {
          const off = api.trainers.onBulk((p) => { if (!p.done) status.textContent = t('tr.allProgress', { i: p.i, n: p.n, name: p.title }); });
          trRes = await call(api.trainers.installAll({ titleIds: trTodo.map((r) => r.titleId) })).catch((e) => ({ ok: [], failed: [{ error: e.message }] }));
          off();
        }
        status.textContent = [cbCov.checked ? t('cov.bulkDone', { ok: covOk, fail: covFail }) : null, trRes ? t('tr.allDone', { ok: trRes.ok.length, fail: trRes.failed.length }) : null].filter(Boolean).join(' ');
        go.replaceChildren(icon('check'), t('common.close')); go.disabled = false; go.onclick = close;
      });
      body.replaceChildren(
        h('div', { class: 'stats mnt-stats' }, stat(games.length, t('mnt.games')), stat(games.length - missing.length, t('mnt.withCover')), stat(missing.length, t('mnt.noCover')),
          stat(tr.mine ? tr.mine.length : '—', t('mnt.withCheats')), stat(tr.mine ? tr.mine.filter((r) => r.installed).length : '—', t('mnt.cheatsIn'))),
        cov.error ? h('p', { class: 'form-error small' }, cov.error.message) : null, tr.error ? h('p', { class: 'form-error small' }, tr.error.message) : null,
        h('label', { class: 'check big' }, cbCov, h('span', {}, h('b', {}, t('mnt.covers', { n: missing.length })), h('small', { class: 'muted' }, t('mnt.coversSub')))),
        h('label', { class: 'check big' }, cbTr, h('span', {}, h('b', {}, t('mnt.cheats', { n: trTodo.length })), h('small', { class: 'muted' }, t('mnt.cheatsSub')))),
        status, h('div', { class: 'dialog-actions' }, h('button', { class: 'btn ghost', onclick: close }, t('common.cancel')), go));
    })();
    return h('div', {}, h('h2', {}, t('mnt.title')), h('p', { class: 'muted' }, t('mnt.sub')), body);
  });

  App.coversView = async () => {
    const data = await call(api.consola.auroraCovers());
    const games = data.games;
    const list = h('div', { class: 'cov-list' });
    const status = h('p', { class: 'muted', style: 'min-height:18px;margin:6px 0' });
    const missing = () => games.filter((g) => !g.hasCover);
    const counter = h('span');
    const updateCounter = () => { counter.textContent = t('cov.count', { n: games.length, m: missing().length }); };

    function row(g) {
      const thumb = h('div', { class: 'cov-thumb' }, icon('image'));
      const showThumb = (src) => { if (src) thumb.replaceChildren(h('img', { src, alt: '' })); };
      if (g.preview) showThumb(g.preview);
      else App.art(g.titleId).then((a) => showThumb(a.cover || a.icon)).catch(() => {});
      const pill = h('span', { class: `pill ${g.hasCover ? 'ok' : 'warn'}` }, g.hasCover ? t('cov.has') : t('cov.missing'));
      const busy = (on) => r.querySelectorAll('button').forEach((b) => { b.disabled = on; });
      const run = async (fn) => {
        busy(true);
        try { await fn(); pill.className = 'pill ok'; pill.textContent = t('cov.has'); if (g.preview) showThumb(g.preview); updateCounter(); App.toast(t('cov.done', { name: g.name })); } catch (err) { App.toast(err.message, true); }
        busy(false);
      };
      const r = h('div', { class: 'cov-row' }, thumb,
        h('div', { class: 'cov-name' }, h('b', {}, g.name), h('span', { class: 'mono muted' }, g.titleId), pill),
        h('div', { class: 'cov-actions' },
          h('button', { class: 'btn', onclick: () => run(async () => {
            const a = await App.art(g.titleId);
            if (!a.cover) throw new Error(t('cov.noOnline'));
            await setCover(g, a.cover);
          }) }, icon('download'), 'XboxUnity'),
          h('button', { class: 'btn', onclick: async () => { const v = await App.pickCoverVariant(g.titleId, g.name); if (v) run(() => setCover(g, v.cover)); } }, icon('grid'), t('cov.variants')),
          h('button', { class: 'btn ghost', onclick: async () => { const src = await pickFile(); if (src) run(() => setCover(g, src)); } }, icon('image'), t('cov.pick'))));
      return r;
    }
    const paint = () => list.replaceChildren(...games.map(row));
    paint(); updateCounter();

    const allBtn = h('button', { class: 'btn primary' }, icon('download'), t('cov.fillAll'));
    allBtn.addEventListener('click', async () => {
      const todo = missing();
      if (!todo.length) { App.toast(t('cov.none')); return; }
      allBtn.disabled = true;
      let ok = 0; let fail = 0;
      for (const [i, g] of todo.entries()) {
        status.textContent = t('cov.progress', { i: i + 1, n: todo.length, name: g.name });
        try {
          const a = await App.art(g.titleId);
          if (!a.cover) { fail++; continue; }
          await setCover(g, a.cover); ok++;
        } catch (_) { fail++; }
      }
      status.textContent = t('cov.bulkDone', { ok, fail });
      allBtn.disabled = false;
      paint(); updateCounter();
    });

    return h('div', {},
      h('div', { class: 'page-head' }, h('div', {}, h('h2', {}, t('cov.title')), h('p', {}, counter)), h('span', { class: 'grow' }),
        h('div', { class: 'toolbar' }, allBtn, h('button', { class: 'btn', onclick: () => App.maintenance() }, icon('bolt'), t('mnt.title')))),
      h('div', { class: 'callout good' }, icon('info'), h('div', {}, h('p', {}, t('cov.how')))),
      status,
      games.length ? list : h('div', { class: 'empty' }, icon('image'), h('h3', {}, t('cov.empty')), h('p', {}, t('cov.emptySub'))));
  };
})();
