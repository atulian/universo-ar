# Universo AR — Arquitectura técnica

Plataforma web de videojuegos multijugador en realidad aumentada. Funciona desde el
navegador del teléfono, sin instalar nada. Varias personas miran la misma mesa, pared o
techo y ven el mismo mundo 3D en el mismo lugar físico.

Este documento explica qué tecnologías se eligieron y por qué, cómo están separados los
módulos y qué está hecho y probado en cada fase. Las afirmaciones sobre dispositivos
siempre distinguen entre **probado en teléfono físico**, **probado en simulación** y
**sin probar**.

---

## 1. Decisión central: cómo se comparte el espacio entre teléfonos

### El problema

Que todos los teléfonos reciban las mismas coordenadas no alcanza. Cada teléfono tiene que
saber **dónde está él** respecto de un punto físico común. Sin esa referencia, cada uno
ubicaría el mundo en un lugar distinto de la mesa.

### Opciones evaluadas

| Tecnología | Android Chrome | iPhone Safari | Referencia compartida entre teléfonos | Veredicto |
| --- | --- | --- | --- | --- |
| **WebXR `immersive-ar`** (ARCore) | Sí | **No** (Safari en iPhone no expone WebXR AR) | No hay anclas compartidas en la web. Cada teléfono tiene su propio origen | Excluye iPhone. Sirve como **mejora futura** en Android |
| WebXR image tracking | Solo con flag experimental | No | Sí, con una imagen común | No usable en producción |
| **AR.js** (ARToolKit) | Sí | Sí | Sí (marcador) | Funciona, pero la base de código es vieja y la integración con Three.js actual es rígida |
| **MindAR** (seguimiento de imagen natural) | Sí | Sí | Sí (imagen) | Robusto pero pesado (TensorFlow.js) y lento en gama media. Controla su propio render |
| **Marcador fiducial propio** (ArUco/AprilTag + pose propia) | Sí | Sí | **Sí** | **Elegido para la Fase 1** |
| Anclas en la nube (8th Wall, Niantic, etc.) | Sí | Sí | Sí | Servicios pagos y cerrados, dependencia externa |

### Lo elegido

**Una hoja impresa con marcadores (tablero de 6 AprilTag) es el origen del mundo.**

1. Cada teléfono abre su cámara con `getUserMedia` (funciona en Safari iOS y Chrome Android).
2. Un Web Worker detecta los marcadores en cada cuadro (una copia de `js-aruco2` adaptada a
   módulos ES, en `client/ar/vendor/`, diccionario AprilTag 25h9) y afina las esquinas con
   precisión subpíxel (ajuste de rectas sobre los bordes).
3. Con las esquinas de **todos** los marcadores visibles se calcula una homografía del tablero
   (DLT normalizada). Si un marcador queda tapado, los otros alcanzan.
4. **Autocalibración de la cámara:** la distancia focal de cada teléfono se estima sola a partir
   de las homografías (restricciones de ortogonalidad de la rotación). No hace falta saber el
   modelo de teléfono.
5. Se obtiene la pose de la cámara respecto de la hoja y se refina minimizando el error de
   reproyección (Levenberg-Marquardt con jacobiano analítico). Luego se suaviza con un filtro One Euro (quita el temblor sin
   agregar retraso cuando el teléfono se mueve rápido).
6. Todo el contenido 3D vive en coordenadas de la hoja. **Como todos los teléfonos ven la misma
   hoja, todos ubican el mundo en el mismo lugar físico.**
7. Si la hoja sale de cuadro por un momento, el giroscopio mantiene la orientación (solo si el
   sistema verificó, mientras veía la hoja, que el giroscopio es coherente con la cámara).

Propiedad útil: con una focal mal estimada, los puntos **sobre** la superficie siguen cayendo
exactamente en su lugar (la homografía es exacta en el plano). El error solo afecta a objetos
altos. Por eso el juego sobre una mesa es muy tolerante.

