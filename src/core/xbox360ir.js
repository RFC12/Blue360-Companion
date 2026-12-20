'use strict';
/*
 * Encender la Xbox 360 por infrarrojos, como el mando a distancia multimedia (la consola apagada solo escucha el
 * receptor de IR y el boton; la red esta apagada, asi que no hay «Wake on LAN»).
 *
 * La Xbox 360 usa el protocolo MCE: RC6 modo 6A de 32 bits a 36 kHz, dispositivo 116.15 (cliente 0x800F). El tercer
 * byte es T1110100 (T = bit de alternancia: cambia en cada pulsacion nueva). Ordenes (byte 4): 0x2A encender (discreta),
 * 0x29 apagar (discreta), 0x0C encender/apagar.
 */
const T = 444; // unidad de RC6 en microsegundos
const FREQ = 36000;
const CMD = { on: 0x2A, off: 0x29, toggle: 0x0C };

/** Codigo de 32 bits de una orden. toggle: el bit de alternancia (0 o 1). */
function code(cmd, toggle = 0) {
  const c = typeof cmd === 'number' ? cmd : CMD[cmd];
  if (c == null) throw new Error(`Orden de IR desconocida: ${cmd}`);
  return ((0x800F << 16) | ((toggle ? 0x80 : 0) | 0x74) << 8 | c) >>> 0;
}

/**
 * Tren de pulsos (marca, espacio, marca... en microsegundos) de un codigo RC6 modo 6 de 32 bits.
 * Cabecera 6T/2T, bit de inicio 1, modo 110, bit de trailer 0 (de doble anchura) y los 32 bits de datos.
 * En RC6 un 1 es marca y luego espacio; un 0, espacio y luego marca (Manchester).
 */
function rc6Pattern(value) {
  const halves = []; // [nivel, duracion] con nivel 1 = marca
  const bit = (b, w = 1) => { if (b) { halves.push([1, T * w], [0, T * w]); } else { halves.push([0, T * w], [1, T * w]); } };
  halves.push([1, 6 * T], [0, 2 * T]);
  bit(1); // inicio
  bit(1); bit(1); bit(0); // modo 6 (110)
  bit(0, 2); // trailer (MCE usa su propio bit de alternancia dentro de los datos)
  for (let i = 31; i >= 0; i--) bit((value >>> i) & 1);
  // se juntan los tramos seguidos del mismo nivel; el patron empieza y termina en marca
  const out = [];
  let lvl = null;
  for (const [l, d] of halves) {
    if (l === lvl) out[out.length - 1] += d; else { out.push(d); lvl = l; }
  }
  if (lvl === 0) out.pop();
  return out;
}

/** Lo que se envia para una pulsacion: la trama 3 veces con su pausa, como un mando al mantener pulsado un instante. */
function burst(cmd, toggle = 0, repeats = 3) {
  const one = rc6Pattern(code(cmd, toggle));
  const gap = 27000; // pausa entre tramas (us)
  const out = [];
  for (let r = 0; r < repeats; r++) { out.push(...one); if (r < repeats - 1) out.push(gap); }
  return { frequency: FREQ, pattern: out };
}

module.exports = { code, rc6Pattern, burst, FREQ, CMD };
