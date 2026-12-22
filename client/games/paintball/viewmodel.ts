// La marcadora en primera persona y las bolas de pintura en vuelo.

import {
  AdditiveBlending,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
  SphereGeometry,
  Vector3,
  type Material,
  type PerspectiveCamera,
} from 'three'
import { PAINT_WEAPONS } from '../../../shared/paintball'
import { buildEscopeta, buildPistola, buildRafaga, markerMats, tintMats, type Marker } from './markers'

/** Cuánto patea cada una: [retroceso, cabeceo, duración]. */
const KICK: [number, number, number][] = [
  [0.022, 0.2, 0.15],
  [0.012, 0.06, 0.09],
  [0.05, 0.34, 0.34],
]
const SIZE = [1.12, 0.9, 0.94]

interface Ball {
  mesh: Group
  from: Vector3
  to: Vector3
  t: number
  dur: number
  arc: number
}

export class ViewModel {
  readonly root = new Group()
  private holder = new Group()
  private guns: Marker[]
  private mats
  private weapon = 0
  private swap = 1
  /** 1 = recién disparó, 0 = en reposo. */
  private kick = 0
  private power = 1
  private reload = 0
  private bob = 0
  private sway = { x: 0, y: 0 }
  private shown: number[] = [-1, -1, -1]
  private slosh = 0
  private ballGeo = new SphereGeometry(1, 16, 12)
  private tailGeo = new CylinderGeometry(0, 0.8, 1, 14, 1, true).translate(0, 0.5, 0).rotateX(-Math.PI / 2)
  private tailMat: MeshBasicMaterial
  private puffMat: MeshBasicMaterial
  private puff: Mesh
  private puffT = 1
  private balls: Ball[] = []
  private pool: Group[] = []

