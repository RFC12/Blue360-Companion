'use strict';
/* Trucos: trainers de Aurora (menu de trucos dentro del juego). Lista por juego, instalar y quitar. */
(() => {
  const { api, h, t, call, icon } = App;
  App.trainerIds = null;
  let cache = null;

  /** TitleIDs con trainer (para el filtro y las insignias). Silencioso si no hay Internet. */
  App.loadTrainerIds = async () => {
    try {
      cache = await call(api.trainers.list());
      App.trainerIds = new Set(cache.all.map((r) => r.titleId));
      if (App.state.current === 'games' && document.querySelector('.chip.on')) { /* el filtro se aplica al volver a pintar */ }
    } catch (_) { App.trainerIds = new Set(); }
  };

  const howTo = () => h('ol', { class: 'howto' }, h('li', {}, t('tr.how1')), h('li', {}, t('tr.how2')), h('li', {}, t('tr.how3')));

  async function install(row, after) {
    try {
      App.toast(t('tr.installing', { name: row.title }));
      const r = await call(api.trainers.install(row.titleId));
      App.toast(t('tr.installed', { name: row.title, n: r.files }));
      row.installed = true;
      if (after) after();
    } catch (err) { App.toast(err.message, true); }
  }
  async function remove(row, after) {
    if (!(await App.confirm(t('tr.removeQ', { name: row.title }), t('tr.removeBody'), t('tr.remove'), { danger: true }))) return;
    try { await call(api.trainers.remove(row.titleId)); row.installed = false; App.toast(t('tr.removed')); if (after) after(); } catch (err) { App.toast(err.message, true); }
  }
  const variants = (row) => row.files.filter((f) => f.isTrainer).map((f) => f.variant || t('tr.standard'));

  /** Bloque de trucos para la ficha de un juego. */
  App.trainerBox = (titleId) => {
    const box = h('div', { class: 'tr-box' });
    const tid = String(titleId).toUpperCase();
    const paint = (row) => {
      if (!row) { box.replaceChildren(); return; }
      const vs = variants(row);
      box.replaceChildren(
        h('div', { class: 'tr-head' }, icon('bolt'), h('b', {}, t('tr.available')), h('span', { class: 'muted' }, vs.length > 1 ? t('tr.variants', { list: vs.join(', ') }) : t('tr.byAuthor', { a: row.files[0].author || '—' }))),
        h('div', { class: 'row' },
          ...(row.installed
            ? [h('span', { class: 'pill ok' }, t('tr.isInstalled')), h('button', { class: 'btn ghost', onclick: () => remove(row, () => paint(row)) }, t('tr.remove'))]
            : [h('button', { class: 'btn', onclick: () => install(row, () => paint(row)) }, icon('download'), t('tr.install'))]),
          h('button', { class: 'btn ghost', onclick: (e) => { e.currentTarget.replaceWith(howTo()); } }, t('tr.howBtn'))));
    };
    (async () => {
      if (!cache) await App.loadTrainerIds();
      const row = cache && cache.all.find((r) => r.titleId === tid);
      paint(row);
      // juego en marcha: se mira si Aurora cargo el trainer (si se abrio desde la app, no)
      const st = row ? await call(api.trainers.loaded(tid)).catch(() => null) : null;
      if (st && st.running && box.isConnected) {
        box.append(st.loaded
          ? h('div', { class: 'note' }, icon('check'), h('span', {}, t('tr.loadedNow', { m: st.module })))
          : h('div', { class: 'note warn' }, icon('warn'), h('span', {}, row.installed ? t('tr.notLoaded') : t('tr.notInstalledRun'))));
      }
    })();
    return box;
  };

  /** Vista de trucos (dentro de la tienda). */
  App.trainersPanel = async () => {
    const wrap = h('div', { class: 'tr-panel' });
    wrap.append(App.loading());
    let data;
    try { data = await call(api.trainers.list()); cache = data; App.trainerIds = new Set(data.all.map((r) => r.titleId)); } catch (err) { wrap.replaceChildren(App.errorBox(err)); return wrap; }
    let scope = data.mine.length ? 'mine' : 'all';
    let q = '';
    let filter = 'any';
    const FILTERS = { any: () => true, missing: (r) => !r.installed, installed: (r) => r.installed, update: (r) => r.update };
    const list = h('div', { class: 'tr-list' });
    const paint = () => {
      const rows = (scope === 'mine' ? data.mine : data.all).filter((r) => FILTERS[filter](r) && (!q || `${r.title} ${r.titleId}`.toLowerCase().includes(q)));
      list.replaceChildren(...rows.slice(0, 300).map((r) => h('div', { class: 'tr-row' + (r.installed ? ' on' : '') },
        h('div', { class: 'tr-name' }, h('b', {}, r.title), h('span', { class: 'muted mono' }, `${r.titleId}${variants(r).length > 1 ? ` · ${variants(r).join(', ')}` : ''}`)),
        r.inLibrary ? h('span', { class: 'badge' }, t('tr.inLib')) : null,
        r.update ? h('span', { class: 'pill warn' }, t('tr.update')) : null,
        r.installed
          ? h('button', { class: 'btn ghost', onclick: () => remove(r, paint) }, icon('check'), t('tr.isInstalled'))
          : h('button', { class: 'btn', disabled: !data.ftp, onclick: () => install(r, paint) }, icon('download'), t('tr.install')))));
      if (!rows.length) list.append(h('p', { class: 'muted' }, scope === 'mine' ? t('tr.noneMine') : t('games.noMatch')));
    };
    const seg = h('div', { class: 'seg' }, [['mine', t('tr.mine', { n: data.mine.length })], ['all', t('tr.all', { n: data.total })]].map(([k, l]) => h('button', { class: scope === k ? 'on' : '', onclick: (e) => { scope = k; seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === e.currentTarget)); paint(); } }, l)));
    const search = h('input', { type: 'search', placeholder: t('games.search') });
    search.addEventListener('input', () => { q = search.value.toLowerCase(); paint(); });
    const chips = h('div', { class: 'chips' }, Object.keys(FILTERS).map((k) => h('button', { class: `chip${k === filter ? ' on' : ''}`, onclick: (e) => { filter = k; chips.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === e.currentTarget)); paint(); } }, t(`tr.f.${k}`))));
    // Trucos para todos mis juegos: los que faltan y los que tienen version nueva
    const bulkStatus = h('p', { class: 'muted small', style: 'min-height:18px;margin:6px 0' });
    const bulkBtn = h('button', { class: 'btn primary', disabled: !data.ftp }, icon('download'), t('tr.allBtn'));
    bulkBtn.addEventListener('click', async () => {
      const todo = data.mine.filter((r) => !r.installed || r.update);
      if (!todo.length) { App.toast(t('tr.allNone')); return; }
      if (!(await App.confirm(t('tr.allBtn'), t('tr.allConfirm', { n: todo.length }), t('tr.allYes')))) return;
      bulkBtn.disabled = true;
      const off = api.trainers.onBulk((p) => { if (!p.done) bulkStatus.textContent = t('tr.allProgress', { i: p.i, n: p.n, name: p.title }); });
      try {
        const r = await call(api.trainers.installAll({ titleIds: todo.map((x) => x.titleId) }));
        bulkStatus.textContent = t('tr.allDone', { ok: r.ok.length, fail: r.failed.length });
        for (const row of data.mine) if (r.ok.some((o) => o.titleId === row.titleId)) { row.installed = true; row.update = false; }
        for (const row of data.all) if (r.ok.some((o) => o.titleId === row.titleId)) { row.installed = true; row.update = false; }
        paint();
      } catch (err) { bulkStatus.textContent = err.message; }
      off(); bulkBtn.disabled = !data.ftp;
    });
    paint();
    wrap.replaceChildren(...[
      h('div', { class: 'tr-intro card' },
        h('div', {}, h('h3', {}, t('tr.title')), h('p', { class: 'muted' }, t('tr.intro')), howTo(),
          h('p', { class: 'muted small' }, t('tr.warn')),
          h('p', { class: 'small' }, h('a', { href: '#', onclick: (e) => { e.preventDefault(); api.app.open(data.source); } }, t('tr.source'))))),
      !data.ftp ? h('p', { class: 'note warn' }, t('tr.noFtp')) : null,
      h('div', { class: 'toolbar', style: 'margin:14px 0 6px' }, seg, h('div', { class: 'search' }, icon('search'), search), bulkBtn),
      bulkStatus, chips,
      list].filter(Boolean));
    return wrap;
  };
})();
