// Seguimiento de la hoja con marcadores: captura cuadros, los manda al worker, filtra la
// pose y, si el giroscopio resulta coherente con la cámara, lo usa para:
//   1) compensar el retraso de detección (predicción de rotación entre cuadros), y
//   2) sostener la orientación unos segundos cuando la hoja sale de cuadro.
//
// El mundo es el sistema de la hoja: X derecha, Y hacia el borde superior, Z fuera del papel.

import { Matrix4, Quaternion, Vector3 } from 'three'
import { BOARD_WIDTH } from '../../shared/board'
import type { CameraSource } from './CameraSource'
import { DeviceOrientationSource } from './DeviceOrientation'
import { OneEuroQuat, OneEuroVec, quatAngle, type Q } from './math/filters'
import type { TrackedMarker, TrackerRequest, TrackerResponse } from './trackerProtocol'

export type TrackingState = 'idle' | 'searching' | 'tracking' | 'bridging' | 'lost'

export interface TrackerOptions {
  detectLongSide: number
  boardWidth?: number
  useGyro?: boolean
}

const LOST_AFTER_MS = 450
const BRIDGE_MAX_MS = 3500
const MIN_INTERVAL_MS = 30

export class MarkerTracker {
  state: TrackingState = 'idle'
  /** Pose filtrada de la cámara (convención Three.js) en el sistema de la hoja. */
  readonly position = new Vector3()
  readonly quaternion = new Quaternion()
  fNorm = 0.755
  focalConfidence = 0
  quality = 0
  detectMs = 0
  detectHz = 0
  lastMarkers: TrackedMarker[] = []
  procSize: [number, number] = [0, 0]
  gyroValid = false
  /** Dirección "arriba" terrestre expresada en el sistema de la hoja (si el giroscopio es válido). */
  readonly upInBoard = new Vector3(0, 0, 1)
  upKnown = false
  onResult?: () => void

  readonly orientation = new DeviceOrientationSource()
  private worker: Worker
  private busy = false
  private running = false
  private seq = 0
  private useBitmap = typeof createImageBitmap === 'function' && typeof OffscreenCanvas !== 'undefined'
  private canvas: HTMLCanvasElement | null = null
  private lastFrameAt = 0
  private lastTrackAt = 0
  private lastResultTs = 0
  private hzWindow: number[] = []
  private posFilter = new OneEuroVec(1.0, 5, 1)
  private rotFilter = new OneEuroQuat(1.0, 1.4, 1)
  private trackedQ = new Quaternion()
  private trackedP = new Vector3()
  private trackedDevQ = new Quaternion()
  private trackedHasDev = false
  // Calibración giroscopio ↔ hoja (R_BE): orientación del sistema terrestre en la hoja.
  private boardFromEarth = new Quaternion()
  private boardFromEarthInit = false
  private gyroSamples: Q[] = []
  private devHistory: { t: number; q: Quaternion }[] = []
  private rafHandle = 0
  private boardWidth: number
  private useGyro: boolean

  constructor(
    private camera: CameraSource,
    private opts: TrackerOptions,
  ) {
    this.boardWidth = opts.boardWidth ?? BOARD_WIDTH
    this.useGyro = opts.useGyro ?? true
    this.worker = new Worker(new URL('./tracker.worker.ts', import.meta.url), { type: 'module' })
    this.worker.onmessage = (e: MessageEvent<TrackerResponse>) => this.onWorker(e.data)
  }

  setBoardWidth(w: number): void {
    this.boardWidth = w
    this.post({ type: 'reset', resetFocal: false })
  }

  setDetectLongSide(px: number): void {
    this.opts.detectLongSide = px
  }

  setUseGyro(v: boolean): void {
    this.useGyro = v
  }

  /** Fija la focal (f / lado largo) o la deja automática con null. */
  setFixedFocal(fNorm: number | null): void {
    this.post({ type: 'focal', fNorm })
  }

  resetTracking(resetFocal = false): void {
    this.posFilter.reset()
    this.rotFilter.reset()
    this.gyroSamples = []
    this.boardFromEarthInit = false
    this.gyroValid = false
    this.state = this.running ? 'searching' : 'idle'
    this.post({ type: 'reset', resetFocal })
  }

  async enableOrientation(): Promise<boolean> {
    const ok = await this.orientation.requestPermission()
    if (ok) this.orientation.start()
    return ok
  }

