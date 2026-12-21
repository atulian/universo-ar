// Multitud de zombies: un rig procedural por zombie dibujado con mallas instanciadas
// (pocas llamadas de dibujo aunque haya cien zombies). Cada tipo tiene proporciones, colores y
// forma de moverse propias; las animaciones se mezclan con suavidad entre estados.

import {
  BoxGeometry,
  BufferGeometry,
  Color,
  ConeGeometry,
  DynamicDrawUsage,
  Euler,
  Group,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
  type Material,
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { ZA, ZDEFS, ZF, Z_TYPES, type ZType } from '../../../shared/zombies'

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
  /** Ciclo de caminata (rad). */
  phase: number
  /** Pesos de mezcla de cada pose. */
  w: Record<Pose, number>
  speed: number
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
  knock: number
  lastHp: number
}

type Pose = 'walk' | 'run' | 'attack' | 'idle' | 'roar' | 'slam' | 'stun'
const POSES: Pose[] = ['walk', 'run', 'attack', 'idle', 'roar', 'slam', 'stun']

interface Look {
  skin: Color[]
  shirt: Color[]
  pants: Color[]
  eyes: Color
  /** Ancho de torso, grosor de brazos y piernas, inclinación, altura de cadera. */
  wide: number
  limb: number
  lean: number
  hip: number
  head: number
}

const C = (h: string) => new Color(h)
const LOOK: Record<ZType, Look> = {
  walker: {
    skin: [C('#7f9a6a'), C('#8aa27a'), C('#6f8a62'), C('#9aa585')],
    shirt: [C('#5a6b7d'), C('#7d5a4a'), C('#8c8f63'), C('#4f4f5a'), C('#a07a5a'), C('#6d4f6d')],
    pants: [C('#2f3442'), C('#3f3a33'), C('#44503e')],
    eyes: C('#e9ff7a'),
    wide: 1,
    limb: 1,
    lean: 0.12,
    hip: 0.45,
    head: 1,
  },
  runner: {
    skin: [C('#a3a98a'), C('#8e9a78')],
    shirt: [C('#a83232'), C('#c2582b'), C('#7a2b49')],
    pants: [C('#22252e'), C('#353a44')],
    eyes: C('#ff4b3a'),
    wide: 0.82,
    limb: 0.85,
    lean: 0.38,
    hip: 0.47,
    head: 0.95,
  },
  brute: {
    skin: [C('#5f7356'), C('#566b4f')],
    shirt: [C('#3c3d3f'), C('#4a3b2e')],
    pants: [C('#232323'), C('#2e2a26')],
    eyes: C('#ffa53a'),
    wide: 1.55,
    limb: 1.6,
    lean: 0.2,
    hip: 0.42,
    head: 0.95,
  },
  bloater: {
    skin: [C('#8fae5c'), C('#9cb862')],
    shirt: [C('#6f7a4a'), C('#837a52')],
    pants: [C('#3e3a2c')],
    eyes: C('#b6ff3b'),
    wide: 1.35,
    limb: 1.15,
    lean: -0.05,
    hip: 0.4,
    head: 0.9,
  },
  mutant: {
    skin: [C('#7d5aa0'), C('#8a5fa8')],
    shirt: [C('#4b2d63'), C('#3a2650')],
    pants: [C('#211a2b')],
    eyes: C('#ff4bf0'),
    wide: 1.15,
    limb: 1.2,
    lean: 0.25,
    hip: 0.46,
    head: 1.05,
  },
  larva: {
    skin: [C('#a6d16a'), C('#8fbd57')],
    shirt: [C('#86b34f')],
    pants: [C('#6f9a3f')],
    eyes: C('#ff3b6b'),
    wide: 1,
    limb: 0,
    lean: 0,
    hip: 0.0,
    head: 1.3,
  },
  boss: {
    skin: [C('#5a4a3d')],
    shirt: [C('#3a2a22')],
    pants: [C('#1f1814')],
    eyes: C('#ff2a1a'),
    wide: 1.7,
    limb: 1.75,
    lean: 0.18,
    hip: 0.4,
    head: 0.85,
  },
}

/** Geometría con el pivote arriba (para brazos y piernas que giran desde el hombro o la cadera). */
function hanging(w: number, h: number, d: number): BufferGeometry {
  const g = new BoxGeometry(w, h, d)
  g.translate(0, -h / 2, 0)
  return g
}

function standing(geo: BufferGeometry, h: number): BufferGeometry {
  geo.translate(0, h / 2, 0)
  return geo
}

