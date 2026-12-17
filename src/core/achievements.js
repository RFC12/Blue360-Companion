'use strict';
/*
 * Logros en tiempo real.
 *
 * Cuando consigues un logro, la consola lo guarda en tu perfil (un paquete STFS en Hdd1:\Content\<XUID>\FFFE07D1\00010000\)
 * dentro del archivo <TitleID>.gpd del juego. Mientras juegas, el FTP de Aurora esta cerrado, asi que se lee por xbdm:
 *   1. TitleID del juego en curso (JRPC2), 2. fecha del archivo del perfil (dirlist),
 *   3. si cambio, se descarga el perfil (getfile) y se compara la lista de logros con la anterior.
 * Solo lectura: nunca se modifica el perfil.
 */
const xbdm = require('./xbdm');
const { StfsReader } = require('./stfsread');
const { parseGpd, parseTitles, imageUri } = require('./gpd');

const PROFILE_DASH = 'FFFE07D1';
const PROFILE_TYPE = '00010000';
const DASH_TITLES = new Set(['00000000', 'FFFE07D1', 'FFFE07DE']);

class AchievementWatcher {
  /**
   * @param {object} o
   * @param {() => string|null} o.host
   * @param {(ev:object) => void} o.onUnlock   nuevo logro conseguido
   * @param {(st:object) => void} [o.onState]  estado actualizado (lista del juego en curso)
   * @param {number} [o.interval] ms entre comprobaciones
   */
  constructor({ host, onUnlock, onState = () => {}, interval = 4000, drives = ['Hdd1'] }) {
    this.host = host;
    this.onUnlock = onUnlock;
    this.onState = onState;
    this.interval = interval;
    this.drives = drives;
    this.timer = null;
    this.busy = false;
    this.profiles = null; // [{ xuid, path, changed, size, readAt, gamertag }]
    this.profilesAt = 0;
    this.baseline = new Map(); // `${xuid}:${titleId}` -> Set(ids desbloqueados)
    this.state = { titleId: null, profiles: [], error: null, at: 0 };
  }

  start() {
    if (this.timer) return;
    const loop = async () => {
      await this.tick().catch((e) => { this.state.error = e.message; });
      this.timer = setTimeout(loop, this.interval);
    };
    this.timer = setTimeout(loop, 500);
  }

  stop() { clearTimeout(this.timer); this.timer = null; this.profiles = null; }

  async findProfiles(host) {
    const out = [];
    for (const d of this.drives) {
      let dirs = [];
      try { dirs = await xbdm.dirlist(host, `${d}:\\Content`); } catch (_) { continue; }
      for (const e of dirs.filter((x) => x.isDir && /^E[0-9A-F]{15}$/i.test(x.name))) {
        const folder = `${d}:\\Content\\${e.name}\\${PROFILE_DASH}\\${PROFILE_TYPE}`;
        const files = await xbdm.dirlist(host, folder).catch(() => []);
        for (const f of files.filter((x) => !x.isDir)) out.push({ xuid: e.name.toUpperCase(), folder, path: `${folder}\\${f.name}`, file: f.name, changed: 0, size: 0, readAt: 0 });
      }
    }
    return out;
  }

