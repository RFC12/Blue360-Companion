## Blue360 Companion 1.6.0

### Barra de la consola (en Juegos y en Consola › Información)
- **Volver a Aurora**: reinicia el panel (la ruta Default de DashLaunch).
- **Panel de Xbox**: abre el panel oficial de Xbox 360 desde la memoria interna. Es experimental; si no responde, usa "Volver a Aurora".
- **Ajustes de la consola**: lleva a Consola › Información y DashLaunch.
- **Reiniciar consola** y **Apagar**. Todo pide confirmación.

### JRPC2
- Apagar la consola, ver temperaturas (CPU, GPU, eDRAM, placa) y mandar avisos a la pantalla usan el plugin JRPC2.
- Si JRPC2 no está cargado, la app encuentra `JRPC2.xex` en Hdd1 y lo añade a los plugins de DashLaunch. Antes guarda una copia de `launch.ini` y después ofrece reiniciar.
- Cuando un juego .xex se abre desde la app, aparece un aviso en la TV.

### Juegos que daban error
- Los paquetes GOD y Arcade ya no se envían a xbdm. xbdm contestaba "OK" pero la consola no los abría.
- Ahora la app avisa con claridad y ofrece volver a Aurora para abrirlos desde allí.
- Los juegos .xex se siguen abriendo directamente.
