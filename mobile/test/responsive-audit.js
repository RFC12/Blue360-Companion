'use strict';
/*
 * Auditoria de diseno adaptable. Se ejecuta dentro de android-shots.js con AUDIT=1 (ya conectada y con la
 * biblioteca escaneada):
 *   AUDIT=1 xvfb-run -a node mobile/test/android-shots.js <portadas> <salida>
 * Recorre cada pantalla en una matriz de tamanos (telefono, plegable, tableta, escritorio; vertical y horizontal),
 * con la densidad de cada uno, y busca defectos de verdad dentro de la pagina:
 *   - desplazamiento horizontal de la pagina (no de carruseles o listas que se desplazan a proposito)
 *   - elementos visibles que se salen de la pantalla
 *   - botones y controles con area tactil menor de 40 px (44 en los principales; 48 dp es lo ideal)
 *   - textos cortados sin puntos suspensivos
 *   - imagenes deformadas (proporcion distinta sin object-fit)
 *   - controles tapados por otro elemento (barra de abajo, avisos)
 * Deja capturas, informe.json e informe.html (navegable) en <salida>/auditoria. AUDIT_SIZES y AUDIT_VIEWS limitan.
 */
const fs = require('fs');
const path = require('path');

const SIZES = [
  ['telefono-compacto', 320, 568, 2], ['telefono-pequeno', 360, 640, 2], ['telefono', 360, 800, 3], ['telefono-moderno', 390, 844, 3],
  ['telefono-grande', 412, 915, 2.625], ['telefono-xl', 430, 932, 3], ['telefono-panoramico', 384, 896, 2.8125], ['plegable', 673, 841, 2.5],
  ['tableta-pequena', 600, 960, 2], ['tableta', 768, 1024, 2], ['tableta-android', 800, 1280, 2], ['tableta-grande', 900, 1440, 2],
  ['tableta-xl', 1024, 1366, 2], ['escritorio', 1366, 768, 1], ['fullhd', 1920, 1080, 1], ['qhd', 2560, 1440, 1],
  // horizontal
  ['telefono-h', 844, 390, 3], ['telefono-pequeno-h', 640, 360, 2], ['plegable-h', 841, 673, 2.5], ['tableta-h', 1280, 800, 2],
];

/** Pantallas: [nombre, como llegar]. */
function views(consoleTabs) {
  const v = [
    ['inicio', 'App.go("home")'], ['juegos', 'App.go("games")'], ['ficha', 'App.go("games"); await new Promise(r=>setTimeout(r,700)); document.querySelector(".shelf .game")?.click()'],
    ['fps', 'App.go("perf")'], ['archivos', 'App.go("files")'], ['instalar', 'App.go("install")'],
    ['tienda', 'App.go("store")'], ['ajustes', 'App.go("settings")'], ['blue360', 'App.go("blue360")'],
    ['energia', 'App.go("home"); await new Promise(r=>setTimeout(r,500)); App.powerSheet && App.powerSheet()'],
    ['buscador', 'App.go("home"); await new Promise(r=>setTimeout(r,500)); App.openPalette && App.openPalette()'],
    ['mas', 'App.go("home"); await new Promise(r=>setTimeout(r,500)); App.moreSheet()'],
  ];
  for (const [k] of consoleTabs) v.push([`consola-${k}`, `App.go("consola", "${k}")`]);
  return v;
}

