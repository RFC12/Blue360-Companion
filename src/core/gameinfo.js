'use strict';
/*
 * Ficha de un juego para la app: resumen, generos, nota de la critica, ano, desarrolladora y distribuidora.
 *
 * Fuente: Wikidata (datos libres, CC0) para encontrar el juego de Xbox 360 y sus datos, y Wikipedia (CC BY-SA) para
 * el resumen, en el idioma de la app si existe y si no en ingles. Se guarda en disco por TitleID: cada juego se
 * consulta una sola vez (se vuelve a intentar a los 30 dias si no se encontro nada).
 */
const fs = require('node:fs/promises');
const path = require('node:path');
const { getJson } = require('./net');

const XBOX360 = 'Q48263';
// Criticos conocidos en "puntuacion de la critica" (P444, calificador P447): Metacritic primero
const REVIEWERS = { Q117190337: 'Metacritic', Q150248: 'Metacritic', Q21039459: 'Metacritic', Q2108217: 'GameRankings', Q1043082: 'IGN', Q1342155: 'GameSpot', Q105658: 'Famitsu', Q1059541: 'Eurogamer' };
const ORDER = ['Metacritic', 'GameRankings', 'IGN', 'GameSpot', 'Eurogamer', 'Famitsu'];
const API = 'https://www.wikidata.org/w/api.php';
const UA_OPTS = { timeout: 12000, headers: { 'User-Agent': '360Companion/2 (https://github.com/RFC12/Blue360-Companion)' } };

/** Nombre del juego limpio para buscar ("Halo 3 (TU5)" -> "Halo 3"). */
function cleanName(n) {
  return String(n || '').replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/[_]+/g, ' ').replace(/\b(xbox ?360|god|xex|ntsc|pal|usa|eur|jtag|rgh|dlc|tu\d*)\b/gi, ' ').replace(/\s+/g, ' ').trim();
}
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Puntuacion "89/100", "8.5/10", "36/40" -> sobre 100. */
function to100(v) {
  const m = String(v || '').replace(',', '.').match(/([\d.]+)\s*\/\s*([\d.]+)/);
  if (!m) { const p = String(v || '').match(/(\d+)\s*%/); return p ? Math.min(100, Number(p[1])) : null; }
  const a = Number(m[1]); const b = Number(m[2]);
  return a >= 0 && b > 0 ? Math.round((a / b) * 100) : null;
}

async function api(params) {
  const q = new URLSearchParams({ format: 'json', ...params }).toString();
  return getJson(`${API}?${q}`, UA_OPTS);
}

/** Busca el elemento de Wikidata del juego de Xbox 360 con ese nombre. */
async function findItem(name, lang) {
  const n = norm(name);
  // se busca en el idioma de la app y en ingles y se juntan las descripciones (en otro idioma pueden faltar)
  const descOf = {}; const ids = [];
  for (const l of [...new Set([lang, 'en'])]) {
    const r = await api({ action: 'wbsearchentities', search: name, language: l, uselang: l, type: 'item', limit: '12' });
    for (const x of r.search || []) {
      if (!ids.includes(x.id)) ids.push(x.id);
      if (x.description && !(descOf[x.id] && /video ?game/i.test(descOf[x.id]))) descOf[x.id] = `${descOf[x.id] || ''} ${x.description}`;
    }
  }
  if (!ids.length) return null;
  const ents = await api({ action: 'wbgetentities', ids: ids.slice(0, 40).join('|'), props: 'claims|labels|sitelinks', languages: `${lang}|en|mul` });
  const onX360 = (e) => (e.claims.P400 || []).some((c) => c.mainsnak.datavalue && c.mainsnak.datavalue.value.id === XBOX360);
  const notGame = (e) => /series|serie\b|saga|franquicia|franchise|board game|juego de mesa|film|pel[ií]cula|novel|expansi/i.test(descOf[e.id] || '');
  const isGame = (e) => !notGame(e) && (onX360(e) || /video ?game|videojuego|jeu vid|videogame/i.test(descOf[e.id] || '') || claimIds(e, 'P31').some((id) => id === 'Q7889' || id === 'Q21125433'));
  const cands = ids.map((id) => ents.entities && ents.entities[id]).filter(Boolean).filter(isGame);
  if (!cands.length) return null;
  const labels = (e) => Object.values(e.labels).map((x) => norm(x.value));
  const label = (e) => norm((e.labels[lang] || e.labels.en || e.labels.mul || {}).value);
  const exact = cands.find((e) => labels(e).includes(n) && onX360(e)) || cands.find((e) => labels(e).includes(n));
  if (exact) return exact;
  cands.sort((a, b) => Number(onX360(b)) - Number(onX360(a)) || Number(label(b).startsWith(n)) - Number(label(a).startsWith(n)) || label(a).length - label(b).length);
  return cands[0];
}

const claimIds = (e, p) => (e.claims[p] || []).map((c) => c.mainsnak.datavalue && c.mainsnak.datavalue.value && c.mainsnak.datavalue.value.id).filter(Boolean);

