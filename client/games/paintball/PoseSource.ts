// Lleva cuadros de la cámara al reconocedor y entrega el cuerpo en puntos normalizados.

import type { PoseRequest, PoseResponse } from './pose.worker'
import type { Detector, DetectorFault } from './detector'

export type PoseStatus = 'loading' | 'ready' | 'failed'

const LONG_SIDE = 480

export class PoseSource {
  status: PoseStatus = 'loading'
  progress = 0
  ms = 0
  hz = 0
  delegate = ''
  /** Si falló: la causa y el detalle técnico. */
  fault: DetectorFault = 'motor'
  detail = ''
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
  private watchdog = 0
  private tried = false

  constructor(
    private onPose: (pts: Float32Array | null, t: number) => void,
    private onStatus: () => void,
  ) {
    const base = new URL(import.meta.env.BASE_URL, location.href).href
    try {
      this.worker = new Worker(new URL('./pose.worker.ts', import.meta.url), { type: 'module' })
      this.worker.onmessage = (e: MessageEvent<PoseResponse>) => this.onMessage(e.data, base)
      this.worker.onerror = (e) => void this.fallback(base, `worker: ${e.message || 'no arrancó'}`)
      this.worker.postMessage({ type: 'init', base } satisfies PoseRequest)
    } catch (e) {
      void this.fallback(base, String(e))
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
      // Ya está todo descargado: si el arranque se cuelga, probamos fuera del worker.
      clearTimeout(this.watchdog)
      if (m.k >= 0.95 && m.k < 1) this.watchdog = window.setTimeout(() => void this.fallback(base, 'worker: no respondió'), 20000)
      this.onStatus()
    } else if (m.type === 'ready') {
      this.delegate = m.delegate
      this.status = 'ready'
      this.onStatus()
    } else if (m.type === 'error') {
      this.busy = false
      const starting = this.status === 'loading'
      // Sin conexión o sin lo necesario, repetirlo en otro lado da lo mismo.
      if (starting && m.fault !== 'motor') this.fail(m.fault, m.message)
      else if (starting || ++this.errors > 5) void this.fallback(base, `worker: ${m.message}`, starting ? undefined : 'CPU')
    } else {
      this.done(m.pts, m.t, m.ms)
    }
  }

  private fail(fault: DetectorFault, detail: string): void {
    clearTimeout(this.watchdog)
    this.worker?.terminate()
    this.worker = null
    this.fault = fault
    this.detail = detail
    this.status = 'failed'
    console.error('Reconocedor:', fault, detail)
    this.onStatus()
  }

  private async fallback(base: string, why: string, only?: 'CPU'): Promise<void> {
    if (this.closed || this.tried) return
    this.tried = true
    clearTimeout(this.watchdog)
    this.detail = why
    this.worker?.terminate()
    this.worker = null
    this.busy = false
    this.status = 'loading'
    // Puede llegar desde el constructor: que termine antes de avisar.
    await Promise.resolve()
    this.onStatus()
    try {
      const { createDetector } = await import('./detector')
      const d = await createDetector(base, (k) => {
        this.progress = k
        this.onStatus()
      }, only)
      if (this.closed) return d.close()
      this.local = d
      this.delegate = `${d.delegate} (principal)`
      this.status = 'ready'
    } catch (e) {
      if (this.closed) return
      this.fail((e as { fault?: DetectorFault }).fault ?? 'motor', `${why} / principal: ${e instanceof Error ? e.message : String(e)}`)
      return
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
      } catch (e) {
        this.busy = false
        this.nextAt = now + 200
        if (++this.errors > 15) {
          this.stop()
          this.fail('motor', `principal: ${e instanceof Error ? e.message : String(e)}`)
        }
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
    clearTimeout(this.watchdog)
    this.stop()
    this.worker?.terminate()
    this.local?.close()
  }
}
