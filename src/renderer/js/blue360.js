'use strict';
/* Blue360: estado, plugins con mapa de memoria, instalacion del plugin, registros y respaldos. */
(() => {
  const { api, h, t, call, icon } = App;
  const sub = {};

  /* ---------- Plugins y mapa de memoria ---------- */
  function memoryMap(plugins, overlaps) {
    const items = plugins.filter((p) => p.base !== undefined && p.base !== null && p.end);
    const GAP = 0x00400000; // mas de 4 MB de separacion = otra franja (si no, los bloques salen diminutos)
    const sorted = [...items].sort((a, b) => a.base - b.base);
    const lanes = [];
    for (const p of sorted) {
      const last = lanes[lanes.length - 1];
      if (last && p.base - last.end < GAP) { last.items.push(p); last.end = Math.max(last.end, p.end); }
      else lanes.push({ start: p.base, end: p.end, items: [p] });
    }
    const name = (p) => p.path.split(/[\\/]/).pop();
    const box = h('div', { class: 'memmap' },
      h('div', { class: 'memmap-head' }, h('div', {}, h('h3', {}, t('plugins.map')), h('p', {}, t('plugins.mapSub'))),
        h('p', {}, overlaps.length === 1 ? t('plugins.clash1') : overlaps.length ? t('plugins.clashes', { n: overlaps.length }) : t('plugins.noClash'))));
    for (const lane of lanes) {
      const G = 0x10000; // las marcas caen en limites de 64 KB
      const pad = Math.max(G, Math.round((lane.end - lane.start) * 0.06));
      const from = Math.max(0, Math.floor((lane.start - pad) / G) * G);
      const to = Math.ceil((lane.end + pad) / G) * G;
      const pct = (a) => ((a - from) / (to - from)) * 100;
      const track = h('div', { class: 'lane-track' });
      for (const p of lane.items) {
        track.append(h('div', {
          class: 'block' + (p.isBlue360 ? ' b360' : '') + (p.enabled ? '' : ' off'),
          style: `left:${pct(p.base)}%;width:${Math.max(0.6, pct(p.end) - pct(p.base))}%`,
          title: `${p.path}\n${App.hex(p.base)} – ${App.hex(p.end)} (${App.size(p.imageSize)})`,
        }, name(p)));
      }
      for (const o of overlaps) {
        if (o.from >= from && o.to <= to) track.append(h('div', { class: 'clash', style: `left:${pct(o.from)}%;width:${Math.max(0.6, pct(o.to) - pct(o.from))}%` }));
      }
      const ticks = h('div', { class: 'lane-ticks' }, [0, 0.25, 0.5, 0.75, 1].map((f) => h('span', {}, App.hex(Math.round((from + (to - from) * f) / 0x1000) * 0x1000))));
      box.append(h('div', { class: 'lane' }, h('div', { class: 'lane-label' }, h('span', {}, `${App.hex(lane.start)} – ${App.hex(lane.end)}`), h('span', {}, App.size(lane.end - lane.start))), track, ticks));
    }
    box.append(h('div', { class: 'memmap-legend' },
      h('span', {}, h('i', { class: 'sw b360' }), t('plugins.legendB360')),
      h('span', {}, h('i', { class: 'sw' }), t('plugins.legendOther')),
      h('span', {}, h('i', { class: 'sw off' }), t('plugins.legendOff')),
      h('span', {}, h('i', { class: 'sw sw-clash' }), t('plugins.legendClash'))));
    return box;
  }

  sub.plugins = async () => {
    const r = await call(api.plugins.inspect());
    if (!r.activeIni) {
      return h('div', {}, App.pageHead(t('plugins.title')), h('div', { class: 'empty' }, icon('doc'), h('h3', {}, t('plugins.noIni')), h('p', {}, t('plugins.noIniSub')),
        h('button', { class: 'btn primary', onclick: () => App.go('blue360', 'install') }, t('home.install'))));
    }
    const byLine = new Map(r.plugins.map((p) => [p.line, p]));
    const clashOf = (p) => r.overlaps.filter((o) => o.a === p.line || o.b === p.line).map((o) => byLine.get(o.a === p.line ? o.b : o.a));
    const rows = r.plugins.map((p) => {
      const clashes = clashOf(p);
      const sw = h('input', { type: 'checkbox', checked: p.enabled, 'aria-label': p.path });
      sw.addEventListener('change', async () => {
        const enabled = sw.checked;
        if (!enabled && !(await App.confirm(t('plugins.confirmOff', { file: p.path }), t('plugins.confirmOffBody'), t('plugins.yesOff')))) { sw.checked = true; return; }
        try {
          await call(api.plugins.toggle({ iniPath: r.activeIni, line: p.line, enabled }));
          App.toast(t(enabled ? 'plugins.toggleOn' : 'plugins.toggleOff'));
          App.go('blue360', 'plugins');
        } catch (err) { sw.checked = !enabled; App.toast(err.message, true); }
      });
      const notes = [];
      if (p.error) notes.push(h('div', { class: 'note bad' }, p.exists === false ? t('plugins.missing') : p.error));
      if (p.isConflict) notes.push(h('div', { class: 'note bad' }, t('plugins.conflict')));
      for (const c of clashes) notes.push(h('div', { class: 'note bad' }, t('plugins.clashWith', { other: c.path })));
      return h('tr', { class: clashes.length ? 'clashing' : '' },
        h('td', { class: 'slot' }, `plugin${p.slot}`),
        h('td', {}, h('div', { class: 'mono' }, p.path), notes),
        h('td', { class: 'mono' }, p.base !== undefined && p.base !== null ? `${App.hex(p.base)} – ${App.hex(p.end)}` : '—', p.imageSize ? h('div', { class: 'note' }, App.size(p.imageSize)) : null),
        h('td', {}, h('label', { class: 'switch' }, sw, h('span'))));
    });
    return h('div', {},
      App.pageHead(t('plugins.title'), t('plugins.sub', { ini: r.activeIni })),
      memoryMap(r.plugins, r.overlaps),
      h('table', { class: 'table' },
        h('thead', {}, h('tr', {}, h('th', {}, t('plugins.colSlot')), h('th', {}, t('plugins.colFile')), h('th', {}, t('plugins.colMem')), h('th', {}, t('plugins.colOn')))),
        h('tbody', {}, rows)));
  };

  /* ---------- Instalar ---------- */
  const STEPS = ['download', 'backup', 'plugin', 'app', 'launchini', 'verify'];
  sub.install = async () => {
    const root = h('div', {}, App.pageHead(t('install.title'), t('install.sub')));
    root.append(h('div', { class: 'callout info' }, icon('warn'), h('div', {}, t('install.warnXsdk'))));
    const grid = h('div', { class: 'sources' }, App.loading());
    root.append(grid);
    let choice = null;
    const goBtn = h('button', { class: 'btn primary big', disabled: true }, t('install.go'));
    const stepsEl = h('ol', { class: 'steps', hidden: true });
    root.append(stepsEl, goBtn);

    function select(c, card) {
      choice = c;
      grid.querySelectorAll('.source').forEach((x) => x.classList.toggle('selected', x === card));
      goBtn.disabled = false;
      goBtn.textContent = t('install.goSelected', { name: c.label });
    }

    let releases = [];
    try { releases = await call(api.releases.list()); } catch (err) { grid.replaceChildren(App.errorBox(new Error(t('install.offline', { err: err.message })))); }
    grid.textContent = '';
    for (const r of releases) {
      const label = t(r.id === 'oficial' ? 'install.official' : 'install.ultimate');
      const card = h('button', { class: 'source', type: 'button', disabled: !r.available },
        h('h3', {}, label),
        h('div', { class: 'ver' }, r.available ? `${r.tag}${r.prerelease ? ` · ${t('install.pre')}` : ''}` : r.repo),
        h('p', {}, r.available ? (r.plugin && r.plugin.size ? `${r.repo} · ${App.size(r.plugin.size + (r.app && r.app.size ? r.app.size : 0))}` : r.repo) : (r.error || t('install.noRelease'))),
        h('p', {}, r.note));
      if (r.available) card.addEventListener('click', () => select({ kind: 'release', release: r, label: `${label} ${r.tag}` }, card));
      grid.append(card);
    }
    const ownInfo = h('p', {}, t('install.ownSub'));
    const own = h('button', { class: 'source', type: 'button' }, h('h3', {}, t('install.own')), h('div', { class: 'ver' }, 'bt360.xex · default.xex'), ownInfo);
    own.addEventListener('click', async () => {
      try {
        const f = await call(api.install.pickFiles());
        if (!f) return;
        ownInfo.textContent = `${f.plugin.path.split(/[\\/]/).pop()} ${App.size(f.plugin.size)} @ ${App.hex(f.plugin.base)}` + (f.app ? ` · default.xex ${App.size(f.app.size)}` : '');
        select({ kind: 'files', files: f, label: t('install.own') }, own);
      } catch (err) { App.toast(err.message, true); }
    });
    if (!App.isAndroid) grid.append(own);

    goBtn.addEventListener('click', async () => {
      if (!choice) return;
      goBtn.disabled = true;
      stepsEl.hidden = false;
      stepsEl.textContent = '';
      const items = {};
      const used = STEPS.filter((s) => s !== 'download' || choice.kind === 'release').filter((s) => s !== 'app' || (choice.kind === 'release' ? choice.release.app : choice.files.app));
      used.forEach((s, i) => {
        const bar = s === 'download' ? h('div', { class: 'bar' }, h('i')) : h('span');
        items[s] = h('li', {}, h('span', { class: 'num' }, String(i + 1)), h('span', {}, t(`install.s.${s}`)), bar);
        stepsEl.append(items[s]);
      });
      const mark = (s) => {
        const idx = used.indexOf(s);
        used.forEach((x, i) => { items[x].className = i < idx ? 'done' : i === idx ? 'now' : ''; });
        if (s === 'done') used.forEach((x) => { items[x].className = 'done'; });
      };
      const offStep = api.install.onStep(mark);
      const offDl = api.install.onDownload((f) => { const i = items.download && items.download.querySelector('.bar i'); if (i) i.style.width = `${Math.round(f * 100)}%`; });
      try {
        const rep = choice.kind === 'release'
          ? await call(api.install.release(choice.release))
          : await call(api.install.files({ pluginPath: choice.files.plugin.path, appPath: choice.files.app && choice.files.app.path }));
        mark('done');
        App.toast(t('install.done'));
        stepsEl.after(h('div', { class: 'callout info' }, icon('ok'), h('div', {}, t('install.done'), h('div', { class: 'note' }, rep.inis.map((i) => `${i.path}: ${i.changed ? `plugin${i.slot}` : '='}`).join(' · ')))));
      } catch (err) {
        const now = stepsEl.querySelector('li.now');
        if (now) now.className = 'fail';
        App.toast(t('install.failed', { err: err.message }), true);
      } finally {
        offStep(); offDl();
        goBtn.disabled = false;
      }
    });
    return root;
  };

  /* ---------- Registros ---------- */
  sub.logs = async () => {
    const logs = await call(api.logs.list());
    if (!logs.length) return h('div', {}, App.pageHead(t('logs.title'), t('logs.sub')), h('div', { class: 'empty' }, icon('doc'), h('h3', {}, t('logs.none')), h('p', {}, t('logs.noneSub'))));
    const viewer = h('div', { class: 'log-view' }, t('logs.pick'));
    const search = h('input', { type: 'search', placeholder: t('logs.search') });
    let text = '';
    let selected = null;
    function paint() {
      viewer.textContent = '';
      const q = search.value.trim().toLowerCase();
      for (const line of text.split(/\r?\n/)) {
        const cls = /error|fallo|fail|freeze|congel|0xc0/i.test(line) ? 'err' : /\bok\b|listo|ready|conectado|connected/i.test(line) ? 'ok' : null;
        const row = h('div', { class: cls });
        if (q && line.toLowerCase().includes(q)) {
          const i = line.toLowerCase().indexOf(q);
          row.append(line.slice(0, i), h('mark', {}, line.slice(i, i + q.length)), line.slice(i + q.length));
        } else if (q) continue;
        else row.append(line || ' ');
        viewer.append(row);
      }
    }
    search.addEventListener('input', paint);
    const list = h('div', { class: 'log-list' });
    const saveBtn = h('button', { class: 'btn ghost', disabled: true, onclick: async () => { try { const p = await call(api.logs.save({ remotePath: selected })); if (p) App.toast(t('files.saved', { path: p })); } catch (err) { App.toast(err.message, true); } } }, t('logs.save'));
    for (const l of logs) {
      const b = h('button', { class: 'log-item' }, h('b', {}, l.name), h('span', {}, `${App.size(l.size)}${l.modified ? ' · ' + String(l.modified).replace('T', ' ').slice(0, 16) : ''}`));
      b.addEventListener('click', async () => {
        list.querySelectorAll('.log-item').forEach((x) => x.classList.toggle('selected', x === b));
        viewer.textContent = t('common.loading');
        try { text = await call(api.logs.read(l.path)); selected = l.path; saveBtn.disabled = false; paint(); viewer.scrollTop = viewer.scrollHeight; } catch (err) { viewer.textContent = err.message; }
      });
      list.append(b);
    }
    return h('div', {}, App.pageHead(t('logs.title'), t('logs.sub'), search, saveBtn), h('div', { class: 'logs' }, list, viewer));
  };

  /* ---------- Respaldos ---------- */
  sub.backups = async () => {
    const list = await call(api.backups.list());
    const head = App.pageHead(t('backups.title'), t('backups.sub'), h('button', { class: 'btn ghost pc-only', onclick: () => api.backups.open() }, t('backups.open')));
    if (!list.length) return h('div', {}, head, h('div', { class: 'empty' }, icon('shield'), h('h3', {}, t('backups.none')), h('p', {}, t('backups.noneSub'))));
    const rows = [];
    for (const b of list) {
      const m = /^(\d{4}-\d{2}-\d{2})-(\d{2})-(\d{2})-\d{2}_(.*)$/.exec(b.id);
      const when = m ? `${m[1]} ${m[2]}:${m[3]}` : b.id;
      const what = (m ? m[4] : '').replace(/_/g, ' ');
      for (const f of b.files) {
        rows.push(h('tr', {},
          h('td', { class: 'mono' }, when),
          h('td', {}, what),
          h('td', { class: 'mono' }, f.name),
          h('td', { class: 'mono muted' }, App.size(f.size)),
          h('td', {}, h('div', { class: 'row-actions' }, h('button', { class: 'btn ghost', onclick: async () => {
            if (!(await App.confirm(t('backups.confirm', { name: f.name }), t('backups.confirmBody'), t('backups.restore')))) return;
            try { const remote = await call(api.backups.restore({ dir: b.dir, name: f.name })); App.toast(t('backups.restored', { name: f.name, remote })); } catch (err) { App.toast(err.message, true); }
          } }, t('backups.restore'))))));
      }
    }
    return h('div', {}, head, h('table', { class: 'table' }, h('tbody', {}, rows)));
  };


  const TABS = [['plugins', 'b360.tPlugins'], ['install', 'b360.tInstall'], ['logs', 'b360.tLogs'], ['backups', 'b360.tBackups']];
  let tab = 'plugins';
  App.views.blue360 = async (arg) => {
    if (arg && sub[arg]) tab = arg;
    App.dropTarget = null;
    const content = h('div', {}, App.loading());
    const bar = h('div', { class: 'subpivot' }, TABS.map(([k, label]) => h('button', { class: tab === k ? 'on' : '', onclick: () => App.go('blue360', k) }, t(label))));
    sub[tab]().then((node) => content.replaceChildren(node)).catch((err) => content.replaceChildren(App.errorBox(err)));
    return h('div', {}, bar, content);
  };
})();
