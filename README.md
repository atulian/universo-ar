# Universo AR

Plataforma web de videojuegos multijugador en realidad aumentada. Cada persona entra desde
el navegador de su teléfono, sin instalar nada, y todos ven el mismo mundo 3D sobre la misma
mesa, pared o techo.

La referencia física compartida es una **hoja impresa con marcadores**. Cada teléfono
calcula dónde está respecto de esa hoja, y por eso el contenido aparece en el mismo lugar
físico para todos.

**Estado:** Fase 1 (plataforma, salas, motor AR compartido y demo «Laboratorio AR»)
construida y probada en simulación. **Todavía no se probó en teléfonos físicos.** Hasta
completar [`docs/PRUEBAS-FASE1.md`](docs/PRUEBAS-FASE1.md) no se avanza a la Fase 2.

| Documento | Contenido |
| --- | --- |
| [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md) | Tecnologías elegidas y por qué, módulos, red, calibración, render |
| [`docs/PRUEBAS-FASE1.md`](docs/PRUEBAS-FASE1.md) | Protocolo de prueba con dos teléfonos y registro de dispositivos |

---

## Requisitos

- Node.js 20 o más nuevo (probado con 22).
- Para jugar: teléfonos con cámara trasera y un navegador actual (Chrome en Android, Safari
  en iPhone). La cámara solo funciona en sitios **HTTPS** (o `localhost`).
- La hoja de calibración impresa en A4 al 100 %: [`public/marcador.pdf`](public/marcador.pdf).
  También se descarga desde la app, en *Inicio → Cómo se juega → Ver la hoja*.

## Instalar y correr en la computadora

```bash
cd universo-ar
npm install
npm run dev
```

Abre la web en `http://localhost:5173`. El servidor de salas corre en el puerto 8787 y Vite
le reenvía `/ws` y `/api`. En la computadora se puede probar todo con la vista 3D sin cámara
(«Ver en 3D sin cámara»), y abrir varias pestañas para simular varios jugadores.

## Probar con teléfonos en la red local

Los teléfonos necesitan HTTPS para usar la cámara:

```bash
npm run dev:https
```

1. Buscá la IP de la computadora en la red Wi‑Fi (por ejemplo `192.168.0.20`).
2. En el teléfono abrí `https://192.168.0.20:5173`. El certificado es autofirmado: el
   navegador va a advertir. En Chrome: *Configuración avanzada → Continuar*. En Safari:
   *Mostrar detalles → visitar este sitio web*.
3. Creá la sala **desde esa misma dirección**, no desde `localhost`: el QR usa la dirección
   con la que se abrió la página.

Si la red bloquea el tráfico entre equipos (Wi‑Fi de oficina o de invitados), usá un túnel
HTTPS hacia el puerto 5173 o publicá el servidor (ver abajo).

## Pruebas automáticas

```bash
npm test            # unitarias: pose, focal, filtros, salas, reconexión, simulación del Laboratorio
npm run test:e2e    # dos navegadores con cámara simulada recorren el flujo completo
```

