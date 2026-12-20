'use strict';
/* 360 Performance: FPS y frame time de los juegos en tiempo real (XenonFPS por xbdm), benchmark y ventana flotante. */
(() => {
  const { api, h, t, call, icon } = App;
  let last = null;
  let subscribed = false;
  const listeners = new Set();
  api.perf.on((p) => { last = p; listeners.forEach((fn) => fn(p)); });

  const f1 = (v, d = 1) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : v.toFixed(d));
  const fpsColor = (v) => (v === null || v === undefined ? '' : v >= 55 ? 'good' : v >= 28 ? 'ok' : 'bad');

  /** Grafica de frame time (canvas): ultimos fotogramas, lineas guia en 16,7 y 33,3 ms. */
  function drawGraph(cv, values, { top = 50 } = {}) {
    const dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth; const hgt = cv.clientHeight;
    if (!w || !hgt) return;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(hgt * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(hgt * dpr); }
    const c = cv.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, hgt);
    const css = getComputedStyle(document.documentElement);
    const accent = css.getPropertyValue('--accent').trim() || '#5dc21e';
    const muted = css.getPropertyValue('--muted').trim() || '#888';
    const pad = 28;
    const y = (ms) => hgt - 6 - (Math.min(ms, top) / top) * (hgt - 14);
    c.font = '11px system-ui, sans-serif';
    c.fillStyle = muted;
    for (const g of [16.7, 33.3, 50]) {
      c.strokeStyle = muted; c.globalAlpha = 0.28; c.setLineDash([4, 4]);
      c.beginPath(); c.moveTo(pad, y(g)); c.lineTo(w, y(g)); c.stroke();
      c.setLineDash([]); c.globalAlpha = 0.8; c.fillText(String(g), 2, y(g) + 4);
    }
    c.globalAlpha = 1;
    if (values.length < 2) return;
    const step = (w - pad) / (values.length - 1);
    const grad = c.createLinearGradient(0, 0, 0, hgt);
    grad.addColorStop(0, accent); grad.addColorStop(1, 'transparent');
    c.beginPath();
    values.forEach((v, i) => { const xx = pad + i * step; if (i) c.lineTo(xx, y(v)); else c.moveTo(xx, y(v)); });
    c.strokeStyle = accent; c.lineWidth = 2; c.lineJoin = 'round'; c.stroke();
    c.lineTo(w, hgt); c.lineTo(pad, hgt); c.closePath();
    c.globalAlpha = 0.18; c.fillStyle = grad; c.fill(); c.globalAlpha = 1;
    // picos (tirones) en rojo
    const sorted = [...values].sort((a, b) => a - b);
    const med = sorted[Math.floor(sorted.length / 2)];
    c.fillStyle = css.getPropertyValue('--danger').trim() || '#e5484d';
    values.forEach((v, i) => { if (v > med * 2 && v - med >= 8) { c.beginPath(); c.arc(pad + i * step, y(v), 3, 0, Math.PI * 2); c.fill(); } });
  }

  function subscribe() { if (!subscribed) { subscribed = true; call(api.perf.start()).then((p) => { last = p; listeners.forEach((fn) => fn(p)); }).catch(() => {}); } }
  function unsubscribe() { if (subscribed) { subscribed = false; call(api.perf.stop()).catch(() => {}); } }

  const STATUS = {
    missing: ['warn', 'perf.stMissing'], starting: ['wait', 'perf.stStarting'], kernel: ['bad', 'perf.stKernel'],
    noxbdm: ['bad', 'perf.stNoXbdm'], offline: ['bad', 'perf.stOffline'], error: ['bad', 'perf.stError'], off: ['wait', 'perf.stStarting'],
  };

  async function installXenon() {
    if (!(await App.confirm(t('perf.installQ'), t('perf.installBody'), t('perf.install')))) return;
    try {
      App.toast(t('perf.installing'));
      const r = await call(api.perf.install());
      App.toast(r.already ? t('perf.installAlready') : t('perf.installDone', { slot: r.slot }));
      if (App.state.xbdm && await App.confirm(t('cons.applyQ'), t('perf.rebootBody'), t('cons.reboot'))) {
        await call(api.consola.reboot({ cold: true })); App.toast(t('cons.rebooting')); App.awaitReboot();
      }
    } catch (err) { App.toast(err.message, true); }
  }

  function overlaySheet() {
    App.sheet((close) => h('div', { class: 'perf-help' },
      h('h3', {}, t('perf.ovTitle')),
      h('p', { class: 'muted' }, t('perf.ovIntro')),
      h('table', { class: 'combo' },
        h('tr', {}, h('td', {}, h('kbd', {}, 'RS'), ' + ', h('kbd', {}, '▲')), h('td', {}, t('perf.ovToggle'))),
        h('tr', {}, h('td', {}, h('kbd', {}, 'RS'), ' + ', h('kbd', {}, '◀')), h('td', {}, t('perf.ovCorner'))),
        h('tr', {}, h('td', {}, h('kbd', {}, 'RS'), ' + ', h('kbd', {}, '▶')), h('td', {}, t('perf.ovMode')))),
      h('ol', { class: 'howto' }, h('li', {}, t('perf.mode0')), h('li', {}, t('perf.mode1')), h('li', {}, t('perf.mode2')), h('li', {}, t('perf.mode3'))),
      h('p', { class: 'muted small' }, t('perf.ovNote')),
      h('div', { class: 'dialog-actions' }, h('button', { class: 'btn primary', onclick: close }, t('common.close')))));
  }

  let optSink = null;
  api.perf2.onOptimize((p) => { if (optSink) optSink(p); });
  /** Optimizar todos mis juegos: parches que aligeran la consola, comprobados sin abrir cada juego. */
  function optimizerCard() {
    const list = h('div', { class: 'opt-res' });
    const bar = h('div', { class: 'opt-prog', hidden: true }, h('i'));
    const btn = h('button', { class: 'btn primary' }, icon('bolt'), t('opt.run'));
    optSink = (p) => { bar.hidden = false; bar.firstChild.style.width = `${Math.round((p.done / p.total) * 100)}%`; btn.lastChild.textContent = t('opt.running', { n: p.done, total: p.total }); };
    btn.onclick = async () => {
      btn.disabled = true;
      try {
        const r = await call(api.perf2.optimizeAll({}));
        const ok = r.rows.filter((x) => x.status === 'optimized');
        App.toast(t('opt.done', { n: ok.length }));
        const order = ['optimized', 'fine', 'kept', 'later', 'nolight', 'nomatch', 'unknown', 'error'];
        const rows = r.rows.filter((x) => x.status !== 'none').sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
        list.replaceChildren(
          h('p', { class: 'small' }, t('opt.summary', { ok: ok.length, total: r.rows.length, none: r.rows.filter((x) => x.status === 'none').length })),
          r.inGame ? h('p', { class: 'callout small' }, icon('info'), h('span', {}, t('opt.inGame'))) : null,
          ...rows.map((x) => h('div', { class: `opt-row ${x.status}` }, h('b', {}, x.name), h('span', { class: 'chip-g' }, t(`opt.st.${x.status}`)),
            h('small', { class: 'muted' }, x.patches ? x.patches.join(' · ') : x.why || x.error || ''),
            x.status === 'optimized' ? h('button', { class: 'btn small ghost', onclick: async (e) => { await call(api.perf2.unoptimize({ titleId: x.titleId })); e.target.closest('.opt-row').classList.add('undone'); e.target.remove(); } }, t('opt.undo')) : null)));
      } catch (err) { App.toast(err.message, true); } finally { btn.disabled = false; btn.lastChild.textContent = t('opt.run'); bar.hidden = true; }
    };
    const card = h('section', { class: 'card perf-opt' },
      h('div', { class: 'pg-head' }, h('b', {}, t('opt.title'))),
      h('p', { class: 'muted small' }, t('opt.sub')),
      h('div', { class: 'toolbar' }, btn), bar, list,
      h('details', { class: 'opt-tips' }, h('summary', {}, t('opt.tipsT')), h('ul', {}, ['opt.t1', 'opt.t2', 'opt.t3', 'opt.t4', 'opt.t5'].map((k) => h('li', { class: 'small' }, t(k))))));
    return card;
  }
  App.views.perf = async () => {
    App.dropTarget = null;
    subscribe();
    const tile = (key, label, unit) => h('div', { class: 'pt', 'data-k': key }, h('span', { class: 'pt-l' }, label), h('b', {}, '—'), unit ? h('small', {}, unit) : null);
    const big = h('div', { class: 'perf-big' }, h('div', { class: 'pb-fps' }, h('b', {}, '—'), h('span', {}, 'FPS')), h('div', { class: 'pb-sub' }));
    const tiles = h('div', { class: 'perf-tiles' },
      tile('ft', t('perf.ft'), 'ms'), tile('avg', t('perf.avg'), 'FPS'), tile('low1', '1% low', 'FPS'), tile('low01', '0.1% low', 'FPS'),
      tile('minmax', t('perf.minmax'), 'FPS'), tile('p99', 'P99', 'ms'), tile('stutter', t('perf.stutters'), ''), tile('frames', t('perf.frames'), ''));
    const cv = h('canvas', { class: 'perf-cv', 'aria-label': t('perf.graph') });
    const temps = h('div', { class: 'perf-temps' });
    const status = h('div', { class: 'perf-status' });
    const benchBtn = h('button', { class: 'btn primary' });
    const benchSecs = h('select', { class: 'sel' }, [30, 60, 120, 300, 0].map((s) => h('option', { value: s, selected: s === 60 }, s ? t('perf.secs', { n: s }) : t('perf.manual'))));
    const benchList = h('div', { class: 'bench-list' });
    const head = h('div', { class: 'perf-head' });

    async function paintBenches() {
      const list = await call(api.perf.benchList()).catch(() => []);
      benchList.replaceChildren(...(list.length ? list.slice(0, 8).map((b) => h('div', { class: 'bench-row' },
        h('div', { class: 'tr-name' }, h('b', {}, b.title || b.titleId || '—'), h('span', { class: 'muted' }, `${new Date(b.started).toLocaleString()} · ${f1(b.seconds, 0)} s${b.precision === 'count' ? ` · ${t('perf.countOnly')}` : ''}`)),
        h('span', { class: 'bench-v' }, h('b', {}, f1(b.summary.fpsAvg)), ' FPS'),
        b.summary.low1 ? h('span', { class: 'bench-v' }, h('b', {}, f1(b.summary.low1)), ' 1%') : null,
        App.isAndroid ? null : h('button', { class: 'btn ghost', onclick: async () => { const p = await call(api.perf.benchCsv(b.id)).catch((e) => App.toast(e.message, true)); if (p) App.toast(t('files.saved', { path: p })); } }, icon('download'), 'CSV')))
        : [h('p', { class: 'muted' }, t('perf.noBench'))]));
    }

    benchBtn.onclick = async () => {
      if (last && last.bench) { await call(api.perf.benchStop()); return; }
      await call(api.perf.benchStart({ seconds: Number(benchSecs.value) }));
      App.toast(t('perf.benchStarted'));
    };
    api.perf.onBench((r) => { App.toast(t('perf.benchDone', { fps: f1(r.summary.fpsAvg) })); paintBenches(); });

    const paint = (p) => {
      if (!cv.isConnected) { listeners.delete(paint); unsubscribe(); return; }
      // XenonFPS da 00000000 en homebrew y algunos juegos: entonces se usa lo que la consola dice que esta abierto
      const run = App.state.live && App.state.live.running;
      const lib = App.libraryIndex ? App.libraryIndex() : [];
      const tidOk = p.titleId && !/^0+$/.test(p.titleId) ? p.titleId : null;
      const g = (tidOk && lib.find((x) => (x.titleId || '').toUpperCase() === tidOk)) || (run && run.path && !run.isDash && lib.find((x) => x.path.toLowerCase() === run.path.toLowerCase())) || null;
      const label = g ? (g.officialName || g.name) : run && run.isDash ? 'Aurora' : run && run.path ? run.path.split('/').slice(-2, -1)[0] : tidOk || '—';
      // solo se reconstruye lo que cambia: rehacer la portada y los avisos cada medio segundo los hacia parpadear
      const headKey = [p.titleId, g && g.path, label, p.status, p.precision].join('|');
      const stKey = [p.status, p.precision, p.error].join('|');
      if (headKey !== paint.headKey) { paint.headKey = headKey; head.replaceChildren(
        h('div', { class: 'ph-cover' }, g ? App.coverEl(g) : h('div', { class: 'np-blank' }, icon('pad'))),
        h('div', {}, h('span', { class: 'muted' }, p.titleId ? t('play.now') : t('perf.noGame')), h('h2', {}, label),
          h('span', { class: `pill ${p.status === 'active' ? 'ok' : ''}` }, p.status === 'active' ? (p.precision === 'frame' ? t('perf.liveFrame') : t('perf.liveCount')) : t(STATUS[p.status] ? STATUS[p.status][1] + 'Short' : 'perf.stStartingShort')))); }
      const st = STATUS[p.status];
      if (stKey !== paint.stKey) { paint.stKey = stKey; status.replaceChildren(...(st ? [h('div', { class: `note ${st[0] === 'bad' ? 'warn' : ''}` }, icon(st[0] === 'bad' ? 'warn' : 'bolt'), h('span', {}, t(st[1], { e: p.error || '' })),
        p.status === 'missing' ? h('button', { class: 'btn primary', onclick: installXenon }, icon('download'), t('perf.install')) : null)]
        : p.precision === 'count' && p.status === 'active' ? [h('div', { class: 'note' }, icon('bolt'), h('span', {}, t('perf.countHint')))] : [])); }
      const fpsNow = p.fps;
      big.querySelector('.pb-fps b').textContent = f1(fpsNow);
      big.className = `perf-big ${fpsColor(fpsNow)}`;
      big.querySelector('.pb-sub').textContent = p.overlay ? `${t('perf.overlay')}: ${p.overlay.enabled ? p.overlay.modeName : t('perf.hidden')}` : '';
      const L = p.live; const S = p.session;
      const set = (k, v, cls) => { const el = tiles.querySelector(`[data-k="${k}"] b`); el.textContent = v; el.className = cls || ''; };
      set('ft', L.frames ? f1(L.ftAvg) : fpsNow ? f1(1000 / fpsNow) : '—');
      set('avg', S.frames ? f1(S.fpsAvg) : '—', fpsColor(S.fpsAvg));
      set('low1', S.frames ? f1(S.low1) : '—', fpsColor(S.low1));
      set('low01', S.frames ? f1(S.low01) : '—', fpsColor(S.low01));
      set('minmax', S.frames ? `${f1(S.fpsMin, 0)}–${f1(S.fpsMax, 0)}` : '—');
      set('p99', S.frames ? f1(S.p99) : '—');
      set('stutter', S.frames ? String(S.stutters) : '—', S.stutters ? 'bad' : '');
      set('frames', S.frames ? S.frames.toLocaleString() : '—');
      drawGraph(cv, p.recent);
      const tm = p.temps || {};
      const tl = { cpu: 'CPU', gpu: 'GPU', edram: 'eDRAM', mb: t('jrpc.board') };
      const tKey = JSON.stringify(tm);
      if (tKey !== paint.tKey) { paint.tKey = tKey; temps.replaceChildren(...Object.keys(tl).map((k) => h('div', { class: 'temp' + (tm[k] >= 70 ? ' hot' : tm[k] >= 60 ? ' warm' : '') }, h('b', {}, tm[k] ? `${tm[k]}°` : '—'), h('span', {}, tl[k]))),
        h('div', { class: 'temp na', title: t('perf.naWhy') }, h('b', {}, '—'), h('span', {}, t('perf.cpuGpu')))); }
      const bKey = p.bench ? `b${f1(p.bench.elapsed, 0)}` : 'idle';
      if (bKey !== paint.bKey) { paint.bKey = bKey; benchBtn.replaceChildren(icon(p.bench ? 'check' : 'play'), p.bench ? t('perf.benchStop', { s: f1(p.bench.elapsed, 0) }) : t('perf.benchStart')); }
      benchBtn.classList.toggle('danger', !!p.bench);
    };
    listeners.add(paint);
    if (last) setTimeout(() => paint(last), 0);
    paintBenches();

    // sin juego: un aviso claro en lugar de cifras vacias
    const idle = h('div', { class: 'perf-idle-msg' }, icon('pad'), h('div', {}, h('b', {}, t('perf.idleTitle')), h('p', { class: 'muted small' }, t('perf.idleBody'))),
      h('button', { class: 'btn primary', onclick: () => App.go('games') }, icon('pad'), t('nav.games')));
    const root = h('div', { class: 'perf' },
      App.pageHead(t('perf.title'), t('perf.sub'),
        App.isAndroid ? null : h('button', { class: 'btn ghost', onclick: () => call(api.perf.mini()) }, icon('chart'), t('perf.mini')),
        h('button', { class: 'btn ghost', onclick: overlaySheet }, icon('gear'), t('perf.ovBtn')),
        h('button', { class: 'btn ghost', onclick: () => { call(api.perf.reset()); App.toast(t('perf.resetDone')); } }, icon('refresh'), t('perf.reset'))),
      status,
      h('div', { class: 'perf-main' },
        h('div', { class: 'perf-left' }, h('div', { class: 'perf-top card' }, head, big), idle, tiles),
        h('div', { class: 'card perf-graph' }, h('div', { class: 'pg-head' }, h('b', {}, t('perf.graph')), h('span', { class: 'muted small' }, t('perf.graphSub'))), cv)),
      h('div', { class: 'perf-lower' },
        h('div', { class: 'card perf-sensors' }, h('b', {}, t('perf.sensors')), temps, h('p', { class: 'muted small' }, t('perf.naWhy'))),
        h('div', { class: 'card perf-bench' }, h('div', { class: 'pg-head' }, h('b', {}, t('perf.bench')), h('span', { class: 'grow' }), benchSecs, benchBtn), h('p', { class: 'muted small' }, t('perf.benchHelp')), benchList),
        h('div', { class: 'card perf-patches' }, App.patchBox({ live: true }))),
      optimizerCard(),
      h('p', { class: 'muted small' }, t('perf.credit')));
    const setIdle = (p) => root.classList.toggle('is-idle', !p || !p.titleId);
    listeners.add(setIdle);
    setIdle(last);
    return root;
  };

  /* ---------- Ventana flotante (solo PC): index.html#mini ---------- */
  if (location.hash === '#mini') {
    document.documentElement.classList.add('mini');
    const root = h('div', { class: 'mini-root' },
      h('div', { class: 'mini-bar' }, h('span', {}, '360 · FPS'), h('button', { class: 'mini-x', title: t('common.close'), onclick: () => call(api.perf.mini()) }, '×')),
      h('div', { class: 'mini-fps' }, h('b', {}, '—'), h('span', {}, 'FPS')),
      h('div', { class: 'mini-sub' }, '—'),
      h('canvas', { class: 'mini-cv' }));
    document.addEventListener('DOMContentLoaded', () => {
      document.body.replaceChildren(root);
      call(api.perf.start()).catch(() => {});
    });
    api.perf.on((p) => {
      root.querySelector('.mini-fps b').textContent = f1(p.fps);
      root.querySelector('.mini-fps').className = `mini-fps ${fpsColor(p.fps)}`;
      root.querySelector('.mini-sub').textContent = p.status !== 'active' ? t(STATUS[p.status] ? STATUS[p.status][1] + 'Short' : 'perf.stStartingShort')
        : `${p.live.frames ? f1(p.live.ftAvg) : p.fps ? f1(1000 / p.fps) : '—'} ms · 1% ${p.session.frames ? f1(p.session.low1) : '—'}`;
      drawGraph(root.querySelector('.mini-cv'), p.recent.slice(-90));
    });
  }
})();