### Mejora prevista (no implementada): modo híbrido en Android

En teléfonos con WebXR + acceso a cámara (Chrome Android con ARCore), la hoja se usaría solo
una vez para alinear, y después ARCore seguiría el movimiento aunque la hoja no esté a la
vista. El motor AR ya está diseñado con un `TrackingProvider` intercambiable para agregarlo
sin tocar los juegos.

### Lo que el sistema NO hace

- No hay seguimiento espacial automático entre teléfonos sin la hoja. La hoja es obligatoria.
- No detecta superficies sin marcador. "Detectar superficie" significa: con la hoja a la vista
  y el sensor de orientación del teléfono, el sistema sugiere mesa, pared o techo por el ángulo
  de la hoja respecto de la gravedad. Sin sensor (o sin permiso en iPhone) sugiere mesa y el
  anfitrión elige.
- Las imágenes de la cámara **nunca salen del teléfono**. Solo viajan poses y posiciones.

---

## 2. Vista general

```
┌──────────────────────── Teléfono (navegador) ────────────────────────┐
│  UI React (inicio, catálogo, perfil, sala, ajustes)                  │
│        │                                                             │
│  Estado global (store)  ◄──── NetClient (WebSocket, reconexión,      │
│        │                       sincronía de reloj, ping)             │
│        ▼                                                             │
│  GameScreen ─► ARSession ─► CameraSource (getUserMedia)              │
│              │          MarkerTracker ─► Worker (detección)          │
│              │            pose · focal · filtro · giroscopio         │
│              ▼                                                       │
│           Engine (Three.js): render, perfiles, sombras, FX, audio    │
│              │                                                       │
│           Juego cliente (módulo): escena, interpolación, entrada     │
└──────────────┼───────────────────────────────────────────────────────┘
               │ JSON por WebSocket (solo intenciones del jugador)
┌──────────────▼──────────── Servidor Node.js ─────────────────────────┐
│  HTTP (sirve la web) · /ws · /api/records                            │
│  Sesiones (identidad con token HMAC, límite de mensajes)             │
│  RoomManager ─► Room (fases, anfitrión, reconexión, calibración)     │
│                   └─► Juego servidor (simulación autoritativa 20 Hz) │
│  Records (persistencia en disco)                                     │
└──────────────────────────────────────────────────────────────────────┘
```

Un solo servicio Node sirve la web y el WebSocket en el mismo origen. Eso simplifica HTTPS
(obligatorio para usar la cámara) y el despliegue.

---

## 3. Módulos

```
universo-ar/
├── shared/            Código común cliente/servidor
│   ├── protocol.ts    Mensajes tipados (cliente→servidor y servidor→cliente)
│   ├── types.ts       Sala, jugador, calibración, superficies
│   ├── games.ts       Catálogo de juegos (metadatos, modos, límites, superficies)
│   ├── characters.ts  Personajes y avatares
│   ├── board.ts       Definición del tablero de marcadores (posiciones en metros)
│   ├── boardSvg.ts    Dibujo de la hoja imprimible (SVG y PDF salen de acá)
│   ├── area.ts        Transformaciones hoja ⇄ área de juego
│   ├── lab.ts         Objetos, orbes y colisiones del Laboratorio (cliente y servidor)
│   └── validate.ts    Saneamiento de datos de entrada
├── server/
│   ├── app.ts         HTTP + archivos estáticos + WebSocket + API de récords
│   ├── index.ts       Arranque (puerto, carpeta de la web, archivo de récords)
│   ├── Session.ts     Una conexión: identidad, límites, despacho de mensajes
│   ├── RoomManager.ts Códigos de sala, alta y baja
│   ├── Room.ts        Fases, anfitrión, listos, reconexión, calibración, bucle de juego
│   ├── identity.ts    Tokens HMAC (reconexión sin base de datos)
│   ├── records.ts     Récords por juego y modo
│   └── games/         Un módulo de simulación por juego (interfaz ServerGame)
├── client/
│   ├── app/           Arranque, navegación, ARSession (une cámara, seguimiento, motor y red)
│   ├── net/           NetClient: conexión, reintentos, reloj del servidor
│   ├── state/         Store global, perfil y ajustes persistentes
│   ├── ar/            Cámara, worker de detección, pose, focal, filtros, giroscopio,
│   │                  guías de calibración
│   ├── engine/        Render, perfiles gráficos, entorno, partículas, audio, háptica,
│   │                  carga de modelos, animación
│   ├── games/         Un módulo cliente por juego (interfaz ClientGame) + registro
│   ├── screens/       Pantallas: inicio, sala, unirse, partida, perfil, récords, ajustes
│   └── ui/            Componentes: íconos, logo, emblemas, QR, escena de portada
├── scripts/           Generador de la hoja (PDF/SVG) y render sintético para pruebas
└── tests/             Unitarias (pose, focal, salas, simulación) y E2E con cámara simulada
```

