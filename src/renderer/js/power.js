'use strict';
/*
 * Encender la Xbox 360 desde la app. La consola apagada solo escucha el boton y el receptor de infrarrojos (la red esta
 * apagada: no hay «Wake on LAN»), asi que se le manda la orden de encender del mando multimedia por infrarrojos:
 *  - con el emisor de infrarrojos del telefono (muchos Xiaomi, Redmi, POCO, Huawei), o
 *  - con un emisor de infrarrojos en la red (un ESP8266/ESP32 con Tasmota, de pocos dolares) delante de la consola,
 *    que sirve desde el PC y desde cualquier movil.
 * Tambien: que consola es (placa, modelo, kernel, chip) leido de xbdm cuando esta encendida.
 */
(() => {
  const { api, h, t, call, icon } = App;

  async function config() {
    const [cfg, phone] = await Promise.all([call(api.power.config({})).catch(() => ({})), call(api.power.phoneInfo()).catch(() => ({ hasEmitter: false }))]);
    // por defecto: el telefono si tiene emisor
    const method = cfg.method || (phone.hasEmitter ? 'phone' : null);
    return { ...cfg, method, phone };
  }

  /** Enciende la consola. Devuelve true si se envio la orden. */
  App.powerOn = async ({ setupIfNeeded = true } = {}) => {
    const c = await config();
    if (!c.method || (c.method === 'phone' && !c.phone.hasEmitter) || (c.method === 'tasmota' && !c.host)) {
      if (setupIfNeeded) App.powerSetup();
      return false;
    }
    try {
      if (c.method === 'phone') {
        const p = await call(api.power.irPattern({ cmd: c.cmd || 'on' }));
        await call(api.power.phoneSend(p));
      } else {
        await call(api.power.wake({ cmd: c.cmd || 'on' }));
      }
    } catch (err) { App.toast(err.message, true); return false; }
    App.toast(t('pon.sent'));
    // se espera a que responda y se conecta sola
    call(api.power.waitOn({})).then((r) => {
      if (!r.on) { App.toast(t('pon.noAnswer'), true); return; }
      App.toast(t('pon.on', { s: r.seconds }));
      if (!App.state.conn && App.retryConnect) App.retryConnect();
    }).catch(() => {});
    return true;
  };

  /** Configurar como se enciende. */
  App.powerSetup = async () => {
    const c = await config();
    App.sheet((close) => {
      let method = c.method || (c.phone.hasEmitter ? 'phone' : 'tasmota');
      let cmd = c.cmd || 'on';
      const hostIn = h('input', { value: c.host || '', placeholder: '192.168.0.50', spellcheck: 'false', inputmode: 'url' });
      const opt = (k, ic, title, sub, disabled) => h('button', { class: 'pon-opt' + (method === k ? ' on' : ''), disabled: !!disabled, onclick: (e) => { method = k; e.currentTarget.parentNode.querySelectorAll('.pon-opt').forEach((b) => b.classList.toggle('on', b === e.currentTarget)); hostRow.hidden = k !== 'tasmota'; } },
        icon(ic), h('div', {}, h('b', {}, title), h('small', {}, sub)));
      const hostRow = h('label', { class: 'field', hidden: method !== 'tasmota' }, h('span', {}, t('pon.hostLabel')), hostIn, h('small', { class: 'muted' }, t('pon.hostHelp')));
      const cmdSel = h('div', { class: 'seg' }, [['on', t('pon.cmdOn')], ['toggle', t('pon.cmdToggle')]].map(([k, l]) => h('button', { class: cmd === k ? 'on' : '', onclick: (e) => { cmd = k; e.currentTarget.parentNode.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === e.currentTarget)); } }, l)));
      const save = async () => { await call(api.power.config({ set: { method, host: hostIn.value.trim(), cmd } })); };
      return h('div', { class: 'pon-sheet' },
        h('h2', {}, t('pon.title')),
        h('p', { class: 'muted' }, t('pon.sub')),
        h('div', { class: 'pon-opts' },
          opt('phone', 'phone', t('pon.phone'), c.phone.hasEmitter ? t('pon.phoneYes') : (App.isAndroid ? t('pon.phoneNo') : t('pon.phonePc')), !c.phone.hasEmitter),
          opt('tasmota', 'tv', t('pon.blaster'), t('pon.blasterSub'))),
        hostRow,
        h('p', { class: 'muted small' }, t('pon.cmdHelp')), cmdSel,
        h('div', { class: 'dialog-actions' },
          h('button', { class: 'btn ghost', onclick: close }, t('common.close')),
          h('button', { class: 'btn', onclick: async () => { await save(); App.toast(t('pon.saved')); } }, t('pon.save')),
          h('button', { class: 'btn primary', onclick: async () => { await save(); close(); App.powerOn({ setupIfNeeded: false }); } }, icon('power'), t('pon.try'))),
        h('details', { class: 'pon-help' }, h('summary', {}, t('pon.whyT')), h('p', { class: 'small' }, t('pon.why')), h('p', { class: 'small' }, t('pon.diy'))));
    });
  };

  /** Que consola es: placa, modelo, kernel, chip. */
  App.identityBox = () => {
    const box = h('div', { class: 'ident' }, h('p', { class: 'muted small' }, t('tu.loading')));
    call(api.power.identity({ refresh: !!App.state.xbdm })).then((id) => {
      if (!id) { box.replaceChildren(h('p', { class: 'muted small' }, t('ident.none'))); return; }
      const row = (k, v) => (v ? h('div', { class: 'ident-row' }, h('span', { class: 'muted' }, t(k)), h('b', {}, v)) : null);
      box.replaceChildren(
        row('ident.model', id.model), row('ident.board', id.board), row('ident.mod', id.modType), row('ident.glitch', id.glitchCompatible),
        row('ident.kernel', id.kernel ? `${id.kernel}${/17559/.test(id.kernel) ? ` (${t('ident.latest')})` : ''}` : null), row('ident.name', id.name), row('ident.id', id.consoleId),
        h('p', { class: 'muted small' }, t('ident.note')));
    }).catch(() => box.replaceChildren(h('p', { class: 'muted small' }, t('ident.none'))));
    return box;
  };
})();
