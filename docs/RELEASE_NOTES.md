## 360 Companion 2.0.0

Blue360 Companion ahora se llama **360 Companion**, con un logo 360 nuevo. Tus consolas guardadas, la biblioteca, las carátulas y los respaldos se mantienen.

### Ahora también en Android
- APK para Android (teléfonos arm64) con la misma app que en Windows:
  - juegos y cambio de juego;
  - logros en tiempo real;
  - archivos de la consola;
  - Consola, DashLaunch y skins de Aurora;
  - tienda y apagado o reinicio.
- Vista móvil pensada para el pulgar: pestañas abajo, una columna y diálogos que suben desde abajo.
- La contraseña del FTP se cifra con una clave guardada en el Android Keystore.
- Las descargas de Internet (carátulas, tienda, actualizaciones) las hace Android.
- Lo que necesita archivos del PC (Instalar desde el PC, subir o descargar al PC, audio por capturadora) sigue siendo solo de Windows.

### Cambio de juego más rápido, también GOD y Arcade
- Un toque: si no hay un juego abierto, se abre sin preguntar.
- Con un juego abierto, la pregunta tiene la casilla **No volver a preguntar**. También se puede quitar en Ajustes › Consola y juegos.
- El cambio se detecta en menos de medio segundo con JRPC2, en lugar de esperar varios segundos.
- Los juegos **GOD y Arcade** se abren desde la app, desde Aurora o desde otro juego. Usan la función del sistema para contenido empaquetado (XamContentLaunchImageFromFileInternal) y hace falta JRPC2.

### Logros en tiempo real
- Cuando consigues un logro, aparece un aviso al momento con su icono, los puntos y tu progreso.
- La tarjeta **Jugando ahora** muestra tus logros del juego (por ejemplo 12/50 · 230/1000 G). Al tocarla se ve la lista: conseguidos con su fecha y pendientes.
- Solo lectura: la app lee tu perfil de la consola por xbdm y nunca lo modifica. Se puede desactivar en Ajustes.

### Conexión automática
- Al abrir la app se conecta sola a la última consola guardada, sin pulsar Conectar.
- Si la consola está apagada, lo reintenta cada 5 segundos.
- Si estás jugando, entra igual: el FTP vuelve solo al regresar a Aurora.
- Casilla en la pantalla de conexión y en Ajustes para desactivarla.
