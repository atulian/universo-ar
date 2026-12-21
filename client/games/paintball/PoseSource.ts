// Lleva cuadros de la cámara al reconocedor y entrega el cuerpo en puntos normalizados.

import type { PoseRequest, PoseResponse } from './pose.worker'
import type { Detector } from './detector'

export type PoseStatus = 'loading' | 'ready' | 'failed'

const LONG_SIDE = 480

export class PoseSource {
  status: PoseStatus = 'loading'
  progress = 0
  ms = 0
  hz = 0
  delegate = ''
  private worker: Worker | null = null
  private local: Detector | null = null
  private busy = false
  private raf = 0
  private nextAt = 0
  private lastT = 0
  private errors = 0
  private resizeOk = true
  private lastResult = 0
  private video: HTMLVideoElement | null = null
  private closed = false

  constructor(
    private onPose: (pts: Float32Array | null, t: number) => void,
    private onStatus: () => void,
  ) {
    const base = new URL(import.meta.env.BASE_URL, location.href).href
    try {
      this.worker = new Worker(new URL('./pose.worker.ts', import.meta.url), { type: 'module' })
      this.worker.onmessage = (e: MessageEvent<PoseResponse>) => this.onMessage(e.data, base)
      this.worker.onerror = () => void this.fallback(base)
      this.worker.postMessage({ type: 'init', base } satisfies PoseRequest)
    } catch {
      void this.fallback(base)
    }
  }

  start(video: HTMLVideoElement): void {
    this.video = video
    cancelAnimationFrame(this.raf)
    this.loop()
  }

  stop(): void {
    this.video = null
    cancelAnimationFrame(this.raf)
  }

  private onMessage(m: PoseResponse, base: string): void {
    if (m.type === 'progress') {
      this.progress = m.k
      this.onStatus()
    } else if (m.type === 'ready') {
      this.delegate = m.delegate
      this.status = 'ready'
      this.onStatus()
    } else if (m.type === 'error') {
      this.busy = false
      if (this.status === 'loading' || ++this.errors > 5) void this.fallback(base)
    } else {
      this.done(m.pts, m.t, m.ms)
    }
  }

  private async fallback(base: string): Promise<void> {
    if (this.closed || this.local) return
    this.worker?.terminate()
    this.worker = null
    this.busy = false
    this.status = 'loading'
    this.onStatus()
    try {
      const { createDetector } = await import('./detector')
      const d = await createDetector(base, (k) => {
        this.progress = k
        this.onStatus()
      })
      if (this.closed) return d.close()
      this.local = d
      this.delegate = `${d.delegate} (principal)`
      this.status = 'ready'
    } catch {
      this.status = 'failed'
    }
    this.onStatus()
  }

  private done(pts: Float32Array | null, t: number, ms: number): void {
    this.busy = false
    this.errors = 0
    const now = performance.now()
    this.ms += (ms - this.ms) * 0.2
    if (this.lastResult) this.hz += (1000 / Math.max(1, now - this.lastResult) - this.hz) * 0.15
    this.lastResult = now
    // Deja respirar al teléfono: como mucho 30 por segundo y nunca más del 70 % del tiempo.
    this.nextAt = Math.max(t + 32, now + ms * (this.local ? 0.9 : 0.35))
    this.onPose(pts, t)
  }

  private loop = (): void => {
    this.raf = requestAnimationFrame(this.loop)
    const v = this.video
    const now = performance.now()
    if (!v || this.busy || this.status !== 'ready' || now < this.nextAt || v.readyState < 2 || !v.videoWidth || document.visibilityState !== 'visible') return
    const t = Math.max(now, this.lastT + 1)
    this.lastT = t
    this.busy = true
    if (this.local) {
      try {
        const pts = this.local.detect(v, t)
        this.done(pts, t, performance.now() - now)
      } catch {
        this.busy = false
      }
      return
    }
    void this.grab(v).then(
      (bitmap) => {
        if (this.worker) this.worker.postMessage({ type: 'frame', t, bitmap } satisfies PoseRequest, [bitmap])
        else bitmap.close()
      },
      () => {
        this.busy = false
      },
    )
  }

  private async grab(v: HTMLVideoElement): Promise<ImageBitmap> {
    const k = Math.min(1, LONG_SIDE / Math.max(v.videoWidth, v.videoHeight))
    if (this.resizeOk && k < 1) {
      try {
        return await createImageBitmap(v, { resizeWidth: Math.round(v.videoWidth * k), resizeHeight: Math.round(v.videoHeight * k) })
      } catch {
        this.resizeOk = false
      }
    }
    return createImageBitmap(v)
  }

  dispose(): void {
    this.closed = true
    this.stop()
    this.worker?.terminate()
    this.local?.close()
  }
}
