'use strict';
/* Ajustes: temas, animaciones, idioma, datos guardados y diagnostico del FTP. */
(() => {
  const { api, h, t, call, icon } = App;

  const THEMES = () => [
    ['xbox', 'Xbox 360', ['#0e1710', '#182a1d', '#5dc21e', '#107c10']],
    ['nxe', 'NXE', ['#e9eee9', '#ffffff', '#107c10', '#5dc21e']],
    ['midnight', t('settings.thMidnight'), ['#0f1218', '#1a202b', '#3fd98a', '#5865f2']],
    ['blue360', 'Blue360', ['#0c1424', '#15223a', '#4c9bff', '#5dc21e']],
    ['contrast', t('settings.thContrast'), ['#000000', '#0a0a0a', '#7cfc00', '#ffffff']],
  ];

  function preview([bg, surface, accent, accent2]) {
    return h('div', { class: 'prev', style: `background:${bg}` },
      h('i', { style: `left:10px;top:10px;width:46px;height:6px;background:${accent};box-shadow:0 0 8px ${accent}` }),
      h('i', { style: `left:10px;top:24px;width:58px;height:42px;background:${surface}` }),
      h('i', { style: `left:74px;top:24px;width:30px;height:42px;background:${accent2};opacity:.85` }),
      h('i', { style: `left:110px;top:24px;width:30px;height:42px;background:${surface}` }));
  }

  App.views.settings = async () => {
    App.dropTarget = null;
    const s = await call(api.settings.get());
    const info = await call(api.app.info());
    const themes = h('div', { class: 'themes' }, THEMES().map(([id, name, colors]) => h('button', {
      class: 'theme-card' + (App.state.theme === id ? ' on' : ''),
      onclick: async (e) => {
        App.state.theme = id;
        App.applyTheme();
        themes.querySelectorAll('.theme-card').forEach((c) => c.classList.toggle('on', c === e.currentTarget));
        await call(api.settings.set('theme', id));
      },
    }, preview(colors), h('b', {}, name))));

    const motion = h('input', { type: 'checkbox', checked: App.state.motion });
    motion.addEventListener('change', async () => { App.state.motion = motion.checked; App.applyTheme(); await call(api.settings.set('motion', motion.checked)); });

    const scale = h('div', { class: 'seg' }, [['auto', t('settings.scaleAuto')], ['1', '100%'], ['1.25', '125%'], ['1.5', '150%'], ['1.75', '175%']].map(([v, l]) => h('button', {
      class: (App.state.scale || 'auto') === v ? 'on' : '',
      onclick: async (e) => { App.state.scale = v; App.applyScale(); scale.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === e.currentTarget)); await call(api.settings.set('scale', v)); },
    }, l)));
    const lang = h('div', { class: 'seg' }, ['es', 'en'].map((l) => h('button', { class: App.state.lang === l ? 'on' : '', onclick: async () => { App.state.lang = l; await call(api.settings.lang(l)); App.applyStatic(); App.go('settings'); } }, l === 'es' ? 'Español' : 'English')));

    const diag = h('div', { class: 'diag', hidden: true });
    const diagBtn = h('button', { class: 'btn ghost', onclick: async () => {
      const r = await call(api.ftp.log());
      diag.textContent = r.lines.join('\n') || t('settings.diagEmpty');
      diag.hidden = false;
      diag.scrollTop = diag.scrollHeight;
    } }, icon('doc'), t('settings.diagShow'));

    const auto = h('input', { type: 'checkbox', checked: s.autoUpdate });
    auto.addEventListener('change', async () => { App.state.autoUpdate = auto.checked; await call(api.update.setAuto(auto.checked)); });
    const checkBtn = h('button', { class: 'btn primary', onclick: async () => { checkBtn.disabled = true; await App.checkUpdates({ silent: false }); checkBtn.disabled = false; } }, icon('refresh'), t('upd.check'));

    const toggle = (key, label, sub) => {
      const cb = h('input', { type: 'checkbox', checked: s[key] !== false });
      cb.addEventListener('change', async () => { App.state[key] = cb.checked; await call(api.settings.set(key, cb.checked)); });
      return h('label', { class: 'check big' }, cb, h('span', {}, h('b', {}, label), h('small', { class: 'muted' }, sub)));
    };
    const play = h('section', { class: 'card' }, h('h3', {}, t('settings.play')),
      toggle('autoConnect', t('settings.autoConnect'), t('settings.autoConnectSub')),
      toggle('confirmSwitch', t('settings.confirmSwitch'), t('settings.confirmSwitchSub')),
      toggle('achievements', t('settings.achievements'), t('settings.achievementsSub')));

    return h('div', {}, App.pageHead(t('settings.title')), h('div', { class: 'settings' },
      play,
      notifyPosCard(),
      achStyleCard(),
      App.linkCard(),
      h('section', { class: 'card' }, h('h3', {}, t('upd.title')), h('p', { class: 'muted' }, t('upd.sub', { v: info.version })),
        h('div', { class: 'toolbar' }, checkBtn, h('label', { class: 'check' }, auto, t('upd.auto')))),
      h('section', { class: 'card' }, h('h3', {}, t('settings.theme')), h('p', { class: 'muted' }, t('settings.themeSub')), themes),
      h('section', { class: 'card' }, h('h3', {}, t('settings.motion')), h('label', { class: 'check' }, motion, t('settings.motionSub'))),
      h('section', { class: 'card' }, h('h3', {}, t('settings.scale')), h('p', { class: 'muted' }, t('settings.scaleSub')), h('div', { class: 'toolbar' }, scale, h('button', { class: 'btn ghost', onclick: () => api.app.fullscreen() }, icon('expand'), t('top.fullscreen')))),
      h('section', { class: 'card' }, h('h3', {}, t('settings.lang')), lang),
      h('section', { class: 'card' }, h('h3', {}, t('settings.diag')), h('p', { class: 'muted' }, t('settings.diagSub')),
        h('div', { class: 'toolbar' }, diagBtn, h('button', { class: 'btn ghost pc-only', onclick: () => api.ftp.logOpen() }, icon('folder'), t('settings.diagOpen'))), diag),
      h('section', { class: 'card' }, h('h3', {}, t('settings.data')), h('p', { class: 'muted' }, t('settings.dataSub')), h('p', { class: 'mono' }, s.dataDir),
        h('div', { class: 'toolbar' }, h('button', { class: 'btn danger', onclick: async () => { for (const c of s.consoles) await call(api.settings.forget(c.host)); App.toast(t('settings.forgot')); } }, t('settings.forget')))),
      h('section', { class: 'card' }, h('h3', {}, t('settings.about')), h('p', {}, t('settings.aboutBody', { v: info.version })),
        h('p', {}, h('a', { href: '#', onclick: (e) => { e.preventDefault(); api.app.open('https://github.com/RFC12/Blue360-Companion'); } }, 'github.com/RFC12/Blue360-Companion')))));
  };

  /** Dónde salen los avisos de logros en la tele: para todos los juegos o solo para el que está abierto. */
  function notifyPosCard() {
    const grid = h('div', { class: 'np-grid' });
    const scope = h('select', {}, h('option', { value: '' }, t('np.all')));
    const note = h('p', { class: 'muted small' });
    let st = null;
    const paint = () => {
      const tid = scope.value;
      const cur = (tid && st.games[tid]) || st.global;
      grid.replaceChildren(...['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right'].map((k) => h('button', {
        class: 'np-cell' + (k === cur ? ' on' : ''), 'aria-pressed': String(k === cur), title: t(`np.${k}`),
        onclick: async () => {
          try { await call(api.notifyPos.set({ position: k, titleId: tid || null })); (tid ? st.games[tid] = k : st.global = k); paint(); App.toast(t('np.saved')); } catch (e) { App.toast(e.message, true); }
        } }, h('i'), h('span', {}, t(`np.${k}`)))));
    };
    const load = async () => {
      try {
        st = await call(api.notifyPos.get());
        scope.replaceChildren(h('option', { value: '' }, t('np.all')),
          ...(st.titleId && !/^(FFFE07D1|00000000)$/.test(st.titleId) ? [h('option', { value: st.titleId }, t('np.onlyGame', { id: st.titleId }))] : []),
          ...Object.keys(st.games).filter((k) => k !== st.titleId).map((k) => h('option', { value: k }, t('np.onlyGame', { id: k }))));
        note.textContent = t('np.note');
        paint();
      } catch (e) { note.textContent = e.message; }
    };
    scope.addEventListener('change', paint);
    load();
    return h('section', { class: 'card np-card' }, h('h3', {}, t('np.title')), h('p', { class: 'muted' }, t('np.sub')),
      h('div', { class: 'toolbar' }, scope, h('button', { class: 'btn ghost', onclick: () => call(api.notifyPos.test()).then(() => App.toast(t('np.tested'))).catch((e) => App.toast(e.message, true)) }, icon('bolt'), t('np.test'))),
      grid, note);
  }

  /** Cómo se ven los avisos de logros en la app (PC y móvil): tono, efecto, sonido y posición. */
  function achStyleCard() {
    const st = App.achStyle();
    const save = async () => { App.state.achStyle = { ...st }; await call(api.settings.set('achStyle', { ...st })).catch(() => {}); };
    const group = (label, key, values, labelOf, swatch) => {
      const row = h('div', { class: 'seg' });
      const paint = () => row.querySelectorAll('button').forEach((b) => { b.classList.toggle('on', b.dataset.v === String(st[key])); b.setAttribute('aria-pressed', String(b.dataset.v === String(st[key]))); });
      values.forEach((v) => row.append(h('button', { 'data-v': String(v), class: swatch ? `swatch sw-${v}` : '', title: labelOf(v),
        onclick: async () => { st[key] = v; paint(); await save(); App.previewAchievement(); } }, swatch ? h('i') : null, h('span', {}, labelOf(v)))));
      paint();
      return h('div', { class: 'achs-row' }, h('b', {}, label), row);
    };
    const O = App.achStyleOptions;
    return h('section', { class: 'card achs-card' }, h('h3', {}, t('achs.title')), h('p', { class: 'muted' }, t('achs.sub')),
      group(t('achs.tone'), 'tone', O.tones, (v) => t(`achs.t.${v}`), true),
      group(t('achs.effect'), 'effect', O.effects, (v) => t(`achs.e.${v}`)),
      group(t('achs.place'), 'place', ['top', 'bottom'], (v) => t(`achs.p.${v}`)),
      group(t('achs.sound'), 'sound', [true, false], (v) => (v ? t('achs.on') : t('achs.off'))),
      h('div', { class: 'toolbar' }, h('button', { class: 'btn ghost', onclick: () => App.previewAchievement() }, icon('medal'), t('achs.preview'))),
      h('p', { class: 'muted small' }, t('achs.tvNote')));
  }
})();
