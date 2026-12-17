'use strict';
/*
 * Proceso Node.js de 360 Companion en Android (nodejs-mobile). Ejecuta la misma logica que la app de Windows
 * (src/main/handlers.js) y responde a la interfaz por el puente del plugin CapacitorNodeJS.
 */
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { channel, getDataPath } = require('bridge');
const net = require('./src/core/net');
const { register } = require('./src/main/handlers');
const pkg = require('./app.json');

const DATA = path.join(getDataPath(), 'companion');
fs.mkdirSync(DATA, { recursive: true });

/* Internet por Android (ver android-shim.js) */
let httpSeq = 0;
const httpWait = new Map();
channel.addListener('httpReply', (m) => { const w = httpWait.get(m.id); if (w) { httpWait.delete(m.id); w(m); } });
// Android no sigue redirecciones que cambian de protocolo (XboxUnity manda las portadas de https a
// http://assets.xboxunity.net) y no permite http: se siguen aqui, pasando a https.
const androidGet = (url, opts = {}, redirects = 5) => new Promise((resolve, reject) => {
  const id = ++httpSeq;
  const timer = setTimeout(() => { httpWait.delete(id); reject(new Error(`Sin respuesta de ${new URL(url).host}`)); }, (opts.timeout || 20000) + 5000);
  httpWait.set(id, (m) => {
    clearTimeout(timer);
    if (m.error) return reject(new Error(m.error));
    if ([301, 302, 303, 307, 308].includes(m.status) && m.location) {
      if (redirects <= 0) return reject(new Error('Demasiadas redirecciones'));
      const next = new URL(m.location, url);
      if (next.protocol === 'http:') next.protocol = 'https:';
      return resolve(androidGet(next.toString(), opts, redirects - 1));
    }
    if (m.status !== 200) { const e = new Error(`${new URL(url).host} respondio ${m.status}`); e.status = m.status; return reject(e); }
    const buf = Buffer.from(m.data || '', 'base64');
    if (opts.maxBytes && buf.length > opts.maxBytes) return reject(new Error('La descarga es mas grande de lo esperado'));
    if (opts.onProgress) opts.onProgress(1, buf.length, buf.length);
    resolve(buf);
  });
  channel.send('http', { id, url, headers: opts.headers || {}, timeout: opts.timeout || 20000 });
});
net.setTransport((url, opts = {}) => androidGet(url, opts));

/* Contrasena del FTP: AES-256-GCM con la clave del Keystore de Android */
let key = null;
const platform = {
  name: 'android',
  version: pkg.version,
  dataDir: () => DATA,
  assetsDir: path.join(__dirname, 'assets'),
  encrypt: (text) => {
    if (!key) return null;
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', key, iv);
    const enc = Buffer.concat([c.update(text, 'utf8'), c.final()]);
    return { enc: Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64'), alg: 'aes-256-gcm' };
  },
  decrypt: (blob) => {
    if (!key) return null;
    try {
      const b = Buffer.from(blob.enc, 'base64');
      const d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(0, 12));
      d.setAuthTag(b.subarray(12, 28));
      return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
    } catch (_) { return null; }
  },
  send: (ch, payload) => channel.send('event', { ch, payload }),
  handle: (name, fn) => handlers.set(name, fn),
  showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
  showSaveDialog: async () => ({ canceled: true }),
  openExternal: (url) => channel.send('event', { ch: 'open-url', payload: url }),
  openPath: () => false,
  showItemInFolder: () => false,
  fullscreen: () => false,
  updater: {
    // Android: Node busca la version en GitHub Releases; la descarga y la instalacion las hace Android (android-shim.js)
    async check() {
      const r = await net.getJson('https://api.github.com/repos/RFC12/Blue360-Companion/releases/latest', { timeout: 10000 });
      const latest = String(r.tag_name || '').replace(/^v/, '');
      const cmp = (a, b) => { const pa = a.split('.').map(Number); const pb = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0); return 0; };
      const apk = (r.assets || []).find((a) => /\.apk$/i.test(a.name));
      const available = !!latest && cmp(latest, pkg.version) > 0 && !!apk;
      return { current: pkg.version, available, version: latest, mode: 'auto', portable: false, date: r.published_at || null, notes: available ? r.body || '' : '', url: apk ? apk.browser_download_url : r.html_url };
    },
    download: async () => { throw new Error('En Android la actualizacion se descarga desde GitHub'); },
    install: async () => { throw new Error('En Android la actualizacion se instala desde el APK descargado'); },
  },
};

const handlers = new Map();
let ready = false;
channel.addListener('init', (m) => {
  key = m && m.key ? Buffer.from(m.key, 'base64') : null;
  if (!ready) { register(platform); ready = true; }
  channel.send('initDone');
});
channel.addListener('invoke', async (m) => {
  const fn = handlers.get(m.ch);
  let res;
  if (!fn) res = { ok: false, error: 'Esta funcion no esta disponible en Android' };
  else {
    try { res = await fn(...(m.args || [])); } catch (err) { res = { ok: false, error: err && err.message ? err.message : String(err) }; }
  }
  channel.send('reply', { id: m.id, res });
});
