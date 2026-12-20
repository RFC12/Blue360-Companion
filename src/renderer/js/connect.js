'use strict';
/* Pantalla de conexion: busca consolas en la red y entra con el usuario y la contrasena del FTP. */
(() => {
  const { api, h, t, $, call } = App;
  let scanning = false;
  const found = new Map();
  App.saved = [];

  function renderFound() {
    const list = $('#foundList');
    list.textContent = '';
    const items = [...found.values()];
    for (const s of App.saved) if (!found.has(s.host)) items.push({ host: s.host, server: t('connect.saved'), saved: true, isXbox: true });
    items.sort((a, b) => Number(b.isXbox) - Number(a.isXbox));
    if (!items.length && !scanning) list.append(h('li', { class: 'found-empty' }, t('connect.scanNone')));
    for (const c of items) {
      const sv = App.saved.find((s) => s.host === c.host);
      const btn = h('button', {
        class: 'found' + ($('#host').value === c.host ? ' selected' : ''), type: 'button',
        onclick: () => {
          $('#host').value = c.host;
          if (sv) { $('#user').value = sv.user || 'xboxftp'; $('#password').placeholder = sv.hasPassword ? t('connect.savedPass') : ''; }
          renderFound();
          $('#password').focus();
        },
      }, h('span', { class: 'dot ' + (c.isXbox ? 'on' : '') }),
      h('span', {}, h('span', { class: 'ip' }, c.host), ' ', h('span', { class: 'muted' }, c.server)),
      h('span', { class: 'tag' + (c.isXbox ? ' xbox' : '') }, c.isXbox ? 'Xbox 360' : 'FTP'));
      list.append(h('li', {}, btn));
    }
  }

  async function scan() {
    if (scanning) return;
    scanning = true;
    found.clear();
    $('#scanRing').className = 'scan-ring busy';
    $('#scanStatus').textContent = t('connect.scanning');
    renderFound();
    try {
      const list = await call(api.discover.scan());
      list.forEach((c) => found.set(c.host, c));
      $('#scanStatus').textContent = list.length ? t('connect.scanDone', { n: list.length }) : '';
      const xbox = list.find((c) => c.isXbox);
      if (xbox && !$('#host').value) $('#host').value = xbox.host;
    } catch (err) {
      $('#scanStatus').textContent = err.message;
    } finally {
      scanning = false;
      $('#scanRing').className = 'scan-ring done';
      renderFound();
    }
  }

  async function onConnect(e) {
    e.preventDefault();
    const err = $('#loginError');
    err.hidden = true;
    const btn = $('#connectBtn');
    btn.disabled = true;
    btn.textContent = t('connect.connecting');
    const host = $('#host').value.trim();
    try {
      const r = await call(api.ftp.connect({ host, user: $('#user').value.trim(), password: $('#password').value, remember: $('#remember').checked }));
      $('#password').value = '';
      const auto = $('#autoConnect');
      if (auto && auto.checked !== (App.state.autoConnect !== false)) { App.state.autoConnect = auto.checked; call(api.settings.set('autoConnect', auto.checked)).catch(() => {}); }
      App.state.conn = { host, server: r.mode === 'xbdm' ? t('connect.modeGame') : (found.get(host) || {}).server || 'FTP' };
      App.showShell();
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = t('connect.button');
    }
  }

  App.showConnect = ({ manual = false } = {}) => {
    App.state.conn = null;
    App.dropTarget = null;
    $('#shell').hidden = true;
    $('#connect').hidden = false;
    if (manual) autoStopped = true; // al desconectar a mano no se vuelve a entrar solo
    scan();
    if (!autoStopped) autoConnect();
  };

  /* ---------- Conexion automatica a la consola conocida ---------- */
  let autoStopped = false;
  let autoTimer = null;
  function autoBanner(text, { busy = true } = {}) {
    let el = $('#autoBanner');
    if (!el) {
      el = h('div', { class: 'auto-banner', id: 'autoBanner', role: 'status' });
      $('#loginForm').before(el);
    }
    el.replaceChildren(h('span', { class: 'spin' + (busy ? '' : ' idle') }), h('span', {}, text),
      h('button', { class: 'btn ghost', type: 'button', onclick: () => { autoStopped = true; clearTimeout(autoTimer); el.remove(); } }, t('common.cancel')));
    el.hidden = false;
  }
  async function autoConnect() {
    clearTimeout(autoTimer);
    if (autoStopped || App.state.autoConnect === false || $('#connect').hidden) return;
    const saved = App.saved.find((s) => s.hasPassword);
    if (!saved) return;
    autoBanner(t('connect.autoTrying', { host: saved.host }));
    let r;
    try { r = await call(api.ftp.auto()); } catch (ex) {
      autoBanner(t('connect.autoFail', { e: ex.message }), { busy: false });
      autoStopped = true;
      return;
    }
    if (autoStopped) return;
    if (r && r.host && r.mode) {
      const el = $('#autoBanner'); if (el) el.remove();
      App.state.conn = { host: r.host, server: r.mode === 'xbdm' ? t('connect.modeGame') : 'Aurora' };
      App.showShell();
      return;
    }
    if (r && r.skipped === 'offline') {
      // la consola esta apagada o fuera de la red: se vuelve a probar sin molestar
      autoBanner(t('connect.autoWaiting', { host: r.host }));
      autoTimer = setTimeout(autoConnect, 5000);
      return;
    }
    const el = $('#autoBanner'); if (el) el.remove();
  }
  App.autoConnect = autoConnect;

  App.checkXbdm = async () => {
    const el = $('#xbdmState');
    el.textContent = t('xbdm.checking');
    el.className = 'xbdm';
    App.state.xbdm = !!(await call(api.xbdm.probe()).catch(() => false));
    el.textContent = App.state.xbdm ? t('xbdm.on') : t('xbdm.off');
    el.className = 'xbdm' + (App.state.xbdm ? ' on' : '');
    el.title = App.state.xbdm ? t('xbdm.onTip') : t('xbdm.offTip');
  };

  /* Estado en vivo: juego en curso y si el FTP de Aurora esta abierto (se cierra dentro de los juegos). */
  let stateTimer = null;
  let lostCount = 0;
  // Al volver a la app (Android en segundo plano, ventana minimizada) se mira la consola al momento
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('#shell').hidden) App.refreshLive(); });
  App.state.live = { ftp: true, running: null };
  let liveBusy = false;
  // estado de la consola: cada 2 s en Aurora; con un juego abierto cada 4 s (la consola trabaja lo menos posible)
  let lastLive = 0;
  function liveTick() {
    if (document.hidden || $('#shell').hidden) return;
    const r = App.state.live && App.state.live.running;
    if (Date.now() - lastLive < (r && !r.isDash ? 4000 : 2000)) return;
    lastLive = Date.now();
    App.refreshLive();
  }
  App.refreshLive = async () => {
    if (!App.state.conn || liveBusy) return;
    let s;
    liveBusy = true;
    try { s = await call(api.consola.state()); } catch (_) { return; } finally { liveBusy = false; }
    if (!s.connected) return;
    const wasFtp = App.state.live.ftp;
    // Consola perdida (reinicio, apagado, fuera de la red): ni FTP ni xbdm contestan dos veces seguidas
    const gone = !s.ftp && !s.xbdm;
    lostCount = gone ? lostCount + 1 : 0;
    if (lostCount >= 2 && !App.state.lost) {
      App.state.lost = true;
      App.state.backCount = 0;
      document.documentElement.classList.add('console-lost');
      lostBanner(true);
      clearInterval(stateTimer);
      stateTimer = setInterval(liveTick, 1000);
    } else if (!gone && App.state.lost) {
      // Al arrancar, xbdm contesta antes que Aurora: se espera a que la consola este lista de verdad (FTP de Aurora
      // abierto, o un juego en marcha) dos veces seguidas antes de reconectar.
      const r = s.running;
      const ready = s.ftp || (r && r.path && !r.isDash);
      App.state.backCount = ready ? (App.state.backCount || 0) + 1 : 0;
      lostBanner(true, ready ? 'live.backSoon' : 'live.booting');
      if (App.state.backCount >= 2) {
        App.state.lost = false;
        document.documentElement.classList.remove('console-lost');
        await call(api.consola.recovered()).catch(() => {});
        lostBanner(false);
        App.toast(t('live.back'));
        clearInterval(stateTimer);
        stateTimer = setInterval(liveTick, 1000);
        App.checkXbdm();
        setTimeout(() => App.refresh(), 300); // la vista vuelve a leer la consola
      }
    }
    App.state.live = s;
    if (s.xbdm !== App.state.xbdm) {
      App.state.xbdm = s.xbdm;
      const el = $('#xbdmState');
      el.textContent = s.xbdm ? t('xbdm.on') : t('xbdm.off');
      el.className = 'xbdm' + (s.xbdm ? ' on' : '');
    }
    if (App.state.lost) {
      const el = $('#xbdmState'); el.textContent = t('live.lostPill'); el.className = 'xbdm lost';
    }
    const pill = $('#inGame');
    const r = s.running;
    const game = r && r.path && !r.isDash;
    // juego recien abierto: parches de Xenia guardados con "aplicar siempre"
    const runKey = game ? `${r.titleId || ''}|${r.path}` : '';
    if (runKey !== App.state.runKey) {
      const first = App.state.runKey === undefined;
      App.state.runKey = runKey;
      if (game && r.titleId && !first && App.patchAuto) App.patchAuto(r.titleId);
      // las vistas que muestran el juego en marcha se actualizan al momento (sin tener que cambiar de pestana)
      if (!first) document.dispatchEvent(new CustomEvent('game-change', { detail: { running: game ? r : null, live: s } }));
    }
    pill.hidden = !game && s.ftp;
    if (!pill.hidden) {
      const lib = App.libraryIndex ? App.libraryIndex() : [];
      const p = (r && r.path || '').toLowerCase();
      const g = game && (lib.find((x) => x.path.toLowerCase() === p) || (r.titleId && lib.find((x) => (x.titleId || '').toUpperCase() === r.titleId)));
      const name = game ? (g ? (g.officialName || g.name) : (r.path.split('/').slice(-2, -1)[0] || r.titleId)) : '';
      pill.replaceChildren(App.icon('pad'), game ? t('live.playing', { name }) : '', s.ftp ? '' : App.h('em', {}, t('live.ftpOff')));
      pill.title = t('live.tip');
    }
    document.dispatchEvent(new CustomEvent('live-state', { detail: s }));
    if (wasFtp !== s.ftp) document.dispatchEvent(new CustomEvent('live-change', { detail: s }));
  };

  /** Aviso fijo mientras la consola no esta: se reconecta sola, sin tener que desconectar. */
  function lostBanner(on, key = 'live.lostWait') {
    let el = document.getElementById('lostBanner');
    if (!on) { if (el) el.remove(); return; }
    if (!el) {
      el = App.h('div', { id: 'lostBanner', class: 'lost-banner', role: 'status' },
        App.h('div', { class: 'scan-ring busy', style: 'width:18px;height:18px' }, App.h('i'), App.h('i'), App.h('i'), App.h('i')),
        App.h('span', { class: 'lb-text' }),
        App.h('button', { class: 'btn ghost', onclick: () => App.refreshLive() }, t('live.retryNow')));
      document.body.append(el);
    }
    el.querySelector('.lb-text').textContent = t(key, { host: App.state.conn ? App.state.conn.host : '' });
  }

  /** Tras ordenar un reinicio: la app se queda conectada esperando a la consola (sin volver a la pantalla de conexion). */
  App.awaitReboot = () => {
    lostCount = 2;
    App.state.lost = true;
    App.state.backCount = 0;
    lostBanner(true, 'live.rebooting');
    document.documentElement.classList.add('console-lost');
    const el = $('#xbdmState'); el.textContent = t('live.lostPill'); el.className = 'xbdm lost';
    clearInterval(stateTimer);
    stateTimer = setInterval(liveTick, 1000);
    // cuando vuelva, refreshLive restaura el ritmo normal
  };

  App.showShell = () => {
    clearInterval(stateTimer);
    stateTimer = setInterval(liveTick, 1000);
    setTimeout(App.refreshLive, 1500);
    setTimeout(() => App.auroraAuto && App.auroraAuto(), 6000);
    $('#connect').hidden = true;
    $('#shell').hidden = false;
    $('#consoleHost').textContent = App.state.conn.host;
    $('#consoleServer').textContent = App.state.conn.server;
    App.applyStatic();
    App.go('home');
    App.checkXbdm();
  };

  App.initConnect = () => {
    if (App.saved[0]) {
      $('#host').value = App.saved[0].host;
      $('#user').value = App.saved[0].user || 'xboxftp';
      if (App.saved[0].hasPassword) $('#password').placeholder = t('connect.savedPass');
    }
    const auto = $('#autoConnect');
    if (auto) auto.checked = App.state.autoConnect !== false;
    $('#loginForm').addEventListener('submit', onConnect);
    $('#rescan').addEventListener('click', scan);
    // encender la consola desde la pantalla de conexion (infrarrojos); al responder se conecta sola
    $('#powerOnBtn').addEventListener('click', () => App.powerOn());
    App.retryConnect = () => { autoStopped = false; scan(); setTimeout(autoConnect, 1500); };
    api.discover.onFound((c) => { found.set(c.host, c); renderFound(); });
    api.discover.onProgress((p) => { if (scanning) $('#scanStatus').textContent = `${t('connect.scanning')} ${Math.round(p * 100)}%`; });
  };
})();
