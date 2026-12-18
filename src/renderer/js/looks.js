'use strict';
/*
 * Consola > Avisos y Consola > Layouts.
 *  - Avisos: disenos de los avisos de la tele (plugins de DashLaunch incluidos en la app). Cada uno se ve antes de
 *    ponerlo: colores, imagen de fondo, logo y sonido sacados del propio plugin. Se pone con un toque (copia el
 *    plugin, cambia launch.ini con copia de seguridad) y la consola se reinicia para cargarlo.
 *  - Layouts: formas de colocar las portadas en Aurora (archivos .cfljson de la comunidad), para copiarlos a Aurora.
 */
(() => {
  const { api, h, t, call, icon } = App;

  /** Aviso de ejemplo con el aspecto de ese diseno (aproximado: la consola dibuja la escena real). */
  function mockToast(skin, { text, sub } = {}) {
    const accent = skin && skin.accent ? skin.accent : '#5dc21e';
    const box = h('div', { class: 'ntoast' + (skin && skin.images && skin.images.background ? ' has-bg' : '') });
    box.style.setProperty('--acc', accent);
    if (skin && skin.colors && skin.colors[1]) box.style.setProperty('--acc2', skin.colors[1]);
    if (skin && skin.images && skin.images.background) box.style.setProperty('--bgimg', `url("data:image/png;base64,${skin.images.background}")`);
    const logoSrc = skin && skin.images ? skin.images.logo || skin.images.icon : null;
    const logo = h('div', { class: 'ntoast-logo' }, logoSrc ? h('img', { src: `data:image/png;base64,${logoSrc}`, alt: '' }) : h('span', { class: 'ntoast-orb' }));
    box.append(logo, h('div', { class: 'ntoast-text' }, h('b', {}, text || t('np.sample')), h('small', {}, sub || '100G · 360 Companion')));
    if (skin && skin.images && skin.images.icon && skin.images.logo) box.append(h('img', { class: 'ntoast-icon', src: `data:image/png;base64,${skin.images.icon}`, alt: '' }));
    return box;
  }
  App.notifyMock = mockToast;

  App.notifyView = async () => {
    const root = h('div', { class: 'looks' }, App.loading());
    let data;
    try { data = await call(api.looks.notify()); } catch (err) { return App.errorBox(err); }
    const stage = h('div', { class: 'ntv' }, h('div', { class: 'ntv-screen' }));
    let audio = null;
    const sound = (skin) => {
      if (audio) { audio.pause(); audio = null; }
      if (skin && skin.sound && skin.sound.kind === 'wav' && skin.sound.data) { audio = new Audio(`data:audio/wav;base64,${skin.sound.data}`); audio.volume = 0.6; audio.play().catch(() => {}); }
    };
    // la escena completa: entra (el logo primero, despues la franja y el texto), se queda y sale, como en la tele
    const animate = (scr, skin, pos = 'bottom-center') => {
      const toast = mockToast(skin);
      scr.dataset.pos = pos;
      scr.replaceChildren(toast);
      void toast.offsetWidth;
      toast.classList.add('seq');
      sound(skin);
    };
    const play = (skin) => {
      animate(stage.firstChild, skin);
      // en el telefono la tele de arriba puede quedar fuera de la vista: se abre en grande
      if (window.innerWidth < 900) bigPreview(skin);
    };
    function bigPreview(skin) {
      let pos = 'bottom-center';
      App.sheet((close) => {
        const scr = h('div', { class: 'ntv-screen big' });
        const tv = h('div', { class: 'ntv' }, scr);
        const posSel = h('div', { class: 'chips' }, ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right'].map((k) =>
          h('button', { class: 'chip' + (k === pos ? ' on' : ''), onclick: (e) => { pos = k; posSel.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === e.currentTarget)); animate(scr, skin, pos); } }, t(`np.${k}`))));
        setTimeout(() => animate(scr, skin, pos), 120);
        return h('div', { class: 'nsk-big' }, h('h2', {}, skin.name), h('p', { class: 'muted small' }, t('nsk.by', { who: skin.credit || '—' })), tv,
          h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: () => animate(scr, skin, pos) }, icon('refresh'), t('nsk.replay')),
            h('button', { class: 'btn ghost', onclick: close }, t('common.close'))),
          h('p', { class: 'muted small' }, t('nsk.posHint')), posSel, h('p', { class: 'muted small' }, t('nsk.note')));
      }, { onClose: () => { if (audio) { audio.pause(); audio = null; } } });
    }
    const apply = async (skin) => {
      if (!(await App.needXbdm())) return;
      const ok = await App.confirm(skin ? t('nsk.applyQ', { name: skin.name }) : t('nsk.removeQ'), t('nsk.applyBody'), skin ? t('nsk.applyBtn') : t('nsk.removeBtn'));
      if (!ok) return;
      try {
        await call(api.looks.applyNotify({ file: skin ? skin.file : null }));
        App.toast(t('cons.rebooting'));
        await call(api.consola.reboot({ cold: true }));
        App.awaitReboot();
      } catch (err) { App.toast(err.message, true); }
    };
    const cards = data.list.map((s) => {
      const on = data.active && data.active.toLowerCase() === s.file.toLowerCase();
      const swatches = h('div', { class: 'nsk-sw' }, (s.colors || []).slice(0, 5).map((c) => h('i', { style: `background:${c}`, title: c })));
      const tags = h('div', { class: 'nsk-tags' },
        s.images && s.images.background ? h('span', { class: 'chip-g' }, t('nsk.tBg')) : null,
        s.images && (s.images.logo || s.images.icon) ? h('span', { class: 'chip-g' }, t('nsk.tLogo')) : null,
        s.sound ? h('span', { class: 'chip-g' }, s.sound.kind === 'wav' ? t('nsk.tSoundPlay') : t('nsk.tSound')) : null,
        !s.scene ? h('span', { class: 'chip-g' }, t('nsk.tCode')) : null);
      return h('article', { class: 'nsk-card' + (on ? ' on' : '') },
        h('button', { class: 'nsk-prev', onclick: () => play(s), 'aria-label': t('nsk.preview', { name: s.name }) }, mockToast(s)),
        h('div', { class: 'nsk-body' },
          h('div', { class: 'nsk-title' }, h('b', {}, s.name), on ? h('span', { class: 'badge god' }, t('nsk.active')) : null),
          h('span', { class: 'muted small' }, t('nsk.by', { who: s.credit || '—' })),
          swatches, tags,
          h('div', { class: 'nsk-btns' },
            h('button', { class: 'btn small', onclick: () => play(s) }, icon('play'), t('nsk.see')),
            on ? h('button', { class: 'btn small ghost', onclick: () => apply(null) }, icon('close'), t('nsk.removeBtn'))
              : h('button', { class: 'btn primary small', onclick: () => apply(s) }, icon('tv'), t('nsk.applyBtn')))));
    });
    root.replaceChildren(
      h('section', { class: 'card' },
        h('h3', {}, t('nsk.title')),
        h('p', { class: 'muted' }, t('nsk.sub')),
        stage,
        h('p', { class: 'muted small' }, data.active ? t('nsk.now', { name: (data.list.find((x) => x.file.toLowerCase() === data.active.toLowerCase()) || { name: data.active }).name, slot: data.slot }) : t('nsk.none'))),
      h('div', { class: 'nsk-grid' }, cards),
      h('div', { class: 'toolbar' }, h('button', { class: 'btn', onclick: importNotify }, icon('plus'), t('nsk.import'))),
      h('p', { class: 'muted small' }, t('nsk.importHint')),
      h('p', { class: 'muted small' }, t('nsk.note')));
    async function importNotify() {
      try {
        const f = await App.pickFileB64('.xex');
        if (!f) return;
        const r = await call(api.looks.importPack({ kind: 'avisos', ...f }));
        App.toast(t('nsk.imported', { n: r.added }));
        App.go('consola', 'avisos');
      } catch (err) { if (!/cancel/i.test(err.message)) App.toast(err.message, true); }
    }
    const first = data.list.find((x) => data.active && x.file.toLowerCase() === data.active.toLowerCase()) || data.list[0];
    if (first) setTimeout(() => play(first), 200);
    return root;
  };

  App.layoutsView = async () => {
    let data;
    try { data = await call(api.looks.layouts()); } catch (err) { return App.errorBox(err); }
    const by = new Map();
    for (const l of data.pack) { const k = l.author || '—'; if (!by.has(k)) by.set(k, []); by.get(k).push(l); }
    const missing = data.pack.filter((l) => !l.installed);
    const status = h('p', { class: 'muted small' }, t('lay.count', { n: data.pack.length, i: data.pack.length - missing.length }));
    const install = async (files, btn) => {
      btn.disabled = true;
      const off = api.looks.onLayouts((p) => { btn.textContent = t('lay.copying', { d: p.done, n: p.total }); });
      try {
        const r = await call(api.looks.installLayouts({ files }));
        App.toast(t('lay.done', { n: r.done }));
        App.go('consola', 'layouts');
      } catch (err) { App.toast(err.message, true); btn.disabled = false; } finally { off(); }
    };
    const allBtn = h('button', { class: 'btn primary', disabled: !missing.length }, icon('download'), missing.length ? t('lay.installAll', { n: missing.length }) : t('lay.allIn'));
    allBtn.onclick = () => install(missing.map((l) => l.file), allBtn);
    const groups = [...by.entries()].sort((a, b) => b[1].length - a[1].length).map(([author, list]) =>
      h('section', { class: 'lay-group' },
        h('h4', {}, author, h('span', { class: 'muted small' }, ` · ${list.length}`)),
        h('div', { class: 'lay-grid' }, list.map((l) => {
          const b = h('button', { class: 'btn small' + (l.installed ? ' ghost' : ''), disabled: l.installed }, l.installed ? icon('check') : icon('download'), l.installed ? t('lay.in') : t('lay.copy'));
          b.onclick = () => install([l.file], b);
          return h('div', { class: 'lay-item' + (l.installed ? ' on' : '') }, h('div', { class: 'lay-ico' }, icon('flow')), h('div', { class: 'lay-txt' }, h('b', {}, l.name), h('small', { class: 'muted' }, l.rows > 1 ? t('lay.rows', { n: l.rows }) : t('lay.row'))), b);
        }))));
    return h('div', { class: 'looks' },
      h('section', { class: 'card' }, h('h3', {}, t('lay.title')), h('p', { class: 'muted' }, t('lay.sub')),
        h('div', { class: 'toolbar' }, allBtn, h('button', { class: 'btn', onclick: importLayout }, icon('plus'), t('lay.import'))), status),
      ...groups,
      h('p', { class: 'muted small' }, t('lay.how')),
      h('div', { class: 'callout' }, icon('info'), h('div', {}, h('b', {}, t('lay.pickT')), h('p', { class: 'small' }, t('lay.pickBody')),
        h('div', { class: 'toolbar' }, h('button', { class: 'btn', onclick: () => App.restartAurora && App.restartAurora() }, icon('refresh'), t('home4.restartAurora'))))));
    async function importLayout() {
      try {
        const f = await App.pickFileB64('.cfljson,.json');
        if (!f) return;
        await call(api.looks.importPack({ kind: 'layouts', ...f }));
        App.toast(t('lay.imported'));
        App.go('consola', 'layouts');
      } catch (err) { App.toast(err.message, true); }
    }
  };
})();
