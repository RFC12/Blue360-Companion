'use strict';
/* Tienda: temas de Aurora, scripts, filtros y homebrew desde la base de datos del repositorio. */
(() => {
  const { api, h, t, call, icon } = App;
  let cat = null;
  let filter = 'all';
  let query = '';
  // Colores de acento de Catppuccin para las muestras (paleta Mocha publicada por el proyecto)
  const SWATCH = { Rosewater: '#f5e0dc', Flamingo: '#f2cdcd', Pink: '#f5c2e7', Mauve: '#cba6f7', Red: '#f38ba8', Maroon: '#eba0ac', Peach: '#fab387', Yellow: '#f9e2af', Green: '#a6e3a1', Teal: '#94e2d5', Sky: '#89dceb', Sapphire: '#74c7ec', Blue: '#89b4fa', Lavender: '#b4befe', Gray: '#9399b2' };

  function itemCard(it, i) {
    const vars = {};
    const controls = [];
    for (const [key, v] of Object.entries(it.variants || {})) {
      vars[key] = v.default || v.options[0];
      if (key === 'color' && v.options.every((o) => SWATCH[o])) {
        const sw = h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': v.label });
        v.options.forEach((o) => sw.append(h('button', { class: 'swatch' + (o === vars[key] ? ' on' : ''), style: `background:${SWATCH[o]}`, title: o, 'aria-label': o,
          onclick: (e) => { vars[key] = o; sw.querySelectorAll('.swatch').forEach((b) => b.classList.toggle('on', b === e.currentTarget)); } })));
        controls.push(sw);
      } else {
        const sel = h('select', { 'aria-label': v.label }, v.options.map((o) => h('option', { value: o, selected: o === vars[key] }, o)));
        sel.addEventListener('change', () => { vars[key] = sel.value; });
        controls.push(h('label', { class: 'check' }, v.label, sel));
      }
    }
    const isLink = !it.install || it.install.type === 'link';
    const btn = h('button', { class: isLink ? 'btn' : 'btn primary' }, icon(isLink ? 'link' : 'download'), isLink ? t('store.open') : t('store.install'));
    btn.addEventListener('click', async () => {
      if (isLink) { api.app.open(it.homepage); return; }
      btn.disabled = true;
      try {
        const r = await call(api.catalog.install({ item: it, vars }));
        App.toast(t('store.installed', { name: it.name, dest: r.dest }));
        if (it.after) App.sheet((close) => h('div', {}, h('h3', {}, t('store.installedTitle', { name: it.name })), h('p', { class: 'mono muted' }, r.dest), h('p', {}, it.after),
          h('div', { class: 'dialog-actions' }, h('button', { class: 'btn ghost', onclick: () => { close(); App.go('files', { path: r.dest }); } }, icon('folder'), t('store.showFiles')), h('button', { class: 'btn primary', onclick: close }, t('common.ok')))));
      } catch (err) {
        if (!/cancelad/i.test(err.message)) App.toast(err.message, true);
      } finally { btn.disabled = false; }
    });
    // Imagen: vista previa oficial, icono del script o arte generado por categoria
    const CAT_ICON = { skin: 'palette', script: 'bolt', filter: 'list', homebrew: 'pad', tool: 'gear' };
    const art = h('div', { class: `item-art cat-${it.category}` + (it.imageFit === 'icon' ? ' fit-icon' : '') },
      icon(CAT_ICON[it.category] || 'store', 'art-glyph'), h('span', { class: 'art-name' }, it.name));
    const setImg = (url) => {
      if (!url) return;
      const img = h('img', { src: url, alt: '', loading: 'lazy', draggable: 'false' });
      img.addEventListener('load', () => art.classList.add('has-img'));
      img.addEventListener('error', () => img.remove());
      art.querySelectorAll('img').forEach((x) => x.remove());
      art.prepend(img);
    };
    const imgFor = () => (it.imageVariant && it.imageVariant.map[vars[it.imageVariant.key]]) || it.image;
    setImg(imgFor());
    if (it.imageVariant) {
      controls.forEach((c) => c.addEventListener('change', () => setImg(imgFor())));
    }
    const card = h('div', { class: 'card item', style: `animation-delay:${Math.min(i, 20) * 30}ms` },
      art,
      h('div', { class: 'row' }, h('span', { class: 'badge' }, cat.categories[it.category] || it.category), it.license ? h('span', { class: 'muted', style: 'font-size:12px' }, it.license) : null),
      h('h3', {}, it.name),
      h('div', { class: 'by' }, t('store.by', { author: it.author })),
      h('p', {}, it.description),
      controls.length ? h('div', { class: 'row' }, controls) : null,
      h('div', { class: 'row' }, btn, h('button', { class: 'btn ghost', onclick: () => api.app.open(it.homepage) }, icon('link'), t('store.page'))));
    App.tilt(card, art, 6);
    return card;
  }

  let section = 'catalog';
  App.views.store = async (arg = {}) => {
    App.dropTarget = null;
    if (arg && arg.section) section = arg.section;
    const tabs = h('div', { class: 'subpivot' }, [['catalog', t('store.tabCatalog')], ['cheats', t('store.tabCheats')]].map(([k, l]) => h('button', { class: section === k ? 'on' : '', onclick: () => App.go('store', { section: k }) }, l)));
    if (section === 'cheats') return h('div', {}, App.pageHead(t('store.title'), t('tr.sub')), tabs, await App.trainersPanel());
    if (!cat) cat = await call(api.catalog.load());
    const grid = h('div', { class: 'store-grid' });
    const paint = () => {
      const q = query.toLowerCase();
      const list = cat.items.filter((i) => (filter === 'all' || i.category === filter) && (!q || `${i.name} ${i.description} ${i.author}`.toLowerCase().includes(q)));
      grid.replaceChildren(...list.map(itemCard));
      if (!list.length) grid.replaceChildren(h('div', { class: 'empty' }, icon('search'), h('p', {}, t('games.noMatch'))));
    };
    const chips = h('div', { class: 'chips' },
      [['all', t('store.all')], ...Object.entries(cat.categories)].map(([k, label]) => h('button', { class: 'chip' + (filter === k ? ' on' : ''),
        onclick: (e) => { filter = k; chips.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === e.currentTarget)); paint(); } }, label)));
    const search = h('input', { type: 'search', placeholder: t('store.search'), value: query });
    search.addEventListener('input', () => { query = search.value; paint(); });
    paint();
    return h('div', {},
      App.pageHead(t('store.title'), t('store.sub', { n: cat.items.length, src: cat.source === 'github' ? 'GitHub' : t('store.local') }),
        h('div', { class: 'search' }, icon('search'), search),
        h('button', { class: 'btn ghost', onclick: async () => { cat = null; App.go('store'); } }, icon('refresh'), t('store.reload'))),
      tabs,
      h('div', { class: 'toolbar', style: 'margin-bottom:16px' }, chips),
      grid,
      h('p', { class: 'muted', style: 'font-size:12.5px;margin-top:20px' }, t('store.note')));
  };
})();
