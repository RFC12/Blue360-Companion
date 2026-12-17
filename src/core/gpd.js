'use strict';
/*
 * Archivos GPD (formato XDBF) de un perfil de Xbox 360: uno por juego (<TitleID>.gpd) con sus logros,
 * imagenes y ajustes. Estructura segun Velocity (XboxInternals/Gpd): cabecera de 0x18 bytes, tabla de
 * entradas de 0x12 bytes, tabla de huecos libres de 8 bytes y luego los datos. Todo en big-endian.
 */

const NS = { achievement: 1, image: 2, setting: 3, title: 4, string: 5 };
const UNLOCKED = 0x20000;
const UNLOCKED_ONLINE = 0x10000;

function wstr(buf, at) {
  let s = '';
  let i = at;
  for (; i + 1 < buf.length; i += 2) {
    const c = buf.readUInt16BE(i);
    if (c === 0) { i += 2; break; }
    s += String.fromCharCode(c);
  }
  return { s, end: i };
}

/** FILETIME (100 ns desde 1601) -> Date, o null. */
function filetime(hi, lo) {
  if (!hi && !lo) return null;
  const ms = (hi * 4294967296 + lo) / 10000 - 11644473600000;
  return ms > 0 ? new Date(ms) : null;
}

function parseGpd(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 0x18 || buf.readUInt32BE(0) !== 0x58444246) throw new Error('No es un GPD (XDBF)');
  const tableLen = buf.readUInt32BE(8);
  const count = buf.readUInt32BE(12);
  const freeLen = buf.readUInt32BE(16);
  const dataStart = 0x18 + tableLen * 0x12 + freeLen * 8;
  const achievements = [];
  const images = new Map();
  let titleName = null;
  for (let i = 0; i < Math.min(count, tableLen); i++) {
    const o = 0x18 + i * 0x12;
    const ns = buf.readUInt16BE(o);
    const idHi = buf.readUInt32BE(o + 2);
    const id = buf.readUInt32BE(o + 6);
    const at = dataStart + buf.readUInt32BE(o + 10);
    const len = buf.readUInt32BE(o + 14);
    if (at + len > buf.length || len === 0) continue;
    if (idHi !== 0) continue; // entradas de sincronizacion (0x100000000, 0x200000000)
    if (ns === NS.achievement && len >= 0x1c) {
      const flags = buf.readUInt32BE(at + 0x10);
      const name = wstr(buf, at + 0x1c);
      const unlockedDesc = wstr(buf, name.end);
      const lockedDesc = wstr(buf, unlockedDesc.end);
      achievements.push({
        id: buf.readUInt32BE(at + 4),
        imageId: buf.readUInt32BE(at + 8),
        gamerscore: buf.readInt32BE(at + 12),
        flags,
        unlocked: !!(flags & (UNLOCKED | UNLOCKED_ONLINE)),
        online: !!(flags & UNLOCKED_ONLINE),
        unlockedAt: filetime(buf.readUInt32BE(at + 0x14), buf.readUInt32BE(at + 0x18)),
        name: name.s,
        description: unlockedDesc.s,
        lockedDescription: lockedDesc.s,
      });
    } else if (ns === NS.image) {
      images.set(id, buf.subarray(at, at + len));
    } else if (ns === NS.string && id === 0x8000) {
      titleName = wstr(buf, at).s || titleName;
    }
  }
  achievements.sort((a, b) => a.id - b.id);
  const unlocked = achievements.filter((a) => a.unlocked);
  return {
    titleName,
    achievements,
    images,
    total: achievements.length,
    unlockedCount: unlocked.length,
    gamerscore: unlocked.reduce((n, a) => n + Math.max(0, a.gamerscore), 0),
    gamerscoreTotal: achievements.reduce((n, a) => n + Math.max(0, a.gamerscore), 0),
  };
}

/**
 * Juegos jugados del GPD del panel (FFFE07D1.gpd del perfil): entradas del espacio "title".
 * Formato (Free60 / Velocity): TitleID, logros totales, conseguidos, gamerscore total, conseguido, ..., ultima vez
 * jugado (FILETIME en 0x20) y nombre (UTF-16BE en 0x28).
 */
function parseTitles(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 0x18 || buf.readUInt32BE(0) !== 0x58444246) throw new Error('No es un GPD (XDBF)');
  const tableLen = buf.readUInt32BE(8);
  const count = buf.readUInt32BE(12);
  const freeLen = buf.readUInt32BE(16);
  const dataStart = 0x18 + tableLen * 0x12 + freeLen * 8;
  const out = [];
  for (let i = 0; i < Math.min(count, tableLen); i++) {
    const o = 0x18 + i * 0x12;
    if (buf.readUInt16BE(o) !== NS.title || buf.readUInt32BE(o + 2) !== 0) continue;
    const at = dataStart + buf.readUInt32BE(o + 10);
    const len = buf.readUInt32BE(o + 14);
    if (len < 0x2a || at + len > buf.length) continue;
    const name = wstr(buf, at + 0x28).s;
    out.push({
      titleId: buf.readUInt32BE(at).toString(16).toUpperCase().padStart(8, '0'),
      total: buf.readUInt32BE(at + 4), unlocked: buf.readUInt32BE(at + 8),
      gamerscoreTotal: buf.readUInt32BE(at + 12), gamerscore: buf.readUInt32BE(at + 16),
      lastPlayed: filetime(buf.readUInt32BE(at + 0x20), buf.readUInt32BE(at + 0x24)),
      name,
    });
  }
  out.sort((a, b) => (b.lastPlayed ? b.lastPlayed.getTime() : 0) - (a.lastPlayed ? a.lastPlayed.getTime() : 0));
  return out;
}

/** PNG o JPEG de una imagen del GPD como data URI (o null). */
function imageUri(img) {
  if (!img || img.length < 8) return null;
  if (img.readUInt32BE(0) === 0x89504e47) return `data:image/png;base64,${img.toString('base64')}`;
  if (img[0] === 0xff && img[1] === 0xd8) return `data:image/jpeg;base64,${img.toString('base64')}`;
  return null;
}

module.exports = { parseGpd, parseTitles, imageUri, NS, UNLOCKED, UNLOCKED_ONLINE };
