'use strict';
/*
 * Lo que Aurora sabe de tus juegos, leido de sus bases de datos (Data/Databases):
 *  - content.db / ContentItems: nombre, descripcion, distribuidora, desarrolladora, nota de Xbox Live (0-5 y numero
 *    de votos), fecha y genero (datos del Marketplace de Xbox que Aurora descarga).
 *  - content.db / TitleUpdates: las actualizaciones (TU) que Aurora tiene guardadas (BackupPath) y donde se instalan
 *    (LiveDeviceId + LivePath).
 *  - settings.db / ActiveTitleUpdates: cuales estan activas en Aurora.
 *  - settings.db / UserSettings LayoutGUID: el layout de portadas de cada perfil.
 *
 * Solo lectura de datos; escribir settings.db se hace aparte (con Aurora cerrada, ver handlers).
 */

// bits de GenreFlag comprobados en la consola de Roger (juegos conocidos de cada bit); los demas no se muestran
const GENRES = { 1: 'other', 2: 'action', 16: 'music', 64: 'racing', 256: 'shooter', 1024: 'sports' };

const hexTid = (n) => (Number(n) >>> 0).toString(16).toUpperCase().padStart(8, '0');
const intTid = (hex) => (parseInt(hex, 16) | 0); // Aurora guarda el TitleID como entero con signo

function rows(db, sql, params = []) {
  const st = db.prepare(sql);
  st.bind(params);
  const out = [];
  while (st.step()) out.push(st.getAsObject());
  st.free();
  return out;
}

/** Ficha de un juego desde ContentItems (la entrada con mas datos si hay varias). */
function gameInfo(contentDb, titleId) {
  const list = rows(contentDb, 'select * from ContentItems where TitleId = ?', [intTid(titleId)]);
  if (!list.length) return null;
  list.sort((a, b) => String(b.Description || '').length - String(a.Description || '').length);
  const r = list[0];
  const genres = Object.entries(GENRES).filter(([bit]) => (r.GenreFlag & Number(bit)) && Number(bit) !== 1).map(([, g]) => g);
  const year = /^(\d{4})/.exec(String(r.ReleaseDate || ''));
  return {
    titleId: hexTid(r.TitleId),
    name: r.TitleName || null,
    summary: String(r.Description || '').trim() || null,
    developers: r.Developer ? [r.Developer] : [],
    publishers: r.Publisher ? [r.Publisher] : [],
    year: year && Number(year[1]) > 1990 && Number(year[1]) < 2030 ? Number(year[1]) : null,
    rating: r.LiveRating > 0 ? Math.round(r.LiveRating * 100) / 100 : null, // de 0 a 5 (votos de Xbox Live)
    raters: r.LiveRaters || 0,
    genres,
    source: 'aurora',
  };
}

/** Actualizaciones guardadas en Aurora para un juego (o para todos sin titleId), con si estan activas. */
function titleUpdates(contentDb, settingsDb, titleId = null) {
  const list = titleId
    ? rows(contentDb, 'select * from TitleUpdates where TitleId = ?', [intTid(titleId)])
    : rows(contentDb, 'select * from TitleUpdates');
  const active = new Set(settingsDb ? rows(settingsDb, 'select TitleUpdateId from ActiveTitleUpdates').map((r) => r.TitleUpdateId) : []);
  return list.map((r) => ({
    id: r.Id,
    titleId: hexTid(r.TitleId),
    name: r.DisplayName || r.FileName,
    file: r.FileName,
    version: r.Version,
    baseVersion: r.BaseVersion,
    mediaId: (Number(r.MediaId) >>> 0).toString(16).toUpperCase().padStart(8, '0'),
    hash: r.Hash,
    size: r.FileSize,
    deviceId: r.LiveDeviceId,
    livePath: r.LivePath, // \Content\0000000000000000\TID\000B0000\  o  \Cache\
    backupPath: r.BackupPath, // Game:\Data\TitleUpdates\<dispositivo>\<TID>\<hash>\<archivo>
    active: active.has(r.Id),
  })).sort((a, b) => b.version - a.version);
}

/** Rutas FTP a partir de las de Aurora. Game: es la carpeta de Aurora; el dispositivo sale de MountedDevices. */
function devices(contentDb) {
  return rows(contentDb, 'select * from MountedDevices').map((d) => ({ id: d.DeviceId, name: d.DeviceName, mount: d.MountPoint }));
}
function ftpPathOf(p, { auroraDir, deviceName = 'Hdd1' } = {}) {
  const s = String(p || '').replace(/\\/g, '/');
  if (/^Game:/i.test(s)) return `${auroraDir}${s.replace(/^Game:/i, '')}`;
  const m = /^([A-Za-z0-9]+):(.*)$/.exec(s);
  if (m) return `/${m[1]}${m[2]}`;
  return `/${deviceName}${s.startsWith('/') ? '' : '/'}${s}`;
}

/** Layout de portadas de cada perfil (UserSettings LayoutGUID). */
function layoutGuids(settingsDb) {
  return rows(settingsDb, "select Value, ProfileId from UserSettings where Name = 'LayoutGUID'").map((r) => ({ guid: r.Value, profile: r.ProfileId || '' }));
}

module.exports = { gameInfo, titleUpdates, devices, ftpPathOf, layoutGuids, hexTid, intTid, GENRES, rows };
