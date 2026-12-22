// Sesión de realidad aumentada de un teléfono: cámara + seguimiento de la hoja + motor 3D.
// También envía al servidor la pose del teléfono (en coordenadas del área) y el estado de
// alineación, que el anfitrión ve en la lista de jugadores.

import { Plane, Ray, Vector3, type Quaternion } from 'three'
import type { Calibration, Surface, Vec2 } from '../../shared/types'
import { CameraError, CameraSource } from '../ar/CameraSource'
import { DeviceOrientationSource } from '../ar/DeviceOrientation'
import { MarkerTracker, type TrackingState } from '../ar/MarkerTracker'
import { AreaGrid, CornerPins, SheetGuide } from '../ar/CalibrationGuide'
import { Engine } from '../engine/Engine'
import { PROFILES, detectProfile, type ProfileId } from '../engine/quality'
import { HudStore } from '../games/types'
import { getState } from '../state/store'
import { net } from './controller'

export type ViewMode = 'none' | 'ar' | 'virtual'

export interface SessionHud {
  view: ViewMode
  tracking: TrackingState
  quality: number
  fNorm: number
  focalConfidence: number
  gyro: boolean
  upKnown: boolean
  fps: number
  detectMs: number
  detectHz: number
  profile: ProfileId
  markers: number
}

export class ARSession {
  readonly engine: Engine
  readonly hud: HudStore<SessionHud>
  readonly sheetGuide = new SheetGuide()
  readonly areaGrid = new AreaGrid()
  readonly pins = new CornerPins()
  camera: CameraSource | null = null
  tracker: MarkerTracker | null = null
  /** Juego de cámara libre en curso; el juego avisa cuándo está listo para jugar. */
  free = false
  freeReady: () => boolean = () => false
  /** Giro del teléfono para los juegos sin hoja. */
  private gyro = new DeviceOrientationSource()
  private timers: ReturnType<typeof setInterval>[] = []
  private offFrame: () => void
  private offRender: () => void
  private lastStatus = { aligned: false, quality: -1, at: 0 }
  private calibration: Calibration | null = null
  private intrinsicsKey = ''
  private frames = 0
  private fpsAt = performance.now()

  constructor(
    canvas: HTMLCanvasElement,
    private video: HTMLVideoElement,
  ) {
    const s = getState().settings
    const profileId: ProfileId = s.quality === 'auto' ? detectProfile() : s.quality
    this.engine = new Engine(canvas, profileId)
    this.hud = new HudStore<SessionHud>({
      view: 'none',
      tracking: 'idle',
      quality: 0,
      fNorm: 0,
      focalConfidence: 0,
      gyro: false,
      upKnown: false,
      fps: 0,
      detectMs: 0,
      detectHz: 0,
      profile: profileId,
      markers: 0,
    })
    this.engine.world.add(this.sheetGuide.root, this.pins.root)
    this.engine.area.add(this.areaGrid.root)
    this.engine.world.visible = false
    this.offRender = this.engine.onBeforeRender(() => this.beforeRender())
    this.offFrame = this.engine.onFrame(({ time }) => {
      this.sheetGuide.update(time)
      this.areaGrid.update(time)
      this.frames++
    })
    this.engine.start()
    // Pose del teléfono a 10 Hz y estado de alineación.
    this.timers.push(setInterval(() => this.sendPose(), 100))
    this.timers.push(setInterval(() => this.sendStatus(), 500))
    this.timers.push(setInterval(() => this.refreshHud(), 250))
  }

  // ───────────── Modos ─────────────

  async startAR(): Promise<void> {
    const s = getState().settings
    this.camera ??= new CameraSource(this.video)
    await this.camera.start()
    const profile = PROFILES[this.hud.state.profile]
    this.tracker ??= new MarkerTracker(this.camera, {
      detectLongSide: profile.detectLongSide,
      boardWidth: this.calibration?.boardWidth ?? s.boardWidth,
      useGyro: s.gyro,
    })
    if (s.focal) this.tracker.setFixedFocal(s.focal)
    // iOS pide permiso para la orientación: se intenta dentro del mismo toque.
    void this.tracker.enableOrientation().catch(() => false)
    this.tracker.start()
    this.engine.setMode('ar')
    this.engine.world.visible = false
    this.hud.set({ view: 'ar' })
  }

