// Reconocimiento del cuerpo con MediaPipe Pose, dentro del teléfono. Corre en un worker (no
// frena la imagen); si el navegador no puede, el mismo código corre en el hilo principal.

import { PoseLandmarker } from '@mediapipe/tasks-vision'
import { KP_COUNT, MEDIAPIPE_INDEX } from './body'

export interface Detector {
  /** Puntos normalizados (0..1) de la persona más clara, o null si no hay nadie. */
  detect(img: ImageBitmap | HTMLVideoElement, t: number): Float32Array | null
  delegate: string
  close(): void
}

/** Por qué no arrancó: `red` = no se pudo descargar, `viejo` = al navegador le falta algo, `motor` = otra cosa. */
export type DetectorFault = 'red' | 'viejo' | 'motor'

export class DetectorError extends Error {
  constructor(
    readonly fault: DetectorFault,
    message: string,
  ) {
    super(message)
  }
}

async function download(url: string, size: number, onProgress: (n: number) => void): Promise<Uint8Array<ArrayBuffer>> {
  let last: unknown
  // Con señal floja un corte es común: tres intentos antes de rendirse.
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(url)
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
      const reader = res.body.getReader()
      const parts: Uint8Array[] = []
      let n = 0
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        parts.push(value)
        n += value.length
        onProgress(Math.min(size, n))
      }
      const out = new Uint8Array(n)
      let o = 0
      for (const p of parts) {
        out.set(p, o)
        o += p.length
      }
      return out
    } catch (e) {
      last = e
      await new Promise((r) => setTimeout(r, 600 * (i + 1)))
    }
  }
  throw new DetectorError('red', `${url.split('/').pop()}: ${text(last)}`)
}

const text = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** WebAssembly con SIMD (iPhone con iOS 16.4 o más; Chrome desde 2021). */
const hasSimd = () => WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]))

const MODEL_SIZE = 5_777_746
const ENGINE_SIZE = 13_793_942

export async function createDetector(base: string, onProgress: (k: number) => void, only?: 'CPU'): Promise<Detector> {
  if (typeof WebAssembly !== 'object' || !hasSimd()) throw new DetectorError('viejo', 'sin SIMD')
  const inWorker = typeof document === 'undefined'
  const surface = () => (inWorker ? new OffscreenCanvas(1, 1) : document.createElement('canvas'))
  // Safari de iOS 16 no tiene gráficos dentro de un worker: se sabe antes de descargar nada.
  let gl = false
  try {
    gl = !!surface().getContext('webgl2')
  } catch {
    gl = false
  }
  if (inWorker && !gl) throw new DetectorError('motor', 'sin WebGL en el worker')
  const dir = `${base}mediapipe/`
  const got = [0, 0]
  const step = (i: number) => (n: number) => {
    got[i] = n
    onProgress(((got[0] + got[1]) / (MODEL_SIZE + ENGINE_SIZE)) * 0.95)
  }
  const [model, engine, loader] = await Promise.all([
    download(`${dir}pose_landmarker_lite.task`, MODEL_SIZE, step(0)),
    download(`${dir}vision_wasm_module_internal.wasm`, ENGINE_SIZE, step(1)),
    import(/* @vite-ignore */ `${dir}vision_wasm_module_internal.js`).catch((e) => {
      throw new DetectorError('red', `cargador: ${text(e)}`)
    }) as Promise<{ default: unknown }>,
  ])
  onProgress(0.95)
  const wasm = URL.createObjectURL(new Blob([engine], { type: 'application/wasm' }))
  const make = (delegate: 'GPU' | 'CPU') => {
    // Cargamos el motor nosotros: la librería intenta hacerlo con una etiqueta <script> que no
    // sirve para módulos. Lo consume en cada intento, así que se repone.
    ;(globalThis as { ModuleFactory?: unknown }).ModuleFactory = loader.default
    // También le damos el lienzo: si no, lo elige según el nombre del navegador, y en Chrome de
    // iPhone elige uno que no existe dentro de un worker.
    return PoseLandmarker.createFromOptions(
      { wasmLoaderPath: '', wasmBinaryPath: wasm },
      {
        canvas: surface(),
        baseOptions: { modelAssetBuffer: model.slice(), delegate },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      },
    )
  }
  let delegate: 'GPU' | 'CPU' = only ?? (gl ? 'GPU' : 'CPU')
  let lm: PoseLandmarker
  try {
    try {
      lm = await make(delegate)
    } catch (e) {
      if (delegate === 'CPU') throw e
      const first = text(e)
      delegate = 'CPU'
      lm = await make('CPU').catch((e2) => {
        throw new Error(`GPU: ${first} / CPU: ${text(e2)}`)
      })
    }
  } catch (e) {
    throw new DetectorError('motor', text(e))
  } finally {
    URL.revokeObjectURL(wasm)
  }
  onProgress(1)
  return {
    delegate,
    detect(img, t) {
      const res = lm.detectForVideo(img, t)
      const pts = res.landmarks[0]
      if (!pts) return null
      const out = new Float32Array(KP_COUNT * 3)
      for (let i = 0; i < KP_COUNT; i++) {
        const p = pts[MEDIAPIPE_INDEX[i]]
        out[i * 3] = p.x
        out[i * 3 + 1] = p.y
        // Fuera de cuadro el modelo adivina: no cuenta como visible.
        const inside = p.x > -0.05 && p.x < 1.05 && p.y > -0.05 && p.y < 1.05
        out[i * 3 + 2] = inside ? (p.visibility ?? 1) : 0
      }
      return out
    },
    close: () => lm.close(),
  }
}
