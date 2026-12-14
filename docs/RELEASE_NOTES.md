## Blue360 Companion 1.8.0

### Ahora funciona estando dentro de un juego
- **Cambiar de juego desde un juego.** Dentro de un juego, la consola ignora la orden `magicboot`: contestaba "OK" pero no cambiaba. Ahora la app usa JRPC2, el mismo método que los lanzadores caseros, y comprueba que el juego cambió de verdad. Si no cambia, lo dice en lugar de fingir.
- **Volver a Aurora, reiniciar y apagar** funcionan dentro de los juegos. Estas órdenes van directo por xbdm, sin esperar al FTP.
- **Sin cuelgues cuando el FTP se cierra.** Aurora cierra su FTP mientras juegas. Antes la app se quedaba esperándolo y se perdía la información de la consola. Ahora lo detecta en un segundo:
  - La cabecera muestra "En juego: nombre · FTP en pausa".
  - Consola › Información enseña los últimos datos leídos.
  - Las funciones que no necesitan FTP siguen disponibles.
- La tarjeta **Jugando ahora** se actualiza sola al cambiar de juego.

Para cambiar de juego desde dentro de otro hace falta JRPC2 cargado en DashLaunch.
