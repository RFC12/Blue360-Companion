'use strict';
/*
 * Modo consola: pantalla completa al estilo del panel de Xbox 360, para usar con el mando (o el teclado / la pantalla
 * tactil). Arriba tu perfil (imagen de jugador, gamertag y gamerscore); pestañas Juegos, Logros y Consola.
 *   LB / RB  cambiar de pestaña        cruceta / stick  moverse        A  abrir / jugar
 *   B        atras / salir             Y               ficha del juego  Start  salir
 * Teclado: flechas, Intro, Escape, Q/E para las pestañas.
 */
(() => {
  const { api, h, t, call, icon } = App;
  const TABS = ['games', 'ach', 'console'];
  let st = null;

  function bg(src) {
    if (!st) return;
    st.bg.style.backgroundImage = src ? `url("${src}")` : '';
  }
  function select(i) {
    const items = st.items;
    if (!items.length) return;
    st.idx = Math.max(0, Math.min(items.length - 1, i));
    items.forEach((el, k) => el.classList.toggle('sel', k === st.idx));
    const el = items[st.idx];
    el.scrollIntoView({ block: 'nearest', inline: 'center', behavior: App.state.motion ? 'smooth' : 'auto' });
    st.caption.textContent = el.dataset.label || '';
    const img = el.querySelector('.face.front img, img');
    bg(img ? img.src : null);
  }
  async function paintTab() {
    const tab = TABS[st.tab];
    st.tabsEl.querySelectorAll('button').forEach((b, k) => b.classList.toggle('on', k === st.tab));
    st.row.replaceChildren(App.loading());
    st.items = []; st.idx = 0;
    let els = [];
    if (tab === 'games') {
      let items = App.libraryIndex ? App.libraryIndex() : [];
      if (!items.length) items = ((await call(api.library.get()).catch(() => ({ items: [] }))).items) || [];
      items = items.filter((g) => !/\/(aurora|fsd|freestyle)[^/]*\//i.test(g.path) && !App.isApp(g)).sort((a, b) => (a.officialName || a.name || '').localeCompare(b.officialName || b.name || '', undefined, { numeric: true }));
      els = items.map((g) => {
        const b = h('button', { class: 'cm-item', 'data-label': g.officialName || g.name || g.titleId }, App.coverEl(g));
        b._act = () => { close(); App.launchGame(g); };
        b._info = () => { close(); App.go('games', { open: g.path }); };
        return b;
      });
      if (!els.length) els = [h('div', { class: 'cm-empty' }, t('cm.noGames'))];
    } else if (tab === 'ach') {
      const list = await App.profiles().catch(() => []);
      const p = list.find((x) => !x.error);
      els = p ? p.titles.map((tt) => {
        const b = h('button', { class: 'cm-item', 'data-label': `${tt.name} · ${tt.unlocked}/${tt.total} · ${tt.gamerscore}/${tt.gamerscoreTotal} G` },
          App.coverEl({ titleId: tt.titleId, name: tt.name }), h('div', { class: 'cm-prog' }, h('i', { style: `width:${tt.total ? Math.round(tt.unlocked / tt.total * 100) : 0}%` })));
        b._act = () => App.profileGameSheet(p, tt);
        return b;
      }) : [h('div', { class: 'cm-empty' }, t('prof.none'))];
    } else {
      const act = (ic, label, fn) => { const b = h('button', { class: 'cm-item cm-tile', 'data-label': label }, icon(ic), h('span', {}, label)); b._act = fn; return b; };
      els = [
        act('home', t('cm.aurora'), () => App.rebootFlow(false)),
        act('chart', t('cm.perf'), () => { close(); App.go('perf'); }),
        act('medal', t('prof.title'), () => { close(); App.go('profile'); }),
        act('bolt', t('mnt.tile'), () => { close(); App.maintenance(); }),
        act('refresh', t('cm.reboot'), () => App.rebootFlow(true)),
        act('close', t('cm.exit'), () => close()),
      ];
    }
    st.row.replaceChildren(...els);
    st.items = els.filter((e) => e.tagName === 'BUTTON');
    st.items.forEach((el, k) => el.addEventListener('click', () => { if (st.idx === k) el._act && el._act(); else select(k); }));
    select(0);
  }
  function move(dx) { select(st.idx + dx); }
  function tabTo(d) { st.tab = (st.tab + d + TABS.length) % TABS.length; paintTab(); }
  function act() { const el = st.items[st.idx]; if (el && el._act) el._act(); }
  function info() { const el = st.items[st.idx]; if (el && el._info) el._info(); }

  function onKey(e) {
    if (!st || document.querySelector('dialog[open]')) return;
    const k = e.key;
    if (k === 'ArrowRight' || k === 'ArrowDown') move(1);
    else if (k === 'ArrowLeft' || k === 'ArrowUp') move(-1);
    else if (k === 'Enter' || k === ' ') act();
    else if (k === 'Escape' || k === 'Backspace') close();
    else if (k === 'q' || k === 'Q' || k === 'PageUp') tabTo(-1);
    else if (k === 'e' || k === 'E' || k === 'PageDown') tabTo(1);
    else if (k === 'y' || k === 'Y') info();
    else return;
    e.preventDefault();
  }
  /* mando (Gamepad API): se lee solo mientras el modo consola esta abierto */
  const held = {};
  function pad() {
    if (!st) return;
    st.raf = requestAnimationFrame(pad);
    if (document.querySelector('dialog[open]')) return;
    const gp = (navigator.getGamepads ? [...navigator.getGamepads()] : []).find(Boolean);
    if (!gp) return;
    const now = performance.now();
    const ax = gp.axes[0] || 0;
    const pressed = {
      left: (gp.buttons[14] && gp.buttons[14].pressed) || ax < -0.6, right: (gp.buttons[15] && gp.buttons[15].pressed) || ax > 0.6,
      up: (gp.buttons[12] && gp.buttons[12].pressed) || (gp.axes[1] || 0) < -0.6, down: (gp.buttons[13] && gp.buttons[13].pressed) || (gp.axes[1] || 0) > 0.6,
      a: gp.buttons[0] && gp.buttons[0].pressed, b: gp.buttons[1] && gp.buttons[1].pressed, y: gp.buttons[3] && gp.buttons[3].pressed,
      lb: gp.buttons[4] && gp.buttons[4].pressed, rb: gp.buttons[5] && gp.buttons[5].pressed, start: gp.buttons[9] && gp.buttons[9].pressed,
    };
    const fire = (k, fn, repeat) => {
      if (!pressed[k]) { held[k] = 0; return; }
      if (!held[k]) { held[k] = now + 380; fn(); } else if (repeat && now > held[k]) { held[k] = now + 110; fn(); }
    };
    fire('left', () => move(-1), true); fire('right', () => move(1), true); fire('up', () => move(-1), true); fire('down', () => move(1), true);
    fire('a', act); fire('b', close); fire('y', info); fire('lb', () => tabTo(-1)); fire('rb', () => tabTo(1)); fire('start', close);
  }

  function clock(el) { const tick = () => { el.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }; tick(); return setInterval(tick, 15000); }

  async function open() {
    if (st) return;
    const bgEl = h('div', { class: 'cm-bg' });
    const tabsEl = h('div', { class: 'cm-tabs' }, TABS.map((k, i) => h('button', { onclick: () => { st.tab = i; paintTab(); } }, t(`cm.t.${k}`))));
    const row = h('div', { class: 'cm-row' });
    const caption = h('div', { class: 'cm-caption' });
    const clk = h('span', { class: 'cm-clock' });
    const me = h('div', { class: 'cm-me' }, App.profileCard());
    const playing = App.state.live && App.state.live.running && !App.state.live.running.isDash ? h('span', { class: 'cm-playing' }, icon('pad'), App.state.live.running.name || t('cm.playing')) : null;
    const root = h('div', { class: 'cm', role: 'dialog', 'aria-label': t('cm.title') }, bgEl,
      h('div', { class: 'cm-top' }, me, h('span', { class: 'grow' }), playing, clk, h('button', { class: 'icon-btn', 'aria-label': t('cm.exit'), onclick: () => close() }, icon('close'))),
      tabsEl, row, caption,
      h('div', { class: 'cm-help' }, h('span', {}, h('kbd', {}, 'A'), ' ', t('cm.hA')), h('span', {}, h('kbd', {}, 'B'), ' ', t('cm.hB')), h('span', {}, h('kbd', {}, 'Y'), ' ', t('cm.hY')), h('span', {}, h('kbd', {}, 'LB'), h('kbd', {}, 'RB'), ' ', t('cm.hLR'))));
    document.body.append(root);
    st = { root, bg: bgEl, tabsEl, row, caption, tab: 0, idx: 0, items: [], clock: clock(clk), raf: 0 };
    document.addEventListener('keydown', onKey, true);
    st.raf = requestAnimationFrame(pad);
    if (!App.isAndroid && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
    await paintTab();
  }
  function close() {
    if (!st) return;
    cancelAnimationFrame(st.raf); clearInterval(st.clock);
    document.removeEventListener('keydown', onKey, true);
    st.root.remove(); st = null;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }
  App.consoleMode = open;
  // con el mando conectado, pulsar el boton central/Start abre el modo consola
  window.addEventListener('gamepadconnected', () => { if (!App.state.conn) return; App.toast(t('cm.padHint')); });
})();
