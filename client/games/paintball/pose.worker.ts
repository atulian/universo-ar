import { DetectorError, createDetector, type Detector, type DetectorFault } from './detector'

export type PoseRequest = { type: 'init'; base: string } | { type: 'frame'; t: number; bitmap: ImageBitmap }
export type PoseResponse =
  | { type: 'progress'; k: number }
  | { type: 'ready'; delegate: string }
  | { type: 'error'; message: string; fault: DetectorFault }
  | { type: 'pose'; t: number; ms: number; pts: Float32Array | null }

let det: Detector | null = null
const post = (m: PoseResponse, tr: Transferable[] = []) => (self as unknown as Worker).postMessage(m, tr)

self.onmessage = async (e: MessageEvent<PoseRequest>) => {
  const m = e.data
  try {
    if (m.type === 'init') {
      det = await createDetector(m.base, (k) => post({ type: 'progress', k }))
      post({ type: 'ready', delegate: det.delegate })
    } else {
      const t0 = performance.now()
      const pts = det ? det.detect(m.bitmap, m.t) : null
      m.bitmap.close()
      post({ type: 'pose', t: m.t, ms: performance.now() - t0, pts }, pts ? [pts.buffer as ArrayBuffer] : [])
    }
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err), fault: err instanceof DetectorError ? err.fault : 'motor' })
  }
}
