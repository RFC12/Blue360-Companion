# Novedades / Changelog

Todas las versiones con sus instaladores: [Releases](https://github.com/RFC12/Blue360-Companion/releases).

## 2.19.0

- Nuevo botón «Agregar» siempre visible arriba, y también en Inicio: elige archivos o carpetas, elige a dónde van y envíalos. Recuerda las últimas carpetas, permite crear una nueva y avisa antes de reemplazar algo.
- En Android ya se pueden subir archivos sueltos a cualquier carpeta de la consola.
- En Windows, suelta archivos en cualquier pantalla o pégalos con Ctrl+V.
- Si lo que agregas es un juego, un DLC o una actualización, ofrece Instalar para que quede donde Aurora lo encuentra.

## 2.18.0

- Nueva sección «latino» en la app de PC: español latino en juegos que en consola lo traen y en PC no lo ofrecen o lo esconden. Encuentra los que tienes en Steam (en cualquier disco), avisa si el idioma de Steam no es el correcto y los configura.
- Batman: Arkham Origins se activa con un botón. Alan Wake y Wolfenstein II se abren con el parámetro que hace falta.
- Black Ops II, Black Ops III y Wolfenstein II: instala el paquete de voces que ya tengas (RAR, ZIP, 7z o carpeta), guarda los originales y permite volver atrás. La app no incluye ni descarga voces.
- Parches de idioma: DmC Devil May Cry (PC) con voces en español, textos completos, vídeos y menús en 21:9.

## 2.17.0

- «Jugando ahora» siempre muestra la carátula y abre la ficha del juego, aunque la biblioteca todavía no lo tenga (se busca por TitleID y nombre oficial).
- El juego abierto vuelve a salir en Inicio en tiempo real.
- Buscador de Inicio: encuentra tus juegos por su nombre oficial (p. ej. «Assassin's Creed Rogue») y el que estás jugando; ya no llena la lista de coincidencias sueltas.
- La biblioteca ya no pierde juegos si una carpeta de la consola no responde al analizar (reintento y se conservan los que ya conocía). Esto hacía que los XEX bajaran de golpe.
- Cifras de Inicio: cada una abre Juegos con su filtro, y los juegos que no son GOD, XEX ni Arcade salen como «otros» para que cuadren con el total.
- Archivos: buscador que filtra la carpeta al escribir y botón «En subcarpetas» para buscar por toda la consola.

## 360 Companion 2.16.0

### Sin juegos repetidos en Aurora
- Tras mover juegos (con *Ordenar* o a mano), Aurora creaba una entrada nueva **sin carátula** y dejaba la vieja apuntando a donde ya no hay nada: salían repetidos (en tu consola, 356). Ahora la reparación automática los **une**: la entrada vieja, con su carátula, pasa a la ruta nueva y la de más se quita. Se aplica al abrir el siguiente juego (Aurora tiene su base abierta mientras está en pantalla).
- *Ordenar* ya mueve también la entrada de Aurora de cada juego, así que no vuelve a pasar.
- Las copias repetidas que se apartaban a `360Companion\Duplicados` se pueden **borrar** desde *Consola › Aurora* para liberar su espacio.

### Historial de instalaciones
- En *Instalar* hay un **historial**: qué se instaló, pasó a GOD u ordenó, cuándo, desde qué equipo, cuánto ocupa y **dónde quedó en la consola**. «Comprobar en la consola» mira si sigue ahí y si está completo; lo que quedó a medias de una instalación cancelada se puede borrar desde ahí.

### Instalar
- **GOD por defecto:** los juegos XEX se instalan como GOD en `Content\0000000000000000` (la ruta de la consola); se puede quitar.
- **Homebrew y ports se quedan como XEX** (TitleID FFFF…/0000…): escriben partidas y archivos en su carpeta y un GOD es de solo lectura. Ejemplo: Dragon Ball Z Budokai Tenkaichi 4.
- Juegos con miles de archivos pequeños (como Forza Horizon en XEX): varias conexiones a la vez y cada archivo pequeño en una sola orden (antes eran cuatro).

## 360 Companion 2.15.0

### Pasar a GOD, sin errores y sabiendo qué hace
- **Arreglado en Android:** «EACCES: permission denied, mkdir '/tmp/360c-a-god'». La copia de trabajo ahora va a una carpeta de la app donde sí se puede escribir, y se comprueba antes de empezar (también el espacio libre).
- Cada juego dice en qué va: *Juego 2 de 5 · Prototype · paso 1 de 3: copiando de la consola*, *paso 2 de 3: preparando el GOD*, *paso 3 de 3: subiendo el GOD*, con velocidad y tiempo que falta.
- Cómo se convierte: la carpeta del juego se ve como un disco (la «ISO» del paso 1 de las guías, pero sin escribirla) y se pasa a GOD como hace iso2god; probado en tu consola con Blood Drive, que arranca desde el GOD.
- Un juego que ya no está como XEX (por ejemplo, porque ya es GOD) lo dice así en vez de «No es un juego XEX».

### Más rápido
- **Varias conexiones a la vez:** al subir o bajar juegos con archivos grandes, la app usa 3 conexiones FTP en paralelo (los GOD tienen muchas partes de 170 MB). La cabecera del GOD sigue subiendo la última.
- **Android:** durante una transferencia el Wi-Fi se pone en modo de alto rendimiento (con el ahorro de energía del Wi-Fi la subida se quedaba en ~1 MB/s).
- Lecturas de disco en bloques de 1 MB.
- El límite real lo pone la red de la consola: la Xbox 360 E por Wi-Fi da unos 2–4 MB/s; con cable al router, bastante más.

### En segundo plano, con aviso
- **Android:** instalar, pasar a GOD y ordenar siguen con la app en segundo plano o la pantalla apagada: aviso con el progreso (MB, velocidad, minutos que faltan) y otro aviso al terminar o si falla.
- **PC:** aviso de Windows al terminar si la ventana no está delante.

### Cada juego en su sitio
- **Juegos › Ordenar:** los GOD y Arcade que estaban en carpetas propias (como `XPLAY 500\JUEGOSARCADE XBOX360`, `call of duty mw3`, `FC24`…) van a `Content\0000000000000000\<TitleID>\<tipo>`, junto con sus Title Updates, DLC y datos, que así sí se aplican. Se mueven dentro del mismo disco (instantáneo, no se copia nada) y las carpetas que quedan vacías se quitan. Las carpetas XEX con nombres como «00007000» toman el nombre del juego.
- Hecho en tu consola: 134 juegos Arcade y GOD movidos a Content con sus TU y DLC; `00007000` ahora es `Resident Evil HD Remaster`.

### Instalar
- Ya no aparece «nullnull» debajo de los discos.
- La carpeta de juegos XEX por defecto es la que ya usas (`XPLAY 500`), salvo que escribas otra.

## 360 Companion 2.14.0

### Instalar de verdad, desde el teléfono o el PC
- **Archivos del teléfono:** en Android, *Instalar* abre un explorador propio (Descargas, almacenamiento interno, tarjeta SD) para elegir juegos, RAR, ISO o carpetas. La primera vez pide «Acceso a todos los archivos». Antes, en Android los botones de elegir no hacían nada.
- **RAR:** en partes (`.part1.rar`, `.r00`…) y con contraseña. La app dice qué trae dentro, pide la contraseña y la comprueba antes de empezar, extrae (en un hilo aparte, sin congelar la app), instala lo que encuentra y borra lo extraído.
- **ISO de Xbox 360 → GOD** mientras se sube: sin crear archivos intermedios. Admite ISO completas (XGD1, XGD2, XGD3) y extraídas. Basado en iso2god-rs (MIT).
- **XEX → GOD al instalar:** una opción convierte las carpetas con `default.xex` (también las que vienen en un RAR) a GOD mientras se suben, sin copias. Las que no se pueden (archivos de más de 4 GB, xex sin TitleID) se instalan como XEX y la app lo dice.
- **Discos de la consola con su espacio:** el disco duro y los USB que tenga conectados, con lo que queda libre, actualizados solos mientras la pantalla está abierta. Si no cabe, no empieza.
- Cada juego dice si **ya lo tienes** en la consola, y cada Title Update o DLC si **tienes el juego base**.
- La carpeta de juegos XEX por defecto es la que ya usas (en tu consola, `XPLAY 500`), y los nombres se ajustan a lo que admite el disco de la Xbox (42 caracteres).

### Pasar tus juegos XEX a GOD
- En *Juegos › XEX → GOD* (o en la ficha de cada juego): eliges cuáles; la app copia cada carpeta a este equipo, la convierte a GOD mientras vuelve a la consola, comprueba que el GOD quedó entero y **solo entonces borra la carpeta XEX**, para no ocupar el doble. La biblioteca se actualiza y Aurora se vuelve a abrir para encontrar el GOD; la entrada vieja se quita sola.
- No deja convertir apps, paneles, homebrew sin TitleID ni carpetas con otros juegos dentro.

### Aurora y la biblioteca
- Juegos guardados en una carpeta con forma de TitleID (como tu `XPLAY 500\00007000`, el Resident Evil HD Remaster) ya salen en la biblioteca.
- La reparación de Aurora arregla los juegos que aparecen con un nombre sin sentido («00007000», un TitleID, «default»): les pone su nombre oficial.

### Buscador sin trabas
- Escribir o borrar deprisa en el buscador de la biblioteca o del inicio ya no traba la app en el teléfono: se espera a que pares de escribir y se reutilizan las tarjetas.

## 360 Companion 2.13.0

### Juegos con parches, siempre reconocidos
- Una **copia con parches** (la que crea la app para los juegos de carpeta) se reconoce como el juego original: misma versión, y la app sabe qué parches lleva. Antes salía como «otra versión» o daba error. Probado en consola con Red Dead Redemption.
- Un juego abierto **con parches puestos al arrancar** también se reconoce: para calcular la versión, la app usa los bytes originales que guardó. Probado con Gears of War (TU5).
- Los interruptores de cada parche leen de la memoria cuáles están puestos, también en las copias, y se pueden quitar uno a uno.

### Sin abrir el juego para comprobarlo
- Al abrir la ficha, la versión se comprueba sola (y queda guardada: la siguiente vez es inmediato).
- **Los GOD se comprueban sin abrirlos:** la app lee el `default.xex` del disco que hay dentro del GOD, por FTP y solo los trozos necesarios. Necesita la consola en Aurora (con un juego abierto el FTP está cerrado). Los Arcade siguen comprobándose abriendo el juego.

### Optimizar todos mis juegos
- En *FPS*: un botón revisa toda la biblioteca y, en cada juego con parches de Xenia para tu versión exacta, deja puestos los que le quitan trabajo a la consola (desenfoques, destellos, oclusión ambiental, profundidad de campo, sombras) y los probados en consola real, para que se apliquen al abrir el juego desde la app. Nunca pone los arriesgados (desbloquear FPS, 60 FPS, más resolución, más memoria de texturas, filtrado 16x). Tus elecciones manuales no se tocan, y cada juego optimizado se puede deshacer.
- Probado en tu consola: en tu biblioteca hay 10 juegos con parches que aligeran (Gears of War, Gears of War: Judgment, Red Dead Redemption, Batman: Arkham City, Bulletstorm, Forza Horizon 2, Halo 3, Halo 4, Halo: Reach, Army of Two: TFD); se aplican cuando pulses el botón. Assassin's Creed Rogue, Prototype, Call of Duty Black Ops I y II, Castlevania: Lords of Shadow 2 y los Crash no tienen parches de Xenia: para esos no hay nada que aplicar.
- Una guía honesta de qué ayuda al rendimiento en una consola real: 30 FPS estables antes que 60 que bajan, jugar desde el disco interno y no desde un USB, y solo los plugins de DashLaunch que uses.

### La biblioteca se mantiene sola
- La app revisa la consola sola al conectar, al volver a Aurora y cada minuto y medio en Aurora: los juegos que copias aparecen y los que borras desaparecen, con un aviso. No hace falta pulsar «Escanear». Solo lee los juegos nuevos; con un juego abierto o durante una transferencia no revisa nada.
- Las copias con parches ya no salen como un juego más.

### Encender la consola desde la app
- Botón **Encender la consola** en la pantalla de conexión y en *Energía y consola*. La Xbox 360 apagada no escucha la red (no existe «Wake on LAN») y el mando la enciende por radio, algo que un PC o un teléfono no pueden imitar; lo que sí escucha siempre es el **infrarrojo del mando multimedia**. La app envía esa orden de encender (protocolo MCE):
  - con el **emisor de infrarrojos del teléfono**, si lo tiene (muchos Xiaomi, Redmi, POCO y Huawei), o
  - con un **emisor de infrarrojos en la red** (un ESP8266 con Tasmota delante de la consola), que funciona desde el PC y desde cualquier móvil.
- Al responder la consola, la app se conecta sola.
- *Opciones de consola › Información* muestra qué consola es: placa (la tuya: **Corona**, Xbox 360 S o E), modificación (RGH/JTAG), los chips que admite esa placa (RGH 1.2 / RGH3), kernel (17559, el último) e ID. El tipo exacto de chip no se puede leer sin la NAND, y la app no la toca.

### La app pesa menos mientras juegas
- Con un juego abierto mira la consola cada 4 s (antes cada 2 s) y no lee bases de datos ni carátulas.

## 360 Companion 2.12.0

### Android y tabletas, rehechos para el dedo
- **Teléfono:** barra de abajo con 5 secciones (Inicio, Juegos, Archivos, Consola y **Más**), cabecera en una sola fila y botones de 44 px como mínimo (40 en los secundarios). FPS, Blue360, Tienda, Ajustes, Modo consola y Patreon están en «Más».
- **Tabletas, plegables y teléfonos en horizontal:** barra lateral con todas las secciones, letra algo mayor y cabecera compacta cuando hay poca altura.
- **Botón y gesto Atrás de Android:** cierra primero el teclado, el menú o la ventana; en Archivos vuelve a la carpeta anterior; después vuelve a la sección anterior y al inicio. Para salir hay que tocar Atrás dos veces, y nunca durante una transferencia.
- **Áreas seguras** (notch, cámara, barra de gestos) con los valores que da Android, también en WebView antiguos; el campo en el que escribes queda a la vista al abrir el teclado; sin zoom en horizontal (antes agrandaba toda la interfaz).
- Avisos a todo lo ancho encima de la barra, ventanas que no se salen de la pantalla, las rutas de DashLaunch ya no ensanchan la página y las pestañas de *Opciones de consola* ya no se pisan.
- **Auditoría de diseño automática:** cada pantalla se revisa en 20 tamaños (de 320×568 a 2560×1440, vertical y horizontal) buscando desbordes, cosas fuera de la pantalla, botones pequeños o tapados, textos cortados e imágenes deformadas, con informe navegable.

### Más rápido
- **Abrir un juego y volver a Aurora ya no esperan al FTP:** el panel se recuerda y la TU activa se coloca antes, en segundo plano. Medido en consola real: volver a Aurora pasó de 14,7 s a 2,6 s y abrir un GOD tarda 1,8 s.
- **El juego en marcha se ve al instante:** el destacado del inicio y la tarjeta *Jugando ahora* de Juegos cambian solos al abrir o cerrar un juego (antes había que cambiar de pestaña), con la ficha de Aurora (descripción, nota, género) en milisegundos. El estado de la consola se mira cada 2 s.

### Parches uno a uno mientras juegas
- Cada parche tiene su interruptor *Puesto / Quitado* con el juego en marcha: al quitarlo vuelven los bytes originales y los demás siguen puestos. La app lee de la memoria cuáles están puestos.
- Los parches que escriben en los mismos bytes salen como **incompatibles** y no se dejan juntar. Los de FPS solo se cambian al arrancar (en marcha pueden dejar el juego parado).

### Avisos, layouts, dispositivos y carátulas
- **Avisos:** «Ver» abre la escena animada en grande (entra, se queda y sale), con sonido, repetir y posición en la tele. Puedes **importar tus propios plugins de avisos (.xex)**.
- **Layouts:** importa tus propios `.cfljson` y reinicia Aurora desde ahí para verlos en su lista.
- **Dispositivos vinculados** con su modelo, tipo (teléfono o tableta), icono, identificador, última conexión y latencia; puedes ponerles nombre. El móvil también puede cambiar el suyo.
- **11 marcos de carátula nuevos:** Blanco, Negro, Azul, Platino, Clásicos, Metálico, Coleccionista, Minimalista, Retro, Arcade y Digital.
- Tabletas: si el WebView no abre la carátula como archivo, la app la pide entera y se ve igual.

### GitHub
- README nuevo en español e inglés con capturas reales en PC, tableta y teléfono, botones de descarga, preguntas frecuentes, hoja de ruta, guía para contribuir, seguridad y privacidad, plantillas de reportes y página web.

## 360 Companion 2.11.0

### Juegos en Aurora: análisis y arreglo automático
- **Opciones de consola > Juegos en Aurora**: muestra las carpetas donde Aurora busca juegos (con su profundidad), los juegos tuyos que Aurora no muestra y el motivo (fuera de sus carpetas, demasiado adentro, tapados por un acceso suelto, sin escanear), las entradas que apuntan a archivos que ya no están y los cambios pendientes. Puedes añadir o quitar carpetas y cambiar la profundidad.
- Se arregla solo al conectar: aparta los `default.xex` sueltos que tapan carpetas (a Hdd1/Apps, con copia), quita entradas sin juego y añade rutas o profundidad. Aurora tiene su base abierta mientras está en pantalla, así que la app escribe los cambios sola (con copia y comprobación) la próxima vez que abres un juego. Así volvió Gears of War 2 a Aurora en la consola de prueba.
- **Juegos repetidos**: detecta la misma entrada dos veces y el mismo juego en dos carpetas (no confunde discos de un mismo juego ni apps). Se queda la copia de la carpeta normal de la consola o la que Aurora tenía antes; la otra se mueve a `Hdd1/360Companion/Duplicados` (no se borra) y se puede devolver con un toque. Probado en consola real: Castle Crashers y Castlevania: SOTN dejaron de salir dos veces (221 → 219 entradas).

### Actualizaciones (TU) que se aplican de verdad
- **Opciones de consola > Actualizaciones** y en la ficha de cada juego: qué TU tiene Aurora guardadas, cuál está activa, y activar o desactivar con un toque. Se copia a su sitio en la consola para que cargue igual si abres el juego desde Aurora o desde la app, y se marca activa en Aurora.
- En el inicio, una franja con las TU activas.

### Opciones de consola, más cómodas y en el inicio
- El botón «Consola» ahora es **Opciones de consola**, con pestañas con icono en dos grupos (Consola y Aurora). También están en el inicio, junto a **Abrir Aurora** y **Reiniciar Aurora**.

### Ficha de los juegos desde Aurora
- El destacado y la ficha ya no usan Wikipedia: muestran la descripción, el estudio, la editora, el año, el género y la nota de Xbox Live que Aurora guarda del Marketplace de Xbox.

### Más fluido
- Las ventanas se cierran tocando fuera.
- El juego que estás jugando se actualiza solo cada 3 s, y el inicio cambia el destacado al cambiar de juego, sin tener que cambiar de pestaña.
- El cambio de juego aprende qué método funciona para cada combinación y lo usa primero.
- El registro de la app pesa menos (entradas largas resumidas, rota a los 8 MB).

## 360 Companion 2.10.0

### Tus portadas de Aurora, también en la app
- La app lee las portadas que tienes en Aurora, también las **personalizadas** (p. ej. una de PS2 puesta a mano), y las muestra en el inicio, la biblioteca, el buscador y la ficha, en PC y en Android. Se leen en segundo plano y solo se vuelve a descargar lo que cambió. Probado en una consola real: 201 portadas en menos de un minuto.

### Parches sin entrar al juego
- Si tienes una actualización (TU), la app la aplica en el equipo al `.xex` de tu juego y calcula su versión real, así reconoce los parches correctos **sin abrir el juego** (comprobado con Batman: Arkham City TU6 y Borderlands: The Pre-Sequel TU9).
- Si la actualización está guardada en Aurora pero no activada, te dice con cuál coincidirían los parches.

### Destacado con ficha
- El destacado del inicio va cambiando entre tus juegos y muestra un resumen, los géneros, el año, el estudio y la nota de la crítica con estrellas (de Wikidata y Wikipedia, guardado en el equipo). La ficha de cada juego también lo muestra.

### Avisos de la tele con vista previa
- **Consola > Avisos**: 5 diseños de avisos (plugins de DashLaunch) incluidos en la app. Se ven antes de ponerlos (colores, fondo, logo y sonido sacados del propio plugin) y se ponen con un toque: se copia el plugin, se cambia launch.ini con copia de seguridad y la consola se reinicia. Probado en consola real.

### Layouts de Aurora incluidos
- **Consola > Layouts**: 47 layouts de portadas de la comunidad (KiwiMeoWii, MatteIta, adriancaz, Victorxx18, Phoenix y más) para copiarlos a Aurora de una vez.

### Rendimiento y motor gráfico
- Inicio más ligero en Android: las portadas se cargan como archivo (no en base64 por el puente), sin desenfoques caros, el carrusel oscurece sin repintar y el estado de la consola se lee después de pintar.
- **Motor gráfico** en PC (Ajustes > Rendimiento de la app): Automático (DirectX 11), Vulkan, DirectX 11 u OpenGL. En Android lo elige el sistema.

## 360 Companion 2.9.2

### Inicio nuevo, sin bajar para llegar a las opciones
- **Buscador del launcher:** escribe el nombre o el TitleID de un juego, o lo que quieres hacer («apagar», «carátulas», «fps», «dashlaunch»…). En PC se abre desde cualquier pantalla con **Ctrl+K** o **/**.
- Panel superior limpio con el estado de la conexión, el buscador y los botones principales; a la derecha, el juego que estás jugando o uno destacado de tu biblioteca.
- Accesos rápidos compactos (Modo consola, FPS, Instalar, Archivos, Tienda, Blue360, DashLaunch y Temas) a la vista en PC y en Android.

### Más formas de ver tus juegos
- Vistas **Cuadrícula, Mosaico, Lista y Carrusel**, y orden por **Nombre, Tipo o Recientes**. La app recuerda lo que elegiste.

### Carátulas
- **Color de la caja** (verde como Xbox 360, negro, blanco, azul, rojo, morado, dorado u otro a elegir).
- Muestra la carátula actual del juego; miniaturas que cargan de 4 en 4 con opción de reintentar.
- El color del marco es independiente del diseño, y detecta la consola de origen de la carátula (PlayStation, Nintendo, Xbox…) para elegir colores automáticos.

### Rendimiento
- La pantalla de FPS se ordena en dos columnas y avisa cuando no hay ningún juego abierto.

## 360 Companion 2.9.1

- **Arreglado: después de reiniciar la consola la app se quedaba en «Reiniciando…»** y dejaban de funcionar los botones que hablan con la consola (como «Probar aviso»). Reiniciar ya no hace olvidar la consola: la app vuelve a conectarse sola.
- **Cambiar carátula desde la ficha del juego:** toca la portada o el botón «Cambiar carátula». Ahora la carátula se pone también en Aurora y se ofrece «Recargar Aurora» para verla al momento (antes desde la ficha solo cambiaba en la app).
- **Marcos de Xbox 360** para carátulas de otras consolas (PS2, DVD…): cinco diseños (Clásico, Verde, Oscuro, Plata y Mis imágenes) con miniaturas. Tapan la franja y el lomo de la otra consola. En «Mis imágenes» puedes usar tu propia franja y tu propio lomo.

## 360 Companion 2.9.0

### Carátulas propias bien ajustadas
- **Detecta trasera, lomo y portada** en una carátula completa, también de otras consolas (PS2, DVD…). Muestra cómo quedará en Aurora y deja mover y ensanchar el lomo a mano. Una imagen vertical se toma como portada.
- **Tamaño y calidad automáticos:** se compone a 900×600 (el formato de Aurora), reduciendo por pasos para que salga nítida, y avisa si la portada es demasiado pequeña.
- Arreglado: al elegir «Usar una imagen mía», la elección podía darse por cancelada.

### Parches más rápidos y con una barra que dice la verdad
- La app recuerda la huella de cada juego ya comprobado (por la versión de su ejecutable). La segunda vez el análisis es casi instantáneo en vez de leer ~20 MB de la consola (que da ~0,7 MB/s).
- Barra de progreso con etapa, porcentaje, MB, velocidad y tiempo restante; ya no va de un lado a otro.

### Avisos en la tele
- «Probar aviso de abrir juego»: un toque basta (muestra que está enviando y reintenta solo si la consola no contesta).
- La posición de los avisos de logros se elige sobre una tele, con el aviso de ejemplo en su sitio.

### Interfaz
- Versión instalada junto al logo. Ajustes en dos columnas en pantallas anchas.
- **Portugués y francés** (menú, inicio, juegos, energía y ajustes; lo demás, en inglés).
- **Apoyo en Patreon**: botón en la barra superior (PC) y en Ajustes → Acerca de.
- Acerca de: 360 Companion es de RFC12; créditos de terceros aparte (Blue360 de sebastian09781, basado en BT360 de Tupapa2712).

## 360 Companion 2.8.0

### Más fluida en Android y en cualquier equipo
- **Rendimiento según el equipo.** Al abrirse, la app mide tu móvil o PC (núcleos, memoria y fotogramas reales) y elige un nivel. En **Máxima fluidez** quita los efectos caros, acorta las transiciones y pone menos portadas a la vez. En **Equilibrado** quita los desenfoques y las animaciones de fondo. En **Máxima calidad** van todos los efectos. Se puede fijar en Ajustes → *Rendimiento de la app*.
- Medido con una biblioteca de 210 juegos y la CPU 4 veces más lenta: el inicio pasa de 30 a 60 fps quieto y al desplazarse, y abrir la ficha de un juego ya no se traba (antes, hasta 383 ms).
- Las listas largas solo dibujan lo que se ve y las portadas se cargan cuando hacen falta.
- **Tabletas:** en vertical la barra superior cabe en una línea; en horizontal se usa el diseño del PC.
- Conexión con la consola: una respuesta que llegaba tarde ya no se mezcla con la siguiente.

## 360 Companion 2.7.0

### Cambiar de juego sin bloqueos
- **Arreglado el bloqueo tras unos 30 cambios de juego.** Cada juego se abría de una forma que dejaba ocupado un hueco del plugin RPC (OpenRPC/JRPC2). Con unos 30 ocupados, la consola ya no aceptaba órdenes (ni cambiar de juego ni avisos) hasta reiniciarla. Ahora los juegos se abren en un hilo del sistema del plugin y cada orden se recoge al terminar. Comprobado en la consola real.
- **Si un juego no suelta el control, la app pasa por Aurora** (vuelve a Aurora, espera a que cargue y abre el nuevo). Probado en la consola real entre GOD, Arcade y XEX en todas las direcciones. GOD/Arcade → ciertos Arcade tarda unos 35 s.
- Las **herramientas del sistema** (reparar la partición de compatibilidad, instaladores de DashLaunch, XeLL) ya no salen como juegos. Antes de abrir una se pide confirmación con un aviso.

### Aviso en la tele al abrir un juego
- Diseños de texto («Jugando ahora», «Bienvenido a…», con tu gamertag, personalizado…), 12 iconos de la Xbox y botón «Probar en la tele». Admite acentos y la ñ. Sale unos segundos después de que el juego arranca.
- **Posición de los avisos de logros en la tele**, para todos los juegos o solo para uno.
- Avisos de logros en la app con **colores y efectos** (6 tonos con arcoíris, deslizar, rebote, brillo, destellos), arriba o abajo, con o sin sonido.

### Diseño
- **Botón ⏻ de arriba: menú de energía** con Volver a Aurora, Cambiar de juego, Reiniciar, Apagar, Panel de Xbox y Desconectar.
- **Inicio más limpio:** tus juegos pasan solos en el carrusel (una selección distinta cada vez) y el fondo de portadas se mueve despacio. Se respeta «reducir movimiento».
- **Móvil en horizontal:** barra superior compacta, nada se sale de la pantalla.
- **DashLaunch → Ajustes recomendados para jugar**, con el motivo de cada uno y aplicados con un botón.

## 360 Companion 2.6.0

### Rendimiento en la consola
- **Parches marcados según cómo van en una consola real.** Los parches de Xenia se hicieron para el emulador, y algunos dan bajones muy fuertes en la Xbox 360. Ahora cada uno lleva una etiqueta:
  - **«Aligera la consola»**: quitan trabajo a la GPU, como el desenfoque de movimiento, la oclusión ambiental, los destellos de lente, el bloom, la profundidad de campo o las sombras. Son los que reducen bajones.
  - **«Arriesgado en consola»**: desbloquear FPS, resolución, memoria de texturas, relación de aspecto o filtrado 16x. Cada uno explica por qué.
  - **«Probado en consola»**: correcciones de [XPatch360](https://github.com/bobber360/XPatch360) (MIT), por ejemplo «60 FPS V-Sync» en Red Dead Redemption. Se ocultan los parches que XPatch360 comprobó que fallan, y se avisa cuando un juego no merece parches (CoD4).
- **Medido en la consola real (Bulletstorm):** la app consultando FPS, temperaturas y logros no baja los FPS; se mantienen 30 FPS estables. Aun así, el perfil completo se relee cada 2 minutos en vez de cada 30 segundos mientras juegas.
- **DashLaunch → «Ajustes recomendados para jugar»:** enseña lo que falta para que XEX, GOD y Arcade arranquen sin problemas, con el motivo de cada ajuste, y lo aplica con un botón (con copia del `launch.ini`). Ningún ajuste de DashLaunch da más FPS por sí solo.

### Logros
- **Posición de los avisos** (Ajustes): arriba o abajo, a la izquierda, al centro o a la derecha, para todos los juegos o solo para uno. Se vuelve a poner en cada juego unos segundos después de que arranca. Tiene un botón «Probar aviso».

### Carátulas
- **Buscador en el selector de carátulas:** busca por nombre en XboxUnity y usa las carátulas de otro juego, útil para homebrew o juegos sin carátula.
- **«Usar una imagen mía»:** JPG o PNG desde el PC o el móvil. Se incluyen consejos de tamaño: portada 3:4 (600×800 o 900×1200), carátula completa 3:2 (900×600).
- Acceso rápido **«Carátulas de Aurora»** en Inicio.

### Android y pantalla de FPS
- La ficha de cada juego en el móvil va en una columna y ya no se sale por la derecha.
- La pantalla de FPS ya no parpadea: solo se redibuja lo que cambia.

## 360 Companion 2.5.0

### Carátulas y trucos para todos tus juegos
- **Carátulas y trucos para todo** (en Inicio y en *Carátulas de Aurora*): enseña los datos reales de tu consola y, con un paso, pone las carátulas que faltan e instala o actualiza los trucos de todos tus juegos.
- Las carátulas se escriben en DXT como las de Aurora (640 KB en vez de 2,3 MB). El codificador se comprobó con las pruebas de Aurora Asset Editor y leyendo carátulas reales de Aurora. Una carátula de 900×600 se codifica en unos 50 ms.
- Probado en la consola real: de 201 juegos en Aurora (más 7 del sistema), 14 ya tenían carátula buena y se respetaron. Se pusieron 186 carátulas nuevas (159 oficiales), cada una comprobada leyéndola de vuelta. Una no tiene carátula en XboxUnity. No hubo errores.
- **Trucos para todos mis juegos**: instala o actualiza los trainers de todos tus juegos que los tengan, contando también los que Aurora tiene en su base de datos. Filtros: sin instalar, instalados y con versión nueva. En la consola real: 61 de tus juegos tienen trucos y ya estaban todos instalados y al día.

### Modo consola, perfil y logros
- **Modo consola**: botón de la tele, arriba, o el atajo de Inicio. Abre la app a pantalla completa al estilo del panel de la Xbox 360, para usarla con el mando del PC: LB/RB cambian de pestaña, la cruceta o el stick mueven, A abre, B sale e Y muestra la ficha. También funciona con teclado y pantalla táctil.
  - Pestaña **Juegos**: tu biblioteca con el fondo de la carátula elegida.
  - Pestaña **Logros**: tus juegos con su progreso.
  - Pestaña **Consola**: volver a Aurora, FPS, perfil, carátulas y trucos, y reiniciar.
- **Perfil y logros**: tu gamertag, la imagen de jugador, el gamerscore y los juegos jugados con su progreso. Al tocar un juego se ven todos sus logros con sus iconos.
  - Se lee del perfil de la consola y es solo lectura.
  - El gamertag sale del archivo Account del perfil, descifrado con la clave pública de los perfiles retail. No se usa nada de tu consola (ni KeyVault ni CPU key).
  - Probado en la consola real: gamertag, imagen de jugador y 7 juegos leídos.
  - Limitación: el perfil con la sesión iniciada lo tiene abierto la consola, que no deja leerlo mientras sigas dentro. La app lo explica.
- Los avisos de logros en tiempo real ya estaban. No se puede dibujar el avatar 3D: lo genera el panel de la consola, y en el perfil solo están sus datos. Por eso se muestra la imagen de jugador.

### Enlace en tiempo real entre el PC y el móvil
- **Búsqueda automática**: el móvil encuentra el PC en tu red local. También puedes **escanear el QR** que muestra el PC o escribir la dirección y el código **a mano**.
- Si el PC cambia de dirección IP, el móvil lo vuelve a encontrar solo.
- Vincula el móvil con el PC en *Ajustes → Enlace* con un código de 6 cifras. El código vale 5 minutos y un solo uso. El PC solo guarda el hash del token, y en el móvil el token va cifrado con el almacén seguro de Android. Solo acepta conexiones de la red local.
- Modos:
  - **Independiente**: se comparten carátulas, biblioteca y trucos.
  - **Sincronizado**: además, el juego elegido, la ficha abierta, la categoría y la búsqueda.
  - **Espejo**: además, la sección y el desplazamiento. El desplazamiento se envía como "qué juego está arriba y qué parte se ve", así encaja en pantallas de tamaños distintos.
- Los eventos no rebotan entre dispositivos ni se aplican dos veces. Si se corta, se reconecta solo con espera progresiva, y mide la latencia.
- Medido en pruebas con la interfaz de Android simulada y el PC en el mismo equipo: el espejo PC → móvil se aplicó en 56 ms y el móvil → PC en 115 ms. Con dos equipos reales aún no está medido.

### Más fiable
- Los ajustes y la biblioteca se guardan de forma atómica: un cierre a medias no deja el archivo cortado.
- 360 Performance ya no pregunta por los módulos mientras un juego arranca.

## 360 Companion 2.4.0 (no publicada; incluida en la 2.5.0)

### Parches sin cuelgues de la consola
- **Jugar con parches** en juegos de carpeta (.xex) abre una copia del juego con los parches ya escritos (`default parches.xex`, junto al original, que no se toca). Como no hay que tocar la memoria del juego, los parches funcionan desde el primer instante. Probado en la consola real con Red Dead Redemption y Unlock FPS: **60 FPS estables**, sin cuelgues, y vuelta a Aurora sin problemas.
- Encontrada la causa de los cuelgues totales (la consola dejaba de responder incluso al ping): mientras un juego arrancaba, la app le pedía a la consola la lista de módulos o lo pausaba con el depurador. Eso ya no se hace nunca: ni al abrir juegos con parches ni en 360 Performance, que espera a que el juego lleve un rato en marcha.
- En GOD y Arcade los parches se ponen cuando el juego ya ha arrancado, y solo donde el código coincide con el original. La app no vuelve a pausar el juego.
- Algunos parches no sirven puestos a mitad de partida (Unlock FPS de Red Dead deja el juego parado). La app ahora lo explica y recomienda **Jugar con parches**.

### Carátulas de Aurora (nuevo)
- **Consola → Carátulas de Aurora** muestra los juegos de la base de datos de Aurora y marca los que no tienen carátula.
- Pon la de XboxUnity, una imagen tuya (carátula completa o solo la portada) o todas las que faltan de una vez.
- **Variantes**: elige entre todas las carátulas de XboxUnity de cada juego (región, edición, Platinum Hits…). La elegida se usa en Aurora y en la app; en la biblioteca, menú del juego → **Cambiar carátula**.
- Probado en la consola real: carátula de Red Dead Redemption puesta en Aurora y visible.
- Se escribe en el formato de Aurora (.asset, 900×600). La textura sale byte a byte igual que con la herramienta de Aurora Asset Editor. Antes de cambiar una carátula, se guarda una copia de la anterior en el PC.

### Android
- **Se actualiza dentro de la app**: descarga el APK nuevo de GitHub con su progreso y abre el instalador de Android. Solo acepta APK de este repositorio y de la misma app.
- Diseño más compacto:
  - cabecera de dos filas con botones de icono;
  - la pantalla de conexión ya se puede desplazar;
  - pestañas cortas;
  - sin botones repetidos en Juegos;
  - textos propios del móvil, como que la contraseña se guarda en el almacén seguro de Android.
- **Carátulas de verdad en vez de iconos**: XboxUnity entrega cada carátula redirigiendo a una dirección http, y Android no sigue esa redirección. Ahora la app la sigue por https.

## 360 Companion 2.3.0

### Se reconecta sola si la consola se apaga o se reinicia
- Ya no hace falta desconectar y volver a conectar. Mientras la consola no está, se ve un aviso fijo ("me reconecto sola en cuanto vuelva") con un botón **Probar ahora**.
- Al volver, la app espera a que la consola esté lista de verdad: Aurora con su FTP abierto, o un juego en marcha. En la consola real, xbdm contesta a los 18 s de reiniciar y el FTP de Aurora a los 30 s. Antes la app daba la consola por vuelta demasiado pronto.
- Cuando vuelve, abre una sesión FTP nueva: la vieja quedaba medio abierta y colgaba la siguiente orden.
- **La biblioteca ya no se borra**: escanear sin el FTP de Aurora, o perder la consola a mitad de escaneo, ya no guarda una lista vacía.

### Cambiar entre formatos
- Probado en la consola real con todas las combinaciones (carpeta, GOD, Arcade, Aurora) y con Castlevania: Lords of Shadow 2, Bulletstorm, PROTOTYPE, DmC, MW3 y varios Arcade: 13 de 13 cambios correctos, todos en 1,5–4,5 s.
- La app lee la respuesta real de la consola al abrir un paquete. Un GOD con licencia de otra consola o perfil (como un Bayonetta descargado en otra cuenta) daba "no cambió de juego". Ahora explica la causa y ofrece activar **licpatch** en DashLaunch (con copia de launch.ini y reinicio).
- Si el plugin RPC está ocupado justo al cargar un juego, se vuelve a intentar en vez de pedir que instales JRPC2.
- Pedir Aurora estando ya en Aurora no hace nada.

### Parches: comprobación automática en GOD y juegos con actualización
- Si el juego es GOD/Arcade o tiene una actualización instalada, aparece **Abrir y comprobar**: la app abre el juego, espera a que cargue y compara su código en memoria con los parches.
- Probado con DmC Devil May Cry (GOD): versión comprobada y **60 FPS** aplicado en vivo, de 30 a 60 FPS.

### Trucos
- Botón **Trucos y parches** en la tarjeta *Jugando ahora*, junto a Cambiar de juego y Salir a Aurora.
- La caja de trucos dice si el trainer está cargado en el juego en marcha. Aurora solo carga los trainers cuando abre ella el juego (Y > Trainers): si lo abriste desde la app, el juego va sin trucos, y ahora la app lo avisa y explica cómo cargarlos.

## 360 Companion 2.2.0

### Cambiar de juego ya no te deja en el panel de Xbox
- La causa estaba en la orden que usaba la app (XamLoaderLaunchTitle). Cerraba el juego, pero a veces el nuevo no llegaba a arrancar y la consola caía al panel original de Xbox. Ahora usa **XamLoaderLaunchTitleEx**, que monta la carpeta del juego como hace Aurora.
- Probado en una consola real: carpeta → carpeta, carpeta → GOD, GOD → Arcade, Arcade → carpeta y vuelta a Aurora, todo desde dentro de los juegos y en unos 2 segundos cada cambio.
- Un cambio solo cuenta como bueno si al final hay un juego en marcha. Si la consola cae al panel, la app abre el juego desde ahí.
- Si un juego no llega a arrancar, la consola vuelve a **Aurora**, nunca al panel de Xbox, y la app explica qué pasó.
- Dentro de un juego, Archivos usa rutas de dispositivo cuando xbdm rechaza las de Hdd1:.

### Parches de FPS y gráficos (nuevo)
- Parches de Xenia Canary (game-patches) para tus juegos: FPS desbloqueados, sin desenfoque, filtrado anisótropo y más. Están en la ficha del juego (filtro **Con parches**) y en **rendimiento**.
- La app comprueba que tu copia es exactamente la versión de cada parche antes de dejar aplicarlo: calcula el mismo hash de módulo que Xenia. Con otra versión lo avisa y no aplica nada.
- **Aplicar en el juego**:
  - los parches se escriben en la memoria del juego en marcha, sin tocar archivos;
  - vale para juegos de carpeta, GOD, Arcade y juegos con actualización;
  - se pueden quitar con **Quitar parches**;
  - con **Aplicar siempre al abrir este juego** se aplican solos cada vez (comprobando antes la versión).
- **Crear copia con parches**: un .xex nuevo sin cifrar en la misma carpeta, como el que generan xextool o Mod XEX. El original no se toca. Se abre desde la app con **Jugar con parches**.
- La app descifra y descomprime los .xex por sí misma (AES y LZX), sin xextool.

### Rendimiento
- El frame time de cada fotograma, el 1% low y los tirones ahora funcionan en la consola real. Antes no se encontraba el anillo de XenonFPS, que en la versión real está separado de su índice.

## 360 Companion 2.1.0

### 360 Performance (nuevo)
- Nueva página **rendimiento** con los FPS del juego en tiempo real:
  - frame time;
  - 1% y 0.1% low;
  - media, mínimo y máximo;
  - P99;
  - tirones.
- Gráfica de cada fotograma con guías en 60 y 30 FPS. Los tirones se marcan en rojo.
- **Benchmark** de 30 s a 5 min, o manual. Guarda el resultado y exporta un CSV con cada fotograma.
- **Ventana flotante** en PC: un contador pequeño que queda encima de todo, por ejemplo sobre la capturadora.
- Temperaturas de CPU, GPU, eDRAM y placa, con JRPC2 u OpenRPC.
- Los datos los mide **XenonFPS** (Pooka, MIT) dentro de la consola:
  - la app lo descarga de su GitHub, comprueba que es la versión revisada y lo añade a DashLaunch;
  - el contador de la tele tiene 4 modos: FPS, FPS con frame time, estadísticas y sensores;
  - se controla con RS más la cruceta.
- Con el contador de la tele oculto, la app mide los FPS reales. Para el frame time de cada fotograma, hay que mostrar el contador.
- XenonFPS solo funciona con el kernel 17559.

### Trucos (trainers)
- Pestaña **Trucos** en la tienda y filtro **Con trucos** en Juegos.
- En los detalles de cada juego se ven sus trainers. Vienen del Aurora JTAG/RGH Trainer Pack de StonedModder.
- La app los instala en la carpeta de trainers de Aurora. En la consola se activan desde Aurora: Y sobre el juego y luego Trainers.
- Úsalos solo sin conexión a Xbox Live.

### Cambio de juego más fiable
- Antes de cambiar, la app pregunta a la consola qué hay abierto, en lugar de fiarse de lo último que vio.
- Si un método no cambia el juego, prueba el siguiente: JRPC, magicboot y un reintento.
- Si todo falla, la app lo dice y no deja solo el aviso de que el juego se está abriendo.
- Los juegos GOD y Arcade con ruta poco habitual ya no se confunden con Aurora.

### Archivos
- Al arrastrar archivos sobre una carpeta de la lista, se suben dentro de esa carpeta. Un aviso indica dónde.
- Si el sistema no entrega la ruta de los archivos arrastrados, la app lo avisa en lugar de no hacer nada.

### Reinicios y pérdida de conexión
- Tras reiniciar la consola desde la app, esta espera a que vuelva y se reconecta sola, también en Android.
- Si la consola deja de responder, la app lo indica y se actualiza al volver.
- En Android, se actualiza al volver a primer plano.

### OpenRPC
- Puedes elegir entre OpenRPC y JRPC2 desde Consola › Información.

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

### OpenRPC, alternativa de código abierto a JRPC2
- En Consola › Información (o cuando una función lo necesita) puedes elegir el plugin RPC:
  - **OpenRPC 1.0.0**: código abierto (MIT), mismos comandos que JRPC2 y con correcciones de estabilidad. La app lo descarga de su GitHub y solo lo acepta si coincide exactamente con la versión revisada (SHA-256 fijado). Lo pone en el hueco de JRPC2.
  - **JRPC2**: el que ya tengas en Hdd1. No se borra al pasar a OpenRPC, así que puedes volver.
- Antes de tocar `launch.ini` se guarda copia. El cambio se activa al reiniciar la consola.

### Logros en tiempo real
- Cuando consigues un logro, aparece un aviso al momento con su icono, los puntos y tu progreso.
- La tarjeta **Jugando ahora** muestra tus logros del juego (por ejemplo 12/50 · 230/1000 G). Al tocarla se ve la lista: conseguidos con su fecha y pendientes.
- Solo lectura: la app lee tu perfil de la consola por xbdm y nunca lo modifica. Se puede desactivar en Ajustes.

### Conexión automática
- Al abrir la app se conecta sola a la última consola guardada, sin pulsar Conectar.
- Si la consola está apagada, lo reintenta cada 5 segundos.
- Si estás jugando, entra igual: el FTP vuelve solo al regresar a Aurora.
- Casilla en la pantalla de conexión y en Ajustes para desactivarla.
