'use strict';
/*
 * Parches de juegos de Xenia Canary (https://github.com/xenia-canary/game-patches): FPS desbloqueados, quitar
 * desenfoque, resolucion, etc. No se incluyen en la app: se descargan de su repositorio cuando se piden.
 *
 * Cada archivo "TITLEID - Nombre.patch.toml" lleva el hash de modulo del ejecutable al que corresponde (el de
 * Xenia, que calcula xeximage.moduleHash) y una lista de [[patch]] con escrituras big-endian en direcciones
 * virtuales. Solo se aplica un archivo cuyo hash coincide con el del juego: otra version romperia el juego.
 */
const net = require('./net');

const REPO = 'xenia-canary/game-patches';
const HOME = `https://github.com/${REPO}`;
// COMPANION_PATCHES_URL solo lo usan las pruebas automaticas (un servidor local con la misma estructura)
const TEST = process.env.COMPANION_E2E === '1' && process.env.COMPANION_PATCHES_URL;
const TREE_URL = TEST ? `${TEST}/tree.json` : `https://api.github.com/repos/${REPO}/git/trees/main?recursive=1`;
const rawUrl = (path) => (TEST ? `${TEST}/raw/${encodeURI(path)}` : `https://raw.githubusercontent.com/${REPO}/main/${encodeURI(path)}`);

/** Indice: { at, games: { TITLEID: [ { path, name } ] } } */
async function fetchIndex() {
  const tree = await net.getJson(TREE_URL, { timeout: 30000, headers: { Accept: 'application/vnd.github+json' } });
  const games = {};
  for (const e of tree.tree || []) {
    const m = /^patches\/([0-9A-Fa-f]{8}) - (.+)\.patch\.toml$/.exec(e.path || '');
    if (!m || e.type === 'tree') continue;
    const tid = m[1].toUpperCase();
    (games[tid] = games[tid] || []).push({ path: e.path, name: m[2], sha: e.sha });
  }
  return { at: Date.now(), source: HOME, games };
}

async function fetchFile(path) {
  return (await net.getBuffer(rawUrl(path), { timeout: 30000 })).toString('utf8');
}

/** Numero de un valor TOML (smol-toml devuelve bigint para enteros grandes). */
const big = (v) => (typeof v === 'bigint' ? v : BigInt(Math.trunc(Number(v))));

function bytesOf(type, value) {
  switch (type) {
    case 'be8': { const b = Buffer.alloc(1); b.writeUInt8(Number(big(value) & 0xffn)); return b; }
    case 'be16': { const b = Buffer.alloc(2); b.writeUInt16BE(Number(big(value) & 0xffffn)); return b; }
    case 'be32': { const b = Buffer.alloc(4); b.writeUInt32BE(Number(big(value) & 0xffffffffn)); return b; }
    case 'be64': { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt.asUintN(64, big(value))); return b; }
    case 'f32': { const b = Buffer.alloc(4); b.writeFloatBE(Number(value)); return b; }
    case 'f64': { const b = Buffer.alloc(8); b.writeDoubleBE(Number(value)); return b; }
    case 'string': return Buffer.from(String(value), 'utf8');
    case 'u16string': { const s = Buffer.from(String(value), 'utf16le'); for (let i = 0; i + 1 < s.length; i += 2) s.writeUInt16BE(s.readUInt16LE(i), i); return s; }
    case 'array': {
      const hex = String(value).replace(/^0x/i, '').replace(/[\s*]/g, '');
      if (!/^([0-9a-f]{2})+$/i.test(hex)) throw new Error(`array no valido: ${value}`);
      return Buffer.from(hex, 'hex');
    }
    default: return null;
  }
}
const TYPES = ['be8', 'be16', 'be32', 'be64', 'f32', 'f64', 'string', 'u16string', 'array'];

/**
 * Lee un .patch.toml: { titleName, titleId, hashes: [HASH], patches: [{ id, name, desc, author, enabled, writes }] }.
 * Los hashes comentados (#hash = ...) son de otras versiones y no cuentan.
 */
function parsePatchFile(text) {
  const { parse } = require('smol-toml');
  const doc = parse(text, { integersAsBigInt: 'asNeeded' });
  const hashes = [].concat(doc.hash || []).map((h) => String(h).toUpperCase());
  const patches = (doc.patch || []).map((p, id) => {
    const writes = [];
    for (const type of TYPES) {
      for (const w of [].concat(p[type] || [])) {
        const bytes = bytesOf(type, w.value);
        if (!bytes || w.address === undefined) continue;
        writes.push({ type, address: Number(big(w.address) & 0xffffffffn), bytes });
      }
    }
    return { id, name: String(p.name || `Parche ${id + 1}`), desc: p.desc ? String(p.desc) : '', author: p.author ? String(p.author) : '', enabled: !!p.is_enabled, writes };
  }).filter((p) => p.writes.length);
  return { titleName: doc.title_name ? String(doc.title_name) : '', titleId: doc.title_id ? String(doc.title_id).toUpperCase() : '', hashes, mediaId: doc.media_id || null, patches };
}

/** Escrituras de los parches elegidos (por id), en orden. */
function writesFor(file, ids) {
  const want = new Set((ids || []).map(Number));
  return file.patches.filter((p) => want.has(p.id)).flatMap((p) => p.writes);
}

/**
 * Parches de un archivo que no se pueden poner a la vez: escriben en la misma direccion (o en bytes que se pisan).
 * Devuelve { id: [ids incompatibles] }.
 */
function conflicts(file) {
  const spans = file.patches.map((p) => ({ id: p.id, r: p.writes.map((w) => [w.address, w.address + w.bytes.length]) }));
  const out = {};
  for (let i = 0; i < spans.length; i++) {
    for (let j = i + 1; j < spans.length; j++) {
      const hit = spans[i].r.some(([a0, a1]) => spans[j].r.some(([b0, b1]) => a0 < b1 && b0 < a1));
      if (!hit) continue;
      (out[spans[i].id] = out[spans[i].id] || []).push(spans[j].id);
      (out[spans[j].id] = out[spans[j].id] || []).push(spans[i].id);
    }
  }
  return out;
}

/** Nombre del archivo de la copia (FATX: 42 caracteres como maximo, sin caracteres raros). */
function copyName(base, label = 'parches') {
  const stem = String(base).replace(/\.xex$/i, '').replace(/[^\w .()-]/g, '').trim() || 'default';
  const tail = ` ${label}.xex`;
  return (stem.slice(0, 42 - tail.length) + tail).replace(/\s+/g, ' ');
}

module.exports = { conflicts, REPO, HOME, fetchIndex, fetchFile, parsePatchFile, writesFor, bytesOf, copyName, rawUrl };
