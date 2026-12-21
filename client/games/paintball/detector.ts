// Reconocimiento del cuerpo con MediaPipe Pose, dentro del teléfono. Corre en un worker (no
// frena la imagen); si el navegador no puede, el mismo código corre en el hilo principal.

import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision'
import { KP_COUNT, MEDIAPIPE_INDEX } from './body'

export interface Detector {
  /** Puntos normalizados (0..1) de la persona más clara, o null si no hay nadie. */
  detect(img: ImageBitmap | HTMLVideoElement, t: number): Float32Array | null
  delegate: string
  close(): void
}

async function download(url: string, onProgress: (k: number) => void): Promise<Uint8Array> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const total = Number(res.headers.get('content-length')) || 5_800_000
  if (!res.body) return new Uint8Array(await res.arrayBuffer())
  const reader = res.body.getReader()
  const parts: Uint8Array[] = []
  let n = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value)
    n += value.length
    onProgress(Math.min(1, n / total))
  }
  const out = new Uint8Array(n)
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

export async function createDetector(base: string, onProgress: (k: number) => void): Promise<Detector> {
  const [files, model] = await Promise.all([FilesetResolver.forVisionTasks(`${base}mediapipe`, true), download(`${base}mediapipe/pose_landmarker_lite.task`, (k) => onProgress(k * 0.7))])
  const make = (delegate: 'GPU' | 'CPU') =>
    PoseLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetBuffer: model.slice(), delegate },
      runningMode: 'VIDEO',
      numPoses: 1,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    })
  let delegate: 'GPU' | 'CPU' = 'GPU'
  let lm: PoseLandmarker
  try {
    lm = await make('GPU')
  } catch {
    delegate = 'CPU'
    lm = await make('CPU')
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
