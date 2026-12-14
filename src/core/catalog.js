'use strict';
/*
 * Catalogo de temas, scripts y homebrew para la consola.
 *
 * La lista vive en data/catalogo.json del repositorio: la app descarga la version mas reciente de GitHub y, si no
 * hay red, usa la copia que trae dentro. Solo incluye descargas directas de sus autores (GitHub) o enlaces a su
 * pagina oficial; nunca juegos comerciales.
 */
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const posix = path.posix;
const { unzipSync } = require('fflate');
const { getBuffer, getJson } = require('./net');

const REMOTE = 'https://raw.githubusercontent.com/RFC12/Blue360-Companion/main/data/catalogo.json';
const BUNDLED = path.join(__dirname, '..', '..', 'data', 'catalogo.json');

async function load() {
  const local = JSON.parse(await fs.readFile(BUNDLED, 'utf8'));
  try {
    const remote = await getJson(REMOTE, { timeout: 6000 });
    if (remote && Array.isArray(remote.items) && remote.version >= local.version) return { ...remote, source: 'github' };
  } catch (_) { /* sin red: copia interna */ }
  return { ...local, source: 'local' };
}

/** Carpeta de Aurora: la de launch.ini (Default = Hdd:\Aurora\Aurora.xex) o las habituales. */
async function findAurora(ftp, iniTexts = []) {
  for (const text of iniTexts) {
    const m = /^\s*default\s*=\s*([A-Za-z0-9]+):\\(.*aurora\.xex)\s*$/im.exec(text || '');
    if (m) {
      const drive = /^hdd$/i.test(m[1]) ? 'Hdd1' : m[1];
      return posix.dirname(`/${drive}/${m[2].replace(/\\/g, '/')}`);
    }
  }
  for (const p of ['/Hdd1/Aurora', '/Hdd1/Apps/Aurora', '/Hdd1/Dashboards/Aurora', '/Usb0/Aurora', '/Usb0/Apps/Aurora']) {
    const st = await ftp.stat(`${p}/Aurora.xex`);
    if (st) return p;
  }
  return null;
}

function fill(template, vars) {
  return template.replace(/\{(\w+)\}/g, (_, k) => {
    if (vars[k] === undefined || vars[k] === null) throw new Error(k === 'aurora' ? 'No se encontro la carpeta de Aurora en la consola' : `Falta ${k}`);
    return vars[k];
  });
}

/** Descarga el elemento a una carpeta temporal y devuelve {dir, entries:[rutas locales], dest}. */
async function fetchItem(item, vars, onProgress) {
  const ins = item.install;
  const dest = fill(ins.dest, vars);
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'b360cat-'));
  const entries = [];
  const save = async (name, buf) => { const p = path.join(tmp, name); await fs.mkdir(path.dirname(p), { recursive: true }); await fs.writeFile(p, buf); return p; };

  if (ins.type === 'file') {
    const url = fill(ins.url, vars);
    entries.push(await save(decodeURIComponent(url.split('/').pop()), await getBuffer(url, { onProgress })));
  } else if (ins.type === 'files') {
    for (let i = 0; i < ins.urls.length; i++) {
      const url = ins.urls[i];
      entries.push(await save(url.split('/').pop(), await getBuffer(url, { onProgress: (f) => onProgress && onProgress((i + f) / ins.urls.length) })));
    }
  } else if (ins.type === 'githubDir') {
    // Un solo pedido a la API (arbol completo) y los archivos por raw.githubusercontent.com, sin limite de consultas
    const tree = await getJson(`https://api.github.com/repos/${ins.repo}/git/trees/${ins.ref}?recursive=1`);
    const prefix = ins.dir.replace(/\/$/, '') + '/';
    const blobs = tree.tree.filter((t) => t.type === 'blob' && t.path.startsWith(prefix));
    if (!blobs.length) throw new Error(`No se encontro ${ins.dir} en ${ins.repo}`);
    const folder = path.join(tmp, posix.basename(ins.dir));
    for (let i = 0; i < blobs.length; i++) {
      const rel = blobs[i].path.slice(prefix.length);
      const buf = await getBuffer(`https://raw.githubusercontent.com/${ins.repo}/${ins.ref}/${blobs[i].path.split('/').map(encodeURIComponent).join('/')}`);
      const p = path.join(folder, ...rel.split('/'));
      await fs.mkdir(path.dirname(p), { recursive: true });
      await fs.writeFile(p, buf);
      if (onProgress) onProgress((i + 1) / blobs.length);
    }
    // El contenido de la carpeta va dentro de dest (dest ya incluye el nombre de la carpeta)
    for (const n of await fs.readdir(folder)) entries.push(path.join(folder, n));
  } else if (ins.type === 'githubRelease') {
    const rels = await getJson(`https://api.github.com/repos/${ins.repo}/releases?per_page=5`);
    const re = new RegExp(ins.asset, 'i');
    const rel = rels.find((r) => !r.draft && r.assets.some((a) => re.test(a.name)));
    if (!rel) throw new Error(`${ins.repo} no tiene una version descargable`);
    const asset = rel.assets.find((a) => re.test(a.name));
    const buf = await getBuffer(asset.browser_download_url, { onProgress });
    if (/\.zip$/i.test(asset.name)) {
      const files = unzipSync(new Uint8Array(buf));
      for (const [name, data] of Object.entries(files)) {
        if (name.endsWith('/') || name.includes('..')) continue;
        await save(name, Buffer.from(data));
      }
      for (const n of await fs.readdir(tmp)) entries.push(path.join(tmp, n));
    } else {
      entries.push(await save(asset.name, buf));
    }
  } else {
    throw new Error('Este elemento se descarga desde la pagina de su autor');
  }
  return { tmp, entries, dest };
}

module.exports = { load, findAurora, fetchItem, fill };