`test:e2e` usa la web compilada (correr antes `npm run build`) y necesita Playwright con Chromium. Si no está
instalado, el script dice cómo instalarlo. Genera videos sintéticos de la hoja vista desde
dos teléfonos, juega una partida entre los dos y guarda capturas y resultados en
`test-results/e2e/`. Qué comprueba y con qué resultado está en
[`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md#10-verificación).

## Compilar y correr en producción

```bash
npm run build       # verifica tipos, compila la web (dist/client) y el servidor (dist/server)
npm start           # sirve todo en http://localhost:8787
```

Un solo proceso sirve la web, el WebSocket (`/ws`) y la API (`/api/health`, `/api/records`).

| Variable | Para qué | Por defecto |
| --- | --- | --- |
| `PORT` | Puerto HTTP | `8787` |
| `UAR_SECRET` | Firma los tokens de reconexión. Fijalo en producción para no cortar a los jugadores en cada reinicio | Aleatorio en cada arranque |
| `UAR_DATA_FILE` | Archivo de récords | `./data/records.json` |
| `UAR_STATIC_DIR` | Carpeta de la web compilada | `dist/client` |

## Publicar gratis, sin servidor propio (GitHub Pages o Vercel)

`npm run build:estatico` arma una versión que no necesita Node: el teléfono que crea la sala
corre el servidor de salas en su propia página y los demás se conectan directo a él por
WebRTC ([`client/net/p2p.ts`](client/net/p2p.ts)). El servicio público gratuito de
[PeerJS](https://peerjs.com) solo presenta a los teléfonos entre sí; las partidas viajan de
teléfono a teléfono.

- **GitHub Pages:** cada push a `main` publica con
  [`.github/workflows/publicar.yml`](.github/workflows/publicar.yml). Una sola vez:
  *Settings → Pages → Source: GitHub Actions*. En cuentas gratis el repositorio tiene que ser
  público.
- **Vercel:** *Add New → Project* e importar el repositorio. [`vercel.json`](vercel.json) ya
  indica cómo compilar. Funciona con el repositorio privado.

Diferencias con el servidor Node:

- La sala vive en el teléfono que la creó: si ese teléfono cierra la página, la partida termina
  para todos. Si se corta un rato, los demás se reconectan solos.
- Lo ideal es que todos estén en el mismo Wi-Fi. Entre redes distintas (por ejemplo, datos
  móviles) la conexión pasa por los servidores TURN públicos de PeerJS y puede fallar.
- Los récords se guardan en cada teléfono.
- Para pruebas se puede usar otro servidor de señalización:
  `localStorage['uar.peer'] = '{"host":"localhost","port":9000,"path":"/","secure":false}'`.

## Publicar en internet

Cualquier host de Node con HTTPS y WebSocket sirve (Render, Fly.io, Railway, un VPS con
Caddy o Nginx delante). El proyecto trae:

- [`Dockerfile`](Dockerfile): compila y arma una imagen chica con solo las dependencias de
  producción. Guarda los récords en `/data`. Tiene healthcheck sobre `/api/health`.
- [`render.yaml`](render.yaml): blueprint de Render.

**Render (plan gratis):** *New → Blueprint* y elegir este repositorio. Render lee
[`render.yaml`](render.yaml) y arma el servicio solo: Docker, plan gratis, healthcheck y
`UAR_SECRET` al azar. También se puede crear a mano: *New → Web Service*, este repositorio,
rama `main`, *Language* Docker, *Instance Type* Free y *Health Check Path* `/api/health`.
El plan gratis se duerme sin visitas: la primera carga después tarda cerca de un minuto.

Los récords se guardan en un archivo JSON. En hosts con disco efímero se pierden al
reiniciar, salvo que montes un disco persistente en `/data`.

> El Dockerfile no se construyó en este entorno: no había un servicio de Docker disponible.
> Se verificaron sus pasos por separado: compilación, instalación solo de producción y
> arranque del servidor con web, WebSocket y API respondiendo.

## Regenerar la hoja de calibración

```bash
npm run marcador    # escribe public/marcador.svg y public/marcador.pdf
```

La hoja tiene 6 marcadores AprilTag (25h9, ids 0 a 5) y una regla de 10 cm para verificar
la escala de impresión. Si la impresora la achica, medí el ancho de la grilla de cuadrados
(26,4 cm al 100 %) y cargalo en *Ajustes → Realidad aumentada*.

## Estructura

```
universo-ar/
├── client/     Web: pantallas (React), motor AR, motor 3D, juegos, red
├── server/     Salas, sesiones, simulación autoritativa de cada juego, récords
├── shared/     Protocolo, tipos, catálogo de juegos, geometría de la hoja
├── public/     Modelos 3D, hoja de calibración, íconos
├── scripts/    Generador de la hoja y render sintético para pruebas
├── tests/      Unitarias y E2E
└── docs/       Arquitectura y protocolo de prueba
```

Para agregar un juego nuevo, ver *Cómo se agrega un juego nuevo* en
[`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md).

## Privacidad

La imagen de la cámara se analiza dentro del teléfono y nunca se envía ni se guarda. Al
servidor solo viajan el nombre, el emblema, la posición del teléfono respecto de la hoja y
las acciones de juego. Los récords guardan nombre, puntaje y fecha.
