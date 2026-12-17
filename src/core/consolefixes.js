'use strict';
/*
 * Parches de Xenia en una consola real.
 *
 * 1. Correcciones de XPatch360 (data/console-patches, MIT): por juego y version, quita los parches de Xenia que fallan
 *    en una Xbox 360 de verdad (pantalla negra, cuelgues, sin efecto), marca los juegos que no hay que parchear
 *    (CoD4 ya va a 60 FPS) y anade parches hechos y probados en consola (V-Sync a 60, resoluciones, etc.).
 * 2. Avisos por tipo de parche: los de Xenia se prueban en un emulador en PC, no en la consola. Algunos tipos
 *    (desbloquear FPS, mas memoria de texturas, mas resolucion, relaciones de aspecto) suelen dar bajones o fallos
 *    en la consola aunque la version coincida.
 */
const fs = require('fs');
const path = require('path');

let fixes = null;
function loadFixes() {
  if (fixes) return fixes;
  fixes = [];
  const dir = path.join(__dirname, '..', '..', 'data', 'console-patches');
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.toml')); } catch (_) { return fixes; }
  const { parse } = require('smol-toml');
  const { parsePatchFile } = require('./patches');
  for (const f of files) {
    try {
      const text = fs.readFileSync(path.join(dir, f), 'utf8');
      const doc = parse(text, { integersAsBigInt: 'asNeeded' });
      const why = text.split('\n').filter((l) => /^#\s*Reason:/i.test(l)).map((l) => l.replace(/^#\s*Reason:\s*/i, '')).join(' ');
      fixes.push({
        file: f, titleId: String(doc.title_id || '').toUpperCase(), hashes: [].concat(doc.hash || []).map((x) => String(x).toUpperCase()),
        remove: [].concat(doc.remove || []).map(String), skip: !!doc.skip, why,
        patches: doc.patch ? parsePatchFile(text).patches : [],
      });
    } catch (_) { /* archivo roto: se ignora */ }
  }
  return fixes;
}

const RISKS = [
  { re: /unlock(ed)?\s*(fps|frame)|uncap|fps\s*unlock|frame\s*rate\s*unlock|remove.*(fps|frame).*(cap|limit)|^\s*(60|120|144)\s*fps\s*$/i, key: 'fps' },
  { re: /texture\s*(streaming|pool|budget)|streaming\s*fix|memory\s*(pool|budget)/i, key: 'memory' },
  { re: /native\s*(720|1080|res)|\b(720p|1080p|1440p|4k)\b|resolution\s*(scale|increase|boost)|higher\s*res|upscal(?!ing\s*fix)/i, key: 'resolution' },
  { re: /aspect\s*ratio|21:9|16:10|ultra\s*-?wide|widescreen\s*fix/i, key: 'aspect' },
  { re: /16x\s*aniso|aniso\w*\s*16x|anisotropic/i, key: 'gpu' },
];
// Parches que QUITAN trabajo a la GPU: en una consola real son la forma mas segura de reducir bajones
const LIGHTER = /disable\s*(motion\s*blur|ambient\s*occlusion|lens\s*flares?|bloom|shadows?|depth\s*of\s*field|entire\s*dof|post|film\s*grain|dof)|ambient\s*occlusion.*disable|dof.*disable|performance\s*patch|optimi[sz]ed\s*settings/i;
const lighterOf = (name) => LIGHTER.test(String(name));
/** Tipo de riesgo en consola de un parche de Xenia (por su nombre), o null. */
function riskOf(name) {
  const r = RISKS.find((x) => x.re.test(String(name)));
  return r ? r.key : null;
}

/**
 * Aplica las correcciones de consola a un archivo de parches ya leido. Devuelve el archivo con:
 *   patches[].risk (tipo de riesgo) y patches[].console (parche probado en consola),
 *   removed: [{ name, reason }] (quitados por no funcionar en consola), skip: { reason } si no hay que parchear.
 */
function apply(file) {
  const list = loadFixes().filter((f) => f.titleId === file.titleId && (!f.hashes.length || f.hashes.some((h) => (file.hashes || []).includes(h))));
  const out = { ...file, removed: [], skip: null };
  let patches = (file.patches || []).map((p) => ({ ...p, risk: riskOf(p.name), lighter: !riskOf(p.name) && lighterOf(p.name), console: false }));
  let next = patches.reduce((m, p) => Math.max(m, p.id), -1) + 1;
  for (const f of list) {
    if (f.skip) out.skip = { reason: f.why || 'Este juego ya funciona bien en consola sin estos parches.' };
    if (f.remove.length) {
      const gone = new Set(f.remove.map((n) => n.toLowerCase()));
      out.removed.push(...patches.filter((p) => gone.has(p.name.toLowerCase())).map((p) => ({ name: p.name, reason: 'xpatch360' })));
      patches = patches.filter((p) => !gone.has(p.name.toLowerCase()));
    }
    for (const p of f.patches) patches.push({ ...p, id: next++, enabled: false, risk: null, console: true });
  }
  out.patches = patches;
  return out;
}

module.exports = { apply, riskOf, lighterOf, loadFixes };
