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

/**
 * Juegos repetidos en Aurora (filas de ContentItems con Id, Directory, Executable, TitleId, MediaId, BaseVersion,
 * DiscNum, FileType, ScanPathId, TitleName). Devuelve grupos:
 *  - kind 'entry': la misma ruta dos veces en la base (p. ej. con otra mayuscula o de otra ruta de busqueda). Se
 *    arregla solo en la base: se deja una fila.
 *  - kind 'copy': el mismo juego (TitleID, MediaID, disco, version base y formato) en dos carpetas del disco.
 *  - kind 'similar': mismo TitleID y disco pero otra edicion, version o formato (no se toca solo).
 * Los discos de un mismo juego (DiscNum distinto) no son repetidos. Las apps sin TitleID (0) tampoco.
 * En cada grupo, keep es la fila que se queda: la de la carpeta normal de la consola (Content/0000000000000000/<TID>),
 * si no la menos profunda, y si no la que Aurora tiene desde antes (Id menor: ahi estan su caratula y estadisticas).
 */
function duplicates(items, { isApp = () => false } = {}) {
  const norm = (it) => `${String(it.Directory || '').replace(/\\/g, '/').replace(/\/+$/, '')}/${it.Executable || ''}`.toLowerCase().replace(/\/+/g, '/');
  const tidOf = (it) => hexTid(it.TitleId);
  const score = (it) => {
    const p = norm(it); const tid = tidOf(it).toLowerCase();
    let s = 0;
    if (p.startsWith(`/content/0000000000000000/${tid}/`)) s += 100;
    s -= p.split('/').length * 2;
    if (Number(it.ScanPathId) > 0) s += 1;
    return s;
  };
  const best = (list) => list.slice().sort((a, b) => score(b) - score(a) || a.Id - b.Id)[0];
  const out = [];
  // misma ruta, varias filas
  const byPath = new Map();
  for (const it of items) { const k = norm(it); if (!byPath.has(k)) byPath.set(k, []); byPath.get(k).push(it); }
  const seen = new Set();
  for (const list of byPath.values()) {
    if (list.length < 2) continue;
    const keep = list.slice().sort((a, b) => (Number(b.ScanPathId) > 0) - (Number(a.ScanPathId) > 0) || a.Id - b.Id)[0];
    out.push({ kind: 'entry', titleId: tidOf(keep), name: keep.TitleName || '', keep: keep.Id, drop: list.filter((x) => x !== keep).map((x) => x.Id), items: list.map((x) => ({ id: x.Id, path: norm(x) })) });
    for (const x of list) if (x !== keep) seen.add(x.Id);
  }
  // mismo juego en varias carpetas
  const byGame = new Map();
  for (const it of items) {
    if (seen.has(it.Id)) continue;
    const tid = tidOf(it);
    if (!Number(it.TitleId) || /^FFFE07D1$/.test(tid)) continue;
    const k = `${tid}|${Number(it.DiscNum) || 0}`;
    if (!byGame.has(k)) byGame.set(k, []);
    byGame.get(k).push(it);
  }
  for (const list of byGame.values()) {
    if (list.length < 2) continue;
    const app = list.some((x) => isApp(x));
    const sig = (x) => `${(Number(x.MediaId) >>> 0)}|${x.BaseVersion}|${x.FileType}`;
    const sigs = new Map();
    for (const x of list) { if (!sigs.has(sig(x))) sigs.set(sig(x), []); sigs.get(sig(x)).push(x); }
    for (const same of sigs.values()) {
      if (same.length < 2) continue;
      const keep = best(same);
      out.push({ kind: app ? 'similar' : 'copy', app, titleId: tidOf(keep), name: keep.TitleName || '', fileType: keep.FileType, keep: keep.Id, drop: same.filter((x) => x !== keep).map((x) => x.Id), items: same.map((x) => ({ id: x.Id, path: norm(x), fileType: x.FileType })) });
    }
    if (sigs.size > 1) {
      const keep = best(list);
      if (!out.some((g) => g.items.some((i) => i.id === keep.Id) && g.kind === 'copy' && g.drop.length === list.length - 1)) {
        out.push({ kind: 'similar', app, titleId: tidOf(keep), name: keep.TitleName || '', keep: keep.Id, drop: [], items: list.map((x) => ({ id: x.Id, path: norm(x), fileType: x.FileType, mediaId: (Number(x.MediaId) >>> 0).toString(16).toUpperCase(), base: x.BaseVersion })) });
      }
    }
  }
  return out;
}

/** Un nombre de juego que no dice nada: vacio, la carpeta de tipo de contenido o un TitleID, "default"... */
function badTitleName(name, folder = '') {
  const n = String(name || '').trim();
  if (!n) return true;
  if (/^[0-9A-F]{8}$/i.test(n) || /^[0-9A-F]{16,42}$/i.test(n)) return true;
  if (/^(default|game|juego|xex|nueva carpeta|new folder|untitled|sin titulo)$/i.test(n)) return true;
  return false;
}

module.exports = { badTitleName, duplicates, gameInfo, titleUpdates, devices, ftpPathOf, layoutGuids, hexTid, intTid, GENRES, rows };
