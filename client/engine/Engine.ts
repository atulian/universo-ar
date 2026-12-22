// Motor 3D de la plataforma: render sobre la cámara del teléfono, luces, sombras sobre la
// superficie real, efectos, perfiles gráficos y utilidades de rayos para tocar el mundo.
//
// Jerarquía:
//   scene
//   └─ world (sistema de la hoja: X derecha, Y borde superior, Z fuera del papel)
//      └─ area (sistema del área de juego: Y = normal de la superficie)
//         ├─ luces, sombra, efectos
//         └─ content (cada juego agrega acá su escena)

import {
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  NeutralToneMapping,
  PCFShadowMap,
  BasicShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Quaternion,
  Ray,
  Scene,
  ShadowMaterial,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
  GridHelper,
  Plane,
} from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { areaBasis } from '../../shared/area'
import type { Calibration, Vec2 } from '../../shared/types'
import { Effects } from './fx/Effects'
import { FrameMonitor, PROFILES, type Profile, type ProfileId } from './quality'
import { audio } from './audio'

export type CameraMode = 'ar' | 'virtual' | 'free'

export interface FrameInfo {
  dt: number
  time: number
}

export class Engine {
  readonly renderer: WebGLRenderer
  readonly scene = new Scene()
  readonly camera = new PerspectiveCamera(60, 1, 0.01, 30)
  readonly world = new Group()
  readonly area = new Group()
  readonly content = new Group()
  readonly fx: Effects
  readonly sun: DirectionalLight
  readonly hemi: HemisphereLight
  readonly shadowCatcher: Mesh
  readonly virtualFloor: Group
  profile: Profile
  mode: CameraMode = 'ar'
  private freeVirtual = false
  areaSize: Vec2 = [0.9, 0.6]
  readonly monitor: FrameMonitor
  pixelRatio = 1
  private listeners = new Set<(f: FrameInfo) => void>()
  private preRender = new Set<() => void>()
  private raf = 0
  private last = 0
  private running = false
  private intrinsics = { fNorm: 0.755, videoW: 1280, videoH: 720 }
  private orbit = { yaw: 0.6, pitch: 0.75, dist: 0.95, autoRotate: 0 }
  private resizeObs: ResizeObserver

  constructor(
    readonly canvas: HTMLCanvasElement,
    profileId: ProfileId,
  ) {
    this.profile = PROFILES[profileId]
    this.renderer = new WebGLRenderer({
      canvas,
      alpha: true,
      antialias: this.profile.antialias,
      powerPreference: 'high-performance',
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
    })
    this.renderer.setClearColor(0x000000, 0)
    this.renderer.outputColorSpace = SRGBColorSpace
    this.renderer.toneMapping = NeutralToneMapping
    this.renderer.toneMappingExposure = 1.05
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = this.profile.softShadows ? PCFShadowMap : BasicShadowMap

    const pmrem = new PMREMGenerator(this.renderer)
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    this.scene.environmentIntensity = this.profile.envIntensity
    pmrem.dispose()

    this.camera.matrixAutoUpdate = false
    this.scene.add(this.world)
    this.world.add(this.area)
    this.area.add(this.content)

    this.hemi = new HemisphereLight(new Color('#dfe9ff'), new Color('#6b5a48'), 1.1)
    this.area.add(this.hemi)
    this.sun = new DirectionalLight(new Color('#fff4e2'), 2.4)
    this.sun.castShadow = true
    this.sun.shadow.bias = -0.0004
    this.sun.shadow.normalBias = 0.0015
    this.area.add(this.sun, this.sun.target)

    // Plano invisible que solo muestra sombras: los objetos virtuales "pisan" la mesa real.
    this.shadowCatcher = new Mesh(new PlaneGeometry(1, 1), new ShadowMaterial({ opacity: 0.34 }))
    this.shadowCatcher.rotation.x = -Math.PI / 2
    this.shadowCatcher.position.y = 0.0005
    this.shadowCatcher.receiveShadow = true
    this.shadowCatcher.renderOrder = -1
    this.area.add(this.shadowCatcher)

    // Piso visible solo en modo sin cámara.
    this.virtualFloor = new Group()
    const floor = new Mesh(
      new PlaneGeometry(1, 1),
      new MeshStandardMaterial({ color: '#141a33', roughness: 0.85, metalness: 0.1 }),
    )
    floor.rotation.x = -Math.PI / 2
    floor.position.y = -0.001
    floor.receiveShadow = true
    floor.name = 'floor'
    const grid = new GridHelper(1, 20, 0x2b3a7a, 0x1c2550)
    grid.position.y = 0
    this.virtualFloor.add(floor, grid)
    this.virtualFloor.visible = false
    this.area.add(this.virtualFloor)

    this.fx = new Effects(this.profile.maxParticles)
    this.fx.setScale(this.profile.particleScale)
    this.area.add(this.fx.root)

    this.monitor = new FrameMonitor((dir) => this.adjustQuality(dir))
    this.applyProfile(this.profile)
    this.setArea(null)

    this.resizeObs = new ResizeObserver(() => this.resize())
    this.resizeObs.observe(canvas)
    document.addEventListener('visibilitychange', this.onVisibility)
    this.resize()
  }

