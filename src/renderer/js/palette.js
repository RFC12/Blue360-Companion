'use strict';
/*
 * Buscador del launcher: juegos y acciones en un solo cuadro (inicio y Ctrl+K / "/" en cualquier pantalla).
 * Escribe parte del nombre o el TitleID de un juego, o lo que quieres hacer ("apagar", "carátulas", "trucos"...).
 * Flechas para moverse, Enter para abrir, Esc para cerrar.
 */
(() => {
  const { api, h, t, call, icon } = App;

  const ACTIONS = () => [
    { icon: 'pad', label: t('nav.games'), keys: 'juegos games biblioteca library', run: () => App.go('games') },
    { icon: 'flow', label: t('play.switchBtn'), keys: 'cambiar juego switch abrir otro', run: () => { App.go('games'); setTimeout(() => App.quickSwitch && App.quickSwitch(), 400); } },
    { icon: 'home', label: t('power.aurora'), keys: 'aurora volver salir panel', run: () => App.rebootFlow && App.rebootFlow(false) },
    { icon: 'power', label: t('pw.title'), keys: 'apagar reiniciar energia power off reboot consola', run: () => App.powerSheet() },
    { icon: 'image', label: t('cov.tile'), keys: 'caratulas covers portadas aurora', run: () => App.go('consola', 'covers') },
    { icon: 'bolt', label: t('mnt.tile'), keys: 'trucos trainers caratulas todos mantenimiento', run: () => App.maintenance() },
    { icon: 'chart', label: t('nav.perf'), keys: 'fps rendimiento performance parches benchmark', run: () => App.go('perf') },
    { icon: 'download', label: t('home.tInstall'), keys: 'instalar install god xex tu dlc', run: () => App.go('install') },
    { icon: 'folder', label: t('home.tFiles'), keys: 'archivos files ftp explorar discos', run: () => App.go('files') },
    { icon: 'store', label: t('home.tStore'), keys: 'tienda store temas skins homebrew', run: () => App.go('store') },
    { icon: 'gear', label: 'DashLaunch', keys: 'dashlaunch launch.ini plugins ajustes consola', run: () => App.go('consola', 'dashlaunch') },
    { icon: 'tv', label: t('cm.title'), keys: 'modo consola tv mando pantalla completa', run: () => App.consoleMode() },
    { icon: 'chip', label: 'Blue360', keys: 'blue360 bluetooth plugins memoria', run: () => App.go('blue360') },
    { icon: 'gear', label: t('nav.settings'), keys: 'ajustes settings idioma tema avisos', run: () => App.go('settings') },
  ];
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  /** Puntuación simple: empieza por > palabra que empieza por > contiene > letras en orden. */
  function score(text, q) {
    const s = norm(text);
    if (!q) return 0;
    if (s.startsWith(q)) return 100;
    if (s.split(/[\s:\-·]+/).some((w) => w.startsWith(q))) return 80;
    if (s.includes(q)) return 60;
    if (q.length < 3) return 0;
    let i = 0; for (const ch of s) { if (ch === q[i]) i++; if (i === q.length) return 20; }
    return 0;
  }

  /** Cuadro de búsqueda con resultados. opts: { onDone } (se llama al elegir algo). */
  App.searchBox = ({ onDone = () => {}, autofocus = false, suggest = false } = {}) => {
    let games = [];
    const input = h('input', { type: 'search', placeholder: t('pal.placeholder'), 'aria-label': t('pal.placeholder'), autocomplete: 'off', spellcheck: 'false' });
    const list = h('div', { class: 'pal-list', role: 'listbox', hidden: true });
    const wrap = h('div', { class: 'pal' }, h('div', { class: 'pal-field' }, icon('search'), input, h('kbd', { class: 'pal-kbd' }, App.isAndroid ? '' : 'Ctrl K')), list);
    let rows = []; let sel = 0;
    call(api.library.get()).then((lib) => { games = (lib.items || []).filter((g) => !App.isApp(g)); }).catch(() => {});
    const choose = (r) => { if (!r) return; list.hidden = true; input.value = ''; onDone(); r.run(); };
    const paint = () => {
      const q = norm(input.value.trim());
      if (!q && !suggest) { list.hidden = true; rows = []; return; }
      // el juego en marcha tambien (aunque la biblioteca aun no lo tenga), y se busca por nombre oficial y de carpeta
      const run = App.state.live && App.state.live.running && !App.state.live.running.isDash ? App.state.live.running : null;
      const pool = run && run.titleId && !games.some((g) => (g.titleId || '').toUpperCase() === String(run.titleId).toUpperCase())
        ? [...games, App.runningGame(run)] : games;
      let gm0 = !q ? [] : pool.map((g) => ({ g, s: Math.max(score(g.officialName || g.name, q), score(g.name, q), score(g.titleId, q) ? 90 : 0) })).filter((x) => x.s);
      // letras sueltas en orden solo si no hay nada mejor (antes «assas» sacaba «Spyglass»)
      if (gm0.some((x) => x.s >= 60)) gm0 = gm0.filter((x) => x.s >= 60);
      const gm = gm0.sort((a, b) => b.s - a.s).slice(0, 7)
        .map(({ g }) => ({ kind: 'game', g, label: g.officialName || g.name || g.titleId, run: () => App.go('games', { open: g.path, game: g }) }));
      const ac = (!q ? ACTIONS().slice(0, 8) : ACTIONS().map((a) => ({ ...a, s: Math.max(score(a.label, q), score(a.keys, q)) })).filter((a) => a.s).sort((a, b) => b.s - a.s).slice(0, 5))
        .map((a) => ({ kind: 'action', ...a }));
      rows = [...gm, ...ac];
      sel = 0;
      list.hidden = false;
      if (!rows.length) { list.replaceChildren(h('div', { class: 'pal-empty muted' }, t('pal.none'))); return; }
      const section = (label) => h('div', { class: 'pal-sec' }, label);
      const node = (r, i) => {
        const el = h('button', { class: 'pal-row', role: 'option', onclick: () => choose(r), onmouseenter: () => { sel = i; mark(); } },
          r.kind === 'game' ? h('span', { class: 'pal-thumb' }) : h('span', { class: 'pal-ico' }, icon(r.icon)),
          h('span', { class: 'pal-label' }, r.label),
          r.kind === 'game' ? h('span', { class: `badge ${r.g.kind}` }, App.kindLabel(r.g.kind)) : h('span', { class: 'pal-hint' }, t('pal.action')));
        if (r.kind === 'game') App.art(r.g.titleId).then((a) => { if (a && a.cover) el.firstChild.append(h('img', { src: a.cover, alt: '', 'data-art-tid': r.g.titleId, decoding: 'async' })); }).catch(() => {});
        return el;
      };
      list.replaceChildren(...(gm.length ? [section(t('pal.games')), ...gm.map((r, i) => node(r, i))] : []),
        ...(ac.length ? [section(t('pal.actions')), ...ac.map((r, i) => node(r, gm.length + i))] : []));
      mark();
    };
    const mark = (scroll) => list.querySelectorAll('.pal-row').forEach((el, i) => { el.classList.toggle('on', i === sel); el.setAttribute('aria-selected', String(i === sel)); if (i === sel && scroll) el.scrollIntoView({ block: 'nearest' }); });
    list.addEventListener('mousedown', (e) => e.preventDefault()); // elegir con el raton sin perder el foco
    // se pinta cuando paras de escribir (borrar rapido en el movil ya no traba el cuadro)
    let pTimer = 0;
    input.addEventListener('input', () => { clearTimeout(pTimer); pTimer = setTimeout(paint, App.isAndroid ? 120 : 40); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { sel = Math.min(rows.length - 1, sel + 1); mark(true); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); mark(true); e.preventDefault(); }
      else if (e.key === 'Enter') { clearTimeout(pTimer); paint(); choose(rows[sel]); e.preventDefault(); }
      else if (e.key === 'Escape') { if (input.value) { input.value = ''; paint(); } else onDone(); }
    });
    input.addEventListener('blur', () => setTimeout(() => { if (!suggest && !wrap.contains(document.activeElement)) list.hidden = true; }, 150));
    input.addEventListener('focus', () => { if (input.value || suggest) paint(); });
    if (autofocus) setTimeout(() => { input.focus(); if (suggest) paint(); }, 50);
    wrap.focusInput = () => input.focus();
    return wrap;
  };

  /** Buscador flotante (Ctrl+K o "/" desde cualquier pantalla). */
  App.openPalette = () => {
    App.sheet((close) => h('div', { class: 'pal-sheet' }, App.searchBox({ onDone: close, autofocus: true, suggest: true })));
  };
  document.addEventListener('keydown', (e) => {
    const typing = /^(input|textarea|select)$/i.test((e.target && e.target.tagName) || '') || (e.target && e.target.isContentEditable);
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); App.openPalette(); }
    else if (e.key === '/' && !typing && !document.querySelector('dialog[open]') && !document.querySelector('#shell[hidden]')) { e.preventDefault(); App.openPalette(); }
  });
})();
