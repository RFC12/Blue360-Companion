'use strict';
/*
 * Agregar a la consola: una sola ventana para enviar cualquier archivo o carpeta. Arriba, que; abajo, a donde.
 * Se abre desde el boton de la cabecera, Inicio, soltando archivos en cualquier pantalla o pegandolos (Ctrl+V).
 * Los juegos, DLC y Title Updates los reconoce y ofrece Instalar, que los deja donde Aurora los encuentra.
 */
(() => {
  const { api, h, t, call, icon } = App;
  const GAME = /\.(iso|rar|r\d\d|xex)$|^[0-9A-F]{16,42}$|^tu[0-9a-f]{8}_[0-9a-f]{8}$/i;
  const base = (p) => String(p).split(/[\\/]/).filter(Boolean).pop();
  const recent = () => { try { return JSON.parse(localStorage.getItem('add.recent') || '[]').filter((x) => typeof x === 'string').slice(0, 4); } catch (_) { return []; } };
  const remember = (d) => { try { localStorage.setItem('add.recent', JSON.stringify([d, ...recent().filter((x) => x !== d)].slice(0, 4))); } catch (_) { /* sin almacenamiento */ } };

  App.addToConsole = ({ paths = [], dest = null } = {}) => {
    const picked = [...new Set(paths)];
    let dir = dest || recent()[0] || '/Hdd1';
    const reopen = () => App.addToConsole({ paths: picked, dest: dir });
    async function pick(kind) {
      let got = null;
      try { got = App.isAndroid ? await App.localPicker({ title: t('add.pickT') }) : await call(api.content.pick(kind)); } catch (err) { App.toast(err.message, true); }
      for (const p of got || []) if (!picked.includes(p)) picked.push(p);
      reopen();
    }
    App.sheet((close) => {
      const what = h('div', { class: 'add-what' });
      const tip = h('div', {});
      const chips = h('div', { class: 'chips lp-roots' });
      const crumb = h('div', { class: 'lp-crumb mono' });
      const list = h('div', { class: 'lp-list add-list', role: 'list' });
      const send = h('button', { class: 'btn primary', disabled: true });
      let names = new Map(); let ready = false; let token = 0;
      function paint() {
        what.replaceChildren(...picked.map((p) => h('span', { class: 'pill add-item', title: p }, base(p), h('button', { class: 'icon-btn small', 'aria-label': t('add.remove', { name: base(p) }), onclick: () => { picked.splice(picked.indexOf(p), 1); paint(); } }, icon('close')))),
          ...(App.isAndroid ? [h('button', { class: 'btn', onclick: () => pick('files') }, icon('phone'), t(picked.length ? 'add.more' : 'add.phone'))]
            : [h('button', { class: 'btn', onclick: () => pick('files') }, icon('file'), t('add.files')), h('button', { class: 'btn', onclick: () => pick('folder') }, icon('folder'), t('add.folder'))]));
        tip.replaceChildren(...(picked.some((p) => GAME.test(base(p))) ? [h('div', { class: 'callout info' }, icon('pad'), h('div', {}, h('b', {}, t('add.gameT')), h('p', {}, t('add.gameSub')), h('button', { class: 'btn primary', onclick: () => { close(); App.go('install', { paths: picked }); } }, icon('download'), t('add.gameGo'))))] : []));
        send.disabled = !picked.length || !ready || dir === '/';
        send.replaceChildren(icon('upload'), dir === '/' ? t('add.chooseDrive') : t('add.send', { path: dir }));
      }
      async function open(d) {
        const my = ++token; dir = d; ready = false; paint();
        const up = d !== '/' ? (d.replace(/\/[^/]+$/, '') || '/') : null;
        crumb.replaceChildren(...[up ? h('button', { class: 'icon-btn', 'aria-label': t('lp.up'), onclick: () => open(up) }, icon('up')) : null, h('span', {}, d === '/' ? t('files.drives') : d)].filter(Boolean));
        list.replaceChildren(h('div', { class: 'muted lp-empty' }, t('common.loading')));
        let items;
        try { items = await call(api.ftp.list(d)); } catch (err) { if (my === token) list.replaceChildren(App.errorBox(err)); return; }
        if (my !== token) return;
        ready = true; names = new Map(items.map((i) => [i.name.toLowerCase(), i]));
        const dirs = items.filter((i) => i.isDir).sort((a, b) => a.name.localeCompare(b.name)); const files = items.length - dirs.length;
        list.replaceChildren(...dirs.map((i) => h('div', { class: 'add-row', role: 'listitem' }, h('button', { class: 'lp-name', onclick: () => open(i.path) }, icon('folder'), h('span', {}, i.name)))),
          ...(dirs.length ? [] : [h('div', { class: 'muted lp-empty' }, t('add.noDirs'))]), ...(files ? [h('div', { class: 'muted small add-count' }, t('add.filesHere', { n: files }))] : []));
        paint();
      }
      async function paintChips() {
        let drives = []; try { drives = (await call(api.ftp.list('/'))).filter((i) => i.isDir && !/^(game|flash|media|sfc|dvd)/i.test(i.name)); } catch (_) { /* sin raiz */ }
        const seen = new Set();
        chips.replaceChildren(...[...drives.map((d) => ({ p: d.path, l: d.name, i: /usb/i.test(d.name) ? 'usb' : 'drive' })), ...recent().map((p) => ({ p, l: p, i: 'folder' }))]
          .filter((c) => !seen.has(c.p) && seen.add(c.p)).map((c) => h('button', { class: 'chip', title: c.p, onclick: () => open(c.p) }, icon(c.i), c.l)));
      }
      send.addEventListener('click', async () => {
        const target = dir; const files = [...picked]; const hit = files.map(base).filter((n) => names.has(n.toLowerCase()));
        close();
        if (hit.length && !(await App.confirm(t('add.overT', { n: hit.length }), t('add.overB', { list: hit.slice(0, 6).join(', ') + (hit.length > 6 ? '…' : '') }), t('add.overGo')))) { App.addToConsole({ paths: files, dest: target }); return; }
        try {
          const r = await call(api.files.uploadPaths({ paths: files, dest: target }));
          remember(target); App.toast(t('add.done', { n: r.files, path: target }));
          if (App.state.current === 'files') App.go('files');
        } catch (err) { if (!/cancelad/i.test(err.message)) App.toast(err.message, true); }
      });
      const mk = h('button', { class: 'btn ghost', onclick: () => {
        // en la misma ventana: abrir otra taparia esta
        const inp = h('input', { placeholder: t('files.newDirName'), 'aria-label': t('files.newDirName'), spellcheck: 'false', maxlength: '42' });
        const form = h('form', { class: 'pw-row' }, icon('folderplus'), inp, h('button', { class: 'btn primary' }, t('add.create')));
        form.addEventListener('submit', async (e) => { e.preventDefault(); const n = inp.value.trim(); if (!n || dir === '/') return; if (/[\\/:*?"<>|]/.test(n)) { App.toast(t('add.badName'), true); return; } try { const p = App.joinPath(dir, n); await call(api.files.mkdir(p)); form.remove(); open(p); } catch (err) { App.toast(err.message, true); } });
        const old = list.previousElementSibling; if (old && old.tagName === 'FORM') { old.remove(); return; }
        list.before(form); inp.focus();
      } }, icon('folderplus'), t('files.newDir'));
      paintChips(); open(dir);
      return h('div', { class: 'add' }, h('h3', {}, t('add.title')), what, tip, h('b', { class: 'add-to' }, t('add.where')), chips, crumb, list,
        h('div', { class: 'lp-foot' }, mk, h('div', { class: 'toolbar' }, h('button', { class: 'btn ghost', onclick: close }, t('common.cancel')), send)));
    });
  };

  const connected = () => { const s = document.getElementById('shell'); return s && !s.hidden; };
  document.getElementById('addBtn').addEventListener('click', () => App.addToConsole({ dest: App.state.current === 'files' && App.filesDir ? App.filesDir() : null }));
  // pegar archivos copiados en el Explorador
  addEventListener('paste', (e) => {
    if (!connected() || !e.clipboardData || !e.clipboardData.files.length || /^(input|textarea)$/i.test((e.target && e.target.tagName) || '') || document.querySelector('dialog[open]')) return;
    const paths = [...e.clipboardData.files].map((f) => api.pathFor(f)).filter(Boolean);
    if (!paths.length) return;
    e.preventDefault(); App.addToConsole({ paths, dest: App.state.current === 'files' && App.filesDir ? App.filesDir() : null });
  });
})();
