'use strict';
/*
 * Estadisticas de rendimiento a partir de intervalos entre fotogramas presentados (ms).
 *
 * Que se mide: el tiempo entre dos llamadas a VdSwap (el juego entrega un fotograma a la pantalla). Es lo que ven
 * RTSS/PresentMon en PC como "frame time" de presentacion. No es lo mismo que:
 *  - fotogramas distintos: un juego puede presentar dos veces la misma imagen (no se distingue aqui);
 *  - FPS internos del motor: la simulacion puede ir a otro ritmo que la presentacion;
 *  - refresco de la pantalla: con V-Sync los intervalos se agrupan en multiplos de 16,7 ms (60 Hz).
 * Todo el calculo se hace aqui, en la app: el plugin de la consola solo apunta los intervalos.
 */

/** Percentil p (0..100) de un array ORDENADO, con interpolacion lineal. */
function percentile(sorted, p) {
  if (!sorted.length) return null;
  if (sorted.length === 1) return sorted[0];
  const r = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(r);
  const hi = Math.ceil(r);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (r - lo);
}

/**
 * "X% low" como RTSS/CapFrameX: FPS equivalente a la media del X% de fotogramas mas lentos.
 * Con menos fotogramas de los necesarios para que el X% sea al menos uno, se usa el peor.
 */
function lowFps(sortedMs, pct) {
  if (!sortedMs.length) return null;
  const n = Math.max(1, Math.floor(sortedMs.length * pct / 100));
  let sum = 0;
  for (let i = sortedMs.length - n; i < sortedMs.length; i++) sum += sortedMs[i];
  return 1000 / (sum / n);
}

/**
 * Resumen de una serie de frame times (ms).
 * stutter: fotograma que dura mas del doble de la mediana Y al menos 8 ms mas (evita contar el paso 16,7 -> 33,3
 * de V-Sync como tiron cuando el juego alterna); long: > 50 ms.
 */
function summarize(ms) {
  const n = ms.length;
  if (!n) return { frames: 0 };
  const sorted = Float64Array.from(ms).sort();
  let sum = 0;
  for (const v of ms) sum += v;
  const avg = sum / n;
  let sq = 0;
  for (const v of ms) sq += (v - avg) * (v - avg);
  const median = percentile(sorted, 50);
  let stutters = 0;
  let long = 0;
  let pacing = 0; // media de |dt[i] - dt[i-1]|: cuanto "salta" el ritmo entre fotogramas seguidos
  for (let i = 0; i < n; i++) {
    if (ms[i] > median * 2 && ms[i] - median >= 8) stutters++;
    if (ms[i] > 50) long++;
    if (i) pacing += Math.abs(ms[i] - ms[i - 1]);
  }
  return {
    frames: n,
    seconds: sum / 1000,
    fpsAvg: 1000 / avg,
    ftAvg: avg,
    ftMin: sorted[0],
    ftMax: sorted[n - 1],
    ftMedian: median,
    fpsMax: 1000 / sorted[0],
    fpsMin: 1000 / sorted[n - 1],
    low1: lowFps(sorted, 1),
    low01: lowFps(sorted, 0.1),
    p95: percentile(sorted, 95),
    p99: percentile(sorted, 99),
    p999: percentile(sorted, 99.9),
    stddev: Math.sqrt(sq / n),
    pacing: n > 1 ? pacing / (n - 1) : 0,
    stutters,
    long,
  };
}

/**
 * Sesion: guarda todos los frame times (hasta un limite) y la historia de FPS por intervalos.
 * Con limite de 200 000 fotogramas (~1 h a 60 FPS) ocupa ~1,6 MB.
 */
class Session {
  constructor({ max = 200000 } = {}) {
    this.max = max;
    this.reset();
  }
  reset() {
    this.ms = [];
    this.history = []; // [{ t (ms desde el inicio), fps, ft }]
    this.started = Date.now();
    this.totalFrames = 0;
    this.dropped = 0;
  }
  add(frameTimes) {
    for (const v of frameTimes) {
      this.totalFrames++;
      if (this.ms.length < this.max) this.ms.push(v); else this.dropped++;
    }
  }
  mark(fps, ft) { this.history.push({ t: Date.now() - this.started, fps, ft }); if (this.history.length > 7200) this.history.shift(); }
  /** Ultimos N frame times (para la grafica en vivo). */
  recent(n = 300) { return this.ms.slice(-n); }
  summary() { return { ...summarize(this.ms), duration: (Date.now() - this.started) / 1000, totalFrames: this.totalFrames }; }
  csv() {
    const lines = ['frame,frametime_ms,fps'];
    this.ms.forEach((v, i) => lines.push(`${i + 1},${v.toFixed(3)},${(1000 / v).toFixed(2)}`));
    return lines.join('\n');
  }
}

module.exports = { percentile, lowFps, summarize, Session };
