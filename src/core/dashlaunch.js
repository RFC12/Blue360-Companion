'use strict';
/*
 * launch.ini de DashLaunch: lectura y cambios que conservan el archivo tal cual (comentarios, orden, espacios).
 * Solo se reescribe la linea del valor que cambia; si la opcion no existe se anade al final de su seccion.
 * Opciones y descripciones segun la documentacion de DashLaunch 3.21 en ConsoleMods.
 */

const B = 'bool';
const T = 'text';
const P = 'path';

/** [seccion, clave, tipo, grupo, titulo, descripcion] */
const OPTIONS = [
  ['Paths', 'Default', P, 'paths', 'Panel al encender', 'XEX que arranca al encender. Vacío = panel oficial.'],
  ['Paths', 'configapp', P, 'paths', 'App de configuración', 'Se abre desde Configuración del sistema en la guía (requiere nosysexit desactivado).'],
  ['Paths', 'Guide', P, 'paths', 'Encender con Guide', 'XEX que arranca si enciendes con el botón Guide.'],
  ['Paths', 'Power', P, 'paths', 'Encender con Power', 'XEX que arranca si enciendes con el botón de encendido.'],
  ['Paths', 'BUT_A', P, 'paths', 'Mantener A al encender', 'XEX al mantener A durante el arranque.'],
  ['Paths', 'BUT_B', P, 'paths', 'Mantener B al encender', 'XEX al mantener B durante el arranque.'],
  ['Paths', 'BUT_X', P, 'paths', 'Mantener X al encender', 'XEX al mantener X durante el arranque.'],
  ['Paths', 'BUT_Y', P, 'paths', 'Mantener Y al encender', 'XEX al mantener Y durante el arranque.'],
  ['Paths', 'Start', P, 'paths', 'Mantener Start al encender', 'XEX al mantener Start durante el arranque.'],
  ['Paths', 'Back', P, 'paths', 'Mantener Back al encender', 'XEX al mantener Back durante el arranque.'],
  ['Paths', 'LBump', P, 'paths', 'Mantener LB al encender', 'XEX al mantener LB durante el arranque. RB siempre lleva al panel oficial.'],
  ['Paths', 'Fakeanim', P, 'paths', 'Animación de arranque', 'Animación propia que se reproduce antes de todo lo demás.'],

  ['Settings', 'pingpatch', B, 'network', 'Quitar límite de ping', 'Quita el límite de 30 ms del enlace de sistema (System Link).'],
  ['Settings', 'liveblock', B, 'network', 'Bloquear Xbox Live', 'Bloquea los servidores conocidos de Xbox Live; el Bazar sigue accesible.'],
  ['Settings', 'livestrong', B, 'network', 'Bloqueo total de Live', 'Requiere liveblock. Bloquea todos los sitios de Xbox Live, Bazar incluido.'],
  ['Settings', 'signnotice', B, 'network', 'Ocultar avisos de sesión', 'No muestra los mensajes de inicio de sesión.'],
  ['Settings', 'nonetstore', B, 'network', 'Ocultar almacenamiento en la nube', 'No aparece la nube al elegir dónde guardar.'],
  ['Settings', 'xhttp', B, 'network', 'XAM inseguro en red', 'Permite acceso inseguro a XAM desde otros equipos (puede romper menús de mods).'],
  ['Settings', 'devlink', B, 'network', 'Cifrar System Link', 'Cifra los datos del enlace de sistema (puede afectar a XLink Kai).'],
  ['Settings', 'sockpatch', B, 'network', 'Sockets inseguros', 'Da a todos los títulos el privilegio de sockets inseguros.'],
  ['Settings', 'fakelive', B, 'network', 'Simular Xbox Live', 'Simula conexión a Live en todas las apps (da problemas en muchos juegos).'],
  ['Settings', 'autofake', B, 'network', 'Simular Live en indies', 'Simula Live para juegos indie y el panel oficial.'],
  ['Settings', 'autocont', B, 'network', 'Licencias para indies', 'Activa contpatch temporalmente en juegos indie (también activa autofake).'],

  ['Settings', 'contpatch', B, 'behavior', 'DLC sin licencia', 'Los DLC y complementos funcionan sin licencia.'],
  ['Settings', 'xblapatch', B, 'behavior', 'Arcade sin licencia', 'Los juegos XBLA arrancan sin licencia.'],
  ['Settings', 'licpatch', B, 'behavior', 'Arcade extraídos sin licencia', 'Los XBLA extraídos arrancan sin licencia.'],
  ['Settings', 'regionspoof', B, 'behavior', 'Cambiar región con RB', 'Mantener RB al lanzar un juego cambia la región (puede chocar con hiddriver360).'],
  ['Settings', 'region', T, 'behavior', 'Región a simular', 'Región para regionspoof, en hexadecimal (0x7FFF = todas).'],
  ['Settings', 'nxemini', B, 'behavior', 'Y abre el panel', 'Y en la guía abre la ruta Default.'],
  ['Settings', 'dvdexitdash', B, 'behavior', 'Expulsar vuelve al panel oficial', 'Al expulsar el disco se vuelve al panel oficial.'],
  ['Settings', 'xblaexitdash', B, 'behavior', 'Salir de Arcade al panel oficial', 'Al salir de un XBLA se vuelve al panel oficial.'],
  ['Settings', 'nosysexit', B, 'behavior', 'Configuración abre configapp', 'Configuración del sistema abre la ruta configapp.'],
  ['Settings', 'nohud', B, 'behavior', 'Sin guía', 'La guía no aparece al pulsar el botón Guide.'],
  ['Settings', 'nohealth', B, 'behavior', 'Sin vídeo de Kinect', 'Se salta el vídeo de salud de Kinect.'],
  ['Settings', 'nooobe', B, 'behavior', 'Sin configuración inicial', 'No vuelve a mostrar las pantallas de idioma y región si ya están configuradas.'],
  ['Settings', 'noobe', B, 'behavior', 'Sin configuración inicial', 'Se salta la pantalla de idioma y región del panel.'],
  ['Settings', 'autoswap', B, 'behavior', 'Cambio de disco automático', 'Cambia de disco solo en juegos de varios discos (no usar con FSD ni swap.xex).'],
  ['Settings', 'autoshut', B, 'behavior', 'Apagar con Guide', 'Mantener Guide marca "Apagar consola" en vez de Cancelar.'],
  ['Settings', 'autooff', B, 'behavior', 'Apagado directo con Guide', 'Mantener Guide apaga la consola (anula autoshut).'],
  ['Settings', 'shuttemps', B, 'behavior', 'Temperaturas al apagar', 'Muestra las temperaturas en la pantalla de apagado (desactiva autooff).'],
  ['Settings', 'devprof', B, 'behavior', 'Perfiles de devkit', 'Los perfiles de devkit no aparecen como dañados.'],
  ['Settings', 'passlaunch', B, 'behavior', 'Guardar iconos recientes', 'Conserva los iconos de jugados recientemente.'],
  ['Settings', 'noupdater', B, 'behavior', 'Bloquear actualizaciones', 'Renombra la carpeta de actualización para evitar actualizar el sistema por error.'],
  ['Settings', 'remotenxe', B, 'behavior', 'Mando IR al panel oficial', 'Encender con el mando a distancia lleva al panel oficial.'],

  ['Settings', 'fatalreboot', B, 'crash', 'Reiniciar al fallar', 'Reinicio completo si la consola falla.'],
  ['Settings', 'fatalfreeze', B, 'crash', 'Congelar al fallar', 'Se congela al fallar (anula fatalreboot).'],
  ['Settings', 'safereboot', B, 'crash', 'Reinicio suave al fallar', 'Reinicio suave en fallos graves (no en JTAG sin el método del transistor).'],
  ['Settings', 'exchandler', B, 'crash', 'Salir en vez de fallar', 'Los fallos leves salen al panel en vez de colgar la consola.'],
  ['Settings', 'debugout', B, 'crash', 'Mensajes por UART', 'Envía los mensajes de depuración por UART.'],

  ['Settings', 'hddalive', B, 'timers', 'Mantener USB despiertos', 'Consulta los USB con un archivo alive.txt para que no se duerman.'],
  ['Settings', 'hddtimer', T, 'timers', 'Intervalo de hddalive', 'Cada cuánto se consultan los USB con hddalive.'],
  ['Settings', 'temptime', T, 'timers', 'Intervalo de temperaturas', 'Cada cuánto se actualizan las temperaturas.'],
  ['Settings', 'tempbcast', B, 'timers', 'Enviar temperaturas por red', 'Difunde las temperaturas en la red.'],
  ['Settings', 'tempport', T, 'timers', 'Puerto de temperaturas', 'Puerto para tempbcast.'],
  ['Settings', 'fahrenheit', B, 'timers', 'Fahrenheit', 'Muestra las temperaturas en Fahrenheit.'],
];