  // ───────────── Calidad ─────────────

  applyProfile(p: Profile): void {
    this.profile = p
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, p.pixelRatioMax)
    this.renderer.setPixelRatio(this.pixelRatio)
    this.sun.shadow.mapSize.set(p.shadowMapSize, p.shadowMapSize)
    this.sun.shadow.map?.dispose()
    this.sun.shadow.map = null
    this.renderer.shadowMap.type = p.softShadows ? PCFShadowMap : BasicShadowMap
    this.renderer.shadowMap.needsUpdate = true
    this.fx.setScale(p.particleScale)
    this.scene.environmentIntensity = p.envIntensity
    this.resize()
  }

  /** Ajuste automático: primero resolución, después perfil. Nunca toca la jugabilidad. */
  private adjustQuality(dir: -1 | 1): void {
    const p = this.profile
    if (dir < 0) {
      if (this.pixelRatio > p.pixelRatioMin + 0.01) {
        this.pixelRatio = Math.max(p.pixelRatioMin, this.pixelRatio * 0.85)
        this.renderer.setPixelRatio(this.pixelRatio)
        this.resize()
      } else if (p.id === 'ultra') {
        this.applyProfile({ ...PROFILES.high, antialias: p.antialias })
      } else if (p.id === 'high') {
        this.applyProfile({ ...PROFILES.performance, antialias: p.antialias })
      }
    } else {
      const max = Math.min(window.devicePixelRatio || 1, p.pixelRatioMax)
      if (this.pixelRatio < max - 0.01) {
        this.pixelRatio = Math.min(max, this.pixelRatio * 1.1)
        this.renderer.setPixelRatio(this.pixelRatio)
        this.resize()
      }
    }
  }

  // ───────────── Área y cámara ─────────────

  /** Ubica el área de juego según la calibración (o un área por defecto). */
  setArea(cal: Pick<Calibration, 'center' | 'rotation' | 'size'> | null): void {
    const c = cal ?? { center: [0, 0] as Vec2, rotation: 0, size: [0.9, 0.6] as Vec2 }
    const b = areaBasis(c)
    const m = new Matrix4().makeBasis(new Vector3(...b.x), new Vector3(...b.y), new Vector3(...b.z))
    m.setPosition(new Vector3(...b.origin))
    this.area.matrixAutoUpdate = false
    this.area.matrix.copy(m)
    this.area.matrixWorldNeedsUpdate = true
    this.areaSize = [c.size[0], c.size[1]]
    const margin = 0.35
    this.shadowCatcher.scale.set(c.size[0] + margin, c.size[1] + margin, 1)
    this.virtualFloor.scale.set(c.size[0] + margin, 1, c.size[1] + margin)
    // Sol inclinado para sombras con volumen; la cámara de sombras abarca el área.
    const ext = Math.max(c.size[0], c.size[1]) / 2 + 0.25
    this.sun.position.set(ext * 0.55, 1.2, ext * 0.4)
    this.sun.target.position.set(0, 0, 0)
    const sc = this.sun.shadow.camera
    sc.left = -ext
    sc.right = ext
    sc.top = ext
    sc.bottom = -ext
    sc.near = 0.1
    sc.far = 3
    sc.updateProjectionMatrix()
  }

  setMode(mode: CameraMode): void {
    this.mode = mode
    this.virtualFloor.visible = mode === 'virtual'
    ;(this.shadowCatcher.material as ShadowMaterial).opacity = mode === 'virtual' ? 0 : 0.34
    this.renderer.setClearColor(mode === 'virtual' ? 0x070a18 : 0x000000, mode === 'virtual' ? 1 : 0)
    this.resize()
  }

  /**
   * Cámara libre (sin hoja): metros con Y hacia arriba y el teléfono en el origen. Con
   * `virtual` no hay video detrás y el juego dibuja su propio escenario.
   */
  setFree(virtual: boolean): void {
    this.mode = 'free'
    this.freeVirtual = virtual
    this.virtualFloor.visible = false
    ;(this.shadowCatcher.material as ShadowMaterial).opacity = 0
    this.renderer.setClearColor(virtual ? 0x0c0f24 : 0x000000, virtual ? 1 : 0)
    this.area.matrixAutoUpdate = false
    this.area.matrix.identity()
    this.area.matrixWorldNeedsUpdate = true
    this.camera.matrix.identity()
    this.camera.updateMatrixWorld(true)
    this.sun.position.set(2.5, 6, 2)
    this.sun.target.position.set(0, 0, -3.5)
    const sc = this.sun.shadow.camera
    sc.left = sc.bottom = -4.5
    sc.right = sc.top = 4.5
    sc.near = 0.5
    sc.far = 14
    sc.updateProjectionMatrix()
    this.resize()
  }

  setIntrinsics(fNorm: number, videoW: number, videoH: number): void {
    this.intrinsics = { fNorm, videoW, videoH }
    this.updateProjection()
  }

  /** Pose de la cámara Three.js en el sistema de la hoja (modo AR). */
  setCameraPose(position: Vector3, quaternion: Quaternion): void {
    this.camera.matrix.compose(position, quaternion, new Vector3(1, 1, 1))
    this.camera.updateMatrixWorld(true)
  }

  orbitBy(dYaw: number, dPitch: number): void {
    this.orbit.yaw += dYaw
    this.orbit.pitch = Math.max(0.2, Math.min(1.45, this.orbit.pitch + dPitch))
  }

  zoomBy(f: number): void {
    this.orbit.dist = Math.max(0.35, Math.min(2.4, this.orbit.dist * f))
  }

  setAutoRotate(speed: number): void {
    this.orbit.autoRotate = speed
  }

  /** Punto que mira la cámara virtual (coordenadas del área). */
  readonly orbitTarget = new Vector3(0, 0.03, 0)

  setOrbit(yaw: number, pitch: number, dist: number): void {
    this.orbit.yaw = yaw
    this.orbit.pitch = pitch
    this.orbit.dist = dist
  }

  private updateVirtualCamera(dt: number): void {
    this.orbit.yaw += this.orbit.autoRotate * dt
    const { yaw, pitch, dist } = this.orbit
    const local = new Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(dist).add(this.orbitTarget)
    this.area.updateMatrixWorld(true)
    const eye = local.clone().applyMatrix4(this.area.matrixWorld)
    const target = this.orbitTarget.clone().applyMatrix4(this.area.matrixWorld)
    const up = new Vector3(0, 1, 0).transformDirection(this.area.matrixWorld)
    const m = new Matrix4().lookAt(eye, target, up)
    m.setPosition(eye)
    this.camera.matrix.copy(m)
    this.camera.updateMatrixWorld(true)
  }

  private zoom = { k: 1, x: 0, y: 0 }

  /** Acercamiento de toda la imagen (en píxeles CSS). El video se agranda igual por fuera. */
  setZoom(k: number, x: number, y: number): void {
    this.zoom = { k, x, y }
    this.updateProjection()
  }

  private updateProjection(): void {
    const w = this.canvas.clientWidth || 1
    const h = this.canvas.clientHeight || 1
    this.camera.aspect = w / h
    if (this.mode === 'ar' || (this.mode === 'free' && !this.freeVirtual)) {
      const { fNorm, videoW, videoH } = this.intrinsics
      // El video se muestra con object-fit: cover → escala s y recorte centrado.
      const s = Math.max(w / videoW, h / videoH)
      const fCss = fNorm * Math.max(videoW, videoH) * s
      this.camera.fov = (2 * Math.atan(h / (2 * fCss)) * 180) / Math.PI
    } else {
      this.camera.fov = this.mode === 'free' ? 58 : 50
    }
    const z = this.zoom
    if (z.k > 1.001) this.camera.setViewOffset(w, h, z.x, z.y, w / z.k, h / z.k)
    else this.camera.clearViewOffset()
    this.camera.updateProjectionMatrix()
    this.fx.setViewport(h * this.pixelRatio * z.k, this.camera.fov)
  }

  resize(): void {
    const w = this.canvas.clientWidth
    const h = this.canvas.clientHeight
    if (!w || !h) return
    this.renderer.setSize(w, h, false)
    this.updateProjection()
  }

  // ───────────── Rayos ─────────────

  /** Rayo desde la cámara por un punto de pantalla (px CSS), en coordenadas del ÁREA. */
  screenRay(clientX: number, clientY: number): Ray {
    const rect = this.canvas.getBoundingClientRect()
    const ndc = new Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1)
    const origin = new Vector3().setFromMatrixPosition(this.camera.matrixWorld)
    const target = new Vector3(ndc.x, ndc.y, 0.5).unproject(this.camera)
    const toArea = this.area.matrixWorld.clone().invert()
    origin.applyMatrix4(toArea)
    target.applyMatrix4(toArea)
    return new Ray(origin, target.sub(origin).normalize())
  }

  /** Punto de la superficie (y = altura) bajo un punto de pantalla, en coordenadas del área. */
  surfacePoint(clientX: number, clientY: number, height = 0): Vector3 | null {
    const ray = this.screenRay(clientX, clientY)
    const hit = ray.intersectPlane(new Plane(new Vector3(0, 1, 0), -height), new Vector3())
    return hit
  }

  /** Posición de la cámara en coordenadas del área. */
  cameraInArea(): { p: Vector3; q: Quaternion } {
    this.area.updateMatrixWorld(true)
    const m = this.area.matrixWorld.clone().invert().multiply(this.camera.matrixWorld)
    const p = new Vector3()
    const q = new Quaternion()
    m.decompose(p, q, new Vector3())
    return { p, q }
  }

  // ───────────── Bucle ─────────────

  onFrame(fn: (f: FrameInfo) => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  onBeforeRender(fn: () => void): () => void {
    this.preRender.add(fn)
    return () => this.preRender.delete(fn)
  }

  start(): void {
    if (this.running) return
    this.running = true
    this.last = performance.now()
    const loop = (now: number) => {
      if (!this.running) return
      this.raf = requestAnimationFrame(loop)
      const dt = Math.min(0.1, (now - this.last) / 1000)
      this.last = now
      this.frame(dt, now / 1000)
      this.monitor.tick(now)
    }
    this.raf = requestAnimationFrame(loop)
  }

  stop(): void {
    this.running = false
    cancelAnimationFrame(this.raf)
  }

  private frame(dt: number, time: number): void {
    for (const fn of this.preRender) fn()
    if (this.mode === 'virtual') this.updateVirtualCamera(dt)
    const info = { dt, time }
    for (const fn of this.listeners) fn(info)
    this.fx.update(dt, this.camera)
    // El oyente de audio es el teléfono.
    const e = this.camera.matrixWorld.elements
    audio.setListener(
      { x: e[12], y: e[13], z: e[14] },
      { x: -e[8], y: -e[9], z: -e[10] },
      { x: e[4], y: e[5], z: e[6] },
    )
    this.renderer.render(this.scene, this.camera)
  }

  private onVisibility = (): void => {
    if (document.visibilityState === 'visible') this.monitor.reset()
  }

  dispose(): void {
    this.stop()
    this.resizeObs.disconnect()
    document.removeEventListener('visibilitychange', this.onVisibility)
    this.fx.dispose()
    this.scene.environment?.dispose()
    this.renderer.dispose()
  }
}
