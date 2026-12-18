# Cómo contribuir

¡Gracias por ayudar! 360 Companion es una app de Electron (Windows) y Capacitor + nodejs-mobile (Android) que comparten la interfaz (`src/renderer`) y la lógica (`src/core`, `src/main/handlers.js`).

## Empezar
```sh
npm install
npm start          # la app en el PC
npm test           # pruebas del núcleo (servidor FTP y xbdm simulados como los de la Xbox 360)
cd mobile && npm install && node scripts/build-www.js   # interfaz de Android
xvfb-run -a node mobile/test/android-shots.js <portadas-jpg> /tmp/shots            # capturas
AUDIT=1 xvfb-run -a node mobile/test/android-shots.js <portadas-jpg> /tmp/audit    # auditoría de diseño (20 tamaños)
```

## Reglas
- **La consola primero.** Nada que pueda congelarla: no se mandan `stop` ni `modules` por xbdm mientras un juego arranca, y solo se usan ordinales RPC comprobados. Nunca se toca la NAND, el KeyVault ni los eFuses.
- **Copia antes de cambiar.** Todo archivo de la consola que se sustituye o se borra se copia antes.
- **Sin contenido de Microsoft ni del XDK**, ni enlaces a juegos. Lo de terceros se descarga de su repositorio con su licencia.
- **Diseño:** la interfaz no usa frameworks. Los estilos nuevos van en `src/renderer/styles/` con los tokens de `mobile.css` (espacios de 4 en 4, 44 px de área táctil). Revisa las capturas antes de abrir el PR.
- **Textos:** en español y en inglés (`src/renderer/i18n.js`), con frases claras y sin jerga.

## Pull requests
Explica qué cambia y cómo lo probaste (pruebas, capturas, consola real si aplica). Las pruebas del CI tienen que pasar.
