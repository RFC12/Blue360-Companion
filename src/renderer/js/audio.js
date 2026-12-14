'use strict';
/*
 * Audio de la consola en el PC.
 *
 * El FTP no transporta sonido (solo copia archivos) y ni Aurora, ni DashLaunch, ni xbdm envian audio por la red.
 * Lo que si funciona: la consola saca el sonido por cable (AV rojo/blanco, optico o HDMI) a una entrada del PC
 * (entrada de linea, extractor de audio HDMI o capturadora USB) y la app lo reproduce con poca latencia en la salida
 * que elijas (por ejemplo los altavoces del monitor LG). Sigue sonando aunque cambies de pestana.
 */
(() => {
  const { h, t, icon } = App;
  const A = (App.audio = { ctx: null, stream: null, gain: null, analyser: null, on: false, inId: '', outId: '', volume: 1 });
  try { const s = JSON.parse(localStorage.getItem('audio') || '{}'); Object.assign(A, { inId: s.inId || '', outId: s.outId || '', volume: s.volume ?? 1 }); } catch (_) { /* nada */ }
  const save = () => { try { localStorage.setItem('audio', JSON.stringify({ inId: A.inId, outId: A.outId, volume: A.volume })); } catch (_) { /* nada */ } };

  async function devices() {
    // Pedir permiso una vez para que aparezcan los nombres de los dispositivos
    try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); s.getTracks().forEach((x) => x.stop()); } catch (_) { /* sin permiso */ }
    const all = await navigator.mediaDevices.enumerateDevices();
    return { inputs: all.filter((d) => d.kind === 'audioinput'), outputs: all.filter((d) => d.kind === 'audiooutput') };
  }

  async function start() {
    stop();
    A.stream = await navigator.mediaDevices.getUserMedia({
      audio: { deviceId: A.inId ? { exact: A.inId } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2, sampleRate: 48000, latency: 0 },
    });
    A.ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 });
    if (A.outId && A.ctx.setSinkId) await A.ctx.setSinkId(A.outId);
    const src = A.ctx.createMediaStreamSource(A.stream);
    A.gain = A.ctx.createGain();
    A.gain.gain.value = A.volume;
    A.analyser = A.ctx.createAnalyser();
    A.analyser.fftSize = 512;
    src.connect(A.gain).connect(A.analyser).connect(A.ctx.destination);
    A.on = true;
    badge();
  }
  function stop() {
    if (A.stream) A.stream.getTracks().forEach((x) => x.stop());
    if (A.ctx) A.ctx.close().catch(() => {});
    A.stream = null; A.ctx = null; A.gain = null; A.analyser = null; A.on = false;
    badge();
  }
  function badge() {
    const b = document.getElementById('audioBadge');
    if (b) b.hidden = !A.on;
  }
  App.audioStop = stop;

  App.audioView = async () => {
    const box = h('div', {});
    let d;
    try { d = await devices(); } catch (err) { return App.errorBox(err); }
    const opt = (list, cur, fallback) => [h('option', { value: '' }, fallback), ...list.filter((x) => x.deviceId !== 'default' && x.deviceId !== 'communications').map((x) => h('option', { value: x.deviceId, selected: x.deviceId === cur }, x.label || x.deviceId.slice(0, 12)))];
    const inSel = h('select', {}, opt(d.inputs, A.inId, t('audio.defaultIn')));
    const outSel = h('select', {}, opt(d.outputs, A.outId, t('audio.defaultOut')));
    const vol = h('input', { type: 'range', min: '0', max: '2', step: '0.05', value: String(A.volume), style: 'width:220px' });
    const meter = h('div', { class: 'bar audio-meter' }, h('i'));
    const status = h('p', { class: 'muted' });
    const btn = h('button', { class: 'btn primary big' });
    const paintBtn = () => { btn.replaceChildren(icon(A.on ? 'close' : 'play'), A.on ? t('audio.stop') : t('audio.start')); btn.className = A.on ? 'btn big' : 'btn primary big'; };
    paintBtn();
    inSel.addEventListener('change', async () => { A.inId = inSel.value; save(); if (A.on) await start().catch((e) => { status.textContent = e.message; }); });
    outSel.addEventListener('change', async () => { A.outId = outSel.value; save(); if (A.on && A.ctx && A.ctx.setSinkId) await A.ctx.setSinkId(A.outId).catch((e) => { status.textContent = e.message; }); });
    vol.addEventListener('input', () => { A.volume = Number(vol.value); save(); if (A.gain) A.gain.gain.value = A.volume; });
    btn.addEventListener('click', async () => {
      status.textContent = '';
      try { if (A.on) stop(); else await start(); } catch (err) { status.textContent = t('audio.fail', { err: err.message }); }
      paintBtn();
    });
    // Medidor de nivel
    const buf = new Uint8Array(256);
    const tick = () => {
      if (!box.isConnected) return;
      let lvl = 0;
      if (A.analyser) { A.analyser.getByteTimeDomainData(buf); for (const v of buf) lvl = Math.max(lvl, Math.abs(v - 128)); }
      meter.firstChild.style.width = `${Math.min(100, (lvl / 128) * 140).toFixed(0)}%`;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);

    box.append(
      h('div', { class: 'page-head' }, h('div', {}, h('h2', {}, t('audio.title')), h('p', {}, t('audio.sub')))),
      h('div', { class: 'callout info' }, icon('info'), h('div', {}, h('b', {}, t('audio.whyTitle')), h('p', {}, t('audio.why')))),
      h('div', { class: 'cons-grid' },
        h('section', { class: 'card cons-card' }, h('h3', {}, t('audio.connect')),
          h('ol', { class: 'audio-steps' }, h('li', {}, t('audio.c1')), h('li', {}, t('audio.c2')), h('li', {}, t('audio.c3')))),
        h('section', { class: 'card cons-card', style: 'grid-column: span 2' }, h('h3', {}, t('audio.route')),
          h('div', { class: 'opt' }, h('div', {}, h('b', {}, t('audio.in')), h('div', { class: 'muted opt-desc' }, t('audio.inSub'))), inSel),
          h('div', { class: 'opt' }, h('div', {}, h('b', {}, t('audio.out')), h('div', { class: 'muted opt-desc' }, t('audio.outSub'))), outSel),
          h('div', { class: 'opt' }, h('div', {}, h('b', {}, t('audio.volume'))), vol),
          h('div', { class: 'opt' }, h('div', {}, h('b', {}, t('audio.level'))), meter),
          h('div', { class: 'toolbar', style: 'margin-top:12px' }, btn), status)));
    return box;
  };
})();
