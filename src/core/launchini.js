'use strict';
/*
 * launch.ini de DashLaunch: lectura, plugins y cambios seguros.
 *
 * La regla de instalacion es la misma que usa el Manager de Blue360 (manager/installer.c, ini_patch):
 *  - si ya hay una linea activa con bt360.xex, no se anade otra;
 *  - las lineas de UsbdSecPatch y hiddriver360 se comentan (Blue360 ya los integra; cargarlos dos veces congela USB);
 *  - la linea nueva ocupa la primera ranura libre (plugin1..plugin5), reutilizando una "pluginN =" vacia;
 *  - si no hay [Plugins], se crea al final; se respetan los saltos de linea del archivo (CRLF o LF).
 */

const MAX_SLOT = 5;
const CONFLICTS = [/usbdsecpatch/i, /hiddriver360/i];

function splitLines(text) {
  const out = [];
  const re = /([^\r\n]*)(\r\n|\n|\r|$)/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (m[0] === '') break;
    out.push({ text: m[1], eol: m[2] });
  }
  return out;
}

function sectionOf(line) {
  const m = /^\s*\[([^\]]+)\]\s*$/.exec(line);
  return m ? m[1].trim().toLowerCase() : null;
}

/** "pluginN = valor" activo (no comentado). Devuelve {slot, value} o null. */
function pluginLine(line) {
  const m = /^\s*plugin(\d+)\s*=\s*(.*?)\s*$/i.exec(line);
  if (!m) return null;
  return { slot: parseInt(m[1], 10), value: m[2] };
}

function isOurs(value) {
  return /(^|[\\/:])bt360\.xex$/i.test(value);
}

function isConflict(value) {
  return CONFLICTS.some((re) => re.test(value));
}

