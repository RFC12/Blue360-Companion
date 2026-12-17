'use strict';
/* Avisos de nueva version: novedades del Release, descarga con progreso e instalacion con reinicio automatico. */
(() => {
  const { api, h, t, call, icon, $ } = App;

  /** Markdown sencillo -> nodos (nunca HTML): titulos, listas, negrita y codigo. */
  function md(text) {
    const box = h('div', { class: 'md' });
    let list = null;
    const inline = (s) => {
      const out = [];
      const re = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
      let last = 0; let m;
      while ((m = re.exec(s))) {
        out.push(s.slice(last, m.index));
        const tok = m[0];
        if (tok.startsWith('**')) out.push(h('b', {}, tok.slice(2, -2)));
        else if (tok.startsWith('`')) out.push(h('code', {}, tok.slice(1, -1)));
        else out.push(tok.replace(/^\[([^\]]+)\].*$/, '$1'));
        last = m.index + tok.length;
      }
      out.push(s.slice(last));
      return out;
    };
    for (const raw of String(text || '').split(/\r?\n/)) {
      const line = raw.trimEnd();
      if (/^\s*[-*]\s+/.test(line)) {
        if (!list) { list = h('ul'); box.append(list); }
        list.append(h('li', {}, inline(line.replace(/^\s*[-*]\s+/, ''))));
        continue;
      }
      list = null;
      if (!line.trim()) continue;
      if (/^#{1,6}\s/.test(line)) box.append(h('h4', {}, inline(line.replace(/^#+\s*/, ''))));
      else box.append(h('p', {}, inline(line)));
    }
    return box;
  }
  App.md = md;

  let info = null;
  function badge() {
    const b = $('#updateBadge');
    if (!b) return;
    b.hidden = !(info && info.available);
    if (info && info.available) b.lastChild.textContent = t('upd.badge', { v: info.version });
  }

  App.showUpdate = () => {
    if (!info || !info.available) return;
    App.sheet((close) => {
      const bar = h('div', { class: 'bar', hidden: true }, h('i'));
      const status = h('div', { class: 'muted mono', style: 'min-height:18px' });
      const go = h('button', { class: 'btn primary big' }, icon('download'), info.mode === 'auto' ? t('upd.now') : t('upd.download'));
      const later = h('button', { class: 'btn ghost', onclick: close }, t('upd.later'));
      go.addEventListener('click', async () => {
        if (info.mode !== 'auto') { api.app.open(info.url || 'https://github.com/RFC12/Blue360-Companion/releases/latest'); return; }
        go.disabled = true; later.disabled = true;
        bar.hidden = false;
        status.textContent = t('upd.downloading');
        const off = api.update.on((p) => {
          if (p.state === 'progress') {
            bar.firstChild.style.width = `${p.percent.toFixed(1)}%`;
            status.textContent = `${App.size(p.transferred)} / ${App.size(p.total)} · ${App.size(Math.round(p.bytesPerSecond))}/s`;
          } else if (p.state === 'ready') {
            off();
            bar.firstChild.style.width = '100%';
            status.textContent = t('upd.restarting');
            setTimeout(async () => {
              try { await call(api.update.install()); } catch (err) { status.textContent = err.message; go.disabled = false; later.disabled = false; }
            }, 900);
          } else if (p.state === 'error') {
            off();
            status.textContent = p.error;
            go.disabled = false; later.disabled = false;
          }
        });
        try { await call(api.update.download()); } catch (err) { status.textContent = err.message; go.disabled = false; later.disabled = false; }
      });
      return h('div', { class: 'update-sheet' },
        h('div', { class: 'update-hero' },
          h('div', { class: 'orb small', 'aria-hidden': 'true' }, h('div', { class: 'orb-ring' }, h('i'), h('i'), h('i'), h('i')), h('img', { class: 'orb-logo', src: 'assets/logo.svg', alt: '' })),
          h('div', {}, h('div', { class: 'eyebrow-pill' }, t('upd.new')), h('h2', {}, `360 Companion ${info.version}`),
            h('p', { class: 'muted' }, t('upd.from', { cur: info.current }) + (info.date ? ` · ${info.date.slice(0, 10)}` : '')))),
        h('div', { class: 'update-notes' }, info.notes ? md(info.notes) : h('p', { class: 'muted' }, t('upd.noNotes'))),
        info.mode !== 'auto' ? h('p', { class: 'muted', style: 'font-size:12.5px' }, t(info.portable ? 'upd.portable' : 'upd.manual')) : null,
        bar, status,
        h('div', { class: 'dialog-actions' }, later, go));
    });
  };

  App.checkUpdates = async ({ silent = true } = {}) => {
    try {
      info = await call(api.update.check());
      badge();
      if (info.available && !silent) App.showUpdate();
      if (info.available && silent && sessionStorage.getItem('upd-shown') !== info.version) {
        try { sessionStorage.setItem('upd-shown', info.version); } catch (_) { /* nada */ }
        App.showUpdate();
      }
      if (!info.available && !silent) App.toast(t('upd.upToDate', { v: info.current }));
      return info;
    } catch (err) {
      if (!silent) App.toast(t('upd.checkFail', { err: err.message }), true);
      return null;
    }
  };
})();
