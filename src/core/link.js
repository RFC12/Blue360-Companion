'use strict';
/*
 * Enlace en tiempo real entre la app de Windows y la de Android (en la red local).
 *
 * El PC hace de servidor WebSocket (puerto 36360) y el movil se conecta a el. La primera vez se vinculan con un
 * codigo de 6 cifras que muestra el PC (vale 5 minutos); el PC entrega entonces un token que el movil guarda y usa
 * en las conexiones siguientes. Solo se aceptan conexiones desde direcciones de red local.
 *
 * Mensajes (JSON): { v, type, from, seq, at, data }.
 *   v     version del protocolo (LINK_VERSION); con otra version se rechaza la conexion con un aviso claro.
 *   from  id del dispositivo que lo origino; seq su contador. (from, seq) evita aplicar dos veces el mismo evento
 *         y que un evento rebote entre dispositivos (nadie reenvia lo que recibe).
 * Tipos: 'hello' / 'welcome' (al conectar), 'ping' / 'pong' (latencia), 'mode' (independiente, sincronizado o
 * espejo), y los eventos de la interfaz ('nav', 'select', 'filter', 'scroll', 'art', 'library', 'trainers', ...).
 */
const crypto = require('crypto');
const os = require('os');

const LINK_VERSION = 1;
const PORT = Number(process.env.COMPANION_LINK_PORT) || 36360; // la variable solo la usan las pruebas
const DISCOVERY_PORT = Number(process.env.COMPANION_LINK_DISCOVERY) || 36361;
const DISCOVER_MSG = '360C-DISCOVER 1';
const CODE_TTL = 5 * 60 * 1000;
const MODES = ['independent', 'synced', 'mirror'];
// que eventos de la interfaz se comparten en cada modo (los de datos siempre)
const DATA_EVENTS = new Set(['art', 'library', 'trainers', 'playing', 'mode', 'transfer']);
const SYNC_EVENTS = new Set(['select', 'filter', 'open']);
const MIRROR_EVENTS = new Set(['nav', 'scroll']);
function sharedIn(mode, type) {
  if (DATA_EVENTS.has(type)) return true;
  if (SYNC_EVENTS.has(type)) return mode === 'synced' || mode === 'mirror';
  if (MIRROR_EVENTS.has(type)) return mode === 'mirror';
  return false;
}

const isLan = (ip) => {
  const a = String(ip || '').replace(/^::ffff:/, '');
  return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.|169\.254\.)/.test(a) || a === '::1' || /^f[cd]/i.test(a) || /^fe80:/i.test(a);
};
const hashToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const i of list || []) if (i.family === 'IPv4' && !i.internal && isLan(i.address)) out.push(i.address);
  return out;
}

/** Contador y memoria de eventos ya vistos (deduplicacion). */
class Dedupe {
  constructor(max = 2000) { this.seen = new Map(); this.max = max; }
  fresh(msg) {
    const k = `${msg.from}:${msg.seq}`;
    if (this.seen.has(k)) return false;
    this.seen.set(k, Date.now());
    if (this.seen.size > this.max) this.seen.delete(this.seen.keys().next().value);
    return true;
  }
}

/**
 * Servidor del PC. store: { tokens(): [{ hash, device, name, at }], saveTokens(list) }.
 * onEvent(msg) recibe los eventos de los moviles; onPeers(list) los cambios de conexion.
 */