  /** Cámara libre: video en vivo sin buscar la hoja (juegos que reconocen personas). */
  async startFree(facing: 'environment' | 'user' = 'environment'): Promise<void> {
    // iPhone solo da el giroscopio si se pide dentro del mismo toque.
    void this.askGyro()
    this.camera ??= new CameraSource(this.video)
    await this.camera.start(facing)
    this.free = true
    this.video.classList.toggle('video--mirror', facing === 'user')
    this.intrinsicsKey = ''
    this.engine.setFree(false)
    this.engine.world.visible = true
    this.hud.set({ view: 'ar' })
  }

  async askGyro(): Promise<boolean> {
    const ok = await this.gyro.requestPermission()
    if (ok) this.gyro.start()
    return ok
  }

  /** Orientación de la cámara, o null si el teléfono no la da. */
  gyroQuaternion(): Quaternion | null {
    return this.gyro.valid && performance.now() - this.gyro.lastAt < 1500 ? this.gyro.quaternion : null
  }

  startFreeVirtual(): void {
    this.camera?.stop()
    this.free = true
    this.engine.setFree(true)
    this.engine.world.visible = true
    this.hud.set({ view: 'virtual' })
  }

  /** Vista sin cámara: el mismo mundo sobre un piso virtual (para probar o si no hay cámara). */
  startVirtual(): void {
    this.tracker?.stop()
    this.camera?.stop()
    this.engine.setMode('virtual')
    this.engine.world.visible = true
    this.engine.setAutoRotate(0.06)
    this.hud.set({ view: 'virtual', tracking: 'idle' })
  }

  get hasPose(): boolean {
    if (this.free) return this.hud.state.view !== 'none' && this.freeReady()
    const v = this.hud.state.view
    if (v === 'virtual') return true
    return v === 'ar' && !!this.tracker?.hasPose
  }

  setCalibration(cal: Calibration | null): void {
    this.calibration = cal
    if (this.free) return
    this.engine.setArea(cal)
    if (cal) {
      this.areaGrid.setSize(cal.size[0], cal.size[1])
      this.sheetGuide.setBoardWidth(cal.boardWidth)
      this.tracker?.setBoardWidth(cal.boardWidth)
    }
  }

  /** Vista previa de un área mientras el anfitrión la ajusta (no se envía). */
  previewArea(draft: Pick<Calibration, 'center' | 'rotation' | 'size'>): void {
    this.engine.setArea(draft)
    this.areaGrid.setSize(draft.size[0], draft.size[1])
  }

  setBoardWidth(w: number): void {
    this.sheetGuide.setBoardWidth(w)
    this.tracker?.setBoardWidth(w)
  }

  showGuides(sheet: boolean, grid: boolean): void {
    this.sheetGuide.root.visible = sheet
    this.areaGrid.root.visible = grid
    this.pins.root.visible = sheet
  }

  /** Superficie sugerida según el giroscopio: hacia dónde apunta la normal de la hoja. */
  surfaceGuess(): Surface | null {
    const t = this.tracker
    if (!t || !t.upKnown) return null
    const z = t.upInBoard.z
    if (z > 0.75) return 'table'
    if (z < -0.75) return 'ceiling'
    if (Math.abs(z) < 0.5) return 'wall'
    return null
  }

  /** "Arriba" terrestre proyectado en el plano de la hoja (para orientar una pared). */
  upOnSheet(): Vec2 | null {
    const t = this.tracker
    if (!t || !t.upKnown) return null
    const u = t.upInBoard
    const n = Math.hypot(u.x, u.y)
    if (n < 0.3) return null
    return [u.x / n, u.y / n]
  }

