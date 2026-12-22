'use strict';
/* Archivos: explorador FTP de la consola con unidades, historial, seleccion multiple, arrastrar y soltar,
   menu contextual, editor de texto y ejecucion de .xex. */
(() => {
  const { api, h, t, call, icon } = App;
  let cwd = '/Hdd1';
  const back = [];
  const fwd = [];
  let sort = { key: 'name', dir: 1 };
  let pickMode = null; // {onPick(path)} cuando otra vista pide elegir una carpeta

  const ext = (n) => (n.includes('.') ? n.split('.').pop().toLowerCase() : '');
  const TEXT = ['ini', 'txt', 'log', 'cfg', 'xml', 'json', 'lua', 'md', 'nfo', 'csv'];
  const isStfsName = (n) => !n.includes('.') && /^[0-9A-F]{16,}$|^tu[0-9a-f]+_[0-9a-f]+$/i.test(n);
  function kindOf(it) {
    if (it.isDir) return 'dir';
    const e = ext(it.name);
    if (e === 'xex') return 'xex';
    if (TEXT.includes(e)) return 'text';
    if (['png', 'jpg', 'jpeg', 'bmp', 'dds'].includes(e)) return 'image';
    if (isStfsName(it.name)) return 'pkg';
    return 'file';
  }
  const ICON = { dir: 'folder', xex: 'xex', text: 'doc', image: 'image', pkg: 'pkg', file: 'file' };

  function nav(path, push = true) {
    if (push && path !== cwd) { back.push(cwd); fwd.length = 0; }
    cwd = path || '/';
    App.go('files');
  }
  App.openPath = (p) => nav(p);
  App.filesDir = () => (cwd === '/' ? null : cwd);

  /** Selector de archivos de la consola (cualquier unidad). Devuelve la ruta FTP elegida o null. */
  App.pickConsoleFile = ({ title, filter = /\.xex$/i, start = '/Hdd1' } = {}) => new Promise((resolve) => {
    let dir = start;
    let chosen = null;
    App.sheet((close) => {
      const crumbs = h('div', { class: 'pathbar' });
      const listBox = h('div', { class: 'fm-list picker-list' });
      const okBtn = h('button', { class: 'btn primary', disabled: true }, icon('check'), t('picker.use'));
      const sel = h('div', { class: 'mono muted', style: 'min-height:18px;margin-top:8px' });
      async function load(p) {
        dir = p; chosen = null; okBtn.disabled = true; sel.textContent = '';
        crumbs.textContent = '';
        const parts = p.split('/').filter(Boolean);
        crumbs.append(h('button', { onclick: () => load('/') }, t('picker.drives')));
        parts.forEach((x, i) => crumbs.append(h('span', { class: 'sep' }, '›'), h('button', { onclick: () => load('/' + parts.slice(0, i + 1).join('/')) }, x)));
        listBox.replaceChildren(App.loading());
        let items = [];
        try { items = await call(api.ftp.list(p)); } catch (err) { listBox.replaceChildren(App.errorBox(err)); return; }
        const rows = items.filter((i) => i.isDir || filter.test(i.name)).map((it) => {
          const row = h('div', { class: `fm-row ${it.isDir ? 'dir' : 'xex'}` }, h('div', { class: 'fm-name' }, icon(it.isDir ? 'folder' : 'xex'), h('span', {}, it.name)), h('div', { class: 'fm-size' }, it.isDir ? '' : App.size(it.size)), h('div'));
          row.addEventListener('click', () => {
            if (it.isDir) { load(it.path); return; }
            listBox.querySelectorAll('.fm-row').forEach((r) => r.classList.toggle('sel', r === row));
            chosen = it.path; okBtn.disabled = false; sel.textContent = it.path;
          });
          row.addEventListener('dblclick', () => { if (!it.isDir) { close(); resolve(it.path); } });
          return row;
        });
        listBox.replaceChildren(...(rows.length ? rows : [h('div', { class: 'empty' }, h('p', {}, t('picker.empty')))]));
      }
      okBtn.addEventListener('click', () => { close(); resolve(chosen); });
      document.getElementById('sheet').addEventListener('close', () => resolve(null), { once: true });
      load(dir);
      return h('div', {}, h('h3', {}, title || t('picker.title')), h('p', { class: 'muted' }, t('picker.sub')), crumbs, listBox, sel,
        h('div', { class: 'dialog-actions' }, h('button', { class: 'btn ghost', onclick: () => { close(); resolve(null); } }, t('common.cancel')), okBtn));
    });
  });
  /** Ruta FTP -> ruta de DashLaunch: /Hdd1/x.xex -> Hdd:\x.xex, /Usb0/x -> Usb:\x */
  App.toDashPath = (p) => {
    const parts = p.split('/').filter(Boolean);
    const d = parts.shift();
    const map = { hdd1: 'Hdd', usb0: 'Usb' };
    return `${map[d.toLowerCase()] || d}:\\${parts.join('\\')}`;
  };
  App.fromDashPath = (v) => {
    const m = /^([A-Za-z0-9]+):\\(.*)$/.exec(v || '');
    if (!m) return '/Hdd1';
    const d = /^hdd$/i.test(m[1]) ? 'Hdd1' : /^usb$/i.test(m[1]) ? 'Usb0' : m[1];
    return `/${d}/${m[2].replace(/\\/g, '/')}`.replace(/\/[^/]*$/, '') || '/Hdd1';
  };
  App.editText = (p) => editText({ path: p, name: p.split('/').pop() });

  async function editText(it) {
    let text;
    try { text = await call(api.files.readText(it.path)); } catch (err) { App.toast(err.message, true); return; }
    App.sheet((close) => {
      const area = h('textarea', { class: 'editor', spellcheck: 'false' });
      area.value = text;
      return h('div', {},
        h('h3', {}, it.name), h('p', { class: 'muted mono' }, it.path),
        area,
        h('div', { class: 'dialog-actions' },
          h('span', { class: 'muted', style: 'margin-right:auto' }, t('files.editNote')),
          h('button', { class: 'btn ghost', onclick: close }, t('common.cancel')),
          h('button', { class: 'btn primary', onclick: async () => {
            try { await call(api.files.writeText({ path: it.path, text: area.value })); close(); App.toast(t('files.savedConsole', { name: it.name })); } catch (err) { App.toast(err.message, true); }
          } }, t('files.save'))));
    });
  }

  async function xexInfo(it) {
    App.sheet((close) => {
      const box = h('div', {}, App.loading());
      call(api.files.xexInfo(it.path)).then((x) => {
        const g = { titleId: x.titleIdHex, name: x.name || it.name, kind: 'xex', path: it.path };
        box.replaceChildren(h('div', { class: 'detail' }, App.coverEl(g),
          h('div', {}, h('h2', {}, x.name || it.name), h('dl', {},
            h('dt', {}, 'TitleID'), h('dd', { class: 'mono' }, x.titleIdHex || '—'),
            h('dt', {}, t('files.xexType')), h('dd', {}, x.flags.join(', ') || '—'),
            h('dt', {}, t('files.xexBase')), h('dd', { class: 'mono' }, `${App.hex(x.base)} – ${App.hex(x.end)}`),
            x.exec ? [h('dt', {}, t('files.xexVersion')), h('dd', { class: 'mono' }, App.hex(x.exec.version))] : null,
            x.exec && x.exec.discCount > 1 ? [h('dt', {}, t('games.disc')), h('dd', {}, `${x.exec.discNumber}/${x.exec.discCount}`)] : null),
          h('div', { class: 'actions' },
            h('button', { class: 'btn primary', onclick: () => { close(); App.launchXex(it.path, x.name || it.name); } }, icon('play'), t('games.launch')),
            h('button', { class: 'btn ghost', onclick: close }, t('common.close'))))));
      }).catch((err) => box.replaceChildren(App.errorBox(err), h('div', { class: 'dialog-actions' }, h('button', { class: 'btn ghost', onclick: close }, t('common.close')))));
      return box;
    });
  }

  App.views.files = async (arg) => {
    // atras de Android: primero la carpeta anterior
    App.state.backHandler = () => { if (App.state.current !== 'files' || !back.length) return false; fwd.push(cwd); cwd = back.pop(); App.state.navBack = true; App.go('files'); return true; };
    if (arg && arg.path) { if (arg.path !== cwd) back.push(cwd); cwd = arg.path; }
    if (arg && arg.pick) pickMode = { onPick: arg.pick };
    App.state.lastArg = null;
    let items;
    let listError = null;
    try { items = await call(api.ftp.list(cwd)); } catch (err) { listError = err; items = []; }
    let drives = [];
    try { drives = (await call(api.ftp.list('/'))).filter((i) => i.isDir); } catch (_) { /* sin raiz */ }

    const sel = new Set();
    let anchor = null;
    // buscar: filtra esta carpeta al escribir; «En subcarpetas» busca por toda la carpeta en la consola
    let q = '';
    const qn = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const sorted = () => [...items].filter((it) => !q || qn(it.name).includes(qn(q))).sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      const k = sort.key;
      const va = k === 'size' ? a.size || 0 : k === 'date' ? String(a.modified || '') : a.name.toLowerCase();
      const vb = k === 'size' ? b.size || 0 : k === 'date' ? String(b.modified || '') : b.name.toLowerCase();
      return (va < vb ? -1 : va > vb ? 1 : 0) * sort.dir;
    });

    /* acciones */
    const reload = () => App.go('files');
    const selected = () => items.filter((i) => sel.has(i.path));
    async function upload(folders) {
      try { const r = await call(api.files.pickUpload({ dest: cwd, folders })); if (r) { App.toast(t('files.uploadedN', { n: r.files })); reload(); } } catch (err) { if (!/cancelad/i.test(err.message)) App.toast(err.message, true); }
    }
    async function uploadPaths(paths, dest = cwd) {
      try {
        const r = await call(api.files.uploadPaths({ paths, dest }));
        // si se solto sobre una carpeta, el archivo esta dentro de ella: se dice donde
        App.toast(dest === cwd ? t('files.uploadedN', { n: r.files }) : t('files.uploadedInto', { n: r.files, name: dest.split('/').pop() }));
        reload();
      } catch (err) { if (!/cancelad/i.test(err.message)) App.toast(err.message, true); }
    }
    async function download(list) {
      try { const p = await call(api.files.downloadItems(list.map((i) => ({ path: i.path, isDir: i.isDir, size: i.size })))); if (p) App.toast(t('files.saved', { path: p })); } catch (err) { if (!/cancelad/i.test(err.message)) App.toast(err.message, true); }
    }
    async function rename(it) {
      const n = await App.prompt(t('files.renamePrompt'), it.name);
      if (!n || n === it.name) return;
      try { await call(api.files.rename({ from: it.path, to: App.joinPath(cwd, n) })); reload(); } catch (err) { App.toast(err.message, true); }
    }
    async function remove(list) {
      if (!list.length) return;
      const one = list.length === 1;
      const msg = one ? t('files.confirmDel', { name: list[0].name }) : t('files.confirmDelN', { n: list.length });
      const body = list.some((i) => i.isDir) ? t('files.confirmDelDir') : t('files.confirmDelBody');
      if (!(await App.confirm(msg, body, t('files.delete'), { danger: true }))) return;
      for (const it of list) {
        try { await call(api.files.remove({ path: it.path, isDir: it.isDir })); } catch (err) { App.toast(`${it.name}: ${err.message}`, true); break; }
      }
      reload();
    }
    async function mkdir() {
      const n = await App.prompt(t('files.newDirName'), '');
      if (!n) return;
      try { await call(api.files.mkdir(App.joinPath(cwd, n))); reload(); } catch (err) { App.toast(err.message, true); }
    }
    function open(it) {
      const k = kindOf(it);
      if (k === 'dir') return nav(it.path);
      if (k === 'xex') return App.launchXex(it.path, it.name);
      if (k === 'text') return editText(it);
      if (k === 'pkg') return App.toast(t('files.pkgHint'));
      return download([it]);
    }
    function menuFor(it, x, y) {
      if (!sel.has(it.path)) { sel.clear(); sel.add(it.path); paintSel(); }
      const list = selected();
      const k = kindOf(it);
      App.menu(x, y, [
        k === 'dir' ? { icon: 'folder', label: t('files.open'), run: () => nav(it.path) } : null,
        k === 'xex' ? { icon: 'play', label: t('files.runOnConsole'), run: () => App.launchXex(it.path, it.name) } : null,
        k === 'xex' ? { icon: 'info', label: t('files.xexInfo'), run: () => xexInfo(it) } : null,
        k === 'text' ? { icon: 'edit', label: t('files.edit'), run: () => editText(it) } : null,
        k === 'dir' ? { icon: 'pad', label: t('files.addRoot'), run: async () => {
          const r = await call(api.library.roots());
          await call(api.library.setRoots({ custom: [...new Set([...r.custom, it.path])], hidden: r.hidden }));
          App.toast(t('files.rootAdded', { path: it.path }));
        } } : null,
        '-',
        App.isAndroid ? null : { icon: 'download', label: list.length > 1 ? t('files.downloadN', { n: list.length }) : t('files.download'), run: () => download(list) },
        { icon: 'edit', label: t('files.rename'), disabled: list.length > 1, run: () => rename(it) },
        { icon: 'doc', label: t('files.copyPath'), run: () => { navigator.clipboard.writeText(it.path); App.toast(it.path); } },
        '-',
        { icon: 'trash', label: list.length > 1 ? t('files.deleteN', { n: list.length }) : t('files.delete'), danger: true, run: () => remove(list) },
      ]);
    }

    /* barra de ruta: migas o texto editable */
    const pathbar = h('div', { class: 'pathbar', title: t('files.pathTip') });
    function crumbs() {
      pathbar.textContent = '';
      const parts = cwd.split('/').filter(Boolean);
      pathbar.append(h('button', { onclick: () => nav('/') }, App.state.conn ? App.state.conn.host : '/'));
      parts.forEach((p, i) => pathbar.append(h('span', { class: 'sep' }, '›'), h('button', { onclick: () => nav('/' + parts.slice(0, i + 1).join('/')) }, p)));
    }
    pathbar.addEventListener('click', (e) => {
      if (e.target !== pathbar) return;
      const input = h('input', { value: cwd, spellcheck: 'false' });
      pathbar.replaceChildren(input);
      input.focus(); input.select();
      input.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') { const v = input.value.trim().replace(/\\/g, '/').replace(/^([A-Za-z0-9]+):/, '/$1').replace(/\/+$/, ''); nav(v.startsWith('/') ? v || '/' : `/${v}`); }
        if (ev.key === 'Escape') crumbs();
      });
      input.addEventListener('blur', crumbs);
    });
    crumbs();

    const bar = h('div', { class: 'fm-bar' },
      h('button', { class: 'icon-btn', disabled: !back.length, 'aria-label': t('files.back'), title: t('files.back'), onclick: () => { fwd.push(cwd); cwd = back.pop(); App.go('files'); } }, icon('back')),
      h('button', { class: 'icon-btn', disabled: !fwd.length, 'aria-label': t('files.forward'), title: t('files.forward'), onclick: () => { back.push(cwd); cwd = fwd.pop(); App.go('files'); } }, icon('fwd')),
      h('button', { class: 'icon-btn', disabled: cwd === '/', 'aria-label': t('files.up'), title: t('files.up'), onclick: () => nav(App.parent(cwd)) }, icon('up')),
      h('button', { class: 'icon-btn', 'aria-label': t('top.refresh'), title: t('top.refresh'), onclick: reload }, icon('refresh')),
      pathbar);

    const findOut = h('div', { class: 'fm-find-out', hidden: true });
    const searchIn = h('input', { type: 'search', placeholder: t('files.searchPh'), 'aria-label': t('files.searchPh'), autocomplete: 'off', spellcheck: 'false' });
    let qT = 0;
    searchIn.addEventListener('input', () => { clearTimeout(qT); qT = setTimeout(() => { q = searchIn.value.trim(); findOut.hidden = true; paintRows(); }, 120); });
    const deepBtn = h('button', { class: 'btn ghost', onclick: async () => {
      const term = searchIn.value.trim();
      if (term.length < 2) { App.toast(t('files.searchShort')); return; }
      deepBtn.disabled = true;
      findOut.hidden = false;
      findOut.replaceChildren(h('p', { class: 'muted small' }, t('files.searching', { p: cwd })));
      try {
        const r = await call(api.ftp.find({ dir: cwd, q: term }));
        findOut.replaceChildren(h('div', { class: 'row-head' }, h('b', {}, t('files.found', { n: r.results.length, q: term })), h('button', { class: 'icon-btn', 'aria-label': t('common.close'), onclick: () => { findOut.hidden = true; } }, icon('close'))),
          ...(r.results.length ? r.results.map((e) => h('button', { class: 'fm-find-row', onclick: () => nav(e.isDir ? e.path : App.parent(e.path)) }, icon(e.isDir ? 'folder' : 'file'), h('span', {}, e.name), h('small', { class: 'mono muted' }, App.parent(e.path)), h('small', { class: 'muted' }, e.isDir ? '' : App.size(e.size))))
            : [h('p', { class: 'muted small' }, t('files.noneFound'))]),
          r.truncated ? h('p', { class: 'muted small' }, t('files.truncated')) : null);
      } catch (err) { findOut.replaceChildren(App.errorBox(err)); } finally { deepBtn.disabled = false; }
    } }, icon('search'), t('files.searchDeep'));
    const searchRow = h('div', { class: 'fm-search' }, h('div', { class: 'search' }, icon('search'), searchIn), deepBtn);
    const head = h('div', { class: 'fm-head' });
    const sortBtn = (key, label) => h('button', { onclick: () => { sort = { key, dir: sort.key === key ? -sort.dir : 1 }; paintRows(); } }, label + (sort.key === key ? (sort.dir > 0 ? ' ↑' : ' ↓') : ''));
    const list = h('div', { class: 'fm-list', tabindex: '0' });
    const rowsBox = h('div', {});
    const foot = h('div', { class: 'fm-foot' });

    function paintSel() {
      rowsBox.querySelectorAll('.fm-row').forEach((r) => r.classList.toggle('sel', sel.has(r.dataset.path)));
      const s = selected();
      foot.replaceChildren(h('span', {}, t('files.countN', { n: items.length })), h('span', {}, s.length ? t('files.selN', { n: s.length, size: App.size(s.reduce((a, i) => a + (i.isDir ? 0 : i.size || 0), 0)) }) : ''));
    }
    function paintRows() {
      head.replaceChildren(sortBtn('name', t('files.colName')), sortBtn('size', t('files.colSize')), sortBtn('date', t('files.colDate')));
      rowsBox.textContent = '';
      const rows = sorted();
      if (!rows.length) {
        rowsBox.append(listError ? App.errorBox(listError) : h('div', { class: 'empty' }, icon('folder'), h('p', {}, q ? t('files.noMatch', { q }) : t('files.empty'))));
      }
      rows.forEach((it, i) => {
        const k = kindOf(it);
        const row = h('div', { class: `fm-row ${k}`, 'data-path': it.path, draggable: 'false' },
          h('div', { class: 'fm-name' }, icon(ICON[k]), h('span', { title: it.name }, it.name),
            k === 'xex' ? h('button', { class: 'btn ghost run-btn', style: 'padding:3px 10px', onclick: (e) => { e.stopPropagation(); App.launchXex(it.path, it.name); } }, icon('play'), t('files.run')) : null),
          h('div', { class: 'fm-size' }, it.isDir ? '' : App.size(it.size)),
          h('div', { class: 'fm-date' }, it.modified ? String(it.modified).replace(/^(\d{4}-\d{2}-\d{2})[-T ]/, '$1 ').slice(0, 16) : ''));
        row.addEventListener('click', (e) => {
          if (e.shiftKey && anchor !== null) {
            const [a, b] = [anchor, i].sort((x, y) => x - y);
            if (!e.ctrlKey) sel.clear();
            rows.slice(a, b + 1).forEach((r) => sel.add(r.path));
          } else if (e.ctrlKey || e.metaKey) {
            if (sel.has(it.path)) sel.delete(it.path); else sel.add(it.path);
            anchor = i;
          } else { sel.clear(); sel.add(it.path); anchor = i; }
          paintSel();
        });
        row.addEventListener('dblclick', () => open(it));
        row.addEventListener('contextmenu', (e) => { e.preventDefault(); menuFor(it, e.clientX, e.clientY); });
        if (it.isDir) {
          row.addEventListener('dragover', (e) => { e.preventDefault(); row.classList.add('drop'); App.$('#dropText').textContent = t('files.dropInto', { name: it.name }); });
          row.addEventListener('dragleave', () => row.classList.remove('drop'));
          row.addEventListener('drop', (e) => {
            e.preventDefault(); e.stopPropagation();
            row.classList.remove('drop');
            App.endDrag();
            const paths = [...e.dataTransfer.files].map((f) => api.pathFor(f)).filter(Boolean);
            if (paths.length) uploadPaths(paths, it.path);
          });
        }
        rowsBox.append(row);
      });
      paintSel();
    }
    list.append(head, rowsBox);
    list.addEventListener('contextmenu', (e) => {
      if (e.target.closest('.fm-row')) return;
      e.preventDefault();
      App.menu(e.clientX, e.clientY, [
        ...(App.isAndroid ? [{ icon: 'upload', label: t('files.uploadFiles'), run: () => App.addToConsole({ dest: App.filesDir() }) }] : [{ icon: 'upload', label: t('files.uploadFiles'), run: () => upload(false) },
          { icon: 'upload', label: t('files.uploadFolder'), run: () => upload(true) }]),
        { icon: 'folderplus', label: t('files.newDir'), run: mkdir },
        '-', { icon: 'refresh', label: t('top.refresh'), run: reload },
      ]);
    });
    list.addEventListener('keydown', (e) => {
      const rows = sorted();
      if (e.key === 'Delete') remove(selected());
      else if (e.key === 'F2' && selected().length === 1) rename(selected()[0]);
      else if (e.key === 'Enter' && selected().length === 1) open(selected()[0]);
      else if (e.key === 'Backspace') nav(App.parent(cwd));
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); rows.forEach((r) => sel.add(r.path)); paintSel(); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        let i = anchor === null ? -1 : anchor;
        i = Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)));
        anchor = i; sel.clear(); if (rows[i]) sel.add(rows[i].path); paintSel();
        const r = rowsBox.children[i]; if (r && r.scrollIntoView) r.scrollIntoView({ block: 'nearest' });
      }
    });
    paintRows();

    const setDrop = () => { App.dropTarget = { text: t('files.dropHere', { path: cwd }), onDrop: (paths) => uploadPaths(paths) }; };
    setDrop();

    const side = h('div', { class: 'drives' }, h('div', { class: 'drive-head' }, t('files.drives')),
      drives.map((d) => h('button', { class: 'drive' + (cwd === d.path || cwd.startsWith(d.path + '/') ? ' on' : ''), onclick: () => nav(d.path) }, icon(/usb/i.test(d.name) ? 'usb' : 'drive'), d.name)),
      h('div', { class: 'drive-head' }, t('files.places')),
      [['/Hdd1/Content/0000000000000000', t('files.pContent')], ['/Hdd1/Games', t('files.pGames')], ['/Hdd1/Apps', t('files.pApps')]].map(([p, l]) => h('button', { class: 'drive' + (cwd === p ? ' on' : ''), onclick: () => nav(p) }, icon('folder'), l)));

    const actions = pickMode
      ? [h('button', { class: 'btn ghost', onclick: () => { pickMode = null; App.go('games'); } }, t('common.cancel')),
        h('button', { class: 'btn primary', onclick: () => { const m = pickMode; pickMode = null; m.onPick(cwd); } }, icon('check'), t('files.pickThis'))]
      : [h('button', { class: 'btn ghost', onclick: mkdir }, icon('folderplus'), t('files.newDir')),
        h('button', { class: 'btn ghost pc-only', onclick: () => upload(true) }, icon('upload'), t('files.uploadFolder')),
        h('button', { class: 'btn primary pc-only', onclick: () => upload(false) }, icon('upload'), t('files.uploadFiles')),
        App.isAndroid ? h('button', { class: 'btn primary', onclick: () => App.addToConsole({ dest: App.filesDir() }) }, icon('upload'), t('files.uploadFiles')) : null];

    return h('div', {},
      App.pageHead(pickMode ? t('files.pickTitle') : t('files.title'), pickMode ? t('files.pickSub') : t('files.sub'), ...actions),
      h('div', { class: 'fm' }, side, h('div', {}, bar, searchRow, findOut, list, foot)));
  };
})();
