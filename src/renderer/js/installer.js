'use strict';
/* Instalar: arrastra juegos, GOD, Title Updates, DLC o .xex; la app dice que es cada cosa y a donde va. */
(() => {
  const { api, h, t, call, icon } = App;
  let units = [];
  let opts = null;

  App.views.install = async (arg) => {
    const s = await call(api.settings.get());
    if (!opts) opts = { drive: 'Hdd1', gamesDir: s.gamesDir || '/Hdd1/Games', folder: '/Hdd1' };
    let drives = [];
    try { drives = (await call(api.ftp.list('/'))).filter((i) => i.isDir && /^(hdd|usb)/i.test(i.name)).map((i) => i.name); } catch (_) { drives = ['Hdd1']; }
    if (!drives.includes(opts.drive)) opts.drive = drives[0] || 'Hdd1';

    const zone = h('div', { class: 'dropzone' });
    const list = h('div', { class: 'units' });
    const barBox = h('div', {});
    const hint = arg && arg.hint ? h('div', { class: 'callout info' }, icon('info'), h('div', {}, t('installer.hint', { tid: arg.hint }))) : null;

    async function add(paths) {
      if (!paths || !paths.length) return;
      zone.classList.add('over');
      try {
        const got = await call(api.content.analyze(paths));
        const known = new Set(units.map((u) => u.local));
        units.push(...got.filter((u) => !known.has(u.local)));
        paint();
      } catch (err) { App.toast(err.message, true); } finally { zone.classList.remove('over'); }
    }
    App.dropTarget = { text: t('installer.dropText'), onDrop: add };
    zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('over'));

    zone.append(
      icon('download', 'big-ico'),
      h('h3', {}, t('installer.dropTitle')),
      h('p', {}, t('installer.dropSub')),
      h('div', { class: 'toolbar', style: 'justify-content:center' },
        h('button', { class: 'btn primary', onclick: async () => add(await call(api.content.pick('files'))) }, icon('pkg'), t('installer.pickFiles')),
        h('button', { class: 'btn', onclick: async () => add(await call(api.content.pick('folder'))) }, icon('folder'), t('installer.pickFolder'))),
      h('div', { class: 'kinds' }, ['GOD', 'XEX', 'Arcade', 'Title Update', 'DLC', t('installer.kHomebrew')].map((k) => h('span', { class: 'pill' }, k))));

    const where = (u) => {
      if (u.type === 'stfs') return `/${opts.drive}/Content/0000000000000000/${u.titleId}/${u.contentType}/${u.local.split(/[\\/]/).pop()}`;
      if (u.type === 'game') return `${opts.gamesDir.replace(/\/$/, '')}/${u.name}`;
      if (u.type === 'unsupported') return '—';
      return `${opts.folder.replace(/\/$/, '')}/${u.name}`;
    };

    function paint() {
      list.textContent = '';
      barBox.textContent = '';
      if (!units.length) return;
      units.forEach((u, i) => {
        const fallback = () => icon(u.type === 'game' || u.kind === 'xex' ? 'xex' : u.type === 'stfs' ? 'pkg' : 'folder');
        const img = (src, onFail) => { const el = h('img', { src, alt: '' }); el.addEventListener('error', onFail); return el; };
        const ico = h('div', { class: 'ico' }, fallback());
        const fromArt = () => { if (u.titleId) App.art(u.titleId).then((a) => { if (a.icon) ico.replaceChildren(img(a.icon, () => ico.replaceChildren(fallback()))); }); };
        if (u.icon) ico.replaceChildren(img(u.icon, () => { ico.replaceChildren(fallback()); fromArt(); })); else fromArt();
        list.append(h('div', { class: 'card unit', style: `animation-delay:${i * 40}ms` },
          ico,
          h('div', {},
            h('h4', {}, u.name, h('span', { class: `badge ${u.kind}` }, u.kindName || App.kindLabel(u.kind)), u.titleId ? h('span', { class: 'mono muted' }, u.titleId) : null),
            h('div', { class: 'muted', style: 'font-size:12.5px' }, `${App.size(u.size)}  ·  ${u.local}`),
            h('div', { class: 'dest' }, '→ ', where(u)),
            u.warning ? h('div', { class: 'warn' }, u.warning) : null),
          h('button', { class: 'icon-btn', 'aria-label': t('common.remove'), onclick: () => { units.splice(i, 1); paint(); } }, icon('close'))));
      });
      const total = units.filter((u) => u.type !== 'unsupported').reduce((a, u) => a + u.size, 0);
      const driveSel = h('select', { 'aria-label': t('installer.drive') }, drives.map((d) => h('option', { value: d, selected: d === opts.drive }, d)));
      driveSel.addEventListener('change', () => { opts.drive = driveSel.value; opts.gamesDir = opts.gamesDir.replace(/^\/[^/]+/, `/${opts.drive}`); opts.folder = `/${opts.drive}`; paint(); });
      const gamesIn = h('input', { value: opts.gamesDir, style: 'width:220px', spellcheck: 'false', 'aria-label': t('installer.gamesDir') });
      gamesIn.addEventListener('change', () => { opts.gamesDir = gamesIn.value.trim() || '/Hdd1/Games'; call(api.settings.set('gamesDir', opts.gamesDir)); paint(); });
      const goBtn = h('button', { class: 'btn primary big', disabled: !total }, icon('upload'), t('installer.go', { size: App.size(total) }));
      goBtn.addEventListener('click', async () => {
        goBtn.disabled = true;
        try {
          const r = await call(api.content.install({ units: units.filter((u) => u.type !== 'unsupported'), opts }));
          App.toast(t('installer.done', { n: r.files, size: App.size(r.bytes) }));
          units = [];
          paint();
          list.append(h('div', { class: 'callout good' }, icon('ok'), h('div', {}, h('b', {}, t('installer.doneTitle')),
            h('p', {}, t('installer.doneSub')), r.destinations.map((d) => h('div', { class: 'mono muted' }, d)),
            h('div', { class: 'toolbar', style: 'margin-top:10px' }, h('button', { class: 'btn', onclick: () => App.go('games', { scan: true }) }, icon('refresh'), t('installer.rescan'))))));
        } catch (err) {
          if (!/cancelad/i.test(err.message)) App.toast(err.message, true);
          goBtn.disabled = false;
        }
      });
      barBox.append(h('div', { class: 'install-bar' },
        h('label', { class: 'check' }, t('installer.drive'), driveSel),
        h('label', { class: 'check' }, t('installer.gamesDir'), gamesIn),
        h('button', { class: 'btn ghost', onclick: () => { units = []; paint(); } }, t('installer.clear')),
        goBtn));
    }
    paint();
    if (arg && arg.paths) setTimeout(() => add(arg.paths), 30);

    return h('div', {},
      App.pageHead(t('installer.title'), t('installer.sub')),
      hint, zone, list, barBox,
      h('p', { class: 'muted', style: 'font-size:12.5px;margin-top:18px' }, t('installer.legal')));
  };
})();