### Cómo se agrega un juego nuevo

1. Metadatos en `shared/games.ts` (nombre, jugadores mín./máx., superficies, modos).
2. Simulación en `server/games/<juego>.ts` implementando `ServerGame`.
3. Escena e interfaz en `client/games/<juego>/` implementando `ClientGame`.
4. Registrar ambos en `server/games/index.ts` y `client/games/index.ts`.

Salas, QR, reconexión, calibración, motor AR, render, FX, audio y récords se reutilizan sin cambios.

---

## 4. Multijugador

- **Transporte:** WebSocket (`ws`) con mensajes JSON. Mismo origen que la web.
- **Autoridad:** el servidor simula el juego. Los clientes solo mandan intenciones
  ("agarro este objeto", "disparo con este rayo"). El servidor valida y decide.
- **Identidad:** el servidor entrega `playerId` + `token = HMAC(secreto, playerId)`. El teléfono
  lo guarda. Al reconectar se valida el token sin base de datos.
- **Salas:** código corto de 4 letras sin caracteres ambiguos y QR con
  `https://<sitio>/?sala=CODIGO`. Entre 2 y 10 jugadores; cada juego define su límite.
- **Fases de la sala:** `lobby → calibrating → playing → results → lobby` (revancha).
- **Reconexión:** si se corta, el lugar queda reservado 60 s. El cliente reintenta con espera
  creciente y vuelve a la misma sala y partida. Si se va el anfitrión, el rol pasa a otro jugador.
- **Sincronía:** el servidor emite el estado a 20 Hz. El cliente interpola con 100 ms de margen
  sobre el reloj del servidor (estimado por ping). El jugador que arrastra o dispara ve su acción
  al instante (predicción local) y luego se reconcilia.
- **Coordenadas en red:** siempre en el sistema del **área de juego** (metros, origen en el centro
  del área). Así la lógica no depende del marcador.
- **Protección:** tamaño máximo de mensaje, límite de mensajes por segundo, saneamiento de
  números/vectores/nombres, validación de permisos (solo el anfitrión inicia, calibra o cierra).

---

## 5. Calibración de superficie

Sistemas de coordenadas:

- **Hoja** (mundo): origen en el centro de la hoja, X a la derecha, Y hacia el borde superior
  impreso, Z saliendo del papel. Metros.
- **Área de juego**: origen en el centro del área, **Y = normal de la superficie** (hacia los
  jugadores), X = ancho del área. Es igual para mesa, pared y techo. Cada calibración guarda
  además el vector **gravedad** expresado en el área (mesa `(0,-1,0)`, techo `(0,1,0)`, pared en
  el plano), para los juegos que la necesiten (Wall Climbers).

Flujo del anfitrión:

