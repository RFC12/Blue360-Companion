# Estado del plan 3.0 (para retomar el trabajo)

Estados: Pendiente · Hecho · Pruebas automáticas · Consola real · Bloqueado.

| Área | Estado | Notas |
|---|---|---|
| Navegación móvil 5 + «Más», barra lateral ≥600 px (Android), Atrás de Android (@capacitor/app) | Pruebas automáticas | Falta probar en un móvil físico el gesto Atrás |
| Áreas seguras (`--sa-*`), sin zoom en Android, teclado (focus a la vista) | Pruebas automáticas | SystemBars `insetsHandling: css` en capacitor.config.json |
| Auditoría de diseño (20 tamaños, `AUDIT=1`) | Hecho | 0 defectos graves en la última pasada; quedan toques de 36 px en chips secundarios |
| Lanzar / volver a Aurora sin esperar al FTP | Consola real | 1,8 s abrir GOD; 2,6 s volver a Aurora (antes 14,7 s) |
| Destacado e «Jugando ahora» al instante, ficha de Aurora en caché | Consola real (ficha 25 ms) | |
| Parches uno a uno en vivo, incompatibles | Consola real | DmC: Anisotropic + Show FPS, poner y quitar por separado |
| Repetidos en Aurora | Consola real | Castle Crashers y Castlevania |
| Avisos animados, importar plugins y layouts | Pruebas automáticas | |
| Dispositivos con nombre/tipo/icono | Pruebas automáticas | Falta vincular un móvil real |
| Carátulas en tableta (respaldo inline), 11 marcos nuevos | Pruebas automáticas | |
| README es/en, banner, plantillas, página web | Hecho | Pages se publica con `.github/workflows/pages.yml` |
| Puente remoto (fuera de casa) | Pendiente | Decidido dejarlo para después |
| Instalador multidisco, motor FTP con cola persistente, copias de seguridad, actividad | Pendiente | |
| Elegir layout activo de Aurora | Bloqueado | No se conoce cómo calcula Aurora el LayoutGUID |
| Dividir styles.css y handlers.js | Pendiente | Lo nuevo va en `src/renderer/styles/` |
