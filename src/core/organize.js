'use strict';
/*
 * Ordenar los juegos de la consola: cada paquete (GOD, Arcade, demo...) a donde la consola y Aurora lo esperan,
 *   /<disco>/Content/0000000000000000/<TitleID>/<tipo>/<paquete> (+ <paquete>.data)
 * y las carpetas de juegos XEX con un nombre sin sentido ("00007000", un TitleID) con el nombre del juego.
 * Solo calcula los movimientos; los hace quien llama (FTP en la app, xbdm en las pruebas).
 */
const posix = require('node:path').posix;
const { fatxName } = require('./content');

const TYPE_OF_KIND = { god: '00007000', xbla: '000D0000', demo: '00080000', installed: '00004000', 'xbox-classic': '00005000' };
const CANON = /^\/[^/]+\/Content\/0000000000000000\/[0-9A-F]{8}\/[0-9A-F]{8}\/[^/]+$/i;
const badFolder = (n) => /^[0-9A-F]{8}$/i.test(n) || /^[0-9A-F]{16,42}$/i.test(n) || /^(default|game|juego|nueva carpeta|new folder)$/i.test(n);

/**
 * items: biblioteca ({ path, kind, titleId, name, officialName }). Devuelve [{ kind: 'package'|'folder', from, to,
 * data (carpeta .data o null), name, titleId }].
 */
function plan(items, { appRe = /\/(apps?|tools?|homebrew)\//i } = {}) {
  const moves = [];
  const taken = new Set(items.map((i) => String(i.path).toLowerCase()));
  for (const g of items) {
    const p = String(g.path || '');
    const parts = p.split('/');
    const drive = parts[1];
    if (!drive) continue;
    if (TYPE_OF_KIND[g.kind] && g.titleId && !/^(FFFE07D1|00000000)$/i.test(g.titleId)) {
      if (CANON.test(p)) continue;
      const file = parts[parts.length - 1];
      const parent = parts[parts.length - 2] || '';
      const type = /^[0-9A-F]{8}$/i.test(parent) && /0{3}$/.test(parent) ? parent.toUpperCase() : TYPE_OF_KIND[g.kind];
      const to = `/${drive}/Content/0000000000000000/${g.titleId.toUpperCase()}/${type}/${file}`;
      if (taken.has(to.toLowerCase())) continue; // ya hay uno igual alli (repetido)
      taken.add(to.toLowerCase());
      moves.push({ kind: 'package', from: p, to, data: `${p}.data`, name: g.officialName || g.name || file, titleId: g.titleId.toUpperCase() });
    } else if (g.kind === 'xex' && /\/default\.xex$/i.test(p) && !appRe.test(p)) {
      const folder = posix.dirname(p);
      const fname = posix.basename(folder);
      const good = g.officialName || (g.name && !badFolder(g.name) ? g.name : null);
      if (!badFolder(fname) || !good) continue;
      const to = `${posix.dirname(folder)}/${fatxName(good)}`;
      if (taken.has(`${to.toLowerCase()}/default.xex`)) continue;
      taken.add(`${to.toLowerCase()}/default.xex`);
      moves.push({ kind: 'folder', from: folder, to, data: null, name: good, titleId: g.titleId || null });
    }
  }
  return moves;
}

module.exports = { plan, CANON, TYPE_OF_KIND };
