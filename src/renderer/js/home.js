'use strict';
/* Inicio: carrusel 3D de tus juegos, mosaicos de acceso rapido y el estado de Blue360. */
(() => {
  const { api, h, t, call, icon } = App;

  function tile(opts) {
    const el = h('button', { class: 'tile' + (opts.hero ? ' hero' : ''), onclick: opts.run },
      icon(opts.icon),
      h('div', {}, opts.big ? h('div', { class: 't-big' }, opts.big) : null, h('div', { class: 't-title' }, opts.title), h('div', { class: 't-sub' }, opts.sub)));
    App.tilt(el, el, 6);
    el.style.transform = 'perspective(800px) rotateX(var(--rx,0deg)) rotateY(var(--ry,0deg))';
    return el;
  }

  App.views.home = async () => {
    App.dropTarget = null;
    const lib = await call(api.library.get()).catch(() => ({ items: [] }));
    const games = (lib.items || []).filter((g) => g.kind !== 'xex' || !/\/apps\//i.test(g.path));
    const root = h('div', {});

    // Carrusel con los juegos de la biblioteca guardada (sin esperar a escanear)
    if (games.length) {
      const shown = games.slice(0, 40);
      root.append(App.coverflow(shown, { start: Math.floor(shown.length / 2), onOpen: (g) => App.go('games', { open: g.path }) }));
    } else {
      root.append(h('div', { class: 'callout info' }, icon('pad'), h('div', {}, h('b', {}, t('home.noLib')), h('p', {}, t('home.noLibSub')))));
    }

    const tiles = h('div', { class: 'tiles' },
      tile({ hero: true, icon: 'pad', big: games.length ? String(games.length) : '', title: t('home.tGames'), sub: games.length ? t('home.tGamesSub', { when: lib.scannedAt ? lib.scannedAt.slice(0, 10) : '' }) : t('home.tGamesScan'), run: () => App.go('games', games.length ? null : { scan: true }) }),
      tile({ icon: 'download', title: t('home.tInstall'), sub: t('home.tInstallSub'), run: () => App.go('install') }),
      tile({ icon: 'folder', title: t('home.tFiles'), sub: t('home.tFilesSub'), run: () => App.go('files') }),
      tile({ icon: 'store', title: t('home.tStore'), sub: t('home.tStoreSub'), run: () => App.go('store') }),
      tile({ icon: 'palette', title: t('home.tThemes'), sub: t('home.tThemesSub'), run: () => App.go('settings') }));

    const status = h('div', { class: 'card status-card' }, h('h3', {}, 'Blue360'), App.loading());
    root.append(h('div', { class: 'hub' }, tiles, status));

    call(api.console.status()).then((st) => {
      let kind; let title; let sub;
      if (st.conflicts.length) { kind = 'bad'; title = t('home.conflict'); sub = t('home.conflictSub'); }
      else if (!st.plugin) { kind = 'warn'; title = t('home.missing'); sub = t('home.missingSub'); }
      else if (st.inLaunchIni !== 'activo') { kind = 'warn'; title = t('home.inactive'); sub = t('home.inactiveSub'); }
      else { kind = 'good'; title = t('home.ok'); sub = t('home.okSub', { ini: st.iniPath }); }
      const pill = (ok, txt, cls) => h('span', { class: 'pill ' + (cls || (ok ? 'ok' : 'off')) }, txt);
      status.replaceChildren(
        h('h3', {}, 'Blue360'),
        h('div', { class: `verdict ${kind}` }, icon(kind === 'good' ? 'ok' : kind === 'bad' ? 'x' : 'warn'), h('div', {}, h('h2', {}, title), h('p', {}, sub))),
        h('div', { class: 'status-row' }, h('span', { class: 'muted' }, t('home.plugin')), st.plugin ? h('span', {}, App.size(st.plugin.size)) : pill(false, t('home.none'))),
        h('div', { class: 'status-row' }, h('span', { class: 'muted' }, t('home.line')),
          st.inLaunchIni === 'activo' ? pill(true, t('home.active')) : st.inLaunchIni === 'desactivado' ? pill(false, t('home.disabled'), 'warn') : pill(false, t('home.no'))),
        h('div', { class: 'status-row' }, h('span', { class: 'muted' }, t('home.ini')), h('span', { class: 'mono' }, st.iniPath || '—')),
        h('div', { class: 'status-row' }, h('span', { class: 'muted' }, 'xbdm'), App.state.xbdm ? pill(true, t('xbdm.on')) : pill(false, t('xbdm.off'), 'warn')),
        h('div', { style: 'margin-top:12px' }, h('button', { class: 'btn primary', onclick: () => App.go('blue360') }, t('home.review'))));
    }).catch((err) => status.replaceChildren(h('h3', {}, 'Blue360'), App.errorBox(err)));
    return root;
  };

  /* ---------- Carrusel 3D reutilizable ---------- */
  App.coverflow = (games, { onOpen, start = 0 } = {}) => {
    let idx = Math.min(start, games.length - 1);
    const stage = h('div', { class: 'flow-stage' });
    const cap = h('div', { class: 'flow-caption' }, h('h3'), h('p'));
    const nodes = games.map((g, i) => {
      const n = h('div', { class: 'flow-item', role: 'button', tabindex: '-1', 'aria-label': g.officialName || g.name || g.titleId }, App.coverEl(g));
      n.addEventListener('click', () => { if (i === idx) onOpen && onOpen(g); else { idx = i; layout(); } });
      stage.append(n);
      return n;
    });
    function layout() {
      nodes.forEach((n, i) => {
        const d = i - idx;
        const a = Math.abs(d);
        let tr;
        if (d === 0) tr = 'translateX(-50%) translateZ(70px)';
        else tr = `translateX(calc(-50% + ${Math.sign(d) * (150 + (a - 1) * 70)}px)) translateZ(${-a * 40}px) rotateY(${-Math.sign(d) * 55}deg)`;
        n.style.transform = tr;
        n.style.zIndex = String(100 - a);
        n.style.opacity = a > 6 ? '0' : String(1 - a * 0.08);
        n.style.filter = d === 0 ? 'none' : `brightness(${Math.max(0.45, 0.85 - a * 0.07)})`;
        n.classList.toggle('center', d === 0);
        n.style.pointerEvents = a > 6 ? 'none' : '';
      });
      const g = games[idx];
      cap.firstChild.textContent = g.officialName || g.name || g.titleId || '';
      cap.lastChild.textContent = [App.kindLabel(g.kind), g.titleId, g.path.split('/')[1]].filter(Boolean).join('  ·  ');
    }
    const move = (d) => { idx = Math.max(0, Math.min(games.length - 1, idx + d)); layout(); };
    const flow = h('div', { class: 'flow', tabindex: '0', 'aria-label': t('games.flow') },
      stage, cap,
      h('div', { class: 'flow-nav l' }, h('button', { class: 'icon-btn', onclick: () => move(-1), 'aria-label': t('common.prev') }, icon('back'))),
      h('div', { class: 'flow-nav r' }, h('button', { class: 'icon-btn', onclick: () => move(1), 'aria-label': t('common.next') }, icon('fwd'))));
    flow.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') { move(-1); e.preventDefault(); }
      if (e.key === 'ArrowRight') { move(1); e.preventDefault(); }
      if (e.key === 'Enter' && onOpen) onOpen(games[idx]);
    });
    let wheelLock = 0;
    flow.addEventListener('wheel', (e) => {
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (Math.abs(d) < 4 || Date.now() < wheelLock) return;
      e.preventDefault();
      wheelLock = Date.now() + 120;
      move(d > 0 ? 1 : -1);
    }, { passive: false });
    let sx = null;
    flow.addEventListener('pointerdown', (e) => { sx = e.clientX; });
    flow.addEventListener('pointerup', (e) => { if (sx !== null && Math.abs(e.clientX - sx) > 40) move(e.clientX < sx ? 1 : -1); sx = null; });
    layout();
    flow.setIndex = (i) => { idx = i; layout(); };
    return flow;
  };
})();