1. *Preparar la mesa* desde la sala: todos pasan a la pantalla de calibración.
2. Apuntar a la hoja. La primera vez que la ve, el sistema sugiere la superficie (por el
   sensor de orientación) y gira el área para que quede de frente al anfitrión, en múltiplos
   de 90° respecto de la hoja. Mientras tanto se dibujan sobre la hoja el contorno de cada
   cuadrado reconocido y una flecha hacia el borde superior.
3. Ajustar con controles: superficie, tamaño (0,4× a 2,2× del sugerido), giro y *Girar 90°*.
   O *Marcar esquinas*: tocar 4 puntos de la superficie (rayo desde la cámara al plano de la
   hoja) y el sistema ajusta el rectángulo más cercano.
4. La cuadrícula del área (5 cm), su borde y una flecha de frente se ven en vivo.
5. *Compartir esta área*: la calibración va al servidor, que la valida y la reparte a todos,
   junto con el ancho real impreso de la hoja.

Los demás teléfonos solo tienen que ver la hoja. Cada jugador reporta si está alineado y la
sala lo muestra. Se puede recalibrar en cualquier momento.

---

## 6. Motor 3D y presentación

- **Three.js** (WebGL 2), cámara del teléfono en un `<video>` de fondo y lienzo transparente
  encima. Proyección calculada desde la focal estimada y el recorte "cover" de la pantalla.
- Materiales PBR (`MeshStandardMaterial`/`MeshPhysicalMaterial`) con mapa de entorno generado
  (PMREM), sin descargar HDR.
- **Sombras sobre la superficie real:** un plano invisible que solo recibe sombras, para que los
  objetos virtuales proyecten sombra sobre la mesa física.
- **Brillo sin posprocesado:** halos aditivos sobre objetos emisivos (funciona sobre el lienzo
  transparente y es barato en móviles). La mezcla aditiva no toca el canal alfa del lienzo,
  para no «lavar» la imagen de la cámara.
- **Líneas gruesas:** las guías y bordes se dibujan como tiras de triángulos de ancho real
  (milímetros), con un trazo oscuro debajo. Las líneas de 1 px de WebGL eran invisibles sobre
  papel blanco.
- **Partículas** por instancias con piscinas reutilizables: chispas, humo, anillos de onda,
  estelas, rayos.
- **Animación:** modelos glTF con `AnimationMixer` y transiciones suaves entre clips.
- **Audio:** WebAudio con sonidos sintetizados (sin archivos), audio espacial con el teléfono
  como oyente. Vibración con `navigator.vibrate` (Android; Safari en iPhone no la soporta).

### Perfiles gráficos

| | Ultra | Alto | Rendimiento |
| --- | --- | --- | --- |
| Resolución del lienzo | hasta 2,5× | hasta 1,75× | 1–1,25× |
| Antialiasing | MSAA | MSAA | No |
| Sombras | 2048 px, suaves | 1024 px, suaves | 512 px, básicas |
| Partículas | 100 % | 60 % | 30 % |
| Detección (lado largo) | 960 px | 800 px | 640 px |
| Halos y luces extra | Sí | Sí | Reducidos |

El modo **Auto** elige el perfil inicial según la GPU, memoria y núcleos, y mide los cuadros
por segundo: si no sostiene ~55 FPS baja primero la resolución, luego sombras y partículas.
La jugabilidad (detección, red, entrada) nunca se recorta para sostener efectos.

---

## 6 bis. Paintball en casa (cámara libre, sin hoja)

Los juegos con `free: true` en `shared/games.ts` no calibran un área: cada teléfono reconoce el
cuerpo de la otra persona con MediaPipe Pose (modelo lite), dentro del teléfono y en un worker.

- `client/games/paintball/body.ts`: 15 puntos del cuerpo → un sistema de coordenadas por parte
  (cabeza, torso, brazos, piernas). Decide en qué parte cayó un disparo y dónde se dibuja cada mancha.
- Una mancha se guarda como parte + posición + frente/espalda, no como un punto de la pantalla.
  Por eso se mueve con la persona y se ve en el mismo lugar desde cualquier teléfono.
