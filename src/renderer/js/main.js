'use strict';
/* Arranque de la interfaz. */
(async () => {
  const { api, call, $, $$ } = App;
  const s = await call(api.settings.get());
  App.state.lang = s.lang || 'es';
  App.state.theme = s.theme || 'xbox';
  App.state.motion = s.motion !== false;
  App.state.gamesDir = s.gamesDir || '/Hdd1/Games';
  App.state.scale = s.scale || 'auto';
  App.state.confirmSwitch = s.confirmSwitch !== false;
  App.state.autoConnect = s.autoConnect !== false;
  App.state.achievements = s.achievements !== false;
  App.state.achStyle = s.achStyle || null;
  if (location.hash !== '#mini') App.applyScale();
  App.saved = s.consoles || [];
  App.applyTheme();
  if (location.hash === '#mini') return; // ventana flotante de FPS: solo el tema; no conecta ni arranca nada
  App.applyStatic();
  App.initConnect();

  $$('.piv').forEach((b) => b.addEventListener('click', () => (b.dataset.view === 'more' ? App.moreSheet() : App.go(b.dataset.view))));
  $('#refresh').addEventListener('click', () => { App.checkXbdm(); App.go(App.state.current); });
  $('#disconnect').addEventListener('click', () => App.powerSheet());
  $('#patreonBtn').addEventListener('click', () => api.app.open(App.PATREON));
  call(api.app.info()).then((i) => { const v = $('#appVersion'); if (v && i && i.version) v.textContent = `v${i.version}`; }).catch(() => {});
  $('#xbdmState').addEventListener('click', () => { if (!App.state.xbdm) App.explainXbdm(); });
  $('#dockCancel').addEventListener('click', () => api.transfer.cancel());
  api.transfer.on(App.onTransfer);
  $('#updateBadge').addEventListener('click', () => App.showUpdate());
  $('#linkBadge').addEventListener('click', () => App.go('settings'));
  $('#consoleModeBtn').addEventListener('click', () => App.consoleMode());
  $('#audioBadge').addEventListener('click', () => App.go('consola', 'audio'));
  App.state.autoUpdate = s.autoUpdate !== false;
  if (App.state.autoUpdate) setTimeout(() => App.checkUpdates({ silent: true }), 2500);

  // F11: pantalla completa (tambien en la pantalla de conexion)
  addEventListener('keydown', (e) => { if (e.key === 'F11') { e.preventDefault(); api.app.fullscreen(); } });
  $('#fullscreen').addEventListener('click', () => api.app.fullscreen());
  // Atajos: Ctrl+1..7 cambian de pivote, F5 recarga
  addEventListener('keydown', (e) => {
    if ($('#shell').hidden) return;
    if (e.ctrlKey && /^[1-8]$/.test(e.key)) { e.preventDefault(); const b = $$('.piv')[Number(e.key) - 1]; if (b) App.go(b.dataset.view); }
    if (e.key === 'F5') { e.preventDefault(); App.go(App.state.current); }
  });
  App.showConnect();
})();
