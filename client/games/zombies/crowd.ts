// Multitud de zombies: el modelo animado de Quaternius (CC0) con su animación horneada en una
// textura (engine/vat.ts). Cada tipo tiene su ropa, piel, ojos que brillan y proporciones; la GPU
// dibuja todos los zombies de un tipo en una sola llamada, cada uno en su cuadro de animación,
// con mezcla suave al cambiar de clip. Las muertes son físicas: caen hacia atrás por el impacto
// o salen despedidos por las explosiones.

import {
  BufferAttribute,
  Color,
  DynamicDrawUsage,
  Euler,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
  type BufferGeometry,
  type MeshDepthMaterial,
} from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { ZA, ZDEFS, ZF, Z_TYPES, type ZType } from '../../../shared/zombies'
import { loadGLTF } from '../../engine/assets'
import { bakeVat, vatDepthMaterial, vatMaterial, type VatClip, type VatData } from '../../engine/vat'

export interface ZState {
  id: number
  type: ZType
  x: number
  z: number
  rot: number
  hp: number
  flags: number
  anim: number
}

/** Vista de un zombie: lo que se dibuja (interpolado y suavizado). */
export interface ZView {
  id: number
  type: ZType
  x: number
  z: number
  rot: number
  hp: number
  flags: number
  anim: number
  /** Clip actual y anterior (para la mezcla), con su tiempo en cuadros. */
  clip: string
  time: number
  prevClip: string
  prevTime: number
  blend: number
  speed: number
  lastX: number
  lastZ: number
  flash: number
  bornAt: number
  /** Muerte: segundos desde que murió (−1 = vivo). */
  dying: number
  /** Llegó al centro y se hunde. */
  sinking: number
  /** Escala extra (jefes). */
  scale: number
  seed: number
  frozenShown: number
  burnShown: number
  /** Retroceso visual por impacto (m) y su dirección. */
  push: number
  pushX: number
  pushZ: number
  /** Muerte: dirección de caída y vuelo por explosión. */
  fallYaw: number
  fling: boolean
  vx: number
  vy: number
  vz: number
  py: number
  spinX: number
  spinZ: number
  rx: number
  rz: number
  lastHp: number
}

interface Look {
  skin: string
  shirt: string
  pants: string
  shoes: string
  eyes: string
  /** Proporciones (ancho, alto, fondo) sobre la altura del tipo. */
  prop: [number, number, number]
  /** Partes que brillan además de los ojos: piel o ropa, en qué proporción y de qué color. */
  glow?: { on: 'skin' | 'shirt'; amount: number; color: string }
  /** Manchas de sangre en la ropa. */
  blood: number
}

const LOOK: Record<ZType, Look> = {
  walker: { skin: '#93a77c', shirt: '#4d6280', pants: '#3b3f4b', shoes: '#2a2420', eyes: '#ffe46b', prop: [1, 1, 1], blood: 0.16 },
  runner: { skin: '#c2c2a6', shirt: '#b8392a', pants: '#2a3142', shoes: '#e8e4dc', eyes: '#ff4a2a', prop: [0.92, 1, 0.92], blood: 0.12 },
  brute: { skin: '#62804c', shirt: '#d9731c', pants: '#3e3a33', shoes: '#2b2622', eyes: '#ffa02a', prop: [1.32, 1, 1.28], blood: 0.1 },
  bloater: { skin: '#a9c45a', shirt: '#d9d2b8', pants: '#4b4a3a', shoes: '#2b2622', eyes: '#b6ff4a', prop: [1.5, 0.94, 1.5], glow: { on: 'shirt', amount: 0.28, color: '#8aff3a' }, blood: 0.05 },
  mutant: { skin: '#8d6aae', shirt: '#3b2a4c', pants: '#2b2239', shoes: '#1d1826', eyes: '#ff5af0', prop: [1.06, 1.04, 1.06], glow: { on: 'skin', amount: 0.22, color: '#d65aff' }, blood: 0.08 },
  larva: { skin: '#c9737e', shirt: '#7c3b4c', pants: '#5c2b3b', shoes: '#3a1f28', eyes: '#ff3a3a', prop: [1, 1, 1], blood: 0.2 },
  boss: { skin: '#7c3a2a', shirt: '#2b2420', pants: '#201b18', shoes: '#151210', eyes: '#ffd23a', prop: [1.24, 1, 1.2], glow: { on: 'skin', amount: 0.16, color: '#ff6a1a' }, blood: 0.18 },
}