  /** Una comprobacion. Devuelve el estado (tambien se emite por onState). */
  async tick() {
    if (this.busy) return this.state;
    const host = this.host();
    if (!host) return this.state;
    this.busy = true;
    try {
      const titleId = await xbdm.titleNow(host);
      if (!titleId || DASH_TITLES.has(titleId)) {
        if (this.state.titleId) { this.state = { titleId: null, profiles: [], error: null, at: Date.now() }; this.onState(this.state); }
        return this.state;
      }
      if (!this.profiles || Date.now() - this.profilesAt > 120000) {
        const found = await this.findProfiles(host);
        const old = new Map((this.profiles || []).map((p) => [p.path, p]));
        this.profiles = found.map((p) => old.get(p.path) || p);
        this.profilesAt = Date.now();
      }
      const titleChanged = this.state.titleId !== titleId;
      const result = [];
      let dirty = titleChanged;
      for (const p of this.profiles) {
        const listing = await xbdm.dirlist(host, p.folder).catch(() => []);
        const meta = listing.find((f) => f.name === p.file);
        const changed = !meta || meta.changed !== p.changed || meta.size !== p.size;
        // se relee si el archivo cambio, al cambiar de juego, o cada 2 min por si la fecha no se actualiza
        // (leer el perfil entero mientras se juega es lo unico que medimos que roza los FPS: un bajon de 30 a 25 en Bulletstorm)
        if (!(changed || titleChanged || Date.now() - p.readAt > 120000) && p.last && p.last.titleId === titleId) { result.push(p.last); continue; }
        let pkg;
        try { pkg = new StfsReader(await xbdm.getFile(host, p.path, { timeout: 20000 })); } catch (e) {
          result.push({ xuid: p.xuid, gamertag: p.gamertag || p.xuid, titleId, error: e.message });
          continue;
        }
        p.readAt = Date.now();
        dirty = true;
        if (meta) { p.changed = meta.changed; p.size = meta.size; }
        { const accE = pkg.find('Account'); let gt = null; try { gt = accE ? accountGamertag(pkg.read(accE)) : null; } catch (_) { gt = null; } p.gamertag = gt || pkg.displayName || p.xuid; }
        const gpdEntry = pkg.find(`${titleId}.gpd`);
        if (!gpdEntry) { p.last = { xuid: p.xuid, gamertag: p.gamertag, titleId, played: false }; result.push(p.last); continue; }
        const g = parseGpd(pkg.read(gpdEntry));
        const key = `${p.xuid}:${titleId}`;
        const now = new Set(g.achievements.filter((a) => a.unlocked).map((a) => a.id));
        const before = this.baseline.get(key);
        if (before) {
          for (const a of g.achievements) {
            if (a.unlocked && !before.has(a.id)) {
              this.onUnlock({
                xuid: p.xuid, gamertag: p.gamertag, titleId, titleName: g.titleName,
                id: a.id, name: a.name, description: a.description, gamerscore: a.gamerscore,
                unlockedAt: a.unlockedAt ? a.unlockedAt.toISOString() : new Date().toISOString(),
                icon: imageUri(g.images.get(a.imageId)),
                unlockedCount: g.unlockedCount, total: g.total, gamerscoreNow: g.gamerscore, gamerscoreTotal: g.gamerscoreTotal,
              });
            }
          }
        }
        this.baseline.set(key, now);
        p.last = {
          xuid: p.xuid, gamertag: p.gamertag, titleId, played: true, titleName: g.titleName,
          unlockedCount: g.unlockedCount, total: g.total, gamerscore: g.gamerscore, gamerscoreTotal: g.gamerscoreTotal,
          list: g.achievements.map((a) => ({
            id: a.id, name: a.name, description: a.unlocked ? a.description : a.lockedDescription, gamerscore: a.gamerscore,
            unlocked: a.unlocked, unlockedAt: a.unlockedAt ? a.unlockedAt.toISOString() : null, icon: a.unlocked ? imageUri(g.images.get(a.imageId)) : null,
          })),
        };
        result.push(p.last);
      }
      // el perfil que jugo a este juego primero
      result.sort((a, b) => (b.played ? 1 : 0) - (a.played ? 1 : 0) || (b.unlockedCount || 0) - (a.unlockedCount || 0));
      this.state = { titleId, profiles: result, error: null, at: Date.now() };
      if (dirty) this.onState(this.state); // solo se avisa a la interfaz cuando algo cambio
      return this.state;
    } finally {
      this.busy = false;
    }
  }
}

/**
 * Perfiles de la consola con su imagen de jugador, gamerscore y juegos jugados (solo lectura, por xbdm).
 * Se cachea por fecha del archivo: si el perfil no cambio, no se vuelve a descargar.
 */
const profileCache = new Map();
/*
 * Gamertag del archivo Account del perfil. Va cifrado con la clave publica de los perfiles retail (la misma para todas
 * las consolas; la usan Horizon y Velocity): RC4 con HMAC-SHA1(clave, hash) y comprobacion del HMAC. No usa nada de la
 * consola (ni KeyVault ni CPU key).
 */
