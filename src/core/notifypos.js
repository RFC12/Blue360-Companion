'use strict';
/*
 * Posicion de los avisos de la consola (logros, inicios de sesion...) con XNotifyPositionUI (xam.xex, ordinal 652,
 * segun la tabla de exportaciones de Xenia; 656 es XNotifyQueueUI). Valor: banderas ARRIBA=1, ABAJO=2, IZQUIERDA=4,
 * DERECHA=8 (sin banderas horizontales = centrado; 2 = abajo al centro, lo de fabrica).
 * Cada juego puede fijar su posicion al arrancar, asi que se vuelve a poner un rato despues de que empieza cada juego
 * (nunca durante el arranque: ordenes RPC en ese momento colgaron la consola en las pruebas).
 */
const xbdm = require('./xbdm');

const POSITIONS = { 'top-left': 5, 'top-center': 1, 'top-right': 9, 'bottom-left': 6, 'bottom-center': 2, 'bottom-right': 10 };
const DEFAULT = 'bottom-center';
const AFTER_BOOT_MS = 20000;

function value(name) {
  if (!Object.prototype.hasOwnProperty.call(POSITIONS, name)) throw new Error('Posicion desconocida');
  return POSITIONS[name];
}

/** Pone la posicion en la consola (juego en curso o panel). */
async function set(host, name) {
  const r = await xbdm.command(host, `consolefeatures ver=2 type=0 module="xam.xex" ord=652 as=0 params="A\\0\\A\\1\\1\\${value(name)}\\"`, { timeout: 4000 });
  if (r.code >= 400) throw new Error(`La consola no acepto la posicion (${r.code} ${r.text})`);
  return true;
}

/**
 * Mantiene la posicion elegida: { host(): string|null, pick(titleId): nombre|null }.
 * Pregunta el juego en curso cada 8 s (una orden pequeña) y, si cambio, pone la posicion 20 s despues.
 */
class Keeper {
  constructor({ host, pick, log = () => {} }) {
    Object.assign(this, { host, pick, log, title: null, appliedFor: null, changedAt: 0, timer: null, busy: false });
  }
  start() { if (!this.timer) this.timer = setInterval(() => this.tick().catch(() => {}), 8000); }
  stop() { clearInterval(this.timer); this.timer = null; }
  /** Fuerza volver a ponerla en el siguiente ciclo (al cambiar el ajuste). */
  reset() { this.appliedFor = null; this.changedAt = 0; }
  async tick() {
    const host = this.host();
    if (!host || this.busy) return;
    this.busy = true;
    try {
      const tid = await xbdm.titleNow(host);
      if (!tid) return;
      if (tid !== this.title) { this.title = tid; this.changedAt = Date.now(); this.appliedFor = null; }
      const name = this.pick(tid);
      if (!name || this.appliedFor === `${tid}:${name}`) return;
      if (this.changedAt && Date.now() - this.changedAt < AFTER_BOOT_MS) return;
      await set(host, name);
      this.appliedFor = `${tid}:${name}`;
      this.log(`avisos: ${name} en ${tid}`);
    } finally { this.busy = false; }
  }
}

module.exports = { POSITIONS, DEFAULT, set, value, Keeper };
