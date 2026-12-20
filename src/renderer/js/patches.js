'use strict';
/*
 * Parches de Xenia (game-patches): FPS desbloqueados, quitar desenfoque, filtrado... Se comprueba que tu copia es
 * exactamente la version de cada parche (hash de Xenia) antes de dejar aplicarlo.
 *   - "Aplicar en el juego": se escriben en la memoria del juego en marcha (carpeta, GOD, Arcade, con o sin TU).
 *   - "Crear copia con parches": un .xex nuevo junto al original (solo juegos de carpeta).
 */
(() => {
  const { api, h, t, call, icon } = App;
  let ids = null;
  App.loadPatchIds = async () => {
    try { ids = new Set(await call(api.patches.ids())); } catch (_) { ids = ids || new Set(); }
    return ids;
  };
  App.hasPatches = (tid) => !!(ids && tid && ids.has(String(tid).toUpperCase()));

  let progressFn = null;
  /**
   * Barra de progreso precisa: etapa, porcentaje, MB, velocidad y tiempo restante (con media movil, sin saltos).
   * Mientras no hay total se muestra la etapa con un brillo quieto, sin la barra que va de un lado a otro.
   */
  App.smartProgress = () => {
    const fill = h('i', { style: 'width:0%' });
    const bar = h('div', { class: 'sp-bar' }, fill);
    const label = h('b', { class: 'sp-label' });
    const pct = h('span', { class: 'sp-pct mono' });
    const meta = h('span', { class: 'sp-meta muted small mono' });
    const el = h('div', { class: 'sp' }, h('div', { class: 'sp-top' }, label, pct), bar, meta);
    let stage = null; let t0 = 0; let speed = 0; let lastT = 0; let lastD = 0;
    const mb = (b) => `${(b / 1048576).toFixed(1)} MB`;
    el.set = ({ stage: st = stage, done = 0, total = 0 } = {}) => {
      const now = Date.now();
      if (st !== stage) { stage = st; t0 = now; speed = 0; lastT = now; lastD = done; }
      label.textContent = t(`pt.stage.${stage}`);
      if (!total) { bar.classList.add('wait'); fill.style.width = '100%'; pct.textContent = ''; meta.textContent = ''; return; }
      bar.classList.remove('wait');
      const f = Math.max(0, Math.min(1, done / total));
      fill.style.width = `${(f * 100).toFixed(1)}%`;
      pct.textContent = `${Math.floor(f * 100)} %`;
      if (now - lastT >= 400 && done > lastD) {
        const inst = ((done - lastD) * 1000) / (now - lastT);
        speed = speed ? speed * 0.7 + inst * 0.3 : inst;
        lastT = now; lastD = done;
      }
      if (stage === 'hash') { meta.textContent = ''; return; }
      const left = speed > 0 ? (total - done) / speed : 0;
      meta.textContent = [`${mb(done)} / ${mb(total)}`, speed ? `${(speed / 1048576).toFixed(2)} MB/s` : '', speed && now - t0 > 1500 ? t('pt.eta', { s: left > 90 ? `${Math.round(left / 60)} min` : `${Math.max(1, Math.round(left))} s` }) : ''].filter(Boolean).join('  ·  ');
    };
    return el;
  };
  api.patches.onProgress((p) => { if (progressFn) progressFn(p); });

  /**
   * Caja de parches. opts: { titleId, path, kind, launch } (path = .xex del juego) o { live: true } para el juego que
   * esta en marcha (pagina de rendimiento).
   */
  App.patchBox = (opts) => {
    const box = h('div', { class: 'pt-box' });
    const live = !!opts.live;
    let data = null;
    let sel = new Set();
    let auto = false;
    let busy = false;

    const head = () => h('div', { class: 'tr-head' }, icon('chart'), h('b', {}, t('pt.title')),
      h('span', { class: 'muted' }, t('pt.from')));

    const start = () => {
      const pkg = opts.kind === 'package' || (opts.path && /\/[0-9A-F]{8}\/0000(7|D)000\//i.test(opts.path));
      box.replaceChildren(head(),
        h('p', { class: 'muted small' }, live ? t('pt.introLive') : pkg ? t('pt.introPkg') : t('pt.introXex')),
        h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => load() }, icon('search'), live || pkg ? t('pt.checkLive') : t('pt.check'))));
    };

    async function load(verify = false) {
      busy = true;
      const sp = App.smartProgress();
      sp.set({ stage: opts.path && !verify && !live ? 'start' : 'memory' });
      box.replaceChildren(head(), h('div', { class: 'pt-wait' }, sp));
      progressFn = (p) => sp.set(p);
      try {
        const q = live ? { live: true } : { path: opts.path || null, titleId: opts.titleId, live: true };
        data = await call(api.patches.forGame(q));
        const needLive = data.running && !data.liveHash && (verify || live || data.kind !== 'xex' || !data.files.some((f) => f.matches) || data.tu);
        if (needLive) {
          sp.set({ stage: 'memory' });
          try {
            const v = await call(api.patches.verifyLive());
            data.liveHash = v.liveHash; data.files = v.files;
          } catch (err) {
            // si el archivo ya coincide, se sigue con eso (la comprobacion en vivo se repite al aplicar)
            if (!data.files.some((f) => f.matches)) throw err;
            data.liveErr = err.message;
          }
        }
        // GOD con el juego cerrado y sin FTP (o Arcade): no hay version que mirar todavia
        if (!data.liveHash && !data.fileHash && !data.tuHash && data.kind === 'package') { busy = false; start(); return; }
        const pref = data.prefs;
        const f0 = pref && data.files.find((f) => f.path === pref.file && f.matches);
        sel = new Set(f0 ? pref.ids : []);
        auto = !!(f0 && pref.auto);
      } catch (err) {
        if (err.code === 'NO_GAME') { start(); App.toast(err.message, true); busy = false; return; }
        box.replaceChildren(head(), App.errorBox(err), h('button', { class: 'btn ghost', onclick: () => load() }, t('common.retry')));
        busy = false; return;
      } finally { progressFn = null; }
      busy = false;
      paint();
    }

    function paint() {
      const match = data.files.find((f) => f.matches);
      const hash = data.liveHash || data.tuHash || data.fileHash;
      const parts = [head()];
      if (!data.files.length) {
        parts.push(h('p', { class: 'muted' }, t('pt.none')));
        box.replaceChildren(...parts.filter(Boolean)); return;
      }
      if (data.error) parts.push(h('div', { class: 'note warn' }, icon('warn'), h('span', {}, t('pt.readErr', { e: data.error }))));
      // GOD/Arcade cerrado, o carpeta que no coincide (p. ej. con actualizacion): la version real solo se ve con el
      // juego en marcha. Arreglo automatico: abrirlo, esperar a que cargue y comprobar desde la memoria.
      const canOpen = !data.running && opts.path && !data.liveHash && (data.kind !== 'xex' || data.tu || !match);
      const ifTu = !match && data.files.find((f) => f.ifTu);
      if (ifTu) parts.push(h('div', { class: 'note' }, icon('pkg'), h('span', { class: 'small' }, t('pt.ifTu', { tu: ifTu.ifTu, file: ifTu.name }))));
      if (!match && canOpen) {
        parts.push(h('div', { class: 'note' }, icon('bolt'), h('div', {},
          h('b', {}, data.kind === 'xex' ? t('pt.autoFixXex') : t('pt.autoFixPkg')),
          h('p', { class: 'small' }, t('pt.autoFixBody', { list: data.files.map((f) => f.name).join(' · ') })))),
        h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: openAndVerify }, icon('play'), t('pt.openVerify'))));
        box.replaceChildren(...parts.filter(Boolean)); return;
      }
      if (!match) {
        parts.push(h('div', { class: 'note warn' }, icon('warn'), h('div', {},
          h('b', {}, hash ? t('pt.otherVersion', { hash }) : t('pt.unknownVersion')),
          h('p', { class: 'small' }, t('pt.otherBody', { list: data.files.map((f) => f.name).join(' · ') })),
          !data.running && opts.path ? h('p', { class: 'small muted' }, t('pt.tryLive')) : null)));
        if (data.running && !data.liveHash) parts.push(h('button', { class: 'btn', onclick: () => load(true) }, icon('search'), t('pt.checkLive')));
        box.replaceChildren(...parts.filter(Boolean)); return;
      }
      parts.push(h('div', { class: 'pt-ok' }, h('span', { class: 'pill ok' }, icon('check'), t('pt.compatible')), h('span', { class: 'muted mono small' }, `${match.name} · ${hash}`)));
      if (data.copyOf) {
        const names = (data.copyOf.ids || []).map((id) => (match.patches.find((p) => p.id === Number(id)) || {}).name).filter(Boolean);
        parts.push(h('p', { class: 'callout small' }, icon('info'), h('span', {}, t('pt.isCopy', { list: names.join(', ') || '—' }))));
      }
      if (data.liveErr) parts.push(h('p', { class: 'muted small' }, t('pt.liveErr', { e: data.liveErr })));
      if (match.viaTu && !data.liveHash) parts.push(h('div', { class: 'note' }, icon('check'), h('span', { class: 'small' }, t('pt.tuOk', { tu: match.viaTu }))));
      else if (data.tu && data.kind === 'xex' && !data.liveHash) parts.push(h('div', { class: 'note' }, icon('pkg'), h('span', { class: 'small' }, t('pt.tuNote'))));
      if (match.skip) parts.push(h('div', { class: 'callout' }, icon('info'), h('div', {}, h('p', {}, t('pt.skipConsole', { why: match.skip.reason })))));
      if (match.removed && match.removed.length) parts.push(h('div', { class: 'note' }, icon('shield'), h('span', { class: 'small' }, t('pt.removedConsole', { names: match.removed.map((r) => r.name).join(', ') }))));
      // primero los probados en consola, despues los de Xenia sin riesgo conocido y al final los arriesgados
      const order = (p) => (p.console ? 0 : p.lighter ? 1 : p.risk ? 3 : 2);
      const list = h('div', { class: 'pt-list' }, match.patches.slice().sort((a, b) => order(a) - order(b)).map((p) => {
        const cb = h('input', { type: 'checkbox', checked: sel.has(p.id), onchange: () => { if (cb.checked) sel.add(p.id); else sel.delete(p.id); refreshButtons(); } });
        const nameOf = (id) => (match.patches.find((x) => x.id === id) || {}).name || id;
        // FPS y similares solo al arrancar: escritos con el juego en marcha lo han dejado parado (Red Dead)
        const needsRestart = p.risk === 'fps' || /unlock\s*fps|fps\s*unlock|framerate|frame\s*rate/i.test(p.name);
        const live = data.running && needsRestart ? h('span', { class: 'pt-live restart', title: t('pt.restartOnlyTip') }, t('pt.restartOnly')) : data.running ? h('button', { class: 'pt-live', role: 'switch', 'aria-checked': 'false', 'data-id': p.id, title: t('pt.liveTip'),
          onclick: (e) => { e.preventDefault(); e.stopPropagation(); toggleOne(match, p, live); } }, h('i'), h('span', {}, t('pt.liveOff'))) : null;
        return h('label', { class: 'pt-item' + (/fps|frame/i.test(p.name) ? ' hot' : '') + (p.risk ? ' risky' : '') }, cb,
          h('div', {}, h('b', {}, p.name, p.console ? h('span', { class: 'pill ok pt-tag' }, t('pt.consoleTested')) : null, p.lighter ? h('span', { class: 'pill ok pt-tag' }, t('pt.lighterTag')) : null, p.risk ? h('span', { class: 'pill warn pt-tag' }, t('pt.riskTag')) : null),
            p.desc ? h('p', { class: 'muted small' }, p.desc) : null,
            p.risk ? h('p', { class: 'small pt-risk' }, t(`pt.risk.${p.risk}`)) : null,
            (p.conflicts || []).length ? h('p', { class: 'small pt-clash' }, icon('warn'), t('pt.clash', { list: p.conflicts.map(nameOf).join(', ') })) : null,
            p.author ? h('span', { class: 'muted small pt-by' }, t('pt.by', { a: p.author })) : null), live);
      }));
      if (data.running) paintLive(match, list);
      const autoCb = h('input', { type: 'checkbox', checked: auto, onchange: () => { auto = autoCb.checked; savePrefs(match); } });
      // ruta del juego (para abrirlo o reiniciarlo con los parches): la de la ficha o la de la biblioteca
      const lib = App.libraryIndex ? App.libraryIndex().find((x) => (x.titleId || '').toUpperCase() === String(data.titleId).toUpperCase()) : null;
      const gamePath = opts.path || (lib && lib.path) || null;
      const startBtn = gamePath ? h('button', { class: 'btn primary', onclick: () => applyStart(match, gamePath) }, icon('play'), t(data.running ? 'pt.restartWith' : 'pt.startWith')) : null;
      const applyBtn = h('button', { class: gamePath ? 'btn' : 'btn primary', onclick: () => applyLive(match) }, icon('bolt'), t(gamePath ? 'pt.applyNow' : 'pt.applyLive'));
      const copyBtn = data.kind === 'xex' && opts.path ? h('button', { class: 'btn', onclick: () => makeCopy(match) }, icon('copy'), t('pt.copy')) : null;
      const undoBtn = data.applied ? h('button', { class: 'btn ghost', onclick: undo }, t('pt.undo')) : null;
      function refreshButtons() {
        if (startBtn) startBtn.disabled = !sel.size;
        applyBtn.disabled = !sel.size || !data.running;
        applyBtn.title = data.running ? '' : t('pt.needRunning');
        if (copyBtn) copyBtn.disabled = !sel.size;
      }
      refreshButtons();
      parts.push(list,
        h('div', { class: 'row' }, ...[startBtn, applyBtn, copyBtn, undoBtn].filter(Boolean)),
        startBtn ? h('p', { class: 'muted small' }, t('pt.startTip')) : null,
        h('label', { class: 'check small' }, autoCb, h('span', {}, t('pt.auto'))),
        data.applied ? h('p', { class: 'muted small' }, t('pt.appliedN', { n: data.applied })) : null,
        h('p', { class: 'muted small' }, t('pt.howTip')));
      box.replaceChildren(...parts.filter(Boolean));
    }

    /** Abre el juego en la consola, espera a que este en marcha y comprueba su version leyendo la memoria. */
    async function openAndVerify() {
      if (busy) return;
      busy = true;
      const status = h('span', { class: 'muted' }, t('pt.opening'));
      box.replaceChildren(head(), h('div', { class: 'pt-wait' }, App.loading(), status));
      try {
        await call(api.xbdm.launch(opts.path));
        // el juego tarda en cargar su ejecutable: se espera a que la consola lo tenga en marcha
        const until = Date.now() + 60000;
        for (;;) {
          await new Promise((r) => setTimeout(r, 2500));
          const st = await call(api.consola.state()).catch(() => null);
          const r = st && st.running;
          if (r && r.titleId && r.titleId.toUpperCase() === String(data.titleId).toUpperCase() && !r.isDash) break;
          if (Date.now() > until) throw new Error(t('pt.openTimeout'));
        }
        status.textContent = t('pt.loadingGame');
        await new Promise((r) => setTimeout(r, 8000));
        busy = false;
        await load(true);
      } catch (err) {
        busy = false;
        box.replaceChildren(head(), App.errorBox(err), h('button', { class: 'btn ghost', onclick: () => openAndVerify() }, t('common.retry')));
      }
    }

    function savePrefs(match) {
      call(api.patches.savePrefs({ titleId: data.titleId, file: match.path, ids: [...sel], auto })).catch(() => {});
    }

    async function applyLive(match) {
      if (busy) return;
      busy = true;
      try {
        App.toast(t('pt.applying'));
        const r = await call(api.patches.applyLive({ file: match.path, ids: [...sel], remember: true, auto }));
        App.toast(t('pt.applied', { n: r.writes }));
        data.applied = (data.applied || 0) + r.writes;
        paint();
      } catch (err) { App.toast(err.message, true); } finally { busy = false; }
    }
    /** Abre (o reinicia) el juego y pone los parches al arrancar, con el juego en pausa: como Xenia. */
    async function applyStart(match, gamePath) {
      if (busy) return;
      if (data.running && !(await App.confirm(t('pt.restartQ'), t('pt.restartBody'), t('pt.restartWith')))) return;
      busy = true;
      const status = h('span', { class: 'muted' }, t('pt.starting'));
      const sp = App.smartProgress(); sp.set({ stage: 'start' });
      box.replaceChildren(head(), h('div', { class: 'pt-wait' }, status, sp));
      progressFn = (pg) => sp.set(pg);
      try {
        const r = await call(api.patches.launchWith({ path: gamePath, file: match.path, ids: [...sel], auto, titleId: data.titleId }));
        App.toast(t('pt.startDone', { n: r.writes, name: match.name }));
        data.running = true; data.applied = r.writes;
      } catch (err) { App.toast(err.message, true); } finally { busy = false; progressFn = null; }
      paint();
    }

    /** Interruptores en vivo: se lee de la memoria que parches estan puestos ahora. */
    async function paintLive(match, list) {
      try {
        const st = await call(api.patches.liveState({ file: match.path }));
        setLive(list, st.on);
      } catch (_) { list.querySelectorAll('.pt-live').forEach((b) => { b.disabled = true; }); }
    }
    function setLive(list, on) {
      list.querySelectorAll('.pt-live').forEach((b) => {
        const v = on.includes(Number(b.dataset.id));
        b.setAttribute('aria-checked', String(v)); b.classList.toggle('on', v);
        b.lastChild.textContent = t(v ? 'pt.liveOn' : 'pt.liveOff');
      });
      data.applied = on.length;
    }
    async function toggleOne(match, p, btn) {
      if (btn.disabled) return;
      const want = btn.getAttribute('aria-checked') !== 'true';
      btn.disabled = true;
      try {
        const r = await call(api.patches.toggleLive({ file: match.path, id: p.id, on: want }));
        setLive(btn.closest('.pt-list'), r.on || []);
        App.toast(t(want ? 'pt.liveDoneOn' : 'pt.liveDoneOff', { name: p.name }));
      } catch (err) { App.toast(err.message, true); } finally { btn.disabled = false; }
    }

    async function undo() {
      try { const r = await call(api.patches.undoLive()); App.toast(t('pt.undone', { n: r.restored })); data.applied = 0; paint(); } catch (err) { App.toast(err.message, true); }
    }
    async function makeCopy(match) {
      if (busy) return;
      const names = match.patches.filter((p) => sel.has(p.id)).map((p) => p.name).join(', ');
      if (!(await App.confirm(t('pt.copyQ'), t('pt.copyBody', { list: names }), t('pt.copy')))) return;
      busy = true;
      try {
        App.toast(t('pt.copying'));
        const r = await call(api.patches.copy({ path: opts.path, file: match.path, ids: [...sel] }));
        savePrefs(match);
        box.querySelector('.pt-done') && box.querySelector('.pt-done').remove();
        box.append(h('div', { class: 'note pt-done' }, icon('check'), h('span', {}, t('pt.copied', { name: r.name })),
          opts.launch ? h('button', { class: 'btn primary', onclick: () => opts.launch(r.path) }, icon('play'), t('pt.playCopy')) : null));
      } catch (err) { App.toast(err.message, true); } finally { busy = false; }
    }

    // se comprueba solo al abrir la ficha (la version queda guardada: la siguiente vez es inmediato)
    if (live || opts.path) load(); else start();
    return box;
  };

  /** Juego recien abierto con "aplicar siempre": se comprueba su version y se aplican los parches guardados. */
  App.patchAuto = async (titleId, name) => {
    try {
      const r = await call(api.patches.auto(titleId));
      if (r) App.toast(t('pt.autoDone', { n: r.writes, name: name || titleId }));
    } catch (err) {
      if (err.code === 'PATCH_HASH') App.toast(t('pt.autoHash', { name: name || titleId }), true);
      else if (err.code !== 'NO_GAME') App.toast(t('pt.autoErr', { e: err.message }), true);
    }
  };
})();