- `server/games/paintball.ts`: vida, munición, recargas, cadencia, puntos, caídas y la lista de manchas.

Límites:
- Si el disparo dio en el cuerpo lo decide el teléfono que dispara; el servidor no ve la cámara.
- No distingue quién es quién: máximo dos jugadores, y se le pega a cualquiera que aparezca en la mira.
- Frente y espalda se deducen del orden de los hombros: de perfil es aproximado.
- No hay oclusión: un mueble delante no frena la pintura si el reconocedor igual ve el cuerpo.
- Probado en Chromium con una foto real como cámara. Falta probarlo en teléfonos físicos.

## 6 ter. Wall Climbers (pared o techo, sin hoja)

- `shared/climb.ts`: grilla de 10×15, nueve piezas, trampas en función del reloj compartido y la
  física del personaje. La misma física corre en el teléfono (respuesta inmediata) y en las pruebas.
- `server/games/climb.ts`: fases armar, cuenta, trepar y puntos; valida dónde se puede poner cada
  pieza, cuánto se movió cada quien, llegadas, caídas y rescates.
- `client/games/climb/anchor.ts`: el lugar se marca apuntando. El giroscopio mantiene el hueco fijo
  al girar el teléfono. **No hay seguimiento de posición**: si la persona camina, el hueco la
  acompaña, y cada teléfono marca su propio lugar. Por eso se juega de pie, uno al lado del otro,
  apuntando a la misma referencia. Se puede volver a marcar en cualquier momento.
- `client/games/climb/world.ts`: máscara de profundidad con un hueco que deja ver el mundo de adentro.
- `client/games/warmup.ts`: partida local para practicar mientras se espera (también la usa Paintball).

## 6 quater. La portada

`client/ui/HouseScene.tsx` dibuja la casa abierta; cada piso es un juego y los botones HTML se ubican
sobre cada cuarto, así funcionan con teclado, lector de pantalla y aunque no haya WebGL. Fuera de la
partida rige `.app--site` (cobalto y amarillo); sobre la cámara el HUD sigue oscuro para leerse bien.

## 7. Fases

| Fase | Contenido | Estado |
| --- | --- | --- |
| 1 | Plataforma, salas, QR, motor AR compartido, calibración, demo "Laboratorio AR" | **Construida y probada en simulación.** Falta la prueba con teléfonos físicos (`PRUEBAS-FASE1.md`) |
| 2 | Zombie Table Defense | Jugable; falta validar en teléfonos físicos |
| 3 | Wall Climbers | Jugable en equipo y en carrera; falta probarlo en teléfonos físicos |

La demo de la Fase 1 ("Laboratorio AR") incluye:

- Un diorama 3D sobre la mesa con objetos que cualquiera puede mover (incluido un robot animado
  que camina hasta donde lo llevás).
- **Fantasmas de cámara:** cada teléfono ve un marcador flotando donde está físicamente el
  teléfono de cada compañero. Si coincide con el teléfono real, la alineación es correcta.
- **Señal (ping):** tocás un punto de la mesa y todos ven la señal en ese mismo punto físico.
- **Disparo de energía:** el rayo sale del teléfono real de quien dispara y todos ven el impacto.
- **Caza de orbes:** desafío de 60 s con puntajes y récords, para probar la validación de
  impactos en el servidor (base de la Fase 2).

---

## 8. Despliegue

- Producción: un servicio Node (Docker o nativo) en Render, Fly.io o Railway. Todos dan HTTPS.
  `Dockerfile` y `render.yaml` incluidos; pasos en el README.
- Desarrollo en red local: Vite con certificado autofirmado (`npm run dev:https`) para que los
  teléfonos puedan usar la cámara.
- Persistencia de récords: archivo JSON en disco. En hosts con disco efímero se pierde al
  reiniciar. El reemplazo previsto es Supabase (Postgres) detrás de la misma interfaz `RecordStore`.

