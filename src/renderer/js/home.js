'use strict';
/* Inicio: carrusel 3D de tus juegos, mosaicos de acceso rapido y el estado de Blue360. */
(() => {
  const { api, h, t, call, icon } = App;

  let statusAt = 0; let statusP = null;
  /** Estado de Blue360 en la consola: se lee como mucho una vez por minuto y un poco despues de abrir el inicio. */
  App.cachedStatus = () => {
    if (statusP && Date.now() - statusAt < 60000) return statusP;
    statusAt = Date.now();
    statusP = new Promise((r) => setTimeout(r, 1200)).then(() => call(api.console.status()));
    statusP.catch(() => { statusAt = 0; });
    return statusP;
  };
  /** Nota de 0 a 5 (Xbox Live) -> estrellas, en medias. */
  const stars = (rating) => {
    const v = Math.round(rating * 2) / 2;
    return h('span', { class: 'stars', 'aria-label': `${v} / 5` }, ...[0, 1, 2, 3, 4].map((k) => h('i', { class: v >= k + 1 ? 'f' : v >= k + 0.5 ? 'h' : '' })));
  };
  /**
   * Ficha de Aurora (datos del Marketplace de Xbox): [chips, resumen]. full: resumen largo y fuente.
   */
  App.infoChips = (info, { full = false } = {}) => {
    const chips = h('div', { class: 'spot-meta' });
    if (info.rating) chips.append(h('span', { class: 'spot-score', title: t('info.raters', { n: (info.raters || 0).toLocaleString() }) }, stars(info.rating), h('b', {}, info.rating.toFixed(1).replace('.0', '')), h('small', {}, 'Xbox Live')));
    (info.genres || []).forEach((gen) => chips.append(h('span', { class: 'chip-g' }, t(`genre.${gen}`))));
    if (info.year) chips.append(h('span', { class: 'chip-g' }, String(info.year)));
    [...(info.developers || []), ...(info.publishers || [])].filter((v, i, a) => v && a.indexOf(v) === i).slice(0, 2).forEach((x) => chips.append(h('span', { class: 'muted small' }, x)));
    const sum = info.summary ? h('p', { class: 'spot-sum' + (full ? ' full' : '') }, info.summary) : null;
    const src = full ? h('span', { class: 'muted small' }, t('info.source')) : null;
    return full ? [chips, sum, src].filter(Boolean) : [chips, sum];
  };
  /** Fondo difuminado barato: la portada reducida a 24x16 en un canvas y estirada (sin filter: blur). */
  function blurBg(bg, cover) {
    const im = new Image();
    im.onload = () => {
      const wide = im.naturalWidth > im.naturalHeight * 1.15;
      const c = document.createElement('canvas'); c.width = 24; c.height = 16;
      const x = c.getContext('2d'); x.filter = 'brightness(0.5) saturate(1.2)';
      x.drawImage(im, wide ? im.naturalWidth / 2 : 0, 0, wide ? im.naturalWidth / 2 : im.naturalWidth, im.naturalHeight, 0, 0, 24, 16);
      try { bg.style.backgroundImage = `url("${c.toDataURL()}")`; bg.classList.remove('raw'); } catch (_) { bg.style.backgroundImage = `url("${cover}")`; bg.classList.add('raw'); }
    };
    im.src = cover;
  }
  /**
   * Destacado del inicio: el juego en marcha o, si no hay, va cambiando entre juegos de tu biblioteca con su resumen,
   * generos, ano y nota de la critica (Wikidata / Wikipedia; se guardan en el equipo).
   */
  /** El juego que corre en la consola como un juego de la biblioteca (aunque aun no este en ella). */
  App.runningGame = (r) => {
    const parts = String(r.path || '').split('/').filter(Boolean);
    const isPkg = /\/0000[0-9A-F]000\//i.test(r.path || '') || !/\.xex$/i.test(r.path || '');
    const folder = isPkg ? null : parts[parts.length - 2];
    return { path: r.path || '', titleId: String(r.titleId || '').toUpperCase(), name: folder || r.titleId, kind: isPkg ? (/000D0000/i.test(r.path || '') ? 'xbla' : 'god') : 'xex', running: true };
  };
  App.spotlight = (games, playing) => {
    const spot = h('div', { class: 'home-spot' });
    if (!games.length && !playing) return spot;
    const bg = h('div', { class: 'spot-bg', 'aria-hidden': 'true' });
    const coverBox = h('button', { class: 'spot-cover' });
    const kicker = h('span', { class: 'spot-kicker' });
    const name = h('b', { class: 'spot-name' });
    const meta = h('div', { class: 'spot-meta' });
    const summary = h('p', { class: 'spot-sum' });
    const openBtn = h('button', { class: 'btn primary small' });
    const nextBtn = h('button', { class: 'icon-btn spot-next', 'aria-label': t('common.next'), title: t('common.next') }, icon('fwd'));
    const copy = h('div', { class: 'spot-copy' }, kicker, name, meta, summary, h('div', { class: 'spot-btns' }, openBtn, playing ? null : nextBtn));
    spot.append(bg, coverBox, copy);
    // orden aleatorio, primero los que tienen nombre oficial (mas facil encontrar su ficha)
    const pool = games.slice().sort(() => Math.random() - 0.5).sort((a, b) => Number(!!b.officialName) - Number(!!a.officialName));
    let idx = 0; let timer = null; let token = 0;
    const show = (g, isPlaying) => {
      const my = ++token;
      spot.classList.add('swap');
      setTimeout(() => {
        if (my !== token) return;
        const title = g.officialName || g.name || g.titleId;
        coverBox.replaceChildren(App.coverEl(g));
        coverBox.onclick = () => App.go('games', { open: g.path, game: g });
        coverBox.setAttribute('aria-label', title);
        kicker.textContent = isPlaying ? t('play.now') : t('home3.featured');
        name.textContent = title;
        meta.replaceChildren(h('span', { class: `badge ${g.kind}` }, App.kindLabel(g.kind)));
        summary.textContent = '';
        summary.classList.add('loading');
        openBtn.replaceChildren(icon(isPlaying ? 'chart' : 'play'), t('home3.open'));
        openBtn.onclick = () => App.go('games', { open: g.path, game: g });
        spot.classList.remove('swap');
        if (App.perfTier !== 'low') App.art(g.titleId).then((a) => { if (my === token && a && a.cover) blurBg(bg, a.cover); }).catch(() => {});
        App.call(App.api.art.info({ titleId: g.titleId })).then((info) => {
          if (my !== token) return;
          summary.classList.remove('loading');
          if (!info) { summary.textContent = ''; return; }
          if (info.name && !g.officialName && (g.name === g.titleId || !g.name || /^[0-9A-F]{8}$/i.test(g.name))) name.textContent = info.name;
          const [chips, sum] = App.infoChips(info);
          meta.append(...chips.childNodes);
          summary.textContent = sum ? sum.textContent : '';
        }).catch(() => { if (my === token) { summary.classList.remove('loading'); summary.textContent = ''; } });
      }, spot.childElementCount && name.textContent ? 260 : 0);
    };
    const next = () => { idx = (idx + 1) % pool.length; show(pool[idx], false); };
    nextBtn.onclick = () => { next(); restart(); };
    const restart = () => {
      clearInterval(timer);
      if (playing || pool.length < 2) return;
      timer = setInterval(() => {
        if (!spot.isConnected) { clearInterval(timer); return; }
        if (document.hidden || spot.matches(':hover')) return;
        next();
      }, App.perfTier === 'low' ? 22000 : 14000);
    };
    if (playing) show(playing, true); else show(pool[0], false);
    restart();
    return spot;
  };

  // juego abierto o cerrado en la consola: el destacado del inicio lo muestra al momento
  document.addEventListener('game-change', (e) => {
    const old = document.querySelector('.home3 .home-spot');
    if (!old || !App.libraryIndex) return;
    const games = App.libraryIndex().filter((g) => !App.isApp(g));
    const r = e.detail.running;
    let pick = r ? (games.find((g) => g.path.toLowerCase() === String(r.path || '').toLowerCase()) || games.find((g) => (g.titleId || '').toUpperCase() === String(r.titleId || '').toUpperCase()) || null) : null;
    // un juego que la biblioteca aun no tiene: se muestra igual, con los datos de Aurora por su TitleID
    if (r && !pick && r.titleId) pick = App.runningGame(r);
    old.replaceWith(App.spotlight(games, pick));
  });
  App.views.home = async () => {
    App.dropTarget = { text: t('installer.dropText'), onDrop: (paths) => App.go('install', { paths }) };
    const lib = await call(api.library.get()).catch(() => ({ items: [] }));
    App.libCache = lib.items || [];
    const all = lib.items || [];
    const isApp = (g) => App.isApp(g);
    const games = all.filter((g) => !isApp(g));
    const count = (k) => all.filter((g) => g.kind === k && !isApp(g)).length;
    const conn = App.state.conn || {};

    const playing = App.state.live && App.state.live.running && !App.state.live.running.isDash ? App.state.live.running : null;
    // el juego abierto va siempre al destacado, aunque la biblioteca aun no lo tenga (sale con su caratula por TitleID)
    const pick = playing ? (games.find((g) => g.path.toLowerCase() === String(playing.path || '').toLowerCase())
      || games.find((g) => (g.titleId || '').toUpperCase() === String(playing.titleId || '').toUpperCase())
      || (playing.titleId ? App.runningGame(playing) : null)) : null;

    const dot = (on, label, id) => h('span', { class: 'hs' + (on ? ' on' : ''), id }, h('i'), label);
    const status = h('div', { class: 'home-status' },
      h('span', { class: 'mono hs-host' }, `${conn.host || ''} · ${conn.server || 'FTP'}`),
      dot(true, t('home2.ftpOn')), dot(App.state.xbdm, App.state.xbdm ? t('xbdm.on') : t('xbdm.off')), dot(false, 'Blue360 …', 'heroB360'));
    const act = (ic, label, run, cls = '') => h('button', { class: `qa ${cls}`, onclick: run }, icon(ic), h('span', {}, label));
    const actions = h('div', { class: 'home-actions' },
      games.length ? act('pad', t('home2.myGames'), () => App.go('games'), 'primary') : act('refresh', t('home2.scan'), () => App.go('games', { scan: true }), 'primary'),
      act('upload', t('add.title'), () => App.addToConsole()),
      act('flow', t('play.switchBtn'), () => { App.go('games'); setTimeout(() => App.quickSwitch && App.quickSwitch(), 400); }),
      act('image', t('cov.tile'), () => App.go('consola', 'covers')),
      act('bolt', t('mnt.tile'), () => App.maintenance()),
      act('home', t('home4.openAurora'), () => App.backToAurora()),
      act('refresh', t('home4.restartAurora'), () => App.restartAurora()),
      act('power', t('pw.short'), () => App.powerSheet()));

    const spot = App.spotlight(games, pick);

    const top = h('section', { class: 'home-top' },
      h('div', { class: 'home-main' },
        status,
        h('h1', {}, games.length ? t('home2.titleGames', { n: games.length }) : t('home2.title')),
        App.searchBox(),
        actions),
      spot);

    const root = h('div', { class: 'home home3' }, top);

    const mini = (tone, ic, title, sub, run) => h('button', { class: `mini-tile tone-${tone}`, onclick: run }, h('span', { class: 'mt-ico' }, icon(ic)), h('span', { class: 'mt-txt' }, h('b', {}, title), h('small', {}, sub)));
    root.append(h('div', { class: 'mini-tiles' },
        mini('green', 'tv', t('cm.title'), t('cm.tileSub'), () => App.consoleMode()),
        mini('green', 'chart', t('nav.perf'), t('home3.perfSub'), () => App.go('perf')),
        mini('blue', 'download', t('home.tInstall'), t('home.tInstallSub'), () => App.go('install')),
        mini('blue', 'folder', t('home.tFiles'), t('home.tFilesSub'), () => App.go('files')),
        mini('amber', 'store', t('home.tStore'), t('home.tStoreSub'), () => App.go('store')),
        mini('teal', 'chip', 'Blue360', t('home2.tB360'), () => App.go('blue360')),
        mini('violet', 'gear', 'DashLaunch', t('home3.dlSub'), () => App.go('consola', 'dashlaunch')),
        mini('violet', 'palette', t('home.tThemes'), t('home.tThemesSub'), () => App.go('settings'))));

    // opciones de consola, tambien a mano en el inicio
    if (App.consoleTabs) {
      root.append(h('div', { class: 'section-row' }, h('div', { class: 'section-title' }, t('pw.short')), h('button', { class: 'link-btn', onclick: () => App.go('consola') }, t('home4.allOptions'), icon('fwd'))),
        h('div', { class: 'opt-cards' }, App.consoleTabs.map(([k, label, ic]) => h('button', { class: 'opt-card', onclick: () => App.go('consola', k) }, icon(ic), h('span', {}, t(label))))));
    }
    // actualizaciones (TU) activas en Aurora
    const tuRow = h('div', { class: 'tu-strip', hidden: true });
    root.append(tuRow);
    App.activeTus && App.activeTus().then((act) => {
      if (!act || !tuRow.isConnected) return;
      const lib = App.libraryIndex ? App.libraryIndex() : [];
      const nameOf = (tu) => { const g = lib.find((x) => (x.titleId || '').toUpperCase() === tu.titleId); return g ? (g.officialName || g.name) : String(tu.name || tu.titleId).replace(/\s*Title Update.*$/i, ''); };
      tuRow.hidden = false;
      tuRow.replaceChildren(h('span', { class: 'tu-strip-label' }, icon('pkg'), act.length ? t('home4.tuActive', { n: act.length }) : t('home4.tuNone')),
        ...act.slice(0, 10).map((tu) => h('button', { class: 'chip-g', onclick: () => { const g = lib.find((x) => (x.titleId || '').toUpperCase() === tu.titleId); if (g) App.go('games', { open: g.path }); else App.go('consola', 'tus'); } }, `${nameOf(tu)} · TU ${tu.version}`)),
        h('button', { class: 'link-btn', onclick: () => App.go('consola', 'tus') }, t('home4.tuManage'), icon('fwd')));
    });


    if (games.length >= 3) {
      root.append(h('div', { class: 'section-row' }, h('div', { class: 'section-title' }, t('home2.library')), h('button', { class: 'link-btn', onclick: () => App.go('games') }, t('home3.seeAll', { n: games.length }), icon('fwd'))));
      // cada vez una seleccion distinta de tu biblioteca
      const pool = games.slice();
      for (let k = pool.length - 1; k > 0; k--) { const r = Math.floor(Math.random() * (k + 1)); [pool[k], pool[r]] = [pool[r], pool[k]]; }
      const shown = pool.slice(0, App.perfTier === 'low' ? 12 : App.perfTier === 'mid' ? 20 : 40);
      root.append(App.coverflow(shown, { start: Math.floor(shown.length / 2), autoplay: App.perfTier === 'high' ? 3200 : 5000, onOpen: (g) => App.go('games', { open: g.path }) }));
    }

    // cifras y perfil en una sola fila
    const strip = h('div', { class: 'home-strip' });
    if (all.length) {
      const pill = (n, label, tone) => h('button', { class: `sp-pill tone-${tone}`, onclick: () => App.go('games') }, h('b', {}, String(n)), h('span', {}, label));
      strip.append(h('div', { class: 'sp-pills' },
        pill(games.length, t('home2.sGames'), 'green'), pill(count('god'), 'GOD', 'lime'), pill(count('xex'), 'XEX', 'blue'),
        pill(count('xbla'), 'Arcade', 'amber'), pill(all.filter(isApp).length, t('home2.sApps'), 'violet')));
    }
    const prof = h('div', { class: 'profile-slot' });
    strip.append(prof);
    // perfil y estado de Blue360 despues de pintar (leen la consola y no deben retrasar las portadas)
    setTimeout(() => { if (prof.isConnected) prof.replaceWith(App.profileCard()); }, 900);
    root.append(strip);

    // portadas de Aurora (las que se ven en la consola, tambien las personalizadas), en segundo plano
    if (games.length) setTimeout(() => App.syncAuroraCovers(), 2500);
    App.cachedStatus().then((st) => {
      const c = root.querySelector('#heroB360');
      if (!c) return;
      const ok = st.plugin && st.inLaunchIni === 'activo' && !st.conflicts.length;
      c.className = 'hs' + (ok ? ' on' : ' warn');
      c.replaceChildren(h('i'), ok ? t('home2.b360ok') : st.plugin ? t('home2.b360check') : t('home2.b360none'));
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
        // oscurecer con una capa (opacidad, la compone la GPU) en vez de filter: brightness, que repinta cada caja
        n.style.setProperty('--dim', d === 0 ? '0' : String(Math.min(0.55, 0.15 + a * 0.07).toFixed(2)));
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
