// Prueba de punta a punta con dos navegadores Chromium y cámaras simuladas.
//
// Cada navegador recibe como "cámara" un video sintético de la hoja impresa vista desde un
// lugar distinto de la mesa (pose conocida). La prueba recorre el flujo real de la plataforma
// (crear sala, unirse por enlace, calibrar, listo, empezar) y comprueba:
//   1. que los objetos virtuales caen en el mismo punto FÍSICO en las dos vistas
//      (se compara contra la proyección exacta de la cámara simulada),
//   2. que mover un objeto en un teléfono se ve en el otro,
//   3. que cada teléfono ve el "fantasma" del otro donde está su cámara real,
//   4. que disparos y señales de un jugador llegan al otro.
//
// No reemplaza la prueba en teléfonos físicos: la imagen es sintética y no hay giroscopio.
// Uso: npm run build && npm run test:e2e

import { createRequire } from 'node:module'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { startServer } from '../../server/app'
import { lookAtCamera, renderBoard, type SynthCamera } from '../../scripts/synth'

type Vec3 = [number, number, number]

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const OUT = join(ROOT, 'test-results', 'e2e')
interface Phone {
  name: string
  eye: Vec3
  target: Vec3
  hfov: number
  roll: number
  /** Cuadros del video simulado y pantalla del teléfono (vertical u horizontal). */
  video: { width: number; height: number }
  view: { width: number; height: number }
}

// Ana sostiene el teléfono vertical desde el borde inferior de la hoja; Beto, apaisado
// desde la esquina opuesta y con otra lente (la plataforma la tiene que medir sola).
const PHONES: Phone[] = [
  { name: 'Ana', eye: [0.03, -0.62, 0.62], target: [0, 0.02, 0], hfov: 67, roll: 0, video: { width: 540, height: 960 }, view: { width: 390, height: 844 } },
  { name: 'Beto', eye: [0.42, 0.45, 0.5], target: [0.02, 0, 0], hfov: 60, roll: Math.PI, video: { width: 1280, height: 720 }, view: { width: 844, height: 390 } },
]

function loadPlaywright(): typeof import('playwright') {
  try {
    return createRequire(import.meta.url)('playwright')
  } catch {
    console.error('Falta Playwright. Instalalo con: npm i -D playwright && npx playwright install chromium')
    process.exit(2)
  }
}

function writeY4M(path: string, cam: SynthCamera, frames: number): void {
  const { width: W, height: H } = cam
  const chroma = Buffer.alloc((W / 2) * (H / 2) * 2, 128)
  const parts: Buffer[] = [Buffer.from(`YUV4MPEG2 W${W} H${H} F15:1 Ip A1:1 C420jpeg\n`)]
  for (let i = 0; i < frames; i++) {
    // renderBoard entrega RGBA en grises: el canal rojo es la luminancia.
    const rgba = renderBoard(cam, { noise: 3, seed: i + 1 })
    const y = Buffer.alloc(W * H)
    for (let k = 0; k < W * H; k++) y[k] = rgba[k * 4]
    parts.push(Buffer.from('FRAME\n'), y, chroma)
  }
  writeFileSync(path, Buffer.concat(parts))
}

/**
 * Proyección exacta de un punto de la hoja en la pantalla. El navegador puede escalar y
 * recortar el video del archivo (Chromium lo recorta para acercarse a 1280×720) y después la
 * página lo muestra con object-fit: cover.
 */
function truthScreen(cam: SynthCamera, p: Vec3, delivered: [number, number], view: { width: number; height: number }): [number, number] {
  const R = cam.R
  const x = R[0] * p[0] + R[1] * p[1] + R[2] * p[2] + cam.t[0]
  const y = R[3] * p[0] + R[4] * p[1] + R[5] * p[2] + cam.t[1]
  const z = R[6] * p[0] + R[7] * p[1] + R[8] * p[2] + cam.t[2]
  const [dw, dh] = delivered
  const k = Math.max(dw / cam.width, dh / cam.height)
  const u = ((cam.f * x) / z + cam.width / 2) * k - (cam.width * k - dw) / 2
  const v = ((cam.f * y) / z + cam.height / 2) * k - (cam.height * k - dh) / 2
  const s = Math.max(view.width / dw, view.height / dh)
  return [(view.width - dw * s) / 2 + u * s, (view.height - dh * s) / 2 + v * s]
}

