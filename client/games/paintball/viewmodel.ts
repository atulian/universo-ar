// El arma en primera persona y las bolas de pintura en vuelo.

import { Color, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, SphereGeometry, Vector3, type PerspectiveCamera } from 'three'
import { gunOfKind } from '../zombies/survivor'
import { PAINT_WEAPONS } from '../../../shared/paintball'

const KIND = ['pistola', 'rifle', 'escopeta'] as const
const LEN = [0.15, 0.34, 0.38]
/** Dónde va el tanque de pintura de cada arma (fracción del largo). */
const TANK: [number, number, number][] = [
  [0.3, 0.02, 0.1],
  [0.15, 0.06, 0.062],
  [0.12, 0.1, 0.055],
]

interface Ball {
  mesh: Mesh
  from: Vector3
  to: Vector3
  t: number
  dur: number
}

export class ViewModel {
  readonly root = new Group()
  private holder = new Group()
  private guns: (Group | null)[] = [null, null, null]
  private weapon = 0
  private swap = 1
  private recoil = 0
  private reload = 0
  private bob = 0
  private paint: MeshStandardMaterial
  private ballGeo = new SphereGeometry(1, 14, 10)
  private balls: Ball[] = []
  private pool: Mesh[] = []
  private disposed = false

  constructor(color: string) {
    this.root.matrixAutoUpdate = false
    this.root.add(this.holder)
    this.paint = new MeshStandardMaterial({ color: new Color(color), roughness: 0.18, emissive: new Color(color), emissiveIntensity: 0.25 })
    KIND.forEach((kind, i) => {
      void gunOfKind(kind, LEN[i]).then((g) => {
        if (!g || this.disposed) return
        // El caño viene hacia +Z: en primera persona apunta hacia adelante.
        g.rotation.y = Math.PI
        const wrap = new Group()
        wrap.add(g, this.tank(i))
        wrap.visible = i === this.weapon
        this.guns[i] = wrap
        this.holder.add(wrap)
      })
    })
  }

  /** Tanque transparente con la pintura adentro. */
  private tank(i: number): Group {
    const [h, z, r] = TANK[i]
    const L = LEN[i]
    const g = new Group()
    const glass = new Mesh(new SphereGeometry(L * r, 24, 16), new MeshPhysicalMaterial({ color: '#ffffff', transparent: true, opacity: 0.28, roughness: 0.05, clearcoat: 1, depthWrite: false }))
    glass.scale.set(0.85, 1, 1.35)
    const inner = new Mesh(new SphereGeometry(L * r * 0.86, 20, 14), this.paint)
    inner.scale.copy(glass.scale)
    inner.name = 'pintura'
    g.add(inner, glass)
    g.position.set(0, L * h, -L * z)
    return g
  }

  setColor(color: string): void {
    this.paint.color.set(color)
    this.paint.emissive.set(color)
  }

  setWeapon(i: number): void {
    if (i === this.weapon) return
    this.weapon = i
    this.swap = 0
  }

  setReload(k: number): void {
    this.reload = k
  }

  /** Lanza una bola hacia un punto de pantalla (ndc) a `dist` metros. Devuelve lo que tarda (ms). */
  shoot(camera: PerspectiveCamera, ndcX: number, ndcY: number, dist: number, big = false): number {
    this.recoil = big ? 1.6 : 1
    this.root.matrix.copy(camera.matrix)
    this.root.updateMatrixWorld(true)
    const L = LEN[this.weapon]
    const from = this.holder.localToWorld(new Vector3(0, L * 0.1, -L * 0.55))
    const dir = new Vector3(ndcX, ndcY, 0.5).unproject(camera)
    const eye = new Vector3().setFromMatrixPosition(camera.matrixWorld)
    const to = eye.clone().addScaledVector(dir.sub(eye).normalize(), dist)
    const dur = Math.max(0.07, Math.min(0.24, dist / 26))
    const mesh = this.pool.pop() ?? new Mesh(this.ballGeo, this.paint)
    mesh.scale.setScalar(big ? 0.05 : 0.018)
    mesh.position.copy(from)
    this.root.parent?.add(mesh)
    this.balls.push({ mesh, from, to, t: 0, dur })
    return dur * 1000
  }

  update(dt: number, camera: PerspectiveCamera, sway: { x: number; y: number }, hidden: boolean): void {
    this.root.matrix.copy(camera.matrix)
    this.root.matrixWorldNeedsUpdate = true
    this.root.visible = !hidden
    this.bob += dt
    this.recoil = Math.max(0, this.recoil - dt * 7.5)
    if (this.swap < 1) {
      this.swap = Math.min(1, this.swap + dt * 5)
      if (this.swap >= 0.5) this.guns.forEach((g, i) => g && (g.visible = i === this.weapon))
    }
    // Se ubica según el ancho visible: igual de cómodo en vertical y en horizontal.
    const z = 0.42
    const halfH = Math.tan((camera.fov * Math.PI) / 360) * z
    const halfW = halfH * camera.aspect
    // Mismo tamaño en pantalla con cualquier lente de cámara.
    this.holder.scale.setScalar(halfH / 0.233)
    const L = LEN[this.weapon]
    const dip = this.swap < 1 ? Math.sin(this.swap * Math.PI) : 0
    const rl = this.reload > 0 ? Math.sin(Math.min(1, this.reload) * Math.PI) : 0
    const h = this.holder
    h.position.set(
      Math.min(halfW * 0.42, 0.13) + sway.x * 0.02 + Math.sin(this.bob * 1.3) * 0.0012,
      -halfH * 0.43 - dip * 0.16 - rl * 0.05 + sway.y * 0.02 + Math.sin(this.bob * 2.1) * 0.0015 + this.recoil * 0.006,
      -z + this.recoil * 0.035 - L * 0.1,
    )
    // Apunta al centro de la pantalla, unos metros adelante.
    const yaw = Math.atan2(h.position.x, 2.6)
    const pitch = Math.atan2(-h.position.y, 2.6)
    h.rotation.set(pitch + this.recoil * 0.16 - dip * 0.7 - rl * 0.55, yaw, rl * 0.5, 'YXZ')

    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i]
      b.t += dt
      const k = b.t / b.dur
      if (k >= 1) {
        b.mesh.removeFromParent()
        this.pool.push(b.mesh)
        this.balls.splice(i, 1)
        continue
      }
      b.mesh.position.lerpVectors(b.from, b.to, k)
      b.mesh.position.y += Math.sin(k * Math.PI) * 0.03
    }
  }

  dispose(): void {
    this.disposed = true
    for (const b of this.balls) b.mesh.removeFromParent()
    this.root.removeFromParent()
    this.ballGeo.dispose()
    this.paint.dispose()
  }
}

export const RELOAD_MS = PAINT_WEAPONS.map((w) => w.reload)
