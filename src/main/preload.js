'use strict';
/* Puente minimo entre la interfaz y el proceso principal: solo estas funciones, nada de Node en la ventana. */
const { contextBridge, ipcRenderer, webUtils, webFrame } = require('electron');

const call = (ch, ...args) => ipcRenderer.invoke(ch, ...args);
const on = (ch, fn) => {
  const h = (_e, payload) => fn(payload);
  ipcRenderer.on(ch, h);
  return () => ipcRenderer.removeListener(ch, h);
};

contextBridge.exposeInMainWorld('companion', {
  latino: {
    list: () => call('latino:list'), configure: (id) => call('latino:configure', id), launch: (id) => call('latino:launch', id), undo: (id) => call('latino:undo', id), properties: (id) => call('latino:properties', id),
    pick: (kind) => call('latino:pick', kind), install: (o) => call('latino:install', o), onProgress: (fn) => on('latino', fn),
  },
  settings: {
    get: () => call('settings:get'), lang: (l) => call('settings:lang', l), forget: (h) => call('settings:forget', h),
    set: (key, value) => call('settings:set', { key, value }),
  },
  discover: { scan: () => call('discover:scan'), onFound: (f) => on('discover:found', f), onProgress: (f) => on('discover:progress', f) },
  ftp: { find: (o) => call('ftp:find', o),
    connect: (o) => call('ftp:connect', o), auto: () => call('ftp:auto'), disconnect: () => call('ftp:disconnect'), list: (d) => call('ftp:list', d),
    log: () => call('ftp:log'), logOpen: () => call('ftp:logOpen'),
  },
  console: { status: () => call('console:status') },
  plugins: { inspect: () => call('plugins:inspect'), toggle: (o) => call('plugins:toggle', o) },
  releases: { list: () => call('releases:list') },
  install: {
    release: (r) => call('install:release', r),
    pickFiles: () => call('install:pickFiles'),
    files: (o) => call('install:files', o),
    onStep: (f) => on('install:step', f),
    onDownload: (f) => on('install:download', f),
  },
  logs: { list: () => call('logs:list'), read: (p) => call('logs:read', p), save: (o) => call('logs:save', o) },
  files: {
    mkdir: (p) => call('files:mkdir', p), rename: (o) => call('files:rename', o), remove: (o) => call('files:removeRecursive', o),
    uploadPaths: (o) => call('files:uploadPaths', o), pickUpload: (o) => call('files:pickUpload', o),
    downloadItems: (items) => call('files:downloadItems', items), readText: (p) => call('files:readText', p),
    writeText: (o) => call('files:writeText', o), xexInfo: (p) => call('files:xexInfo', p),
  },
  transfer: { cancel: () => call('transfer:cancel'), on: (f) => on('transfer', f) },
  xbdm: { probe: () => call('xbdm:probe'), launch: (p, hint, opts) => call('xbdm:launch', p, hint, opts) },
  tvNotify: { get: () => call('tvNotify:get'), set: (c) => call('tvNotify:set', c), preview: (g) => call('tvNotify:preview', g), launched: (g) => call('tvNotify:launched', g) },
  notifyPos: { get: () => call('notifyPos:get'), set: (o) => call('notifyPos:set', o), test: () => call('notifyPos:test') },
  aurora: {
    analyze: () => call('aurora:analyze'), repair: (o) => call('aurora:repair', o), applyPending: () => call('aurora:applyPending'), restoreDup: (o) => call('aurora:restoreDup', o), purgeDups: () => call('aurora:purgeDups'), dropDup: (o) => call('aurora:dropDup', o),
    scanPath: (o) => call('aurora:scanPath', o), pending: () => call('aurora:pending'), tus: (o) => call('aurora:tus', o), setTu: (o) => call('aurora:setTu', o),
    onPending: (f) => on('aurora:pending', f),
  },
  power: { config: (o) => call('power:config', o), irPattern: (o) => call('power:irPattern', o), wake: (o) => call('power:wake', o), waitOn: (o) => call('power:waitOn', o), identity: (o) => call('console:identity', o), phoneInfo: () => call('power:phoneInfo'), phoneSend: (o) => call('power:phoneSend', o) },
  consola: {
    info: () => call('console:info'), reboot: (o) => call('console:reboot', o), restartDash: (hint) => call('console:restartDash', hint),
    dlRead: () => call('dashlaunch:read'), dlApply: (c) => call('dashlaunch:apply', c),
    enableXbdm: (o) => call('dashlaunch:enableXbdm', o), pickXbdm: () => call('dashlaunch:pickXbdm'),
    skin: () => call('aurora:status'), applySkin: (f) => call('aurora:applySkin', f), preview: (o) => call('aurora:preview', o),
    auroraCovers: () => call('aurora:covers'), auroraCoverGet: (o) => call('aurora:coverGet', o), auroraCoverSet: (o) => call('aurora:coverSet', o), reloadAurora: () => call('aurora:reload'),
    xbdmWizard: () => call('xbdm:wizard'), jrpc: () => call('console:jrpc'), running: () => call('console:running'), state: () => call('console:state'), recovered: () => call('console:recovered'), shutdown: () => call('console:shutdown'), notify: (m) => call('console:notify', m), officialDash: () => call('console:officialDash'), enablePlugin: (o) => call('dashlaunch:enablePlugin', o), rpcStatus: () => call('rpc:status'), installOpenRpc: () => call('rpc:installOpenRpc'), useRpc: (k) => call('rpc:use', k), setName: (n) => call('xbdm:setName', n),
  },
  content: { pick: (k) => call('content:pick', k), analyze: (p, passwords) => call('content:analyze', passwords ? { paths: p, passwords } : p), install: (o) => call('content:install', o), drives: (o) => call('content:drives', o) },
  history: { list: () => call('history:list'), verify: (id) => call('history:verify', id), clear: () => call('history:clear'), removePartial: (o) => call('history:removePartial', o) },
  local: { roots: () => call('local:roots'), list: (d) => call('local:list', d), access: (o) => call('local:access', o) },
  library: { organizePlan: () => call('library:organizePlan'), organize: (o) => call('library:organize', o), toGod: (o) => call('library:toGod', o), toGodCheck: () => call('library:toGodCheck'),
    get: () => call('library:get'), roots: () => call('library:roots'), setRoots: (o) => call('library:setRoots', o),
    scan: () => call('library:scan'), cancel: () => call('library:cancel'), autoScan: () => call('library:autoScan'), onChanged: (f) => on('library:changed', f),
    onItem: (f) => on('library:item', f), onStatus: (f) => on('library:status', f),
  },
  art: { get: (tid, o) => call('art:get', tid, o), name: (tid) => call('art:name', tid), variants: (tid) => call('art:variants', tid), variant: (o) => call('art:variant', o), choose: (o) => call('art:choose', o), search: (q) => call('art:search', q), setCustom: (o) => call('art:setCustom', o), preferAurora: (t) => call('art:preferAurora', t), info: (o) => call('game:info', o), syncAurora: (o) => call('aurora:syncCovers', o), onUpdated: (f) => on('art:updated', f), onSync: (f) => on('aurora:coverSync', f) },
  perf2: { optimizeAll: (o) => call('perf:optimizeAll', o), unoptimize: (o) => call('perf:unoptimize', o), onOptimize: (f) => on('optimizeProgress', f) },
  patches: { ids: () => call('patches:ids'), forGame: (o) => call('patches:forGame', o), verifyLive: () => call('patches:verifyLive'), applyLive: (o) => call('patches:applyLive', o), toggleLive: (o) => call('patches:toggleLive', o), liveState: (o) => call('patches:liveState', o), launchWith: (o) => call('patches:launchWith', o), undoLive: () => call('patches:undoLive'), copy: (o) => call('patches:copy', o), savePrefs: (o) => call('patches:savePrefs', o), auto: (t) => call('patches:auto', t), onProgress: (f) => on('patchProgress', f) },
  perf: { start: () => call('perf:start'), stop: () => call('perf:stop'), reset: () => call('perf:reset'), benchStart: (o) => call('perf:benchStart', o), benchStop: () => call('perf:benchStop'), benchList: () => call('perf:benchList'), benchCsv: (id) => call('perf:benchCsv', id), install: () => call('perf:installXenonFps'), mini: () => call('perf:mini'), on: (f) => on('perf', f), onBench: (f) => on('perf:bench', f) },
  link: {
    status: () => call('link:status'), enable: (on) => call('link:enable', on), code: () => call('link:code'), pair: (o) => call('link:pair', o),
    identity: (o) => call('link:identity', o), alias: (o) => call('link:alias', o), unpair: (d) => call('link:unpair', d), discover: () => call('link:discover'), qr: () => call('link:qr'), pairUri: (u) => call('link:pairUri', u), mode: (m) => call('link:mode', m), emit: (type, data) => call('link:emit', { type, data }),
    onEvent: (f) => on('link:event', f), onStatus: (f) => on('link:status', f),
  },
  looks: { importPack: (o) => call('packs:import', o), notify: () => call('notifySkins:list'), applyNotify: (o) => call('notifySkins:apply', o), layouts: () => call('layouts:list'), installLayouts: (o) => call('layouts:install', o), onLayouts: (f) => on('layouts:progress', f) },
  profile: { list: () => call('profile:list'), game: (o) => call('profile:game', o) },
  trainers: { list: (o) => call('trainers:list', o), forGame: (t) => call('trainers:forGame', t), install: (t) => call('trainers:install', t), remove: (t) => call('trainers:remove', t), loaded: (t) => call('trainers:loaded', t), installAll: (o) => call('trainers:installAll', o), cancelAll: () => call('trainers:cancelAll'), onBulk: (f) => on('trainersBulk', f) },
  achievements: { get: () => call('achievements:get'), refresh: () => call('achievements:refresh'), on: (f) => on('achievement', f), onState: (f) => on('achievements:state', f) },
  catalog: { load: () => call('catalog:load'), install: (o) => call('catalog:install', o) },
  backups: { list: () => call('backups:list'), open: (d) => call('backups:open', d), restore: (o) => call('backups:restore', o) },
  app: { open: (u) => call('app:open', u), info: () => call('app:info'), fullscreen: () => call('app:fullscreen'), gpu: () => call('gpu:get'), setGpu: (b) => call('gpu:set', b), relaunch: () => call('app:relaunch') },
  setZoom: (f) => { try { webFrame.setZoomFactor(f); } catch (_) { /* nada */ } },
  update: {
    check: () => call('update:check'), download: () => call('update:download'), install: () => call('update:install'),
    setAuto: (v) => call('settings:autoUpdate', v), on: (f) => on('update', f),
  },
  /** Ruta en el PC de un archivo arrastrado a la ventana. */
  log: (line) => { call('app:log', String(line).slice(0, 300)); },
  pathFor: (file) => { try { return webUtils.getPathForFile(file); } catch (_) { return null; } },
  onProgress: (f) => on('progress', f),
});
