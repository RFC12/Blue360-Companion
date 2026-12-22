# DmC Devil May Cry (PC): español y 21:9

## Instalador

[Descarga `ParcheDmC.exe`](https://github.com/RFC12/Blue360-Companion/releases/tag/parche-dmc-v1.0), ábrelo con el juego cerrado y pulsa **Instalar**. Encuentra el juego en Steam, comprueba la versión del ejecutable y las voces, guarda los originales y aplica lo que elijas. **Volver al original** lo deshace.

No contiene archivos del juego. Si a tu instalación le faltan las voces, **Buscar voces…** te deja elegir tu `Main_PC_ESN.apk`. Las de Xbox 360 no sirven en PC.

El programa no está firmado, así que Windows puede avisar la primera vez. En la publicación está su SHA-256.

Sin ventana: `ParcheDmC.exe /comprobar`, `/instalar` o `/restaurar`, con `/juego "RUTA"`, `/voces "ARCHIVO"`, `/sin es|ancho|ds|rapido` y `/registro "ARCHIVO"`.

Lo demás de esta página explica qué hace y cómo hacerlo a mano.

## Qué arregla

- **Voces en inglés con textos en español.** Los parches que circulan copian los textos españoles encima de los ingleses, pero el juego sigue cargando las voces inglesas. El complemento cambia solo las voces y la pista de audio de los vídeos. El resto sigue en el idioma base, porque ahí están las fuentes: con `LANGUAGE=ESN` faltan textos. Además, este ejecutable convierte en japonés cualquier idioma de Steam que no sea inglés; el complemento lo corrige, así que da igual el que elijas.
- **Líneas sin traducir.** Diálogos, consejos de carga, menús y estadísticas de Vergil's Downfall que se quedaron en inglés.
- **Vídeos con barras laterales en 21:9.** Ocupan todo el ancho; se recorta la parte de arriba y de abajo. Los subtítulos no se recortan. En 16:9 no cambia nada.
- **Menús encajados en 16:9.** Llegan a los bordes de la pantalla, estirados a lo ancho. El HUD de la partida no se toca para no deformarlo.

## Requisitos

- El paquete de voces español en tu instalación (`DevilGame\CookedPCConsole\Main_PC_ESN.apk`).
- [Ultimate ASI Loader](https://github.com/ThirteenAG/Ultimate-ASI-Loader) (`dinput8.dll`) en `Binaries\Win32`.
- Para jugar en 21:9: [Any Aspect Ratio](https://github.com/TLin-Y/SteamAnyAspectRatioMods).

## Instalar a mano

1. Cierra el juego.
2. En PowerShell: `.\aplicar.ps1 -Juego "RUTA\DmC Devil May Cry"`
3. Copia `DmC-21x9-ES.asi` y `DmC-21x9-ES.ini` a `Binaries\Win32`.

Para deshacerlo: `.\aplicar.ps1 -Juego "RUTA" -Deshacer` y borra los dos archivos.

## Botones de DualSense

`.\botones-dualsense.ps1 -Juego "RUTA\DmC Devil May Cry"` cambia los iconos de Xbox por los de PlayStation (✕ ○ □ △, L1/R1, L2/R2, L3/R3 y cruceta), «Mando Xbox 360» por «Mando DualSense», y BACK/START por CREATE/OPTIONS. Los iconos ya vienen dentro del juego; el script solo los activa.

Para volver a los de Xbox, añade `-Deshacer`. Solo cambia lo que se ve: el mando tiene que funcionar ya en el juego (con Steam Input, por ejemplo).

## Inicio rápido

`.\inicio-rapido.ps1` quita los cinco vídeos de logotipos y guarda una copia de tus partidas en Documentos. Con `-Deshacer` vuelven.

Si Steam se queda en «Sincronizando la nube», apaga Steam Cloud para este juego en Propiedades › General.

## Límites

Los vídeos son de 1280×720 y 16:9 de origen: al llenar 21:9 se pierde un 12,5 % por arriba y otro por abajo. Con `PantallaCompleta = 0` se ven enteros. En `[Menus]` se puede desactivar el estirado o excluir menús concretos; el `.log` muestra sus nombres.

Compilar: `i686-w64-mingw32-gcc -O2 -shared -static -s -o DmC-21x9-ES.asi dmc21es.c`

El instalador se compila con `instalador/compilar.sh`. GitHub lo prueba en Windows con un juego simulado antes de publicarlo.
