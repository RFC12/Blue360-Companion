'use strict';
/* Español latino en los juegos de PC (solo escritorio: trabaja con los juegos de Steam de este equipo). */
(() => {
  const { api, h, t, call, icon } = App;
  const LANG = { spanish: 'Español - España', latam: 'Español - Latinoamérica', english: 'English' };

  App.views.latino = async (arg) => {
    const d = await call(api.latino.list());
    const en = App.state.lang !== 'es';
    const mine = d.games.filter((g) => g.installed);
    const rest = d.games.filter((g) => !g.installed);
    const reload = arg && arg.reload ? arg.reload : () => { if (App.state.current === 'latino') App.go('latino'); };

    function askPass() {
      return new Promise((resolve) => {
        App.sheet((close) => {
          const i = h('input', { type: 'password', autocomplete: 'off', 'aria-label': t('lat.pass') });
          const go = () => { const v = i.value; resolve(v || null); close(); };
          i.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
          setTimeout(() => i.focus(), 60);
          return h('div', {}, h('label', { class: 'field' }, h('span', {}, t('lat.pass')), i),
            h('div', { class: 'dialog-actions' }, h('button', { class: 'btn ghost', onclick: () => { resolve(null); close(); } }, t('common.cancel')), h('button', { class: 'btn primary', onclick: go }, t('lat.passGo'))));
        }, { onClose: () => resolve(null) });
      });
    }

    function card(g) {
      const s = g.installed;
      const bar = h('p', { class: 'lat-prog', role: 'status', hidden: true });
      const errBox = h('div', {});
      const btns = h('div', { class: 'lat-btns' });
      const busy = (on) => btns.querySelectorAll('button').forEach((b) => { b.disabled = on; });
      const run = async (fn) => { busy(true); errBox.textContent = ''; try { await fn(); } catch (e) { errBox.replaceChildren(App.errorBox(e)); } finally { busy(false); bar.hidden = true; } };

      async function install(kind) {
        const source = await call(api.latino.pick(kind));
        if (!source) return;
        const off = api.latino.onProgress((p) => {
          if (p.id !== g.id) return;
          bar.hidden = false;
          bar.textContent = p.step === 'extract' ? t('lat.extract') + (p.total ? ` ${Math.min(100, Math.round(p.done / p.total * 100))} %` : '') : t('lat.copy', { a: p.done, b: p.total });
        });
        try {
          let password; let r;
          for (;;) {
            try { r = await call(api.latino.install({ id: g.id, source, password })); break; } catch (e) {
              if (e.code !== 'NEEDS_PASSWORD' && e.code !== 'BAD_PASSWORD') throw e;
              password = await askPass(); if (!password) return;
            }
          }
          App.toast(t('lat.installed', { n: r.installed }) + (r.skipped.length ? `. ${t('lat.skipped', { n: r.skipped.length })}` : ''));
          reload();
        } finally { off(); }
      }

      if (s) {
        if (g.group === 'auto' && !s.configured) btns.append(h('button', { class: 'btn primary', onclick: () => run(async () => { await call(api.latino.configure(g.id)); App.toast(t('lat.done', { g: g.name })); reload(); }) }, icon('check'), t('lat.activate')));
        if (g.group === 'pack') btns.append(h('button', { class: 'btn' + (s.pack ? '' : ' primary'), onclick: () => run(() => install('file')) }, icon('pkg'), t('lat.file')), h('button', { class: 'btn', onclick: () => run(() => install('folder')) }, icon('folder'), t('lat.folder')));
        if (g.group !== 'none') btns.append(h('button', { class: 'btn', onclick: () => run(() => call(api.latino.launch(g.id))) }, icon('play'), t('lat.play')));
        if (s.pack) btns.append(h('button', { class: 'btn ghost', onclick: async () => { if (await App.confirm(t('lat.undoQ', { g: g.name }), t('lat.undoB'), t('lat.undo'))) run(async () => { await call(api.latino.undo(g.id)); App.toast(t('lat.undone')); reload(); }); } }, t('lat.undo')));
      }
      const on = s && (s.configured || (g.group === 'pack' && s.pack));
      return h('article', { class: `card lat-card${s ? '' : ' off'}`, 'data-id': g.id },
        h('header', {}, h('h3', {}, g.name), h('span', { class: `badge${on ? ' lat-on' : ''}` }, on ? t('lat.active') : t(`lat.g.${g.group}`))),
        h('p', {}, en ? g.en : g.es),
        s && !s.langOk ? h('p', { class: 'lat-warn' }, icon('warn'), h('span', {}, t('lat.lang', { l: LANG[s.language] || s.language || '?' })), h('button', { class: 'link-btn', onclick: () => call(api.latino.properties(g.id)) }, t('lat.openSteam'))) : null,
        s && s.pack && g.group === 'pack' ? h('p', { class: 'muted small' }, t('lat.packOk', { n: s.pack.files })) : null,
        bar, errBox, btns.childNodes.length ? btns : null,
        h('button', { class: 'link-btn small', onclick: () => api.app.open(g.source) }, t('lat.source'), icon('link')));
    }

    return h('div', { class: 'latino' },
      App.pageHead(t('lat.title'), t('lat.sub')),
      h('div', { class: 'section-title' }, t('lat.yours')),
      mine.length ? h('div', { class: 'lat-grid' }, mine.map(card)) : h('p', { class: 'muted' }, t('lat.yoursNone')),
      h('div', { class: 'section-title' }, t('lat.rest')),
      h('div', { class: 'lat-grid' }, rest.map(card)),
      h('p', { class: 'muted small lat-note' }, t('lat.note')));
  };

  /** Sin consola: la misma pantalla en una hoja, desde la ventana de conexion. */
  App.latinoSheet = () => App.sheet((close) => {
    const box = h('div', { class: 'lat-sheet' }, App.loading());
    const paint = async () => { try { box.replaceChildren(h('div', { class: 'dialog-actions' }, h('button', { class: 'btn ghost', onclick: close }, t('common.close'))), await App.views.latino({ reload: paint })); } catch (e) { box.replaceChildren(App.errorBox(e)); } };
    paint();
    return box;
  });
  document.getElementById('latinoBtn').addEventListener('click', App.latinoSheet);
})();
