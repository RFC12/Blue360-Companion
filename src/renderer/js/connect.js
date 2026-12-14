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
      await call(api.ftp.connect({ host, user: $('#user').value.trim(), password: $('#password').value, remember: $('#remember').checked }));
      $('#password').value = '';
      App.state.conn = { host, server: (found.get(host) || {}).server || 'FTP' };
      App.showShell();
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = t('connect.button');
    }
  }

  App.showConnect = () => {
    App.state.conn = null;
    App.dropTarget = null;
    $('#shell').hidden = true;
    $('#connect').hidden = false;
    scan();
  };

  App.checkXbdm = async () => {
    const el = $('#xbdmState');
    el.textContent = t('xbdm.checking');
    el.className = 'xbdm';
    App.state.xbdm = !!(await call(api.xbdm.probe()).catch(() => false));
    el.textContent = App.state.xbdm ? t('xbdm.on') : t('xbdm.off');
    el.className = 'xbdm' + (App.state.xbdm ? ' on' : '');
    el.title = App.state.xbdm ? t('xbdm.onTip') : t('xbdm.offTip');
  };

  App.showShell = () => {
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
    $('#loginForm').addEventListener('submit', onConnect);
    $('#rescan').addEventListener('click', scan);
    api.discover.onFound((c) => { found.set(c.host, c); renderFound(); });
    api.discover.onProgress((p) => { if (scanning) $('#scanStatus').textContent = `${t('connect.scanning')} ${Math.round(p * 100)}%`; });
  };
})();