  start(): void {
    if (this.running) return
    this.running = true
    this.state = 'searching'
    this.orientation.start()
    this.loop()
  }

  stop(): void {
    this.running = false
    this.state = 'idle'
    cancelAnimationFrame(this.rafHandle)
    this.orientation.stop()
  }

  dispose(): void {
    this.stop()
    this.worker.terminate()
  }

  private post(msg: TrackerRequest, transfer: Transferable[] = []): void {
    this.worker.postMessage(msg, transfer)
  }

  private loop = (): void => {
    if (!this.running) return
    this.rafHandle = requestAnimationFrame(this.loop)
    this.recordDevice()
    const now = performance.now()
    if (!this.busy && now - this.lastFrameAt >= MIN_INTERVAL_MS && document.visibilityState === 'visible') {
      this.lastFrameAt = now
      void this.capture()
    }
  }

  private recordDevice(): void {
    const o = this.orientation
    if (!o.valid || performance.now() - o.lastAt > 500) return
    const last = this.devHistory[this.devHistory.length - 1]
    if (last && last.t === o.lastAt) return
    this.devHistory.push({ t: o.lastAt, q: o.quaternion.clone() })
    if (this.devHistory.length > 90) this.devHistory.shift()
  }

  private deviceAt(t: number): Quaternion | null {
    let best: { t: number; q: Quaternion } | null = null
    for (const h of this.devHistory) if (!best || Math.abs(h.t - t) < Math.abs(best.t - t)) best = h
    return best && Math.abs(best.t - t) < 80 ? best.q : null
  }

  private async capture(): Promise<void> {
    const v = this.camera.video
    if (!v.videoWidth || !v.videoHeight) return
    const long = Math.max(v.videoWidth, v.videoHeight)
    const s = Math.min(1, this.opts.detectLongSide / long)
    const w = Math.round(v.videoWidth * s)
    const h = Math.round(v.videoHeight * s)
    const id = ++this.seq
    const ts = performance.now()
    this.busy = true
    try {
      if (this.useBitmap) {
        const bitmap = await createImageBitmap(v)
        this.post({ type: 'frame', id, ts, w, h, boardWidth: this.boardWidth, bitmap }, [bitmap])
      } else {
        if (!this.canvas) this.canvas = document.createElement('canvas')
        this.canvas.width = w
        this.canvas.height = h
        const ctx = this.canvas.getContext('2d', { willReadFrequently: true })
        if (!ctx) throw new Error('sin contexto 2D')
        ctx.drawImage(v, 0, 0, w, h)
        const data = ctx.getImageData(0, 0, w, h).data
        this.post({ type: 'frame', id, ts, w, h, boardWidth: this.boardWidth, buffer: data.buffer }, [data.buffer])
      }
    } catch {
      this.busy = false
      if (this.useBitmap) this.useBitmap = false
    }
  }

  private onWorker(res: TrackerResponse): void {
    this.busy = false
    if (res.type === 'error') {
      // Navegadores sin OffscreenCanvas en workers: se pasa a lectura en el hilo principal.
      if (this.useBitmap) this.useBitmap = false
      return
    }
    const now = performance.now()
    this.detectMs = this.detectMs * 0.8 + res.ms * 0.2
    this.hzWindow.push(now)
    while (this.hzWindow.length && now - this.hzWindow[0] > 1000) this.hzWindow.shift()
    this.detectHz = this.hzWindow.length
    this.fNorm = res.fNorm
    this.focalConfidence = res.focalConfidence
    this.lastMarkers = res.markers
    this.procSize = [res.w, res.h]

    if (res.pose) {
      const { p, q } = cvPoseToThree(res.pose.R, res.pose.t)
      const dt = this.lastResultTs ? Math.max(0.005, (res.ts - this.lastResultTs) / 1000) : 1 / 30
      this.lastResultTs = res.ts
      const fp = this.posFilter.filter([p.x, p.y, p.z], dt)
      const fq = this.rotFilter.filter([q.x, q.y, q.z, q.w], dt)
      this.trackedP.set(fp[0], fp[1], fp[2])
      this.trackedQ.set(fq[0], fq[1], fq[2], fq[3])
      const dev = this.deviceAt(res.ts)
      this.trackedHasDev = !!dev
      if (dev) {
        this.trackedDevQ.copy(dev)
        this.learnGyro(q, dev)
      }
      this.lastTrackAt = now
      this.state = 'tracking'
      const markerScore = Math.min(1, res.pose.used.length / 4)
      const rmsScore = res.pose.rms < 1 ? 1 : Math.max(0, 1 - (res.pose.rms - 1) / 3)
      this.quality = markerScore * rmsScore
    } else {
      this.quality = 0
    }
    this.onResult?.()
  }

