'use strict';
/* Juegos: biblioteca con portadas, carrusel 3D, busqueda, filtros, ficha de juego y rutas de busqueda. */
(() => {
  const { api, h, t, call, icon } = App;
  let items = [];
  let mode = (() => { try { return localStorage.getItem('games.view') || 'grid'; } catch { return 'grid'; } })();
  let sortBy = (() => { try { return localStorage.getItem('games.sort') || 'name'; } catch { return 'name'; } })();
  let filter = 'all';
  let query = '';
  let scanning = false;

  const FILTERS = [['all', 'games.fAll'], ['xex', 'games.fXex'], ['god', 'games.fGod'], ['xbla', 'games.fXbla'], ['apps', 'games.fApps'], ['cheats', 'games.fCheats'], ['patches', 'games.fPatches']];
  const isApp = (g) => App.isApp(g);
  const title = (g) => g.officialName || g.name || g.titleId || '?';
  function visible() {
    const q = query.toLowerCase();
    const rec = sortBy === 'recent' ? recent() : [];
    return items.filter((g) => {
      if (filter === 'apps' && !isApp(g)) return false;
      if (filter === 'xex' && (g.kind !== 'xex' || isApp(g))) return false;
      if (filter === 'god' && g.kind !== 'god') return false;
      if (filter === 'xbla' && g.kind !== 'xbla') return false;
      if (filter === 'patches' && !App.hasPatches(g.titleId)) return false;
      if (filter === 'cheats' && !(g.titleId && App.trainerIds && App.trainerIds.has(g.titleId.toUpperCase()))) return false;
      if (q && !(`${title(g)} ${g.titleId || ''} ${g.path}`.toLowerCase().includes(q))) return false;
      return true;
    }).sort((a, b) => {
      if (sortBy === 'kind') { const k = String(a.kind).localeCompare(String(b.kind)); if (k) return k; }
      if (sortBy === 'recent') { const ra = rec.indexOf(a.path); const rb = rec.indexOf(b.path); const d = (ra < 0 ? 1e6 : ra) - (rb < 0 ? 1e6 : rb); if (d) return d; }
      return title(a).localeCompare(title(b), undefined, { numeric: true });
    });
  }

  function card(g, i) {
    const cov = App.coverEl(g);
    const b = h('button', { class: 'game appear', 'data-key': g.path, style: `animation-delay:${Math.min(i, 24) * 22}ms`, onclick: () => { App.linkEmit('open', { key: g.path }); openGame(g); }, onfocus: () => App.linkEmit('select', { key: g.path }), oncontextmenu: (e) => { e.preventDefault(); gameMenu(g, e.clientX, e.clientY); } },
      cov,
      h('div', { class: 'game-name' }, title(g)),
      h('div', { class: 'game-meta' }, h('span', { class: `badge ${g.kind}` }, App.kindLabel(g.kind)), g.disc ? h('span', {}, `${t('games.disc')} ${g.disc}`) : null, h('span', {}, g.path.split('/')[1])));
    App.tilt(b, cov, 14);
    return b;
  }

  /** Ultimo estado conocido de la consola (lo trae la cabecera cada pocos segundos). */
  const hint = () => {
    const live = App.state.live && App.state.live.running;
    return live && live.at ? live : (playing && playing.at ? playing : null);
  };

  /** Pregunta antes de cerrar un juego abierto, con la casilla "No volver a preguntar". */
  async function askSwitch(g, curName) {
    if (App.state.confirmSwitch === false) return true;
    const skip = h('input', { type: 'checkbox' });
    const body = h('div', {},
      h('p', {}, t('play.switchBody', { cur: curName, name: title(g) })),
      h('label', { class: 'check' }, skip, h('span', {}, t('play.dontAsk'))));
    const ok = await App.confirm(t('play.switchQ', { name: title(g) }), body, t('play.switch'));
    if (ok && skip.checked) { App.state.confirmSwitch = false; call(api.settings.set('confirmSwitch', false)).catch(() => {}); }
    return ok;
  }

  async function launch(g) {
    if (!(await App.needXbdm())) return;
    const cur = playing && !playing.isDash ? playing : null;
    const curName = cur ? nameOf(cur) : '';
    const pkg = g.kind !== 'xex';
    const hn = hint();
    if (pkg && hn && !hn.jrpc) {
      // GOD/Arcade necesitan JRPC2: se ofrece activarlo (desde Aurora) o abrirlo en Aurora
      if (await App.confirm(t('games.pkgTitle', { name: title(g) }), t('games.pkgNeedJrpc'), t(App.state.live.ftp === false ? 'power.aurora' : 'jrpc.add'))) {
        if (App.state.live.ftp === false) App.rebootFlow(false); else App.enableJrpc();
      }
      return;
    }
    if (cur && sameGame(cur, g)) { App.toast(t('play.already', { name: title(g) })); return; }
    // herramientas del sistema (particiones, instalador de DashLaunch, XeLL): aviso claro antes de abrir
    if (App.isRiskyTool(g) && !(await App.confirm(t('games.toolQ', { name: title(g) }), t('games.toolBody'), t('games.toolOpen'), { danger: true }))) return;
    // Sin juego abierto no se pregunta: abrir es inmediato y no se pierde nada
    if (cur && !(await askSwitch(g, curName))) return;
    try {
      App.toast(t(cur ? 'play.switching' : 'games.opening', { name: title(g) }));
      const r = await call(api.xbdm.launch(g.path, hn, { titleId: g.titleId, tool: App.isRiskyTool(g) }));
      App.toast(t(cur || pkg ? 'play.switched' : 'games.launched', { name: title(g) }));
      if (r && r.atStart) App.toast(t('pt.startDone', { n: r.writes, name: title(g) }));
      if (r && r.patchError) App.toast(t('pt.startFail', { e: r.patchError }), true);
      call(api.tvNotify.launched(title(g))).catch(() => {});
      if (r && r.now) { playing = { ...r.now, at: Date.now() }; paintPlaying(); }
      App.refreshLive();
      setTimeout(refreshPlaying, 3000);
    } catch (err) {
      if (err.code === 'LICENSE') licenseFix(g, err); else App.toast(err.message, true);
    }
  }

  /** Paquete con licencia de otra consola/perfil: se explica y se ofrece activar licpatch en DashLaunch. */
  async function licenseFix(g, err) {
    const body = h('div', {}, h('p', {}, t('games.licBody', { name: title(g) })), h('p', { class: 'muted small' }, t('games.licRisk')));
    if (!(await App.confirm(t('games.licTitle'), body, t('games.licFix')))) return;
    if (App.state.live.ftp === false) { App.toast(t('games.licNeedAurora'), true); return; }
    try {
      await call(api.consola.dlApply([{ section: 'Settings', key: 'licpatch', value: true }]));
      App.toast(t('games.licDone'));
      if (await App.confirm(t('cons.applyQ'), t('games.licReboot'), t('cons.reboot'))) {
        await call(api.consola.reboot({ cold: true })); App.toast(t('cons.rebooting')); App.awaitReboot();
      }
    } catch (e) { App.toast(e.message || String(err.message), true); }
  }
  /* ---------- Juego en curso y cambio rapido ---------- */
  let playing = null;
  let playBox = null;
  let pollTimer = null;
  const norm = (p) => (p || '').toLowerCase().replace(/\/+$/, '');
  function findGame(cur) {
    if (!cur) return null;
    const p = norm(cur.path);
    const dir = p.replace(/\/[^/]*$/, '');
    return items.find((g) => norm(g.path) === p)
      || items.find((g) => g.kind === 'xex' && norm(g.dir || g.path.replace(/\/[^/]*$/, '')) === dir)
      || (cur.titleId && items.find((g) => (g.titleId || '').toUpperCase() === cur.titleId))
      || null;
  }
  const sameGame = (cur, g) => { const f = findGame(cur); return f ? f === g : norm(cur.path) === norm(g.path); };
  const nameOf = (cur) => { const f = findGame(cur); if (f) return title(f); const parts = (cur.path || cur.consolePath || '').split(/[\\/]/).filter(Boolean); return parts.length > 1 ? parts[parts.length - 2] : (cur.titleId || '?'); };

  // juego abierto o cerrado: la tarjeta «Jugando ahora» de Juegos cambia al momento
  document.addEventListener('game-change', (e) => { playing = e.detail.running ? { ...e.detail.running, at: Date.now() } : null; paintPlaying(); });
  async function refreshPlaying() {
    if (!App.state.xbdm) { playing = null; paintPlaying(); return; }
    try { playing = await call(api.consola.running()); } catch (_) { playing = null; }
    if (!items.length) { try { items = (await call(api.library.get())).items || []; } catch (_) { /* nada */ } }
    paintPlaying();
  }

  function paintPlaying() {
    if (!playBox || !playBox.isConnected) return;
    playBox.textContent = '';
    if (!playing || playing.isDash || !playing.path) { playBox.hidden = true; return; }
    playBox.hidden = false;
    // si la biblioteca aun no lo tiene, igual: caratula y ficha por su TitleID
    const g = findGame(playing) || (playing.titleId && App.runningGame ? App.runningGame(playing) : null);
    const cover = g ? h('button', { class: 'np-open', 'aria-label': t('home3.open'), onclick: () => openGame(g) }, App.coverEl(g)) : h('div', { class: 'np-blank' }, icon('pad'));
    playBox.append(
      h('div', { class: 'np-cover' }, cover),
      h('div', { class: 'np-text' },
        h('span', { class: 'np-live' }, h('i'), t('play.now')),
        (() => { const el = h('strong', {}, nameOf(playing)); if (!findGame(playing) && playing.titleId) call(api.art.name(playing.titleId)).then((n) => { if (n) { el.textContent = n; if (g) g.officialName = n; } }).catch(() => {}); return el; })(),
        h('span', { class: 'muted mono' }, playing.titleId ? `${playing.titleId} · ${playing.path}` : playing.path),
        App.achChip && App.achChip()),
      h('div', { class: 'np-actions' },
        h('button', { class: 'btn primary', onclick: quickSwitch }, icon('flow'), t('play.switchBtn')),
        playing.titleId && (App.hasPatches(playing.titleId) || (App.trainerIds && App.trainerIds.has(playing.titleId.toUpperCase())))
          ? h('button', { class: 'btn', onclick: () => cheatsSheet(playing, g) }, icon('bolt'), t('play.cheats')) : null,
        h('button', { class: 'btn ghost', onclick: () => App.rebootFlow(false) }, icon('home'), t('play.exit'))));
  }

  /** Trucos y parches del juego en marcha, sin salir de el. */
  function cheatsSheet(run, g) {
    const tid = run.titleId.toUpperCase();
    App.sheet((close) => h('div', { class: 'cheats-sheet' },
      h('h2', {}, t('play.cheatsTitle', { name: nameOf(run) })),
      App.hasPatches(tid) ? App.patchBox({ live: true, titleId: tid }) : null,
      App.trainerIds && App.trainerIds.has(tid) ? App.trainerBox(tid) : null,
      h('div', { class: 'actions' }, h('span', { class: 'grow' }), h('button', { class: 'btn ghost', onclick: close }, t('common.close')))));
  }

  /** Selector rapido: busca otro juego y lo abre cerrando el actual. */
  function quickSwitch() {
    App.sheet((close) => {
      let q = '';
      const list = h('div', { class: 'qs-list' });
      const input = h('input', { type: 'search', placeholder: t('games.search'), autofocus: true });
      function paint() {
        const ql = q.toLowerCase();
        const pool = items
          .filter((g) => !playing || !sameGame(playing, g))
          .filter((g) => !/\/(aurora|fsd|freestyle)[^/]*\//i.test(g.path)) // Aurora tiene su propio boton
          .filter((g) => !ql || `${title(g)} ${g.titleId || ''}`.toLowerCase().includes(ql))
          .sort((a, b) => title(a).localeCompare(title(b), undefined, { numeric: true }))
          .slice(0, 60);
        list.replaceChildren(...pool.map((g) => h('button', { class: 'qs-item' + (g.kind === 'xex' || (hint() && hint().jrpc) ? '' : ' pkg'), onclick: () => { close(); launch(g); } },
          h('div', { class: 'qs-cover' }, App.coverEl(g)),
          h('span', { class: 'qs-name' }, title(g)),
          h('span', { class: `badge ${g.kind}` }, App.kindLabel(g.kind)),
          g.kind === 'xex' || (hint() && hint().jrpc) ? null : h('span', { class: 'muted', style: 'font-size:12px' }, t('play.needJrpc')))));
        if (!pool.length) list.append(h('p', { class: 'muted' }, t('games.noMatch')));
      }
      input.addEventListener('input', () => { q = input.value; paint(); });
      paint();
      setTimeout(() => input.focus(), 50);
      return h('div', {},
        h('h3', {}, t('play.pickTitle')),
        h('p', { class: 'muted' }, playing && !playing.isDash ? t('play.pickSub', { cur: nameOf(playing) }) : t('play.pickSubIdle')),
        h('div', { class: 'search', style: 'margin:10px 0' }, icon('search'), input),
        list);
    });
  }
  App.quickSwitch = quickSwitch;
  // la cabecera consulta la consola cada pocos segundos: se reutiliza para la tarjeta "Jugando ahora"
  document.addEventListener('ach-state', () => paintPlaying());
  document.addEventListener('live-state', (e) => { if (playBox && playBox.isConnected) { playing = e.detail.running; paintPlaying(); } });

  App.libraryIndex = () => (items.length ? items : App.libCache || []);
  App.launchXex = (path, name) => launch({ kind: 'xex', path, name });
  App.launchGame = (g) => launch(g);

  App.explainXbdm = () => App.xbdmWizard();

  function gameMenu(g, x, y) {
    App.menu(x, y, [
      { icon: 'play', label: t('games.launch'), run: () => launch(g) },
      { icon: 'info', label: t('games.details'), run: () => openGame(g) },
      { icon: 'folder', label: t('games.openFolder'), run: () => App.go('files', { path: g.dir }) },
      { icon: 'pkg', label: t('games.addTu'), run: () => App.go('install', { hint: g.titleId }) },
      g.titleId ? { icon: 'image', label: t('cov.change'), run: () => changeCover(g) } : null,
      g.kind === 'xex' && !isApp(g) ? { icon: 'sync', label: t('god.one'), run: () => App.toGodSheet([g.path]) } : null,
    ].filter(Boolean));
  }

  /**
   * Pasar juegos XEX de la consola a GOD: se elige cuales (los que no se pueden, con el motivo), se avisa de que la
   * carpeta XEX se borra cuando el GOD ya esta comprobado, y la biblioteca y Aurora se actualizan solas.
   */
  /** Ordenar: cada GOD/Arcade a Content\0000000000000000\<TitleID>\<tipo> y carpetas XEX con nombre de verdad. */
  App.organizeSheet = async () => {
    let moves = [];
    try { moves = await call(api.library.organizePlan()); } catch (err) { App.toast(err.message, true); return; }
    if (!moves.length) { App.toast(t('org.none')); return; }
    const chosen = new Set(moves.map((m, i) => i));
    App.sheet((close) => {
      const go = h('button', { class: 'btn primary big' }, icon('folder'), t('org.go', { n: chosen.size }));
      const refresh = () => { go.disabled = !chosen.size; go.replaceChildren(icon('folder'), t('org.go', { n: chosen.size })); };
      const rows = moves.map((m, i) => {
        const cb = h('input', { type: 'checkbox', checked: true });
        cb.addEventListener('change', () => { if (cb.checked) chosen.add(i); else chosen.delete(i); refresh(); });
        return h('label', { class: 'lp-row good org-row' }, h('span', { class: 'lp-check' }, cb),
          h('span', { class: 'org-txt' }, h('b', {}, m.name, ' ', h('span', { class: `badge ${m.kind === 'folder' ? 'xex' : 'god'}` }, m.kind === 'folder' ? 'XEX' : 'GOD')),
            h('small', { class: 'mono muted' }, m.from), h('small', { class: 'mono' }, `→ ${m.to}`)), h('span'));
      });
      go.addEventListener('click', async () => {
        close();
        try {
          const r = await call(api.library.organize({ moves: moves.filter((_, i) => chosen.has(i)) }));
          App.toast(t('org.done', { n: r.done.length }) + (r.failed.length ? ` · ${t('org.failed', { n: r.failed.length })}` : ''), !!r.failed.length);
          if (r.failed.length) App.sheet((c2) => h('div', {}, h('h3', {}, t('org.failedT')), r.failed.map((x) => h('div', { class: 'callout warn' }, icon('warn'), h('div', {}, h('b', {}, x.name), h('p', { class: 'small' }, x.reason)))), h('button', { class: 'btn', onclick: c2 }, t('common.ok'))));
          App.go('games');
        } catch (err) { App.toast(err.message, true); }
      });
      refresh();
      return h('div', { class: 'lp' },
        h('div', { class: 'lp-head' }, h('h3', {}, t('org.title')), h('p', { class: 'muted small' }, t('org.sub'))),
        h('div', { class: 'lp-list' }, rows),
        h('div', { class: 'lp-foot' }, h('span'), h('div', { class: 'toolbar' }, h('button', { class: 'btn ghost', onclick: close }, t('common.cancel')), go)));
    });
  };

  App.toGodSheet = async (preselect = null) => {
    let list = [];
    try { list = await call(api.library.toGodCheck()); } catch (err) { App.toast(err.message, true); return; }
    if (!list.length) { App.toast(t('god.none')); return; }
    const chosen = new Set((preselect || []).filter((p) => list.some((x) => x.path === p && !x.reason)));
    App.sheet((close) => {
      const del = h('input', { type: 'checkbox', checked: true });
      const go = h('button', { class: 'btn primary big' }, icon('sync'), t('god.go', { n: chosen.size }));
      const refresh = () => { go.disabled = !chosen.size; go.replaceChildren(icon('sync'), t('god.go', { n: chosen.size })); };
      const rows = list.sort((a, b) => (a.reason ? 1 : 0) - (b.reason ? 1 : 0) || String(a.name).localeCompare(String(b.name))).map((x) => {
        const cb = h('input', { type: 'checkbox', checked: chosen.has(x.path), disabled: !!x.reason });
        cb.addEventListener('change', () => { if (cb.checked) chosen.add(x.path); else chosen.delete(x.path); refresh(); });
        return h('label', { class: 'lp-row' + (x.reason ? '' : ' good') },
          h('span', { class: 'lp-check' }, cb),
          h('span', { class: 'lp-name' }, icon('xex'), h('span', {}, x.name || x.path), x.titleId ? h('small', { class: 'mono muted' }, x.titleId) : null),
          h('small', { class: x.reason ? 'muted' : 'ok' }, x.reason || ''));
      });
      const all = h('button', { class: 'btn ghost', onclick: () => { list.filter((x) => !x.reason).forEach((x) => chosen.add(x.path)); rows.forEach((r) => { const c = r.querySelector('input'); if (!c.disabled) c.checked = true; }); refresh(); } }, t('god.all'));
      go.addEventListener('click', async () => {
        if (del.checked && !(await App.confirm(t('god.confirmT'), t('god.confirmB', { n: chosen.size }), t('god.go', { n: chosen.size }), { danger: true }))) return;
        close();
        try {
          const r = await call(api.library.toGod({ paths: [...chosen], deleteOld: del.checked }));
          const ok = r.results.filter((x) => x.ok);
          const bad = r.results.filter((x) => !x.ok);
          App.sheet((c2) => h('div', {}, h('h3', {}, t('god.doneT', { n: ok.length })),
            ok.map((x) => h('div', { class: 'callout good' }, icon('ok'), h('div', {}, h('b', {}, x.name), h('p', { class: 'mono muted small' }, x.dest), x.removed ? h('p', { class: 'small' }, t('god.freed', { size: App.size(x.size) })) : null))),
            bad.map((x) => h('div', { class: 'callout warn' }, icon('warn'), h('div', {}, h('b', {}, x.path.split('/').slice(-2, -1)[0]), h('p', { class: 'small' }, x.reason)))),
            h('p', { class: 'muted small' }, t('god.aurora')),
            h('div', { class: 'toolbar' }, h('button', { class: 'btn primary', onclick: () => { c2(); App.go('games'); } }, t('common.ok')))));
        } catch (err) { if (!/cancelad/i.test(err.message)) App.toast(err.message, true); }
      });
      refresh();
      return h('div', { class: 'lp' },
        h('div', { class: 'lp-head' }, h('h3', {}, t('god.title')), h('p', { class: 'muted small' }, t('god.sub'))),
        h('div', { class: 'toolbar' }, all),
        h('div', { class: 'lp-list' }, rows),
        h('label', { class: 'callout info xex-god' }, del, h('div', {}, h('b', {}, t('god.delT')), h('p', { class: 'small' }, t('god.delSub')))),
        h('div', { class: 'lp-foot' }, h('span'), h('div', { class: 'toolbar' }, h('button', { class: 'btn ghost', onclick: close }, t('common.cancel')), go)));
    });
  };

  /** Elegir carátula (XboxUnity, buscador o imagen propia), guardarla en la app y ponerla en Aurora. */
  async function changeCover(g) {
    const v = await App.pickCoverVariant(g.titleId, title(g));
    if (!v) return;
    App.toast(t('cov.changed'));
    if (v.cover) await App.applyCoverToAurora(g.titleId, v.cover).catch((e) => App.toast(e.message, true));
    App.go('games');
  }

  // abiertos hace poco (para ordenar por «Recientes»)
  const recent = () => { try { return JSON.parse(localStorage.getItem('games.recent') || '[]'); } catch { return []; } };
  const markRecent = (g) => { try { const r = recent().filter((p) => p !== g.path); r.unshift(g.path); localStorage.setItem('games.recent', JSON.stringify(r.slice(0, 60))); } catch {} };
  function openGame(g) {
    markRecent(g);
    App.sheet((close) => {
      const cover = App.coverEl(g);
      // tocar la portada tambien abre el cambio de carátula
      const wrap = h('button', { class: 'detail-cover', style: 'perspective:900px', title: t('cov.change'), 'aria-label': t('cov.change'), onclick: () => { if (g.titleId) { close(); setTimeout(() => changeCover(g), 120); } } }, cover, g.titleId ? h('span', { class: 'detail-cover-hint' }, icon('image'), t('cov.change')) : null);
      App.tilt(wrap, cover, 10);
      return h('div', { class: 'detail' }, wrap,
        h('div', {},
          h('span', { class: `badge ${g.kind}` }, App.kindLabel(g.kind)),
          h('h2', {}, title(g)),
          g.officialName && g.name && g.officialName !== g.name ? h('p', { class: 'muted' }, g.name) : null,
          App.isApp(g) ? null : infoBox(g),
          App.isApp(g) || !g.titleId ? null : App.tuBox(g),
          h('dl', {},
            h('dt', {}, 'TitleID'), h('dd', { class: 'mono' }, g.titleId || '—'),
            h('dt', {}, t('games.path')), h('dd', { class: 'mono' }, g.path),
            g.disc ? [h('dt', {}, t('games.disc')), h('dd', {}, g.disc)] : null,
            null),
          g.titleId && App.hasPatches(g.titleId) ? App.patchBox({ titleId: g.titleId, path: g.path, kind: g.kind === 'xex' ? 'xex' : 'package', launch: (p) => { close(); launch({ ...g, path: p }); } }) : null,
          g.titleId ? App.trainerBox(g.titleId) : null,
          h('div', { class: 'actions' },
            h('button', { class: 'btn primary', onclick: () => { close(); launch(g); } }, icon('play'), t('games.launch')),
            h('button', { class: 'btn', onclick: () => { close(); App.go('files', { path: g.dir }); } }, icon('folder'), t('games.openFolder')),
            h('button', { class: 'btn', onclick: () => { close(); App.go('install', { hint: g.titleId }); } }, icon('pkg'), t('games.addTu')),
            g.kind === 'xex' && !isApp(g) ? h('button', { class: 'btn', onclick: () => { close(); App.toGodSheet([g.path]); } }, icon('sync'), t('god.one')) : null,
            g.titleId ? h('button', { class: 'btn', onclick: () => { close(); setTimeout(() => changeCover(g), 120); } }, icon('image'), t('cov.change')) : null,
            g.titleId ? h('button', { class: 'btn ghost', onclick: () => api.app.open('https://xboxunity.net/') }, icon('link'), 'XboxUnity') : null,
            h('span', { class: 'grow' }),
            h('button', { class: 'btn ghost', onclick: close }, t('common.close')))));
    });
  }

  /** Ficha del juego en el detalle: la de Aurora (Xbox Marketplace): nota de Xbox Live, genero, ano, estudio y resumen. */
  function infoBox(g) {
    const box = h('div', { class: 'game-info' }, h('p', { class: 'spot-sum loading' }));
    call(api.art.info({ titleId: g.titleId })).then((info) => {
      if (!info || (!info.summary && !info.rating && !(info.genres || []).length && !info.year)) { box.remove(); return; }
      box.replaceChildren(...App.infoChips(info, { full: true }));
    }).catch(() => box.remove());
    return box;
  }

  async function rootsSheet() {
    let r;
    try { r = await call(api.library.roots()); } catch (err) { App.toast(err.message, true); return; }
    const hidden = new Set(r.hidden);
    const custom = [...r.custom];
    App.sheet((close) => {
      const list = h('div', { class: 'roots' });
      const paint = () => {
        list.textContent = '';
        for (const p of r.defaults) {
          const cb = h('input', { type: 'checkbox', checked: !hidden.has(p) });
          cb.addEventListener('change', () => { if (cb.checked) hidden.delete(p); else hidden.add(p); });
          list.append(h('label', { class: 'root-row' }, cb, h('span', { class: 'mono' }, p), h('span', { class: 'pill' }, t('games.rootDefault'))));
        }
        custom.forEach((p, i) => list.append(h('div', { class: 'root-row' }, icon('folder'), h('span', { class: 'mono' }, p),
          h('button', { class: 'icon-btn small', 'aria-label': t('common.remove'), onclick: () => { custom.splice(i, 1); paint(); } }, icon('close')))));
      };
      paint();
      const input = h('input', { placeholder: '/Usb0/MisJuegos', spellcheck: 'false' });
      return h('div', {},
        h('h3', {}, t('games.roots')),
        h('p', { class: 'muted' }, t('games.rootsSub')),
        list,
        h('div', { class: 'toolbar', style: 'margin-top:12px' }, input,
          h('button', { class: 'btn', onclick: () => { const v = input.value.trim().replace(/\\/g, '/').replace(/\/$/, ''); if (v) { custom.push(v.startsWith('/') ? v : `/${v}`); input.value = ''; paint(); } } }, icon('plus'), t('games.addRoot')),
          h('button', { class: 'btn ghost', onclick: async () => {
            close();
            App.go('files', { pick: async (p) => { custom.push(p); await call(api.library.setRoots({ custom, hidden: [...hidden] })); App.go('games', { scan: true }); } });
          } }, icon('folder'), t('games.browseRoot'))),
        h('div', { class: 'dialog-actions' },
          h('button', { class: 'btn ghost', onclick: close }, t('common.cancel')),
          h('button', { class: 'btn primary', onclick: async () => { await call(api.library.setRoots({ custom, hidden: [...hidden] })); close(); App.go('games', { scan: true }); } }, t('games.saveScan'))));
    });
  }

  // juegos que aparecen o desaparecen de la consola (la app la revisa sola): aviso y lista al dia
  api.library.onChanged(async (ch) => {
    try { items = (await call(api.library.get())).items || []; App.libCache = items; } catch (_) { return; }
    const nm = (l) => l.slice(0, 3).map((x) => x.name).join(', ') + (l.length > 3 ? ` +${l.length - 3}` : '');
    if (ch.added.length) App.toast(t('lib.added', { n: ch.added.length, list: nm(ch.added) }));
    if (ch.removed.length) App.toast(t('lib.removed', { n: ch.removed.length, list: nm(ch.removed) }));
    const cur = App.state.current;
    if ((cur === 'games' || cur === 'home') && !document.querySelector('dialog[open]') && (ch.added.length || ch.removed.length)) App.go(cur);
  });
  App.views.games = async (arg = {}) => {
    try { mode = localStorage.getItem('games.view') || mode; sortBy = localStorage.getItem('games.sort') || sortBy; } catch {}
    App.dropTarget = null;
    if (!App.trainerIds) App.loadTrainerIds();
    if (!App._patchIdsLoaded) { App._patchIdsLoaded = true; App.loadPatchIds(); }
    const lib = await call(api.library.get());
    items = lib.items || [];
    const root = h('div', {});
    const body = h('div', {});
    const scanbar = h('div', { class: 'scanbar' });
    const search = h('input', { type: 'search', placeholder: t('games.search'), value: query });
    // Buscar no rehace la biblioteca a cada tecla (con 200 juegos el movil se quedaba trabado al borrar):
    // se espera a que pares de escribir y las tarjetas ya hechas se reutilizan.
    let qTimer = 0;
    const onQuery = () => {
      clearTimeout(qTimer);
      qTimer = setTimeout(() => { if (query === search.value) return; query = search.value; paint(); App.linkEmit('filter', { cat: filter, q: query }); }, App.isAndroid ? 180 : 90);
    };
    search.addEventListener('input', onQuery);
    search.addEventListener('search', onQuery);
    const chips = h('div', { class: 'chips' }, FILTERS.map(([k, label]) => h('button', { class: 'chip' + (filter === k ? ' on' : ''), 'data-cat': k, onclick: (e) => { filter = k; chips.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === e.currentTarget)); paint(); App.linkEmit('filter', { cat: filter, q: query }); } }, t(label))));
    // lo mismo hecho desde el otro dispositivo (enlace PC <-> movil)
    App.gamesRemote = {
      filter: ({ cat, q }) => {
        if (cat && FILTERS.some(([k]) => k === cat)) { filter = cat; chips.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c.dataset.cat === cat)); }
        if (typeof q === 'string') { query = q; search.value = q; }
        paint();
      },
      open: (key) => { const g = items.find((x) => x.path === key); if (g) openGame(g); },
      select: (key) => { const el = root.querySelector(`.game[data-key="${CSS.escape(key)}"]`); if (el) { el.classList.add('remote-sel'); setTimeout(() => el.classList.remove('remote-sel'), 1600); el.scrollIntoView({ block: 'nearest', behavior: App.state.motion ? 'smooth' : 'auto' }); } },
    };
    const VIEWS = [['grid', 'grid', t('games.grid')], ['compact', 'tiles', t('games.compact')], ['list', 'list', t('games.list')], ['flow', 'flow', t('games.flow')]];
    const seg = h('div', { class: 'seg', role: 'group', 'aria-label': t('games.view') }, VIEWS.map(([m, ic, label]) =>
      h('button', { class: mode === m ? 'on' : '', 'aria-label': label, title: label, onclick: (e) => { mode = m; try { localStorage.setItem('games.view', m); } catch {} seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === e.currentTarget)); paint(); } }, icon(ic))));
    const sortSel = h('select', { class: 'sort-sel', 'aria-label': t('games.sort'), title: t('games.sort'), onchange: (e) => { sortBy = e.target.value; try { localStorage.setItem('games.sort', sortBy); } catch {} paint(); } },
      [['name', t('games.sortName')], ['kind', t('games.sortKind')], ['recent', t('games.sortRecent')]].map(([v, l]) => h('option', { value: v, selected: sortBy === v }, l)));
    const scanBtn = h('button', { class: 'btn primary', onclick: () => (scanning ? call(api.library.cancel()) : doScan()) }, icon('refresh'), t('games.scan'));

    const head = App.pageHead(t('games.title'), items.length ? t('games.count', { n: items.length }) : t('games.sub'),
        h('div', { class: 'search' }, icon('search'), search), seg, sortSel,
        h('button', { class: 'btn ghost', onclick: rootsSheet }, icon('folder'), t('games.roots')),
        h('button', { class: 'btn ghost', onclick: () => App.toGodSheet() }, icon('sync'), t('god.tool')),
        h('button', { class: 'btn ghost', onclick: () => App.organizeSheet() }, icon('folder'), t('org.tool')), scanBtn);
    playBox = h('div', { class: 'now-playing', hidden: true });
    clearInterval(pollTimer);
    pollTimer = setInterval(() => { if (!playBox.isConnected) { clearInterval(pollTimer); return; } if (!document.hidden) refreshPlaying(); }, 10000);
    refreshPlaying();
    root.append(head, playBox,
      h('div', { class: 'toolbar', style: 'margin-bottom:14px' }, chips, h('span', { class: 'grow' }), App.powerBar()),
      scanbar, body);

    const cards = new WeakMap();
    function paint() {
      const list = visible();
      body.textContent = '';
      if (!items.length && !scanning) {
        body.append(h('div', { class: 'empty' }, icon('pad'), h('h3', {}, t('games.none')), h('p', {}, t('games.noneSub')), h('button', { class: 'btn primary big', onclick: doScan }, icon('refresh'), t('games.scan'))));
        return;
      }
      if (!list.length) { body.append(h('div', { class: 'empty' }, icon('search'), h('p', {}, t('games.noMatch')))); return; }
      if (mode === 'flow') body.append(App.coverflow(list, { onOpen: openGame }));
      const shelf = h('div', { class: 'shelf' + (mode === 'list' ? ' list' : mode === 'compact' ? ' compact' : '') });
      const frag = document.createDocumentFragment();
      list.forEach((g, i) => {
        let el = cards.get(g);
        if (!el) { el = card(g, i); cards.set(g, el); } else el.classList.remove('appear'); // sin animar otra vez
        frag.append(el);
      });
      shelf.append(frag);
      body.append(shelf);
    }

    async function doScan() {
      scanning = true;
      scanBtn.replaceChildren(icon('close'), t('games.stop'));
      const fresh = [];
      items = [];
      body.textContent = '';
      const shelf = h('div', { class: 'shelf' });
      body.append(shelf);
      const offItem = api.library.onItem((g) => { fresh.push(g); items = fresh; if (matches(g)) shelf.append(card(g, 0)); });
      const offStatus = api.library.onStatus((p) => { scanbar.replaceChildren(h('div', { class: 'scan-ring busy', style: 'width:18px;height:18px' }, h('i'), h('i'), h('i'), h('i')), t('games.scanning'), h('span', { class: 'mono' }, p)); });
      try {
        const r = await call(api.library.scan());
        items = r.items;
        scanbar.replaceChildren(t(r.cancelled ? 'games.scanStopped' : 'games.scanDone', { n: r.items.length, r: r.roots.length }));
      } catch (err) {
        scanbar.replaceChildren(h('span', { style: 'color:var(--danger)' }, err.message));
      } finally {
        offItem(); offStatus();
        scanning = false;
        scanBtn.replaceChildren(icon('refresh'), t('games.scan'));
        const subEl = head.querySelector('p');
        if (subEl) subEl.textContent = t('games.count', { n: items.length });
        paint();
        App.syncAuroraCovers(true);
      }
    }
    const matches = (g) => visible().includes(g) || (filter === 'all' && !query);

    paint();
    if (arg && arg.scan) setTimeout(doScan, 50);
    if (arg && arg.open) {
      const g = items.find((x) => x.path === arg.open) || items.find((x) => x.path.toLowerCase() === String(arg.open).toLowerCase())
        || (arg.game && arg.game.titleId ? items.find((x) => (x.titleId || '').toUpperCase() === arg.game.titleId.toUpperCase()) : null) || arg.game || null;
      if (g) setTimeout(() => openGame(g), 60);
    }
    return root;
  };
})();