class LinkServer {
  constructor({ id, name, store, onEvent = () => {}, onPeers = () => {}, port = PORT, log = () => {} }) {
    Object.assign(this, { id, name, store, onEvent, onPeers, port, log });
    this.code = null; this.codeAt = 0; this.peers = new Map(); this.seq = 0; this.dedupe = new Dedupe(); this.mode = 'synced'; this.wss = null;
  }
  async start() {
    if (this.wss) return this.info();
    const { WebSocketServer } = require('ws');
    await new Promise((resolve, reject) => {
      this.wss = new WebSocketServer({ port: this.port, maxPayload: 1 << 20, verifyClient: (info, cb) => this._verify(info, cb) });
      this.wss.once('listening', resolve);
      this.wss.once('error', (e) => { this.wss = null; reject(e.code === 'EADDRINUSE' ? new Error(`El puerto ${this.port} ya esta en uso: cierra la otra copia de la app`) : e); });
    });
    this.wss.on('connection', (ws, req) => this._accept(ws, req));
    await this._startDiscovery();
    this.log(`enlace: escuchando en ${lanAddresses().join(', ') || 'localhost'}:${this.port}`);
    return this.info();
  }
  stop() {
    if (!this.wss) return;
    for (const p of this.peers.values()) try { p.ws.close(1001, 'apagado'); } catch (_) { /* nada */ }
    this.peers.clear();
    this.wss.close(); this.wss = null;
    if (this.udp) { try { this.udp.close(); } catch (_) { /* nada */ } this.udp = null; }
    this.onPeers(this.peerList());
  }
  /** Responde a los moviles que buscan PCs en la red local (difusion UDP). No revela nada que no sea necesario. */
  _startDiscovery() {
    if (this.udp) return Promise.resolve();
    const dgram = require('dgram');
    const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    sock.on('error', (e) => { this.log(`enlace: busqueda automatica no disponible (${e.message})`); try { sock.close(); } catch (_) { /* nada */ } if (this.udp === sock) this.udp = null; });
    sock.on('message', (buf, rinfo) => {
      if (!isLan(rinfo.address) || buf.toString('utf8').trim() !== DISCOVER_MSG) return;
      const reply = JSON.stringify({ app: '360c', v: LINK_VERSION, id: this.id, name: this.name, port: this.port, addresses: lanAddresses() });
      sock.send(reply, rinfo.port, rinfo.address);
    });
    this.udp = sock;
    const port = process.env.COMPANION_LINK_DISCOVERY !== undefined ? Number(process.env.COMPANION_LINK_DISCOVERY) : DISCOVERY_PORT;
    return new Promise((resolve) => { sock.once('listening', resolve); sock.once('error', resolve); sock.bind(port); });
  }
  /** Enlace para el codigo QR: direcciones, puerto, codigo y nombre del PC. */
  pairUri() {
    if (!this.code || Date.now() - this.codeAt >= CODE_TTL) this.newCode();
    const q = new URLSearchParams({ h: (lanAddresses().length ? lanAddresses() : ['127.0.0.1']).join(','), p: String(this.port), c: this.code, n: this.name, i: this.id });
    return `companion360://link?${q}`;
  }
  newCode() {
    this.code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
    this.codeAt = Date.now();
    return { code: this.code, expires: this.codeAt + CODE_TTL };
  }
  info() {
    return { running: !!this.wss, port: this.port, addresses: lanAddresses(), mode: this.mode, peers: this.peerList(),
      code: this.code && Date.now() - this.codeAt < CODE_TTL ? { code: this.code, expires: this.codeAt + CODE_TTL } : null,
      paired: this.store.tokens().map((t) => ({ device: t.device, name: t.name, kind: t.kind || 'phone', at: t.at, seen: t.seen || t.at })) };
  }
  peerList() { return [...this.peers.values()].map((p) => ({ device: p.device, name: p.name, rtt: p.rtt, since: p.since })); }
  unpair(device) {
    this.store.saveTokens(this.store.tokens().filter((t) => t.device !== device));
    const p = this.peers.get(device);
    if (p) try { p.ws.close(4003, 'desvinculado'); } catch (_) { /* nada */ }
  }
  _verify(info, cb) {
    const ip = info.req.socket.remoteAddress;
    if (!isLan(ip)) { this.log(`enlace: rechazada conexion de fuera de la red local (${ip})`); return cb(false, 403, 'Solo red local'); }
    const u = new URL(info.req.url, 'http://x');
    const v = Number(u.searchParams.get('v'));
    if (v !== LINK_VERSION) return cb(false, 426, `Version del enlace distinta (${v} / ${LINK_VERSION}): actualiza las dos apps`);
    const token = u.searchParams.get('token');
    const code = u.searchParams.get('code');
    const device = u.searchParams.get('device') || '';
    const kindQ = /^(phone|tablet|pc)$/.test(u.searchParams.get('kind') || '') ? u.searchParams.get('kind') : null;
    if (token && this.store.tokens().some((t) => t.hash === hashToken(token) && t.device === device)) {
      // el movil puede haber cambiado de nombre o de tipo desde que se vinculo: se guarda lo ultimo (y cuando se vio)
      const nm = (u.searchParams.get('name') || '').slice(0, 60);
      const list = this.store.tokens().map((t) => (t.device === device ? { ...t, name: nm || t.name, kind: kindQ || t.kind, seen: Date.now() } : t));
      this.store.saveTokens(list);
      info.req.linkAuth = { device, issued: null }; return cb(true);
    }
    if (code && this.code && code === this.code && Date.now() - this.codeAt < CODE_TTL && /^[\w-]{8,64}$/.test(device)) {
      const issued = crypto.randomBytes(32).toString('base64url');
      const name = (u.searchParams.get('name') || 'Android').slice(0, 60);
      this.store.saveTokens([...this.store.tokens().filter((t) => t.device !== device), { hash: hashToken(issued), device, name, kind: kindQ || 'phone', at: Date.now(), seen: Date.now() }]);
      this.code = null; // un solo uso
      info.req.linkAuth = { device, issued };
      return cb(true);
    }
    return cb(false, 401, 'Codigo o vinculacion no validos');
  }
  _accept(ws, req) {
    const { device, issued } = req.linkAuth;
    const name = (this.store.tokens().find((t) => t.device === device) || {}).name || 'Android';
    const old = this.peers.get(device);
    if (old) try { old.ws.close(4000, 'reemplazada'); } catch (_) { /* nada */ }
    const peer = { ws, device, name, rtt: null, since: Date.now(), alive: true };
    this.peers.set(device, peer);
    ws.send(JSON.stringify({ v: LINK_VERSION, type: 'welcome', from: this.id, seq: ++this.seq, at: Date.now(), data: { name: this.name, mode: this.mode, token: issued || undefined } }));
    this.log(`enlace: conectado ${name}${issued ? ' (vinculado ahora)' : ''}`);
    this.onPeers(this.peerList());
    ws.on('message', (raw) => {
      let msg; try { msg = JSON.parse(raw); } catch (_) { return; }
      if (!msg || msg.v !== LINK_VERSION || typeof msg.type !== 'string') return;
      if (msg.type === 'ping') { ws.send(JSON.stringify({ v: LINK_VERSION, type: 'pong', from: this.id, seq: ++this.seq, at: Date.now(), data: { t: msg.data && msg.data.t } })); return; }
      if (msg.type === 'pong') { if (msg.data && msg.data.t) peer.rtt = Date.now() - msg.data.t; peer.alive = true; return; }
      if (!this.dedupe.fresh(msg)) return;
      if (msg.type === 'mode' && MODES.includes(msg.data && msg.data.mode)) this.mode = msg.data.mode;
      if (!sharedIn(this.mode, msg.type) && msg.type !== 'mode') return;
      this.onEvent(msg);
      // a los demas moviles (nunca de vuelta al que lo envio)
      for (const p of this.peers.values()) if (p !== peer) try { p.ws.send(JSON.stringify(msg)); } catch (_) { /* nada */ }
    });
    ws.on('close', () => { if (this.peers.get(device) === peer) { this.peers.delete(device); this.onPeers(this.peerList()); this.log(`enlace: desconectado ${name}`); } });
    ws.on('error', () => {});
    // latencia y conexiones muertas
    peer.timer = setInterval(() => {
      if (!peer.alive) { try { ws.terminate(); } catch (_) { /* nada */ } clearInterval(peer.timer); return; }
      peer.alive = false;
      try { ws.send(JSON.stringify({ v: LINK_VERSION, type: 'ping', from: this.id, seq: ++this.seq, at: Date.now(), data: { t: Date.now() } })); } catch (_) { /* nada */ }
    }, 5000);
    ws.on('close', () => clearInterval(peer.timer));
  }
  /** Evento local (de la interfaz del PC) para los moviles. */
  emit(type, data) {
    if (type === 'mode' && MODES.includes(data && data.mode)) this.mode = data.mode;
    if (!sharedIn(this.mode, type)) return false;
    const msg = { v: LINK_VERSION, type, from: this.id, seq: ++this.seq, at: Date.now(), data };
    this.dedupe.fresh(msg);
    const raw = JSON.stringify(msg);
    let n = 0;
    for (const p of this.peers.values()) try { p.ws.send(raw); n++; } catch (_) { /* nada */ }
    return n > 0;
  }
}

