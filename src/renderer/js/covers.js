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
  /** Imagen elegida por el usuario -> JPEG (como mucho 1400 px) para la app. */
  async function normalizeImage(src) {
    const img = await loadImage(src);
    const k = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return { dataUrl: c.toDataURL('image/jpeg', 0.9), width: img.naturalWidth, height: img.naturalHeight };
  }

  /**
   * Elegir caratula: las variantes de XboxUnity del juego (oficiales primero), un buscador por nombre (para homebrew,
   * juegos sin caratula o con otro TitleID) y una imagen propia. Devuelve { cover } ya guardada en la app, o null.
   */
  App.pickCoverVariant = (titleId, name) => new Promise((resolve) => {
    let done = false;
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
        lock(true); own.disabled = true; status.textContent = t('cov.saving');
        try {
          const n = await normalizeImage(src);
          await call(api.art.setCustom({ titleId, dataUrl: n.dataUrl }));
          App.setArtCover(titleId, n.dataUrl);
          finish({ cover: n.dataUrl, custom: true, width: n.width, height: n.height }); close();
        } catch (err) { status.textContent = err.message; lock(false); own.disabled = false; }
      });
      showVariants(titleId, name);
      return h('div', { class: 'var-sheet' }, h('h2', {}, t('cov.variantsTitle', { name })), h('p', { class: 'muted' }, t('cov.variantsSub')),
        h('div', { class: 'toolbar var-search' }, h('div', { class: 'search' }, icon('search'), q), h('button', { class: 'btn', onclick: doSearch }, t('cov.search')), own),
        results, titleLine, grid, status,
        h('details', { class: 'var-tips' }, h('summary', {}, t('cov.tipsTitle')), h('ul', {}, ...['cov.tip1', 'cov.tip2', 'cov.tip3', 'cov.tip4'].map((k) => h('li', {}, t(k))))),
        h('div', { class: 'dialog-actions' }, h('button', { class: 'btn ghost', onclick: close }, t('common.cancel'))));
    }, { onClose: () => finish(null) });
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
