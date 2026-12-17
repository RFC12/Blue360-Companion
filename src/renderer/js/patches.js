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
      box.replaceChildren(head(), h('div', { class: 'pt-wait' }, App.loading(), h('span', { class: 'muted' }, opts.path && !verify ? t('pt.reading') : t('pt.verifying'))));
      try {
        const q = live ? { live: true } : { path: opts.kind === 'package' ? null : opts.path, titleId: opts.titleId, live: true };
        data = await call(api.patches.forGame(q));
        const needLive = data.running && !data.liveHash && (verify || live || data.kind !== 'xex' || !data.files.some((f) => f.matches) || data.tu);
        if (needLive) {
          const bar = h('div', { class: 'bar' }, h('i', { style: 'width:0%' }));
          box.replaceChildren(head(), h('div', { class: 'pt-wait' }, h('span', { class: 'muted' }, t('pt.verifying')), bar));
          progressFn = (p) => { bar.firstChild.style.width = `${Math.round((p.done / p.total) * 100)}%`; };
          try {
            const v = await call(api.patches.verifyLive());
            data.liveHash = v.liveHash; data.files = v.files;
          } catch (err) {
            // si el archivo ya coincide, se sigue con eso (la comprobacion en vivo se repite al aplicar)
            if (!data.files.some((f) => f.matches)) throw err;
            data.liveErr = err.message;
          }
        }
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
      const hash = data.liveHash || data.fileHash;
      const parts = [head()];
      if (!data.files.length) {
        parts.push(h('p', { class: 'muted' }, t('pt.none')));
        box.replaceChildren(...parts.filter(Boolean)); return;
      }
      if (data.error) parts.push(h('div', { class: 'note warn' }, icon('warn'), h('span', {}, t('pt.readErr', { e: data.error }))));
      // GOD/Arcade cerrado, o carpeta que no coincide (p. ej. con actualizacion): la version real solo se ve con el
      // juego en marcha. Arreglo automatico: abrirlo, esperar a que cargue y comprobar desde la memoria.
      const canOpen = !data.running && opts.path && !data.liveHash && (data.kind !== 'xex' || data.tu || !match);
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
      if (data.liveErr) parts.push(h('p', { class: 'muted small' }, t('pt.liveErr', { e: data.liveErr })));
      if (data.tu && data.kind === 'xex' && !data.liveHash) parts.push(h('div', { class: 'note' }, icon('pkg'), h('span', { class: 'small' }, t('pt.tuNote'))));
      if (match.skip) parts.push(h('div', { class: 'callout' }, icon('info'), h('div', {}, h('p', {}, t('pt.skipConsole', { why: match.skip.reason })))));
      if (match.removed && match.removed.length) parts.push(h('div', { class: 'note' }, icon('shield'), h('span', { class: 'small' }, t('pt.removedConsole', { names: match.removed.map((r) => r.name).join(', ') }))));
      // primero los probados en consola, despues los de Xenia sin riesgo conocido y al final los arriesgados
      const order = (p) => (p.console ? 0 : p.lighter ? 1 : p.risk ? 3 : 2);
      const list = h('div', { class: 'pt-list' }, match.patches.slice().sort((a, b) => order(a) - order(b)).map((p) => {
        const cb = h('input', { type: 'checkbox', checked: sel.has(p.id), onchange: () => { if (cb.checked) sel.add(p.id); else sel.delete(p.id); refreshButtons(); } });
        return h('label', { class: 'pt-item' + (/fps|frame/i.test(p.name) ? ' hot' : '') + (p.risk ? ' risky' : '') }, cb,
          h('div', {}, h('b', {}, p.name, p.console ? h('span', { class: 'pill ok pt-tag' }, t('pt.consoleTested')) : null, p.lighter ? h('span', { class: 'pill ok pt-tag' }, t('pt.lighterTag')) : null, p.risk ? h('span', { class: 'pill warn pt-tag' }, t('pt.riskTag')) : null),
            p.desc ? h('p', { class: 'muted small' }, p.desc) : null,
            p.risk ? h('p', { class: 'small pt-risk' }, t(`pt.risk.${p.risk}`)) : null,
            p.author ? h('span', { class: 'muted small pt-by' }, t('pt.by', { a: p.author })) : null));
      }));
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
      const bar = h('div', { class: 'bar' }, h('i', { style: 'width:0%' }));
      const status = h('span', { class: 'muted' }, t('pt.starting'));
      box.replaceChildren(head(), h('div', { class: 'pt-wait' }, status, bar));
      progressFn = (pg) => { status.textContent = t('pt.verifyingPaused'); bar.firstChild.style.width = `${Math.round((pg.done / pg.total) * 100)}%`; };
      try {
        const r = await call(api.patches.launchWith({ path: gamePath, file: match.path, ids: [...sel], auto, titleId: data.titleId }));
        App.toast(t('pt.startDone', { n: r.writes, name: match.name }));
        data.running = true; data.applied = r.writes;
      } catch (err) { App.toast(err.message, true); } finally { busy = false; progressFn = null; }
      paint();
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

    start();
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