const GROUPS = { paths: 'Rutas de arranque', network: 'Red y Xbox Live', behavior: 'Comportamiento', crash: 'Fallos', timers: 'Temporizadores y temperaturas' };

function parse(text) {
  const lines = String(text).split(/\r?\n/);
  const entries = [];
  let section = '';
  lines.forEach((raw, i) => {
    const t = raw.trim();
    const sec = /^\[([^\]]+)\]/.exec(t);
    if (sec) { section = sec[1].trim(); return; }
    if (!t || t.startsWith(';') || t.startsWith('#')) return;
    const m = /^([^=]+?)\s*=\s*(.*)$/.exec(t);
    if (m) entries.push({ line: i, section, key: m[1].trim(), value: m[2].replace(/\s*;.*$/, '').trim() });
  });
  return { lines, entries, eol: /\r\n/.test(text) ? '\r\n' : '\n' };
}

function find(doc, section, key) {
  const k = key.toLowerCase();
  return doc.entries.find((e) => e.key.toLowerCase() === k && e.section.toLowerCase() === section.toLowerCase())
    || doc.entries.find((e) => e.key.toLowerCase() === k);
}

/** Estado de todas las opciones conocidas + las desconocidas tal cual. */
function read(text) {
  const doc = parse(text);
  const known = new Set();
  const options = OPTIONS.map(([section, key, type, group, title, desc]) => {
    const e = find(doc, section, key);
    if (e) known.add(e.line);
    let value = e ? e.value : null;
    if (type === B && value !== null) value = /^(true|1|yes|on)$/i.test(value);
    return { section, key, type, group, title, desc, value, present: !!e };
  });
  const other = doc.entries.filter((e) => !known.has(e.line) && !/^plugin\d$/i.test(e.key));
  const plugins = doc.entries.filter((e) => /^plugin\d$/i.test(e.key)).map((e) => ({ key: e.key, value: e.value }));
  return { options, other, plugins, groups: GROUPS };
}