const ACCOUNT_KEY = Buffer.from('E1BC159C73B1EAE9AB3170F3AD47EBF3', 'hex');
function rc4(key, data) {
  const S = Array.from({ length: 256 }, (_, i) => i); let j = 0;
  for (let i = 0; i < 256; i++) { j = (j + S[i] + key[i % key.length]) & 255; [S[i], S[j]] = [S[j], S[i]]; }
  const out = Buffer.alloc(data.length); let i = 0; j = 0;
  for (let k = 0; k < data.length; k++) { i = (i + 1) & 255; j = (j + S[i]) & 255; [S[i], S[j]] = [S[j], S[i]]; out[k] = data[k] ^ S[(S[i] + S[j]) & 255]; }
  return out;
}
function accountGamertag(acc) {
  if (!acc || acc.length < 0x30) return null;
  const crypto = require('crypto');
  const hash = acc.subarray(0, 16);
  const dec = rc4(crypto.createHmac('sha1', ACCOUNT_KEY).update(hash).digest().subarray(0, 16), acc.subarray(16));
  if (!crypto.createHmac('sha1', ACCOUNT_KEY).update(dec).digest().subarray(0, 16).equals(hash)) return null;
  let gt = '';
  for (let i = 8 + 8; i < 8 + 8 + 32; i += 2) { const c = dec.readUInt16BE(i); if (!c) break; gt += String.fromCharCode(c); }
  return gt || null;
}
async function readProfiles(host, { drives = ['Hdd1'] } = {}) {
  const w = new AchievementWatcher({ host: () => host, onUnlock: () => {}, drives });
  const list = await w.findProfiles(host);
  const out = [];
  for (const p of list) {
    const listing = await xbdm.dirlist(host, p.folder).catch(() => []);
    const meta = listing.find((f) => f.name === p.file) || {};
    const key = `${p.path}|${meta.changed}|${meta.size}`;
    let pkg = profileCache.get(p.path);
    if (!pkg || pkg.key !== key) {
      try { pkg = { key, stfs: new StfsReader(await xbdm.getFile(host, p.path, { timeout: 30000 })) }; } catch (e) {
        // el perfil con la sesion iniciada lo tiene abierto la consola
        out.push({ xuid: p.xuid, error: /414|denied/i.test(e.message) ? 'en uso' : e.message, inUse: /414|denied/i.test(e.message) });
        continue;
      }
      profileCache.set(p.path, pkg);
    }
    const st = pkg.stfs;
    const dash = st.find(`${PROFILE_DASH}.gpd`);
    let titles = [];
    try { titles = dash ? parseTitles(st.read(dash)) : []; } catch (_) { titles = []; }
    titles = titles.filter((t) => !DASH_TITLES.has(t.titleId));
    const accE = st.find('Account'); const tileE = st.find('tile_64.png');
    let gamertag = null;
    try { gamertag = accE ? accountGamertag(st.read(accE)) : null; } catch (_) { gamertag = null; }
    out.push({
      xuid: p.xuid, gamertag: gamertag || st.displayName || p.xuid,
      gamerpic: tileE ? imageUri(st.read(tileE)) : (st.thumbnail ? imageUri(st.thumbnail) : null),
      gamerscore: titles.reduce((n, t) => n + t.gamerscore, 0),
      achievements: titles.reduce((n, t) => n + t.unlocked, 0),
      titles: titles.map((t) => ({ ...t, lastPlayed: t.lastPlayed ? t.lastPlayed.toISOString() : null })),
    });
  }
  return out;
}
/** Logros de un juego en un perfil, con sus iconos. */
async function readGameAchievements(host, xuid) {
  for (const [path, pkg] of profileCache) if (path.includes(xuid)) return pkg.stfs;
  await readProfiles(host);
  for (const [path, pkg] of profileCache) if (path.includes(xuid)) return pkg.stfs;
  return null;
}
async function gameAchievements(host, xuid, titleId) {
  const st = await readGameAchievements(host, xuid);
  if (!st) throw new Error('No se encontró ese perfil en la consola');
  const e = st.find(`${titleId}.gpd`);
  if (!e) return { titleId, played: false, list: [] };
  const g = parseGpd(st.read(e));
  return {
    titleId, played: true, titleName: g.titleName, unlockedCount: g.unlockedCount, total: g.total, gamerscore: g.gamerscore, gamerscoreTotal: g.gamerscoreTotal,
    tile: imageUri(g.images.get(0x8000)),
    list: g.achievements.map((a) => ({ id: a.id, name: a.name, description: a.unlocked ? a.description : a.lockedDescription, gamerscore: a.gamerscore, unlocked: a.unlocked, unlockedAt: a.unlockedAt ? a.unlockedAt.toISOString() : null, icon: imageUri(g.images.get(a.imageId)) })),
  };
}

module.exports = { AchievementWatcher, DASH_TITLES, readProfiles, gameAchievements, accountGamertag };
