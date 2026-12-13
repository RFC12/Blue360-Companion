<p align="center">
  <img src="src/renderer/assets/icon.png" width="96" alt="">
</p>

<h1 align="center">Blue360 Companion</h1>

<p align="center">
  Instala, configura y diagnostica <a href="https://github.com/sebastian09781/Blue360">Blue360</a> en tu Xbox&nbsp;360 RGH/JTAG desde el PC, sin abrir <code>launch.ini</code> a mano.
</p>

<p align="center">
  <a href="https://github.com/RFC12/Blue360-Companion/releases/latest"><img src="https://img.shields.io/github/v/release/RFC12/Blue360-Companion?label=Descargar&style=flat-square&color=1f6feb" alt="Descargar"></a>
  <a href="https://github.com/RFC12/Blue360-Companion/actions/workflows/ci.yml"><img src="https://github.com/RFC12/Blue360-Companion/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011-23282f?style=flat-square" alt="Windows 10 y 11">
  <img src="https://img.shields.io/badge/licencia-MIT-5dc21e?style=flat-square" alt="MIT">
</p>

<p align="center"><img src="docs/img/plugins.png" width="880" alt="Plugins y mapa de memoria"></p>

## Qué hace

**Encuentra tu consola.** Busca en tu red el FTP de Aurora o DashLaunch y te la muestra en una lista. La contraseña se guarda cifrada por Windows (DPAPI), solo si tú quieres.

**Te dice cómo está Blue360.** En una sola pantalla: si el plugin y la app están en el disco, si `launch.ini` los carga y si hay plugins que chocan (UsbdSecPatch y hiddriver360 ya vienen dentro de Blue360).

**Mapa de memoria de los plugins.** Lee la cabecera de cada `.xex` de `launch.ini` y dibuja qué zona de memoria pide cada uno. Si dos plugins se pisan, uno no arranca: aquí se ve cuál y con quién choca.

**Instala Blue360 en un paso.** Elige la versión oficial, la de [Blue360 Ultimate](https://github.com/RFC12/Blue360-Ultimate) o tus propios `.xex`. Antes de tocar nada guarda en el PC una copia de lo que hay en la consola. Después sube los archivos comprobando su tamaño y edita `launch.ini` con la misma lógica que el instalador del Manager de Blue360, dejando `launch.ini.bak` en la consola.

**Archivos, registros y respaldos.** Explorador de la consola (subir, descargar, renombrar y borrar con copia previa), lector de los registros de Blue360 con búsqueda, y una lista de respaldos que puedes devolver exactamente al sitio del que salieron.

| | |
|---|---|
| <img src="docs/img/conectar.png" alt="Conectar"> | <img src="docs/img/home.png" alt="Inicio"> |
| <img src="docs/img/install.png" alt="Instalar Blue360"> | <img src="docs/img/logs.png" alt="Registros"> |

<sub>Capturas con datos de ejemplo (<code>tools/mock.js</code>).</sub>

## Instalar

1. Descarga `Blue360-Companion-Setup-x.y.z.exe` de [Releases](https://github.com/RFC12/Blue360-Companion/releases/latest). También hay una versión portable que no necesita instalarse.
2. Windows puede mostrar SmartScreen porque el instalador no lleva firma de código: pulsa **Más información** y luego **Ejecutar de todas formas**. Puedes comprobar la descarga con `SHA256SUMS.txt`.
3. En la consola, abre Aurora y activa **Ajustes, Módulos, FTP Server**.
4. Abre Blue360 Companion, elige tu consola y escribe la contraseña del FTP.

## Seguridad

- La app **solo habla con tu consola por la red local** y con GitHub para descargar Releases. No envía datos a ningún otro sitio.
- **Nada se cambia sin copia previa:** antes de sustituir un plugin, editar `launch.ini` o borrar un archivo, se guarda en `%APPDATA%\Blue360 Companion\respaldos`, con un `manifiesto.json` que dice de dónde salió cada archivo y su SHA-256.
- **Nunca toca la NAND** (`Flash:`), ni el KeyVault ni nada fuera de los discos de la consola.
- El FTP de la Xbox 360 no admite cifrado: úsala solo en tu red de casa.

## Desarrollo

```sh
npm install
npm start                          # la app
npm test                           # nucleo + flujo completo contra un FTP que imita Aurora (ftp-srv)
xvfb-run node test/e2e-electron.js # la app Electron real, de punta a punta (necesita playwright-core)
node tools/preview.js docs/img     # capturas con datos de ejemplo
```

| Carpeta | Qué hay |
|---|---|
| `src/core/` | FTP con cola (`xboxftp.js`), búsqueda en la red, `launch.ini` (portado de `manager/installer.c` de Blue360, con sus mismos casos de prueba), cabeceras XEX2 y lógica de Blue360 |
| `src/main/` | Proceso principal de Electron y puente seguro (`contextIsolation`, `sandbox`, sin Node en la ventana) |
| `src/renderer/` | Interfaz en HTML, CSS y JS sin frameworks. Fuente Selawik (OFL) |
| `test/` | Pruebas con `node:test` y prueba de punta a punta con Electron |

Al subir una etiqueta `vX.Y.Z`, GitHub Actions compila el instalador en Windows y lo publica en Releases.

## Créditos

- [Blue360](https://github.com/sebastian09781/Blue360) de sebastian09781 (MIT), basado en [BT360](https://github.com/Tupapa2712/bt360) de Tupapa2712. Esta app solo gestiona sus archivos.
- [basic-ftp](https://github.com/patrickjuchli/basic-ftp) (MIT), [Electron](https://www.electronjs.org/) (MIT), fuente [Selawik](https://github.com/microsoft/Selawik) (OFL 1.1).
- Proyecto independiente, sin relación con Microsoft. Xbox y Xbox 360 son marcas de Microsoft.
