<p align="center">
  <img src="src/renderer/assets/icon.png" width="96" alt="">
</p>

<h1 align="center">Blue360 Companion</h1>

<p align="center">
  Tu Xbox&nbsp;360 RGH/JTAG desde el PC: biblioteca de juegos con portadas, explorador FTP, instalador de GOD, XEX, Title Updates y DLC, tienda de temas y homebrew, y todo lo de <a href="https://github.com/sebastian09781/Blue360">Blue360</a>.
</p>

<p align="center">
  <a href="https://github.com/RFC12/Blue360-Companion/releases/latest"><img src="https://img.shields.io/github/v/release/RFC12/Blue360-Companion?label=Descargar&style=flat-square&color=107c10" alt="Descargar"></a>
  <a href="https://github.com/RFC12/Blue360-Companion/actions/workflows/ci.yml"><img src="https://github.com/RFC12/Blue360-Companion/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011-23282f?style=flat-square" alt="Windows 10 y 11">
  <img src="https://img.shields.io/badge/licencia-MIT-5dc21e?style=flat-square" alt="MIT">
</p>

<p align="center"><img src="docs/img/inicio.png" width="900" alt="Inicio con el carrusel 3D de juegos"></p>

## Qué hace

**Juegos.** Escanea la consola y muestra tus juegos con su portada y su nombre oficial (vía XboxUnity, por TitleID). Busca en `Games`, `Apps` y `Content\0000000000000000` de cada disco, y en las rutas que tú elijas. Rejilla con portadas que se inclinan al pasar el ratón, carrusel 3D, búsqueda y filtros (XEX, GOD, Arcade, homebrew).

**Ejecutar en la consola.** Haz clic en un `.xex`, en la biblioteca o en el explorador, y arranca en la consola. Necesita el plugin `xbdm.xex` cargado (puerto 730). La app lo detecta y, si falta, explica cómo ponerlo. No incluye `xbdm.xex`, que es un archivo de Microsoft.

**Archivos.** Explorador FTP completo: unidades, migas y ruta escribible (acepta `Hdd1:\Games`), atrás y adelante, selección múltiple, arrastrar desde Windows (también sobre una carpeta), subir y bajar carpetas enteras con progreso y velocidad, menú contextual, editor de `.ini` y `.txt`, e información de cada XEX.

**Instalar.** Arrastra juegos y paquetes y la app los lee y los coloca donde la consola los busca:

| Qué | Destino |
|---|---|
| GOD (archivo + carpeta `.data`) | `Hdd1\Content\0000000000000000\<TitleID>\00007000\` |
| Arcade | `…\<TitleID>\000D0000\` |
| Title Update | `…\<TitleID>\000B0000\` |
| DLC | `…\<TitleID>\00000002\` |
| Carpeta con `default.xex` | `Hdd1\Games\<nombre>` (o la carpeta que elijas) |

Cada archivo se sube como `.part` y se renombra al terminar, así una copia cortada nunca deja un juego roto con el nombre bueno.

**Tienda.** Catálogo de temas de Aurora (Catppuccin en sus 60 variantes, Xbox One Experience), scripts de utilidad de XboxUnity, filtros cooperativos y el lanzador Orbit. Todo se descarga del repositorio de su autor y se instala en la carpeta de Aurora que la app encuentra en tu `launch.ini`. El catálogo vive en [`data/catalogo.json`](data/catalogo.json) y la app lo actualiza desde GitHub.

**Consola.** Información de tu Xbox (kernel, discos y espacio libre con xbdm, plugins, carpetas de Aurora y DashLaunch), reinicio de la consola o del panel, y un botón para activar xbdm desde tu `xbdm.xex`. **DashLaunch:** todos los ajustes de `launch.ini` con su explicación; solo se reescriben las líneas que cambias y siempre queda copia. **Skin de Aurora:** ver la activa y las instaladas y cambiarla.

**Blue360.** Mapa de memoria de los plugins de `launch.ini` (qué plugins chocan y cuál no arrancará), instalación del plugin con respaldo previo, registros con búsqueda y respaldos con restauración exacta.

**Actualizaciones.** Al abrir, la app avisa si hay una versión nueva y muestra sus novedades. La versión instalada se descarga, se instala y se vuelve a abrir sola. La portable avisa y abre la descarga.

**Temas.** Xbox 360 (verde), NXE (claro), Medianoche, Blue360 y Alto contraste. Las animaciones y los efectos 3D se pueden apagar, y la app respeta el modo de movimiento reducido de Windows.

| | |
|---|---|
| <img src="docs/img/juegos.png" alt="Biblioteca de juegos"> | <img src="docs/img/archivos.png" alt="Explorador de archivos"> |
| <img src="docs/img/instalar.png" alt="Instalador"> | <img src="docs/img/inicio-vacio.png" alt="Inicio sin biblioteca"> |
| <img src="docs/img/blue360.png" alt="Plugins y mapa de memoria"> | <img src="docs/img/tema-nxe.png" alt="Tema NXE"> |
| <img src="docs/img/consola.png" alt="Consola"> | <img src="docs/img/dashlaunch.png" alt="DashLaunch"> |

<sub>Capturas de la app real contra una consola simulada, con juegos y portadas inventados (<code>tools/make_demo_art.py</code>).</sub>

## Instalar

1. Descarga `Blue360-Companion-Setup-x.y.z.exe` de [Releases](https://github.com/RFC12/Blue360-Companion/releases/latest). También hay una versión portable.
2. Windows puede mostrar SmartScreen porque el instalador no lleva firma de código: pulsa **Más información** y luego **Ejecutar de todas formas**. Puedes comprobar la descarga con `SHA256SUMS.txt`.
3. En la consola, abre Aurora y activa **Ajustes › Módulos › FTP Server**.
4. Abre la app, elige tu consola y escribe la contraseña del FTP.

## Seguridad

- La app solo habla con tu consola por la red local y con GitHub y XboxUnity para descargas, nombres y portadas.
- **Nada se cambia sin copia previa:** antes de sustituir un plugin, editar `launch.ini` u otro archivo de texto, o borrar un archivo, se guarda en `%APPDATA%\Blue360 Companion\respaldos` con su SHA-256. Las carpetas se borran sin copia, y la app lo avisa antes.
- Nunca toca la NAND (`Flash:`), el KeyVault ni nada fuera de los discos de la consola.
- **Diagnóstico:** en Ajustes puedes ver el registro del FTP. La contraseña aparece como `###`.
- El FTP de la Xbox 360 no admite cifrado: úsalo solo en tu red de casa.
- Instala solo copias de tus propios juegos.

## Desarrollo

```sh
npm install
npm start                  # la app
npm test                   # nucleo: FTP con el formato real de la Xbox, biblioteca, instalador, xbdm, launch.ini, XEX
npm install --no-save playwright-core
xvfb-run npm run e2e       # la app Electron real de punta a punta, con capturas en build/e2e
```

| Carpeta | Qué hay |
|---|---|
| `src/core/` | FTP con cola y streaming (`xboxftp.js`), lector de listados de la Xbox (`ftplist.js`), STFS/GOD (`stfs.js`), XEX2 (`xex.js`), biblioteca y portadas (`games.js`), instalador (`content.js`), xbdm (`xbdm.js`), tienda (`catalog.js`), Blue360 y `launch.ini` |
| `src/main/` | Proceso principal de Electron y puente seguro (`contextIsolation`, `sandbox`, sin Node en la ventana) |
| `src/renderer/` | Interfaz en HTML, CSS y JS sin frameworks, un módulo por pestaña en `js/` |
| `data/catalogo.json` | Catálogo de la tienda |
| `test/` | Pruebas con `node:test`, un servidor FTP que responde como la Xbox 360 y la prueba E2E |

## Créditos

- [Blue360](https://github.com/sebastian09781/Blue360) de sebastian09781 (MIT), basado en [BT360](https://github.com/Tupapa2712/bt360) de Tupapa2712.
- Nombres, iconos y portadas: [XboxUnity](https://xboxunity.net/).
- Tienda: [Catppuccin for Aurora](https://github.com/catppuccin/aurora) (MIT), [aurora-skins](https://github.com/juanoliveira82/aurora-skins), [AuroraScripts](https://github.com/XboxUnity/AuroraScripts), [AuroraLocalCoopFilters](https://github.com/Mte90/AuroraLocalCoopFilters) (GPL-3.0) y [Orbit](https://github.com/noahjrc/Orbit) (GPL-3.0). Se descargan de sus repositorios y no se incluyen en la app.
- [basic-ftp](https://github.com/patrickjuchli/basic-ftp) (MIT), [fflate](https://github.com/101arrowz/fflate) (MIT), [Electron](https://www.electronjs.org/) (MIT) y la fuente [Selawik](https://github.com/microsoft/Selawik) (OFL 1.1).
- Proyecto independiente, sin relación con Microsoft. Xbox y Xbox 360 son marcas de Microsoft.