/** Tamaño en que se dibuja la cría (gatea: con la altura de un zombie de pie quedaría enorme). */
const LARVA_STAND = 0.05

/** Cuántos zombies de cada tipo puede haber a la vez en pantalla. */
const CAP: Record<ZType, number> = { walker: 140, runner: 90, brute: 30, bloater: 30, mutant: 30, larva: 90, boss: 4 }

/** Avance del clip en alturas por segundo a velocidad 1 (para que los pies no patinen). */
const STRIDE: Record<string, number> = { Walk: 0.36, Run: 1.5, Crawl: 0.5 }

const FPS = 15
const TAU = Math.PI * 2
const tmpM = new Matrix4()
const q = new Quaternion()
const e = new Euler()
const v = new Vector3()
const s = new Vector3()
const col = new Color()
const WHITE = new Color('#ffffff')

function hash(i: number, k: number): number {
  let h = (i * 374761393 + k * 668265263) >>> 0
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

type Part = 'skin' | 'shirt' | 'pants' | 'shoes' | 'eyes'
function partOf(bone: string): Part {
  if (/Head|Neck|Hand|ForeArm/.test(bone)) return 'skin'
  if (/Foot|Toe/.test(bone)) return 'shoes'
  if (/Hips|UpLeg|^(Left|Right)Leg$/.test(bone)) return 'pants'
  return 'shirt'
}

/** Dos ojos (pequeñas pirámides) adelante de la cabeza, en el espacio normalizado. */
function eyeTris(): number[] {
  const out: number[] = []
  for (const sx of [-1, 1]) {
    const cx = sx * 0.032
    const cy = 0.035
    const cz = 0.075
    const r = 0.016
    const p = [
      [cx - r, cy, cz],
      [cx + r, cy, cz],
      [cx, cy + r * 0.9, cz],
      [cx, cy - r * 0.5, cz],
      [cx, cy + r * 0.2, cz + r * 0.8],
    ]
    const tri = (a: number, b: number, c: number) => out.push(...p[a], ...p[b], ...p[c])
    tri(0, 4, 2)
    tri(2, 4, 1)
    tri(1, 4, 3)
    tri(3, 4, 0)
  }
  return out
}

/** Ángulo equivalente en (−π, π]. */
function wrapAngle(a: number): number {
  return a - TAU * Math.round(a / TAU)
}

interface TypeMesh {
  mesh: InstancedMesh
  clipA: InstancedBufferAttribute
  clipB: InstancedBufferAttribute
  zfx: InstancedBufferAttribute
  n: number
}

export class Crowd {
  readonly root = new Group()
  readonly views = new Map<number, ZView>()
  private vat: VatData | null = null
  private meshes = new Map<ZType, TypeMesh>()
  private mats: MeshStandardMaterial[] = []
  private depth: MeshDepthMaterial | null = null
  private geos: BufferGeometry[] = []
  private disposed = false
  /** Se resuelve cuando el modelo está listo (false si falló). */
  readonly ready: Promise<boolean>

  constructor() {
    this.root.name = 'crowd'
    this.ready = this.load().then(
      () => true,
      (err) => {
        console.warn('[zombies] no se pudo preparar el modelo', err)
        return false
      },
    )
  }

  private async load(): Promise<void> {
    const gltf = await loadGLTF('models/zombie.glb')
    const scene = cloneSkinned(gltf.scene)
    const vat = await bakeVat(scene, gltf.animations, FPS, [{ bone: 'Head', tris: eyeTris() }])
    if (this.disposed) {
      vat.texture.dispose()
      vat.geometry.dispose()
      return
    }
    this.vat = vat
    this.depth = vatDepthMaterial(vat.texture)
    const parts: Part[] = Array.from(vat.bone, (b, i) => (i >= vat.extraFrom ? 'eyes' : partOf(vat.boneNames[b] ?? '')))
    for (const type of Z_TYPES) {
      const look = LOOK[type]
      const geo = vat.geometry.clone()
      const V = parts.length
      const colors = new Float32Array(V * 3)
      const glow = new Float32Array(V)
      const base: Record<Part, Color> = {
        skin: new Color(look.skin),
        shirt: new Color(look.shirt),
        pants: new Color(look.pants),
        shoes: new Color(look.shoes),
        eyes: new Color(look.eyes),
      }
      const blood = new Color('#5a0d08')
      const glowC = look.glow ? new Color(look.glow.color) : null
      for (let i = 0; i < V; i++) {
        const p = parts[i]
        col.copy(base[p])
        if (p === 'eyes') glow[i] = 1
        else {
          // Variación por vértice (suciedad) y manchas de sangre en la ropa.
          col.multiplyScalar(0.86 + hash(i, 1) * 0.26)
          if ((p === 'shirt' || p === 'pants') && hash(i, 2) < look.blood) col.lerp(blood, 0.75)
          if (glowC && look.glow!.on === p && hash(i, 3) < look.glow!.amount) {
            col.copy(glowC)
            glow[i] = 0.55
          }
        }
        colors.set([col.r, col.g, col.b], i * 3)
      }
      geo.setAttribute('color', new BufferAttribute(colors, 3))
      geo.setAttribute('glow', new BufferAttribute(glow, 1))
      const cap = CAP[type]
      const clipA = new InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(DynamicDrawUsage)
      const clipB = new InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(DynamicDrawUsage)
      const zfx = new InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(DynamicDrawUsage)
      geo.setAttribute('clipA', clipA)
      geo.setAttribute('clipB', clipB)
      geo.setAttribute('zfx', zfx)
      const mat = vatMaterial(
        new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: type === 'bloater' ? 0.45 : 0.82, metalness: 0 }),
        vat.texture,
      )
      const mesh = new InstancedMesh(geo, mat, cap)
      mesh.instanceMatrix.setUsage(DynamicDrawUsage)
      mesh.setColorAt(0, WHITE)
      mesh.castShadow = true
      mesh.receiveShadow = false
      mesh.customDepthMaterial = this.depth
      mesh.frustumCulled = false
      mesh.count = 0
      mesh.name = `zombies-${type}`
      this.root.add(mesh)
      this.meshes.set(type, { mesh, clipA, clipB, zfx, n: 0 })
      this.mats.push(mat)
      this.geos.push(geo)
    }
  }

  /** Actualiza el estado objetivo desde la instantánea interpolada. */
  sync(states: ZState[], now: number): void {
    const seen = new Set<number>()
    for (const st of states) {
      seen.add(st.id)
      let zv = this.views.get(st.id)
      if (!zv) {
        const seed = (st.id * 2654435761) >>> 0
        zv = {
          ...st,
          clip: '',
          time: (seed % 1000) / 10,
          prevClip: '',
          prevTime: 0,
          blend: 0,
          speed: 0,
          lastX: st.x,
          lastZ: st.z,
          flash: 0,
          bornAt: st.flags & ZF.spawned ? now : now - 10,
          dying: -1,
          sinking: -1,
          scale: 1,
          seed,
          frozenShown: 0,
          burnShown: 0,
          push: 0,
          pushX: 0,
          pushZ: 0,
          fallYaw: 0,
          fling: false,
          vx: 0,
          vy: 0,
          vz: 0,
          py: 0,
          spinX: 0,
          spinZ: 0,
          rx: 0,
          rz: 0,
          lastHp: st.hp,
        }
        this.views.set(st.id, zv)
      }
      if (zv.dying >= 0 || zv.sinking >= 0) continue
      zv.x = st.x
      zv.z = st.z
      zv.rot = st.rot
      if (st.hp < zv.lastHp) zv.flash = 1
      zv.lastHp = st.hp
      zv.hp = st.hp
      zv.flags = st.flags
      zv.anim = st.anim
    }
    // Los que ya no están: si no murieron por un evento, llegaron al centro (se hunden).
    for (const zv of this.views.values()) {
      if (!seen.has(zv.id) && zv.dying < 0 && zv.sinking < 0) zv.sinking = 0
    }
  }

  /** Impacto que no mata: destello y un empujón visual en la dirección del disparo. */
  hit(id: number, dx: number, dz: number, force = 1): void {
    const zv = this.views.get(id)
    if (!zv || zv.dying >= 0) return
    const l = Math.hypot(dx, dz) || 1
    zv.flash = 1
    zv.pushX = dx / l
    zv.pushZ = dz / l
    zv.push = Math.min(0.01, zv.push + 0.0035 * force * (zv.type === 'boss' || zv.type === 'brute' ? 0.4 : 1))
  }

  /**
   * Muerte. (dx, dz): dirección del golpe (desde quien lo mató hacia el zombie).
   * `blast` > 0: lo mató una explosión y sale despedido con esa fuerza.
   */
  kill(id: number, dx = 0, dz = 0, blast = 0): ZView | undefined {
    const zv = this.views.get(id)
    if (!zv || zv.dying >= 0) return zv
    const l = Math.hypot(dx, dz)
    const ux = l > 1e-6 ? dx / l : -Math.sin(zv.rot)
    const uz = l > 1e-6 ? dz / l : -Math.cos(zv.rot)
    zv.dying = 0
    zv.flash = 1
    // Mira hacia el golpe y cae de espaldas, alejándose.
    zv.fallYaw = Math.atan2(-ux, -uz)
    zv.pushX = ux
    zv.pushZ = uz
    const big = zv.type === 'boss' || zv.type === 'brute'
    if (blast > 0 && zv.type !== 'boss') {
      const f = Math.min(1.6, blast) * (big ? 0.55 : 1)
      zv.fling = true
      zv.vx = ux * 0.3 * f
      zv.vz = uz * 0.3 * f
      zv.vy = (0.5 + hash(zv.id, 9) * 0.25) * f
      zv.spinX = -(7 + hash(zv.id, 7) * 6) * f
      zv.spinZ = (hash(zv.id, 8) - 0.5) * 10 * f
    }
    return zv
  }

  update(dt: number, t: number): void {
    const vat = this.vat
    for (const m of this.meshes.values()) m.n = 0
    for (const zv of [...this.views.values()]) {
      if (zv.dying >= 0) zv.dying += dt
      if (zv.sinking >= 0) zv.sinking += dt
      if (zv.dying > 2.6 || zv.sinking > 0.7) {
        this.views.delete(zv.id)
        continue
      }
      if (vat) this.pose(zv, vat, dt, t)
    }
    for (const m of this.meshes.values()) {
      m.mesh.count = m.n
      m.mesh.instanceMatrix.needsUpdate = true
      if (m.mesh.instanceColor) m.mesh.instanceColor.needsUpdate = true
      m.clipA.needsUpdate = true
      m.clipB.needsUpdate = true
      m.zfx.needsUpdate = true
    }
  }

  private clipFor(zv: ZView): { name: string; rate: number } {
    const stunned = (zv.flags & ZF.stunned) !== 0
    const enraged = (zv.flags & ZF.enraged) !== 0
    const H = this.heightOf(zv)
    const moveRate = (name: string, min: number, max: number) => Math.min(max, Math.max(min, zv.speed / (H * (STRIDE[name] ?? 1))))
    if (zv.type === 'larva') return { name: 'Crawl', rate: moveRate('Crawl', 0.6, 3) }
    if (stunned) return { name: 'Idle', rate: 0.35 }
    switch (zv.anim) {
      case ZA.run:
      case ZA.charge:
        return { name: 'Run', rate: moveRate('Run', 0.7, 2.2) }
      case ZA.attack:
        return { name: zv.type === 'runner' ? 'Bite' : 'Attack', rate: 1.3 }
      case ZA.roar:
        return { name: 'Bite', rate: 0.8 }
      case ZA.slam:
        return { name: 'Attack', rate: 1.6 }
      case ZA.idle:
      case ZA.emerge:
        return { name: 'Idle', rate: 1 }
      default:
        return { name: 'Walk', rate: moveRate('Walk', 0.5, 2.6) * (enraged ? 1.15 : 1) }
    }
  }

  private heightOf(zv: ZView): number {
    if (zv.type === 'larva') return LARVA_STAND * zv.scale
    return ZDEFS[zv.type].height * zv.scale
  }

  private pose(zv: ZView, vat: VatData, dt: number, t: number): void {
    const tm = this.meshes.get(zv.type)
    if (!tm || tm.n >= CAP[zv.type]) return
    const i = tm.n++
    const look = LOOK[zv.type]
    const H = this.heightOf(zv)
    const frozen = (zv.flags & ZF.frozen) !== 0
    const burning = (zv.flags & ZF.burning) !== 0
    const enraged = (zv.flags & ZF.enraged) !== 0
    zv.frozenShown += ((frozen ? 1 : 0) - zv.frozenShown) * Math.min(1, dt * 8)
    zv.burnShown += ((burning ? 1 : 0) - zv.burnShown) * Math.min(1, dt * 8)
    zv.flash = Math.max(0, zv.flash - dt * 6)

    // Velocidad real (para sincronizar los pasos con el avance).
    const alive = zv.dying < 0 && zv.sinking < 0
    if (alive) {
      const moved = Math.hypot(zv.x - zv.lastX, zv.z - zv.lastZ) / Math.max(dt, 1e-3)
      zv.speed += (Math.min(moved, 0.3) - zv.speed) * Math.min(1, dt * 6)
      zv.push = Math.max(0, zv.push - dt * 0.04)
    }
    zv.lastX = zv.x
    zv.lastZ = zv.z

    // Clip y mezcla.
    if (alive) {
      const want = this.clipFor(zv)
      if (want.name !== zv.clip) {
        if (zv.clip) {
          zv.prevClip = zv.clip
          zv.prevTime = zv.time
          zv.blend = 1
          zv.time = 0
        }
        zv.clip = want.name
      }
      const c = vat.clips.get(zv.clip)
      if (c) zv.time += dt * (c.frames / c.duration) * want.rate * (frozen ? 0.25 : 1)
      const pc = vat.clips.get(zv.prevClip)
      if (pc) zv.prevTime += dt * (pc.frames / pc.duration)
    }
    zv.blend = Math.max(0, zv.blend - dt * 5)
    const cur = vat.clips.get(zv.clip) ?? (vat.clips.get('Idle') as VatClip)
    const prev = vat.clips.get(zv.prevClip) ?? cur
    tm.clipA.setXYZW(i, cur.row, cur.frames, zv.time % cur.frames, 0)
    tm.clipB.setXYZW(i, prev.row, prev.frames, zv.prevTime % prev.frames, zv.blend)

    // Aparición: sale del piso.
    const age = t - zv.bornAt
    const rise = Math.min(1, Math.max(0, age / 0.65))
    const riseEase = 1 - (1 - rise) * (1 - rise)
    let y = -H * 0.9 * (1 - riseEase)
    let yaw = zv.rot
    let rx = 0
    let rz = 0
    // Retroceso visual por impacto.
    let x = zv.x + zv.pushX * zv.push
    let z = zv.z + zv.pushZ * zv.push
    let sq = 1
    let dim = 1

    if (zv.dying >= 0) {
      const d = zv.dying
      yaw = zv.fallYaw
      if (zv.fling) {
        // Vuelo con giro hasta tocar el piso; después queda tendido boca arriba.
        if (zv.vy !== 0 || zv.py > 0) {
          zv.vy -= 1.9 * dt
          zv.py += zv.vy * dt
          zv.x += zv.vx * dt
          zv.z += zv.vz * dt
          zv.rx += zv.spinX * dt
          zv.rz += zv.spinZ * dt
          if (zv.py <= 0 && zv.vy < 0) {
            zv.py = 0
            zv.vy = zv.vy < -0.25 ? -zv.vy * 0.25 : 0
            zv.vx *= 0.4
            zv.vz *= 0.4
            zv.spinX *= 0.3
            zv.spinZ *= 0.3
          }
        } else {
          zv.rx = wrapAngle(zv.rx)
          zv.rx += (-Math.PI / 2 - zv.rx) * Math.min(1, dt * 8)
          zv.rz = wrapAngle(zv.rz)
          zv.rz += -zv.rz * Math.min(1, dt * 8)
        }
        x = zv.x
        z = zv.z
        y = zv.py
        rx = zv.rx
        rz = zv.rz
      } else {
        // Cae de espaldas con un rebote y se desliza un poco hacia atrás.
        const k = Math.min(1, d / 0.38)
        const bounce = d > 0.38 && d < 0.6 ? Math.sin(((d - 0.38) / 0.22) * Math.PI) * 0.12 : 0
        rx = -(k * k * 1.5 - bounce)
        const slide = H * 0.45 * (1 - Math.pow(1 - Math.min(1, d / 0.35), 2))
        x = zv.x + zv.pushX * (zv.push + slide)
        z = zv.z + zv.pushZ * (zv.push + slide)
        y = 0
      }
      // Se queda un rato y se hunde en el piso.
      if (d > 1.7) y -= (d - 1.7) * (d - 1.7) * 0.25 * (zv.type === 'boss' ? 0.4 : 1)
      dim = Math.max(0.35, 1 - Math.max(0, d - 0.4) * 0.6)
    }
    if (zv.sinking >= 0) {
      const k = zv.sinking
      y = -k * k * H * 2.2
      yaw = zv.rot + k * 10
      sq = Math.max(0.1, 1 - k * 1.2)
    }

    // Matriz: posición, giro y proporciones del tipo. Al caer, el pivote está en los pies.
    e.set(rx, yaw, rz, 'YXZ')
    q.setFromEuler(e)
    const [px, py, pz] = look.prop
    s.set(H * px * sq, H * py, H * pz * sq)
    tmpM.compose(v.set(x, y, z), q, s)
    tm.mesh.setMatrixAt(i, tmpM)

    // Variación de color por zombie y oscurecer al morir.
    const tone = (0.88 + hash(zv.id, 4) * 0.24) * dim
    col.setRGB(tone, tone * (0.95 + hash(zv.id, 5) * 0.1), tone)
    tm.mesh.setColorAt(i, col)
    const pulse = enraged ? 0.6 + Math.sin(t * 10 + zv.seed) * 0.4 : zv.type === 'boss' ? 0.3 : 0
    tm.zfx.setXYZW(i, zv.flash, zv.frozenShown, zv.burnShown * (0.7 + 0.3 * Math.sin(t * 30 + zv.seed)), zv.dying >= 0 ? -0.7 : pulse)
  }

  /** Busca el zombie bajo un rayo (radio generoso para tocar con el dedo). */
  pick(o: Vector3, d: Vector3, slack = 1.8): ZView | null {
    let best: ZView | null = null
    let bestT = Infinity
    for (const zv of this.views.values()) {
      if (zv.dying >= 0 || zv.sinking >= 0) continue
      const def = ZDEFS[zv.type]
      const H = def.height * zv.scale
      const R = Math.max(def.radius * zv.scale * slack, 0.014)
      // Rayo contra cápsula vertical aproximada: punto más cercano al eje del zombie.
      for (let k = 0; k <= 4; k++) {
        const cy = (H * k) / 4
        const tx = zv.x - o.x
        const ty = cy - o.y
        const tz = zv.z - o.z
        const tt = tx * d.x + ty * d.y + tz * d.z
        if (tt <= 0) continue
        const px = o.x + d.x * tt - zv.x
        const py = o.y + d.y * tt - cy
        const pz = o.z + d.z * tt - zv.z
        if (px * px + py * py + pz * pz < R * R && tt < bestT) {
          bestT = tt
          best = zv
        }
      }
    }
    return best
  }

  dispose(): void {
    this.disposed = true
    for (const m of this.meshes.values()) m.mesh.dispose()
    for (const g of this.geos) g.dispose()
    for (const m of this.mats) m.dispose()
    this.depth?.dispose()
    this.vat?.texture.dispose()
    this.vat?.geometry.dispose()
  }
}

export function typeIndex(t: ZType): number {
  return Z_TYPES.indexOf(t)
}