  /** Aprende la relación giroscopio ↔ hoja y verifica que sea coherente. */
  private learnGyro(camQ: Quaternion, devQ: Quaternion): void {
    // R_BE = R_B,cam · (R_E,cam)⁻¹
    const sample = camQ.clone().multiply(devQ.clone().invert())
    if (!this.boardFromEarthInit) {
      this.boardFromEarth.copy(sample)
      this.boardFromEarthInit = true
    } else {
      this.boardFromEarth.slerp(sample, 0.08)
    }
    const s: Q = [sample.x, sample.y, sample.z, sample.w]
    this.gyroSamples.push(s)
    if (this.gyroSamples.length > 45) this.gyroSamples.shift()
    if (this.gyroSamples.length >= 20) {
      const ref: Q = [this.boardFromEarth.x, this.boardFromEarth.y, this.boardFromEarth.z, this.boardFromEarth.w]
      const devs = this.gyroSamples.map((g) => quatAngle(g, ref)).sort((a, b) => a - b)
      const median = devs[Math.floor(devs.length / 2)]
      this.gyroValid = median < (this.gyroValid ? 0.14 : 0.07) // ~8° para perderlo, ~4° para ganarlo
    }
    if (this.boardFromEarthInit) {
      this.upInBoard.set(0, 1, 0).applyQuaternion(this.boardFromEarth)
      this.upKnown = this.gyroSamples.length >= 10
    }
  }

  /** Se llama en cada cuadro de render: aplica predicción o puente con giroscopio. */
  update(): void {
    if (!this.running) return
    const now = performance.now()
    const since = now - this.lastTrackAt
    const o = this.orientation
    const gyroFresh = this.useGyro && this.gyroValid && o.valid && now - o.lastAt < 200
    if (this.state === 'tracking' || this.state === 'bridging') {
      if (since < LOST_AFTER_MS) {
        this.state = 'tracking'
        this.position.copy(this.trackedP)
        this.quaternion.copy(this.trackedQ)
        // Predicción: rotación del teléfono desde que se capturó el cuadro analizado.
        if (gyroFresh && this.trackedHasDev) {
          const delta = this.trackedDevQ.clone().invert().multiply(o.quaternion)
          if (quatAngle([delta.x, delta.y, delta.z, delta.w], [0, 0, 0, 1]) < 0.35) {
            this.quaternion.multiply(delta)
          }
        }
      } else if (gyroFresh && since < BRIDGE_MAX_MS) {
        this.state = 'bridging'
        this.position.copy(this.trackedP)
        this.quaternion.copy(this.boardFromEarth).multiply(o.quaternion)
      } else {
        this.state = 'lost'
        this.quality = 0
      }
    } else if (this.state === 'lost' && since > 8000) {
      this.state = 'searching'
    }
  }

  /** La cámara ve (o sostiene) la hoja: se puede dibujar el mundo. */
  get hasPose(): boolean {
    return this.state === 'tracking' || this.state === 'bridging'
  }

  /** Matriz mundo de la cámara Three.js. */
  cameraMatrix(target = new Matrix4()): Matrix4 {
    return target.compose(this.position, this.quaternion, new Vector3(1, 1, 1))
  }
}

/**
 * Convierte la pose del tablero en la cámara (OpenCV) a la pose de una cámara Three.js
 * en el sistema de la hoja. Las filas de R son los ejes de la cámara expresados en la hoja;
 * Three.js usa (x, -y, -z) respecto de OpenCV.
 */
export function cvPoseToThree(R: number[], t: number[]): { p: Vector3; q: Quaternion } {
  const p = new Vector3(
    -(R[0] * t[0] + R[3] * t[1] + R[6] * t[2]),
    -(R[1] * t[0] + R[4] * t[1] + R[7] * t[2]),
    -(R[2] * t[0] + R[5] * t[1] + R[8] * t[2]),
  )
  const m = new Matrix4().set(
    R[0], -R[3], -R[6], 0,
    R[1], -R[4], -R[7], 0,
    R[2], -R[5], -R[8], 0,
    0, 0, 0, 1,
  )
  const q = new Quaternion().setFromRotationMatrix(m)
  return { p, q }
}
