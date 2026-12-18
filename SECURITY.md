# Seguridad

## Versiones con soporte
Solo la última versión publicada recibe correcciones.

## Avisar de un problema
Si encuentras una vulnerabilidad (por ejemplo, algo que exponga la contraseña del FTP, el enlace PC–móvil o archivos de la consola), **no abras un reporte público**: usa [Security advisories](https://github.com/RFC12/Blue360-Companion/security/advisories/new) del repositorio. Respondemos en cuanto podamos.

## Cómo protege la app
- Habla con la consola solo en la red local. El enlace PC–móvil rechaza conexiones de fuera de la red local, usa un código de un solo uso y guarda solo el hash del token de cada dispositivo.
- La contraseña del FTP se guarda cifrada (DPAPI en Windows, Android Keystore en Android) y aparece como `###` en el registro.
- Las descargas de terceros (OpenRPC, XenonFPS) se comprueban con su SHA-256.
- Antes de sustituir o borrar un archivo de la consola se guarda una copia. Nunca se toca la NAND, el KeyVault ni nada fuera de los discos.
- El FTP de la Xbox 360 no tiene cifrado: no lo expongas a Internet.
