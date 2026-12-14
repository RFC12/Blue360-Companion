'use strict';
/*
 * Lector de listados FTP tolerante.
 *
 * El servidor FTP de la Xbox 360 (Aurora/DashLaunch/XeXMenu) responde a LIST con un formato tipo Unix pero
 * con la fecha pegada con guiones:   dr--r--r--   1 root  root    0 2009-01-01-10:10 Hdd1
 * Los lectores habituales (incluido el de basic-ftp) no lo entienden y fallan o meten la fecha en el nombre,
 * y por eso no se podia entrar en las carpetas. Este lector acepta ese formato, el Unix normal y el de MS-DOS.
 */
const { FileInfo, FileType } = require('basic-ftp');

const DATE = [
  String.raw`\d{4}-\d{1,2}-\d{1,2}(?:[-T ]\d{1,2}:\d{2}(?::\d{2})?)?`, // 2009-01-01-10:10 (Xbox) o ISO
  String.raw`[A-Za-z]{3}\s+\d{1,2}\s+(?:\d{1,2}:\d{2}|\d{4})`, //       Jan 01 10:10 / Jan 01 2009
  String.raw`\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\s+\d{1,2}:\d{2}(?:\s?[AaPp][Mm])?`, // 01-01-09 10:10AM
].join('|');

const UNIX = new RegExp(String.raw`^([dlbcps\-])([rwxsStTl\-]{9})[+.@]?\s+.*?(\d+)\s+(${DATE})\s(.+)$`);
const DOS = /^(\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})\s+(\d{1,2}:\d{2}\s*(?:[AaPp][Mm])?)\s+(<DIR>|\d+)\s+(.+)$/;

/** Convierte una linea; null si no es una entrada (lineas "total 12", vacias, etc.). */
function parseLine(rawLine) {
  const line = rawLine.replace(/\r$/, '');
  if (!line.trim() || /^total\s+\d+/i.test(line)) return null;
  let m = UNIX.exec(line);
  if (m) {
    let name = m[5];
    const kind = m[1];
    if (kind === 'l') name = name.replace(/\s+->\s+.*$/, '');
    name = name.replace(/^\s+/, '');
    const f = new FileInfo(name);
    f.type = kind === 'd' ? FileType.Directory : kind === 'l' ? FileType.SymbolicLink : FileType.File;
    f.size = parseInt(m[3], 10);
    f.rawModifiedAt = m[4];
    f.permissions = undefined;
    return f;
  }
  m = DOS.exec(line);
  if (m) {
    const f = new FileInfo(m[4]);
    f.type = m[3] === '<DIR>' ? FileType.Directory : FileType.File;
    f.size = m[3] === '<DIR>' ? 0 : parseInt(m[3], 10);
    f.rawModifiedAt = `${m[1]} ${m[2]}`;
    return f;
  }
  return undefined; // linea con contenido que no se entiende
}

/** Lista completa. Lanza un error con una muestra del texto si nada se pudo leer. */
function parseList(text) {
  const lines = String(text).split(/\n/);
  const out = [];
  const unknown = [];
  for (const l of lines) {
    const r = parseLine(l);
    if (r === undefined) unknown.push(l.trim());
    else if (r && r.name !== '.' && r.name !== '..') out.push(r);
  }
  if (!out.length && unknown.length) {
    const err = new Error(`La consola respondio con un listado que la app no entiende: "${unknown.slice(0, 2).join(' | ').slice(0, 160)}"`);
    err.rawListing = text;
    throw err;
  }
  return out;
}

module.exports = { parseList, parseLine };