interface Part {
  mesh: InstancedMesh
  perZombie: number
}

const MAX = 220
const tmpM = new Matrix4()
const tmpM2 = new Matrix4()
const root = new Matrix4()
const torsoM = new Matrix4()
const headM = new Matrix4()
const q = new Quaternion()
const e = new Euler()
const v = new Vector3()
const s = new Vector3()
const ZERO = new Matrix4().makeScale(0, 0, 0)
const WHITE = new Color('#ffffff')
const ICE = new Color('#a8ecff')
const FIRE = new Color('#ff7a2a')
const tmpC = new Color()

function local(px: number, py: number, pz: number, rx: number, ry: number, rz: number, sx = 1, sy = 1, sz = 1): Matrix4 {
  e.set(rx, ry, rz, 'YXZ')
  q.setFromEuler(e)
  return tmpM.compose(v.set(px, py, pz), q, s.set(sx, sy, sz))
}

export class Crowd {
  readonly root = new Group()
  readonly views = new Map<number, ZView>()
  private parts: Record<string, Part> = {}
  private mats: Material[] = []
  private geos: BufferGeometry[] = []

  constructor() {
    this.root.name = 'crowd'
    const skinMat = new MeshStandardMaterial({ roughness: 0.85, metalness: 0 })
    const clothMat = new MeshStandardMaterial({ roughness: 0.95, metalness: 0 })
    const eyeMat = new MeshBasicMaterial({ toneMapped: false })
    const bellyMat = new MeshStandardMaterial({ roughness: 0.4, emissive: new Color('#3a6a10'), emissiveIntensity: 0.9 })
    const hornMat = new MeshStandardMaterial({ roughness: 0.5, metalness: 0.2, emissive: new Color('#4a0d05'), emissiveIntensity: 0.6 })
    this.mats.push(skinMat, clothMat, eyeMat, bellyMat, hornMat)

    const torso = standing(new RoundedBoxGeometry(0.3, 0.36, 0.18, 2, 0.04), 0.36)
    const head = standing(new RoundedBoxGeometry(0.2, 0.21, 0.2, 2, 0.05), 0.21)
    const leg = hanging(0.11, 0.45, 0.12)
    const arm = hanging(0.085, 0.4, 0.085)
    const eyes = mergeGeometries([new BoxGeometry(0.045, 0.03, 0.02).translate(-0.05, 0.12, 0.101), new BoxGeometry(0.045, 0.03, 0.02).translate(0.05, 0.12, 0.101)])!
    const belly = new SphereGeometry(0.2, 14, 10).scale(1, 0.9, 1).translate(0, 0.14, 0.07)
    const pads = mergeGeometries([new RoundedBoxGeometry(0.14, 0.08, 0.16, 1, 0.03).translate(-0.19, 0.35, 0), new RoundedBoxGeometry(0.14, 0.08, 0.16, 1, 0.03).translate(0.19, 0.35, 0)])!
    const spikes = mergeGeometries(
      [0, 1, 2, 3].map((k) => new ConeGeometry(0.035, 0.12, 6).rotateX(-0.9).translate((k % 2 ? 0.07 : -0.07), 0.12 + Math.floor(k / 2) * 0.13, -0.1)),
    )!
    const horns = mergeGeometries([
      new ConeGeometry(0.04, 0.16, 7).rotateZ(0.6).translate(-0.12, 0.24, 0),
      new ConeGeometry(0.04, 0.16, 7).rotateZ(-0.6).translate(0.12, 0.24, 0),
    ])!
    const mouth = new BoxGeometry(0.11, 0.03, 0.02).translate(0, 0.055, 0.101)
    this.geos.push(torso, head, leg, arm, eyes, belly, pads, spikes, horns, mouth)

    const mk = (name: string, geo: BufferGeometry, mat: Material, perZombie: number, cap = MAX, shadow = true) => {
      const mesh = new InstancedMesh(geo, mat, cap * perZombie)
      mesh.instanceMatrix.setUsage(DynamicDrawUsage)
      mesh.castShadow = shadow
      mesh.receiveShadow = false
      mesh.frustumCulled = false
      mesh.count = 0
      // Fuerza la creación del color por instancia.
      mesh.setColorAt(0, WHITE)
      this.parts[name] = { mesh, perZombie }
      this.root.add(mesh)
    }
    mk('torso', torso, clothMat, 1)
    mk('head', head, skinMat, 1)
    mk('leg', leg, clothMat, 2)
    mk('arm', arm, skinMat, 2)
    mk('eyes', eyes, eyeMat, 1, MAX, false)
    mk('belly', belly, bellyMat, 1, 40)
    mk('pads', pads, clothMat, 1, 40)
    mk('spikes', spikes, hornMat, 1, 40)
    mk('horns', horns, hornMat, 1, 4)
    mk('mouth', mouth, eyeMat, 1, 4, false)
  }

