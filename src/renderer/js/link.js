'use strict';
/*
 * Enlace en tiempo real con el otro dispositivo (PC <-> movil): lo que haces en uno se ve en el otro.
 *  - independiente: solo datos (caratulas, biblioteca, trucos).
 *  - sincronizado: ademas el juego elegido, la ficha abierta, la categoria y la busqueda.
 *  - espejo: ademas la seccion y el desplazamiento. El desplazamiento se envia como "el elemento que esta arriba
 *    (data-key) y que parte suya se ve", no en pixeles, para que encaje en pantallas de tamanos distintos.
 * Lo que llega del otro lado se aplica sin volver a enviarse (App.link.applying), asi no hay rebotes.
 */
(() => {
  if (location.hash === '#mini') { App.linkEmit = () => {}; return; } // ventana flotante de FPS
  const { api, h, t, call, icon, $ } = App;
  const state = { status: null, applying: false, lastScroll: 0, scrollTimer: null };
  App.link = state;
  // Android: el PC ve este movil o tableta por su modelo (del WebView), no como «Android»
  if (App.isAndroid) {
    const m = /Android [\d.]+; ([^;)]+?)(?: Build\/[^;)]*)?[;)]/.exec(navigator.userAgent || '');
    const model = m && !/^(K|wv)$/.test(m[1].trim()) ? m[1].trim() : null;
    const kind = Math.min(screen.width, screen.height) >= 600 ? 'tablet' : 'phone';
    call(api.link.identity({ name: model ? `${model}` : (kind === 'tablet' ? 'Tableta Android' : 'Teléfono Android'), kind })).catch(() => {});
  }

  /** Envia un evento de la interfaz (no hace nada sin enlace o si lo que se hace viene del otro lado). */
  App.linkEmit = (type, data) => {
    if (state.applying || !state.status || !(state.status.state === 'connected' || (state.status.peers && state.status.peers.length))) return;
    call(api.link.emit(type, data)).catch(() => {});
  };
  const applying = async (fn) => { state.applying = true; try { await fn(); } finally { setTimeout(() => { state.applying = false; }, 60); } };

  /* ---------- lo que llega del otro dispositivo ---------- */
  function scrollTo(d) {
    const v = $('#view');
    if (!v || d.view !== App.state.current) return;
    const el = d.key ? v.querySelector(`[data-key="${CSS.escape(d.key)}"]`) : null;
    if (el) {
      const top = el.getBoundingClientRect().top - v.getBoundingClientRect().top + v.scrollTop;
      v.scrollTop = top + d.ratio * el.offsetHeight;
    } else if (typeof d.frac === 'number') v.scrollTop = d.frac * (v.scrollHeight - v.clientHeight);
  }
  function refreshCovers(tid) {
    App.forgetArt(tid);
    document.querySelectorAll(`.cover[data-tid="${CSS.escape(tid)}"]`).forEach((old) => {
      if (!old._game) return;
      const fresh = App.coverEl(old._game, { big: old.classList.contains('big') });
      fresh.classList.add('cover-fade');
      old.replaceWith(fresh);
    });
  }
  api.link.onEvent((msg) => {
    const d = msg.data || {};
    applying(async () => {
      switch (msg.type) {
        case 'nav': if (d.view && App.views[d.view] && d.view !== App.state.current) await App.go(d.view, d.arg); break;
        case 'scroll': scrollTo(d); break;
        case 'filter': if (App.state.current === 'games' && App.gamesRemote) App.gamesRemote.filter(d); break;
        case 'select': if (App.state.current === 'games' && App.gamesRemote) App.gamesRemote.select(d.key); break;
        case 'open': if (App.state.current !== 'games' && App.views.games) await App.go('games'); if (App.gamesRemote) App.gamesRemote.open(d.key); break;
        case 'art': if (d.titleId) refreshCovers(String(d.titleId).toUpperCase()); break;
        case 'library': if (App.state.current === 'games' || App.state.current === 'home') { const v = $('#view'); const top = v.scrollTop; await App.go(App.state.current); v.scrollTop = top; } break;
        case 'trainers': App.trainerIds = null; if (App.loadTrainerIds) App.loadTrainerIds(); break;
        default: break;
      }
    });
  });

  /* ---------- lo que se envia ---------- */
  // seccion
  const go = App.go;
  App.go = async (name, arg) => {
    const r = await go(name, arg);
    App.linkEmit('nav', { view: name, arg: arg && typeof arg === 'object' ? JSON.parse(JSON.stringify(arg, (k, v) => (k === 'scan' ? undefined : v))) : arg });
    return r;
  };
  // desplazamiento: hasta 20 eventos por segundo, con el ultimo siempre enviado
  function sendScroll() {
    const v = $('#view');
    if (!v) return;
    const vr = v.getBoundingClientRect();
    let anchor = null;
    for (const el of v.querySelectorAll('[data-key]')) {
      const r = el.getBoundingClientRect();
      if (r.bottom > vr.top + 1) { anchor = { el, r }; break; }
    }
    const data = { view: App.state.current, frac: v.scrollHeight > v.clientHeight ? v.scrollTop / (v.scrollHeight - v.clientHeight) : 0 };
    if (anchor) { data.key = anchor.el.dataset.key; data.ratio = Math.max(0, Math.min(1, (vr.top - anchor.r.top) / (anchor.r.height || 1))); }
    App.linkEmit('scroll', data);
    state.lastScroll = Date.now();
  }
  document.addEventListener('DOMContentLoaded', () => {
    const v = $('#view');
    if (!v) return;
    v.addEventListener('scroll', () => {
      if (state.applying || !state.status || (state.status.mode || '') !== 'mirror') return;
      clearTimeout(state.scrollTimer);
      if (Date.now() - state.lastScroll > 50) sendScroll();
      state.scrollTimer = setTimeout(sendScroll, 60);
    }, { passive: true });
  });

  /* ---------- estado e indicador ---------- */
  const badge = () => $('#linkBadge');
  function paintBadge() {
    const b = badge();
    const s = state.status;
    if (!b || !s) return;
    const on = s.side === 'client' ? s.state === 'connected' : (s.peers || []).length > 0;
    const busy = s.side === 'client' && (s.state === 'connecting' || s.state === 'waiting');
    b.hidden = !(on || busy || (s.side === 'server' && s.enabled));
    b.classList.toggle('on', on); b.classList.toggle('busy', busy);
    const rtt = s.side === 'client' ? s.rtt : ((s.peers || [])[0] || {}).rtt;
    b.title = on ? t('link.badgeOn', { mode: t(`link.m.${s.mode}`), rtt: rtt != null ? `${rtt} ms` : '…' }) : t('link.badgeOff');
    b.lastChild.textContent = on ? (rtt != null ? `${rtt} ms` : t('link.short')) : t('link.short');
  }
  api.link.onStatus((s) => { state.status = { ...(state.status || {}), ...s }; paintBadge(); document.dispatchEvent(new CustomEvent('link-status')); });
  App.refreshLink = async () => { try { state.status = await call(api.link.status()); paintBadge(); } catch (_) { /* nada */ } return state.status; };
  setTimeout(App.refreshLink, 800);
  setInterval(() => { if (!document.hidden) App.refreshLink(); }, 10000);

  /* ---------- lector de QR (camara del movil + jsQR) ---------- */
  function loadJsQr() {
    if (window.jsQR) return Promise.resolve(window.jsQR);
    return new Promise((ok, fail) => { const sc = document.createElement('script'); sc.src = 'vendor/jsQR.js'; sc.onload = () => ok(window.jsQR); sc.onerror = () => fail(new Error('jsQR')); document.head.append(sc); });
  }
  async function scanQr(after) {
    let stream = null; let stop = false;
    const video = h('video', { playsinline: '', muted: '', class: 'qr-video' });
    const msg = h('p', { class: 'muted small' }, t('link.qrAim'));
    const close = App.sheet((closeSheet) => h('div', { class: 'qr-sheet' }, h('h3', {}, t('link.scanQr')), h('div', { class: 'qr-frame' }, video, h('i', { class: 'qr-target' })), msg,
      h('div', { class: 'dialog-actions' }, h('button', { class: 'btn ghost', onclick: closeSheet }, t('common.cancel')))), { onClose: () => { stop = true; if (stream) stream.getTracks().forEach((tr) => tr.stop()); } });
    try {
      const jsQR = await loadJsQr();
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false });
      video.srcObject = stream; await video.play();
      const c = document.createElement('canvas'); const g = c.getContext('2d', { willReadFrequently: true });
      const tick = async () => {
        if (stop) return;
        if (video.videoWidth) {
          const w = Math.min(640, video.videoWidth); const hh = Math.round(w * video.videoHeight / video.videoWidth);
          c.width = w; c.height = hh; g.drawImage(video, 0, 0, w, hh);
          const r = jsQR(g.getImageData(0, 0, w, hh).data, w, hh, { inversionAttempts: 'dontInvert' });
          if (r && /^companion360:\/\/link\?/.test(r.data)) {
            stop = true; msg.textContent = t('link.qrFound');
            try { await call(api.link.pairUri(r.data)); App.toast(t('link.paired')); close(); } catch (err) { msg.textContent = err.message; }
            if (after) after();
            return;
          }
        }
        setTimeout(tick, 120);
      };
      tick();
    } catch (err) { msg.textContent = t('link.noCamera'); }
  }

  /* ---------- ajustes: vincular y elegir modo ---------- */
  App.linkCard = () => {
    const box = h('section', { class: 'card link-card' });
    const paint = async () => {
      const s = await App.refreshLink();
      if (!s) { box.replaceChildren(h('p', { class: 'muted' }, t('link.unavailable'))); return; }
      const modes = h('div', { class: 'seg link-modes' }, ['independent', 'synced', 'mirror'].map((m) => h('button', { class: s.mode === m ? 'on' : '', onclick: async () => { await call(api.link.mode(m)).catch((e) => App.toast(e.message, true)); paint(); } }, t(`link.m.${m}`))));
      const modeHelp = h('p', { class: 'muted small' }, t(`link.mh.${s.mode}`));
      const parts = [h('h3', {}, t('link.title')), h('p', { class: 'muted' }, t(s.side === 'server' ? 'link.subPc' : 'link.subPhone'))];
      if (s.side === 'server') {
        parts.push(h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!s.enabled, onchange: async (e) => { await call(api.link.enable(e.target.checked)).catch((err) => App.toast(err.message, true)); paint(); } }), h('span', {}, t('link.enable'))));
        if (s.code) {
          const qrBox = h('div', { class: 'link-qr' });
          call(api.link.qr()).then((r) => { qrBox.replaceChildren(h('img', { src: `data:image/svg+xml;base64,${btoa(r.svg)}`, alt: t('link.qrAlt') })); }).catch(() => {});
          parts.push(h('div', { class: 'link-code' }, qrBox, h('div', {},
            h('div', { class: 'muted small' }, t('link.codeFor')), h('b', { class: 'mono' }, s.code.code.replace(/(\d{3})(\d{3})/, '$1 $2')),
            h('div', { class: 'muted small' }, t('link.address')), h('b', { class: 'mono addr' }, (s.addresses || []).join('  ·  ') || '—'),
            h('p', { class: 'muted small' }, t('link.howPhone')))));
        }
        parts.push(h('div', { class: 'toolbar' }, h('button', { class: 'btn primary', onclick: async () => { await call(api.link.code()).catch((e) => App.toast(e.message, true)); paint(); } }, icon('link'), t('link.pairBtn'))));
        const peers = s.peers || [];
        parts.push(h('div', { class: 'link-peers' }, (s.paired || []).length ? (s.paired || []).map((p) => {
          const live = peers.find((x) => x.device === p.device);
          const kind = p.icon || p.kind || 'phone';
          const seen = p.seen ? new Date(p.seen).toLocaleString() : '—';
          const rename = async () => {
            const n = await App.prompt(t('link.renameQ'), p.alias || p.name, t('link.rename'));
            if (n == null) return;
            await call(api.link.alias({ device: p.device, name: n.trim() || null, icon: p.icon })); paint();
          };
          const setIcon = async () => { const next = kind === 'phone' ? 'tablet' : 'phone'; await call(api.link.alias({ device: p.device, name: p.alias, icon: next })); paint(); };
          return h('div', { class: 'dev-row' + (live ? ' on' : '') },
            h('button', { class: 'dev-ico', title: t('link.iconTip'), 'aria-label': t('link.iconTip'), onclick: setIcon }, icon(kind === 'tablet' ? 'tablet' : 'phone'), h('span', { class: `dot${live ? ' on' : ''}` })),
            h('div', { class: 'dev-txt' }, h('b', {}, p.alias || p.name),
              h('small', { class: 'muted' }, [p.alias && p.alias !== p.name ? p.name : null, t(kind === 'tablet' ? 'link.kTablet' : 'link.kPhone'), `ID ${String(p.device).slice(-6).toUpperCase()}`].filter(Boolean).join(' · ')),
              h('small', { class: 'muted' }, live ? t('link.liveNow', { rtt: live.rtt != null ? `${live.rtt} ms` : '…' }) : t('link.lastSeen', { at: seen }))),
            h('div', { class: 'dev-btns' }, h('button', { class: 'btn ghost small', onclick: rename }, icon('edit'), t('link.rename')),
              h('button', { class: 'btn ghost small', onclick: async () => { await call(api.link.unpair(p.device)); paint(); } }, t('link.unpair'))));
        }) : h('p', { class: 'muted small' }, t('link.nonePaired'))));
      } else {
        const host = h('input', { placeholder: '192.168.0.10', value: s.host || '', inputmode: 'decimal', spellcheck: 'false' });
        const code = h('input', { placeholder: '123456', inputmode: 'numeric', maxlength: '6' });
        const st = s.state === 'connected' ? t('link.connectedTo', { name: s.peer || 'PC', rtt: s.rtt != null ? `${s.rtt} ms` : '…' }) : s.state === 'waiting' || s.state === 'connecting' ? t('link.reconnecting') : s.paired ? t('link.offline') : t('link.notPaired');
        parts.push(h('p', { class: `link-state ${s.state}` }, st), s.error ? h('p', { class: 'form-error small' }, s.error) : null);
        const me = s.self || {};
        parts.push(h('div', { class: 'dev-row self' }, h('span', { class: 'dev-ico' }, icon(me.kind === 'tablet' ? 'tablet' : 'phone')),
          h('div', { class: 'dev-txt' }, h('b', {}, me.name || 'Android'), h('small', { class: 'muted' }, t('link.thisDevice'))),
          h('div', { class: 'dev-btns' }, h('button', { class: 'btn ghost small', onclick: async () => {
            const n = await App.prompt(t('link.renameSelfQ'), me.name || '', t('link.rename'));
            if (!n || !n.trim()) return;
            await call(api.link.identity({ name: n.trim(), kind: me.kind, user: true }));
            App.toast(t('link.renamedSelf')); paint();
          } }, icon('edit'), t('link.rename')))));
        if (!s.paired) {
          // 1. automatico: PCs con 360 Companion en la red (al abrir y con el boton)
          const found = h('div', { class: 'link-found' }, h('p', { class: 'muted small' }, t('link.searching')));
          const search = async () => {
            found.replaceChildren(h('p', { class: 'muted small' }, t('link.searching')));
            const list = await call(api.link.discover()).catch(() => []);
            if (!list.length) { found.replaceChildren(h('p', { class: 'muted small' }, t('link.noneFound'))); return; }
            found.replaceChildren(...list.map((pc) => h('button', { class: 'found', onclick: () => { host.value = pc.host; code.focus(); App.toast(t('link.typeCode', { name: pc.name })); } },
              h('span', { class: 'dot on' }), h('span', {}, h('b', {}, pc.name), h('br'), h('span', { class: 'ip' }, pc.host)), h('span', { class: 'tag xbox' }, 'PC'))));
            if (list.length === 1 && !host.value) host.value = list[0].host;
          };
          search();
          parts.push(h('h4', {}, t('link.auto')), found, h('div', { class: 'toolbar' },
            h('button', { class: 'btn', onclick: search }, icon('search'), t('link.searchAgain')),
            h('button', { class: 'btn primary', onclick: () => scanQr(paint) }, icon('grid'), t('link.scanQr'))));
          // 2. a mano
          parts.push(h('h4', {}, t('link.manual')), h('div', { class: 'login link-pair' }, h('div', { class: 'field' }, h('label', {}, t('link.pcAddress')), host), h('div', { class: 'field' }, h('label', {}, t('link.code')), code),
            h('button', { class: 'btn primary wide', onclick: async (e) => { e.currentTarget.disabled = true; try { await call(api.link.pair({ host: host.value.trim(), code: code.value.replace(/\D/g, '') })); App.toast(t('link.paired')); } catch (err) { App.toast(err.message, true); } paint(); } }, icon('link'), t('link.pairPhone'))));
        } else parts.push(h('div', { class: 'toolbar' }, h('button', { class: 'btn ghost', onclick: async () => { await call(api.link.unpair()); paint(); } }, t('link.unpair'))));
      }
      parts.push(h('h4', {}, t('link.mode')), modes, modeHelp);
      box.replaceChildren(...parts.filter(Boolean));
    };
    paint();
    const onSt = () => { if (!box.isConnected) document.removeEventListener('link-status', onSt); };
    document.addEventListener('link-status', onSt);
    return box;
  };
})();