/** Revision dentro de la pagina. Devuelve una lista de defectos. */
function inspect() {
  const vw = window.innerWidth, vh = window.innerHeight;
  const out = [];
  const csCache = new Map();
  const getComputedStyle = (el) => { let c = csCache.get(el); if (!c) { c = window.getComputedStyle(el); csCache.set(el, c); } return c; };
  const hsCache = new Map();
  const name = (el) => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += '#' + el.id;
    const c = [...el.classList].slice(0, 3).join('.');
    if (c) s += '.' + c;
    const txt = (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return txt ? `${s} «${txt}»` : s;
  };
  const visible = (el) => {
    if (!el.isConnected) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  // dentro de algo que se desplaza en horizontal a proposito (carrusel, pestanas, tablas anchas)
  const inHScroll = (el) => {
    const p0 = el.parentElement;
    if (!p0) return null;
    if (hsCache.has(p0)) return hsCache.get(p0);
    const res = inHScroll0(p0);
    hsCache.set(p0, res);
    return res;
  };
  const inHScroll0 = (p) => {
    for (; p && p !== document.body; p = p.parentElement) {
      if (hsCache.has(p)) return hsCache.get(p);
      if (p.id === 'view' || p.id === 'shell') return null; // la pagina: lo que la ensancha es un defecto
      const cs = getComputedStyle(p);
      if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && p.scrollWidth > p.clientWidth + 1) return p;
      if (cs.overflowX === 'hidden' || cs.overflowX === 'clip') { const pr = p.getBoundingClientRect(); if (pr.right <= vw + 1 && pr.left >= -1) return p; }
    }
    return null;
  };
  const decorative = (el) => el.closest('[aria-hidden="true"], .piv-glow, .cf-stage, .coverflow, .spot-bg, .toast, svg, canvas');
  // 1) la pagina entera se desplaza en horizontal
  const se = document.scrollingElement || document.documentElement;
  if (se.scrollWidth > vw + 1) out.push({ type: 'page-hscroll', msg: `la pagina mide ${se.scrollWidth}px de ancho en ${vw}px` });
  const view = document.querySelector('#view');
  if (view && view.scrollWidth > view.clientWidth + 2 && getComputedStyle(view).overflowX !== 'hidden') out.push({ type: 'page-hscroll', msg: `#view se desplaza en horizontal (${view.scrollWidth} > ${view.clientWidth})` });
  // con una ventana abierta solo cuenta lo de dentro (lo de detras esta tapado a proposito)
  const dlg = [...document.querySelectorAll('dialog[open]')].pop();
  const all = [...(dlg || document.body).querySelectorAll('*')].filter((el) => !el.closest('[hidden]') && visible(el));
  // 2) elementos fuera de pantalla
  const seen = new Set();
  for (const el of all) {
    if (decorative(el) || inHScroll(el)) continue;
    const r = el.getBoundingClientRect();
    const vr = view ? view.getBoundingClientRect() : { left: 0, right: vw };
    const inView = view && view.contains(el);
    if (r.right > (inView ? vr.right : vw) + 2 || r.left < (inView ? vr.left : 0) - 2) {
      if ([...seen].some((s) => s.contains(el))) continue;
      seen.add(el);
      out.push({ type: 'offscreen', msg: `${name(el)} va de ${Math.round(r.left)} a ${Math.round(r.right)} (pantalla ${vw})`, rect: [r.left, r.top, r.width, r.height] });
    }
  }
  // 3) areas tactiles
  const interactive = all.filter((el) => el.matches('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], [onclick], label.check'));
  for (const el of interactive) {
    if (decorative(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.bottom < 0 || r.top > vh) continue; // solo lo que se ve
    if (el.matches('input[type=checkbox], input[type=radio]') && el.closest('label')) continue; // cuenta la etiqueta
    const min = Math.min(r.width, r.height);
    if (min < 40 && vw < 1200) out.push({ type: 'touch', msg: `${name(el)}: ${Math.round(r.width)}x${Math.round(r.height)}px`, rect: [r.left, r.top, r.width, r.height], severe: min < 32 });
  }
  // 4) textos cortados sin ...
  for (const el of all) {
    if (!el.childNodes.length || el.children.length > 1) continue;
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const cs = getComputedStyle(el);
    if (cs.overflowX !== 'hidden' && cs.overflow !== 'hidden') continue;
    if (cs.textOverflow === 'ellipsis' || cs.webkitLineClamp !== 'none' && cs.webkitLineClamp) continue;
    if (el.scrollWidth > el.clientWidth + 2 || el.scrollHeight > el.clientHeight + 4) out.push({ type: 'clip', msg: `${name(el)} cortado (${el.scrollWidth}x${el.scrollHeight} en ${el.clientWidth}x${el.clientHeight})` });
  }
  // 5) imagenes deformadas
  const in3d = (el) => { for (let p = el; p && p !== document.body; p = p.parentElement) if (/matrix3d/.test(getComputedStyle(p).transform) || getComputedStyle(p).perspective !== 'none') return true; return false; };
  for (const img of all.filter((e) => e.tagName === 'IMG' && e.naturalWidth)) {
    if (in3d(img)) continue; // caratulas del carrusel en perspectiva
    const cs = getComputedStyle(img);
    if (cs.objectFit !== 'fill') continue;
    const r = img.getBoundingClientRect();
    const a = img.naturalWidth / img.naturalHeight, b = r.width / r.height;
    if (Math.abs(a - b) / a > 0.06) out.push({ type: 'distort', msg: `${name(img)} ${img.naturalWidth}x${img.naturalHeight} mostrada a ${Math.round(r.width)}x${Math.round(r.height)}` });
  }
  // 6) controles tapados (se mira el centro)
  for (const el of interactive) {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (x < 0 || y < 0 || x > vw || y > vh) continue;
    const top = document.elementFromPoint(x, y);
    if (top && top !== el && !el.contains(top) && !top.contains(el) && !top.closest('.toast')) {
      const cs = getComputedStyle(top.closest('nav, header, aside, .dock, .pivot, .sheet, dialog') || top);
      if (cs.position === 'fixed' || cs.position === 'sticky') out.push({ type: 'covered', msg: `${name(el)} tapado por ${name(top)}` });
    }
  }
  return { vw, vh, dpr: window.devicePixelRatio, issues: out };
}

module.exports = async function audit({ page, outDir, errors, sleep }) {
  const dir = path.join(outDir, 'auditoria');
  fs.mkdirSync(dir, { recursive: true });
  const cdp = await page.context().newCDPSession(page);
  const tabs = await page.evaluate(() => (App.consoleTabs || []).map((x) => [x[0]]));
  const wantSizes = process.env.AUDIT_SIZES ? process.env.AUDIT_SIZES.split(',') : null;
  const wantViews = process.env.AUDIT_VIEWS ? process.env.AUDIT_VIEWS.split(',') : null;
  const report = [];
  const jsErrors = [];
  page.on('pageerror', (e) => jsErrors.push(String(e)));
  // sin el aviso de actualizacion de prueba encima
  await page.evaluate(() => { App.state.updateShown = true; document.querySelectorAll('dialog[open]').forEach((d) => d.close()); }).catch(() => {});
  for (const [sname, w, hgt, dpr] of SIZES) {
    if (wantSizes && !wantSizes.includes(sname)) continue;
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: hgt, deviceScaleFactor: dpr, mobile: w < 1200, screenOrientation: w > hgt ? { type: 'landscapePrimary', angle: 90 } : { type: 'portraitPrimary', angle: 0 } });
    await sleep(400);
    for (const [vname, js] of views(tabs)) {
      if (wantViews && !wantViews.some((x) => vname.startsWith(x))) continue;
      const before = jsErrors.length;
      await page.evaluate(() => { document.querySelectorAll('dialog[open]').forEach((d) => d.close()); document.querySelectorAll('.sheet-veil, .palette-veil').forEach((d) => d.remove && d.click()); }).catch(() => {});
      await page.evaluate(`(async () => { ${js}; })()`).catch((e) => jsErrors.push(`${vname}: ${e.message}`));
      await sleep(vname.startsWith('consola') || vname === 'ficha' ? 1200 : 700);
      await page.evaluate(() => { const u = document.querySelector('.update-sheet'); const d = u && u.closest('dialog'); if (d) d.close(); }).catch(() => {});
      const r = await page.evaluate(inspect).catch((e) => ({ issues: [{ type: 'error', msg: e.message }] }));
      const file = `${sname}__${vname}.jpg`;
      await page.screenshot({ path: path.join(dir, file), type: 'jpeg', quality: 70, scale: 'css' });
      report.push({ size: sname, w, h: hgt, dpr, view: vname, file, ...r, jsErrors: jsErrors.slice(before) });
      await page.keyboard.press('Escape').catch(() => {});
    }
  }
  await cdp.send('Emulation.clearDeviceMetricsOverride');
  fs.writeFileSync(path.join(dir, 'informe.json'), JSON.stringify(report, null, 1));
  // resumen
  const count = {};
  for (const r of report) for (const i of r.issues) count[i.type] = (count[i.type] || 0) + 1;
  const bad = report.filter((r) => r.issues.some((i) => i.type !== 'touch' || i.severe) || r.jsErrors.length);
  console.log('auditoria:', report.length, 'pantallas;', JSON.stringify(count), ';', bad.length, 'con defectos');
  fs.writeFileSync(path.join(dir, 'informe.html'), html(report, count));
  if (process.env.AUDIT_STRICT && bad.length) errors.push(`auditoria: ${bad.length} pantallas con defectos`);
};

