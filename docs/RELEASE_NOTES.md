**Blue360 Companion 1.4**: asistente de xbdm y skins de Aurora que sí se aplican.

**Arreglado**
- **Cambiar la skin de Aurora daba "550 Could not create file" y no cambiaba nada.** Mientras Aurora está abierta tiene su base de ajustes bloqueada, así que no se puede escribir por FTP. Ahora la app deja en la consola un script ("Blue360 Skin") que aplica la skin desde dentro de Aurora, como hacen los scripts oficiales. Solo hay que ejecutarlo una vez (Back › Scripts › Utility Scripts › Blue360 Skin) y elegir "Sí" para reiniciar Aurora. Después la app comprueba que el cambio quedó hecho.

**Nuevo**
- **Asistente "Ejecutar juegos desde el PC":** comprueba que `xbdm.xex` está en Hdd1 (o lo sube desde el PC), lo añade a DashLaunch con copia de seguridad, revisa los choques de memoria y espera a que reinicies la consola. Cuando xbdm responde, te avisa de que todo está listo.
- **Vistas previas de tus skins:** cada skin muestra la imagen que lleva dentro su `.xzp`. Se descarga una vez y se guarda en el PC.