  /** Punto del plano de la hoja (z = 0) bajo un toque de pantalla, en el sistema de la hoja. */
  sheetPoint(clientX: number, clientY: number): Vec2 | null {
    const e = this.engine
    const rect = e.canvas.getBoundingClientRect()
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1
    const origin = new Vector3().setFromMatrixPosition(e.camera.matrixWorld)
    const target = new Vector3(ndcX, ndcY, 0.5).unproject(e.camera)
    const ray = new Ray(origin, target.sub(origin).normalize())
    const hit = ray.intersectPlane(new Plane(new Vector3(0, 0, 1), 0), new Vector3())
    if (!hit || hit.distanceTo(origin) > 6) return null
    return [hit.x, hit.y]
  }

  // ───────────── Cuadro a cuadro ─────────────

  private beforeRender(): void {
    if (this.free) {
      const { width: w, height: h } = this.camera ?? { width: 0, height: 0 }
      const key = `libre:${w}:${h}`
      if (w && h && key !== this.intrinsicsKey) {
        this.intrinsicsKey = key
        this.engine.setIntrinsics(0.755, w, h)
      }
      return
    }
    const t = this.tracker
    if (this.hud.state.view !== 'ar' || !t || !this.camera) return
    t.update()
    const w = this.camera.width
    const h = this.camera.height
    const key = `${t.fNorm.toFixed(4)}:${w}:${h}`
    if (w && h && key !== this.intrinsicsKey) {
      this.intrinsicsKey = key
      this.engine.setIntrinsics(t.fNorm, w, h)
    }
    if (t.hasPose) {
      this.engine.setCameraPose(t.position, t.quaternion)
      this.engine.world.visible = true
    } else {
      this.engine.world.visible = false
    }
  }

  private sendPose(): void {
    const room = getState().room
    if (!room || this.free || !this.calibration || !this.hasPose) return
    const { p, q } = this.engine.cameraInArea()
    const r = (v: number) => Math.round(v * 1000) / 1000
    net.send({ t: 'pose', p: [r(p.x), r(p.y), r(p.z)], q: [r(q.x), r(q.y), r(q.z), r(q.w)] })
  }

  private sendStatus(): void {
    const room = getState().room
    if (!room) return
    const aligned = !!this.calibration && this.hasPose
    const quality = this.free || this.hud.state.view === 'virtual' ? 1 : (this.tracker?.quality ?? 0)
    const now = performance.now()
    const changed = aligned !== this.lastStatus.aligned || Math.abs(quality - this.lastStatus.quality) > 0.15
    if (!changed && now - this.lastStatus.at < 3000) return
    this.lastStatus = { aligned, quality, at: now }
    net.send({ t: 'calib:status', aligned, quality: Math.round(quality * 100) / 100 })
  }

  private refreshHud(): void {
    const now = performance.now()
    const fps = (this.frames * 1000) / Math.max(1, now - this.fpsAt)
    this.frames = 0
    this.fpsAt = now
    const t = this.tracker
    this.hud.set({
      fps: Math.round(fps),
      profile: this.engine.profile.id,
      ...(t
        ? {
            tracking: t.state,
            quality: Math.round(t.quality * 20) / 20,
            fNorm: Math.round(t.fNorm * 1000) / 1000,
            focalConfidence: Math.round(t.focalConfidence * 10) / 10,
            gyro: t.gyroValid,
            upKnown: t.upKnown,
            detectMs: Math.round(t.detectMs),
            detectHz: Math.round(t.detectHz),
            markers: t.lastMarkers.length,
          }
        : {}),
    })
  }

  dispose(): void {
    for (const t of this.timers) clearInterval(t)
    this.offFrame()
    this.offRender()
    this.gyro.stop()
    this.tracker?.dispose()
    this.camera?.stop()
    this.engine.dispose()
  }
}

export { CameraError }
