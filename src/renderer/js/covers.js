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
    if (a.frame) drawFrame(g, A, a.frameImgs || {});
    return c;
  }
  /**
   * Marco estilo Xbox 360: franja verde arriba de la portada y bloque verde arriba del lomo. Tapa la cabecera de otras
   * consolas (p. ej. la de PlayStation 2). Lo dibuja la app (sin logos de Microsoft); si el usuario guardó sus propias
   * imágenes de franja y de lomo, se usan esas.
   */
  function drawFrame(g, A, imgs) {
    const fx = A.spineX + A.spineW; const fw = A.width - fx;
    const bh = Math.round(A.height * 0.095);
    if (imgs.banner) g.drawImage(imgs.banner, fx, 0, fw, bh);
    else {
      const gr = g.createLinearGradient(0, 0, 0, bh);
      gr.addColorStop(0, '#f4f4f4'); gr.addColorStop(0.55, '#dcdcdc'); gr.addColorStop(1, '#b9b9b9');
      g.fillStyle = gr; g.fillRect(fx, 0, fw, bh);
      g.fillStyle = '#5dc21e'; g.fillRect(fx, bh - 4, fw, 4);
      // orbe verde y texto
      const cy = bh / 2 - 1; const r = bh * 0.3;
      const og = g.createRadialGradient(fx + 22 + r * 0.6, cy - r * 0.4, r * 0.1, fx + 22 + r, cy, r * 1.2);
      og.addColorStop(0, '#d8ff9a'); og.addColorStop(0.5, '#6ccf22'); og.addColorStop(1, '#2f7d0b');
      g.fillStyle = og; g.beginPath(); g.arc(fx + 22 + r, cy, r, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#4a4a4a'; g.font = `600 ${Math.round(bh * 0.44)}px "Segoe UI", Arial, sans-serif`; g.textBaseline = 'middle';
      g.fillText('XBOX 360', fx + 30 + r * 2, cy + 1);
    }
    const sh = Math.round(A.height * 0.27);
    if (imgs.spine) g.drawImage(imgs.spine, A.spineX, 0, A.spineW, sh);
    else {
      const sg = g.createLinearGradient(A.spineX, 0, A.spineX + A.spineW, 0);
      sg.addColorStop(0, '#2f7d0b'); sg.addColorStop(0.5, '#6ccf22'); sg.addColorStop(1, '#2f7d0b');
      g.fillStyle = sg; g.fillRect(A.spineX, 0, A.spineW, sh);
      g.save(); g.translate(A.spineX + A.spineW / 2, sh / 2); g.rotate(Math.PI / 2);
      g.fillStyle = '#fff'; g.font = `700 ${Math.round(A.spineW * 0.42)}px "Segoe UI", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('XBOX 360', 0, 1); g.restore();
    }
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
    a.frame = frameStore.get('on') === '1';
    a.frameImgs = await frameImages();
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
        const frameCb = h('input', { type: 'checkbox', checked: a.frame });
        frameCb.addEventListener('change', async () => { a.frame = frameCb.checked; frameStore.set('on', a.frame ? '1' : ''); paint(); });
        const pickFrame = (k) => async () => {
          const src2 = await pickFile();
          if (!src2) return;
          frameStore.set(k, src2); a.frameImgs = await frameImages(); a.frame = true; frameCb.checked = true; paint();
        };
        const frameRow = h('div', { class: 'fit-frame' },
          h('label', { class: 'check' }, frameCb, h('span', {}, h('b', {}, t('fit.frame')), h('small', { class: 'muted' }, t('fit.frameSub')))),
          h('div', { class: 'toolbar' },
            h('button', { class: 'btn ghost small', onclick: pickFrame('banner') }, icon('image'), t('fit.frameBanner')),
            h('button', { class: 'btn ghost small', onclick: pickFrame('spine') }, icon('image'), t('fit.frameSpine')),
            h('button', { class: 'btn ghost small', onclick: async () => { frameStore.set('banner', null); frameStore.set('spine', null); a.frameImgs = {}; paint(); } }, icon('refresh'), t('fit.frameDefault'))));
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
        grid.replaceChildren(...list.map((v) => {
          const box = h('button', { class: 'var-item', 'aria-label': `${t('cov.variant')} ${v.id}` }, h('div', { class: 'var-img' }, App.loading()),
            h('span', { class: 'small' }, v.official ? t('cov.official') : (v.user || t('cov.community'))));
          call(api.art.variant({ id: v.id, size: 'small' })).then((src) => box.firstChild.replaceChildren(h('img', { src, alt: '' }))).catch(() => box.firstChild.replaceChildren(icon('image')));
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
      return h('div', { class: 'var-sheet' }, h('h2', {}, t('cov.variantsTitle', { name })), h('p', { class: 'muted' }, t('cov.variantsSub')),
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
