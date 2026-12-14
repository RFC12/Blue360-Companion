'use strict';
/*
 * Actualizaciones dentro de la app.
 *
 * - Version instalada (Setup): electron-updater descarga el instalador nuevo de GitHub Releases, comprueba su
 *   firma SHA-512 (latest.yml) y, al aceptar, lo instala en silencio y vuelve a abrir la app sola.
 * - Version portable o en desarrollo: no se puede reemplazar a si misma; avisa y abre la descarga.
 * Las novedades salen del texto del Release (Markdown) por la API de GitHub.
 */
const { app } = require('electron');
const { getJson } = require('../core/net');

const REPO = 'RFC12/Blue360-Companion';
let autoUpdater = null;
let send = () => {};
let lastInfo = null;

const isPortable = () => !!process.env.PORTABLE_EXECUTABLE_DIR;
const canSelfUpdate = () => app.isPackaged && !isPortable() && process.platform === 'win32';

function cmp(a, b) {
  const pa = String(a).replace(/^v/, '').split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const pb = String(b).replace(/^v/, '').split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

async function releaseNotes(version) {
  try {
    const r = await getJson(`https://api.github.com/repos/${REPO}/releases/tags/v${String(version).replace(/^v/, '')}`, { timeout: 8000 });
    return { notes: r.body || '', url: r.html_url, date: r.published_at };
  } catch (_) {
    return { notes: '', url: `https://github.com/${REPO}/releases/latest`, date: null };
  }
}

function init(sender) {
  send = sender;
  if (!canSelfUpdate()) return;
  ({ autoUpdater } = require('electron-updater'));
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('download-progress', (p) => send({ state: 'progress', percent: p.percent, transferred: p.transferred, total: p.total, bytesPerSecond: p.bytesPerSecond }));
  autoUpdater.on('update-downloaded', () => send({ state: 'ready' }));
  autoUpdater.on('error', (e) => send({ state: 'error', error: e && e.message ? e.message : String(e) }));
}

/** {current, available, version, notes, url, mode:'auto'|'manual'} */
async function check() {
  const current = app.getVersion();
  let latest = null;
  if (autoUpdater) {
    const r = await autoUpdater.checkForUpdates();
    latest = r && r.updateInfo ? r.updateInfo.version : null;
  } else {
    const r = await getJson(`https://api.github.com/repos/${REPO}/releases/latest`, { timeout: 8000 });
    latest = r.tag_name;
  }
  const available = !!latest && cmp(latest, current) > 0;
  const extra = available ? await releaseNotes(latest) : {};
  lastInfo = { current, available, version: latest ? String(latest).replace(/^v/, '') : null, mode: autoUpdater ? 'auto' : 'manual', portable: isPortable(), ...extra };
  return lastInfo;
}

async function download() {
  if (!autoUpdater) throw new Error('Esta copia no puede actualizarse sola (portable o desarrollo): descarga el instalador');
  send({ state: 'start' });
  await autoUpdater.downloadUpdate();
  return true;
}

/** Instala en silencio y vuelve a abrir la app. */
function install() {
  if (!autoUpdater) throw new Error('No hay actualizacion descargada');
  setImmediate(() => autoUpdater.quitAndInstall(true, true));
  return true;
}

module.exports = { init, check, download, install, cmp, last: () => lastInfo };
