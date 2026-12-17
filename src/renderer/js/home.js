'use strict';
/* Inicio: carrusel 3D de tus juegos, mosaicos de acceso rapido y el estado de Blue360. */
(() => {
  const { api, h, t, call, icon } = App;

  function tile(opts) {
    const el = h('button', { class: `tile tone-${opts.tone}`, onclick: opts.run },
      h('span', { class: 'tile-glyph' }, icon(opts.icon)),
      h('div', {}, h('div', { class: 't-title' }, opts.title), h('div', { class: 't-sub' }, opts.sub)),
      icon(opts.icon, 'tile-ghost'));
    App.tilt(el, el, 7);
    return el;
  }

  function stat(n, label, tone, onclick) {
    return h('button', { class: `stat tone-${tone}`, onclick }, h('b', {}, String(n)), h('span', {}, label));
  }

  App.views.home = async () => {
    App.dropTarget = { text: t('installer.dropText'), onDrop: (paths) => App.go('install', { paths }) };
    const lib = await call(api.library.get()).catch(() => ({ items: [] }));
    const all = lib.items || [];
    const isApp = (g) => App.isApp(g);
    const games = all.filter((g) => !isApp(g));
    const count = (k) => all.filter((g) => g.kind === k && !isApp(g)).length;
    const conn = App.state.conn || {};

    // Portada de fondo: mosaico de portadas reales si hay biblioteca
    const backdrop = h('div', { class: 'hero-backdrop', 'aria-hidden': 'true' });
    games.slice(0, App.perfTier === 'low' ? 0 : App.perfTier === 'mid' ? 8 : 18).forEach((g, i) => {
      const cell = h('div', { class: 'bd-cell', style: `animation-delay:${i * 90}ms` });
      App.art(g.titleId).then((a) => { if (a.cover) cell.append(h('img', { src: a.cover, alt: '' })); });
      backdrop.append(cell);
    });

    const chips = h('div', { class: 'hero-chips' },
      h('span', { class: 'hchip on' }, h('i', { class: 'dot on' }), t('home2.ftpOn')),
      h('span', { class: 'hchip' + (App.state.xbdm ? ' on' : '') }, h('i', { class: 'dot' + (App.state.xbdm ? ' on' : '') }), App.state.xbdm ? t('xbdm.on') : t('xbdm.off')),
      h('span', { class: 'hchip', id: 'heroB360' }, h('i', { class: 'dot' }), 'Blue360 …'));

    const hero = h('section', { class: 'hero' + (games.length ? ' with-art' : '') },
      backdrop,
      h('div', { class: 'hero-shade' }),
      h('div', { class: 'hero-copy' },
        h('div', { class: 'hero-kicker mono' }, `${conn.host || ''} · ${conn.server || 'FTP'}`),
        h('h1', {}, games.length ? t('home2.titleGames', { n: games.length }) : t('home2.title')),
        h('p', {}, games.length ? t('home2.subGames') : t('home2.sub')),
        chips,
        h('div', { class: 'hero-cta' },
          games.length
            ? h('button', { class: 'btn primary big', onclick: () => App.go('games') }, icon('pad'), t('home2.myGames'))
            : h('button', { class: 'btn primary big', onclick: () => App.go('games', { scan: true }) }, icon('refresh'), t('home2.scan')),
          h('button', { class: 'btn big glass', onclick: () => App.powerSheet() }, icon('power'), t('pw.short')))),
      h('div', { class: 'hero-orb', 'aria-hidden': 'true' },
        h('div', { class: 'orb big' }, h('div', { class: 'orb-ring' }, h('i'), h('i'), h('i'), h('i')), h('div', { class: 'orb-ring r2' }, h('i'), h('i'), h('i'), h('i')), h('img', { class: 'orb-logo', src: 'assets/logo.svg', alt: '' }))));

    const root = h('div', { class: 'home' }, hero);

    if (games.length >= 3) {
      root.append(h('div', { class: 'section-title' }, t('home2.library')));
      // cada vez una seleccion distinta de tu biblioteca
      const pool = games.slice();
      for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
      const shown = pool.slice(0, App.perfTier === 'low' ? 12 : App.perfTier === 'mid' ? 20 : 40);
      root.append(App.coverflow(shown, { start: Math.floor(shown.length / 2), autoplay: App.perfTier === 'low' ? 5000 : 3200, onOpen: (g) => App.go('games', { open: g.path }) }));
    }

    if (all.length) {
      root.append(h('div', { class: 'stats' },
        stat(games.length, t('home2.sGames'), 'green', () => App.go('games')),
        stat(count('god'), 'GOD', 'lime', () => App.go('games')),
        stat(count('xex'), 'XEX', 'blue', () => App.go('games')),
        stat(count('xbla'), 'Arcade', 'amber', () => App.go('games')),
        stat(all.filter(isApp).length, t('home2.sApps'), 'violet', () => App.go('games'))));
    }

    root.append(App.profileCard());
    root.append(h('div', { class: 'section-title' }, t('home2.quick')),
      h('div', { class: 'tiles' },
        tile({ tone: 'green', icon: 'tv', title: t('cm.title'), sub: t('cm.tileSub'), run: () => App.consoleMode() }),
        tile({ tone: 'green', icon: 'bolt', title: t('mnt.tile'), sub: t('mnt.tileSub'), run: () => App.maintenance() }),
        tile({ tone: 'blue', icon: 'image', title: t('cov.tile'), sub: t('cov.tileSub'), run: () => App.go('consola', 'covers') }),
        tile({ tone: 'green', icon: 'download', title: t('home.tInstall'), sub: t('home.tInstallSub'), run: () => App.go('install') }),
        tile({ tone: 'blue', icon: 'folder', title: t('home.tFiles'), sub: t('home.tFilesSub'), run: () => App.go('files') }),
        tile({ tone: 'amber', icon: 'store', title: t('home.tStore'), sub: t('home.tStoreSub'), run: () => App.go('store') }),
        tile({ tone: 'teal', icon: 'chip', title: 'Blue360', sub: t('home2.tB360'), run: () => App.go('blue360') }),
        tile({ tone: 'violet', icon: 'palette', title: t('home.tThemes'), sub: t('home.tThemesSub'), run: () => App.go('settings') })));

    call(api.console.status()).then((st) => {
      const c = root.querySelector('#heroB360');
      if (!c) return;
      const ok = st.plugin && st.inLaunchIni === 'activo' && !st.conflicts.length;
      c.className = 'hchip' + (ok ? ' on' : ' warn');
      c.replaceChildren(h('i', { class: 'dot' + (ok ? ' on' : '') }), ok ? t('home2.b360ok') : st.plugin ? t('home2.b360check') : t('home2.b360none'));
      c.style.cursor = 'pointer';
      c.addEventListener('click', () => App.go('blue360'));
    }).catch(() => {});
    return root;
  };

  /* ---------- Carrusel 3D reutilizable ---------- */
  App.coverflow = (games, { onOpen, start = 0, autoplay = 0 } = {}) => {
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
      // separacion segun el ancho: en ultrawide se ven mas cajas a cada lado
      const w = flow.clientWidth || 1200;
      const first = Math.max(150, w * 0.11);
      const step = Math.max(62, w * 0.05);
      const visible = Math.max(6, Math.floor((w / 2 - first) / step) + 2);
      nodes.forEach((n, i) => {
        const d = i - idx;
        const a = Math.abs(d);
        let tr;
        if (d === 0) tr = 'translateX(-50%) translateZ(70px)';
        else tr = `translateX(calc(-50% + ${Math.sign(d) * (first + (a - 1) * step)}px)) translateZ(${-a * 40}px) rotateY(${-Math.sign(d) * 55}deg)`;
        n.style.transform = tr;
        n.style.zIndex = String(100 - a);
        n.style.opacity = a > visible ? '0' : String(Math.max(0.2, 1 - a * (0.5 / visible)));
        n.style.filter = d === 0 ? 'none' : `brightness(${Math.max(0.45, 0.85 - a * 0.07)})`;
        n.classList.toggle('center', d === 0);
        n.style.pointerEvents = a > visible ? 'none' : '';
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
    requestAnimationFrame(layout);
    new ResizeObserver(() => layout()).observe(flow);
    layout();
    flow.setIndex = (i) => { idx = i; layout(); };
    // pasa solo de un juego a otro (vuelta al principio al llegar al final); se para mientras lo tocas o lo miras de cerca
    if (autoplay && games.length > 1) {
      let paused = 0;
      const hold = (ms) => { paused = Date.now() + ms; };
      ['pointerdown', 'wheel', 'keydown', 'focusin'].forEach((ev) => flow.addEventListener(ev, () => hold(9000), { passive: true }));
      flow.addEventListener('pointerenter', () => hold(4000));
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
      const timer = setInterval(() => {
        if (!flow.isConnected) { clearInterval(timer); return; }
        if (Date.now() < paused || document.hidden || reduce.matches || document.documentElement.classList.contains('no-motion')) return;
        idx = (idx + 1) % games.length; layout();
      }, autoplay);
    }
    return flow;
  };
})();
