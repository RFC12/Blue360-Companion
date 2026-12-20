'use strict';
/* Consola: informacion completa, reinicio, xbdm, skin de Aurora y ajustes de DashLaunch (launch.ini). */
(() => {
  const { api, h, t, call, icon } = App;
  // El audio por entrada de linea o capturadora es solo del PC
  // opciones de consola, en dos grupos: la consola y Aurora
  const TABS = [
    ['info', 'cons.tInfo', 'info', 'console'], ['dashlaunch', 'cons.tDash', 'gear', 'console'], ['avisos', 'cons.tNotify', 'medal', 'console'], ['audio', 'cons.tAudio', 'tv', 'console'],
    ['aurora', 'cons.tAurora', 'search', 'aurora'], ['tus', 'cons.tTus', 'pkg', 'aurora'], ['covers', 'cons.tCovers', 'image', 'aurora'], ['skin', 'cons.tSkin', 'palette', 'aurora'], ['layouts', 'cons.tLayouts', 'flow', 'aurora'],
  ].filter(([k]) => !(App.isAndroid && k === 'audio'));
  App.consoleTabs = TABS;
  let tab = 'info';

  function row(label, value, mono) { return h('div', { class: 'status-row' }, h('span', { class: 'muted' }, label), h('span', { class: mono ? 'mono' : '' }, value === null || value === undefined || value === '' ? '—' : value)); }

  /** xbdm puede haberse marcado inactivo por un fallo puntual: se comprueba otra vez antes de abrir el asistente. */
  async function needXbdm() {
    if (App.state.xbdm) return true;
    await App.checkXbdm();
    if (App.state.xbdm) return true;
    App.xbdmWizard();
    return false;
  }
  App.needXbdm = needXbdm;

  async function rebootFlow(cold = true) {
    if (!(await needXbdm())) return;
    const ok = await App.confirm(t(cold ? 'cons.rebootQ' : 'cons.dashQ'), t(cold ? 'cons.rebootBody' : 'cons.dashBody'), t(cold ? 'cons.reboot' : 'cons.restartDash'), { danger: cold });
    if (!ok) return;
    try {
      if (cold) { await call(api.consola.reboot({ cold: true })); App.toast(t('cons.rebooting')); App.awaitReboot(); }
      else { App.toast(t('cons.dashRestarting')); await call(api.consola.restartDash(App.state.live && App.state.live.running)); App.toast(t('live.backAurora')); setTimeout(App.refreshLive, 1500); }
    } catch (err) { App.toast(err.message, true); }
  }
  App.rebootFlow = rebootFlow;
  const inGame = () => { const r = App.state.live && App.state.live.running; return !!(r && r.path && !r.isDash); };
  /** Abrir Aurora: con un juego abierto lo cierra (preguntando) y vuelve; en Aurora no hace nada. */
  App.backToAurora = async () => {
    if (!(await needXbdm())) return;
    if (!inGame()) { App.toast(t('home4.inAurora')); return; }
    if (!(await App.confirm(t('cons.dashQ'), t('cons.dashBody'), t('home4.openAurora')))) return;
    try { App.toast(t('cons.dashRestarting')); await call(api.consola.restartDash(App.state.live.running)); App.toast(t('live.backAurora')); setTimeout(App.refreshLive, 1200); } catch (err) { App.toast(err.message, true); }
  };
  /** Reiniciar Aurora (vuelve a leer juegos, caratulas y ajustes). Con un juego abierto, es volver a Aurora. */
  App.restartAurora = async () => {
    if (!(await needXbdm())) return;
    if (inGame()) { App.backToAurora(); return; }
    try { await call(api.consola.reloadAurora()); App.toast(t('home4.restarting')); setTimeout(App.refreshLive, 2500); } catch (err) { App.toast(err.message, true); }
  };

  /* ---------- JRPC2: apagar, avisos en pantalla y temperaturas ---------- */
  async function jrpcState() { try { return await call(api.consola.jrpc()); } catch (_) { return { available: false }; } }

  async function offerReboot() {
    if (App.state.xbdm && await App.confirm(t('cons.applyQ'), t('jrpc.rebootBody'), t('cons.reboot'))) {
      await call(api.consola.reboot({ cold: true })); App.toast(t('cons.rebooting')); App.awaitReboot();
    }
  }

  /**
   * Activa un plugin RPC (hace falta para apagar, GOD/Arcade, cambiar de juego dentro de un juego y logros):
   * OpenRPC (codigo abierto, lo descarga la app) o el JRPC2.xex que ya tengas en Hdd1.
   */
  async function enableJrpc() {
    let st = null;
    try { st = await call(api.consola.rpcStatus()); } catch (err) { App.toast(err.message, true); return; }
    const pick = await new Promise((resolve) => {
      App.sheet((close) => {
        const choose = (v) => { close(); resolve(v); };
        const card = (key, title, body, btn, primary) => h('div', { class: 'rpc-card' + (primary ? ' rec' : '') },
          h('b', {}, title), h('p', { class: 'muted' }, body),
          h('button', { class: `btn ${primary ? 'primary' : 'ghost'}`, onclick: () => choose(key) }, icon('bolt'), btn));
        return h('div', { class: 'rpc-pick' },
          h('h3', {}, t('rpc.title')),
          h('p', { class: 'muted' }, t('rpc.why')),
          st.inIni ? h('p', { class: 'note' }, t('rpc.current', { name: st.inIni === 'openrpc' ? 'OpenRPC' : 'JRPC2', slot: st.slot })) : null,
          h('div', { class: 'rpc-cards' },
            card('openrpc', t('rpc.openTitle', { v: st.openrpc.version }), t('rpc.openBody'), st.inIni === 'openrpc' ? t('rpc.reinstall') : t('rpc.openBtn'), true),
            st.files.jrpc2 ? card('jrpc2', 'JRPC2', t('rpc.jrpcBody'), t('rpc.jrpcBtn'), false) : null),
          h('p', { class: 'muted small' }, t('rpc.note')));
      }, { onClose: () => resolve(null) });
    });
    if (!pick) return;
    try {
      if (pick === 'openrpc') {
        App.toast(t('rpc.downloading'));
        const r = await call(api.consola.installOpenRpc());
        App.toast(r.already ? t('rpc.openAlready') : t('rpc.openDone', { slot: r.slot, prev: r.replaced ? ` (${t('rpc.instead', { prev: r.replaced })})` : '' }));
      } else {
        const r = await call(api.consola.useRpc('jrpc2'));
        App.toast(r.already ? t('jrpc.already') : t('jrpc.added', { slot: r.slot }));
      }
      await offerReboot();
    } catch (err) { App.toast(err.message, true); }
  }
  App.enableJrpc = enableJrpc;

  async function shutdownFlow() {
    if (!(await needXbdm())) return;
    const j = await jrpcState();
    if (!j.available) {
      if (await App.confirm(t('jrpc.needTitle'), t('jrpc.needBody'), t('jrpc.add'))) enableJrpc();
      return;
    }
    if (!(await App.confirm(t('power.offQ'), t('power.offBody'), t('power.off'), { danger: true }))) return;
    try { await call(api.consola.shutdown()); App.toast(t('power.offDone')); setTimeout(() => App.showConnect(), 1200); } catch (err) { App.toast(err.message, true); }
  }

  async function officialDash() {
    if (!(await needXbdm())) return;
    if (!(await App.confirm(t('power.dashQ'), t('power.dashBody'), t('power.dash')))) return;
    try { await call(api.consola.officialDash()); App.toast(t('power.dashDone')); } catch (err) { App.toast(err.message, true); }
  }

  /** Barra de la consola: Aurora, panel de Xbox, ajustes, reiniciar y apagar. */
  App.powerBar = () => {
    const b = (ic, label, fn, cls = 'btn ghost') => h('button', { class: cls, onclick: fn, title: label }, icon(ic), label);
    return h('div', { class: 'power-bar' },
      b('home', t('power.aurora'), () => rebootFlow(false)),
      App.quickSwitch ? b('flow', t('play.switchBtn'), () => { if (App.state.current !== 'games') App.go('games'); setTimeout(() => App.quickSwitch(), App.state.current === 'games' ? 0 : 400); }) : null,
      b('pad', t('power.dash'), officialDash),
      b('gear', t('power.settings'), () => App.go('consola', 'info')),
      b('refresh', t('cons.reboot'), () => rebootFlow(true)),
      b('bolt', t('power.off'), shutdownFlow, 'btn danger'));
  };

  /** Menú de energía: todo lo de encender/apagar en un solo sitio, con botones grandes y una sola confirmación. */
  App.powerSheet = () => {
    App.sheet((close) => {
      const run = (fn) => () => { close(); setTimeout(fn, 150); };
      const tile = (ic, label, sub, fn, cls = '') => h('button', { class: `pw-tile ${cls}`, onclick: run(fn) }, h('span', { class: 'pw-ico' }, icon(ic)), h('b', {}, label), sub ? h('small', {}, sub) : null);
      const online = !!App.state.xbdm;
      return h('div', { class: 'pw-sheet' },
        h('h2', {}, t('pw.title')),
        h('div', { class: 'pw-grid' },
          online ? tile('home', t('power.aurora'), t('pw.auroraSub'), () => rebootFlow(false)) : null,
          online && App.quickSwitch ? tile('flow', t('play.switchBtn'), t('pw.switchSub'), () => { if (App.state.current !== 'games') App.go('games'); setTimeout(() => App.quickSwitch(), App.state.current === 'games' ? 0 : 400); }) : null,
          online ? tile('refresh', t('cons.reboot'), t('pw.rebootSub'), () => rebootFlow(true)) : null,
          online ? tile('power', t('power.off'), t('pw.offSub'), shutdownFlow, 'danger') : null,
          online ? tile('pad', t('power.dash'), t('pw.dashSub'), officialDash) : null,
          online ? null : tile('power', t('pon.btn'), t('pon.btnSub'), () => App.powerOn(), 'primary'),
          tile('gear', t('pon.setupBtn'), t('pon.setupSub'), () => App.powerSetup()),
          tile('link', t('top.disconnect'), t('pw.discSub'), async () => { await call(api.ftp.disconnect()); App.showConnect({ manual: true }); })),
        online ? null : h('p', { class: 'muted small' }, t('pw.noXbdm')),
        h('div', { class: 'dialog-actions' }, h('button', { class: 'btn ghost', onclick: close }, t('common.close'))));
    });
  };

  async function renameConsole() {
    const n = await App.prompt(t('wiz.s4rename'), '');
    if (!n) return;
    try { const r = await call(api.consola.setName(n)); App.toast(t('wiz.renamed', { name: r })); } catch (err) { App.toast(err.message, true); }
  }
  App.renameConsole = renameConsole;

  /* ---------- Asistente de xbdm: comprueba, instala, espera al reinicio y confirma ---------- */
  App.xbdmWizard = () => {
    let localPath = null;
    let timer = null;
    let waiting = false;
    App.sheet((close) => {
      const list = h('ol', { class: 'wiz' });
      const foot = h('div', { class: 'dialog-actions' });
      const step = (state, title, body, action) => h('li', { class: `wiz-step ${state}` },
        h('span', { class: 'wiz-dot' }, state === 'ok' ? icon('check') : state === 'bad' ? icon('warn') : state === 'wait' ? h('i', { class: 'wiz-spin' }) : ''),
        h('div', {}, h('b', {}, title), body ? h('p', { class: 'muted' }, body) : null, action || null));
      const stop = () => { if (timer) clearInterval(timer); timer = null; };
      async function paint() {
        let w;
        try { w = await call(api.consola.xbdmWizard()); } catch (err) {
          if (waiting) { list.querySelector('.wiz-step.wait p') && (list.querySelector('.wiz-step.wait p').textContent = t('wiz.waitingConsole')); return; }
          list.replaceChildren(App.errorBox(err)); return;
        }
        if (w.running) {
          stop();
          App.state.xbdm = true;
          App.checkXbdm();
        }
        const s1 = w.file ? step('ok', t('wiz.s1ok'), t('wiz.s1okSub', { size: App.size(w.file.size) }))
          : localPath ? step('ok', t('wiz.s1pc'), localPath)
            : step('bad', t('wiz.s1no'), t('wiz.s1noSub'), h('button', { class: 'btn', onclick: async () => { localPath = await call(api.consola.pickXbdm()); paint(); } }, icon('folder'), t('wiz.s1pick')));
        const s2 = w.inIni ? (w.overlaps.length ? step('bad', t('wiz.s2clash'), t('wiz.s2clashSub', { list: w.overlaps.join(', ') }), h('button', { class: 'btn', onclick: () => { stop(); close(); App.go('blue360', 'plugins'); } }, icon('chip'), t('cons.memmap')))
          : step('ok', t('wiz.s2ok'), t('wiz.s2okSub', { slot: w.inIni })))
          : step(w.file || localPath ? 'todo' : 'off', t('wiz.s2add'), t('wiz.s2addSub', { ini: w.iniPath || 'launch.ini' }),
            w.file || localPath ? h('button', { class: 'btn primary', onclick: async (e) => {
              e.currentTarget.disabled = true;
              try { await call(api.consola.enableXbdm({ localPath })); localPath = null; App.toast(t('wiz.added')); } catch (err) { App.toast(err.message, true); }
              paint();
            } }, icon('bolt'), t('cons.xbdmDo')) : null);
        let s3;
        if (w.running) s3 = step('ok', t('wiz.s3ok'), t('wiz.s3okSub'));
        else if (w.inIni) {
          s3 = step(waiting ? 'wait' : 'todo', t('wiz.s3'), waiting ? t('wiz.waiting') : t('wiz.s3sub'),
            waiting ? null : h('button', { class: 'btn primary', onclick: () => { waiting = true; stop(); timer = setInterval(paint, 4000); paint(); } }, icon('refresh'), t('wiz.s3go')));
        } else s3 = step('off', t('wiz.s3'), t('wiz.s3sub'));
        // Nombre en la red (xbdm.ini en la raiz de Hdd1, "Jtag" por defecto)
        const s4 = step(w.running ? 'ok' : 'off', t('wiz.s4'), w.ini ? t('wiz.s4sub') : t('wiz.s4none'),
          h('div', { class: 'toolbar' },
            w.running ? h('button', { class: 'btn', onclick: renameConsole }, icon('edit'), t('wiz.s4rename')) : null,
            w.ini ? h('button', { class: 'btn ghost', onclick: () => { stop(); close(); App.editText('/Hdd1/xbdm.ini'); } }, icon('doc'), t('wiz.s4edit')) : null));
        list.replaceChildren(s1, s2, s3, s4);
        foot.replaceChildren(
          w.running ? h('button', { class: 'btn primary', onclick: () => { stop(); close(); App.go(App.state.current); } }, icon('check'), t('wiz.done')) : h('button', { class: 'btn ghost', onclick: () => { stop(); close(); } }, t('common.close')));
      }
      paint();
      document.getElementById('sheet').addEventListener('close', stop, { once: true });
      return h('div', { class: 'wizard' },
        h('div', { class: 'update-hero' },
          h('div', { class: 'orb small', 'aria-hidden': 'true' }, h('div', { class: 'orb-ring' }, h('i'), h('i'), h('i'), h('i')), h('img', { class: 'orb-logo', src: 'assets/logo.svg', alt: '' })),
          h('div', {}, h('div', { class: 'eyebrow-pill' }, t('wiz.kicker')), h('h2', {}, t('wiz.title')), h('p', { class: 'muted' }, t('wiz.sub')))),
        list,
        h('p', { class: 'muted', style: 'font-size:12.5px' }, t('wiz.note')),
        foot);
    });
  };

  /* ---------- Informacion ---------- */
  async function infoView() {
    const info = await call(api.consola.info());
    const x = info.xbdm;
    const sys = (x && x.system) || {};
    const head = h('section', { class: 'cons-hero card' },
      h('div', { class: 'orb small', 'aria-hidden': 'true' }, h('div', { class: 'orb-ring' }, h('i'), h('i'), h('i'), h('i')), h('img', { class: 'orb-logo', src: 'assets/logo.svg', alt: '' })),
      h('div', { class: 'grow' },
        h('div', { class: 'hero-kicker mono' }, info.host),
        h('h2', {}, (x && x.name) || t('cons.myConsole'), x ? h('button', { class: 'icon-btn small', title: t('wiz.s4rename'), 'aria-label': t('wiz.s4rename'), onclick: async () => { await renameConsole(); App.go('consola', 'info'); } }, icon('edit')) : null),
        h('div', { class: 'hero-chips' },
          h('span', { class: 'hchip on' }, h('i', { class: 'dot on' }), t('home2.ftpOn')),
          h('span', { class: 'hchip' + (x ? ' on' : ' warn') }, h('i', { class: 'dot' + (x ? ' on' : '') }), x ? t('xbdm.on') : t('xbdm.off')),
          sys.krnl ? h('span', { class: 'hchip' }, `Kernel ${sys.krnl}`) : null)),
      h('div', { class: 'toolbar' },
        x ? null : h('button', { class: 'btn primary', onclick: () => App.xbdmWizard() }, icon('bolt'), t('cons.xbdmEnable')),
        h('button', { class: 'btn', disabled: !x, title: x ? '' : t('cons.needXbdm'), onclick: () => rebootFlow(false) }, icon('refresh'), t('cons.restartDash')),
        h('button', { class: 'btn danger', disabled: !x, title: x ? '' : t('cons.needXbdm'), onclick: () => rebootFlow(true) }, icon('bolt'), t('cons.reboot'))));

    const drives = h('div', { class: 'card cons-card' }, h('h3', {}, t('cons.drives')),
      x && x.drives && x.drives.length
        ? x.drives.map((d) => {
          const used = d.total ? 1 - d.free / d.total : 0;
          return h('div', { class: 'drive-row' }, h('div', { class: 'status-row' }, h('b', {}, d.name), h('span', { class: 'muted' }, t('cons.free', { free: App.size(d.free), total: App.size(d.total) }))),
            h('div', { class: 'bar' + (used > 0.9 ? ' full' : '') }, h('i', { style: `width:${(used * 100).toFixed(1)}%` })));
        })
        : [h('div', { class: 'chips' }, info.drives.map((d) => h('span', { class: 'chip on' }, d))), h('p', { class: 'muted', style: 'font-size:12.5px' }, t('cons.spaceNeedsXbdm'))]);

    const system = h('div', { class: 'card cons-card' }, h('h3', {}, t('cons.system')),
      row(t('cons.kernel'), sys.krnl || sys.basekrnl, true),
      row(t('cons.type'), x && x.consoleType ? x.consoleType : sys.type),
      row(t('cons.platform'), sys.platform),
      row('xbdm', x ? (x.xbdmVersion || t('xbdm.on')) : (info.xbdmFile ? t('cons.xbdmFileNotLoaded') : t('xbdm.off'))),
      h('div', { class: 'status-row' }, h('span', { class: 'muted' }, 'RPC (JRPC2 / OpenRPC)'), h('span', { id: 'jrpcCell' }, info.jrpcFile ? t('cons.present') : '—')),
      h('div', { id: 'tempsBox' }),
      row(t('cons.gamesLib'), String(info.games)));

    const config = h('div', { class: 'card cons-card' }, h('h3', {}, 'DashLaunch'),
      row('launch.ini', info.iniPath, true),
      row(t('cons.dashboard'), info.dashboard, true),
      row(t('cons.dlFolder'), info.dashlaunchDirs.join(', ')),
      row(t('cons.auroraFolder'), info.auroraDirs.join(', ')),
      h('div', { class: 'section-title', style: 'margin:14px 0 6px;font-size:15px' }, 'plugins'),
      info.plugins.length ? info.plugins.map((p) => row(p.key, p.value || t('cons.empty'), true)) : h('p', { class: 'muted' }, t('cons.noPlugins')),
      h('div', { class: 'toolbar', style: 'margin-top:10px' }, h('button', { class: 'btn ghost', onclick: () => App.go('consola', 'dashlaunch') }, icon('gear'), t('cons.editDl')), h('button', { class: 'btn ghost', onclick: () => App.go('blue360', 'plugins') }, icon('chip'), t('cons.memmap'))));

    const off = info.ftpOffline ? h('div', { class: 'note warn', style: 'margin:0 0 14px' }, icon('pad'), h('span', {}, t('live.infoOff'))) : null;
    const ident = h('div', { class: 'card cons-card' }, h('h3', {}, t('ident.title')), App.identityBox(),
      h('div', { class: 'toolbar' }, h('button', { class: 'btn ghost', onclick: () => App.powerSetup() }, icon('power'), t('pon.setupBtn'))));
    const root = h('div', {}, head, off, h('div', { style: 'margin:-2px 0 14px' }, App.powerBar()), h('div', { class: 'cons-grid' }, drives, system, ident, config));
    if (x) jrpcState().then((j) => {
      const cell = root.querySelector('#jrpcCell');
      if (cell) cell.replaceChildren(j.available ? h('span', { style: 'display:inline-flex;gap:8px;align-items:center' }, h('span', { class: 'pill ok' }, t('jrpc.on')), h('button', { class: 'btn ghost', style: 'padding:3px 10px', onclick: enableJrpc }, t('rpc.change'))) : h('button', { class: 'btn ghost', style: 'padding:3px 10px', onclick: enableJrpc }, icon('bolt'), t('jrpc.add')));
      const box = root.querySelector('#tempsBox');
      if (box && j.available && Object.keys(j.temps).length) {
        const lab = { cpu: 'CPU', gpu: 'GPU', edram: 'eDRAM', mb: t('jrpc.board') };
        box.replaceChildren(h('div', { class: 'temps' }, Object.entries(j.temps).map(([k, v]) => h('div', { class: 'temp' + (v >= 70 ? ' hot' : v >= 60 ? ' warm' : '') }, h('b', {}, `${v}°`), h('span', {}, lab[k])))));
      }
    });
    return root;
  }

  /* ---------- DashLaunch ---------- */
  /** Campo de ruta con boton para elegir el .xex dentro de la consola (Hdd1, USB...). */
  function pathField(section, key, value, pending, mark, placeholder) {
    const inp = h('input', { value: value || '', spellcheck: 'false', placeholder: placeholder || 'Hdd:\\Carpeta\\default.xex' });
    const set = () => { const v = inp.value.trim(); if (v === (value || '')) pending.delete(`${section}.${key}`); else pending.set(`${section}.${key}`, { section, key, value: v }); mark(); };
    inp.addEventListener('input', set);
    const pick = h('button', { class: 'btn', type: 'button', title: t('picker.title') }, icon('folder'), t('picker.pick'));
    pick.addEventListener('click', async () => {
      const p = await App.pickConsoleFile({ title: `${key}: ${t('picker.title')}`, start: value ? App.fromDashPath(value) : '/Hdd1' });
      if (p) { inp.value = App.toDashPath(p); set(); }
    });
    const clear = h('button', { class: 'icon-btn small', type: 'button', title: t('picker.clear'), 'aria-label': t('picker.clear') }, icon('close'));
    clear.addEventListener('click', () => { inp.value = ''; set(); });
    return h('div', { class: 'path-field' }, inp, pick, clear);
  }

  /** Ajustes recomendados para jugar: lo que falta, con el motivo de cada uno, y aplicarlo con un toque. */
  function recCard(r) {
    const rec = r.recommended || [];
    if (!rec.length) return h('section', { class: 'card cons-card dl-rec ok' }, h('div', { class: 'dl-rec-head' }, h('span', { class: 'pill ok' }, icon('check'), t('cons.recOk')), h('p', { class: 'muted small' }, t('cons.recNote'))));
    const list = h('ul', { class: 'dl-rec-list' }, rec.map((c) => h('li', {}, h('b', { class: 'mono' }, `${c.key} = ${c.value}`), h('span', { class: 'muted small' }, ` — ${c.why}`))));
    const btn = h('button', { class: 'btn primary' }, icon('bolt'), t('cons.recApply', { n: rec.length }));
    btn.addEventListener('click', async () => {
      if (!(await App.confirm(t('cons.recQ'), h('div', {}, h('p', {}, t('cons.saveBody', { ini: r.iniPath })), list.cloneNode(true)), t('cons.save')))) return;
      btn.disabled = true;
      try {
        await call(api.consola.dlApply(rec.map(({ section, key, value }) => ({ section, key, value }))));
        App.toast(t('cons.saved'));
        if (App.state.xbdm && await App.confirm(t('cons.applyQ'), t('cons.applyBody'), t('cons.reboot'))) { await call(api.consola.reboot({ cold: true })); App.toast(t('cons.rebooting')); App.awaitReboot(); return; }
        App.go('consola', 'dashlaunch');
      } catch (err) { App.toast(err.message, true); btn.disabled = false; }
    });
    return h('section', { class: 'card cons-card dl-rec' }, h('h3', {}, t('cons.recTitle')), h('p', { class: 'muted small' }, t('cons.recSub')), list, h('p', { class: 'muted small' }, t('cons.recNote')), h('div', { class: 'toolbar' }, btn));
  }

  async function dashView() {
    const r = await call(api.consola.dlRead());
    const pending = new Map();
    const saveBtn = h('button', { class: 'btn primary', disabled: true }, icon('check'), t('cons.save'));
    const count = h('span', { class: 'muted' });
    const mark = () => { saveBtn.disabled = !pending.size; count.textContent = pending.size ? t('cons.pending', { n: pending.size }) : ''; };
    const groups = {};
    for (const o of r.options) (groups[o.group] = groups[o.group] || []).push(o);
    const pluginBlock = h('section', { class: 'card cons-card plugins-card' }, h('h3', {}, t('cons.pluginsTitle')),
      h('p', { class: 'muted', style: 'font-size:12.5px;margin:0 0 6px' }, t('cons.pluginsSub')),
      [1, 2, 3, 4, 5].map((n) => {
        const cur = (r.plugins.find((p) => p.key.toLowerCase() === `plugin${n}`) || {}).value || '';
        return h('div', { class: 'opt' }, h('div', {}, h('b', {}, `plugin${n}`), h('div', { class: 'muted opt-desc' }, cur ? t('cons.pluginSet') : t('cons.empty'))),
          pathField('Plugins', `plugin${n}`, cur, pending, mark, 'Hdd:\\plugin.xex'));
      }),
      h('div', { class: 'toolbar', style: 'margin-top:8px' }, h('button', { class: 'btn ghost', onclick: () => App.go('blue360', 'plugins') }, icon('chip'), t('cons.memmap'))));
    const blocks = Object.entries(groups).map(([g, opts]) => h('section', { class: 'card cons-card' }, h('h3', {}, r.groups[g] || g),
      opts.map((o) => {
        let ctl;
        if (o.type === 'bool') {
          const cb = h('input', { type: 'checkbox', checked: !!o.value, 'aria-label': o.key });
          cb.addEventListener('change', () => { if (cb.checked === !!o.value) pending.delete(`${o.section}.${o.key}`); else pending.set(`${o.section}.${o.key}`, { section: o.section, key: o.key, value: cb.checked }); mark(); });
          ctl = h('label', { class: 'switch' }, cb, h('span'));
        } else if (o.type === 'path') {
          ctl = pathField(o.section, o.key, o.value, pending, mark);
        } else {
          const inp = h('input', { value: o.value || '', spellcheck: 'false', style: 'width:min(300px, 100%)' });
          inp.addEventListener('input', () => { if (inp.value === (o.value || '')) pending.delete(`${o.section}.${o.key}`); else pending.set(`${o.section}.${o.key}`, { section: o.section, key: o.key, value: inp.value.trim() }); mark(); });
          ctl = inp;
        }
        return h('div', { class: 'opt' }, h('div', {}, h('div', {}, h('b', {}, o.title), ' ', h('span', { class: 'mono muted' }, o.key), o.present ? null : h('span', { class: 'pill' }, t('cons.notSet'))), h('div', { class: 'muted opt-desc' }, o.desc)), ctl);
      })));
    saveBtn.addEventListener('click', async () => {
      const list = [...pending.values()];
      const body = h('div', {}, h('p', {}, t('cons.saveBody', { ini: r.iniPath })), h('ul', { class: 'mono' }, list.map((c) => h('li', {}, `${c.key} = ${typeof c.value === 'boolean' ? c.value : c.value || '(vacío)'}`))));
      if (!(await App.confirm(t('cons.saveQ', { n: list.length }), body, t('cons.save')))) return;
      try {
        await call(api.consola.dlApply(list));
        App.toast(t('cons.saved'));
        if (App.state.xbdm && await App.confirm(t('cons.applyQ'), t('cons.applyBody'), t('cons.reboot'))) { await call(api.consola.reboot({ cold: true })); App.toast(t('cons.rebooting')); App.awaitReboot(); return; }
        App.go('consola', 'dashlaunch');
      } catch (err) { App.toast(err.message, true); }
    });
    return h('div', {},
      h('div', { class: 'page-head' }, h('div', {}, h('h2', {}, 'DashLaunch'), h('p', {}, t('cons.dlSub', { ini: r.iniPath }))), h('span', { class: 'grow' }), h('div', { class: 'toolbar' }, count, saveBtn)),
      h('div', { class: 'callout info' }, icon('info'), h('div', {}, h('b', {}, t('cons.dlSafeTitle')), h('p', {}, t('cons.dlSafe')))),
      recCard(r),
      h('div', { class: 'cons-opts' }, pluginBlock, blocks),
      r.other.length ? h('section', { class: 'card cons-card' }, h('h3', {}, t('cons.other')), r.other.map((e) => row(`[${e.section}] ${e.key}`, e.value, true))) : null);
  }

  /* ---------- Skin de Aurora ---------- */
  // Vistas previas: una a la vez (el FTP de la consola solo hace una transferencia) y guardadas en el PC
  let pvQueue = Promise.resolve();
  function loadPreview(k, art) {
    art.classList.add('loading');
    pvQueue = pvQueue.then(async () => {
      // si el usuario ya cambio de pantalla, no se descarga
      await new Promise((r) => setTimeout(r, 30));
      if (!art.isConnected && App.state.current !== 'consola') { art.classList.remove('loading'); return; }
      try {
        const url = await call(api.consola.preview({ name: k.name, size: k.size }));
        if (url) { art.prepend(h('img', { src: url, alt: '' })); art.classList.add('has-img'); }
      } catch (_) { /* sin vista previa */ } finally { art.classList.remove('loading'); }
    });
  }

  async function applySkin(file, label) {
    const ok = await App.confirm(t('cons.skinQ', { name: label }), t('cons.skinBody2'), t('cons.skinUse'));
    if (!ok) return;
    try {
      const r = await call(api.consola.applySkin(file));
      App.sheet((close) => {
        const status = h('p', { class: 'muted' });
        return h('div', { class: 'wizard' },
          h('div', { class: 'eyebrow-pill' }, t('cons.skinReady')),
          h('h2', { style: 'font-weight:300;margin:6px 0' }, t('cons.skinOneStep', { name: r.label })),
          h('p', { class: 'muted' }, t('cons.skinWhy')),
          h('ol', { class: 'wiz' },
            h('li', { class: 'wiz-step ok' }, h('span', { class: 'wiz-dot' }, icon('check')), h('div', {}, h('b', {}, t('cons.skinS1')), h('p', { class: 'muted mono' }, r.scriptDir))),
            h('li', { class: 'wiz-step todo' }, h('span', { class: 'wiz-dot' }, '2'), h('div', {}, h('b', {}, t('cons.skinS2')), h('p', { class: 'muted' }, t('cons.skinS2sub')))),
            h('li', { class: 'wiz-step todo' }, h('span', { class: 'wiz-dot' }, '3'), h('div', {}, h('b', {}, t('cons.skinS3')), h('p', { class: 'muted' }, t('cons.skinS3sub'))))),
          status,
          h('div', { class: 'dialog-actions' },
            h('button', { class: 'btn ghost', onclick: close }, t('common.close')),
            h('button', { class: 'btn primary', onclick: async () => {
              status.textContent = t('common.loading');
              try {
                const st = await call(api.consola.skin());
                if ((st.current || '').toLowerCase() === (file || '').toLowerCase()) { close(); App.toast(t('cons.skinSet', { name: r.label })); App.go('consola', 'skin'); }
                else status.textContent = t('cons.skinNotYet', { cur: st.current || t('cons.skinDefault') });
              } catch (err) { status.textContent = t('cons.skinCheckLater'); }
            } }, icon('check'), t('cons.skinCheck'))));
      });
    } catch (err) { App.toast(err.message, true); }
  }

  async function skinView() {
    const s = await call(api.consola.skin());
    const cur = (s.current || '').toLowerCase();
    const cards = s.skins.map((k, i) => {
      const on = k.name.toLowerCase() === cur;
      const label = k.name.replace(/\.xzp$/i, '');
      const hue = [...k.name].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
      const art = h('div', { class: 'skin-art', style: `--h:${hue}` }, icon('palette'), on ? h('span', { class: 'eyebrow-pill' }, t('cons.skinActive')) : null, h('span', { class: 'skin-size mono' }, App.size(k.size)));
      const card = h('div', { class: 'card skin-card' + (on ? ' on' : ''), style: `animation-delay:${i * 40}ms` },
        art, h('b', {}, label),
        h('button', { class: on ? 'btn ghost' : 'btn primary', disabled: on, onclick: () => applySkin(k.name, label) }, on ? t('cons.skinInUse') : t('cons.skinUse')));
      App.tilt(card, art, 6);
      loadPreview(k, art);
      return card;
    });
    return h('div', {},
      h('div', { class: 'page-head' }, h('div', {}, h('h2', {}, t('cons.skinTitle')), h('p', {}, t('cons.skinSub2', { n: s.skins.length, dir: s.auroraDir }))), h('span', { class: 'grow' }),
        h('div', { class: 'toolbar' }, h('button', { class: 'btn ghost', onclick: () => App.go('store') }, icon('store'), t('cons.moreSkins')))),
      h('div', { class: 'callout good' }, icon('palette'), h('div', {}, h('b', {}, t('cons.skinCurrent'), ': ', s.found ? (s.current || t('cons.skinDefault')).replace(/\.xzp$/i, '') : t('cons.skinUnknown')), h('p', {}, t('cons.skinHow')))),
      cards.length ? h('div', { class: 'skin-grid' }, cards) : h('div', { class: 'empty' }, icon('palette'), h('h3', {}, t('cons.noSkins')), h('p', {}, t('cons.noSkinsSub'))));
  }

  const SUB = { aurora: () => App.auroraView(), tus: () => App.tusView(), info: infoView, dashlaunch: dashView, skin: skinView, covers: () => App.coversView(), avisos: () => App.notifyView(), layouts: () => App.layoutsView(), audio: () => App.audioView() };
  App.views.consola = async (arg) => {
    if (arg && SUB[arg]) tab = arg;
    App.dropTarget = null;
    const content = h('div', {}, App.loading());
    const group = (g) => h('div', { class: 'opt-group' }, h('span', { class: 'opt-group-label' }, t(g === 'console' ? 'cons.gConsole' : 'cons.gAurora')),
      h('div', { class: 'opt-tabs', role: 'tablist' }, TABS.filter((x) => x[3] === g).map(([k, label, ic]) => h('button', { class: 'opt-tab' + (tab === k ? ' on' : ''), role: 'tab', 'aria-selected': String(tab === k), onclick: () => App.go('consola', k) }, icon(ic), h('span', {}, t(label))))));
    const bar = h('div', { class: 'opt-bar' }, group('console'), group('aurora'));
    SUB[tab]().then((n) => content.replaceChildren(n)).catch((err) => content.replaceChildren(App.errorBox(err)));
    return h('div', {}, bar, content);
  };
})();
