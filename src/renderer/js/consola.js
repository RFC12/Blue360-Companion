'use strict';
/* Consola: informacion completa, reinicio, xbdm, skin de Aurora y ajustes de DashLaunch (launch.ini). */
(() => {
  const { api, h, t, call, icon } = App;
  const TABS = [['info', 'cons.tInfo'], ['dashlaunch', 'cons.tDash'], ['skin', 'cons.tSkin']];
  let tab = 'info';

  function row(label, value, mono) { return h('div', { class: 'status-row' }, h('span', { class: 'muted' }, label), h('span', { class: mono ? 'mono' : '' }, value === null || value === undefined || value === '' ? '—' : value)); }

  async function rebootFlow(cold = true) {
    if (!App.state.xbdm) { App.explainXbdm(); return; }
    const ok = await App.confirm(t(cold ? 'cons.rebootQ' : 'cons.dashQ'), t(cold ? 'cons.rebootBody' : 'cons.dashBody'), t(cold ? 'cons.reboot' : 'cons.restartDash'), { danger: cold });
    if (!ok) return;
    try {
      if (cold) { await call(api.consola.reboot({ cold: true })); App.toast(t('cons.rebooting')); setTimeout(() => App.showConnect(), 1200); }
      else { await call(api.consola.restartDash()); App.toast(t('cons.dashRestarting')); }
    } catch (err) { App.toast(err.message, true); }
  }
  App.rebootFlow = rebootFlow;

  async function enableXbdm(info) {
    let localPath = null;
    if (!info.xbdmFile) {
      localPath = await call(api.consola.pickXbdm());
      if (!localPath) return;
    }
    const ok = await App.confirm(t('cons.xbdmQ'), t('cons.xbdmBody', { ini: info.iniPath || 'launch.ini' }), t('cons.xbdmDo'));
    if (!ok) return;
    try {
      const r = await call(api.consola.enableXbdm({ localPath }));
      App.sheet((close) => h('div', {}, h('h3', {}, r.already ? t('cons.xbdmAlready') : t('cons.xbdmDone', { slot: r.slot })),
        h('p', { class: 'muted' }, t('cons.xbdmAfter')),
        h('div', { class: 'dialog-actions' }, h('button', { class: 'btn ghost', onclick: () => { close(); App.go('blue360', 'plugins'); } }, t('xbdm.toPlugins')), h('button', { class: 'btn primary', onclick: close }, t('common.ok')))));
    } catch (err) { App.toast(err.message, true); }
  }

  /* ---------- Informacion ---------- */
  async function infoView() {
    const info = await call(api.consola.info());
    const x = info.xbdm;
    const sys = (x && x.system) || {};
    const head = h('section', { class: 'cons-hero card' },
      h('div', { class: 'orb small', 'aria-hidden': 'true' }, h('div', { class: 'orb-ring' }, h('i'), h('i'), h('i'), h('i')), h('img', { class: 'orb-logo', src: 'assets/logo.svg', alt: '' })),
      h('div', { class: 'grow' },
        h('div', { class: 'hero-kicker mono' }, info.host),
        h('h2', {}, (x && x.name) || t('cons.myConsole')),
        h('div', { class: 'hero-chips' },
          h('span', { class: 'hchip on' }, h('i', { class: 'dot on' }), t('home2.ftpOn')),
          h('span', { class: 'hchip' + (x ? ' on' : ' warn') }, h('i', { class: 'dot' + (x ? ' on' : '') }), x ? t('xbdm.on') : t('xbdm.off')),
          sys.krnl ? h('span', { class: 'hchip' }, `Kernel ${sys.krnl}`) : null)),
      h('div', { class: 'toolbar' },
        x ? null : h('button', { class: 'btn primary', onclick: () => enableXbdm(info) }, icon('bolt'), t('cons.xbdmEnable')),
        h('button', { class: 'btn', disabled: !x, title: x ? '' : t('cons.needXbdm'), onclick: () => rebootFlow(false) }, icon('refresh'), t('cons.restartDash')),
        h('button', { class: 'btn danger', disabled: !x, title: x ? '' : t('cons.needXbdm'), onclick: () => rebootFlow(true) }, icon('bolt'), t('cons.reboot'))));

    const drives = h('div', { class: 'card cons-card' }, h('h3', {}, t('cons.drives')),
      x && x.drives && x.drives.length
        ? x.drives.map((d) => {
          const used = d.total ? 1 - d.free / d.total : 0;
          return h('div', { class: 'drive-row' }, h('div', { class: 'status-row' }, h('b', {}, d.name), h('span', { class: 'muted' }, t('cons.free', { free: App.size(d.free), total: App.size(d.total) }))),
            h('div', { class: 'bar' + (used > 0.9 ? ' full' : '') }, h('i', { style: `width:${(used * 100).toFixed(1)}%` })));
        })
        : [h('div', { class: 'chips' }, info.drives.map((d) => h('span', { class: 'chip on' }, d))), h('p', { class: 'muted', style: 'font-size:12.5px' }, t('cons.spaceNeedsXbdm'))]);

    const system = h('div', { class: 'card cons-card' }, h('h3', {}, t('cons.system')),
      row(t('cons.kernel'), sys.krnl || sys.basekrnl, true),
      row(t('cons.type'), x && x.consoleType ? x.consoleType : sys.type),
      row(t('cons.platform'), sys.platform),
      row('xbdm', x ? (x.xbdmVersion || t('xbdm.on')) : (info.xbdmFile ? t('cons.xbdmFileNotLoaded') : t('xbdm.off'))),
      row('JRPC2', info.jrpcFile ? t('cons.present') : '—'),
      row(t('cons.gamesLib'), String(info.games)));

    const config = h('div', { class: 'card cons-card' }, h('h3', {}, 'DashLaunch'),
      row('launch.ini', info.iniPath, true),
      row(t('cons.dashboard'), info.dashboard, true),
      row(t('cons.dlFolder'), info.dashlaunchDirs.join(', ')),
      row(t('cons.auroraFolder'), info.auroraDirs.join(', ')),
      h('div', { class: 'section-title', style: 'margin:14px 0 6px;font-size:15px' }, 'plugins'),
      info.plugins.length ? info.plugins.map((p) => row(p.key, p.value || t('cons.empty'), true)) : h('p', { class: 'muted' }, t('cons.noPlugins')),
      h('div', { class: 'toolbar', style: 'margin-top:10px' }, h('button', { class: 'btn ghost', onclick: () => App.go('consola', 'dashlaunch') }, icon('gear'), t('cons.editDl')), h('button', { class: 'btn ghost', onclick: () => App.go('blue360', 'plugins') }, icon('chip'), t('cons.memmap'))));

    return h('div', {}, head, h('div', { class: 'cons-grid' }, drives, system, config));
  }

  /* ---------- DashLaunch ---------- */
  async function dashView() {
    const r = await call(api.consola.dlRead());
    const pending = new Map();
    const saveBtn = h('button', { class: 'btn primary', disabled: true }, icon('check'), t('cons.save'));
    const count = h('span', { class: 'muted' });
    const mark = () => { saveBtn.disabled = !pending.size; count.textContent = pending.size ? t('cons.pending', { n: pending.size }) : ''; };
    const groups = {};
    for (const o of r.options) (groups[o.group] = groups[o.group] || []).push(o);
    const blocks = Object.entries(groups).map(([g, opts]) => h('section', { class: 'card cons-card' }, h('h3', {}, r.groups[g] || g),
      opts.map((o) => {
        let ctl;
        if (o.type === 'bool') {
          const cb = h('input', { type: 'checkbox', checked: !!o.value, 'aria-label': o.key });
          cb.addEventListener('change', () => { if (cb.checked === !!o.value) pending.delete(o.key); else pending.set(o.key, { section: o.section, key: o.key, value: cb.checked }); mark(); });
          ctl = h('label', { class: 'switch' }, cb, h('span'));
        } else {
          const inp = h('input', { value: o.value || '', spellcheck: 'false', placeholder: o.type === 'path' ? 'Hdd:\\Carpeta\\default.xex' : '', style: 'width:300px' });
          inp.addEventListener('input', () => { if (inp.value === (o.value || '')) pending.delete(o.key); else pending.set(o.key, { section: o.section, key: o.key, value: inp.value.trim() }); mark(); });
          ctl = inp;
        }
        return h('div', { class: 'opt' }, h('div', {}, h('div', {}, h('b', {}, o.title), ' ', h('span', { class: 'mono muted' }, o.key), o.present ? null : h('span', { class: 'pill' }, t('cons.notSet'))), h('div', { class: 'muted opt-desc' }, o.desc)), ctl);
      })));
    saveBtn.addEventListener('click', async () => {
      const list = [...pending.values()];
      const body = h('div', {}, h('p', {}, t('cons.saveBody', { ini: r.iniPath })), h('ul', { class: 'mono' }, list.map((c) => h('li', {}, `${c.key} = ${typeof c.value === 'boolean' ? c.value : c.value || '(vacío)'}`))));
      if (!(await App.confirm(t('cons.saveQ', { n: list.length }), body, t('cons.save')))) return;
      try {
        await call(api.consola.dlApply(list));
        App.toast(t('cons.saved'));
        if (App.state.xbdm && await App.confirm(t('cons.applyQ'), t('cons.applyBody'), t('cons.reboot'))) { await call(api.consola.reboot({ cold: true })); App.toast(t('cons.rebooting')); setTimeout(() => App.showConnect(), 1200); return; }
        App.go('consola', 'dashlaunch');
      } catch (err) { App.toast(err.message, true); }
    });
    return h('div', {},
      h('div', { class: 'page-head' }, h('div', {}, h('h2', {}, 'DashLaunch'), h('p', {}, t('cons.dlSub', { ini: r.iniPath }))), h('span', { class: 'grow' }), h('div', { class: 'toolbar' }, count, saveBtn)),
      h('div', { class: 'callout info' }, icon('info'), h('div', {}, h('b', {}, t('cons.dlSafeTitle')), h('p', {}, t('cons.dlSafe')))),
      h('div', { class: 'cons-opts' }, blocks),
      r.other.length ? h('section', { class: 'card cons-card' }, h('h3', {}, t('cons.other')), r.other.map((e) => row(`[${e.section}] ${e.key}`, e.value, true))) : null);
  }

  /* ---------- Skin de Aurora ---------- */
  async function skinView() {
    const s = await call(api.consola.skin());
    const cur = (s.current || '').toLowerCase();
    const apply = async (file) => {
      const ok = await App.confirm(t('cons.skinQ', { name: file || t('cons.skinDefault') }), t('cons.skinBody'), t('cons.skinUse'));
      if (!ok) return;
      try {
        await call(api.consola.setSkin(file));
        App.toast(t('cons.skinSet', { name: file || t('cons.skinDefault') }));
        if (App.state.xbdm && await App.confirm(t('cons.dashQ'), t('cons.skinRestart'), t('cons.restartDash'))) await call(api.consola.restartDash());
        App.go('consola', 'skin');
      } catch (err) { App.toast(err.message, true); }
    };
    const cards = s.skins.map((k, i) => {
      const on = k.name.toLowerCase() === cur;
      const hue = [...k.name].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
      return h('div', { class: 'card skin-card' + (on ? ' on' : ''), style: `animation-delay:${i * 30}ms` },
        h('div', { class: 'skin-art', style: `--h:${hue}` }, icon('palette'), on ? h('span', { class: 'eyebrow-pill' }, t('cons.skinActive')) : null),
        h('b', {}, k.name.replace(/\.xzp$/i, '')), h('span', { class: 'muted mono', style: 'font-size:12px' }, App.size(k.size)),
        h('button', { class: on ? 'btn ghost' : 'btn primary', disabled: on, onclick: () => apply(k.name) }, on ? t('cons.skinInUse') : t('cons.skinUse')));
    });
    return h('div', {},
      h('div', { class: 'page-head' }, h('div', {}, h('h2', {}, t('cons.skinTitle')), h('p', {}, t('cons.skinSub', { dir: s.auroraDir }))), h('span', { class: 'grow' }),
        h('div', { class: 'toolbar' }, h('button', { class: 'btn ghost', onclick: () => App.go('store') }, icon('store'), t('cons.moreSkins')), h('button', { class: 'btn ghost', disabled: !s.current, onclick: () => apply('') }, t('cons.skinToDefault')))),
      h('div', { class: 'card cons-card' }, row(t('cons.skinCurrent'), s.found ? (s.current || t('cons.skinDefault')) : t('cons.skinUnknown')), row(t('cons.skinDb'), s.db, true)),
      !s.db ? h('div', { class: 'callout' }, icon('warn'), h('div', {}, h('b', {}, t('cons.noDb')))) : null,
      cards.length ? h('div', { class: 'skin-grid' }, cards) : h('div', { class: 'empty' }, icon('palette'), h('h3', {}, t('cons.noSkins')), h('p', {}, t('cons.noSkinsSub'))));
  }

  const SUB = { info: infoView, dashlaunch: dashView, skin: skinView };
  App.views.consola = async (arg) => {
    if (arg && SUB[arg]) tab = arg;
    App.dropTarget = null;
    const content = h('div', {}, App.loading());
    const bar = h('div', { class: 'subpivot' }, TABS.map(([k, label]) => h('button', { class: tab === k ? 'on' : '', onclick: () => App.go('consola', k) }, t(label))));
    SUB[tab]().then((n) => content.replaceChildren(n)).catch((err) => content.replaceChildren(App.errorBox(err)));
    return h('div', {}, bar, content);
  };
})();