function html(report, count) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const sizes = [...new Set(report.map((r) => r.size))];
  const viewsL = [...new Set(report.map((r) => r.view))];
  const cell = (r) => {
    if (!r) return '<td></td>';
    const n = r.issues.filter((i) => i.type !== 'touch' || i.severe).length + r.jsErrors.length;
    const t = r.issues.filter((i) => i.type === 'touch' && !i.severe).length;
    return `<td class="${n ? 'bad' : t ? 'meh' : 'ok'}"><a href="#${esc(r.file)}"><img loading="lazy" src="${esc(r.file)}"></a><span>${n} defectos · ${t} toques chicos</span></td>`;
  };
  const rows = viewsL.map((v) => `<tr><th>${esc(v)}</th>${sizes.map((s) => cell(report.find((r) => r.size === s && r.view === v))).join('')}</tr>`).join('');
  const details = report.map((r) => `<section id="${esc(r.file)}"><h3>${esc(r.view)} · ${esc(r.size)} (${r.w}×${r.h} @${r.dpr}x)</h3><img src="${esc(r.file)}"><ul>${[...r.jsErrors.map((e) => `<li class="bad">JS: ${esc(e)}</li>`), ...r.issues.map((i) => `<li class="${i.type === 'touch' && !i.severe ? 'meh' : 'bad'}">${esc(i.type)}: ${esc(i.msg)}</li>`)].join('') || '<li class="ok">Sin defectos</li>'}</ul></section>`).join('');
  return `<!DOCTYPE html><html lang="es"><meta charset="utf-8"><title>Auditoría de diseño · 360 Companion</title><style>
body{font:14px system-ui;background:#0e1410;color:#e6efe6;margin:0;padding:20px}table{border-collapse:collapse}th{position:sticky;left:0;background:#0e1410;text-align:left;padding:4px 8px;font-weight:600}
td{padding:4px;vertical-align:top;border:1px solid #223}td img{height:120px;display:block}td span{font-size:11px}td.bad{background:#3a1616}td.meh{background:#2e2a12}td.ok{background:#12301a}
section{margin:30px 0;border-top:1px solid #333;padding-top:10px}section img{max-height:640px;max-width:100%}li.bad{color:#ff8a8a}li.meh{color:#e6c86e}li.ok{color:#7ee08a}.wrap{overflow:auto}</style>
<h1>Auditoría de diseño adaptable</h1><p>${report.length} capturas. Defectos por tipo: ${esc(JSON.stringify(count))}</p><div class="wrap"><table><tr><th></th>${sizes.map((s) => `<th>${esc(s)}</th>`).join('')}</tr>${rows}</table></div>${details}</html>`;
}
