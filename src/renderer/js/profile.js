'use strict';
/*
 * Perfil y logros: imagen de jugador, gamertag, gamerscore, juegos jugados con su progreso y la lista de logros de
 * cada juego (con sus iconos). Todo se lee del perfil de la consola, solo lectura.
 */
(() => {
  const { api, h, t, call, icon } = App;
  let cache = null; let cacheAt = 0;

  App.profiles = async (force = false) => {
    if (!force && cache && Date.now() - cacheAt < 60000) return cache;
    cache = await call(api.profile.list());
    cacheAt = Date.now();
    return cache;
  };
  const pic = (p, cls = 'gamerpic') => (p && p.gamerpic ? h('img', { class: cls, src: p.gamerpic, alt: '' }) : h('div', { class: `${cls} ph` }, icon('pad')));
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

  /** Tarjeta de perfil para Inicio (y el modo consola). */
  App.profileCard = () => {
    const box = h('button', { class: 'profile-card', onclick: () => App.go('profile') }, h('div', { class: 'gamerpic ph' }, icon('pad')), h('div', { class: 'pc-text' }, h('b', {}, '…')));
    App.profiles().then((list) => {
      const p = (list || []).find((x) => !x.error) || null;
      if (!p) { box.hidden = true; return; }
      box.replaceChildren(pic(p), h('div', { class: 'pc-text' }, h('b', {}, p.gamertag), h('span', { class: 'gs' }, `${p.gamerscore} G`), h('span', { class: 'muted small' }, t('prof.summary', { a: p.achievements, n: p.titles.length }))), icon('fwd'));
    }).catch(() => { box.hidden = true; });
    return box;
  };

  App.profileGameSheet = (p, tt) => gameSheet(p, tt);
  async function gameSheet(p, tt) {
    App.sheet((close) => {
      const body = h('div', { class: 'ach-list' }, App.loading());
      call(api.profile.game({ xuid: p.xuid, titleId: tt.titleId })).then((g) => {
        if (!g.played || !g.list.length) { body.replaceChildren(h('p', { class: 'muted' }, t('prof.noAch'))); return; }
        body.replaceChildren(...g.list.map((a) => h('div', { class: `ach-row${a.unlocked ? ' got' : ''}` },
          h('div', { class: 'ach-icon sm' }, a.icon ? h('img', { src: a.icon, alt: '', loading: 'lazy' }) : icon('medal')),
          h('div', { class: 'ach-text' }, h('strong', {}, a.name || t('ach.secret')), h('span', { class: 'muted' }, a.description || ''),
            a.unlockedAt ? h('span', { class: 'muted small' }, new Date(a.unlockedAt).toLocaleDateString()) : null),
          h('span', { class: 'ach-gs' }, `${a.gamerscore} G`))));
      }).catch((err) => body.replaceChildren(App.errorBox(err)));
      return h('div', { class: 'ach-sheet' },
        h('div', { class: 'ach-head' }, h('div', {}, h('h2', {}, tt.name), h('p', { class: 'muted' }, t('prof.progress', { u: tt.unlocked, n: tt.total, g: tt.gamerscore, gt: tt.gamerscoreTotal })))),
        h('div', { class: 'ach-bar' }, h('i', { style: `width:${pct(tt.unlocked, tt.total)}%` })), body,
        h('div', { class: 'dialog-actions' }, h('button', { class: 'btn ghost', onclick: close }, t('common.close'))));
    });
  }

  App.views.profile = async () => {
    const list = await App.profiles(true);
    const ok = list.filter((p) => !p.error);
    const inUse = list.filter((p) => p.inUse).length;
    const root = h('div', {}, App.pageHead(t('prof.title'), t('prof.sub')));
    if (inUse) root.append(h('div', { class: 'callout' }, icon('info'), h('div', {}, h('p', {}, t('prof.inUse', { n: inUse })))));
    if (!ok.length) { root.append(h('div', { class: 'empty' }, icon('pad'), h('h3', {}, t('prof.none')), h('p', {}, t('prof.noneSub')))); return root; }
    for (const p of ok) {
      const games = h('div', { class: 'prof-games' }, ...p.titles.map((tt) => {
        const row = h('button', { class: 'prof-game', 'data-key': `${p.xuid}:${tt.titleId}`, onclick: () => gameSheet(p, tt) },
          h('div', { class: 'pg-cover' }), h('div', { class: 'pg-text' }, h('b', {}, tt.name), h('span', { class: 'muted small' }, t('prof.progress', { u: tt.unlocked, n: tt.total, g: tt.gamerscore, gt: tt.gamerscoreTotal })),
            h('div', { class: 'ach-bar' }, h('i', { style: `width:${pct(tt.unlocked, tt.total)}%` }))));
        const cov = App.coverEl({ titleId: tt.titleId, name: tt.name });
        row.firstChild.append(cov);
        return row;
      }));
      root.append(h('section', { class: 'prof' },
        h('div', { class: 'prof-head' }, pic(p, 'gamerpic big'), h('div', {}, h('h2', {}, p.gamertag), h('div', { class: 'gs big' }, `${p.gamerscore} G`),
          h('p', { class: 'muted' }, t('prof.summary', { a: p.achievements, n: p.titles.length })))),
        p.titles.length ? games : h('p', { class: 'muted' }, t('prof.noGames'))));
    }
    return root;
  };
})();