  constructor(color: string) {
    this.mats = markerMats(color)
    this.tailMat = new MeshBasicMaterial({ color, transparent: true, opacity: 0.4, depthWrite: false, side: DoubleSide })
    this.puffMat = new MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, blending: AdditiveBlending, side: DoubleSide })
    this.puff = new Mesh(new RingGeometry(0.45, 1, 32), this.puffMat)
    this.root.matrixAutoUpdate = false
    this.root.add(this.holder)
    this.guns = [buildPistola(this.mats), buildRafaga(this.mats), buildEscopeta(this.mats)]
    this.guns.forEach((g, i) => {
      g.root.scale.setScalar(SIZE[i])
      g.root.visible = i === 0
      this.holder.add(g.root)
    })
  }

  setColor(color: string): void {
    tintMats(this.mats, color)
    this.tailMat.color.set(color)
    this.puffMat.color.set(color)
  }

  setWeapon(i: number): void {
    if (i === this.weapon) return
    this.weapon = i
    this.swap = 0
  }

  setReload(k: number): void {
    this.reload = k
  }

  /** Bolitas que quedan en la tolva. */
  setAmmo(i: number, n: number): void {
    if (this.shown[i] === n) return
    this.shown[i] = n
    const { balls } = this.guns[i]
    const visible = Math.ceil((n / PAINT_WEAPONS[i].mag) * balls.length)
    balls.forEach((b, k) => (b.visible = k < visible))
  }

  /** Lanza una bola hacia un punto de pantalla (ndc) a `dist` metros. Devuelve lo que tarda (ms). */
  shoot(camera: PerspectiveCamera, ndcX: number, ndcY: number, dist: number, big = false): number {
    this.kick = 1
    this.power = big ? 1.5 : 1
    this.slosh = 1
    this.root.matrix.copy(camera.matrix)
    this.root.updateMatrixWorld(true)
    const gun = this.guns[this.weapon]
    const from = gun.root.localToWorld(gun.muzzle.clone())
    gun.root.add(this.puff)
    this.puff.position.copy(gun.muzzle)
    this.puffT = 0
    const dir = new Vector3(ndcX, ndcY, 0.5).unproject(camera)
    const eye = new Vector3().setFromMatrixPosition(camera.matrixWorld)
    const to = eye.clone().addScaledVector(dir.sub(eye).normalize(), dist)
    const dur = Math.max(0.08, Math.min(0.26, dist / 24))
    const mesh = this.pool.pop() ?? this.makeBall()
    mesh.scale.setScalar(big ? 0.055 : 0.02)
    mesh.position.copy(from)
    mesh.lookAt(from.clone().multiplyScalar(2).sub(to))
    this.root.parent?.add(mesh)
    this.balls.push({ mesh, from, to, t: 0, dur, arc: Math.min(0.12, dist * 0.018) })
    return dur * 1000
  }

  private makeBall(): Group {
    const g = new Group()
    const tail = new Mesh(this.tailGeo, this.tailMat)
    tail.scale.set(1, 1, 9)
    // La cola apunta hacia atrás del movimiento.
    tail.rotation.y = Math.PI
    g.add(new Mesh(this.ballGeo, this.mats.paint), tail)
    return g
  }

  update(dt: number, camera: PerspectiveCamera, sway: { x: number; y: number }, hidden: boolean): void {
    this.root.matrix.copy(camera.matrix)
    this.root.matrixWorldNeedsUpdate = true
    this.root.visible = !hidden
    this.bob += dt
    const [back, up, time] = KICK[this.weapon]
    this.kick = Math.max(0, this.kick - dt / time)
    if (this.swap < 1) {
      this.swap = Math.min(1, this.swap + dt * 4.5)
      if (this.swap >= 0.5) this.guns.forEach((g, i) => (g.root.visible = i === this.weapon))
    }
    // La mano sigue a la vista con un poco de atraso.
    const f = 1 - Math.exp(-dt * 9)
    this.sway.x += (Math.max(-1, Math.min(1, sway.x)) - this.sway.x) * f
    this.sway.y += (Math.max(-1, Math.min(1, sway.y)) - this.sway.y) * f

    // Mismo tamaño y lugar en pantalla con cualquier lente y en cualquier orientación.
    const z = 0.42
    const halfH = Math.tan((camera.fov * Math.PI) / 360) * z
    const halfW = halfH * camera.aspect
    const s = halfH / 0.233
    this.holder.scale.setScalar(s * 0.94)
    const dip = this.swap < 1 ? Math.sin(this.swap * Math.PI) : 0
    const rl = this.reload > 0 ? Math.min(1, this.reload) : 0
    const tilt = rl > 0 ? smooth(Math.min(1, rl * 5)) * smooth(Math.min(1, (1 - rl) * 5)) : 0
    // Golpe seco al principio y vuelta suave.
    const k = this.kick > 0 ? Math.pow(this.kick, 1.6) * this.power : 0
    const h = this.holder
    h.position.set(
      Math.min(halfW * 0.4, 0.14 * s) - this.sway.x * 0.03 * s + Math.sin(this.bob * 1.3) * 0.0014 * s,
      -halfH * 0.38 - dip * 0.2 * s - tilt * 0.012 * s + this.sway.y * 0.025 * s + Math.sin(this.bob * 2.1) * 0.0018 * s + k * 0.006 * s,
      -z + k * back * s,
    )
    // Apunta al centro de la pantalla, unos metros adelante.
    const yaw = Math.atan2(h.position.x, 1.5)
    const pitch = Math.atan2(-h.position.y, 1.9)
    h.rotation.set(pitch + k * up - dip * 0.8 + tilt * 0.28, yaw + this.sway.x * 0.12 + tilt * 0.35, tilt * 0.55 + this.sway.x * 0.1, 'YXZ')

    const gun = this.guns[this.weapon]
    // La escopeta bombea después del tiro; las otras devuelven la corredera enseguida.
    const pump = this.weapon === 2 ? Math.sin(Math.min(1, (1 - this.kick) * 1.15) * Math.PI) * (this.kick > 0 ? 1 : 0) : this.kick
    gun.slide.position.z = pump * gun.slideTravel
    // Recarga: la tolva salta, gira y vuelve llena.
    const open = rl > 0 ? smooth(clamp01((rl - 0.12) / 0.2)) * (1 - smooth(clamp01((rl - 0.68) / 0.2))) : 0
    gun.hopper.userData.y ??= gun.hopper.position.y
    gun.hopper.position.y = (gun.hopper.userData.y as number) + open * 0.05
    gun.hopper.rotation.set(open * -0.5, rl > 0 ? smooth(clamp01((rl - 0.2) / 0.5)) * Math.PI * 2 : 0, 0)
    // Las bolitas saltan adentro con cada tiro.
    this.slosh = Math.max(0, this.slosh - dt * 5)
    gun.balls.forEach((b, i) => {
      b.userData.y ??= b.position.y
      b.position.y = (b.userData.y as number) + this.slosh * Math.abs(Math.sin(this.bob * 40 + i * 1.7)) * 0.0022
      if (rl > 0.35) b.visible = i < ((rl - 0.35) / 0.35) * gun.balls.length
    })
    if (rl > 0.35) this.shown[this.weapon] = -1

    this.puffT = Math.min(1, this.puffT + dt * 8)
    this.puff.visible = this.puffT < 1
    this.puff.scale.setScalar(0.008 + this.puffT * 0.034 * this.power)
    this.puffMat.opacity = (1 - this.puffT) * 0.9

    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i]
      b.t += dt
      const t = b.t / b.dur
      if (t >= 1) {
        b.mesh.removeFromParent()
        this.pool.push(b.mesh)
        this.balls.splice(i, 1)
        continue
      }
      b.mesh.position.lerpVectors(b.from, b.to, t)
      b.mesh.position.y += Math.sin(t * Math.PI) * b.arc
    }
  }

  dispose(): void {
    for (const b of this.balls) b.mesh.removeFromParent()
    this.root.removeFromParent()
    this.root.traverse((o) => (o as Mesh).geometry?.dispose())
    this.puff.geometry.dispose()
    this.ballGeo.dispose()
    this.tailGeo.dispose()
    for (const m of [...(Object.values(this.mats) as Material[]), this.tailMat, this.puffMat]) m.dispose()
  }
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v))
const smooth = (t: number) => t * t * (3 - 2 * t)