/**
 * Cliente del movil. store: { get(): { host, token } | null, set(v) }. Reconecta solo con espera progresiva
 * (1, 2, 4... hasta 15 s) mientras haya vinculacion.
 */
/** Busca PCs con 360 Companion en la red local (difusion UDP). Devuelve [{ id, name, port, host, addresses }]. */
function discover({ timeout = 1500, port = DISCOVERY_PORT, targets = ['255.255.255.255'] } = {}) {
  const dgram = require('dgram');
  return new Promise((resolve) => {
    const found = new Map();
    const sock = dgram.createSocket('udp4');
    const done = () => { try { sock.close(); } catch (_) { /* nada */ } resolve([...found.values()]); };
    sock.on('error', done);
    sock.on('message', (buf, rinfo) => {
      try {
        const r = JSON.parse(buf.toString('utf8'));
        if (r.app !== '360c' || !isLan(rinfo.address)) return;
        found.set(r.id, { id: r.id, name: r.name, port: r.port, v: r.v, host: rinfo.address.replace(/^::ffff:/, ''), addresses: r.addresses || [] });
      } catch (_) { /* no es nuestro */ }
    });
    sock.bind(0, () => {
      try { sock.setBroadcast(true); } catch (_) { /* nada */ }
      const msg = Buffer.from(DISCOVER_MSG);
      for (const t of targets) sock.send(msg, port, t, () => {});
      setTimeout(done, timeout);
    });
  });
}
/** Lee el enlace del QR del PC: { hosts, port, code, name, id } o null. */
function parsePairUri(uri) {
  try {
    const u = new URL(String(uri).trim());
    if (u.protocol !== 'companion360:' || u.hostname !== 'link') return null;
    const hosts = (u.searchParams.get('h') || '').split(',').filter((x) => isLan(x));
    const code = u.searchParams.get('c') || '';
    if (!hosts.length || !/^\d{6}$/.test(code)) return null;
    return { hosts, port: Number(u.searchParams.get('p')) || PORT, code, name: u.searchParams.get('n') || 'PC', id: u.searchParams.get('i') || null };
  } catch (_) { return null; }
}

