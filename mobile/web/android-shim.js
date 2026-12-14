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
    (listeners.get(m.ch) || []).forEach((fn) => { try { fn(null, m.payload); } catch (err) { console.error(err); } });
  });
  // Descargas de Internet pedidas por Node: las hace Android
  NodeJS.addListener('http', async (e) => {
    const req = e.args[0];
    try {
      const r = await Http.request({ url: req.url, method: 'GET', headers: req.headers || {}, responseType: 'arraybuffer', connectTimeout: req.timeout || 20000, readTimeout: req.timeout || 20000 });
      let data = r.data;
      if (typeof data !== 'string') data = b64(new TextEncoder().encode(typeof data === 'object' ? JSON.stringify(data) : String(data)));
      NodeJS.send({ eventName: 'httpReply', args: [{ id: req.id, status: r.status, data }] });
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

  const ipcRenderer = {
    invoke: (ch, ...args) => ready.then(() => new Promise((resolve) => {
      const id = ++seq;
      pending.set(id, resolve);
      NodeJS.send({ eventName: 'invoke', args: [{ id, ch, args }] });
    })),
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

  // Boton atras de Android: cierra dialogos antes de salir
  document.addEventListener('backbutton', () => {
    const open = document.querySelector('dialog[open]');
    if (open) open.close();
  });
})();
