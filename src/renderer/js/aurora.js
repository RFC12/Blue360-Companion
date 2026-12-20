'use strict';
/*
 * Aurora desde la app:
 *  - Consola > Aurora: rutas donde Aurora busca juegos, juegos que tienes y Aurora no muestra (y por que), y el
 *    arreglo automatico (apartar accesos que tapan carpetas, borrar entradas huerfanas, anadir rutas o profundidad).
 *  - Consola > Actualizaciones: las TU que tiene Aurora, cual esta activa, y activarlas de verdad (en la consola y
 *    en Aurora). Tambien en la ficha de cada juego y como resumen en el inicio.
 * Los cambios en las bases de Aurora se escriben solos la proxima vez que se abre un juego (Aurora cerrada).
 */
(() => {
  const { api, h, t, call, icon } = App;

  const REASON = { outside: 'aur.rOutside', deep: 'aur.rDeep', blocked: 'aur.rBlocked', pending: 'aur.rPending', device: 'aur.rDevice' };

  /** Aviso de cambios en cola (se aplican al abrir un juego). */
  function pendingNote(n) {
    if (!n) return null;
    return h('div', { class: 'callout' }, icon('sync'), h('div', {}, h('b', {}, t('aur.pendingN', { n })), h('p', { class: 'small' }, t('aur.pendingHow'))));
  }

  App.auroraView = async () => {
    let a;
    try { a = await call(api.aurora.analyze()); } catch (err) { return App.errorBox(err); }
    const games = a.missing.filter((m) => !m.app && !m.risky);
    const apps = a.missing.filter((m) => m.app || m.risky);
    const dupFix = a.duplicates.filter((g) => g.kind !== 'similar');
    const badN = a.badNames || [];
    const rel = a.relinks || [];
    const fixable = a.orphans.length + a.blockers.length + dupFix.length + badN.length + rel.length + games.filter((m) => m.reason !== 'pending').length;
    const fixBtn = h('button', { class: 'btn primary', disabled: !fixable }, icon('bolt'), fixable ? t('aur.fix') : t('aur.allOk'));
    fixBtn.onclick = async () => {
      fixBtn.disabled = true;
      try {
        const r = await call(api.aurora.repair({}));
        App.toast((r.dups && r.dups.moved.length ? t('aur.dupsMoved', { n: r.dups.moved.length }) + ' ' : '') + (r.applied && r.applied.applied ? t('aur.fixedNow') : t('aur.fixedLater')));
        App.go('consola', 'aurora');
      } catch (err) { App.toast(err.message, true); fixBtn.disabled = false; }
    };
    const autoCb = h('input', { type: 'checkbox', checked: true, onchange: () => call(api.settings.set('auroraAuto', autoCb.checked)).catch(() => {}) });
    call(api.settings.get()).then((st) => { autoCb.checked = st.auroraAuto !== false; }).catch(() => {});
    const stat = (n, label, tone) => h('div', { class: `aur-stat ${tone || ''}` }, h('b', {}, String(n)), h('span', {}, label));
    const paths = h('div', { class: 'aur-paths' }, a.scanPaths.map((p) => {
      const depth = h('select', { 'aria-label': t('aur.depth'), onchange: async () => { await call(api.aurora.scanPath({ action: 'depth', id: p.id, depth: Number(depth.value) })).catch((e) => App.toast(e.message, true)); App.toast(t('aur.queued')); } },
        [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((d) => h('option', { value: d, selected: d === p.depth }, t('aur.depthN', { n: d }))));
      return h('div', { class: 'aur-path' }, icon('folder'), h('div', { class: 'aur-path-txt' }, h('b', { class: 'mono' }, `Hdd1:${p.path}`), h('small', { class: 'muted' }, t('aur.inPath', { n: p.count }))), depth,
        h('button', { class: 'icon-btn', title: t('aur.remove'), 'aria-label': t('aur.remove'), onclick: async () => { if (await App.confirm(t('aur.removeQ', { p: p.path }), t('aur.removeBody'), t('aur.remove'), { danger: true })) { await call(api.aurora.scanPath({ action: 'remove', id: p.id })).catch((e) => App.toast(e.message, true)); App.toast(t('aur.queued')); } } }, icon('trash')));
    }));
    const addBtn = h('button', { class: 'btn' }, icon('plus'), t('aur.addPath'));
    addBtn.onclick = async () => {
      const p = await App.prompt(t('aur.addPathQ'), '\\Juegos', t('aur.addPath'));
      if (!p) return;
      await call(api.aurora.scanPath({ action: 'add', path: p.startsWith('\\') ? p : `\\${p.replace(/^hdd1:/i, '').replace(/^\\+/, '')}`, depth: 4 })).then(() => App.toast(t('aur.queued'))).catch((e) => App.toast(e.message, true));
    };
    const missRow = (m) => h('div', { class: 'aur-miss' }, h('span', { class: `badge ${m.kind}` }, App.kindLabel(m.kind)), h('div', { class: 'aur-miss-txt' }, h('b', {}, m.name), h('small', { class: 'muted mono' }, m.path)),
      h('span', { class: `chip-g reason-${m.reason}` }, t(REASON[m.reason] || 'aur.rPending', { b: m.blocker || '' })));
    return h('div', { class: 'aur' },
      h('section', { class: 'card aur-head' },
        h('div', {}, h('h3', {}, t('aur.title')), h('p', { class: 'muted' }, t('aur.sub'))),
        h('div', { class: 'aur-stats' }, stat(a.total, t('aur.sTotal')), stat(games.length, t('aur.sMissing'), games.length ? 'warn' : 'ok'), stat(a.orphans.length, t('aur.sOrphans'), a.orphans.length ? 'warn' : 'ok'), stat(a.duplicates.length, t('aur.sDups'), dupFix.length ? 'warn' : 'ok')),
        h('div', { class: 'row' }, fixBtn, h('label', { class: 'check small' }, autoCb, h('span', {}, t('aur.auto')))),
        a.fresh ? null : h('p', { class: 'muted small' }, t('aur.stale'))),
      pendingNote(a.pending.length),
      a.blockers.length ? h('div', { class: 'callout warn' }, icon('warn'), h('div', {}, h('b', {}, t('aur.blockersT')), h('p', { class: 'small mono' }, a.blockers.join(' · ')), h('p', { class: 'small' }, t('aur.blockersHow')))) : null,
      h('section', { class: 'card' }, h('h3', {}, t('aur.paths')), h('p', { class: 'muted small' }, t('aur.pathsSub')), paths, h('div', { class: 'toolbar' }, addBtn)),
      games.length ? h('section', { class: 'card' }, h('h3', {}, t('aur.missingT', { n: games.length })), h('div', { class: 'aur-list' }, games.map(missRow))) : null,
      apps.length ? h('section', { class: 'card' }, h('h3', {}, t('aur.appsT', { n: apps.length })), h('p', { class: 'muted small' }, t('aur.appsSub')), h('div', { class: 'aur-list' }, apps.map(missRow))) : null,
      a.duplicates.length ? h('section', { class: 'card' }, h('h3', {}, t('aur.dupsT', { n: a.duplicates.length })), h('p', { class: 'muted small' }, t('aur.dupsSub')),
        h('div', { class: 'aur-list' }, a.duplicates.map((g) => h('div', { class: 'aur-dup' },
          h('div', { class: 'aur-dup-head' }, h('b', {}, g.name || g.titleId), h('span', { class: 'muted small mono' }, g.titleId), h('span', { class: `chip-g reason-${g.kind === 'similar' ? 'pending' : 'blocked'}` }, t(`aur.dup.${g.kind}`))),
          g.items.map((it) => h('div', { class: 'aur-dup-row' + (it.keep ? ' keep' : '') }, icon(it.keep ? 'check' : 'copy'), h('small', { class: 'mono' }, it.ftpPath),
            it.keep ? h('span', { class: 'pill ok' }, t('aur.dupKeep'))
              : g.kind === 'entry' ? h('span', { class: 'muted small' }, t('aur.dupEntry'))
                : h('button', { class: 'btn small ghost', onclick: async (e) => { e.target.disabled = true; try { await call(api.aurora.dropDup({ id: it.id })); App.toast(t('aur.dupsMoved', { n: 1 })); App.go('consola', 'aurora'); } catch (err) { App.toast(err.message, true); e.target.disabled = false; } } }, icon('folder'), t('aur.dupMove')))))))) : null,
      (a.dupMoved || []).length ? h('section', { class: 'card' }, h('h3', {}, t('aur.dupMovedT', { n: a.dupMoved.length })), h('p', { class: 'muted small' }, t('aur.dupMovedSub')),
        h('button', { class: 'btn danger', onclick: async (e) => {
          if (!(await App.confirm(t('aur.purgeQ'), t('aur.purgeB', { n: a.dupMoved.length }), t('aur.purge'), { danger: true }))) return;
          e.target.disabled = true;
          try { const r = await call(api.aurora.purgeDups()); App.toast(t('aur.purged', { size: App.size(r.freed) })); App.go('consola', 'aurora'); } catch (err) { App.toast(err.message, true); e.target.disabled = false; }
        } }, icon('trash'), t('aur.purge')),
        h('div', { class: 'aur-list' }, a.dupMoved.slice().reverse().map((r) => h('div', { class: 'aur-miss' }, icon('folder'), h('div', { class: 'aur-miss-txt' }, h('b', {}, r.name || r.titleId), h('small', { class: 'muted mono' }, r.moves[0][0])),
          h('button', { class: 'btn small ghost', onclick: async (e) => { e.target.disabled = true; try { await call(api.aurora.restoreDup({ at: r.at })); App.toast(t('aur.dupRestored')); App.go('consola', 'aurora'); } catch (err) { App.toast(err.message, true); e.target.disabled = false; } } }, icon('back'), t('aur.dupRestore')))))) : null,
      rel.length ? h('section', { class: 'card' }, h('h3', {}, t('aur.relinkT', { n: rel.length })), h('p', { class: 'muted small' }, t('aur.relinkSub')),
        h('div', { class: 'aur-list' }, rel.slice(0, 60).map((r) => h('div', { class: 'aur-miss' }, icon('link'), h('div', { class: 'aur-miss-txt' }, h('b', {}, r.name || '—'), h('small', { class: 'muted mono' }, `${r.from} → ${r.to}`)))))) : null,
      badN.length ? h('section', { class: 'card' }, h('h3', {}, t('aur.namesT', { n: badN.length })), h('p', { class: 'muted small' }, t('aur.namesSub')),
        h('div', { class: 'aur-list' }, badN.map((b) => h('div', { class: 'aur-miss' }, icon('edit'), h('div', { class: 'aur-miss-txt' }, h('b', {}, `${b.from || '—'} → ${b.to}`), h('small', { class: 'muted mono' }, b.path)))))) : null,
      a.orphans.length ? h('section', { class: 'card' }, h('h3', {}, t('aur.orphansT', { n: a.orphans.length })), h('p', { class: 'muted small' }, t('aur.orphansSub')), h('div', { class: 'aur-list' }, a.orphans.map((o) => h('div', { class: 'aur-miss' }, icon('x'), h('div', { class: 'aur-miss-txt' }, h('b', {}, o.name || '—'), h('small', { class: 'muted mono' }, o.path)))))) : null);
  };

  /** Arreglo automatico al conectar (si esta activado): sin preguntar, con un aviso de lo que hizo. */
  let autoDone = false;
  App.auroraAuto = async () => {
    if (autoDone || !App.state.conn) return;
    autoDone = true;
    try {
      const st = await call(api.settings.get()).catch(() => ({}));
      if (st.auroraAuto === false) return;
      const a = await call(api.aurora.analyze());
      const need = a.orphans.length || a.blockers.length || (a.badNames || []).length || (a.relinks || []).length || a.duplicates.some((g) => g.kind !== 'similar') || a.missing.some((m) => !m.app && !m.risky && m.reason !== 'pending');
      if (!need) return;
      const r = await call(api.aurora.repair({}));
      const n = a.missing.filter((m) => !m.app && !m.risky).length;
      const d = r.dups ? r.dups.moved.length + r.dups.entries : 0;
      App.toast((d ? t('aur.dupsAuto', { n: d }) + ' ' : '') + (r.applied && r.applied.applied ? t('aur.autoNow', { n }) : t('aur.autoLater', { n })));
    } catch (_) { /* sin Aurora o sin base: se mira otra vez la proxima conexion */ }
  };

  /* ---------------- Actualizaciones (TU) ---------------- */
  const tuState = (tu) => (tu.active && tu.live ? 'on' : tu.active ? 'aurora' : tu.live ? 'live' : 'off');
  async function setTu(titleId, id, name) {
    try {
      App.toast(id ? t('tu.activating', { name }) : t('tu.deactivating'));
      const r = await call(api.aurora.setTu({ titleId, id }));
      App.toast(r.applied && r.applied.applied ? t('tu.doneNow') : t('tu.doneLater'));
      return true;
    } catch (err) { App.toast(err.message, true); return false; }
  }
  /** Bloque de TU en la ficha de un juego. */
  App.tuBox = (g) => {
    const box = h('div', { class: 'tu-box' }, h('div', { class: 'tu-head' }, icon('pkg'), h('b', {}, t('tu.title')), h('span', { class: 'muted small' }, t('tu.loading'))));
    const paint = async () => {
      let list;
      try { list = await call(api.aurora.tus({ titleId: g.titleId })); } catch (_) { box.remove(); return; }
      if (!list.length) { box.replaceChildren(h('div', { class: 'tu-head' }, icon('pkg'), h('b', {}, t('tu.title')), h('span', { class: 'muted small' }, t('tu.none')))); return; }
      const act = list.find((x) => x.active);
      box.replaceChildren(
        h('div', { class: 'tu-head' }, icon('pkg'), h('b', {}, t('tu.title')), h('span', { class: `pill ${act ? 'ok' : ''}` }, act ? t('tu.activeIs', { v: act.version }) : t('tu.noneActive'))),
        h('div', { class: 'tu-list' }, list.map((tu) => {
          const st = tuState(tu);
          return h('div', { class: `tu-item ${st}` },
            h('div', { class: 'tu-txt' }, h('b', {}, `TU ${tu.version}`), h('small', { class: 'muted' }, [tu.name, tu.size].filter(Boolean).join(' · ')),
              h('small', { class: 'muted' }, t(`tu.st.${st}`), tu.pendingInAurora ? ` · ${t('tu.pendingAurora')}` : '')),
            tu.active
              ? h('button', { class: 'btn small ghost', onclick: async () => { if (await setTu(g.titleId, null)) paint(); } }, icon('close'), t('tu.deactivate'))
              : h('button', { class: 'btn small primary', onclick: async () => { if (await setTu(g.titleId, tu.id, `TU ${tu.version}`)) paint(); } }, icon('check'), t('tu.activate')));
        })),
        h('p', { class: 'muted small' }, t('tu.how')));
    };
    paint();
    return box;
  };

  /** Consola > Actualizaciones: todas las TU de Aurora. */
  App.tusView = async () => {
    let list;
    try { list = await call(api.aurora.tus({})); } catch (err) { return App.errorBox(err); }
    const lib = App.libraryIndex ? App.libraryIndex() : [];
    const byTid = new Map();
    for (const tu of list) { if (!byTid.has(tu.titleId)) byTid.set(tu.titleId, []); byTid.get(tu.titleId).push(tu); }
    const cards = [...byTid.entries()].map(([tid, tus]) => {
      const g = lib.find((x) => (x.titleId || '').toUpperCase() === tid);
      const act = tus.find((x) => x.active);
      return h('article', { class: 'tu-card' + (act ? ' on' : '') },
        h('div', { class: 'tu-card-cover' }, g ? App.coverEl(g) : h('div', { class: 'np-blank' }, icon('pad'))),
        h('div', { class: 'tu-card-body' },
          h('b', {}, g ? (g.officialName || g.name) : (tus[0].name || tid).replace(/\s*Title Update.*$/i, '')),
          h('span', { class: `pill ${act ? 'ok' : ''}` }, act ? t('tu.activeIs', { v: act.version }) : t('tu.noneActive')),
          h('div', { class: 'tu-chips' }, tus.map((tu) => h('button', { class: `chip-g ${tu.active ? 'on' : ''}`, title: t(`tu.st.${tuState(tu)}`), onclick: async () => { if (await setTu(tid, tu.active ? null : tu.id, `TU ${tu.version}`)) App.go('consola', 'tus'); } }, `TU ${tu.version}${tu.active ? ' ✓' : ''}`)))));
    });
    return h('div', { class: 'tus' },
      h('section', { class: 'card' }, h('h3', {}, t('tu.viewTitle')), h('p', { class: 'muted' }, t('tu.viewSub')), h('p', { class: 'muted small' }, t('tu.summary', { n: byTid.size, a: list.filter((x) => x.active).length }))),
      cards.length ? h('div', { class: 'tu-grid' }, cards) : h('div', { class: 'empty' }, icon('pkg'), h('h3', {}, t('tu.noneAll'))));
  };

  /** Resumen de TU activas para el inicio (lista corta). */
  App.activeTus = async () => {
    try { return (await call(api.aurora.tus({}))).filter((x) => x.active); } catch (_) { return null; }
  };
})();
