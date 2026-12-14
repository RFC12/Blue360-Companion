'use strict';
/*
 * Trucos (trainers) para Aurora.
 *
 * Aurora trae su propio menu de trainers: en Aurora, sobre un juego, Y -> cruceta izquierda -> A abre el juego con
 * el trainer, y dentro del juego el trainer muestra su menu de trucos con el mando. Los trainers son .xex que Aurora
 * busca en <Aurora>/User/Trainers/<TitleID>/.
 *
 * El indice sale del repositorio publico de su autor (StonedModder/Aurora-JTAG-RGH-Trainer-Pack-Repository).
 * La app no incluye ningun trainer: los descarga de ahi cuando el usuario elige instalarlos.
 */
const net = require('./net');

const REPO = 'StonedModder/Aurora-JTAG-RGH-Trainer-Pack-Repository';
const BRANCH = 'main';
const ROOT = 'Aurora/user/Trainers/';
// COMPANION_TRAINERS_URL solo lo usan las pruebas automaticas (un servidor local con la misma estructura)
const TEST = process.env.COMPANION_E2E === '1' && process.env.COMPANION_TRAINERS_URL;
const TREE_URL = TEST ? `${TEST}/tree.json` : `https://api.github.com/repos/${REPO}/git/trees/${BRANCH}?recursive=1`;
const LIST_URL = TEST ? `${TEST}/supported_games.md` : `https://raw.githubusercontent.com/${REPO}/${BRANCH}/supported_games.md`;
const rawUrl = (p) => `${TEST ? `${TEST}/raw` : `https://raw.githubusercontent.com/${REPO}/${BRANCH}`}/${p.split('/').map(encodeURIComponent).join('/')}`;
const HOME = `https://github.com/${REPO}`;

/** "| 4156084E | Prototype |" -> Map(TitleID -> nombre) */
function parseSupported(md) {
  const names = new Map();
  for (const line of String(md).split(/\r?\n/)) {
    const m = line.match(/^\|\s*([0-9A-Fa-f]{8})\s*\|\s*(.+?)\s*\|\s*$/);
    if (m && !names.has(m[1].toUpperCase())) names.set(m[1].toUpperCase(), m[2]);
  }
  return names;
}

/** Arbol de GitHub -> { TitleID: { title, files: [{ path, rel, name, size }] } } */
function buildIndex(tree, names = new Map()) {
  const out = {};
  for (const e of tree.tree || []) {
    if (e.type !== 'blob' || !e.path.startsWith(ROOT)) continue;
    const rest = e.path.slice(ROOT.length);
    const m = rest.match(/^([0-9A-Fa-f]{8})\/(.+)$/);
    if (!m) continue;
    const tid = m[1].toUpperCase();
    if (!out[tid]) out[tid] = { title: names.get(tid) || null, files: [] };
    out[tid].files.push({ path: e.path, rel: m[2], name: m[2].split('/').pop(), size: e.size || 0 });
  }
  for (const v of Object.values(out)) v.files.sort((a, b) => a.rel.localeCompare(b.rel));
  return out;
}

/** Nombre legible de un trainer: "Trainer(RETROBYTE)Goty.xex" -> { author: "RETROBYTE", variant: "Goty" } */
function describe(file) {
  const base = file.name.replace(/\.xex.*$/i, '');
  const m = base.match(/^trainer\s*\(([^)]+)\)\s*(.*)$/i);
  return { author: m ? m[1] : null, variant: m ? m[2].trim() || null : base, isTrainer: /\.xex/i.test(file.name) };
}

async function fetchIndex() {
  const [tree, md] = await Promise.all([
    net.getJson(TREE_URL, { timeout: 30000, headers: { Accept: 'application/vnd.github+json' } }),
    net.getBuffer(LIST_URL, { timeout: 30000 }).then((b) => b.toString('utf8')).catch(() => ''),
  ]);
  if (tree.truncated) throw new Error('El indice de trainers llego incompleto; vuelve a intentarlo');
  return { at: Date.now(), sha: tree.sha, games: buildIndex(tree, parseSupported(md)) };
}

/** Instala los archivos de un TitleID en <auroraDir>/User/Trainers/<TitleID>/ */
async function install(ftp, auroraDir, tid, files, onFile = () => {}) {
  const base = `${auroraDir}/User/Trainers/${tid}`;
  let n = 0;
  for (const f of files) {
    const buf = await net.getBuffer(rawUrl(f.path), { timeout: 60000, maxBytes: 16 * 1024 * 1024 });
    if (f.size && buf.length !== f.size) throw new Error(`${f.name} llego incompleto`);
    const dest = `${base}/${f.rel}`;
    await ftp.mkdir(dest.slice(0, dest.lastIndexOf('/')));
    await ftp.upload(dest, buf);
    n++;
    onFile(f, n);
  }
  return { dir: base, files: n };
}

module.exports = { REPO, HOME, parseSupported, buildIndex, describe, fetchIndex, install, rawUrl };
