// Ventana Electron sin preload ni Node: hace de WebView de Android para el simulador del puente
const { app, BrowserWindow } = require('electron');
app.whenReady().then(() => {
  const w = new BrowserWindow({ width: 390, height: 844, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });
  w.loadURL('about:blank');
});
