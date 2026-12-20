/// <reference lib="webworker" />
// Worker de seguimiento: detecta marcadores, resuelve la pose del tablero y autocalibra
// la focal. Así el hilo principal queda libre para renderizar a 60 FPS.

import { MarkerDetector } from './detector'
import { solveBoard } from './boardPose'
import { FocalEstimator } from './math/focal'
import type { Pose } from './math/pose'
import type { TrackerRequest, TrackerResponse } from './trackerProtocol'

const detector = new MarkerDetector()
const focal = new FocalEstimator()
let canvas: OffscreenCanvas | null = null
let ctx: OffscreenCanvasRenderingContext2D | null = null
let prevPose: Pose | undefined
let fixedFocal: number | null = null

function pixels(req: Extract<TrackerRequest, { type: 'frame' }>): Uint8ClampedArray | null {
  if (req.buffer) return new Uint8ClampedArray(req.buffer)
  if (!req.bitmap) return null
  if (!canvas || canvas.width !== req.w || canvas.height !== req.h) {
    canvas = new OffscreenCanvas(req.w, req.h)
    ctx = canvas.getContext('2d', { willReadFrequently: true })
  }
  if (!ctx) return null
  ctx.drawImage(req.bitmap, 0, 0, req.w, req.h)
  req.bitmap.close()
  return ctx.getImageData(0, 0, req.w, req.h).data
}

self.onmessage = (ev: MessageEvent<TrackerRequest>) => {
  const req = ev.data
  if (req.type === 'reset') {
    prevPose = undefined
    if (req.resetFocal) focal.reset()
    return
  }
  if (req.type === 'focal') {
    fixedFocal = req.fNorm
    return
  }
  const t0 = performance.now()
  let res: TrackerResponse
  try {
    const data = pixels(req)
    if (!data) throw new Error('sin imagen')
    const markers = detector.detect(data, req.w, req.h)
    const long = Math.max(req.w, req.h)
    const fNorm = fixedFocal ?? focal.value
    const K = { f: fNorm * long, cx: req.w / 2, cy: req.h / 2 }
    const sol = solveBoard(markers, K, long, req.boardWidth, prevPose)
    if (sol) {
      prevPose = sol.pose
      if (fixedFocal === null) focal.add(sol.focal)
    } else {
      prevPose = undefined
    }
    res = {
      type: 'result',
      id: req.id,
      ts: req.ts,
      w: req.w,
      h: req.h,
      ms: performance.now() - t0,
      fNorm: fixedFocal ?? focal.value,
      focalConfidence: fixedFocal !== null ? 1 : focal.confidence,
      markers: markers.map((m) => ({ id: m.id, corners: m.corners })),
      pose: sol ? { R: sol.pose.R, t: sol.pose.t, rms: sol.rms, used: sol.used } : null,
    }
  } catch (err) {
    res = { type: 'error', id: req.id, message: String(err) }
  }
  ;(self as unknown as DedicatedWorkerGlobalScope).postMessage(res)
}
