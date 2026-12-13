'use strict';
/* Interfaz de Blue360 Companion. Todo lo que viene de la consola se inserta como texto (nunca como HTML). */
(() => {
  const api = window.companion;
  let lang = 'es';
  let current = 'home';
  let conn = null; // {host, server}

  /* ---------- utilidades ---------- */
  const $ = (s) => document.querySelector(s);
  function t(key, vars = {}) {
    const s = (window.I18N[lang] && window.I18N[lang][key]) || window.I18N.es[key] || key;
    return s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? vars[k] : ''));
  }
  function h(tag, attrs = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style') el.style.cssText = v; // CSSOM: permitido por la CSP (style-src 'self')
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
    for (const kid of kids.flat()) {
      if (kid === null || kid === undefined || kid === false) continue;
      el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }
  const icon = (id) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); const u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); u.setAttribute('href', `#i-${id}`); s.append(u); return s; };
  const hex = (n) => (n === null || n === undefined ? '—' : '0x' + n.toString(16).toUpperCase().padStart(8, '0'));
  function size(b) {
    if (b === null || b === undefined) return '';
    if (b < 1024) return `${b} B`;
    if (b < 1048576) return `${(b / 1024).toFixed(1)} KB`;
    return `${(b / 1048576).toFixed(1)} MB`;
  }
  async function call(promise) {
    const r = await promise;
    if (!r.ok) throw new Error(r.error);
    return r.data;
  }
  let toastTimer;
  function toast(msg, bad = false) {
    const el = $('#toast');
    el.textContent = msg;
    el.className = 'toast' + (bad ? ' bad' : '');
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, bad ? 7000 : 4000);
  }
  function confirmBox(title, body, yes) {
    return new Promise((resolve) => {
      const d = $('#confirm');
      $('#confirmTitle').textContent = title;
      $('#confirmBody').textContent = body;
      $('#confirmYes').textContent = yes;
      $('#confirmNo').textContent = t('common.cancel');
      const done = (v) => { d.close(); resolve(v); };
      $('#confirmYes').onclick = () => done(true);
      $('#confirmNo').onclick = () => done(false);
      d.oncancel = () => resolve(false);
      d.showModal();
    });
  }
  function promptBox(title, value) {
    return new Promise((resolve) => {
      const d = $('#confirm');
      $('#confirmTitle').textContent = title;
      const input = h('input', { value: value || '', spellcheck: 'false' });
      const body = $('#confirmBody');
      body.textContent = '';
      body.append(input);
      $('#confirmYes').textContent = 'OK';
      $('#confirmNo').textContent = t('common.cancel');
      const done = (v) => { d.close(); resolve(v); };
      $('#confirmYes').onclick = () => done(input.value.trim() || null);
      $('#confirmNo').onclick = () => done(null);
      d.oncancel = () => resolve(null);
      d.showModal();
      input.focus();
      input.select();
    });
  }
  function applyStatic() {
    document.documentElement.lang = lang;
    document.querySelectorAll('[data-t]').forEach((el) => { el.textContent = t(el.dataset.t); });
  }
  function loading() { return h('div', { class: 'loading' }, h('div', { class: 'scan-ring busy' }, h('i'), h('i'), h('i'), h('i')), t('common.loading')); }
  function viewHead(title, sub, ...actions) {
    return h('div', { class: 'view-head' }, h('div', {}, h('h2', {}, title), sub ? h('p', {}, sub) : null), actions.length ? h('div', { class: 'toolbar' }, actions) : null);
  }
  function errorBox(err) {
    return h('div', { class: 'callout' }, icon('warn'), h('div', {}, t('common.error', { err: err.message || err })));
  }

  /* ---------- conexion ---------- */
  let scanning = false;
  const found = new Map();
  let saved = [];

  function renderFound() {
    const list = $('#foundList');
    list.textContent = '';
    const items = [...found.values()];
    for (const s of saved) if (!found.has(s.host)) items.push({ host: s.host, server: t('connect.saved'), saved: true, isXbox: true });
    items.sort((a, b) => Number(b.isXbox) - Number(a.isXbox));
    if (!items.length && !scanning) list.append(h('li', { class: 'found-empty' }, t('connect.scanNone')));
    for (const c of items) {
      const sv = saved.find((s) => s.host === c.host);
      const btn = h('button', {
        class: 'found' + ($('#host').value === c.host ? ' selected' : ''), type: 'button',
        onclick: () => {
          $('#host').value = c.host;
          if (sv) { $('#user').value = sv.user || 'xboxftp'; $('#password').placeholder = sv.hasPassword ? t('connect.savedPass') : ''; }
          renderFound();
          $('#password').focus();
        },
      }, h('span', { class: 'dot ' + (c.isXbox ? 'on' : '') }), h('span', {}, h('span', { class: 'ip' }, c.host), ' ', h('span', { class: 'muted' }, c.server)),
      h('span', { class: 'tag' + (c.isXbox ? ' xbox' : '') }, c.isXbox ? 'Xbox 360' : 'FTP'));
      list.append(h('li', {}, btn));
    }
  }

  async function scan() {
    if (scanning) return;
    scanning = true;
    found.clear();
    $('#scanRing').className = 'scan-ring busy';
    $('#scanStatus').textContent = t('connect.scanning', { n: 1 });
    renderFound();
    try {
      const list = await call(api.discover.scan());
      list.forEach((c) => found.set(c.host, c));
      $('#scanStatus').textContent = list.length ? t('connect.scanDone', { n: list.length }) : '';
      const xbox = list.find((c) => c.isXbox);
      if (xbox && !$('#host').value) $('#host').value = xbox.host;
    } catch (err) {
      $('#scanStatus').textContent = err.message;
    } finally {
      scanning = false;
      $('#scanRing').className = 'scan-ring done';
      renderFound();
    }
  }

  async function onConnect(e) {
    e.preventDefault();
    const err = $('#loginError');
    err.hidden = true;
    const btn = $('#connectBtn');
    btn.disabled = true;
    btn.textContent = t('connect.connecting');
    const host = $('#host').value.trim();
    try {
      await call(api.ftp.connect({ host, user: $('#user').value.trim(), password: $('#password').value, remember: $('#remember').checked }));
      $('#password').value = '';
      conn = { host, server: (found.get(host) || {}).server || 'FTP' };
      showShell();
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = t('connect.button');
    }
  }

  function showConnect() {
    conn = null;
    $('#shell').hidden = true;
    $('#connect').hidden = false;
    scan();
  }
  function showShell() {
    $('#connect').hidden = true;
    $('#shell').hidden = false;
    $('#consoleHost').textContent = conn.host;
    $('#consoleServer').textContent = conn.server;
    go('home');
  }

  /* ---------- navegacion ---------- */
  const views = {};
  async function go(name) {
    current = name;
    document.querySelectorAll('.nav').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
    const v = $('#view');
    v.textContent = '';
    v.append(loading());
    try {
      const node = await views[name]();
      if (current !== name) return;
      v.textContent = '';
      v.append(node);
    } catch (err) {
      if (current !== name) return;
      v.textContent = '';
      v.append(errorBox(err));
    }
  }

  /* ---------- Inicio ---------- */
  views.home = async () => {
    const st = await call(api.console.status());
    let kind; let title; let sub; let action;
    if (st.conflicts.length) { kind = 'bad'; title = t('home.conflict'); sub = t('home.conflictSub'); action = ['home.review', 'plugins']; }
    else if (!st.plugin) { kind = 'warn'; title = t('home.missing'); sub = t('home.missingSub'); action = ['home.install', 'install']; }
    else if (st.inLaunchIni !== 'activo') { kind = 'warn'; title = t('home.inactive'); sub = t('home.inactiveSub'); action = ['home.review', 'plugins']; }
    else { kind = 'good'; title = t('home.ok'); sub = t('home.okSub', { ini: st.iniPath }); action = ['home.review', 'plugins']; }
    const pill = (ok, txt, cls) => h('span', { class: 'pill ' + (cls || (ok ? 'ok' : 'off')) }, txt);
    return h('div', {},
      viewHead(t('home.title'), t('home.sub', { host: conn.host })),
      h('div', { class: 'verdict ' + kind }, icon(kind === 'good' ? 'ok' : kind === 'bad' ? 'x' : 'warn'),
        h('div', {}, h('h2', {}, title), h('p', {}, sub)),
        h('button', { class: 'btn primary', onclick: () => go(action[1]) }, t(action[0]))),
      h('dl', { class: 'facts' },
        h('div', { class: 'fact' }, h('dt', {}, t('home.plugin')), h('dd', {}, st.plugin ? size(st.plugin.size) : pill(false, t('home.none')))),
        h('div', { class: 'fact' }, h('dt', {}, t('home.app')), h('dd', {}, st.app ? size(st.app.size) : pill(false, t('home.none')))),
        h('div', { class: 'fact' }, h('dt', {}, t('home.ini')), h('dd', { class: 'mono' }, st.iniPath || '—')),
        h('div', { class: 'fact' }, h('dt', {}, t('home.line')), h('dd', {},
          st.inLaunchIni === 'activo' ? pill(true, t('home.active')) : st.inLaunchIni === 'desactivado' ? pill(false, t('home.disabled'), 'warn') : pill(false, t('home.no')))),
        h('div', { class: 'fact' }, h('dt', {}, t('home.logs')), h('dd', {}, String(st.logs))),
      ));
  };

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
          title: `${p.path}\n${hex(p.base)} – ${hex(p.end)} (${size(p.imageSize)})`,
        }, name(p)));
      }
      for (const o of overlaps) {
        if (o.from >= from && o.to <= to) track.append(h('div', { class: 'clash', style: `left:${pct(o.from)}%;width:${Math.max(0.6, pct(o.to) - pct(o.from))}%` }));
      }
      const ticks = h('div', { class: 'lane-ticks' }, [0, 0.25, 0.5, 0.75, 1].map((f) => h('span', {}, hex(Math.round((from + (to - from) * f) / 0x1000) * 0x1000))));
      box.append(h('div', { class: 'lane' }, h('div', { class: 'lane-label' }, h('span', {}, `${hex(lane.start)} – ${hex(lane.end)}`), h('span', {}, size(lane.end - lane.start))), track, ticks));
    }
    box.append(h('div', { class: 'memmap-legend' },
      h('span', {}, h('i', { class: 'sw b360' }), t('plugins.legendB360')),
      h('span', {}, h('i', { class: 'sw' }), t('plugins.legendOther')),
      h('span', {}, h('i', { class: 'sw off' }), t('plugins.legendOff')),
      h('span', {}, h('i', { class: 'sw sw-clash' }), t('plugins.legendClash'))));
    return box;
  }

  views.plugins = async () => {
    const r = await call(api.plugins.inspect());
    if (!r.activeIni) {
      return h('div', {}, viewHead(t('plugins.title')), h('div', { class: 'empty' }, icon('doc'), h('h3', {}, t('plugins.noIni')), h('p', {}, t('plugins.noIniSub')),
        h('button', { class: 'btn primary', onclick: () => go('install') }, t('home.install'))));
    }
    const byLine = new Map(r.plugins.map((p) => [p.line, p]));
    const clashOf = (p) => r.overlaps.filter((o) => o.a === p.line || o.b === p.line).map((o) => byLine.get(o.a === p.line ? o.b : o.a));
    const rows = r.plugins.map((p) => {
      const clashes = clashOf(p);
      const sw = h('input', { type: 'checkbox', checked: p.enabled, 'aria-label': p.path });
      sw.addEventListener('change', async () => {
        const enabled = sw.checked;
        if (!enabled && !(await confirmBox(t('plugins.confirmOff', { file: p.path }), t('plugins.confirmOffBody'), t('plugins.yesOff')))) { sw.checked = true; return; }
        try {
          await call(api.plugins.toggle({ iniPath: r.activeIni, line: p.line, enabled }));
          toast(t(enabled ? 'plugins.toggleOn' : 'plugins.toggleOff'));
          go('plugins');
        } catch (err) { sw.checked = !enabled; toast(err.message, true); }
      });
      const notes = [];
      if (p.error) notes.push(h('div', { class: 'note bad' }, p.exists === false ? t('plugins.missing') : p.error));
      if (p.isConflict) notes.push(h('div', { class: 'note bad' }, t('plugins.conflict')));
      for (const c of clashes) notes.push(h('div', { class: 'note bad' }, t('plugins.clashWith', { other: c.path })));
      return h('tr', { class: clashes.length ? 'clashing' : '' },
        h('td', { class: 'slot' }, `plugin${p.slot}`),
        h('td', {}, h('div', { class: 'mono' }, p.path), notes),
        h('td', { class: 'mono' }, p.base !== undefined && p.base !== null ? `${hex(p.base)} – ${hex(p.end)}` : '—', p.imageSize ? h('div', { class: 'note' }, size(p.imageSize)) : null),
        h('td', {}, h('label', { class: 'switch' }, sw, h('span'))));
    });
    return h('div', {},
      viewHead(t('plugins.title'), t('plugins.sub', { ini: r.activeIni })),
      memoryMap(r.plugins, r.overlaps),
      h('table', { class: 'table' },
        h('thead', {}, h('tr', {}, h('th', {}, t('plugins.colSlot')), h('th', {}, t('plugins.colFile')), h('th', {}, t('plugins.colMem')), h('th', {}, t('plugins.colOn')))),
        h('tbody', {}, rows)));
  };

  /* ---------- Instalar ---------- */
  const STEPS = ['download', 'backup', 'plugin', 'app', 'launchini', 'verify'];
  views.install = async () => {
    const root = h('div', {}, viewHead(t('install.title'), t('install.sub')));
    root.append(h('div', { class: 'callout info' }, icon('warn'), h('div', {}, t('install.warnXsdk'))));
    const grid = h('div', { class: 'sources' }, loading());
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
    try { releases = await call(api.releases.list()); } catch (err) { grid.replaceChildren(errorBox(new Error(t('install.offline', { err: err.message })))); }
    grid.textContent = '';
    for (const r of releases) {
      const label = t(r.id === 'oficial' ? 'install.official' : 'install.ultimate');
      const card = h('button', { class: 'source', type: 'button', disabled: !r.available },
        h('h3', {}, label),
        h('div', { class: 'ver' }, r.available ? `${r.tag}${r.prerelease ? ` · ${t('install.pre')}` : ''}` : r.repo),
        h('p', {}, r.available ? (r.plugin && r.plugin.size ? `${r.repo} · ${size(r.plugin.size + (r.app && r.app.size ? r.app.size : 0))}` : r.repo) : (r.error || t('install.noRelease'))),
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
        ownInfo.textContent = `${f.plugin.path.split(/[\\/]/).pop()} ${size(f.plugin.size)} @ ${hex(f.plugin.base)}` + (f.app ? ` · default.xex ${size(f.app.size)}` : '');
        select({ kind: 'files', files: f, label: t('install.own') }, own);
      } catch (err) { toast(err.message, true); }
    });
    grid.append(own);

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
        toast(t('install.done'));
        stepsEl.after(h('div', { class: 'callout info' }, icon('ok'), h('div', {}, t('install.done'), h('div', { class: 'note' }, rep.inis.map((i) => `${i.path}: ${i.changed ? `plugin${i.slot}` : '='}`).join(' · ')))));
      } catch (err) {
        const now = stepsEl.querySelector('li.now');
        if (now) now.className = 'fail';
        toast(t('install.failed', { err: err.message }), true);
      } finally {
        offStep(); offDl();
        goBtn.disabled = false;
      }
    });
    return root;
  };

  /* ---------- Archivos ---------- */
  let cwd = '/Hdd1';
  views.files = async () => {
    const items = await call(api.ftp.list(cwd));
    const parts = cwd.split('/').filter(Boolean);
    const crumbs = h('div', { class: 'crumbs' }, h('button', { onclick: () => { cwd = '/'; go('files'); } }, conn.host));
    parts.forEach((p, i) => {
      crumbs.append(h('span', { class: 'sep' }, '/'), h('button', { onclick: () => { cwd = '/' + parts.slice(0, i + 1).join('/'); go('files'); } }, p));
    });
    const toolbar = h('div', { class: 'toolbar' },
      h('button', { class: 'btn ghost', disabled: cwd === '/', onclick: () => { cwd = cwd.replace(/\/[^/]+$/, '') || '/'; go('files'); } }, icon('up'), t('files.up')),
      h('span', { class: 'grow' }),
      h('button', { class: 'btn ghost', onclick: async () => {
        const n = await promptBox(t('files.newDirName'));
        if (!n) return;
        try { await call(api.files.mkdir(`${cwd.replace(/\/$/, '')}/${n}`)); go('files'); } catch (err) { toast(err.message, true); }
      } }, t('files.newDir')),
      h('button', { class: 'btn primary', onclick: async () => {
        try { const up = await call(api.files.upload(cwd)); if (up.length) { toast(t('files.uploaded', { list: up.join(', ') })); go('files'); } } catch (err) { toast(err.message, true); }
      } }, t('files.upload')));
    const rows = items.map((it) => h('tr', { class: 'file-row' },
      h('td', {}, h('div', { class: 'file-name' + (it.isDir ? ' is-dir' : '') }, icon(it.isDir ? 'dir' : 'file'),
        it.isDir ? h('button', { onclick: () => { cwd = it.path; go('files'); } }, it.name) : h('span', {}, it.name))),
      h('td', { class: 'mono muted' }, it.isDir ? '' : size(it.size)),
      h('td', {}, h('div', { class: 'row-actions' },
        it.isDir ? null : h('button', { class: 'btn ghost', onclick: async () => { try { const p = await call(api.files.download(it.path)); if (p) toast(t('files.saved', { path: p })); } catch (err) { toast(err.message, true); } } }, t('files.download')),
        h('button', { class: 'btn ghost', onclick: async () => {
          const n = await promptBox(t('files.renamePrompt'), it.name);
          if (!n || n === it.name) return;
          try { await call(api.files.rename({ from: it.path, to: `${cwd.replace(/\/$/, '')}/${n}` })); go('files'); } catch (err) { toast(err.message, true); }
        } }, t('files.rename')),
        h('button', { class: 'btn danger', onclick: async () => {
          if (!(await confirmBox(t('files.confirmDel', { name: it.name }), t('files.confirmDelBody'), t('files.delete')))) return;
          try { await call(api.files.remove({ path: it.path, isDir: it.isDir })); go('files'); } catch (err) { toast(err.message, true); }
        } }, t('files.delete'))))));
    return h('div', {}, viewHead(t('files.title'), t('files.sub')), crumbs, toolbar,
      rows.length ? h('table', { class: 'table' }, h('thead', {}, h('tr', {}, h('th', {}, t('files.colName')), h('th', {}, t('files.colSize')), h('th'))), h('tbody', {}, rows))
        : h('div', { class: 'empty' }, icon('folder'), h('p', {}, t('files.empty'))));
  };

  /* ---------- Registros ---------- */
  views.logs = async () => {
    const logs = await call(api.logs.list());
    if (!logs.length) return h('div', {}, viewHead(t('logs.title'), t('logs.sub')), h('div', { class: 'empty' }, icon('doc'), h('h3', {}, t('logs.none')), h('p', {}, t('logs.noneSub'))));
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
    const saveBtn = h('button', { class: 'btn ghost', disabled: true, onclick: async () => { try { const p = await call(api.logs.save({ remotePath: selected })); if (p) toast(t('files.saved', { path: p })); } catch (err) { toast(err.message, true); } } }, t('logs.save'));
    for (const l of logs) {
      const b = h('button', { class: 'log-item' }, h('b', {}, l.name), h('span', {}, `${size(l.size)}${l.modified ? ' · ' + String(l.modified).replace('T', ' ').slice(0, 16) : ''}`));
      b.addEventListener('click', async () => {
        list.querySelectorAll('.log-item').forEach((x) => x.classList.toggle('selected', x === b));
        viewer.textContent = t('common.loading');
        try { text = await call(api.logs.read(l.path)); selected = l.path; saveBtn.disabled = false; paint(); viewer.scrollTop = viewer.scrollHeight; } catch (err) { viewer.textContent = err.message; }
      });
      list.append(b);
    }
    return h('div', {}, viewHead(t('logs.title'), t('logs.sub'), search, saveBtn), h('div', { class: 'logs' }, list, viewer));
  };

  /* ---------- Respaldos ---------- */
  views.backups = async () => {
    const list = await call(api.backups.list());
    const head = viewHead(t('backups.title'), t('backups.sub'), h('button', { class: 'btn ghost', onclick: () => api.backups.open() }, t('backups.open')));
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
          h('td', { class: 'mono muted' }, size(f.size)),
          h('td', {}, h('div', { class: 'row-actions' }, h('button', { class: 'btn ghost', onclick: async () => {
            if (!(await confirmBox(t('backups.confirm', { name: f.name }), t('backups.confirmBody'), t('backups.restore')))) return;
            try { const remote = await call(api.backups.restore({ dir: b.dir, name: f.name })); toast(t('backups.restored', { name: f.name, remote })); } catch (err) { toast(err.message, true); }
          } }, t('backups.restore'))))));
      }
    }
    return h('div', {}, head, h('table', { class: 'table' }, h('tbody', {}, rows)));
  };

  /* ---------- Ajustes ---------- */
  views.settings = async () => {
    const s = await call(api.settings.get());
    const info = await call(api.app.info());
    const seg = h('div', { class: 'seg' }, ['es', 'en'].map((l) => h('button', { class: lang === l ? 'on' : '', onclick: async () => { lang = l; await call(api.settings.lang(l)); applyStatic(); go('settings'); } }, l === 'es' ? 'Español' : 'English')));
    return h('div', {}, viewHead(t('settings.title')), h('div', { class: 'settings' },
      h('section', {}, h('h3', {}, t('settings.lang')), seg),
      h('section', {}, h('h3', {}, t('settings.data')), h('p', { class: 'muted' }, t('settings.dataSub')), h('p', { class: 'mono' }, s.dataDir),
        h('div', {}, h('button', { class: 'btn danger', onclick: async () => { for (const c of s.consoles) await call(api.settings.forget(c.host)); toast('OK'); } }, t('settings.forget')))),
      h('section', {}, h('h3', {}, t('settings.about')), h('p', {}, t('settings.aboutBody', { v: info.version })),
        h('p', {}, h('a', { href: '#', onclick: (e) => { e.preventDefault(); api.app.open('https://github.com/RFC12/Blue360-Companion'); } }, 'github.com/RFC12/Blue360-Companion')))));
  };

  /* ---------- arranque ---------- */
  async function init() {
    const s = await call(api.settings.get());
    lang = s.lang || 'es';
    saved = s.consoles || [];
    if (saved[0]) {
      $('#host').value = saved[0].host;
      $('#user').value = saved[0].user || 'xboxftp';
      if (saved[0].hasPassword) $('#password').placeholder = t('connect.savedPass');
    }
    applyStatic();
    document.querySelectorAll('.nav').forEach((b) => b.addEventListener('click', () => go(b.dataset.view)));
    $('#loginForm').addEventListener('submit', onConnect);
    $('#rescan').addEventListener('click', scan);
    $('#refresh').addEventListener('click', () => go(current));
    $('#disconnect').addEventListener('click', async () => { await call(api.ftp.disconnect()); showConnect(); });
    api.discover.onFound((c) => { found.set(c.host, c); renderFound(); });
    api.discover.onProgress((p) => { if (scanning) $('#scanStatus').textContent = `${t('connect.scanning', { n: '' }).replace(/\s+…/, '…')} ${Math.round(p * 100)}%`; });
    let lastBytes = 0;
    api.onProgress((p) => {
      const el = $('#transfer');
      if (!p.bytes || p.bytes === lastBytes) { el.hidden = true; return; }
      lastBytes = p.bytes;
      el.hidden = false;
      el.textContent = `${p.type === 'upload' ? '↑' : '↓'} ${size(p.bytes)}`;
      clearTimeout(el._t);
      el._t = setTimeout(() => { el.hidden = true; }, 1500);
    });
    showConnect();
  }
  init();
})();
