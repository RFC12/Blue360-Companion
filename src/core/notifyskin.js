'use strict';
/*
 * Plugins de DashLaunch que cambian el diseno de los avisos de la Xbox 360 ("notify skins").
 *
 * Por dentro son un .xex (cifrado con la clave de desarrollo) con un paquete XUIZ que sustituye la escena del aviso
 * de la consola: c8b8df7d57.xur (la escena: formas y colores), las imagenes (fondo "Blade_grey.png", logo
 * "xenonLogo.png"/"popuplogo.png"/"icon.png") y el sonido (NotifyPopup.xma o un .wav). Para la vista previa se sacan:
 * las imagenes tal cual, la paleta de colores de la escena (seccion COLR del .xur) y si trae sonido propio.
 */
const xi = require('./xeximage');

/** Entradas del XUIZ: [{ name, size, data }]. */
function readXuiz(z) {
  const hsz = z.readUInt32BE(16);
  const n = z.readUInt16BE(20);
  if (hsz > z.length || n > 4096) throw new Error('XUIZ danado');
  let o = 22;
  const list = [];
  for (let i = 0; i < n; i++) {
    const size = z.readUInt32BE(o); const off = z.readUInt32BE(o + 4); const ln = z[o + 8];
    list.push({ name: z.toString('latin1', o + 9, o + 9 + ln), size, off });
    o += 9 + ln;
  }
  return list.map((e) => ({ name: e.name, size: e.size, data: z.subarray(o + e.off, o + e.off + e.size) }));
}

/** Colores de una escena .xur (seccion COLR): ARGB. */
function xurColors(xur) {
  const i = xur.indexOf('COLR');
  if (i < 0 || i + 12 > xur.length) return [];
  const off = xur.readUInt32BE(i + 4); const size = xur.readUInt32BE(i + 8);
  if (off + size > xur.length) return [];
  const out = [];
  for (let j = off; j + 4 <= off + size; j += 4) out.push(xur.readUInt32BE(j) >>> 0);
  return out;
}

/** Colores de la escena en el rango de video (16-235) a RGB normal. */
const expand = (v) => Math.max(0, Math.min(255, Math.round(((v - 15) * 255) / (235 - 15))));
const toHex = (argb) => `#${[16, 8, 0].map((s) => expand((argb >>> s) & 0xff).toString(16).padStart(2, '0')).join('')}`;
function sat(argb) { const r = expand((argb >>> 16) & 255); const g = expand((argb >>> 8) & 255); const b = expand(argb & 255); const mx = Math.max(r, g, b); const mn = Math.min(r, g, b); return mx ? (mx - mn) / mx : 0; }

/** Lo que trae un plugin de avisos (para la vista previa). null si no es un plugin de avisos reconocible. */
function inspect(buf) {
  const { header, image } = xi.loadImage(buf);
  const pdb = (image.toString('latin1').match(/[A-Za-z]:\\[^\0]{3,200}?\.pdb/) || [null])[0];
  const author = pdb ? ((pdb.match(/Users\\([^\\]+)/) || [])[1] || null) : null;
  const s = image.indexOf('XUIZ');
  const res = { titleId: header.titleId, size: buf.length, author, scene: false, images: {}, colors: [], accent: null, sound: null };
  if (s < 0) return res; // sin paquete propio: cambia los avisos por codigo (no se puede previsualizar)
  const files = readXuiz(image.subarray(s));
  const get = (re) => files.find((f) => re.test(f.name));
  const xur = get(/^c8b8df7d57\.xur$/i);
  res.scene = !!xur;
  if (xur) {
    const cols = xurColors(xur.data);
    // colores opacos o casi y con color (no grises): el principal es el mas saturado de los primeros
    // el gris azulado #4b6385 es el de la escena de serie: no cuenta
    const bright = (c) => Math.max(expand((c >>> 16) & 255), expand((c >>> 8) & 255), expand(c & 255)) > 90;
    const vivid = cols.filter((c) => sat(c) > 0.45 && bright(c) && toHex(c) !== '#4b6385');
    // tono dominante (en grupos de 30 grados, contando repeticiones) y, dentro, el color mas intenso
    const hue = (c) => { const r = expand((c >>> 16) & 255) / 255; const g = expand((c >>> 8) & 255) / 255; const b = expand(c & 255) / 255; const mx = Math.max(r, g, b); const d = mx - Math.min(r, g, b); if (!d) return 0; const hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return (hh * 60 + 360) % 360; };
    const buckets = new Map();
    for (const c of vivid) { const k = Math.round(hue(c) / 30) % 12; buckets.set(k, (buckets.get(k) || 0) + 1); }
    const topK = [...buckets.entries()].sort((a, b) => b[1] - a[1])[0];
    const inTop = topK ? vivid.filter((c) => Math.round(hue(c) / 30) % 12 === topK[0]).sort((a, b) => sat(b) - sat(a) || (b >>> 24) - (a >>> 24)) : [];
    const uniq = [...new Set([...inTop, ...vivid].map(toHex))];
    res.colors = uniq.slice(0, 6);
    res.accent = inTop.length ? toHex(inTop[0]) : null;
  }
  const png = (f) => (f && f.data.readUInt32BE(0) === 0x89504e47 ? f.data.toString('base64') : null);
  const bg = get(/^Blade_grey\.png$/i);
  if (bg && bg.size > 1000) res.images.background = png(bg); // los de serie pesan ~600 bytes (gris liso)
  const logo = get(/^popuplogo\.png$/i) || get(/^xenonLogo\.png$/i);
  if (logo && logo.size > 1200) res.images.logo = png(logo);
  const icon = get(/^icon\.png$/i);
  if (icon) res.images.icon = png(icon);
  const wav = get(/\.wav$/i);
  const xma = get(/^NotifyPopup\.xma$/i);
  if (wav) res.sound = { kind: 'wav', data: wav.data.toString('base64') };
  else if (xma && xma.size > 20000) res.sound = { kind: 'xma' }; // sonido propio, pero en XMA (formato de la consola)
  return res;
}

module.exports = { inspect, readXuiz, xurColors, toHex };