---

## 9. Riesgos conocidos

| Riesgo | Mitigación |
| --- | --- |
| La hoja sale de cuadro | Tablero con 6 marcadores, puente con giroscopio, aviso en pantalla |
| Poca luz o reflejos en la hoja | Umbral adaptativo; recomendar papel mate |
| Impresión escalada | Regla de 10 cm en la hoja y ajuste de medida real en la calibración |
| iPhone con cámara que cambia de lente de cerca | La focal se reestima de forma continua |
| Calentamiento y batería | Detección limitada a 30 Hz, pausa en segundo plano, perfiles |
| Retraso entre video y modelo (≈1 cuadro) | Filtro One Euro, detección en worker |
| Pruebas solo en simulación | Protocolo de prueba física en `PRUEBAS-FASE1.md` antes de la Fase 2 |

---

## 10. Verificación

### Qué se probó y cómo

| Nivel | Herramienta | Qué cubre |
| --- | --- | --- |
| Unitarias | Vitest (`npm test`), 24 pruebas | Pose con ruido subpíxel, focal en vistas inclinadas, detección sobre imágenes sintéticas (incluso con marcadores tapados), dos cámaras que ubican el mismo punto físico en el mismo lugar, ajuste de 4 esquinas, transformaciones hoja ⇄ área, filtro One Euro, salas (unirse, permisos, reconexión, período de gracia, anfitrión que se va, 10 jugadores, mensajes malformados), partida completa en el servidor, colisiones de disparos y aparición de orbes |
| Extremo a extremo | Playwright + Chromium (`npm run test:e2e`) | Dos navegadores con cámara falsa que muestra la hoja renderizada desde dos puntos de vista conocidos. Recorren crear sala, unirse por el enlace del QR, cambiar personaje, calibrar, listos, empezar, mover, disparar y marcar |
| Visual | Capturas de cada pantalla revisadas a mano | Portada, sala, unirse, calibración, partida, resultados, perfil, récords, ajustes, hoja |

### Resultados de la prueba extremo a extremo (última corrida)

| Comprobación | Resultado |
| --- | --- |
| Lente medida sola, teléfono vertical (cuadro de 540×720) | 1,007 (valor real 1,007) |
| Lente medida sola, teléfono horizontal (cuadro de 1280×720) | 0,860 (valor real 0,866) |
| Mismo estado en los dos teléfonos | 0,0 mm de diferencia |
| Objetos sobre el punto físico correcto | Error máximo 0,1 px en las dos pantallas (390×844 y 844×390) |
| Mover la caja en un teléfono | El otro la ve en (0,140; 0,120) m; destino (0,140; 0,120) |
| Fantasma del teléfono del compañero | 0,0 cm de error respecto de la posición real |
| Disparo y señal | Llegan al otro teléfono con su impacto |

Una ronda de *Caza de orbes* jugada por un bot que toca el centro de los orbes visibles dio
34 % de aciertos antes de corregir la aparición de orbes dentro de objetos, y 100 % en tres
rondas después de la corrección.

### Hallazgos

- **El navegador puede entregar un cuadro recortado.** Chromium, con una cámara de 540×960 y un
  pedido de 1280×720, entrega 540×720: recorta en vez de escalar. La focal se estima siempre
  respecto del cuadro que realmente llega, por eso el resultado fue correcto. En teléfonos
  reales puede pasar algo parecido (el campo visual del video no es el del sensor). Hay que
  confirmarlo en la prueba física mirando el «campo visual» del diagnóstico.
- **Lo que la simulación no cubre:** lentes reales con distorsión, enfoque automático, desenfoque
  por movimiento, reflejos, luz variable, el giroscopio (los navegadores sin pantalla no lo
  tienen), el permiso de movimiento de iPhone, Safari, temperatura y batería. Los números de
  arriba son una cota optimista: la imagen sintética es ideal.

