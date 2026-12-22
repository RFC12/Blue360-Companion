<p align="center"><img src="docs/assets/banner.png" alt="360 Companion en PC, tableta y teléfono" width="100%"></p>

<h1 align="center">360 Companion</h1>
<p align="center"><b>Tu Xbox 360, conectada contigo.</b><br>Administra, personaliza y disfruta tu Xbox 360 RGH/JTAG desde Windows, Android y tabletas.</p>

<p align="center">
  <a href="https://github.com/RFC12/Blue360-Companion/releases/latest"><img src="https://img.shields.io/github/v/release/RFC12/Blue360-Companion?label=versi%C3%B3n&style=flat-square&color=107c10" alt="Última versión"></a>
  <a href="https://github.com/RFC12/Blue360-Companion/releases"><img src="https://img.shields.io/github/downloads/RFC12/Blue360-Companion/total?label=descargas&style=flat-square&color=2f8f0c" alt="Descargas"></a>
  <a href="https://github.com/RFC12/Blue360-Companion/actions/workflows/ci.yml"><img src="https://github.com/RFC12/Blue360-Companion/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011-23282f?style=flat-square" alt="Windows 10 y 11">
  <img src="https://img.shields.io/badge/Android-7%2B%20(arm64)-23282f?style=flat-square" alt="Android 7 o superior">
  <img src="https://img.shields.io/badge/licencia-MIT-5dc21e?style=flat-square" alt="MIT">
  <a href="https://www.patreon.com/c/OWLG"><img src="https://img.shields.io/badge/Patreon-Apoyar-f96854?style=flat-square&logo=patreon&logoColor=white" alt="Apoyar en Patreon"></a>
</p>

<p align="center">
  <a href="https://github.com/RFC12/Blue360-Companion/releases/latest"><img src="docs/assets/download-windows.svg" alt="Descargar para Windows" height="52"></a>
  <a href="https://github.com/RFC12/Blue360-Companion/releases/latest"><img src="docs/assets/download-portable.svg" alt="Descargar versión portable" height="52"></a>
  <a href="https://github.com/RFC12/Blue360-Companion/releases/latest"><img src="docs/assets/download-android.svg" alt="Descargar para Android" height="52"></a>
</p>

<p align="center"><a href="README.en.md">English</a> · <a href="https://rfc12.github.io/Blue360-Companion/">Página web</a> · <a href="CHANGELOG.md">Novedades</a> · <a href="ROADMAP.md">Hoja de ruta</a> · <a href="docs/FAQ.md">Preguntas frecuentes</a></p>

