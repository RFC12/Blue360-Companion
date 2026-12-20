'use strict';
/*
 * Instalar: juegos GOD, carpetas con default.xex, ISO de Xbox 360 (se convierten a GOD mientras se suben),
 * RAR (en partes y con contrasena), Title Updates y DLC. La app dice que es cada cosa, si ya esta en la consola,
 * a que disco va y si cabe; luego lo deja donde Aurora lo encuentra.
 */
(() => {
  const { api, h, t, call, icon } = App;
  let units = [];
  let opts = null;
  const passwords = {};

  /* ---------- Explorador de archivos de este equipo (telefono o PC) ---------- */
  const KIND = (name) => {
    if (/\.(rar|r\d\d)$/i.test(name)) return 'rar';
    if (/\.iso$/i.test(name)) return 'iso';
    if (/\.xex$/i.test(name)) return 'xex';
    if (/^[0-9A-F]{16,42}$/i.test(name)) return 'god';
    if (/^tu[0-9a-f]{8}_[0-9a-f]{8}$/i.test(name)) return 'tu';
    return null;
  };
  App.localPicker = ({ title = t('lp.title') } = {}) => new Promise((resolve) => {
    let picked = new Map();
    let cur = null;
    let roots = [];
    let done = false;
    const finish = (v, close) => { if (done) return; done = true; resolve(v); close(); };
    App.sheet((close) => {
      const head = h('div', { class: 'lp-head' }, h('h3', {}, title));
      const chips = h('div', { class: 'chips lp-roots' });
      const crumb = h('div', { class: 'lp-crumb mono' });
      const listEl = h('div', { class: 'lp-list', role: 'list' });
      const foot = h('div', { class: 'lp-foot' });
      const status = h('div', { class: 'muted small lp-status' });
      const useSel = h('button', { class: 'btn primary', disabled: true, onclick: () => finish([...picked.keys()], close) }, icon('check'), t('lp.use', { n: 0 }));
      const useDir = h('button', { class: 'btn', disabled: true, onclick: () => finish([cur], close) }, icon('folder'), t('lp.useFolder'));
      foot.append(status, h('div', { class: 'toolbar' }, h('button', { class: 'btn ghost', onclick: () => finish(null, close) }, t('common.cancel')), useDir, useSel));
      const refreshFoot = () => {
        useSel.disabled = !picked.size;
        useSel.replaceChildren(icon('check'), t('lp.use', { n: picked.size }));
        useDir.disabled = !cur;
        const sz = [...picked.values()].reduce((a, e) => a + (e.size || 0), 0);
        status.textContent = picked.size ? t('lp.picked', { n: picked.size, size: App.size(sz) }) : '';
      };
      async function open(dir) {
        listEl.replaceChildren(h('div', { class: 'muted lp-empty' }, t('common.loading')));
        try {
          const r = await call(api.local.list(dir));
          cur = r.dir;
          try { localStorage.setItem('lp.last', cur); } catch {}
          crumb.replaceChildren(
            r.parent ? h('button', { class: 'icon-btn', 'aria-label': t('lp.up'), onclick: () => open(r.parent) }, icon('up')) : null,
            h('span', {}, cur), r.free != null ? h('small', { class: 'muted' }, ` · ${t('lp.free', { size: App.size(r.free) })}`) : null);
          listEl.textContent = '';
          if (!r.entries.length) listEl.append(h('div', { class: 'muted lp-empty' }, t('lp.empty')));
          // los que se pueden instalar, primero (despues de las carpetas)
          const rank = (e) => (e.isDir ? 0 : KIND(e.name) ? 1 : 2);
          for (const e of [...r.entries].sort((a, b) => rank(a) - rank(b))) {
            const k = e.isDir ? null : KIND(e.name);
            const box = h('input', { type: 'checkbox', checked: picked.has(e.path), 'aria-label': e.name });
            box.addEventListener('change', () => { if (box.checked) picked.set(e.path, e); else picked.delete(e.path); refreshFoot(); });
            const row = h('div', { class: 'lp-row' + (k ? ' good' : ''), role: 'listitem' },
              h('label', { class: 'lp-check' }, box),
              h('button', { class: 'lp-name', onclick: () => (e.isDir ? open(e.path) : (box.checked = !box.checked, box.dispatchEvent(new Event('change')))) },
                icon(e.isDir ? 'folder' : k === 'xex' ? 'xex' : k ? 'pkg' : 'file'),
                h('span', {}, e.name),
                k ? h('span', { class: `badge ${k === 'iso' || k === 'god' ? 'god' : k === 'xex' ? 'xex' : 'xbla'}` }, k.toUpperCase()) : null),
              h('small', { class: 'muted' }, e.isDir ? '' : App.size(e.size)));
            listEl.append(row);
          }
        } catch (err) {
          listEl.replaceChildren(h('div', { class: 'callout warn' }, icon('warn'), h('div', {}, h('p', {}, err.message),
            App.isAndroid ? h('button', { class: 'btn primary', onclick: async () => { await call(api.local.access({ request: true })).catch(() => {}); setTimeout(() => open(dir), 600); } }, icon('shield'), t('lp.grant')) : null)));
        }
        refreshFoot();
      }
      (async () => {
        if (App.isAndroid) {
          const a = await call(api.local.access({})).catch(() => ({ granted: true }));
          if (!a.granted) {
            listEl.replaceChildren(h('div', { class: 'callout info' }, icon('shield'), h('div', {}, h('b', {}, t('lp.permT')), h('p', {}, t('lp.permSub')),
              h('button', { class: 'btn primary', onclick: async () => { await call(api.local.access({ request: true })).catch(() => {}); } }, icon('shield'), t('lp.grant')))));
            // al volver de Ajustes se reintenta solo
            const again = async () => { const b = await call(api.local.access({})).catch(() => ({ granted: false })); if (b.granted) { document.removeEventListener('visibilitychange', again); start(); } };
            document.addEventListener('visibilitychange', again);
            return;
          }
        }
        start();
      })();
      async function start() {
        roots = await call(api.local.roots()).catch(() => []);
        chips.replaceChildren(...roots.map((r) => h('button', { class: 'chip', onclick: () => open(r.path) }, icon(r.kind === 'download' ? 'download' : r.kind === 'sd' ? 'usb' : r.kind === 'phone' ? 'phone' : 'drive'), r.label)));
        let last = null; try { last = localStorage.getItem('lp.last'); } catch {}
        open(last || (roots[0] && roots[0].path) || '/');
      }
      return h('div', { class: 'lp' }, head, chips, crumb, listEl, foot);
    }, { onClose: () => { if (!done) { done = true; resolve(null); } } });
  });

  /* ---------- Vista Instalar ---------- */
  App.views.install = async (arg) => {
    const s = await call(api.settings.get());
    let lib = [];
    try { lib = (await call(api.library.get())).items || []; } catch (_) { /* sin biblioteca */ }
    const libTids = new Map();
    for (const g of lib) if (g.titleId) { const k = g.titleId.toUpperCase(); if (!libTids.has(k)) libTids.set(k, []); libTids.get(k).push(g); }
    // carpeta de juegos XEX: la elegida, o la que ya tiene mas juegos de la consola
    const guessGames = () => {
      const count = new Map();
      for (const g of lib) if (g.kind === 'xex' && !App.isApp(g)) { const parts = g.path.split('/'); if (parts.length >= 4) { const k = parts.slice(0, 3).join('/'); count.set(k, (count.get(k) || 0) + 1); } }
      return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k)[0] || '/Hdd1/Games';
    };
    // la carpeta guardada solo si de verdad tiene juegos (o la escribiste tu); si no, la que ya usas (XPLAY 500)
    const savedOk = s.gamesDir && (s.gamesDirManual || lib.some((g) => String(g.path).toLowerCase().startsWith(`${s.gamesDir.toLowerCase()}/`)));
    if (!opts) opts = { drive: 'Hdd1', gamesDir: savedOk ? s.gamesDir : guessGames(), folder: '/Hdd1', xexAsGod: s.xexAsGod !== false };
    let drives = [];
    const zone = h('div', { class: 'dropzone' });
    const list = h('div', { class: 'units' });
    const barBox = h('div', {});
    const driveBox = h('div', { class: 'drive-cards' });
    const hint = arg && arg.hint ? h('div', { class: 'callout info' }, icon('info'), h('div', {}, t('installer.hint', { tid: arg.hint }))) : null;

    async function loadDrives(fresh) {
      try { drives = await call(api.content.drives({ fresh })); } catch (_) { drives = []; }
      if (!drives.length) drives = [{ name: 'Hdd1', kind: 'hdd', free: null, total: null }];
      if (!drives.some((d) => d.name === opts.drive)) opts.drive = drives[0].name;
      paintDrives();
      paintBar();
    }
    function paintDrives() {
      const need = total();
      driveBox.replaceChildren(...drives.map((d) => {
        const used = d.total ? 1 - d.free / d.total : 0;
        const short = d.free != null && need > d.free;
        return h('button', { class: 'drive-card' + (d.name === opts.drive ? ' on' : '') + (short ? ' short' : ''), 'aria-pressed': String(d.name === opts.drive), onclick: () => {
          opts.drive = d.name; opts.gamesDir = opts.gamesDir.replace(/^\/[^/]+/, `/${d.name}`); opts.folder = `/${d.name}`; paintDrives(); paint();
        } },
        icon(d.kind === 'usb' ? 'usb' : 'drive'),
        h('div', { class: 'dc-txt' }, h('b', {}, d.name, d.kind === 'usb' ? h('small', { class: 'muted' }, ' USB') : null),
          d.free != null ? h('small', {}, t('installer.freeOf', { free: App.size(d.free), total: App.size(d.total) })) : h('small', { class: 'muted' }, t('installer.freeUnknown'))),
        d.total ? h('div', { class: 'dc-bar' }, h('i', { style: `width:${Math.round(used * 100)}%` })) : null,
        short ? h('small', { class: 'dc-warn' }, t('installer.noRoom')) : null);
      }));
    }
    const total = () => units.filter((u) => u.type !== 'unsupported' && !u.error).reduce((a, u) => a + (u.size || 0), 0);

    async function add(paths) {
      if (!paths || !paths.length) return;
      zone.classList.add('over');
      try {
        const got = await call(api.content.analyze(paths, passwords));
        const known = new Set(units.map((u) => u.local));
        units.push(...got.filter((u) => !known.has(u.local)));
        paint();
      } catch (err) { App.toast(err.message, true); } finally { zone.classList.remove('over'); }
    }
    async function retryArchive(u, pw) {
      passwords[u.local] = pw;
      const [fresh] = await call(api.content.analyze([u.local], passwords));
      const i = units.indexOf(u);
      if (i >= 0 && fresh) units[i] = fresh;
      paint();
      if (fresh && fresh.badPassword) App.toast(t('installer.badPw'), true);
    }
    App.dropTarget = { text: t('installer.dropText'), onDrop: add };
    zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('over'));

    const browse = async () => add(await App.localPicker({ title: App.isAndroid ? t('lp.titlePhone') : t('lp.titlePc') }));
    zone.append(
      icon('download', 'big-ico'),
      h('h3', {}, App.isAndroid ? t('installer.dropTitleAndroid') : t('installer.dropTitle')),
      h('p', {}, t('installer.dropSub2')),
      h('div', { class: 'toolbar', style: 'justify-content:center' },
        App.isAndroid
          ? h('button', { class: 'btn primary big', onclick: browse }, icon('phone'), t('installer.browsePhone'))
          : [h('button', { class: 'btn primary', onclick: async () => add(await call(api.content.pick('files'))) }, icon('pkg'), t('installer.pickFiles')),
            h('button', { class: 'btn', onclick: async () => add(await call(api.content.pick('folder'))) }, icon('folder'), t('installer.pickFolder')),
            h('button', { class: 'btn ghost', onclick: browse }, icon('search'), t('installer.browsePc'))]),
      h('div', { class: 'kinds' }, ['GOD', 'XEX', 'ISO → GOD', 'RAR', 'Arcade', 'Title Update', 'DLC'].map((k) => h('span', { class: 'pill' }, k))));

    const where = (u) => {
      const drive = opts.drive;
      if (u.type === 'stfs') return `/${drive}/Content/0000000000000000/${u.titleId}/${u.contentType}/${u.local.split(/[\\/]/).pop()}`;
      if (u.type === 'iso') return `/${drive}/Content/0000000000000000/${u.titleId}/00007000/${u.mediaId}`;
      if (u.type === 'game' && (u.asGod === true || (u.asGod !== false && opts.xexAsGod))) return u.titleId ? `/${drive}/Content/0000000000000000/${u.titleId}/00007000/… (GOD)` : t('installer.godAfter');
      if (u.type === 'game') return `${opts.gamesDir.replace(/\/$/, '')}/${u.name}`;
      if (u.type === 'archive') return t('installer.afterExtract');
      if (u.type === 'unsupported') return '—';
      return `${opts.folder.replace(/\/$/, '')}/${u.name}`;
    };
    /** Que dice la consola de este juego: ya instalado, falta el juego base... */
    function presence(u) {
      const tid = (u.titleId || '').toUpperCase();
      if (!tid) return null;
      const have = libTids.get(tid) || [];
      const isAddon = u.type === 'stfs' && /^(000B0000|00000002|00090000)$/i.test(u.contentType || '');
      if (isAddon) return have.length ? h('span', { class: 'pill good' }, icon('ok'), t('installer.baseOk')) : h('span', { class: 'pill warn' }, icon('warn'), t('installer.baseMissing'));
      if (have.length) return h('span', { class: 'pill warn' }, icon('info'), t('installer.already', { n: have.length }));
      return h('span', { class: 'pill good' }, icon('plus'), t('installer.newGame'));
    }
    function archiveBox(u) {
      if (u.error) return h('div', { class: 'warn' }, u.error);
      if (u.needsPassword) {
        const inp = h('input', { type: 'password', placeholder: t('installer.pwPh'), value: passwords[u.local] || '', autocomplete: 'off', 'aria-label': t('installer.pwPh') });
        const go = h('button', { class: 'btn primary', onclick: () => retryArchive(u, inp.value) }, icon('check'), t('installer.pwTry'));
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go.click(); } });
        return h('div', { class: 'pw-row' }, icon('shield'), h('span', {}, u.badPassword ? t('installer.badPw') : t('installer.needPw')), inp, go);
      }
      const k = (u.inner && u.inner.kinds) || [];
      const what = k.map((x) => t(`installer.in_${x}`)).join(' · ') || t('installer.in_unknown');
      return h('div', { class: 'muted small' }, t('installer.inside', { what, n: u.entries || 0, size: App.size(u.size) }), u.password ? h('span', { class: 'pill good', style: 'margin-left:6px' }, icon('ok'), t('installer.pwOk')) : null);
    }

    function paint() {
      list.textContent = '';
      if (!units.length) { paintBar(); paintDrives(); return; }
      units.forEach((u, i) => {
        const fallback = () => icon(u.type === 'game' || u.kind === 'xex' ? 'xex' : u.type === 'archive' ? 'pkg' : u.type === 'stfs' || u.type === 'iso' ? 'pkg' : 'folder');
        const img = (src, onFail) => { const el = h('img', { src, alt: '' }); el.addEventListener('error', onFail); return el; };
        const ico = h('div', { class: 'ico' }, fallback());
        const fromArt = () => { if (u.titleId) App.art(u.titleId).then((a) => { if (a.icon) ico.replaceChildren(img(a.icon, () => ico.replaceChildren(fallback()))); }); };
        if (u.icon) ico.replaceChildren(img(u.icon, () => { ico.replaceChildren(fallback()); fromArt(); })); else fromArt();
        const nameEl = h('span', {}, u.name);
        if (u.titleId && u.type !== 'stfs') call(api.art.name(u.titleId)).then((n) => { if (n) nameEl.textContent = n; }).catch(() => {});
        list.append(h('div', { class: 'card unit', style: `animation-delay:${i * 40}ms` },
          ico,
          h('div', { class: 'unit-main' },
            h('h4', {}, nameEl, h('span', { class: `badge ${u.kind}` }, u.kindName || App.kindLabel(u.kind)), u.titleId ? h('span', { class: 'mono muted' }, u.titleId) : null,
              u.discs > 1 ? h('span', { class: 'pill' }, t('installer.disc', { n: u.disc, m: u.discs })) : null),
            h('div', { class: 'muted', style: 'font-size:12.5px' }, `${App.size(u.size)}  ·  ${u.local}`),
            h('div', { class: 'unit-tags' }, presence(u),
              u.type === 'iso' ? h('span', { class: 'pill' }, icon('sync'), t('installer.isoNote')) : null,
              u.type === 'game' ? (() => {
                const on = u.asGod === true || (u.asGod !== false && opts.xexAsGod);
                const cb = h('input', { type: 'checkbox', checked: on });
                cb.addEventListener('change', () => { u.asGod = cb.checked; paint(); });
                return h('label', { class: 'pill toggle-pill' }, cb, t('installer.asGod'));
              })() : null),
            u.type === 'archive' ? archiveBox(u) : null,
            h('div', { class: 'dest' }, '→ ', where(u)),
            u.big && u.big.length ? h('div', { class: 'warn' }, t('installer.big4g', { f: u.big.join(', ') })) : null,
            u.warning ? h('div', { class: 'warn' }, u.warning) : null),
          h('button', { class: 'icon-btn', 'aria-label': t('common.remove'), onclick: () => { units.splice(i, 1); paint(); } }, icon('close'))));
      });
      paintDrives();
      paintBar();
    }

    function paintBar() {
      barBox.textContent = '';
      if (!units.length) return;
      const sum = total();
      const d = drives.find((x) => x.name === opts.drive);
      const blocked = units.some((u) => u.type === 'archive' && (u.needsPassword || u.error));
      const short = d && d.free != null && sum > d.free;
      const gamesIn = h('input', { value: opts.gamesDir, style: 'width:220px', spellcheck: 'false', 'aria-label': t('installer.gamesDir') });
      gamesIn.addEventListener('change', () => { opts.gamesDir = gamesIn.value.trim() || guessGames(); call(api.settings.set('gamesDir', opts.gamesDir)); call(api.settings.set('gamesDirManual', true)); paint(); });
      const goBtn = h('button', { class: 'btn primary big', disabled: !sum || blocked || short }, icon('upload'), t('installer.go', { size: App.size(sum) }));
      goBtn.addEventListener('click', async () => {
        goBtn.disabled = true;
        try {
          const r = await call(api.content.install({ units: units.filter((u) => u.type !== 'unsupported'), opts }));
          App.toast(t('installer.done', { n: r.files, size: App.size(r.bytes) }));
          units = [];
          paint();
          loadDrives(true);
          list.append(h('div', { class: 'callout good' }, icon('ok'), h('div', {}, h('b', {}, t('installer.doneTitle')),
            h('p', {}, t('installer.doneSub2')), (r.installed || []).map((x) => h('div', {}, h('b', {}, x.name), ' ', x.type === 'xex→god' ? h('span', { class: 'pill' }, 'XEX → GOD') : null, ' ', h('span', { class: 'mono muted' }, x.dest))),
            (r.notes || []).map((n) => h('p', { class: 'warn small' }, n)),
            h('div', { class: 'toolbar', style: 'margin-top:10px' }, h('button', { class: 'btn', onclick: () => App.go('games') }, icon('pad'), t('nav.games'))))));
        } catch (err) {
          if (!/cancelad/i.test(err.message)) App.toast(err.message, true);
          goBtn.disabled = false;
        }
      });
      const hasXex = units.some((u) => u.type === 'game' || (u.type === 'archive' && u.inner && (u.inner.kinds || []).includes('xex')));
      const godCb = h('input', { type: 'checkbox', checked: !!opts.xexAsGod });
      godCb.addEventListener('change', () => { opts.xexAsGod = godCb.checked; units.forEach((u) => { delete u.asGod; }); call(api.settings.set('xexAsGod', opts.xexAsGod)); paint(); });
      barBox.append(...[
        hasXex ? h('label', { class: 'callout info xex-god' }, godCb, h('div', {}, h('b', {}, t('installer.xexGodT')), h('p', { class: 'small' }, t('installer.xexGodSub')))) : null,
        short ? h('div', { class: 'callout warn' }, icon('warn'), h('div', {}, t('installer.noRoomLong', { need: App.size(sum), free: App.size(d.free), d: d.name }))) : null,
        blocked ? h('div', { class: 'callout info' }, icon('shield'), h('div', {}, t('installer.blocked'))) : null,
        h('div', { class: 'install-bar' },
          h('label', { class: 'check' }, t('installer.gamesDir'), gamesIn),
          h('button', { class: 'btn ghost', onclick: () => { units = []; paint(); } }, t('installer.clear')),
          goBtn)].filter(Boolean));
    }

    paint();
    loadDrives(false);
    // los discos se actualizan solos mientras esta pantalla esta abierta (un USB que conectas, el espacio que queda)
    const timer = setInterval(() => { if (!driveBox.isConnected) { clearInterval(timer); return; } if (!document.hidden) loadDrives(true); }, 20000);
    if (arg && arg.paths) setTimeout(() => add(arg.paths), 30);

    // Historial: lo que se instalo, paso a GOD u ordeno, y donde quedo; "Comprobar" mira la consola
    const histBox = h('div', { class: 'hist' });
    async function paintHistory() {
      let hist = [];
      try { hist = await call(api.history.list()); } catch (_) { hist = []; }
      histBox.replaceChildren(...(!hist.length ? [h('p', { class: 'muted small' }, t('hist.empty'))] : hist.slice(0, 25).map((e) => {
        const res = h('div', { class: 'hist-items' });
        const paintItems = (verified) => {
          const byDest = new Map(((verified && verified.items) || []).map((v) => [v.dest, v]));
          res.replaceChildren(...(e.items || []).map((it) => {
            const v = byDest.get(it.dest);
            const st = v ? v.state : (it.error ? 'error' : null);
            return h('div', { class: 'hist-item' },
              st ? h('span', { class: `pill ${st === 'ok' ? 'good' : st === 'partial' ? 'warn' : 'off'}` }, icon(st === 'ok' ? 'ok' : 'warn'), t(`hist.s_${st}`)) : null,
              h('b', {}, it.name || '—'), it.type ? h('span', { class: 'badge' }, String(it.type).toUpperCase()) : null,
              it.dest ? h('small', { class: 'mono muted' }, it.dest) : null,
              it.error ? h('small', { class: 'warn' }, it.error) : null,
              !e.ok && it.dest && (st === 'partial' || st === 'ok') ? h('button', { class: 'btn small danger', onclick: async (ev) => {
                if (!(await App.confirm(t('hist.rmQ'), t('hist.rmB', { p: it.dest }), t('hist.rm'), { danger: true }))) return;
                ev.target.disabled = true;
                try { await call(api.history.removePartial({ id: e.id, dest: it.dest })); App.toast(t('hist.rmDone')); paintItems(await call(api.history.verify(e.id))); } catch (err) { App.toast(err.message, true); ev.target.disabled = false; }
              } }, icon('trash'), t('hist.rm')) : null);
          }));
        };
        paintItems(e.verified);
        const check = h('button', { class: 'btn', onclick: async () => {
          check.disabled = true;
          try { paintItems(await call(api.history.verify(e.id))); } catch (err) { App.toast(err.message, true); } finally { check.disabled = false; }
        } }, icon('search'), t('hist.check'));
        return h('div', { class: 'card hist-entry' },
          h('div', { class: 'row-head' }, h('div', {}, h('b', {}, t(`hist.k_${e.kind}`)), ' ', h('span', { class: `pill ${e.ok ? 'good' : 'off'}` }, e.ok ? t('hist.ok') : t('hist.fail')),
            h('div', { class: 'muted small' }, `${new Date(e.at).toLocaleString()}${e.bytes ? ` · ${App.size(e.bytes)}` : ''}${e.seconds ? ` · ${Math.round(e.seconds / 60)} min` : ''}${e.device === 'android' ? ` · ${t('hist.phone')}` : ''}`)), check),
          e.error ? h('p', { class: 'warn small' }, e.error) : null, res);
      })));
    }
    paintHistory();
    const offT = (p) => { if (p && /^(done|error|cancelled)$/.test(p.state) && histBox.isConnected) setTimeout(paintHistory, 600); };
    App._histRefresh = offT;
    if (!App._histHook && api.transfer && api.transfer.on) { App._histHook = true; api.transfer.on((p) => App._histRefresh && App._histRefresh(p)); }

    return h('div', {},
      App.pageHead(t('installer.title'), t('installer.sub')),
      hint, zone, list,
      h('section', { class: 'card', style: 'margin-top:14px' }, h('div', { class: 'row-head' }, h('h3', {}, t('installer.drivesT')), h('button', { class: 'btn ghost', onclick: () => loadDrives(true) }, icon('refresh'), t('installer.refresh'))), driveBox),
      barBox,
      h('section', { class: 'card', style: 'margin-top:14px' }, h('div', { class: 'row-head' }, h('h3', {}, t('hist.title')), h('button', { class: 'btn ghost', onclick: paintHistory }, icon('refresh'), t('installer.refresh'))), histBox),
      h('p', { class: 'muted', style: 'font-size:12.5px;margin-top:18px' }, t('installer.legal')));
  };
})();