const results: { check: string; ok: boolean; detail: string }[] = []
function check(name: string, ok: boolean, detail: string): void {
  results.push({ check: name, ok, detail })
  console.log(`${ok ? 'OK  ' : 'FALLA'} ${name}: ${detail}`)
}

async function main(): Promise<void> {
  const clientDir = join(ROOT, 'dist', 'client')
  if (!existsSync(join(clientDir, 'index.html'))) {
    console.error('Primero compilá la web: npm run build')
    process.exit(2)
  }
  mkdirSync(OUT, { recursive: true })
  const tmp = join(tmpdir(), `uar-e2e-${process.pid}`)
  mkdirSync(tmp, { recursive: true })

  console.log('Generando videos sintéticos de la hoja…')
  const cams = PHONES.map((p) => lookAtCamera(p.eye, p.target, p.video.width, p.video.height, p.hfov, p.roll))
  const videos = PHONES.map((p, i) => {
    const file = join(tmp, `${p.name}.y4m`)
    writeY4M(file, cams[i], 6)
    return file
  })

  const server = await startServer({ port: 0, staticDir: clientDir, dataFile: join(tmp, 'records.json'), graceMs: 5000 })
  const base = `http://localhost:${server.port}`
  const { chromium } = loadPlaywright()
  const browsers = await Promise.all(
    videos.map((v) =>
      chromium.launch({
        args: [
          '--use-fake-device-for-media-stream',
          '--use-fake-ui-for-media-stream',
          `--use-file-for-fake-video-capture=${v}`,
          '--use-gl=angle',
          '--use-angle=swiftshader',
          '--enable-unsafe-swiftshader',
          '--autoplay-policy=no-user-gesture-required',
        ],
      }),
    ),
  )
  const pages = await Promise.all(
    browsers.map(async (b, i) => {
      const ctx = await b.newContext({ viewport: PHONES[i].view, deviceScaleFactor: 1, isMobile: true, hasTouch: true, permissions: ['camera'] })
      await ctx.addInitScript(() => {
        localStorage.setItem('uar.debug', '1')
        localStorage.setItem('uar.settings', JSON.stringify({ sfx: 0, music: 0, haptics: false, quality: 'performance', showStats: true, gyro: true, focal: null, boardWidth: 0.264 }))
      })
      const page = await ctx.newPage()
      page.on('pageerror', (e) => console.log(`[${b === browsers[0] ? 'Ana' : 'Beto'}] error: ${e.message}`))
      return page
    }),
  )
  const [A, B] = pages
  const shot = (p: typeof A, name: string) => p.screenshot({ path: join(OUT, `${name}.png`) })

  try {
    // ── Crear sala (Ana) ──
    await A.goto(base, { waitUntil: 'networkidle' })
    await shot(A, '01-inicio')
    await A.getByRole('button', { name: /Laboratorio AR/ }).first().click()
    await A.getByPlaceholder('Cómo te ven los demás').fill('Ana')
    await shot(A, '02-crear-sala')
    await A.getByRole('button', { name: 'Crear sala' }).click()
    const code = (await A.locator('.ticket__code').textContent({ timeout: 10000 }))!.trim()
    check('Sala creada', /^[A-Z0-9]{4}$/.test(code), `código ${code}`)

    // ── Unirse por el enlace del QR (Beto) ──
    await B.goto(`${base}/?sala=${code}`, { waitUntil: 'networkidle' })
    await B.getByPlaceholder('Cómo te ven los demás').fill('Beto')
    await shot(B, '03-unirse')
    await B.getByRole('button', { name: 'Entrar a la sala' }).click()
    await B.locator('.ticket__code').waitFor({ timeout: 10000 })
    await A.getByText('Beto').first().waitFor({ timeout: 10000 })
    await A.waitForTimeout(600)
    await shot(A, '04-sala-anfitrion')
    await shot(B, '05-sala-invitado')
    check('Dos jugadores en la sala', (await A.locator('.players .player').count()) === 2, 'Ana y Beto conectados')

    // Beto cambia de personaje: lo ve Ana.
    await B.getByRole('button', { name: /Nova/ }).click()
    await A.waitForTimeout(400)

    // ── Calibración ──
    await A.getByRole('button', { name: 'Preparar la mesa' }).click()
    for (const p of pages) {
      // Si el permiso ya está concedido la cámara arranca sola y el botón desaparece.
      const btn = p.getByRole('button', { name: 'Activar cámara' })
      await p.waitForTimeout(1200)
      if (await btn.isVisible().catch(() => false)) await btn.click({ timeout: 3000 }).catch(() => undefined)
    }
    await Promise.all(pages.map((p) => p.getByText('Hoja a la vista').waitFor({ timeout: 30000 })))
    check('Ambos teléfonos reconocen la hoja', true, 'seguimiento activo en los dos')
    await A.getByRole('button', { name: 'Compartir esta área' }).waitFor({ timeout: 10000 })
    await A.waitForTimeout(1500)
    await shot(A, '06-calibrar-anfitrion')
    await A.getByRole('button', { name: 'Compartir esta área' }).click()
    await B.getByRole('button', { name: 'Estoy listo' }).waitFor({ timeout: 10000 })
    await shot(B, '07-calibrar-invitado')
    await B.getByRole('button', { name: 'Estoy listo' }).click()
    await A.getByRole('button', { name: 'Empezar partida' }).waitFor({ timeout: 10000 })
    await A.waitForFunction(() => !(document.querySelector('.btn--go') as HTMLButtonElement | null)?.disabled, null, { timeout: 10000 })
    await A.getByRole('button', { name: 'Empezar partida' }).click()
    await Promise.all(pages.map((p) => p.getByRole('toolbar', { name: 'Herramientas' }).waitFor({ timeout: 10000 })))
    // Tiempo para que la autocalibración de la lente y los filtros converjan.
    await A.waitForTimeout(4000)

    // ── 1. Mismo lugar físico ──
    const ids = ['core', 'crate', 'tower', 'beacon']
    const measure = (p: typeof A) =>
      p.evaluate((names) => {
        const u = (window as unknown as { __uar: any }).__uar
        const e = u.session.engine
        const rect = e.canvas.getBoundingClientRect()
        return names.map((id: string) => {
          const o = u.game.objs.get(id).group
          const v = o.getWorldPosition(o.position.clone())
          const w = v.clone().project(e.camera)
          return { id, world: [v.x, v.y, v.z], x: rect.left + ((w.x + 1) / 2) * rect.width, y: rect.top + ((1 - w.y) / 2) * rect.height }
        })
      }, ids)
    const [mA, mB] = await Promise.all([measure(A), measure(B)])
    const info = await Promise.all(
      pages.map((p) =>
        p.evaluate(() => {
          const u = (window as unknown as { __uar: any }).__uar
          const v = u.session.camera.video as HTMLVideoElement
          return { fNorm: u.session.tracker.fNorm as number, w: v.videoWidth, h: v.videoHeight }
        }),
      ),
    )
    PHONES.forEach((ph, i) => {
      const { w, h } = info[i]
      const k = Math.max(w / ph.video.width, h / ph.video.height)
      const trueF = (cams[i].f * k) / Math.max(w, h)
      check(`Lente medida sola (${ph.name})`, Math.abs(info[i].fNorm - trueF) / trueF < 0.05, `cuadro ${w}×${h}, f/lado largo ${info[i].fNorm.toFixed(3)} (real ${trueF.toFixed(3)})`)
    })
    let maxWorld = 0
    for (let k = 0; k < ids.length; k++) {
      maxWorld = Math.max(maxWorld, Math.hypot(...(mA[k].world as number[]).map((v, j) => v - (mB[k].world as number[])[j])))
    }
    check('Los dos teléfonos tienen el mismo estado', maxWorld < 0.005, `diferencia de posición entre teléfonos ${(maxWorld * 1000).toFixed(1)} mm`)
    for (const [i, m] of [mA, mB].entries()) {
      let maxErr = 0
      for (const o of m) {
        const t = truthScreen(cams[i], o.world as Vec3, [info[i].w, info[i].h], PHONES[i].view)
        maxErr = Math.max(maxErr, Math.hypot(t[0] - o.x, t[1] - o.y))
      }
      check(`Objetos sobre el punto físico correcto (${PHONES[i].name})`, maxErr < 6, `error máximo ${maxErr.toFixed(1)} px en una pantalla de ${PHONES[i].view.width}×${PHONES[i].view.height}`)
    }

    // ── 2. Mover un objeto ──
    const crateA = mA.find((o) => o.id === 'crate')!
    const target = await A.evaluate(([x, z]) => {
      const u = (window as unknown as { __uar: any }).__uar
      const e = u.session.engine
      const rect = e.canvas.getBoundingClientRect()
      const v = e.area.localToWorld(e.area.position.clone().set(x, 0, z))
      const w = v.project(e.camera)
      return { x: rect.left + ((w.x + 1) / 2) * rect.width, y: rect.top + ((1 - w.y) / 2) * rect.height }
    }, [0.14, 0.12])
    await A.mouse.move(crateA.x, crateA.y)
    await A.mouse.down()
    for (let s = 1; s <= 20; s++) {
      await A.mouse.move(crateA.x + ((target.x - crateA.x) * s) / 20, crateA.y + ((target.y - crateA.y) * s) / 20)
      await A.waitForTimeout(30)
    }
    await shot(A, '08-moviendo-caja')
    await A.mouse.up()
    await B.waitForTimeout(1200)
    const crateB = await B.evaluate(() => {
      const o = (window as unknown as { __uar: any }).__uar.game.objs.get('crate')
      return [o.x, o.z]
    })
    check('Mover la caja en un teléfono la mueve en el otro', Math.hypot(crateB[0] - 0.14, crateB[1] - 0.12) < 0.015, `posición en Beto (${crateB[0].toFixed(3)}, ${crateB[1].toFixed(3)}) m, destino (0.140, 0.120)`)

    // ── 3. Fantasma del otro teléfono ──
    const ghost = await B.evaluate(() => {
      const u = (window as unknown as { __uar: any }).__uar
      const r = [...u.game.remotes.values()][0]
      return r ? [r.p.x, r.p.y, r.p.z] : null
    })
    // Área = hoja con centro 0 y giro 0: (x, y, z) del área = (x, z, −y) de la hoja.
    const eyeA = PHONES[0].eye
    const expected = [eyeA[0], eyeA[2], -eyeA[1]]
    const gErr = ghost ? Math.hypot(ghost[0] - expected[0], ghost[1] - expected[1], ghost[2] - expected[2]) : Infinity
    check('Beto ve el teléfono de Ana donde está', gErr < 0.03, ghost ? `error ${(gErr * 100).toFixed(1)} cm` : 'sin fantasma')

    // ── 4. Disparo y señal ──
    const anaId = await A.evaluate(() => (window as unknown as { __uar: any }).__uar.game.ctx.playerId as string)
    const coreA = mA.find((o) => o.id === 'core')!
    await A.getByRole('button', { name: 'Disparar' }).click()
    await A.mouse.click(coreA.x, coreA.y - 25)
    await A.waitForTimeout(150)
    await shot(A, '09-disparo-ana')
    await B.waitForTimeout(250)
    await shot(B, '10-disparo-visto-por-beto')
    await B.waitForTimeout(700)
    const evB = await B.evaluate(() => (window as unknown as { __uar: any }).__uar.events as string[])
    check('El disparo de Ana llega a Beto', evB.includes(`shot:${anaId}`) && evB.includes(`impact:${anaId}`), evB.filter((e) => e.endsWith(anaId)).join(', '))
    await A.getByRole('button', { name: 'Señal' }).click()
    await A.mouse.click(target.x - 70, target.y - 30)
    await B.waitForTimeout(900)
    const evB2 = await B.evaluate(() => (window as unknown as { __uar: any }).__uar.events as string[])
    check('La señal de Ana llega a Beto', evB2.includes(`ping:${anaId}`), 'evento ping recibido')
    await shot(B, '11-vista-beto')
    await shot(A, '12-vista-ana')
  } catch (e) {
    check('Flujo completo', false, (e as Error).message.split('\n')[0])
    await Promise.all(pages.map((p, i) => p.screenshot({ path: join(OUT, `error-${i}.png`) }).catch(() => undefined)))
  } finally {
    await Promise.all(browsers.map((b) => b.close()))
    await server.close()
  }
  writeFileSync(join(OUT, 'resultado.json'), JSON.stringify({ date: new Date().toISOString(), results }, null, 2))
  const failed = results.filter((r) => !r.ok).length
  console.log(failed ? `\n${failed} comprobaciones fallaron.` : '\nTodas las comprobaciones pasaron.')
  process.exit(failed ? 1 : 0)
}

void main()