  /** Actualiza el estado objetivo desde la instantánea interpolada. */
  sync(states: ZState[], now: number): void {
    const seen = new Set<number>()
    for (const st of states) {
      seen.add(st.id)
      let zv = this.views.get(st.id)
      if (!zv) {
        zv = {
          ...st,
          phase: Math.random() * 6,
          w: { walk: 1, run: 0, attack: 0, idle: 0, roar: 0, slam: 0, stun: 0 },
          speed: 0,
          flash: 0,
          bornAt: st.flags & ZF.spawned ? now : now - 10,
          dying: -1,
          sinking: -1,
          scale: 1,
          seed: (st.id * 2654435761) >>> 0,
          frozenShown: 0,
          burnShown: 0,
          knock: 0,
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

  kill(id: number, knockX = 0, knockZ = 0): ZView | undefined {
    const zv = this.views.get(id)
    if (!zv || zv.dying >= 0) return zv
    zv.dying = 0
    zv.knock = Math.atan2(knockX, knockZ)
    zv.flash = 1
    return zv
  }

  update(dt: number, t: number): void {
    const counts: Record<string, number> = {}
    for (const k in this.parts) counts[k] = 0
    const put = (name: string, m: Matrix4, color?: Color) => {
      const p = this.parts[name]
      const i = counts[name]
      if (i >= p.mesh.instanceMatrix.count) return
      p.mesh.setMatrixAt(i, m)
      if (color) p.mesh.setColorAt(i, color)
      counts[name] = i + 1
    }

    for (const zv of [...this.views.values()]) {
      if (zv.dying >= 0) zv.dying += dt
      if (zv.sinking >= 0) zv.sinking += dt
      if (zv.dying > 1.4 || zv.sinking > 0.6) {
        this.views.delete(zv.id)
        continue
      }
      this.pose(zv, dt, t, put)
    }
    for (const k in this.parts) {
      const p = this.parts[k]
      p.mesh.count = counts[k]
      p.mesh.instanceMatrix.needsUpdate = true
      if (p.mesh.instanceColor) p.mesh.instanceColor.needsUpdate = true
    }
  }

  private pose(zv: ZView, dt: number, t: number, put: (name: string, m: Matrix4, c?: Color) => void): void {
    const def = ZDEFS[zv.type]
    const look = LOOK[zv.type]
    const H = def.height * zv.scale
    const frozen = (zv.flags & ZF.frozen) !== 0
    const burning = (zv.flags & ZF.burning) !== 0
    const stunned = (zv.flags & ZF.stunned) !== 0
    const enraged = (zv.flags & ZF.enraged) !== 0
    zv.frozenShown += ((frozen ? 1 : 0) - zv.frozenShown) * Math.min(1, dt * 8)
    zv.burnShown += ((burning ? 1 : 0) - zv.burnShown) * Math.min(1, dt * 8)
    zv.flash = Math.max(0, zv.flash - dt * 7)

    // Pose objetivo según la animación del servidor.
    const target: Record<Pose, number> = { walk: 0, run: 0, attack: 0, idle: 0, roar: 0, slam: 0, stun: 0 }
    if (stunned) target.stun = 1
    else if (zv.anim === ZA.run || zv.anim === ZA.charge) target.run = 1
    else if (zv.anim === ZA.attack) target.attack = 1
    else if (zv.anim === ZA.roar) target.roar = 1
    else if (zv.anim === ZA.slam) target.slam = 1
    else if (zv.anim === ZA.idle || zv.anim === ZA.emerge) target.idle = 1
    else target.walk = 1
    const blend = Math.min(1, dt * 10)
    for (const p of POSES) zv.w[p] += (target[p] - zv.w[p]) * blend

    // El ciclo de pasos avanza según la velocidad real (sin deslizarse) y se detiene congelado.
    const rate = (zv.w.run * 15 + zv.w.walk * 7 + zv.w.idle * 1.2 + zv.w.attack * 10 + zv.w.roar * 3 + zv.w.slam * 6) * (frozen ? 0.25 : 1)
    zv.phase += dt * rate * (zv.type === 'larva' ? 1.6 : 1) * (enraged ? 1.25 : 1)
    const ph = zv.phase
    const sn = Math.sin(ph)
    const r1 = ((zv.seed % 1000) / 1000) * 2 - 1
    const w = zv.w

    // Aparición: sale del piso.
    const age = t - zv.bornAt
    const rise = Math.min(1, Math.max(0, age / 0.65))
    const riseEase = 1 - (1 - rise) * (1 - rise)

    // Muerte: cae hacia atrás y se hunde. Infección: se hunde girando en el pozo.
    let fall = 0
    let sink = 0
    let spin = 0
    let squash = 1
    if (zv.dying >= 0) {
      const k = Math.min(1, zv.dying / 0.45)
      fall = -(k * k) * 1.45
      sink = Math.max(0, zv.dying - 0.8) * 0.06
    }
    if (zv.sinking >= 0) {
      sink = zv.sinking * zv.sinking * 0.25
      spin = zv.sinking * 9
      squash = Math.max(0.05, 1 - zv.sinking * 1.4)
    }
    const bob = Math.abs(sn) * 0.03 * (w.walk + w.run * 1.6)
    const y = -H * (1 - riseEase) - sink + bob * H
    e.set(fall, zv.rot + spin + (zv.dying >= 0 ? 0 : 0), 0, 'YXZ')
    q.setFromEuler(e)
    root.compose(v.set(zv.x, y, zv.z), q, s.set(H * squash, H, H * squash))

    // Colores: tinte por hielo, fuego y destello de impacto.
    const pick = (arr: Color[], k: number) => arr[(zv.seed >>> k) % arr.length]
    const tint = (base: Color) => {
      tmpC.copy(base)
      if (zv.frozenShown > 0.01) tmpC.lerp(ICE, 0.65 * zv.frozenShown)
      if (zv.burnShown > 0.01) tmpC.lerp(FIRE, 0.4 * zv.burnShown * (0.7 + 0.3 * Math.sin(t * 30 + zv.seed)))
      if (zv.flash > 0) tmpC.lerp(WHITE, zv.flash * 0.75)
      if (zv.dying > 0.5) tmpC.multiplyScalar(Math.max(0.25, 1 - (zv.dying - 0.5)))
      return tmpC
    }
    const skin = pick(look.skin, 3)
    const shirt = pick(look.shirt, 7)
    const pants = pick(look.pants, 11)

    if (zv.type === 'larva') {
      // Cría: cuerpo de gusano que repta (cabeza + torso horizontal ondulante).
      const wig = Math.sin(ph * 1.3) * 0.25
      torsoM.multiplyMatrices(root, local(0, 0.08, -0.05, Math.PI / 2 - 0.15, wig, 0, 1.1, 1.3, 1.4))
      put('torso', torsoM, tint(shirt))
      headM.multiplyMatrices(root, local(0, 0.04 + Math.abs(sn) * 0.05, 0.18, 0.1, -wig, 0, look.head, look.head, look.head))
      put('head', headM, tint(skin))
      put('eyes', headM, look.eyes)
      return
    }

    const lean = look.lean + w.run * 0.25 + w.attack * 0.2 - w.roar * 0.45 + w.slam * (Math.sin(ph) > 0 ? -0.3 : 0.45) + w.stun * 0.1
    const sway = sn * 0.08 * (w.walk + w.run) + w.stun * Math.sin(t * 9) * 0.15 + r1 * 0.06
    const hip = look.hip

    // Piernas.
    const legAmp = 0.5 * w.walk + 0.95 * w.run + 0.15 * w.attack + 0.2 * w.slam
    const legScale = look.limb
    for (const side of [-1, 1]) {
      const swing = side * sn * legAmp
      tmpM2.multiplyMatrices(root, local(side * 0.08 * look.wide, hip, 0, swing, 0, side * 0.04, legScale, hip / 0.45, legScale))
      put('leg', tmpM2, tint(pants))
    }

    // Torso (gira desde la cadera).
    torsoM.multiplyMatrices(root, local(0, hip, 0, lean, sn * 0.12 * w.walk, sway, look.wide, 1, look.wide * 0.95))
    put('torso', torsoM, tint(shirt))

    // Cabeza: inclinada, con sacudidas.
    const tilt = 0.25 * r1 + Math.sin(t * 2.3 + zv.seed) * 0.08 + w.stun * Math.sin(t * 13) * 0.3
    const nod = -w.roar * 0.55 + Math.sin(ph * 0.5) * 0.06 + w.attack * 0.2
    headM.multiplyMatrices(torsoM, local(0, 0.36, 0.01, nod, Math.sin(t * 1.7 + zv.seed) * 0.25 * w.idle, tilt, look.head / look.wide, look.head, look.head / (look.wide * 0.95)))
    put('head', headM, tint(skin))
    put('eyes', headM, enraged ? WHITE : look.eyes)

    // Brazos: hacia adelante (zombie), aleteando al correr, golpeando al atacar.
    for (const side of [-1, 1]) {
      const walkArm = -1.35 + Math.sin(ph * 0.5 + side) * 0.12
      const runArm = side * sn * 1.1 - 0.4
      const attackArm = -1.9 + Math.max(0, Math.sin(ph * 1.5 + (side > 0 ? 0 : 1.2))) * 1.6
      const roarArm = -0.4
      const slamArm = Math.sin(ph) > 0 ? -2.9 : -0.6
      const idleArm = -1.1 + Math.sin(t * 1.3 + side + zv.seed) * 0.1
      const stunArm = -0.2
      const rx =
        walkArm * w.walk + runArm * w.run + attackArm * w.attack + roarArm * w.roar + slamArm * w.slam + idleArm * w.idle + stunArm * w.stun
      const rz = side * (0.12 + w.roar * 1.1 + w.slam * 0.2)
      // Al aparecer, los brazos salen primero (como trepando del suelo).
      const emerge = 1 - riseEase
      tmpM2.multiplyMatrices(
        torsoM,
        local(side * 0.19, 0.33, 0, rx * (1 - emerge) - 2.8 * emerge, 0, rz, look.limb / look.wide, 1, look.limb / (look.wide * 0.95)),
      )
      put('arm', tmpM2, tint(zv.type === 'runner' ? shirt : skin))
    }

    // Extras por tipo.
    if (zv.type === 'bloater') {
      const pulse = 1 + Math.sin(t * 6 + zv.seed) * 0.06 + zv.flash * 0.15
      tmpM2.multiplyMatrices(torsoM, local(0, 0, 0, 0, 0, 0, pulse / look.wide, pulse, pulse / (look.wide * 0.95)))
      put('belly', tmpM2, tint(C('#9dd15a')))
    } else if (zv.type === 'brute') {
      put('pads', torsoM, tint(C('#5b5148')))
    } else if (zv.type === 'mutant') {
      const k = enraged ? 1.4 : 1
      tmpM2.multiplyMatrices(torsoM, local(0, 0, 0, 0, 0, 0, k, k, k))
      put('spikes', tmpM2, enraged ? C('#ff6af5') : C('#c07ad8'))
    } else if (zv.type === 'boss') {
      put('pads', torsoM, tint(C('#3b2f2a')))
      tmpM2.multiplyMatrices(torsoM, local(0, 0, 0, 0, 0, 0, 1.2, 1.2, 1.2))
      put('spikes', tmpM2, C('#8a2a1a'))
      put('horns', headM, C('#d8c8a8'))
      put('mouth', headM, enraged ? C('#ffcf3a') : C('#ff3a1a'))
    }
    void ZERO
  }

  /** Busca el zombie bajo un rayo (radio generoso para tocar con el dedo). */
  pick(o: Vector3, d: Vector3, slack = 1.8): ZView | null {
    let best: ZView | null = null
    let bestT = Infinity
    for (const zv of this.views.values()) {
      if (zv.dying >= 0 || zv.sinking >= 0) continue
      const def = ZDEFS[zv.type]
      const H = def.height * zv.scale
      const R = Math.max(def.radius * zv.scale * slack, 0.012)
      // Rayo contra cápsula vertical aproximada: punto más cercano al eje del zombie.
      for (let k = 0; k <= 4; k++) {
        const cy = (H * k) / 4
        const cx = zv.x
        const cz = zv.z
        const tx = cx - o.x
        const ty = cy - o.y
        const tz = cz - o.z
        const tt = tx * d.x + ty * d.y + tz * d.z
        if (tt <= 0) continue
        const px = o.x + d.x * tt - cx
        const py = o.y + d.y * tt - cy
        const pz = o.z + d.z * tt - cz
        if (px * px + py * py + pz * pz < R * R && tt < bestT) {
          bestT = tt
          best = zv
        }
      }
    }
    return best
  }

  dispose(): void {
    for (const p of Object.values(this.parts)) p.mesh.dispose()
    for (const g of this.geos) g.dispose()
    for (const m of this.mats) m.dispose()
  }
}

export function typeIndex(t: ZType): number {
  return Z_TYPES.indexOf(t)
}
