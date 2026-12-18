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
    const LANGS = { es: 'Español', en: 'English', pt: 'Português', fr: 'Français' };
    const lang = h('div', { class: 'seg' }, Object.keys(LANGS).map((l) => h('button', { class: App.state.lang === l ? 'on' : '', onclick: async () => { App.state.lang = l; await call(api.settings.lang(l)); App.applyStatic(); App.go('settings'); } }, LANGS[l])));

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
      tvNotifyCard(),
      notifyPosCard(),
      achStyleCard(),
      App.linkCard(),
      h('section', { class: 'card' }, h('h3', {}, t('upd.title')), h('p', { class: 'muted' }, t('upd.sub', { v: info.version })),
        h('div', { class: 'toolbar' }, checkBtn, h('label', { class: 'check' }, auto, t('upd.auto')))),
      h('section', { class: 'card' }, h('h3', {}, t('settings.theme')), h('p', { class: 'muted' }, t('settings.themeSub')), themes),
      perfCard(),
      h('section', { class: 'card' }, h('h3', {}, t('settings.motion')), h('label', { class: 'check' }, motion, t('settings.motionSub'))),
      h('section', { class: 'card' }, h('h3', {}, t('settings.scale')), h('p', { class: 'muted' }, t('settings.scaleSub')), h('div', { class: 'toolbar' }, scale, h('button', { class: 'btn ghost', onclick: () => api.app.fullscreen() }, icon('expand'), t('top.fullscreen')))),
      h('section', { class: 'card' }, h('h3', {}, t('settings.lang')), lang),
      h('section', { class: 'card' }, h('h3', {}, t('settings.diag')), h('p', { class: 'muted' }, t('settings.diagSub')),
        h('div', { class: 'toolbar' }, diagBtn, h('button', { class: 'btn ghost pc-only', onclick: () => api.ftp.logOpen() }, icon('folder'), t('settings.diagOpen'))), diag),
      h('section', { class: 'card' }, h('h3', {}, t('settings.data')), h('p', { class: 'muted' }, t('settings.dataSub')), h('p', { class: 'mono' }, s.dataDir),
        h('div', { class: 'toolbar' }, h('button', { class: 'btn danger', onclick: async () => { for (const c of s.consoles) await call(api.settings.forget(c.host)); App.toast(t('settings.forgot')); } }, t('settings.forget')))),
      h('section', { class: 'card about-card' },
        h('div', { class: 'about-head' }, h('img', { src: 'assets/logo.svg', alt: '' }), h('div', {}, h('h3', {}, '360 Companion'), h('span', { class: 'ver-pill' }, `v${info.version}`))),
        h('p', {}, t('settings.aboutBody', { v: info.version })),
        h('div', { class: 'toolbar' },
          h('button', { class: 'btn patreon', onclick: () => api.app.open(App.PATREON) }, icon('heart'), t('settings.patreon')),
          h('button', { class: 'btn ghost', onclick: () => api.app.open('https://github.com/RFC12/Blue360-Companion') }, icon('link'), 'GitHub')),
        h('p', { class: 'muted small' }, t('settings.patreonSub')),
        h('p', { class: 'muted small' }, t('settings.credits')))));
  };

  /** Dónde salen los avisos de logros en la tele: para todos los juegos o solo para el que está abierto. */
  function notifyPosCard() {
    const grid = h('div', { class: 'np-tv' });
    const scope = h('select', {}, h('option', { value: '' }, t('np.all')));
    const note = h('p', { class: 'muted small' });
    let st = null;
    const caption = h('p', { class: 'np-caption' });
    const paint = () => {
      const tid = scope.value;
      const cur = (tid && st.games[tid]) || st.global;
      grid.replaceChildren(h('div', { class: 'np-screen' }, ...['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right'].map((k) => h('button', {
        class: `np-spot at-${k}` + (k === cur ? ' on' : ''), 'aria-pressed': String(k === cur), 'aria-label': t(`np.${k}`), title: t(`np.${k}`),
        onclick: async () => {
          try { await call(api.notifyPos.set({ position: k, titleId: tid || null })); (tid ? st.games[tid] = k : st.global = k); paint(); App.toast(t('np.saved')); } catch (e) { App.toast(e.message, true); }
        } }, k === cur ? h('span', { class: 'np-pill' }, h('i'), h('span', {}, t('np.sample'))) : h('span', { class: 'np-ghost' })))));
      caption.textContent = t('np.current', { pos: t(`np.${cur}`) });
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
      grid, caption, note);
  }

  /** Cómo se ven los avisos de logros en la app (PC y móvil): tono, efecto, sonido y posición. */
  function achStyleCard() {
    const st = App.achStyle();
    const save = async () => { App.state.achStyle = { ...st }; await call(api.settings.set('achStyle', { ...st })).catch(() => {}); };
    const group = (label, key, values, labelOf, swatch) => {
      const row = h('div', { class: 'seg' });
      const paint = () => row.querySelectorAll('button').forEach((b) => { b.classList.toggle('on', b.dataset.v === String(st[key])); b.setAttribute('aria-pressed', String(b.dataset.v === String(st[key]))); });
      values.forEach((v) => row.append(h('button', { 'data-v': String(v), class: swatch ? `tone-chip sw-${v}` : '', title: labelOf(v),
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

  /** Aviso que sale en la tele al abrir un juego: diseño del texto, icono de la Xbox y prueba en la consola. */
  function tvNotifyCard() {
    const ICON_NAMES = { 0: 'xbox', 4: 'xboxFlash', 14: 'happy', 16: 'tool', 23: 'flash', 27: 'ach', 31: 'ready', 34: 'console', 39: 'achs', 42: 'none', 55: 'done', 59: 'pic' };
    const box = h('div', {}, App.loading());
    let cfg = null;
    const sample = () => (App.state.playingName || 'Gears of War 2');
    const textOf = (tpl) => {
      const vars = { game: sample(), gamertag: 'Player1' };
      if (tpl !== 'custom') return t(`tvn.tpl.${tpl}`, vars);
      return (cfg.custom || t('tvn.customPh', { game: '{game}' })).replace(/\{game\}/g, vars.game).replace(/\{gamertag\}/g, vars.gamertag);
    };
    const save = async (patch) => { cfg = { ...cfg, ...(await call(api.tvNotify.set(patch))) }; paint(); };
    /** Prueba: un solo toque; mientras se envia queda ocupado y, si la consola no contesta, se reintenta sola. */
    const testBtn = () => {
      const b = h('button', { class: 'btn primary' }, icon('tv'), h('span', {}, t('tvn.test')));
      b.addEventListener('click', async () => {
        if (b.disabled) return;
        b.disabled = true; b.lastChild.textContent = t('tvn.sending');
        let ok = false; let err = null;
        for (let i = 0; i < 3 && !ok; i++) {
          try { ok = !!(await call(api.tvNotify.preview(sample()))); } catch (e) { err = e; }
          if (!ok) await new Promise((r) => setTimeout(r, 900));
        }
        b.disabled = false; b.lastChild.textContent = t('tvn.test');
        if (ok) App.toast(t('tvn.sent')); else App.toast(err ? err.message : t('tvn.fail'), true);
      });
      return b;
    };
    const toast = (tpl, ic) => h('div', { class: 'tvn-toast' }, h('span', { class: `tvn-ic ic-${ICON_NAMES[ic] || 'xbox'}` }), h('span', { class: 'tvn-txt' }, textOf(tpl)));
    function paint() {
      const on = h('input', { type: 'checkbox', checked: cfg.enabled });
      on.addEventListener('change', () => save({ enabled: on.checked }));
      const designs = h('div', { class: 'tvn-designs' }, [...cfg.templates, 'custom'].map((k) => h('button', {
        class: 'tvn-design' + (cfg.template === k ? ' on' : ''), 'aria-pressed': String(cfg.template === k), onclick: () => save({ template: k }) },
      h('div', { class: 'tvn-screen' }, toast(k, cfg.icon)), h('span', {}, t(`tvn.name.${k}`)))));
      const custom = h('input', { value: cfg.custom || '', maxlength: '100', placeholder: t('tvn.customPh', { game: '{game}' }) });
      custom.addEventListener('change', () => save({ custom: custom.value, template: 'custom' }));
      const icons = h('div', { class: 'tvn-icons' }, cfg.icons.map((id) => h('button', {
        class: 'tvn-icbtn' + (cfg.icon === id ? ' on' : ''), title: t(`tvn.ic.${ICON_NAMES[id]}`), 'aria-pressed': String(cfg.icon === id), onclick: () => save({ icon: id }) },
      h('span', { class: `tvn-ic ic-${ICON_NAMES[id]}` }), h('small', {}, t(`tvn.ic.${ICON_NAMES[id]}`)))));
      box.replaceChildren(
        h('label', { class: 'check big' }, on, h('span', {}, h('b', {}, t('tvn.enable')), h('small', { class: 'muted' }, t('tvn.enableSub')))),
        h('div', { class: 'achs-row' }, h('b', {}, t('tvn.design')), designs, cfg.template === 'custom' ? h('div', { class: 'tvn-custom' }, custom, h('small', { class: 'muted' }, t('tvn.customHelp', { game: '{game}', gamertag: '{gamertag}' }))) : null),
        h('div', { class: 'achs-row' }, h('b', {}, t('tvn.icon')), icons),
        h('div', { class: 'toolbar' }, testBtn()),
        h('p', { class: 'muted small' }, t('tvn.limit')));
    }
    call(api.tvNotify.get()).then((c) => { cfg = c; paint(); }).catch((e) => box.replaceChildren(h('p', { class: 'muted' }, e.message)));
    return h('section', { class: 'card tvn-card' }, h('h3', {}, t('tvn.title')), h('p', { class: 'muted' }, t('tvn.sub')), box);
  }

  /** Rendimiento: automatico (segun el equipo) o fijo. */
  function perfCard() {
    const note = h('p', { class: 'muted small' });
    const row = h('div', { class: 'seg' });
    const paint = () => {
      const m = App.perfMode();
      row.querySelectorAll('button').forEach((b) => { b.classList.toggle('on', b.dataset.v === m); b.setAttribute('aria-pressed', String(b.dataset.v === m)); });
      note.textContent = t('perfm.now', { tier: t(`perfm.${App.perfTier}`) });
    };
    ['auto', 'low', 'mid', 'high'].forEach((v) => row.append(h('button', { 'data-v': v, onclick: async () => { await App.setPerfMode(v); paint(); } }, t(`perfm.${v}`))));
    paint();
    return h('section', { class: 'card' }, h('h3', {}, t('perfm.title')), h('p', { class: 'muted' }, t('perfm.sub')), row, note, gpuBlock());
  }

  /** Motor grafico (solo PC): DirectX 11, Vulkan u OpenGL. Se aplica al reiniciar la app. */
  function gpuBlock() {
    if (App.isAndroid || !api.app.gpu) return h('p', { class: 'muted small' }, t('gpu.android'));
    const box = h('div', { class: 'gpu-block' }, h('h4', {}, t('gpu.title')), h('p', { class: 'muted small' }, t('gpu.sub')));
    const row = h('div', { class: 'seg' });
    const info = h('p', { class: 'muted small' });
    const restart = h('button', { class: 'btn primary small', hidden: true, onclick: () => call(api.app.relaunch()) }, icon('refresh'), t('gpu.restart'));
    const paint = (g) => {
      row.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === g.saved));
      const active = g.backend === 'auto' ? t('gpu.auto') : t(`gpu.${g.backend}`);
      const vk = g.vulkan ? ` · Vulkan: ${g.vulkan}` : '';
      info.textContent = t('gpu.now', { engine: active, gpu: g.device ? g.device.name : (g.renderer || '—') }) + vk;
      restart.hidden = g.saved === g.backend;
    };
    ['auto', 'vulkan', 'd3d11', 'gl'].forEach((v) => row.append(h('button', { 'data-v': v, onclick: async () => { await call(api.app.setGpu(v)); paint(await call(api.app.gpu())); } }, t(`gpu.${v}`))));
    call(api.app.gpu()).then(paint).catch(() => {});
    box.append(row, info, restart);
    return box;
  }
})();
