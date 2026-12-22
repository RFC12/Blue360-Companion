'use strict';
/* Nucleo de la interfaz: utilidades, dialogos, menu contextual, transferencias y navegacion entre pivotes.
   Todo lo que viene de la consola se inserta como texto (nunca como HTML). */
(() => {
  const api = window.companion;
  const App = (window.App = { api, isAndroid: window.COMPANION_PLATFORM === 'android', views: {}, state: { lang: 'es', theme: 'xbox', motion: true, conn: null, xbdm: false, current: 'home', gamesDir: '/Hdd1/Games' } });

  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];
  App.$ = $;
  App.$$ = $$;

  App.t = function t(key, vars = {}) {
    const L = window.I18N[App.state.lang] || window.I18N.es;
    // en Android, un texto puede tener su variante "<clave>@android"
    if (App.isAndroid && (L[`${key}@android`] !== undefined || window.I18N.en[`${key}@android`] !== undefined || window.I18N.es[`${key}@android`] !== undefined)) key = `${key}@android`;
    // idiomas que no tienen un texto: primero ingles y despues espanol
    const B = App.state.lang !== 'es' && window.I18N.en ? window.I18N.en : window.I18N.es;
    const s = L[key] !== undefined ? L[key] : B[key] !== undefined ? B[key] : window.I18N.es[key] !== undefined ? window.I18N.es[key] : key;
    return String(s).replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? vars[k] : ''));
  };
  const t = App.t;

  App.h = function h(tag, attrs = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style') el.style.cssText = v; // CSSOM: permitido por la CSP
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid === null || kid === undefined || kid === false) continue;
      el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    }
    return el;
  };
  const h = App.h;

  App.icon = (id, cls) => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    if (cls) s.setAttribute('class', cls);
    const u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    u.setAttribute('href', `#i-${id}`);
    s.append(u);
    return s;
  };
  App.hex = (n) => (n === null || n === undefined ? '—' : '0x' + n.toString(16).toUpperCase().padStart(8, '0'));
  App.size = (b) => {
    if (b === null || b === undefined || Number.isNaN(b)) return '';
    if (b < 1024) return `${b} B`;
    if (b < 1048576) return `${(b / 1024).toFixed(1)} KB`;
    if (b < 1073741824) return `${(b / 1048576).toFixed(1)} MB`;
    return `${(b / 1073741824).toFixed(2)} GB`;
  };
  App.call = async (promise) => {
    const r = await promise;
    if (!r.ok) { const e = new Error(r.error); e.code = r.code; throw e; }
    return r.data;
  };
  App.joinPath = (dir, name) => `${dir.replace(/\/$/, '')}/${name}`;
  App.parent = (p) => p.replace(/\/[^/]+\/?$/, '') || '/';
  App.base = (p) => p.split('/').filter(Boolean).pop() || '/';

  /* ---------- Aviso ---------- */
  let toastTimer;
  App.toast = (msg, bad = false) => {
    const el = $('#toast');
    el.textContent = msg;
    el.className = 'toast' + (bad ? ' bad' : '');
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, bad ? 8000 : 4000);
  };

  /* ---------- Dialogos ---------- */
  App.confirm = (title, body, yes, { danger = false } = {}) => new Promise((resolve) => {
    const d = $('#confirm');
    $('#confirmTitle').textContent = title;
    const b = $('#confirmBody');
    b.textContent = '';
    if (body instanceof Node) b.append(body); else b.textContent = body || '';
    const y = $('#confirmYes');
    y.textContent = yes;
    y.className = danger ? 'btn danger' : 'btn primary';
    $('#confirmNo').textContent = t('common.cancel');
    $('#confirmNo').hidden = false;
    const done = (v) => { d.close(); resolve(v); };
    y.onclick = () => done(true);
    $('#confirmNo').onclick = () => done(false);
    d.oncancel = () => resolve(false);
    d.showModal();
  });
  App.prompt = (title, value, label) => new Promise((resolve) => {
    const d = $('#confirm');
    $('#confirmTitle').textContent = title;
    const input = h('input', { value: value || '', spellcheck: 'false', 'aria-label': label || title });
    const b = $('#confirmBody');
    b.textContent = '';
    b.append(input);
    $('#confirmYes').textContent = t('common.ok');
    $('#confirmYes').className = 'btn primary';
    $('#confirmNo').textContent = t('common.cancel');
    const done = (v) => { d.close(); resolve(v); };
    $('#confirmYes').onclick = () => done(input.value.trim() || null);
    $('#confirmNo').onclick = () => done(null);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); done(input.value.trim() || null); } });
    d.oncancel = () => resolve(null);
    d.showModal();
    input.focus();
    const dot = input.value.lastIndexOf('.');
    input.setSelectionRange(0, dot > 0 ? dot : input.value.length);
  });
  /*
   * Tocar o hacer clic fuera de una ventana la cierra (igual que Esc o "Cerrar"). Se mira donde empieza y donde acaba
   * el toque, para que arrastrar para seleccionar texto dentro de la ventana no la cierre.
   */
  let downOutside = null;
  const outside = (d, e) => { const r = d.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
  addEventListener('pointerdown', (e) => { downOutside = e.target && e.target.tagName === 'DIALOG' && e.target.open && outside(e.target, e) ? e.target : null; }, true);
  addEventListener('click', (e) => {
    const d = e.target;
    if (!d || d.tagName !== 'DIALOG' || !d.open || d !== downOutside || !outside(d, e) || d.dataset.sticky === '1') return;
    const ev = new Event('cancel', { cancelable: true });
    d.dispatchEvent(ev);
    if (!ev.defaultPrevented) d.close();
  });
  /** Hoja grande (editor, detalles). build(close) devuelve el contenido. */
  App.sheet = (build, { onClose } = {}) => {
    const d = $('#sheet');
    if (onClose) d.addEventListener('close', onClose, { once: true });
    const body = $('#sheetBody');
    body.textContent = '';
    const close = () => d.close();
    body.append(build(close));
    d.showModal();
    return close;
  };

  /** Elegir un archivo del equipo (PC o Android) y leerlo: { name, data (base64) } o null si se cancela. */
  App.pickFileB64 = (accept) => new Promise((resolve) => {
    const input = h('input', { type: 'file', accept, style: 'display:none' });
    input.onchange = () => {
      const f = input.files && input.files[0];
      input.remove();
      if (!f) { resolve(null); return; }
      const rd = new FileReader();
      rd.onload = () => resolve({ name: f.name, data: String(rd.result).replace(/^data:[^,]*,/, '') });
      rd.onerror = () => resolve(null);
      rd.readAsDataURL(f);
    };
    document.body.append(input);
    input.click();
  });

  /* ---------- Menu contextual ---------- */
  App.menu = (x, y, items) => {
    const m = $('#ctx');
    m.textContent = '';
    for (const it of items) {
      if (it === '-') { m.append(h('hr')); continue; }
      if (!it) continue;
      m.append(h('button', { class: it.danger ? 'danger' : '', disabled: it.disabled, role: 'menuitem', onclick: () => { hideMenu(); it.run(); } }, App.icon(it.icon || 'file'), it.label));
    }
    m.hidden = false;
    const r = m.getBoundingClientRect();
    m.style.left = `${Math.min(x, innerWidth - r.width - 8)}px`;
    m.style.top = `${Math.min(y, innerHeight - r.height - 8)}px`;
    const first = m.querySelector('button:not(:disabled)');
    if (first) first.focus();
  };
  function hideMenu() { $('#ctx').hidden = true; }
  addEventListener('click', (e) => { if (!$('#ctx').contains(e.target)) hideMenu(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') hideMenu(); });
  addEventListener('blur', hideMenu);

  /* ---------- Inclinacion 3D al pasar el raton ---------- */
  App.tilt = (el, target = el, max = 12) => {
    el.addEventListener('pointermove', (e) => {
      if (!App.state.motion || App.perfTier !== 'high') return;
      const r = el.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width - 0.5;
      const py = (e.clientY - r.top) / r.height - 0.5;
      target.style.setProperty('--ry', `${(px * max).toFixed(2)}deg`);
      target.style.setProperty('--rx', `${(-py * max).toFixed(2)}deg`);
      el.style.setProperty('--mx', `${((px + 0.5) * 100).toFixed(1)}%`);
      el.style.setProperty('--my', `${((py + 0.5) * 100).toFixed(1)}%`);
    });
    el.addEventListener('pointerleave', () => { target.style.removeProperty('--ry'); target.style.removeProperty('--rx'); });
  };

  /* ---------- Portadas (cache en memoria; el proceso principal guarda en disco) ---------- */
  const artCache = new Map();
  App.art = (tid) => {
    if (!tid) return Promise.resolve({ icon: null, cover: null });
    if (!artCache.has(tid)) artCache.set(tid, App.call(api.art.get(tid)).then(App.artUrls).catch(() => ({ icon: null, cover: null })));
    return artCache.get(tid);
  };
  /** En Android la portada llega como ruta de archivo (no en base64 por el puente): se carga directamente. */
  let artVer = Date.now();
  App.artUrls = (a) => {
    if (a && a.coverFile && !a.cover) {
      const conv = window.Capacitor && window.Capacitor.convertFileSrc;
      a.cover = (conv ? conv('file://' + a.coverFile) : 'file://' + a.coverFile) + `?v=${artVer}`;
    }
    return a;
  };
  // Android: si el WebView no puede abrir la portada como archivo (algunas tabletas), se pide la imagen entera
  if (App.isAndroid) {
    const tried = new Set();
    document.addEventListener('error', (e) => {
      const img = e.target;
      if (!img || img.tagName !== 'IMG' || !/_capacitor_file_|^file:/.test(img.src || '')) return;
      const box = img.closest('[data-tid]');
      const tid = box && box.dataset.tid;
      if (!tid || tried.has(tid)) return;
      tried.add(tid);
      App.call(api.art.get(tid, { inline: true })).then((a) => {
        if (!a || !a.cover) return;
        artCache.set(tid, Promise.resolve(a));
        document.querySelectorAll(`[data-tid="${tid}"] img`).forEach((x) => { if (/_capacitor_file_|^file:/.test(x.src)) x.src = a.cover; });
      }).catch(() => {});
    }, true);
  }
  /** Una portada cambio (p. ej. se leyo la de Aurora): se recarga en todas las vistas abiertas. */
  App.refreshArt = (tid) => {
    artVer = Date.now();
    artCache.delete(tid);
    App.art(tid).then((a) => {
      if (!a.cover) return;
      document.querySelectorAll(`.cover[data-tid="${tid}"] .face.front img, .cover[data-tid="${tid}"] .face.spine img`).forEach((img) => { img.src = a.cover; });
      document.querySelectorAll(`.cover[data-tid="${tid}"]`).forEach((box) => {
        if (box.querySelector('.face.front img')) return;
        const front = box.querySelector('.face.front'); if (!front) return;
        const ph = front.querySelector('.ph');
        const img = h('img', { src: a.cover, alt: '', draggable: 'false' });
        img.addEventListener('load', () => { if (ph) ph.remove(); if (img.naturalWidth / img.naturalHeight > 1.15) { box.classList.add('wrap'); const sp = box.querySelector('.face.spine'); if (sp) sp.replaceChildren(h('img', { src: a.cover, alt: '', draggable: 'false' })); } });
        front.prepend(img);
      });
      document.querySelectorAll(`[data-art-tid="${tid}"]`).forEach((img) => { img.src = a.cover; });
    });
  };
  if (api.art.onUpdated) api.art.onUpdated((m) => { if (m && m.titleId) App.refreshArt(m.titleId); });
  /** Lee de la consola las portadas de Aurora (tambien las personalizadas). Una vez cada 10 min como mucho. */
  App.syncAuroraCovers = (force = false) => {
    if (!api.art.syncAurora) return;
    App.call(api.art.syncAurora({ force })).catch(() => {});
  };
  App.forgetArt = (tid) => artCache.delete(tid);
  /** Tras elegir otra variante: se actualiza la caratula en todas las vistas. */
  App.setArtCover = (tid, cover) => {
    const cur = artCache.get(tid) || Promise.resolve({ icon: null, cover: null });
    artCache.set(tid, cur.then((a) => ({ ...a, cover })));
  };
  /* Caja de juego en 3D: cara frontal + lomo. Las portadas de XboxUnity son la funda completa
     (trasera, lomo y frontal): se muestra la mitad derecha, que es la frontal, y el centro en el lomo. */
  App.coverEl = (game, { big = false } = {}) => {
    const title = game.officialName || game.name || game.titleId || '?';
    const ph = h('div', { class: 'ph' }, h('div', {}, title));
    const front = h('div', { class: 'face front' }, ph, h('div', { class: 'shine' }));
    const spine = h('div', { class: 'face spine' }, h('span', {}, title));
    const box = h('div', { class: 'cover', 'data-tid': game.titleId || '' }, h('div', { class: 'case' }, spine, front));
    box._game = game;
    App.art(game.titleId).then((a) => {
      if (a.cover) {
        const img = h('img', { src: a.cover, alt: '', draggable: 'false', decoding: 'async', loading: 'lazy' });
        img.addEventListener('load', () => {
          ph.remove();
          if (img.naturalWidth / img.naturalHeight > 1.15) {
            box.classList.add('wrap');
            const s = h('img', { src: a.cover, alt: '', draggable: 'false' });
            spine.replaceChildren(s);
          }
        });
        img.addEventListener('error', () => img.remove());
        front.prepend(img);
      } else if (a.icon) {
        const img = h('img', { src: a.icon, alt: '' });
        img.addEventListener('error', () => img.remove());
        ph.firstChild.prepend(img);
      }
    });
    if (big) box.classList.add('big');
    return box;
  };
  /** Aplicaciones y herramientas del sistema (no son juegos: fuera del carrusel, cifras y modo consola). */
  const TOOL_RE = /\/(apps|homebrew|emulators|emuladores|tools|herramientas|dash_launch[^/]*|archivos compatibilidad)\/|\/(installer|xelllaunch|xell)\/default\.xex$|partition|compatib|cache|progress cache/i;
  /** Herramientas que tocan el disco, la NAND o el arranque: nunca se abren sin una confirmacion clara. */
  const RISKY_RE = /partition|fixer|xell|installer|flash|nand|format|dash_launch/i;
  App.isApp = (g) => !!g && (TOOL_RE.test(g.path || '') || /^(FFFF011D|FFFE07D1)$/i.test(g.titleId || '') || /title content progress cache/i.test(g.name || ''));
  App.isRiskyTool = (g) => !!g && (RISKY_RE.test(`${g.path || ''} ${g.name || ''}`) || /^(FFFF011D|FFFE07D1)$/i.test(g.titleId || ''));
  App.kindLabel = (k) => ({ xex: 'XEX', god: 'GOD', xbla: 'Arcade', installed: t('kind.installed'), 'xbox-classic': 'Xbox', demo: 'Demo', tu: 'TU', dlc: 'DLC' }[k] || k);

  /* ---------- Transferencias ---------- */
  let tStart = 0;
  let lastP = null;
  let hideTimer;
  function speed(p) {
    if (!p || !p.elapsed || !p.done) return '';
    const bps = p.done / (p.elapsed / 1000);
    const left = p.total > p.done && bps > 0 ? (p.total - p.done) / bps : 0;
    const eta = left > 0 ? ` · ${left > 90 ? `${Math.round(left / 60)} min` : `${Math.round(left)} s`}` : '';
    return `${App.size(Math.round(bps))}/s${eta}`;
  }
  App.onTransfer = (p) => {
    const dock = $('#dock');
    clearTimeout(hideTimer);
    dock.hidden = false;
    $('#dockLabel').textContent = p.label || '';
    const bar = $('#dockBar');
    if (p.state === 'start') {
      tStart = Date.now();
      dock.className = 'dock';
      $('#dockFile').textContent = t('dock.preparing');
      bar.parentElement.classList.add('indet');
      $('#dockBytes').textContent = '';
      $('#dockSpeed').textContent = '';
      $('#dockCancel').hidden = false;
    } else if (p.state === 'progress') {
      lastP = p;
      bar.parentElement.classList.remove('indet');
      const pct = p.total ? Math.min(100, (p.done / p.total) * 100) : 0;
      bar.style.width = `${pct.toFixed(1)}%`;
      if (p.file) $('#dockFile').textContent = `${p.index || ''}${p.count ? `/${p.count}` : ''}  ${p.file}`;
      if (p.total > 1000 || p.file) $('#dockBytes').textContent = `${App.size(p.done)} / ${App.size(p.total)}`;
      $('#dockSpeed').textContent = speed(p);
    } else {
      bar.parentElement.classList.remove('indet');
      $('#dockCancel').hidden = true;
      if (p.state === 'done') {
        bar.style.width = '100%';
        dock.className = 'dock done';
        $('#dockFile').textContent = t('dock.done', { s: Math.max(1, Math.round((Date.now() - tStart) / 1000)) });
      } else {
        dock.className = 'dock failed';
        $('#dockFile').textContent = p.state === 'cancelled' ? t('dock.cancelled') : p.error || '';
      }
      hideTimer = setTimeout(() => { dock.hidden = true; }, p.state === 'done' ? 3500 : 7000);
      // con la ventana en segundo plano, aviso del sistema al terminar (en Android lo da el servicio de transferencias)
      if (!App.isAndroid && (document.hidden || !document.hasFocus()) && (Date.now() - tStart) > 20000 && typeof Notification !== 'undefined') {
        try {
          const ok = p.state === 'done';
          new Notification(ok ? `Terminado: ${p.label || ''}` : p.state === 'cancelled' ? t('dock.cancelled') : `Falló: ${p.label || ''}`, { body: ok ? t('dock.done', { s: Math.max(1, Math.round((Date.now() - tStart) / 1000)) }) : (p.error || ''), silent: false });
        } catch (_) { /* sin avisos */ }
      }
    }
  };
  App.lastTransfer = () => lastP;

  /* ---------- Navegacion entre pivotes ---------- */
  // en el telefono, estas secciones van en «Mas» (barra de abajo con 5)
  App.MORE_VIEWS = ['perf', 'install', 'blue360', 'store', 'settings', 'profile'];
  App.moreSheet = () => App.sheet((close) => {
    const go = (fn) => () => { close(); fn(); };
    const item = (ic, title, sub, fn, on = false) => h('button', { class: 'more-item' + (on ? ' on' : ''), onclick: go(fn) }, App.icon(ic), h('span', {}, title), h('small', {}, sub));
    const cur = App.state.current;
    return h('div', { class: 'more-sheet' }, h('h2', {}, t('nav.more')),
      h('div', { class: 'more-grid' },
        item('chart', t('nav.perf'), t('home3.perfSub'), () => App.go('perf'), cur === 'perf'),
        item('tv', t('cm.title'), t('cm.tileSub'), () => App.consoleMode()),
        item('bolt', t('nav.blue360'), t('home2.tB360'), () => App.go('blue360'), cur === 'blue360'),
        item('store', t('nav.store'), t('home.tStoreSub'), () => App.go('store'), cur === 'store'),
        App.isAndroid ? null : item('download', t('nav.installer'), t('home.tInstallSub'), () => App.go('install'), cur === 'install'),
        item('gear', t('nav.settings'), t('more.settingsSub'), () => App.go('settings'), cur === 'settings'),
        item('heart', 'Patreon', t('more.patreonSub'), () => App.api.app.open(App.PATREON))));
  });
  /** Atras (boton o gesto de Android, Esc en el PC): teclado, menu, ventana, seccion anterior, inicio. Devuelve false si no habia nada que cerrar. */
  App.back = () => {
    const ae = document.activeElement;
    if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) && App.isAndroid) { ae.blur(); return true; }
    const ctx = $('#ctx'); if (ctx && !ctx.hidden) { ctx.hidden = true; return true; }
    const open = [...document.querySelectorAll('dialog[open]')].pop();
    if (open) { if (open.dataset.sticky === '1') return true; const ev = new Event('cancel', { cancelable: true }); open.dispatchEvent(ev); if (!ev.defaultPrevented) open.close(); return true; }
    if ($('#shell').hidden) return false;
    if (App.state.current === 'files' && App.state.backHandler && App.state.backHandler()) return true; // p. ej. carpeta anterior en Archivos
    const stack = App.state.navStack || [];
    if (stack.length) { App.state.navBack = true; App.go(stack.pop()); App.state.navStack = stack; return true; }
    if (App.state.current !== 'home') { App.state.navBack = true; App.go('home'); return true; }
    return false;
  };
  const ORDER = ['home', 'games', 'perf', 'files', 'install', 'latino', 'consola', 'blue360', 'store', 'settings'];
  function placeGlow() {
    const a = $('.piv.active');
    const g = $('#pivGlow');
    if (!a || !g) return;
    g.style.left = `${a.offsetLeft}px`;
    g.style.width = `${a.offsetWidth}px`;
  }
  addEventListener('resize', placeGlow);
  App.loading = () => h('div', { class: 'loading' }, h('div', { class: 'scan-ring busy' }, h('i'), h('i'), h('i'), h('i')), t('common.loading'));
  App.errorBox = (err) => {
    if (err && (err.code === 'FTP_OFFLINE' || /FTP no responde/.test(err.message || ''))) {
      // juego abierto: el FTP de Aurora esta cerrado; se explica y se ofrece lo que si funciona
      return h('div', { class: 'callout game' }, App.icon('pad'), h('div', {}, h('b', {}, t('live.offTitle')), h('p', {}, t('live.offBody')),
        h('div', { class: 'toolbar' },
          h('button', { class: 'btn primary', onclick: () => App.go('games') }, App.icon('pad'), t('live.toGames')),
          h('button', { class: 'btn ghost', onclick: () => App.rebootFlow && App.rebootFlow(false) }, App.icon('home'), t('power.aurora')))));
    }
    return h('div', { class: 'callout' }, App.icon('warn'), h('div', {}, h('b', {}, t('common.errorTitle')), h('p', {}, err.message || String(err))));
  };
  App.pageHead = (title, sub, ...actions) => h('div', { class: 'page-head' }, h('div', {}, h('h2', {}, title), sub ? h('p', {}, sub) : null), h('span', { class: 'grow' }), actions.length ? h('div', { class: 'toolbar' }, actions) : null);

  let navSeq = 0;
  App.go = async (name, arg) => {
    const prev = App.state.current;
    App.state.current = name;
    const seq = ++navSeq;
    $$('.piv').forEach((b) => b.classList.toggle('active', b.dataset.view === name || (b.dataset.view === 'more' && App.MORE_VIEWS.includes(name))));
    if (prev && prev !== name && !App.state.navBack) { App.state.navStack = [...(App.state.navStack || []), prev].slice(-30); }
    App.state.navBack = false;
    placeGlow();
    const v = $('#view');
    const dir = ORDER.indexOf(name) >= ORDER.indexOf(prev) ? '34px' : '-34px';
    const page = h('div', { class: 'page', style: `--from:${dir}` });
    v.textContent = '';
    v.append(page);
    page.append(App.loading());
    try {
      App.state.renderingView = name;
      const pending = App.views[name](arg);
      App.state.renderingView = null;
      const node = await pending;
      if (seq !== navSeq) return;
      page.textContent = '';
      page.append(node);
    } catch (err) {
      if (seq !== navSeq) return;
      page.textContent = '';
      page.append(App.errorBox(err));
    }
    v.scrollTop = 0;
  };
  App.refresh = () => App.go(App.state.current, App.state.lastArg);

  /* ---------- Escala para pantallas grandes, pantalla completa y ultrawide ---------- */
  App.applyScale = () => {
    const w = window.outerWidth || innerWidth;
    const hgt = window.outerHeight || innerHeight;
    const mode = App.state.scale || 'auto';
    // en Android nada de zoom: outerWidth viene en pixeles fisicos y en horizontal agrandaba toda la interfaz; el
    // tamano lo da el diseno adaptable (y el tamano de letra de Android)
    const auto = App.isAndroid ? 1 : Math.max(1, Math.min(w / 1500, hgt / 920, 1.8));
    const z = mode === 'auto' ? auto : Number(mode) || 1;
    api.setZoom(Math.round(z * 100) / 100);
    const ratio = w / Math.max(1, hgt);
    // ultrapanoramica solo en pantallas grandes (un telefono en horizontal tambien es 2:1)
    const big = (innerWidth || w) >= 1400;
    document.documentElement.classList.toggle('ultrawide', big && ratio >= 2.05);
    document.documentElement.classList.toggle('superwide', big && ratio >= 3.0);
  };
  let scaleTimer;
  addEventListener('resize', () => { clearTimeout(scaleTimer); scaleTimer = setTimeout(() => { App.applyScale(); placeGlow(); }, 120); });

  App.PATREON = 'https://www.patreon.com/c/OWLG';
  /* ---------- Rendimiento segun el equipo ----------
   * Tres niveles: alto (todo: desenfoques, brillos, 3D y animaciones continuas), medio (sin desenfoques ni
   * animaciones de fondo) y bajo (sin efectos caros, transiciones cortas, menos portadas a la vez).
   * "auto" lo decide al abrir por nucleos, memoria y lo que tardan de verdad unos fotogramas en este equipo.
   */
  const TIERS = ['low', 'mid', 'high'];
  App.perfTier = 'high';
  App.perfMode = () => { try { return localStorage.getItem('perfMode') || 'auto'; } catch (_) { return 'auto'; } };
  function setTier(tier) {
    App.perfTier = tier;
    const c = document.documentElement.classList;
    TIERS.forEach((x) => c.toggle(`perf-${x}`, x === tier));
  }
  /** Mide ~24 fotogramas sin hacer nada: un movil lento tarda mas de 16,7 ms aunque la pantalla este quieta. */
  const probe = () => new Promise((res) => {
    const ft = []; let last = 0;
    const step = (t) => { if (last) ft.push(t - last); last = t; if (ft.length < 24) requestAnimationFrame(step); else { ft.sort((a, b) => a - b); res(ft[Math.floor(ft.length * 0.75)]); } };
    requestAnimationFrame(step);
    setTimeout(() => res(99), 2500);
  });
  App.applyPerf = async (mode = App.perfMode()) => {
    if (mode !== 'auto') { setTier(TIERS.includes(mode) ? mode : 'high'); return App.perfTier; }
    const cores = navigator.hardwareConcurrency || 4;
    const mem = navigator.deviceMemory || 4;
    // primero lo seguro segun el equipo (para que el arranque ya vaya fluido) y luego se afina midiendo
    let tier = !App.isAndroid ? 'high' : (cores <= 4 || mem <= 3) ? 'low' : (cores >= 8 && mem >= 6) ? 'mid' : 'low';
    setTier(tier);
    const p75 = await probe();
    if (p75 > 24) tier = 'low';
    else if (p75 > 18 && tier === 'high') tier = 'mid';
    else if (App.isAndroid && p75 <= 17.5 && cores >= 8 && mem >= 8) tier = 'high';
    setTier(tier);
    return tier;
  };
  App.setPerfMode = (mode) => { try { localStorage.setItem('perfMode', mode); } catch (_) { /* sin almacenamiento */ } return App.applyPerf(mode); };
  App.applyPerf();

  App.applyTheme = () => {
    document.documentElement.dataset.theme = App.state.theme;
    document.documentElement.classList.toggle('no-motion', !App.state.motion);
  };
  App.applyStatic = () => {
    document.documentElement.lang = App.state.lang;
    $$('[data-t]').forEach((el) => { el.textContent = t(el.dataset.t); });
    $$('[data-t-title]').forEach((el) => { el.title = t(el.dataset.tTitle); el.setAttribute('aria-label', t(el.dataset.tTitle)); });
    placeGlow();
  };
  App.placeGlow = placeGlow;

  /* ---------- Arrastrar desde el Explorador ---------- */
  let dragDepth = 0;
  // Cada vista registra su destino; solo cuenta el de la vista visible (una vista que termina de cargar tarde
  // no puede borrar ni pisar el de otra)
  const dropTargets = {};
  Object.defineProperty(App, 'dropTarget', {
    get: () => dropTargets[App.state.current] || (App.addToConsole && !document.getElementById('shell').hidden && !document.querySelector('dialog[open]') ? { text: t('add.dropText'), onDrop: (paths) => App.addToConsole({ paths }) } : null),
    set: (v) => { const k = App.state.renderingView || App.state.current; if (v) dropTargets[k] = v; else delete dropTargets[k]; },
  });
  addEventListener('dragenter', (e) => {
    if (!App.dropTarget || !e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
    dragDepth++;
    $('#dropText').textContent = App.dropTarget.text;
    $('#dropVeil').hidden = false;
  });
  App.endDrag = () => { dragDepth = 0; $('#dropVeil').hidden = true; };
  addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('#dropVeil').hidden = true; } });
  addEventListener('dragover', (e) => { if (App.dropTarget) e.preventDefault(); });
  addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    $('#dropVeil').hidden = true;
    if (!e.dataTransfer) return;
    const files = [...e.dataTransfer.files];
    const paths = files.map((f) => api.pathFor(f)).filter(Boolean);
    if (api.log) api.log(`arrastrar: vista=${App.state.current} destino=${App.dropTarget ? 'si' : 'no'} archivos=${files.length} rutas=${paths.length}`);
    if (!App.dropTarget) return;
    if (!paths.length) { if (files.length) App.toast(t('files.dropNoPath'), true); return; }
    App.dropTarget.onDrop(paths, e);
  });
})();
