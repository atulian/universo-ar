# Fase 1: prueba con teléfonos físicos

La Fase 1 no se da por terminada hasta pasar esta prueba con **al menos dos teléfonos
físicos**, idealmente un Android con Chrome y un iPhone con Safari. Hasta entonces no se
empieza Zombie Table Defense.

Todo lo que se verificó hasta ahora fue **en simulación**: navegadores sin pantalla con una
cámara falsa que muestra imágenes sintéticas de la hoja (resultados en
[`ARQUITECTURA.md`](ARQUITECTURA.md#10-verificación)). La simulación no reproduce lentes
reales, desenfoque, reflejos, luz cambiante, el giroscopio ni el calor del teléfono. Por eso
hace falta esta prueba.

Tiempo estimado: 30 a 40 minutos.

## Qué se necesita

- Dos teléfonos con batería cargada. Anotá marca, modelo, sistema y navegador de cada uno en
  la [tabla del final](#registro-de-dispositivos).
- La hoja impresa en A4 al 100 % ([`public/marcador.pdf`](../public/marcador.pdf)), en papel
  mate y sin arrugas.
- Una regla, una moneda y una mesa con buena luz.
- El sitio publicado con HTTPS, o la computadora corriendo `npm run dev:https` en la misma
  red Wi‑Fi (ver el README).

## 0. Preparación

1. Medí la regla impresa de la hoja. Si no mide 10 cm, medí el ancho de la grilla de
   cuadrados de borde a borde y cargalo en *Ajustes → Realidad aumentada → Ancho de la
   grilla impresa* en el teléfono anfitrión.
2. Apoyá la hoja plana cerca del centro de la mesa y no la muevas durante la prueba.
3. En los dos teléfonos: *Ajustes → Gráficos → Diagnóstico en pantalla* activado. Muestra
   cuadros por segundo, tiempo de detección, marcadores vistos, campo visual medido y si el
   giroscopio quedó validado.

## 1. Cada teléfono por separado

*Ajustes → Probar la cámara con la hoja.* Aceptá el permiso de cámara.

| # | Paso | Se cumple si |
| --- | --- | --- |
| 1.1 | Apuntar a la hoja desde 40–60 cm | La etiqueta dice «Hoja a la vista» en menos de 2 s y aparece la plataforma sobre la hoja |
| 1.2 | Mirar la hoja desde 3 o 4 ángulos distintos (de frente, inclinado, de costado) durante unos 10 s | «confianza» llega a 1 y el «campo visual» queda estable (no salta más de 2° entre lecturas) |
| 1.3 | Moverse despacio alrededor de la mesa | La plataforma queda pegada a la hoja, sin deslizarse ni temblar a simple vista |
| 1.4 | Tapar con la mano 2 de los 6 cuadrados | Sigue «Hoja a la vista» y la plataforma no se mueve |
| 1.5 | Girar el teléfono para sacar la hoja de cuadro 2 s y volver | Muestra «Sosteniendo con giroscopio» o «Hoja perdida» y, al volver, se reengancha en menos de 1 s |
| 1.6 | Mirar el diagnóstico | Anotar FPS, detección (ms y Hz) y campo visual en la tabla |

Si en 1.2 el campo visual no se estabiliza, desactivá *Lente automática* en Ajustes y probá
valores a mano hasta que la plataforma no «flote» al inclinar el teléfono. Anotá el valor.

## 2. Sala

| # | Paso | Se cumple si |
| --- | --- | --- |
| 2.1 | Teléfono A: *Jugar*, modo *Exploración libre*, *Crear sala* | Aparecen el código de 4 letras y el QR |
| 2.2 | Teléfono B: escanear el QR con la app de cámara del teléfono | Se abre la web y entra a la misma sala (si no tenía nombre, lo pide primero) |
| 2.3 | Repetir entrando con el código a mano (*Unirme a una sala*) | Entra igual |
| 2.4 | B cambia de personaje | A ve el cambio en menos de 1 s |
| 2.5 | B bloquea la pantalla 15 s y la desbloquea | B vuelve a la sala solo, con el mismo nombre; A lo ve desconectado y luego conectado |

## 3. Calibración compartida

| # | Paso | Se cumple si |
| --- | --- | --- |
| 3.1 | A: *Preparar la mesa*, *Activar cámara*, apuntar a la hoja | Aparece la cuadrícula del área. La superficie sugerida es «Mesa» y el área queda de frente a A |
| 3.2 | A ajusta tamaño y giro y prueba *Marcar esquinas* tocando 4 puntos de la mesa | La cuadrícula sigue los cambios en vivo y queda sobre los 4 puntos tocados |
| 3.3 | A: *Compartir esta área* | B ve la misma cuadrícula, sobre el mismo lugar de la mesa |
| 3.4 | B: *Estoy listo* | En A, B figura como «Listo» y se habilita *Empezar partida* |

## 4. Coincidencia espacial (la prueba central)

Empezar la partida. Hacerlo con los dos teléfonos a 40–70 cm de la mesa, desde lados
distintos (por ejemplo, uno enfrente del otro).

| # | Paso | Se cumple si |
| --- | --- | --- |
| 4.1 | A elige *Señal* y toca exactamente una esquina impresa de un cuadrado de la hoja | B ve la señal en esa misma esquina física. Medir el desvío con la regla: **menos de 1 cm** |
| 4.2 | Poner la moneda sobre la mesa, dentro del área. A elige *Mover* y lleva la caja hasta la moneda | B ve la caja sobre la moneda: **menos de 1 cm** de desvío |
| 4.3 | B mira hacia A | Ve el «fantasma» del teléfono de A superpuesto al teléfono real de A: **menos de 3 cm** |
| 4.4 | Los dos caminan alrededor de la mesa | Los objetos no se mueven respecto de la mesa. La punta del faro (el objeto más alto) no se corre más de 1 cm |
| 4.5 | A arrastra el robot por la mesa | B lo ve caminar con animación, sin saltos ni deslizamientos |
| 4.6 | A elige *Disparar* y toca el robot | B ve el rayo saliendo del teléfono de A y el impacto en el robot, y el robot reacciona |

Si 4.1 o 4.2 fallan por más de 1 cm, anotar en qué dirección se corre y desde dónde mira
cada teléfono, y probar *Menú → Reiniciar seguimiento* y *Menú → Recalibrar el área*. El
dato más útil para corregirlo es el «campo visual» de cada teléfono (paso 1.6).

## 5. Partida con tiempo y rendimiento

| # | Paso | Se cumple si |
| --- | --- | --- |
| 5.1 | Volver a la sala, elegir *Caza de orbes* y jugar los 60 s | Los toques responden al instante. Precisión mayor a 60 % apuntando con cuidado. Los dos ven los mismos orbes |
| 5.2 | Mirar el diagnóstico durante la ronda | FPS sostenidos: 50 o más en perfil Alto o Ultra, 30 o más en Rendimiento |
| 5.3 | Pantalla de resultados, *Revancha* | La cuenta regresiva arranca en los dos teléfonos |
| 5.4 | Jugar 5 minutos seguidos | El teléfono no se calienta tanto como para molestar, y la detección no baja de 20 Hz |
| 5.5 | Opinión honesta: ¿se entiende sin explicación? ¿es divertido apuntar? | Anotar comentarios |

## 6. Situaciones límite

| # | Paso | Se cumple si |
| --- | --- | --- |
| 6.1 | Con poca luz (una lámpara apagada) | Sigue reconociendo la hoja o avisa claramente que la buscó |
| 6.2 | Con un reflejo fuerte sobre la hoja | Sigue con los cuadrados que se ven o avisa |
| 6.3 | El anfitrión cierra la pestaña | El otro jugador pasa a ser anfitrión enseguida y puede seguir. Si el anterior vuelve dentro de 60 s, recupera su lugar como jugador |
| 6.4 | Negar el permiso de cámara | La app explica cómo habilitarlo y ofrece la vista 3D sin cámara |

## Qué mandar de vuelta

- La tabla de abajo completa.
- Capturas de los pasos 4.1, 4.2 y 4.3 desde los dos teléfonos, si se puede.
- Los números del diagnóstico (FPS, detección, campo visual) de cada teléfono.
- Cualquier cosa que haya resultado confusa, lenta o aburrida.

## Registro de dispositivos

| Teléfono | Sistema | Navegador | Paso 1 | Paso 2 | Paso 3 | Paso 4 (desvíos medidos) | Paso 5 (FPS) | Paso 6 | Notas |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| *Sin probar todavía* | | | | | | | | | |

### Probado hasta ahora (solo simulación)

| Entorno | Qué cubre | Resultado |
| --- | --- | --- |
| Chromium sin pantalla (Playwright), Linux, render por software (SwiftShader) | Dos «teléfonos» simulados: 390×844 vertical y 844×390 horizontal, con cámara falsa de 540×960 y 1280×720. Flujo completo de sala, calibración, sincronía, disparos y señales | Todas las comprobaciones pasan |
| Node 22 (Vitest) | Pose, focal, filtros, área, salas, reconexión, 10 jugadores, mensajes malformados, colisiones de disparos | 24 de 24 pruebas pasan |

Ningún teléfono físico, ni Safari en iPhone, se probó todavía.
