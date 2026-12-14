'use strict';
/*
 * Cabecera de paquetes STFS/SVOD de la Xbox 360 (CON, LIVE, PIRS), segun la documentacion publica de Free60.
 * Sirve para juegos GOD, Arcade, Title Updates, DLC, temas e imagenes de jugador: dice el TitleID, el tipo de
 * contenido (que decide la carpeta de destino), el nombre y la miniatura PNG incrustada.
 */

const MAGICS = ['CON ', 'LIVE', 'PIRS'];

const CONTENT_TYPES = {
  0x00000001: { key: 'save', name: 'Partida guardada' },
  0x00000002: { key: 'dlc', name: 'Contenido descargable (DLC)' },
  0x00002000: { key: 'xbla-old', name: 'Juego Arcade' },
  0x00004000: { key: 'installed', name: 'Juego instalado desde el disco' },
  0x00005000: { key: 'xbox-classic', name: 'Juego de Xbox original' },
  0x00007000: { key: 'god', name: 'Juego GOD (Games on Demand)' },
  0x00009000: { key: 'avatar', name: 'Objeto de avatar' },
  0x00010000: { key: 'profile', name: 'Perfil' },
  0x00020000: { key: 'gamerpic', name: 'Imagen de jugador' },
  0x00030000: { key: 'theme', name: 'Tema del panel' },
  0x00080000: { key: 'demo', name: 'Demo' },
  0x00090000: { key: 'video', name: 'Vídeo' },
  0x000B0000: { key: 'tu', name: 'Actualización del juego (Title Update)' },
  0x000D0000: { key: 'xbla', name: 'Juego Arcade (XBLA)' },
  0x000F0000: { key: 'license', name: 'Licencia' },
};

/** Bytes necesarios para leer todo lo que usamos, miniaturas incluidas. */
const HEADER_BYTES = 0x971a;

function utf16be(buf, start, max) {
  const end = Math.min(buf.length, start + max);
  let out = '';
  for (let i = start; i + 1 < end; i += 2) {
    const c = buf.readUInt16BE(i);
    if (c === 0) break;
    out += String.fromCharCode(c);
  }
  return out.trim();
}

function png(buf, start, size, max) {
  if (!size || size > max || start + size > buf.length) return null;
  const img = buf.subarray(start, start + size);
  return img.length > 8 && img.readUInt32BE(0) === 0x89504e47 ? Buffer.from(img) : null;
}

function isStfs(buf) {
  return Buffer.isBuffer(buf) && buf.length >= 4 && MAGICS.includes(buf.toString('latin1', 0, 4));
}

function parseStfs(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 0x412) throw new Error('Archivo demasiado corto para ser un paquete de Xbox 360');
  const magic = buf.toString('latin1', 0, 4);
  if (!MAGICS.includes(magic)) throw new Error('No es un paquete STFS de Xbox 360 (CON, LIVE o PIRS)');
  const contentType = buf.readUInt32BE(0x344);
  const metaVersion = buf.readUInt32BE(0x348);
  const titleId = buf.readUInt32BE(0x360);
  const type = CONTENT_TYPES[contentType] || { key: 'other', name: `Contenido 0x${contentType.toString(16).toUpperCase().padStart(8, '0')}` };
  const thumbMax = metaVersion === 2 ? 0x3d00 : 0x4000;
  const titleThumbOff = metaVersion === 2 ? 0x541a : 0x571a;
  const thumbSize = buf.length >= 0x171a ? buf.readUInt32BE(0x1712) : 0;
  const titleThumbSize = buf.length >= 0x171a ? buf.readUInt32BE(0x1716) : 0;
  return {
    magic: magic.trim(),
    contentType,
    contentTypeHex: contentType.toString(16).toUpperCase().padStart(8, '0'),
    type: type.key,
    typeName: type.name,
    titleId,
    titleIdHex: titleId.toString(16).toUpperCase().padStart(8, '0'),
    mediaId: buf.readUInt32BE(0x354),
    version: buf.readUInt32BE(0x358),
    isSvod: buf.length > 0x3ad ? buf.readUInt32BE(0x3a9) === 1 : false,
    dataFiles: buf.length > 0x3a1 ? buf.readUInt32BE(0x39d) : 0,
    displayName: utf16be(buf, 0x411, 0x80),
    description: buf.length > 0xd91 ? utf16be(buf, 0xd11, 0x80) : '',
    publisher: buf.length > 0x1691 ? utf16be(buf, 0x1611, 0x80) : '',
    titleName: buf.length > 0x1711 ? utf16be(buf, 0x1691, 0x80) : '',
    thumbnail: png(buf, 0x171a, thumbSize, thumbMax),
    titleThumbnail: png(buf, titleThumbOff, titleThumbSize, thumbMax),
  };
}

/** Ruta de destino estandar: <unidad>/Content/0000000000000000/<TitleID>/<Tipo>/<archivo>. */
function contentPath(drive, info, fileName) {
  return `/${drive}/Content/0000000000000000/${info.titleIdHex}/${info.contentTypeHex}/${fileName}`;
}

module.exports = { parseStfs, isStfs, contentPath, CONTENT_TYPES, HEADER_BYTES };
