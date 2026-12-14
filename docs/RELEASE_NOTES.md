**Blue360 Companion 1.4.2**

**Arreglado**
- **Los juegos no se iniciaban desde la app.** Se mandaba a xbdm la ruta con la unidad de DashLaunch (`Hdd:\…`) y la carpeta terminada en barra. Ahora va como la usa xbdm (`Hdd1:\Games\Juego\default.xex`, carpeta sin barra final), igual que la herramienta XeCLI. Lo que se dice con xbdm queda en Ajustes › Diagnóstico para revisar cualquier fallo.
- **"Client is closed because read ECONNRESET" al navegar.** Si la consola corta la conexión (al reiniciar Aurora, lanzar un juego o tras un rato sin uso), la app reconecta sola y repite la operación.

**Nuevo**
- **Plugins de DashLaunch desde la app:** los 5 huecos `plugin1`–`plugin5` con un selector que navega por la consola (Hdd1, USB o cualquier unidad) para elegir el `.xex`. Se guarda con copia de seguridad, como el resto de `launch.ini`.
- **El mismo selector en todas las rutas de arranque** (Default, botones, configapp, Guide, Power…) y botón para vaciarlas.
