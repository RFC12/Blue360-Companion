# Verificación de desarrollador de Android (quitar el aviso de Play Protect)

Play Protect reconoce cada APK por su huella. Cada versión nueva de 360 Companion es un APK que Google no ha visto, por eso pregunta «Se recomienda analizar la app» en cada actualización. La solución de Google para apps fuera de Play es registrar el paquete a nombre de un desarrollador verificado; así el aviso queda ligado al paquete y a la clave de firma, no a cada APK. Desde 2027 será obligatorio en todo el mundo para instalar apps en móviles Android certificados.

## Datos de la app

| Dato | Valor |
|---|---|
| Nombre del paquete | `io.github.rfc12.companion360` |
| Certificado de firma (SHA-256) | `3B:50:22:CA:15:96:06:A0:18:4A:06:E6:33:DB:B8:48:B4:91:00:43:B3:71:63:10:70:5A:BF:BD:E8:39:DE:AD` |
| Titular del certificado | CN=360 Companion, O=RFC12, C=CO |

La clave de firma está guardada en los secretos del repositorio (`ANDROID_KEYSTORE_B64`, `ANDROID_KEYSTORE_PASS`). No la cambies: el registro y las actualizaciones dependen de ella.

## Pasos (solo los puede hacer el titular)

1. Crea la cuenta en **Android Developer Console** (android.google.com/developerconsole). Si ya tienes Play Console, usa la página «Verificación de desarrollador de Android» de ahí.
2. Verifica tu identidad (nombre, dirección, correo, teléfono y documento). Hasta que termine no se pueden registrar paquetes.
3. **Package names → Register package name** → `io.github.rfc12.companion360`.
4. Si te pide la clave pública, elige el certificado SHA-256 de la tabla.
5. Si te pide demostrar la propiedad, copia el fragmento («snippet») que te da y guárdalo como secreto del repositorio:
   GitHub → Settings → Secrets and variables → Actions → New repository secret → nombre `ANDROID_ADI_SNIPPET`, valor el fragmento.
   (También vale pegarlo en el archivo `mobile/adi-registration.properties`.)
6. En GitHub → Actions → **Android** → *Run workflow*. Descarga el artefacto `apk`: ya va firmado con la clave de release y lleva el fragmento en `assets/adi-registration.properties`.
7. Súbelo en la consola (**Upload**). Google comprueba la firma y te avisa por correo cuando el paquete queda **Registered**.

Desde entonces todas las versiones publicadas llevan el fragmento automáticamente.

## Mientras tanto

En el aviso, «Analizar app» manda el APK a Google y luego instala (unos segundos). «Instalar sin analizar» también instala. Ninguna de las dos cosas cambia los datos de la app.
