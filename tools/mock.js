'use strict';
/* API falsa para ver la interfaz en un navegador sin Electron ni consola (tools/preview.js). Datos de ejemplo. */
(() => {
  const ok = (data, ms = 120) => new Promise((r) => setTimeout(() => r({ ok: true, data }), ms));
  const listeners = {};
  const on = (ch, f) => { (listeners[ch] = listeners[ch] || []).push(f); return () => {}; };
  const emit = (ch, p) => (listeners[ch] || []).forEach((f) => f(p));
  const ini = 'Hdd1/launch.ini';
  const plugins = [
    { line: 7, slot: 1, path: 'Hdd:\\Plugins\\xbdm.xex', enabled: true, isBlue360: false, isConflict: false, exists: true, base: 0x91f00000, end: 0x91f80000, imageSize: 0x80000 },
    { line: 8, slot: 2, path: 'Hdd:\\bt360.xex', enabled: true, isBlue360: true, isConflict: false, exists: true, base: 0x91430000, end: 0x91530000, imageSize: 0x100000 },
    { line: 9, slot: 3, path: 'Hdd:\\Plugins\\NetPlugin.xex', enabled: true, isBlue360: false, isConflict: false, exists: true, base: 0x91500000, end: 0x91580000, imageSize: 0x80000 },
    { line: 10, slot: 4, path: 'Hdd:\\UsbdSecPatch.xex', enabled: false, isBlue360: false, isConflict: true, exists: true, base: 0x81a00000, end: 0x81a10000, imageSize: 0x10000 },
    { line: 11, slot: 5, path: 'Usb:\\viejo.xex', enabled: false, isBlue360: false, isConflict: false, exists: false, error: 'El archivo no existe en la consola' },
  ];
  const log = Array.from({ length: 40 }, (_, i) => [
    '[00:00:0' + (i % 10) + '] BT360 v3.4.0 arrancando en el nucleo 2',
    'HCI: CSR8510 A10 listo (fabricante 0x000A)',
    'Xbox One BLE conectado como Jugador 2, cifrado OK',
    'USB BULK OUT: Error status=0xC0051011',
    'A2DP: audifonos conectados, SBC 328 kbps',
  ][i % 5]).join('\r\n');
  window.companion = {
    settings: { get: () => ok({ lang: 'es', consoles: [{ host: '192.168.0.90', user: 'xboxftp', hasPassword: true }], dataDir: 'C:\\Users\\Roger\\AppData\\Roaming\\Blue360 Companion' }), lang: (l) => ok(l), forget: () => ok(true) },
    discover: {
      scan: () => { setTimeout(() => emit('discover:found', { host: '192.168.0.90', banner: '220 FtpDll Ready', isXbox: true, server: 'Aurora / DashLaunch' }), 300); return ok([{ host: '192.168.0.90', banner: '220 FtpDll Ready', isXbox: true, server: 'Aurora / DashLaunch' }, { host: '192.168.0.137', banner: '220 NAS ready', isXbox: false, server: 'NAS ready' }], 600); },
      onFound: (f) => on('discover:found', f), onProgress: (f) => on('discover:progress', f),
    },
    ftp: {
      connect: () => ok({ host: '192.168.0.90' }), disconnect: () => ok(true),
      list: (d) => ok(d === '/' ? ['Game', 'Hdd1', 'HddX', 'SysExt', 'System', 'Usb0'].map((n) => ({ name: n, path: '/' + n, isDir: true }))
        : [{ name: 'Apps', path: d + '/Apps', isDir: true }, { name: 'Aurora', path: d + '/Aurora', isDir: true }, { name: 'Plugins', path: d + '/Plugins', isDir: true },
          { name: 'bt360.xex', path: d + '/bt360.xex', size: 614400 }, { name: 'bt360_20261213_143012.log', path: d + '/bt360_20261213_143012.log', size: 18233 }, { name: 'launch.ini', path: d + '/launch.ini', size: 1204 }]),
    },
    console: { status: () => ok({ plugin: { size: 614400 }, app: { size: 6594560 }, iniPath: '/Hdd1/launch.ini', inLaunchIni: 'activo', conflicts: [], logs: 3 }) },
    plugins: { inspect: () => ok({ activeIni: '/' + ini, plugins, overlaps: [{ a: 8, b: 9, from: 0x91500000, to: 0x91530000 }] }), toggle: () => ok(true) },
    releases: { list: () => ok([
      { id: 'oficial', repo: 'sebastian09781/Blue360', note: 'Compilado con el XDK por su autor y probado en consolas reales.', available: true, tag: 'v3.4.0', prerelease: true, plugin: { size: 626688 }, app: { size: 6594560 } },
      { id: 'ultimate', repo: 'RFC12/Blue360-Ultimate', note: 'Tu fork. Aparece aqui cuando publiques un Release con bt360.xex y default.xex.', available: false },
    ], 400) },
    install: { release: () => ok({ inis: [] }), pickFiles: () => ok(null), files: () => ok({ inis: [] }), onStep: (f) => on('install:step', f), onDownload: (f) => on('install:download', f) },
    logs: { list: () => ok([{ name: 'bt360_20261213_143012.log', path: '/Hdd1/bt360_20261213_143012.log', size: 18233, modified: '2026-12-13T14:30' }, { name: 'blue360_update.log', path: '/Hdd1/blue360_update.log', size: 2210, modified: '2026-12-13T11:02' }, { name: 'blue360_xsdk_prueba.log', path: '/Hdd1/blue360_xsdk_prueba.log', size: 0, modified: '2026-12-13T12:40' }]), read: () => ok(log), save: () => ok(null) },
    files: { download: () => ok(null), upload: () => ok([]), mkdir: () => ok(true), rename: () => ok(true), remove: () => ok(true) },
    backups: { list: () => ok([{ host: '192.168.0.90', id: '2026-12-13-16-58-02_instalar_oficial_v3.4.0', dir: 'x', files: [{ name: 'Hdd1_bt360.xex', size: 614400 }, { name: 'Hdd1_launch.ini', size: 1180 }] }]), open: () => ok(true), restore: () => ok('/Hdd1/launch.ini') },
    app: { open: () => ok(true), info: () => ok({ version: '1.0.0' }) },
    onProgress: () => () => {},
  };
})();
