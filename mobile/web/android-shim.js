'use strict';
/*
 * 360 Companion en Android: hace de "Electron" para la interfaz.
 *
 * La interfaz es la misma que en Windows y habla con window.companion (definido en preload.js). En Android,
 * preload.js se carga tal cual y este archivo le da un require('electron') falso cuyo ipcRenderer envia cada
 * llamada al proceso Node.js de la app (nodejs-mobile, plugin CapacitorNodeJS), que ejecuta handlers.js.
 *
 * Seguridad:
 * - Todo lo que va a Internet (caratulas, tienda, actualizaciones) lo descarga Android con su pila HTTP y sus
 *   certificados (CapacitorHttp); el Node incluido solo habla con la consola en la red local (FTP y xbdm).
 * - La clave que cifra la contrasena del FTP se guarda en el Android Keystore (plugin SecureStorage).
 */
(function () {
  window.COMPANION_PLATFORM = 'android';
  document.documentElement.classList.add('android');
  const Cap = window.Capacitor;
  const NodeJS = Cap.registerPlugin('CapacitorNodeJS');
  const Http = Cap.registerPlugin('CapacitorHttp');
  const Secure = Cap.registerPlugin('SecureStorage');

  const pending = new Map();
  const listeners = new Map();
  let seq = 0;

  const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };

  /** Clave AES de 256 bits guardada en el Keystore (se crea la primera vez). */
  async function deviceKey() {
    const name = 'companion360_key';
    try {
      const r = await Secure.internalGetItem({ prefixedKey: name, sync: false });
      if (r && r.data) return r.data;
    } catch (_) { /* primera vez */ }
    const key = b64(crypto.getRandomValues(new Uint8Array(32)));
    await Secure.internalSetItem({ prefixedKey: name, data: key, sync: false, access: 0 });
    return key;
  }

  NodeJS.addListener('reply', (e) => {
    const m = e.args[0];
    const p = pending.get(m.id);
    if (p) { pending.delete(m.id); p(m.res); }
  });
  NodeJS.addListener('event', (e) => {
    const m = e.args[0];
    if (m && m.ch === 'transfer') onTransferBg(m.payload);
    (listeners.get(m.ch) || []).forEach((fn) => { try { fn(null, m.payload); } catch (err) { console.error(err); } });
  });
  // Descargas de Internet pedidas por Node: las hace Android
  NodeJS.addListener('http', async (e) => {
    const req = e.args[0];
    try {
      const r = await Http.request({ url: req.url, method: 'GET', headers: req.headers || {}, responseType: 'arraybuffer', connectTimeout: req.timeout || 20000, readTimeout: req.timeout || 20000 });
      // CapacitorHttp da base64 para lo binario, pero con Content-Type JSON (o en un error) da el texto o el JSON ya
      // leido: eso se vuelve a convertir en bytes, y nunca se toma un texto por base64.
      const ct = Object.entries(r.headers || {}).find(([k]) => k.toLowerCase() === 'content-type');
      const isJson = !!(ct && /json/i.test(ct[1]));
      let data = r.data;
      if (data === null || data === undefined) data = '';
      if (typeof data !== 'string') data = b64(new TextEncoder().encode(JSON.stringify(data)));
      else if (isJson || r.status !== 200) data = b64(new TextEncoder().encode(data));
      const loc = Object.entries(r.headers || {}).find(([k]) => k.toLowerCase() === 'location');
      NodeJS.send({ eventName: 'httpReply', args: [{ id: req.id, status: r.status, data, location: loc ? loc[1] : null }] });
    } catch (err) {
      NodeJS.send({ eventName: 'httpReply', args: [{ id: req.id, error: String((err && err.message) || err) }] });
    }
  });

  let initDone;
  const ready = new Promise((resolve) => { initDone = resolve; });
  NodeJS.addListener('initDone', () => initDone());
  (async () => {
    await NodeJS.whenReady();
    let key = null;
    try { key = await deviceKey(); } catch (err) { console.error('Keystore no disponible', err); }
    NodeJS.send({ eventName: 'init', args: [{ key }] });
  })();

  // Actualizaciones: Node busca la version en GitHub; la descarga del APK y el instalador son de Android
  const Updater = Cap.registerPlugin('ApkUpdater');
  let updateUrl = null;
  const emit = (ch, payload) => (listeners.get(ch) || []).forEach((fn) => { try { fn(null, payload); } catch (err) { console.error(err); } });
  const errText = (err) => String((err && (err.message || err.errorMessage)) || err);
  const IrPower = Cap.registerPlugin('IrPower');
  const Storage = Cap.registerPlugin('StorageAccess');
  const native = {
    // archivos del telefono (Descargas, SD) para instalar en la consola: «Acceso a todos los archivos»
    'local:access': async (o) => {
      try {
        const r = o && o.request ? await Storage.request() : await Storage.status();
        return { ok: true, data: { granted: !!r.granted, kind: r.kind, opened: !!r.opened } };
      } catch (err) { return { ok: true, data: { granted: false, error: errText(err) } }; }
    },
    // encender la Xbox 360 con el emisor de infrarrojos del telefono (si lo tiene)
    'power:phoneInfo': async () => { try { return { ok: true, data: await IrPower.info() }; } catch (_) { return { ok: true, data: { hasEmitter: false } }; } },
    'power:phoneSend': async (o) => {
      try { await IrPower.transmit({ frequency: o.frequency, pattern: o.pattern }); return { ok: true, data: { sent: true } }; } catch (err) { return { ok: false, error: errText(err) }; }
    },
    'update:download': async () => {
      if (!updateUrl) return { ok: false, error: 'Busca primero si hay una version nueva' };
      const sub = await Updater.addListener('progress', (p) => emit('update', { state: 'progress', percent: p.total > 0 ? (p.transferred * 100) / p.total : 0, transferred: p.transferred, total: p.total, bytesPerSecond: p.bytesPerSecond }));
      try {
        await Updater.download({ url: updateUrl });
        emit('update', { state: 'ready' });
        return { ok: true, data: true };
      } catch (err) {
        emit('update', { state: 'error', error: errText(err) });
        return { ok: false, error: errText(err) };
      } finally { sub.remove(); }
    },
    'update:install': async () => {
      try {
        const r = await Updater.install();
        if (r && r.needsPermission) return { ok: false, code: 'INSTALL_PERMISSION', error: 'Permite «Instalar apps desconocidas» para 360 Companion y vuelve a pulsar «Descargar e instalar».' };
        return { ok: true, data: true };
      } catch (err) { return { ok: false, error: errText(err) }; }
    },
  };

  // Transferencias largas: siguen con la app en segundo plano (servicio con aviso y progreso) y avisan al terminar
  const Bg = Cap.registerPlugin('BackgroundWork');
  let bgOn = false; let bgLast = 0;
  const mb = (b) => (b >= 1073741824 ? `${(b / 1073741824).toFixed(2)} GB` : `${(b / 1048576).toFixed(0)} MB`);
  const onTransferBg = (p) => {
    try {
      if (!p) return;
      if (p.state === 'start') { bgOn = true; Bg.start({ title: p.label || '360 Companion', text: 'Preparando…' }).catch(() => {}); return; }
      if (p.state === 'progress' && bgOn) {
        if (Date.now() - bgLast < 1500) return;
        bgLast = Date.now();
        const pct = p.total ? Math.floor((p.done / p.total) * 100) : -1;
        const speed = p.elapsed && p.done ? p.done / (p.elapsed / 1000) : 0;
        const left = speed && p.total > p.done ? Math.round((p.total - p.done) / speed / 60) : null;
        const text = `${p.total ? `${mb(p.done)} de ${mb(p.total)}` : ''}${speed ? ` · ${(speed / 1048576).toFixed(1)} MB/s` : ''}${left !== null ? ` · faltan ${left < 1 ? 'menos de 1' : left} min` : ''}`;
        Bg.update({ title: p.label || '360 Companion', text: text || 'Trabajando…', percent: pct }).catch(() => {});
        return;
      }
      if (/^(done|error|cancelled)$/.test(p.state) && bgOn) {
        bgOn = false;
        const ok = p.state === 'done';
        Bg.finish({ ok, title: ok ? `Terminado: ${p.label || 'transferencia'}` : p.state === 'cancelled' ? 'Cancelado' : `Falló: ${p.label || 'transferencia'}`, text: ok ? (p.bytes ? `${mb(p.bytes)} en la consola` : 'Listo') : (p.error || '') }).catch(() => {});
      }
    } catch (_) { /* sin plugin */ }
  };

  const ipcRenderer = {
    invoke: (ch, ...args) => {
      if (native[ch]) return native[ch](...args);
      return ready.then(() => new Promise((resolve) => {
        const id = ++seq;
        pending.set(id, (res) => {
          if (ch === 'update:check' && res && res.ok && res.data) updateUrl = res.data.available ? res.data.url : null;
          resolve(res);
        });
        NodeJS.send({ eventName: 'invoke', args: [{ id, ch, args }] });
      }));
    },
    on: (ch, fn) => { if (!listeners.has(ch)) listeners.set(ch, []); listeners.get(ch).push(fn); },
    removeListener: (ch, fn) => { const l = listeners.get(ch) || []; const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); },
  };
  const electron = {
    contextBridge: { exposeInMainWorld: (k, v) => { window[k] = v; } },
    ipcRenderer,
    webUtils: { getPathForFile: () => null },
    webFrame: { setZoomFactor: (f) => { document.documentElement.style.zoom = f === 1 ? '' : String(f); } },
  };
  window.require = (m) => { if (m === 'electron') return electron; throw new Error(`modulo no disponible: ${m}`); };

  // Enlaces externos (paginas, APK de una actualizacion): los abre Android fuera de la app
  ipcRenderer.on('open-url', (_e, url) => { if (/^https:\/\//.test(url)) window.location.href = url; });

  // Boton y gesto atras de Android (@capacitor/app): teclado, menu, ventana, seccion anterior, inicio; en el inicio,
  // un segundo toque en 2 s sale (asi no se cierra por accidente, ni durante una transferencia).
  let lastBack = 0;
  const onBack = () => {
    const A = window.App;
    if (A && A.back && A.back()) return;
    const busy = document.querySelector('#dock:not([hidden])');
    if (busy) { A && A.toast && A.toast(A.t ? A.t('back.busy') : 'Hay una transferencia en curso'); return; }
    if (Date.now() - lastBack < 2000) { try { window.Capacitor.Plugins.App.exitApp(); } catch (_) { /* sin plugin */ } return; }
    lastBack = Date.now();
    if (A && A.toast) A.toast(A.t ? A.t('back.again') : 'Vuelve a tocar atrás para salir');
  };
  try {
    const CapApp = window.Capacitor && window.Capacitor.registerPlugin && window.Capacitor.registerPlugin('App');
    if (CapApp && CapApp.addListener) CapApp.addListener('backButton', onBack);
  } catch (_) { /* version sin @capacitor/app */ }
  document.addEventListener('backbutton', onBack);
  window.__companionBack = onBack;
  // teclado: el campo con el foco queda a la vista al abrirse
  window.addEventListener('focusin', (e) => {
    if (!/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
    setTimeout(() => { try { e.target.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) { /* viejo */ } }, 350);
  });
})();
