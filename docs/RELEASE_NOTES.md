Primera versión de **Blue360 Companion**: instala, configura y diagnostica Blue360 en tu Xbox 360 RGH/JTAG desde el PC.

**Descargas**
- `Blue360-Companion-Setup-*.exe`: instalador para Windows 10/11.
- `Blue360-Companion-Portable-*.exe`: versión portable, sin instalar.
- `SHA256SUMS.txt`: huellas para comprobar las descargas.

**Qué hace**
- Encuentra tu consola en la red (FTP de Aurora/DashLaunch) y guarda la contraseña cifrada por Windows.
- Te dice en una pantalla si Blue360 está instalado, activo y sin plugins que choquen.
- Mapa de memoria de los plugins de `launch.ini`: ve qué plugins piden la misma zona y cuál no podrá arrancar.
- Instala Blue360 (oficial, Ultimate o tus propios `.xex`) con respaldo previo y la misma lógica de `launch.ini` que el Manager.
- Explorador de archivos, lector de registros con búsqueda y respaldos con restauración exacta.

Windows puede mostrar un aviso de SmartScreen porque el instalador no tiene firma de código: pulsa "Más información" y "Ejecutar de todas formas".
