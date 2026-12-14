**Blue360 Companion 1.2**: ya puedes explorar tu consola por dentro.

**Arreglado**
- **Las carpetas no se abrían: siempre aparecía la raíz** (Game, Hdd1, HddX…). El FTP de Aurora ignora la ruta de `LIST /Hdd1` y devuelve siempre la raíz. Ahora la app entra en cada carpeta (`CWD`) antes de listar, descargar, subir, renombrar o borrar. Si la consola vuelve a responder con la raíz, la app reintenta entrando carpeta a carpeta.
- Por el mismo motivo, el escaneo de juegos y el estado de Blue360 no encontraban nada. Las dos cosas quedan arregladas.

**Nuevo**
- **Actualizaciones dentro de la app:** al abrir te avisa de la versión nueva con sus novedades. Con un clic se descarga, se instala y la app se reinicia sola (versión instalada). La portable avisa y abre la descarga.
- **Inicio rediseñado:** portada con tus juegos de fondo, logo animado, estado de la consola, cifras de tu biblioteca, carrusel 3D y accesos de colores. También puedes arrastrar juegos directamente al Inicio para instalarlos.
- **Tienda con imágenes:** vista previa de cada tema (Catppuccin cambia según el estilo que elijas), icono de cada script de Aurora y arte para el resto.

**Importante:** si tienes la 1.1.0, instala esta versión a mano una sola vez. Las siguientes se instalarán solas desde la app.

**Descargas**
- `Blue360-Companion-Setup-*.exe`: instalador para Windows 10/11, que se actualiza solo.
- `Blue360-Companion-Portable-*.exe`: versión portable.
- `SHA256SUMS.txt`: huellas de las descargas.
