'use strict';
/* Logros: aviso al conseguir uno (en tiempo real) y lista del juego en curso. */
(() => {
  const { api, h, t, call, icon } = App;
  App.achState = null;
  const queue = [];
  let showing = false;

  /** Dos notas cortas, suaves. Solo si la app esta en primer plano. */
  function chime() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const now = ctx.currentTime;
      [[784, 0], [1175, 0.12]].forEach(([f, d]) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sine'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, now + d);
        g.gain.exponentialRampToValueAtTime(0.12, now + d + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, now + d + 0.5);
        o.connect(g).connect(ctx.destination);
        o.start(now + d); o.stop(now + d + 0.55);
      });
      setTimeout(() => ctx.close(), 1200);
    } catch (_) { /* sin audio */ }
  }

  /* Estilo del aviso: tono de color, efecto de entrada, sonido y posición (se guarda en los ajustes) */
  const TONES = { xbox: '#5dc21e', gold: '#f2b632', blue: '#3a8dde', violet: '#9b6bff', red: '#ff5a5f', rainbow: 'rainbow' };
  const EFFECTS = ['slide', 'bounce', 'glow', 'burst', 'none'];
  const DEF_STYLE = { tone: 'xbox', effect: 'slide', sound: true, place: 'top' };
  App.achStyle = () => Object.assign({}, DEF_STYLE, App.state.achStyle || {});
  App.achStyleOptions = { tones: Object.keys(TONES), effects: EFFECTS };
  function styleEl(el, st) {
    el.className = `ach-pop fx-${st.effect} at-${st.place}` + (st.tone === 'rainbow' ? ' tone-rainbow' : '');
    el.style.setProperty('--ach', TONES[st.tone] && TONES[st.tone] !== 'rainbow' ? TONES[st.tone] : 'var(--accent)');
    el.querySelectorAll('.ach-spark').forEach((x) => x.remove());
    if (st.effect === 'burst' && App.state.motion !== false) {
      for (let i = 0; i < 14; i++) el.append(h('i', { class: 'ach-spark', style: `--a:${(i / 14) * 360}deg;--d:${40 + (i % 3) * 18}px;--t:${i * 18}ms` }));
    }
  }
  /** Aviso de ejemplo con el estilo elegido (Ajustes). */
  App.previewAchievement = () => {
    queue.push({ name: t('achs.sample'), gamerscore: 50, gamertag: 'Player1', unlockedCount: 12, total: 50, gamerscoreNow: 230, gamerscoreTotal: 1000 });
    next();
  };

  function next() {
    if (showing || !queue.length) return;
    showing = true;
    const ev = queue.shift();
    const el = App.$('#achPop');
    const st = App.achStyle();
    el.replaceChildren(
      h('div', { class: 'ach-icon' }, ev.icon ? h('img', { src: ev.icon, alt: '' }) : icon('medal')),
      h('div', { class: 'ach-text' },
        h('span', { class: 'ach-kicker' }, t('ach.unlocked', { gs: ev.gamerscore })),
        h('strong', {}, ev.name),
        h('span', { class: 'ach-sub' }, `${ev.gamertag} · ${ev.unlockedCount}/${ev.total} · ${ev.gamerscoreNow}/${ev.gamerscoreTotal} G`)));
    el.onclick = () => { el.hidden = true; showing = false; App.showAchievements(); };
    styleEl(el, st);
    el.hidden = false;
    el.classList.remove('out');
    if (!document.hidden && st.sound) chime();
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => { el.hidden = true; el.classList.remove('out'); showing = false; next(); }, App.state.motion ? 400 : 0);
    }, 6500);
  }

  api.achievements.on((ev) => {
    queue.push(ev);
    next();
    if (App.achState) call(api.achievements.get()).then((s) => { App.achState = s; document.dispatchEvent(new CustomEvent('ach-state', { detail: s })); }).catch(() => {});
  });
  api.achievements.onState((s) => { App.achState = s; document.dispatchEvent(new CustomEvent('ach-state', { detail: s })); });

  /** Perfil a mostrar: el que tiene datos de este juego. */
  App.achProfile = (s = App.achState) => (s && s.profiles ? s.profiles.find((p) => p.played) || null : null);

  /** Chip para la tarjeta "Jugando ahora". */
  App.achChip = () => {
    const p = App.achProfile();
    if (!p) return null;
    return h('button', { class: 'ach-chip', onclick: () => App.showAchievements(), title: t('ach.open') }, icon('medal'),
      h('span', {}, `${p.unlockedCount}/${p.total}`), h('span', { class: 'muted' }, `${p.gamerscore}/${p.gamerscoreTotal} G`));
  };

  App.showAchievements = async () => {
    let s = App.achState;
    if (!s || !s.titleId) { try { s = await call(api.achievements.refresh()); App.achState = s; } catch (_) { /* nada */ } }
    App.sheet(() => {
      const wrap = h('div', { class: 'ach-sheet' });
      const p = App.achProfile(s);
      if (!s || !s.titleId) {
        wrap.append(h('h3', {}, t('ach.title')), h('p', { class: 'muted' }, App.state.achievements === false ? t('ach.off') : t('ach.none')));
        return wrap;
      }
      const err = s.profiles.find((x) => x.error);
      if (!p) {
        wrap.append(h('h3', {}, t('ach.title')), h('p', { class: 'muted' }, err ? t('ach.readErr', { e: err.error }) : t('ach.notPlayed')));
        return wrap;
      }
      const pct = p.gamerscoreTotal ? Math.round((p.gamerscore / p.gamerscoreTotal) * 100) : 0;
      const filter = { v: 'all' };
      const list = h('div', { class: 'ach-list' });
      const paint = () => {
        const items = p.list.filter((a) => filter.v === 'all' || (filter.v === 'got' ? a.unlocked : !a.unlocked));
        items.sort((a, b) => (b.unlocked ? 1 : 0) - (a.unlocked ? 1 : 0) || String(b.unlockedAt || '').localeCompare(String(a.unlockedAt || '')) || a.id - b.id);
        list.replaceChildren(...items.map((a) => h('div', { class: 'ach-row' + (a.unlocked ? ' got' : '') },
          h('div', { class: 'ach-icon sm' }, a.icon ? h('img', { src: a.icon, alt: '', loading: 'lazy' }) : icon('medal')),
          h('div', { class: 'ach-text' }, h('strong', {}, a.name || t('ach.secret')), h('span', { class: 'muted' }, a.description || ''),
            a.unlockedAt ? h('span', { class: 'ach-date' }, new Date(a.unlockedAt).toLocaleString(App.state.lang === 'en' ? 'en' : 'es')) : null),
          h('b', { class: 'ach-gs' }, `${a.gamerscore} G`))));
      };
      const seg = h('div', { class: 'seg' }, [['all', t('ach.all')], ['got', t('ach.got')], ['left', t('ach.left')]].map(([v, l]) => h('button', {
        class: v === 'all' ? 'on' : '', onclick: (e) => { filter.v = v; seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === e.currentTarget)); paint(); },
      }, l)));
      paint();
      wrap.append(
        h('div', { class: 'ach-head' },
          h('div', {}, h('h3', {}, p.titleName || t('ach.title')), h('p', { class: 'muted' }, `${p.gamertag} · ${p.unlockedCount}/${p.total} ${t('ach.count')}`)),
          h('div', { class: 'ach-score' }, h('b', {}, `${p.gamerscore}`), h('span', {}, `/ ${p.gamerscoreTotal} G`))),
        h('div', { class: 'ach-bar' }, h('i', { style: `width:${pct}%` })),
        seg, list);
      return wrap;
    });
  };
})();