class LinkClient {
  constructor({ id, name, store, onEvent = () => {}, onStatus = () => {}, port = PORT, log = () => {} }) {
    Object.assign(this, { id, name, store, onEvent, onStatus, port, log });
    this.ws = null; this.seq = 0; this.dedupe = new Dedupe(); this.mode = 'synced'; this.state = 'off'; this.rtt = null; this.retry = 0; this.timer = null; this.peerName = null; this.error = null;
  }
  status() { const s = this.store.get(); return { state: this.state, host: s ? s.host : null, paired: !!(s && s.token), peer: this.peerName, mode: this.mode, rtt: this.rtt, error: this.error }; }
  _set(state, error = null) { this.state = state; this.error = error; this.onStatus(this.status()); }
  /** Primera vez: con el codigo del PC. Resuelve cuando el PC acepta (o rechaza). */
  pair(host, code) {
    this.close();
    return this._open({ host, code }).then(() => this.status());
  }
  start() { const s = this.store.get(); if (s && s.token && !this.ws) this._open({ host: s.host }).catch(() => {}); }
  close() { clearTimeout(this.timer); this.timer = null; if (this.ws) { const w = this.ws; this.ws = null; try { w.close(1000); } catch (_) { /* nada */ } } this._set('off'); }
  unpair() { this.close(); this.store.set(null); this._set('off'); }
  _open({ host, code = null }) {
    const WebSocket = require('ws');
    const saved = this.store.get();
    const q = new URLSearchParams({ v: String(LINK_VERSION), device: this.id, name: typeof this.name === 'function' ? this.name() : this.name, kind: (typeof this.kind === 'function' ? this.kind() : this.kind) || 'phone' });
    if (code) q.set('code', code); else if (saved && saved.token) q.set('token', saved.token);
    this._set('connecting');
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://${host}:${this.port}/?${q}`, { handshakeTimeout: 4000 });
      this.ws = ws;
      let opened = false;
      ws.on('unexpected-response', (_req, res) => {
        const why = res.statusCode === 401 ? 'El codigo no es valido o ha caducado' : res.statusCode === 426 ? 'Las dos apps tienen versiones distintas del enlace: actualizalas' : `El PC rechazo la conexion (${res.statusCode})`;
        this.ws = null; this._set('error', why); if (code) reject(new Error(why));
        if (res.statusCode === 401 && !code) this.store.set(null); // la vinculacion se borro en el PC
      });
      ws.on('message', (raw) => {
        let msg; try { msg = JSON.parse(raw); } catch (_) { return; }
        if (!msg || msg.v !== LINK_VERSION) return;
        if (msg.type === 'welcome') {
          opened = true; this.retry = 0; this.peerName = msg.data.name; this.mode = msg.data.mode || this.mode;
          if (msg.data.token) this.store.set({ host, token: msg.data.token, serverId: msg.from });
          else if (saved) this.store.set({ ...saved, host, serverId: msg.from });
          this._set('connected'); resolve();
          return;
        }
        if (msg.type === 'ping') { this._raw({ v: LINK_VERSION, type: 'pong', from: this.id, seq: ++this.seq, at: Date.now(), data: { t: msg.data && msg.data.t } }); this._raw({ v: LINK_VERSION, type: 'ping', from: this.id, seq: ++this.seq, at: Date.now(), data: { t: Date.now() } }); return; }
        if (msg.type === 'pong') { if (msg.data && msg.data.t) { this.rtt = Date.now() - msg.data.t; this.onStatus(this.status()); } return; }
        if (!this.dedupe.fresh(msg)) return;
        if (msg.type === 'mode' && MODES.includes(msg.data && msg.data.mode)) { this.mode = msg.data.mode; this.onStatus(this.status()); }
        this.onEvent(msg);
      });
      ws.on('close', () => {
        if (this.ws !== ws) return;
        this.ws = null;
        if (!opened && code) { reject(new Error(this.error || 'No se pudo conectar con el PC')); return; }
        const s = this.store.get();
        if (s && s.token) {
          const wait = Math.min(15000, 1000 * 2 ** this.retry++);
          this._set('waiting', this.error);
          this.timer = setTimeout(async () => {
            // si el PC cambio de direccion (DHCP), se busca en la red por su id y se sigue con la nueva
            let host2 = s.host;
            if (this.retry >= 2 && s.serverId) {
              const pcs = await discover({ timeout: 1200 }).catch(() => []);
              const me = pcs.find((p) => p.id === s.serverId);
              if (me && me.host !== s.host) { host2 = me.host; this.store.set({ ...s, host: host2 }); this.log(`enlace: el PC ahora esta en ${host2}`); }
            }
            this._open({ host: host2 }).catch(() => {});
          }, wait);
        } else this._set('off', this.error);
      });
      ws.on('error', (e) => { if (!this.error) this.error = e.code === 'ECONNREFUSED' ? 'El PC no responde: abre 360 Companion en el PC y activa el enlace' : e.message; });
    });
  }
  _raw(msg) { if (this.ws && this.ws.readyState === 1) { this.ws.send(JSON.stringify(msg)); return true; } return false; }
  emit(type, data) {
    if (type === 'mode' && MODES.includes(data && data.mode)) this.mode = data.mode;
    if (!sharedIn(this.mode, type)) return false;
    const msg = { v: LINK_VERSION, type, from: this.id, seq: ++this.seq, at: Date.now(), data };
    this.dedupe.fresh(msg);
    return this._raw(msg);
  }
}

module.exports = { discover, parsePairUri, DISCOVERY_PORT, LinkServer, LinkClient, LINK_VERSION, PORT, MODES, sharedIn, isLan, lanAddresses, hashToken };