/** Lista de plugins en [Plugins]: activos y comentados (";" o "#"). */
function listPlugins(text) {
  const plugins = [];
  let inPlugins = false;
  splitLines(text).forEach((l, index) => {
    const sec = sectionOf(l.text);
    if (sec !== null) { inPlugins = sec === 'plugins'; return; }
    if (!inPlugins) return;
    const commented = /^\s*[;#]/.test(l.text);
    const p = pluginLine(commented ? l.text.replace(/^\s*[;#]+\s*/, '') : l.text);
    if (!p || p.value === '') return;
    plugins.push({
      line: index,
      slot: p.slot,
      path: p.value,
      enabled: !commented,
      isBlue360: isOurs(p.value),
      isConflict: isConflict(p.value),
    });
  });
  return plugins;
}

/** Convierte una ruta de launch.ini (Hdd:\x.xex, Usb:\y.xex, Hdd1:\...) a la ruta FTP de Aurora (/Hdd1/x.xex). */
function toFtpPath(iniPath) {
  const m = /^([A-Za-z]+)(\d*):[\\/]*(.*)$/.exec(iniPath.trim());
  if (!m) return null;
  const dev = m[1].toLowerCase();
  const num = m[2];
  const rest = m[3].replace(/\\/g, '/');
  let root;
  if (dev === 'hdd') root = 'Hdd1';
  else if (dev === 'usb' || dev === 'usbmass') root = `Usb${num || '0'}`;
  else if (dev === 'flash') return null; // la NAND no se toca nunca
  else root = dev.charAt(0).toUpperCase() + dev.slice(1) + num;
  return `/${root}/${rest}`;
}

/**
 * Anade Blue360 (plugin = Hdd:\bt360.xex) y comenta los plugins que chocan.
 * Devuelve { text, changed, slot, disabled } o lanza Error si no hay ranura libre.
 */
function patchForBlue360(text, pluginIniPath = 'Hdd:\\bt360.xex') {
  const lines = splitLines(text);
  const eol = (lines.find((l) => l.eol) || { eol: '\r\n' }).eol || '\r\n';
  let inPlugins = false;
  let hasPlugins = false;
  let hasOurs = false;
  const used = new Set();
  const emptySlots = new Set();

  for (const l of lines) {
    const sec = sectionOf(l.text);
    if (sec !== null) { inPlugins = sec === 'plugins'; hasPlugins = hasPlugins || inPlugins; continue; }
    if (!inPlugins) continue;
    const p = pluginLine(l.text);
    if (!p || p.slot < 1 || p.slot > MAX_SLOT) continue;
    if (p.value === '') emptySlots.add(p.slot);
    else if (isOurs(p.value)) hasOurs = true;
    else if (!isConflict(p.value)) used.add(p.slot);
  }

  let slot = 0;
  if (!hasOurs) {
    for (let i = 1; i <= MAX_SLOT; i++) if (!used.has(i)) { slot = i; break; }
    if (slot === 0) throw new Error('launch.ini no tiene ranuras libres (plugin1 a plugin5 ocupados)');
  }
  const newLine = `plugin${slot} = ${pluginIniPath}`;

  const out = [];
  let disabled = 0;
  let inserted = hasOurs;
  inPlugins = false;
  for (const l of lines) {
    const sec = sectionOf(l.text);
    if (sec !== null) {
      inPlugins = sec === 'plugins';
      out.push(l.text + (l.eol || eol));
      continue;
    }
    if (inPlugins) {
      const p = pluginLine(l.text);
      if (p && p.value !== '' && isConflict(p.value)) {
        if (!inserted && p.slot === slot && !emptySlots.has(slot)) {
          out.push(newLine + eol);
          inserted = true;
        }
        out.push('; ' + l.text.trim() + (l.eol || eol));
        disabled++;
        continue;
      }
      if (p && p.value === '' && !inserted && p.slot === slot) {
        out.push(newLine + (l.eol || eol));
        inserted = true;
        continue;
      }
    }
    out.push(l.text + (l.eol || eol));
  }
  let result = out.join('');
  if (!inserted) {
    if (hasPlugins) {
      // justo despues de la cabecera [Plugins]
      result = result.replace(/(^|\r\n|\n|\r)(\s*\[plugins\]\s*)(\r\n|\n|\r|$)/i, (all, pre, head, e) => `${pre}${head}${e || eol}${newLine}${eol}`);
    } else {
      if (result.length && !/(\r\n|\n|\r)$/.test(result)) result += eol;
      result += `[Plugins]${eol}${newLine}${eol}`;
    }
  }
  return { text: result, changed: result !== text, slot: hasOurs ? 0 : slot, disabled };
}

/** Activa o desactiva (comenta) la linea de un plugin por su numero de linea en el archivo. */
function setPluginEnabled(text, lineIndex, enabled) {
  const lines = splitLines(text);
  const l = lines[lineIndex];
  if (!l) throw new Error('Linea fuera del archivo');
  const commented = /^\s*[;#]/.test(l.text);
  if (enabled && commented) l.text = l.text.replace(/^\s*[;#]+\s*/, '');
  else if (!enabled && !commented) l.text = '; ' + l.text.trim();
  return lines.map((x) => x.text + x.eol).join('');
}

/**
 * Pone un plugin "de la app" (p. ej. el diseno de avisos): si ya hay una linea (activa o comentada) cuyo valor cumple
 * `match`, se cambia por la nueva ruta y se activa; si no, va en la primera ranura libre. Solo una linea de ese tipo.
 * iniPath null: quita (comenta) la linea. Devuelve { text, changed, slot }.
 */
function setAppPlugin(text, match, iniPath) {
  const lines = splitLines(text);
  const eol = (lines.find((l) => l.eol) || { eol: '\r\n' }).eol || '\r\n';
  let inPlugins = false; let hasPlugins = false;
  const used = new Set(); const empty = new Set();
  let mine = -1; let mineSlot = 0;
  lines.forEach((l, i) => {
    const sec = sectionOf(l.text);
    if (sec !== null) { inPlugins = sec === 'plugins'; hasPlugins = hasPlugins || inPlugins; return; }
    if (!inPlugins) return;
    const commented = /^\s*[;#]/.test(l.text);
    const p = pluginLine(commented ? l.text.replace(/^\s*[;#]+\s*/, '') : l.text);
    if (!p || p.slot < 1 || p.slot > MAX_SLOT) return;
    if (match.test(p.value)) { if (mine < 0 || !commented) { mine = i; mineSlot = p.slot; } return; }
    if (commented) return;
    if (p.value === '') empty.add(p.slot); else used.add(p.slot);
  });
  if (!iniPath) {
    if (mine < 0 || /^\s*[;#]/.test(lines[mine].text)) return { text, changed: false, slot: 0 };
    lines[mine].text = '; ' + lines[mine].text.trim();
    return { text: lines.map((x) => x.text + x.eol).join(''), changed: true, slot: mineSlot };
  }
  if (mine >= 0) {
    if (used.has(mineSlot)) { lines[mine].text = '; ' + lines[mine].text.replace(/^\s*[;#]+\s*/, '').trim(); mine = -1; } // su ranura la ocupa otro: se busca otra
    else { lines[mine].text = `plugin${mineSlot} = ${iniPath}`; const out = lines.map((x) => x.text + x.eol).join(''); return { text: out, changed: out !== text, slot: mineSlot }; }
  }
  let slot = 0;
  for (let i = 1; i <= MAX_SLOT; i++) if (!used.has(i)) { slot = i; break; }
  if (!slot) throw new Error('launch.ini no tiene ranuras libres (plugin1 a plugin5 ocupados): desactiva un plugin en Consola > DashLaunch');
  const newLine = `plugin${slot} = ${iniPath}`;
  inPlugins = false;
  let inserted = false;
  for (const l of lines) {
    const sec = sectionOf(l.text);
    if (sec !== null) { inPlugins = sec === 'plugins'; continue; }
    if (inPlugins && !inserted) { const p = pluginLine(l.text); if (p && p.slot === slot && p.value === '') { l.text = newLine; inserted = true; } }
  }
  let result = lines.map((x) => x.text + x.eol).join('');
  if (!inserted) {
    if (hasPlugins) result = result.replace(/(^|\r\n|\n|\r)(\s*\[plugins\]\s*)(\r\n|\n|\r|$)/i, (all, pre, head, e) => `${pre}${head}${e || eol}${newLine}${eol}`);
    else { if (result.length && !/(\r\n|\n|\r)$/.test(result)) result += eol; result += `[Plugins]${eol}${newLine}${eol}`; }
  }
  return { text: result, changed: result !== text, slot };
}

module.exports = { listPlugins, patchForBlue360, setPluginEnabled, setAppPlugin, toFtpPath, isOurs, isConflict, MAX_SLOT };