/** Datos de un juego por su nombre. lang: es, en, pt o fr. */
async function lookup(name, lang = 'es') {
  const q = cleanName(name);
  if (q.length < 2) return null;
  const e = await findItem(q, lang);
  if (!e) return null;
  const genreIds = claimIds(e, 'P136').slice(0, 4);
  const devIds = claimIds(e, 'P178').slice(0, 2);
  const pubIds = claimIds(e, 'P123').slice(0, 2);
  const labelsOf = {};
  const revIds = (e.claims.P444 || []).map((c) => c.qualifiers && c.qualifiers.P447 && c.qualifiers.P447[0].datavalue && c.qualifiers.P447[0].datavalue.value.id).filter(Boolean);
  const all = [...new Set([...genreIds, ...devIds, ...pubIds, ...revIds])].slice(0, 45);
  if (all.length) {
    const r = await api({ action: 'wbgetentities', ids: all.join('|'), props: 'labels', languages: `${lang}|en|mul` });
    for (const id of all) { const x = r.entities && r.entities[id]; labelsOf[id] = x ? ((x.labels[lang] || x.labels.en || x.labels.mul || {}).value || null) : null; }
  }
  const scores = [];
  for (const c of e.claims.P444 || []) {
    const v = c.mainsnak.datavalue && c.mainsnak.datavalue.value;
    const rid = c.qualifiers && c.qualifiers.P447 && c.qualifiers.P447[0].datavalue ? c.qualifiers.P447[0].datavalue.value.id : null;
    const by = rid ? (REVIEWERS[rid] || labelsOf[rid] || 'Crítica') : null;
    // solo la de Xbox 360 si la puntuacion dice de que plataforma es
    const plat = c.qualifiers && c.qualifiers.P400 ? c.qualifiers.P400.map((p) => p.datavalue && p.datavalue.value.id) : null;
    if (plat && !plat.includes(XBOX360)) continue;
    const s = to100(v);
    if (by && s !== null) scores.push({ by, score: s, raw: String(v) });
  }
  const rank = (b) => { const i = ORDER.findIndex((o) => String(b).toLowerCase().includes(o.toLowerCase())); return i < 0 ? 99 : i; };
  scores.sort((a, b) => rank(a.by) - rank(b.by));
  const dates = (e.claims.P577 || []).map((c) => c.mainsnak.datavalue && c.mainsnak.datavalue.value.time).filter(Boolean).sort();
  const year = dates.length ? Number(dates[0].slice(1, 5)) || null : null;
  // resumen de Wikipedia
  let summary = null; let wiki = null;
  for (const l of [lang, 'en']) {
    const link = e.sitelinks && e.sitelinks[`${l}wiki`];
    if (!link) continue;
    try {
      const r = await getJson(`https://${l}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(link.title.replace(/ /g, '_'))}`, UA_OPTS);
      if (r && r.extract) { summary = r.extract; wiki = { lang: l, title: link.title, url: r.content_urls && r.content_urls.desktop ? r.content_urls.desktop.page : `https://${l}.wikipedia.org/wiki/${encodeURIComponent(link.title)}` }; break; }
    } catch (_) { /* siguiente idioma */ }
  }
  return {
    id: e.id,
    name: (e.labels[lang] || e.labels.en || e.labels.mul || {}).value || q,
    genres: genreIds.map((id) => labelsOf[id]).filter(Boolean),
    developers: devIds.map((id) => labelsOf[id]).filter(Boolean),
    publishers: pubIds.map((id) => labelsOf[id]).filter(Boolean),
    year,
    score: scores[0] || null,
    scores,
    summary,
    wiki,
    lang,
  };
}

class GameInfo {
  constructor(dir) { this.dir = dir; this.pending = new Map(); }
  file(tid, lang) { return path.join(this.dir, `${tid || 'sin-id'}_${lang}.json`); }
  /** Ficha guardada o consultada (null si no se encuentra; sin red no se guarda la falta). */
  async get({ titleId, name, lang = 'es' }) {
    const key = `${titleId || norm(name)}:${lang}`;
    if (this.pending.has(key)) return this.pending.get(key);
    const job = this._get(titleId || norm(name).replace(/ /g, '-').slice(0, 40), name, lang).finally(() => this.pending.delete(key));
    this.pending.set(key, job);
    return job;
  }
  async _get(id, name, lang) {
    const f = this.file(id, lang);
    try {
      const c = JSON.parse(await fs.readFile(f, 'utf8'));
      if (c.info || Date.now() - c.at < 30 * 864e5) return c.info;
    } catch (_) { /* no esta */ }
    let info = null;
    try { info = await lookup(name, lang); } catch (e) { return null; } // sin red: se intenta otro dia
    await fs.mkdir(this.dir, { recursive: true });
    await fs.writeFile(f, JSON.stringify({ at: Date.now(), info }));
    return info;
  }
}

module.exports = { GameInfo, lookup, cleanName, to100 };