> 360 Companion es un proyecto de **[RFC12](https://github.com/RFC12)**. Si te sirve, puedes apoyar su desarrollo en **[Patreon](https://www.patreon.com/c/OWLG)**.

## Lo más nuevo

- **Android pensado para el dedo:** barra de abajo con 5 secciones (Inicio, Juegos, Archivos, Consola y Más), barra lateral en tabletas y plegables, botón Atrás de Android que cierra primero el teclado y las ventanas, áreas seguras (notch, cámara, gestos) y botones de 44 px como mínimo. Cada pantalla se revisa en 20 tamaños, de 320 px a 2560 px, en vertical y horizontal.
- **Juegos en Aurora:** encuentra los juegos que Aurora no muestra y por qué, quita entradas sin juego y **juegos repetidos**, y añade rutas y profundidad. Se arregla solo al conectar.
- **Actualizaciones (TU) que se aplican de verdad**, en la consola y en Aurora, desde la app.
- **Parches uno a uno en vivo**, con aviso de los que no se pueden juntar.
- **Avisos animados** antes de ponerlos, e importación de tus propios plugins de avisos y layouts de Aurora.
- **Dispositivos vinculados** con su nombre, tipo e icono.

<p align="center"><img src="docs/assets/devices-preview.png" alt="Inicio en PC, tableta y teléfono" width="90%"></p>

## Qué hace

**Juegos.** Escanea la consola y muestra tus juegos con su portada y su nombre oficial (vía XboxUnity, por TitleID). Busca en `Games`, `Apps` y `Content\0000000000000000` de cada disco, y en las rutas que tú elijas. Rejilla con portadas que se inclinan al pasar el ratón, carrusel 3D, búsqueda y filtros (XEX, GOD, Arcade, homebrew).

**Ejecutar y cambiar de juego.** Toca un juego, en la biblioteca o en el explorador, y arranca en la consola. Con otro juego abierto, la app lo cierra y abre el nuevo, sin pasar por Aurora. Los `.xex` usan `xbdm.xex` (puerto 730); los GOD y Arcade, y el cambio desde dentro de un juego, usan además un plugin RPC: JRPC2 o [OpenRPC](https://github.com/rovyn-win/OpenRPC) (código abierto). La app detecta los dos y ayuda a activarlos; OpenRPC lo puede descargar e instalar ella misma. No incluye `xbdm.xex` ni JRPC2, que son de terceros con código cerrado.

**Logros en tiempo real.** Mientras juegas, la app lee tu perfil de la consola (solo lectura) y, cuando consigues un logro, muestra un aviso con su icono y sus puntos. La tarjeta *Jugando ahora* enseña tu progreso y la lista completa del juego.

**360 Performance.** Página *rendimiento* con los FPS del juego en tiempo real, frame time, 1% y 0.1% low, percentiles y tirones; gráfica de cada fotograma, benchmark con CSV y ventana flotante siempre visible en PC. Los datos los mide [XenonFPS](https://github.com/pookatv/XenonFPS) (MIT) dentro de la consola —la app lo descarga, comprueba su SHA-256 y lo añade a DashLaunch— y se leen por xbdm. El contador en la tele tiene 4 modos (RS + cruceta). Cómo se mide: [docs/PERFORMANCE_PROTOCOL.md](docs/PERFORMANCE_PROTOCOL.md).

**Parches de FPS y gráficos.** En la ficha de cada juego (filtro *Con parches*) y en *rendimiento*, los parches de [Xenia Canary](https://github.com/xenia-canary/game-patches): FPS desbloqueados, sin desenfoque de movimiento, mejor filtrado, etc. Antes de aplicar nada, la app comprueba que tu copia es exactamente la versión de cada parche: calcula el mismo hash de módulo que Xenia, descifrando y descomprimiendo el `.xex` ella misma, sin xextool.
- **Jugar con parches** (recomendado). En juegos de carpeta abre una copia del juego con los parches ya escritos (`default parches.xex`, junto al original, que no se toca): funcionan desde el primer instante y la app no toca la memoria del juego. Probado en una consola real con Red Dead Redemption y Unlock FPS: 60 FPS estables. En GOD y Arcade los parches se escriben cuando el juego ya ha arrancado.
- **Aplicar ya, sin reiniciar**: escribe los parches en la memoria del juego en marcha por xbdm. Algunos parches solo funcionan desde el arranque.
- La app nunca pausa el juego ni le pregunta nada a la consola mientras un juego arranca: en las pruebas, eso llegaba a congelar la consola entera.

Cómo funciona: [docs/PATCHES.md](docs/PATCHES.md).

**Trucos (trainers).** Pestaña *Trucos* en la tienda y filtro *Con trucos* en Juegos, con los trainers del [Aurora JTAG/RGH Trainer Pack](https://github.com/StonedModder/Aurora-JTAG-RGH-Trainer-Pack-Repository) de StonedModder. Se descargan de su repositorio al instalarlos (no van en la app) y se copian a la carpeta de trainers de Aurora; en la consola se activan desde el menú de trainers de Aurora (Y sobre el juego). Úsalos solo sin conexión a Xbox Live.

**Trucos para todos tus juegos.** Con un botón se instalan (o actualizan) los trucos de todos tus juegos que los tengan: los de tu biblioteca y los que Aurora tiene en su base de datos. Filtros: sin instalar, instalados y con versión nueva. Quedan desactivados hasta que los eliges en Aurora.

**Carátulas de Aurora.** *Consola → Carátulas de Aurora* lista los juegos de la base de datos de Aurora y marca los que no tienen carátula. Pon la de XboxUnity, elige entre sus **variantes** (región, edición, Platinum Hits…), sube una imagen tuya o **pon todas las que faltan de una vez**. Se escriben en el formato de Aurora (`GC<TitleID>.asset`, DXT de 900×600, comprobado contra Aurora Asset Editor) y de cada archivo que se cambia queda copia en el PC. *Carátulas y trucos para todo* (en Inicio) hace las dos cosas en un paso. En Android las carátulas también se ven en toda la app.

**Modo consola.** Pantalla completa al estilo del panel de la Xbox 360 para usar con el mando (LB/RB, A, B, Y), con tus juegos, tus logros y acciones de la consola.

**Perfil y logros.** Gamertag, imagen de jugador, gamerscore y los logros de cada juego con sus iconos, leídos del perfil de la consola (solo lectura). El perfil con la sesión iniciada lo bloquea la consola mientras está en uso.

**Enlace en tiempo real PC ↔ móvil.** El móvil encuentra el PC solo en tu red; también se vincula escaneando el QR del PC o con la dirección y el código de 6 cifras (*Ajustes → Enlace*). Tres modos: *independiente* (se comparten carátulas, biblioteca y trucos), *sincronizado* (además el juego elegido, la ficha, la categoría y la búsqueda) y *espejo* (además la sección y el desplazamiento, ajustado a cada pantalla). Solo funciona en tu red local; el PC guarda únicamente el hash del token de cada móvil.

**Conexión automática.** Al abrirse, la app entra sola en tu consola guardada, aunque estés dentro de un juego. Se desactiva con una casilla.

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

**Actualizaciones.** Al abrir, la app avisa si hay una versión nueva y muestra sus novedades. La versión instalada se descarga, se instala y se vuelve a abrir sola. La portable avisa y abre la descarga. En Android el APK nuevo se descarga dentro de la app y se abre el instalador de Android.

**Temas.** Xbox 360 (verde), NXE (claro), Medianoche, Blue360 y Alto contraste. Las animaciones y los efectos 3D se pueden apagar, y la app respeta el modo de movimiento reducido de Windows.

| | |
|---|---|
| <img src="docs/img/juegos.png" alt="Biblioteca de juegos"> | <img src="docs/img/archivos.png" alt="Explorador de archivos"> |
| <img src="docs/img/instalar.png" alt="Instalador"> | <img src="docs/img/inicio-vacio.png" alt="Inicio sin biblioteca"> |
| <img src="docs/img/blue360.png" alt="Plugins y mapa de memoria"> | <img src="docs/img/tema-nxe.png" alt="Tema NXE"> |
| <img src="docs/img/consola.png" alt="Consola"> | <img src="docs/img/dashlaunch.png" alt="DashLaunch"> |

<sub>Capturas de la app real contra una consola simulada, con juegos y portadas inventados (<code>tools/make_demo_art.py</code>).</sub>

**Android.** La misma app, con vista para el móvil: pestañas abajo, una columna y diálogos que suben desde abajo. Todo menos lo que necesita archivos del PC (instalar desde el PC y el audio por capturadora).

| | | |
|---|---|---|
| <img src="docs/img/android-conectar.png" alt="Android: conectar" width="260"> | <img src="docs/img/android-juegos.png" alt="Android: juegos" width="260"> | <img src="docs/img/logro.png" alt="Aviso de logro"> |


## Requisitos

| | |
|---|---|
| Consola | Xbox 360 con RGH o JTAG, Aurora con su servidor FTP activo, DashLaunch |
| Para abrir juegos y ver FPS | `xbdm.xex` en DashLaunch; para GOD, Arcade y cambiar de juego, además JRPC2 u OpenRPC (la app instala OpenRPC) |
| PC | Windows 10 u 11 (64 bits) |
| Móvil o tableta | Android 7 o superior, 64 bits (arm64) |
| Red | La consola y el PC o móvil en la misma red de casa |

## Instalar

**Windows**

1. Descarga `360-Companion-Setup-x.y.z.exe` de [Releases](https://github.com/RFC12/Blue360-Companion/releases/latest). También hay una versión portable.
2. Windows puede mostrar SmartScreen porque el instalador no lleva firma de código: pulsa **Más información** y luego **Ejecutar de todas formas**. Puedes comprobar la descarga con `SHA256SUMS.txt`.
3. En la consola, abre Aurora y activa **Ajustes › Módulos › FTP Server**.
4. Abre la app, elige tu consola y escribe la contraseña del FTP.

**Android** (7 o superior, 64 bits)

1. Abre [Releases](https://github.com/RFC12/Blue360-Companion/releases/latest) en el móvil y descarga `360-Companion-x.y.z.apk`.
2. Ábrelo y permite instalar apps de esa fuente cuando Android lo pida.
3. Con el móvil en la misma red Wi-Fi que la consola, elige tu consola y escribe la contraseña del FTP. La contraseña se guarda cifrada con una clave del Android Keystore.

## Parches de idioma

Herramientas para jugar en español con tu propia copia de cada juego: [parches-idioma](parches-idioma/README.md). La primera es DmC Devil May Cry para PC, con vídeos y menús en 21:9.

## Seguridad

- La app solo habla con tu consola por la red local y con GitHub y XboxUnity para descargas, nombres y portadas.
- **Nada se cambia sin copia previa:** antes de sustituir un plugin, editar `launch.ini` u otro archivo de texto, o borrar un archivo, se guarda en `%APPDATA%\Blue360 Companion\respaldos` (la carpeta conserva el nombre antiguo para no perder nada) con su SHA-256. Las carpetas se borran sin copia, y la app lo avisa antes.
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
- Parches: [xenia-canary/game-patches](https://github.com/xenia-canary/game-patches) y sus autores. Se descargan de su repositorio, no se incluyen. El hash de módulo y el formato XEX siguen a [Xenia Canary](https://github.com/xenia-canary/xenia-canary) (BSD).
- Descompresión LZX: adaptación de lzxd de [libmspack](https://github.com/kyz/libmspack) (Stuart Caie, LGPL 2.1; `src/core/lzx.js` conserva esa licencia). [hash-wasm](https://github.com/Daninet/hash-wasm) (MIT) y [smol-toml](https://github.com/squirrelchat/smol-toml) (BSD-3-Clause).
- [XenonFPS](https://github.com/pookatv/XenonFPS) de Pooka (MIT): medición de FPS en la consola. Se descarga de su repositorio, no se incluye.
- Trainers: [Aurora JTAG/RGH Trainer Pack](https://github.com/StonedModder/Aurora-JTAG-RGH-Trainer-Pack-Repository) de StonedModder y los autores de cada trainer. Se descargan de su repositorio, no se incluyen.
- ISO → GOD: adaptación de [iso2god-rs](https://github.com/iliazeus/iso2god-rs) de Ilia Pozdnyakov (MIT); `data/god-empty-live.bin` viene de ese proyecto. RAR: [node-unrar-js](https://github.com/YuJianrong/node-unrar.js) (MIT, UnRAR de RARLAB compilado a WebAssembly; licencia de UnRAR: el código no se usa para crear RAR).
- [basic-ftp](https://github.com/patrickjuchli/basic-ftp) (MIT), [fflate](https://github.com/101arrowz/fflate) (MIT), [Electron](https://www.electronjs.org/) (MIT) y la fuente [Selawik](https://github.com/microsoft/Selawik) (OFL 1.1).
- Proyecto independiente, sin relación con Microsoft. Xbox y Xbox 360 son marcas de Microsoft.

## Comunidad

- ¿Algo no va? [Abre un reporte](https://github.com/RFC12/Blue360-Companion/issues/new/choose) (hay plantillas para errores, ideas y compatibilidad de juegos).
- Quieres ayudar: lee [CONTRIBUTING.md](CONTRIBUTING.md). Seguridad: [SECURITY.md](SECURITY.md). Privacidad: [PRIVACY.md](PRIVACY.md).
- English: [README.en.md](README.en.md).
