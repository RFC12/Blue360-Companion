'use strict';
/* Puente minimo entre la interfaz y el proceso principal: solo estas funciones, nada de Node en la ventana. */
const { contextBridge, ipcRenderer } = require('electron');

const call = (ch, ...args) => ipcRenderer.invoke(ch, ...args);
const on = (ch, fn) => {
  const h = (_e, payload) => fn(payload);
  ipcRenderer.on(ch, h);
  return () => ipcRenderer.removeListener(ch, h);
};

contextBridge.exposeInMainWorld('companion', {
  settings: { get: () => call('settings:get'), lang: (l) => call('settings:lang', l), forget: (h) => call('settings:forget', h) },
  discover: { scan: () => call('discover:scan'), onFound: (f) => on('discover:found', f), onProgress: (f) => on('discover:progress', f) },
  ftp: { connect: (o) => call('ftp:connect', o), disconnect: () => call('ftp:disconnect'), list: (d) => call('ftp:list', d) },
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
    download: (p) => call('files:download', p), upload: (d) => call('files:upload', d), mkdir: (p) => call('files:mkdir', p),
    rename: (o) => call('files:rename', o), remove: (o) => call('files:remove', o),
  },
  backups: { list: () => call('backups:list'), open: (d) => call('backups:open', d), restore: (o) => call('backups:restore', o) },
  app: { open: (u) => call('app:open', u), info: () => call('app:info') },
  onProgress: (f) => on('progress', f),
});