/** Aplica cambios [{section,key,value}] y devuelve el texto nuevo. */
function apply(text, changes) {
  const doc = parse(text);
  const lines = doc.lines.slice();
  for (const ch of changes) {
    const value = typeof ch.value === 'boolean' ? (ch.value ? 'true' : 'false') : String(ch.value === null || ch.value === undefined ? '' : ch.value);
    if (/[\r\n]/.test(value)) throw new Error(`Valor no valido para ${ch.key}`);
    const e = find(parse(lines.join(doc.eol)), ch.section, ch.key);
    if (e) {
      const raw = lines[e.line];
      const m = /^(\s*[^=]+?=\s*)(.*?)(\s*;.*)?$/.exec(raw);
      lines[e.line] = m ? `${m[1].replace(/=\s*$/, "= ")}${value}${m[3] || ''}` : `${ch.key} = ${value}`;
      continue;
    }
    // No existe: al final de su seccion (o se crea la seccion)
    let secStart = lines.findIndex((l) => l.trim().toLowerCase() === `[${ch.section.toLowerCase()}]`);
    if (secStart < 0) {
      if (lines.length && lines[lines.length - 1].trim()) lines.push('');
      lines.push(`[${ch.section}]`);
      secStart = lines.length - 1;
    }
    let end = secStart + 1;
    while (end < lines.length && !/^\s*\[/.test(lines[end])) end++;
    let insert = end;
    while (insert > secStart + 1 && !lines[insert - 1].trim()) insert--;
    lines.splice(insert, 0, `${ch.key} = ${value}`);
  }
  return lines.join(doc.eol);
}

/**
 * Ajustes recomendados para jugar en una RGH (XEX, GOD y Arcade sin problemas y sin trabajo extra para la consola).
 * Ninguno da mas FPS por si solo: quitan esperas, avisos y trabajo de depuracion, y hacen que Arcade/DLC arranquen.
 * [clave, valor, motivo]
 */
const RECOMMENDED = [
  ['debugout', false, 'No manda mensajes de depuración por UART: es trabajo que nadie lee.'],
  ['exchandler', true, 'Si un juego falla, intenta volver al panel en vez de congelar la consola.'],
  ['fatalfreeze', false, 'Un error grave no deja la consola colgada.'],
  ['xblapatch', true, 'Los juegos Arcade (XBLA) arrancan sin licencia.'],
  ['contpatch', true, 'Los DLC y complementos funcionan sin licencia.'],
  ['licpatch', true, 'Arcade y DLC extraídos o sin licencia se reconocen como completos.'],
  ['nohealth', true, 'Sin la pantalla de salud de Kinect al abrir cada juego.'],
  ['nooobe', true, 'No vuelve a pedir idioma y región.'],
  ['noupdater', true, 'Bloquea actualizaciones del sistema que quitarían el RGH.'],
  ['liveblock', true, 'No intenta conectar con Xbox Live (evita esperas de red y riesgo de baneo); las carátulas de XboxUnity siguen funcionando.'],
  ['livestrong', false, 'Si estuviera activo bloquearía también las carátulas.'],
  ['signnotice', true, 'Sin avisos de inicio de sesión de Live al abrir juegos.'],
  ['pingpatch', true, 'System Link sin límite de ping.'],
  ['autoswap', false, 'El cambio de disco lo hace Aurora; con los dos activos se pisan.'],
  ['hddalive', false, 'No escribe en los USB cada pocos minutos.'],
  ['tempbcast', false, 'No emite temperaturas por la red cada pocos segundos.'],
];

/** Lo que falta para tener los ajustes recomendados: [{ section, key, value, from, why }]. */
function recommend(text) {
  const r = read(text);
  const out = [];
  for (const [key, value, why] of RECOMMENDED) {
    const o = r.options.find((x) => x.key.toLowerCase() === key.toLowerCase());
    const cur = o ? o.value : undefined;
    if (o && o.present && cur === value) continue;
    out.push({ section: 'Settings', key: o ? o.key : key, value, from: o && o.present ? cur : null, why });
  }
  return out;
}

module.exports = { OPTIONS, GROUPS, RECOMMENDED, parse, read, apply, recommend };
