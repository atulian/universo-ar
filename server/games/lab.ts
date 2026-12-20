// Laboratorio AR: simulación autoritativa.
// - Objetos que cualquier jugador puede agarrar y arrastrar (con bloqueo de dueño).
// - Robot que camina hacia donde lo llevan.
// - Señales (ping) y disparos de energía con validación de impacto en el servidor.
// - Modo "Caza de orbes": ronda con tiempo, puntajes y récords.

import type { GameInput } from '../../shared/protocol'
import {
  COUNTDOWN_MS,
  LAB_OBJECTS,
  ORB_HIT_RADIUS,
  ORB_RADIUS,
  SHOT_COOLDOWN_MS,
  SHOT_RANGE,
  rayCylinder,
  raySphere,
  type LabAnim,
  type LabObjectDef,
  type LabSnapshot,
} from '../../shared/lab'
import { getCharacter } from '../../shared/characters'
import { num, unit3, vec3 } from '../../shared/validate'
import type { Vec3 } from '../../shared/types'
import type { GameContext, ServerGame, ServerGameFactory } from './types'

interface Obj {
  def: LabObjectDef
  x: number
  z: number
  r: number
  tx: number
  tz: number
  heldBy: string
  anim: LabAnim
  animUntil: number
}

interface Orb {
  id: number
  gold: boolean
  cx: number
  cz: number
  y: number
  born: number
  life: number
  /** Movimiento circular (solo dorados). */
  orbitR: number
  orbitW: number
  phase: number
}

const ROUND_MS = 60_000
const ORB_LIFE_MIN = 5500
const ORB_LIFE_MAX = 8500

class LabGame implements ServerGame {
  private objs: Obj[] = []
  private orbs: Orb[] = []
  private nextOrb = 1
  private scores = new Map<string, number>()
  private stats = new Map<string, { shots: number; hits: number; gold: number }>()
  private lastShot = new Map<string, number>()
  private startAt = 0
  private ended = false
  private readonly timed: boolean

  constructor(private ctx: GameContext) {
    this.timed = ctx.modeId === 'orbs'
  }

  start(): void {
    const now = this.ctx.now()
    this.objs = LAB_OBJECTS.map((def) => ({
      def,
      x: def.start[0],
      z: def.start[1],
      r: def.kind === 'robot' ? -Math.PI / 2 : 0,
      tx: def.start[0],
      tz: def.start[1],
      heldBy: '',
      anim: 'idle',
      animUntil: 0,
    }))
    this.clampAll()
    this.startAt = now + (this.timed ? COUNTDOWN_MS : 0)
    for (const p of this.ctx.players()) this.playerJoined(p.id)
    if (this.timed) this.ctx.emit({ k: 'countdown', ms: COUNTDOWN_MS })
  }

  playerJoined(id: string): void {
    if (!this.scores.has(id)) this.scores.set(id, 0)
    if (!this.stats.has(id)) this.stats.set(id, { shots: 0, hits: 0, gold: 0 })
  }

  playerLeft(id: string): void {
    for (const o of this.objs) if (o.heldBy === id) o.heldBy = ''
  }

  calibrationChanged(): void {
    this.clampAll()
  }

  private bounds(): [number, number] {
    const s = this.ctx.calibration().size
    return [s[0] / 2, s[1] / 2]
  }

  private clampAll(): void {
    for (const o of this.objs) {
      ;[o.x, o.z] = this.clampXZ(o.x, o.z, o.def.radius)
      ;[o.tx, o.tz] = this.clampXZ(o.tx, o.tz, o.def.radius)
    }
  }

  private clampXZ(x: number, z: number, r: number): [number, number] {
    const [hx, hz] = this.bounds()
    return [Math.max(-hx + r, Math.min(hx - r, x)), Math.max(-hz + r, Math.min(hz - r, z))]
  }

  input(pid: string, input: GameInput): void {
    if (this.ended) return
    switch (input.k) {
      case 'grab': {
        const o = this.objs.find((x) => x.def.id === input.id)
        if (o && (o.heldBy === '' || o.heldBy === pid)) {
          // Un jugador sostiene un solo objeto a la vez.
          for (const other of this.objs) if (other.heldBy === pid) other.heldBy = ''
          o.heldBy = pid
          this.ctx.emit({ k: 'grab', by: pid, id: o.def.id })
        }
        break
      }
      case 'drag': {
        const o = this.objs.find((x) => x.def.id === input.id)
        const x = num(input.x, -50, 50)
        const z = num(input.z, -50, 50)
        if (o && o.heldBy === pid && x !== null && z !== null) {
          ;[o.tx, o.tz] = this.clampXZ(x, z, o.def.radius)
        }
        break
      }
      case 'release': {
        const o = this.objs.find((x) => x.def.id === input.id)
        if (o && o.heldBy === pid) {
          o.heldBy = ''
          this.ctx.emit({ k: 'release', by: pid, id: o.def.id })
        }
        break
      }
      case 'ping': {
        const x = num(input.x, -50, 50)
        const z = num(input.z, -50, 50)
        if (x === null || z === null) return
        const [cx, cz] = this.clampXZ(x, z, 0)
        this.ctx.emit({ k: 'ping', by: pid, x: cx, z: cz })
        break
      }
      case 'shoot':
        this.shoot(pid, input.o, input.d)
        break
      default:
        break
    }
  }

  private shoot(pid: string, rawO: unknown, rawD: unknown): void {
    const now = this.ctx.now()
    if (now < this.startAt) return
    const last = this.lastShot.get(pid) ?? 0
    if (now - last < SHOT_COOLDOWN_MS) return
    const d = unit3(rawD)
    let o = vec3(rawO, 20)
    if (!d || !o) return
    // El origen tiene que estar cerca del teléfono real del jugador.
    const pose = this.ctx.pose(pid)
    if (pose && dist3(pose.p, o) > 0.5) o = pose.p
    this.lastShot.set(pid, now)
    const st = this.stats.get(pid)
    if (st) st.shots++

    // Compensación de latencia: los orbes dorados se evalúan donde los veía el jugador.
    const seenAt = now - this.ctx.ping(pid) / 2 - 100
    let bestT = SHOT_RANGE
    let hitOrb: Orb | null = null
    let hitObj: Obj | null = null
    for (const orb of this.orbs) {
      const c = this.orbPos(orb, orb.gold ? seenAt : now)
      const t = raySphere(o, d, c, ORB_HIT_RADIUS)
      if (t !== null && t < bestT) {
        bestT = t
        hitOrb = orb
      }
    }
    for (const obj of this.objs) {
      const t = rayCylinder(o, d, obj.x, obj.z, obj.def.radius, obj.def.height)
      if (t !== null && t < bestT) {
        bestT = t
        hitOrb = null
        hitObj = obj
      }
    }
    // Si no pega en nada, el rayo termina en la superficie (y = 0) o al alcance máximo.
    if (!hitOrb && !hitObj && d[1] < -1e-3) {
      const t = -o[1] / d[1]
      if (t > 0 && t < bestT) bestT = t
    }
    const p: Vec3 = [o[0] + d[0] * bestT, o[1] + d[1] * bestT, o[2] + d[2] * bestT]
    const color = this.colorOf(pid)

    if (hitOrb) {
      const points = hitOrb.gold ? 3 : 1
      if (this.timed) this.scores.set(pid, (this.scores.get(pid) ?? 0) + points)
      if (st) {
        st.hits++
        if (hitOrb.gold) st.gold++
      }
      this.orbs = this.orbs.filter((x) => x !== hitOrb)
      this.ctx.emit({ k: 'shot', by: pid, o, p, hit: 'orb', color })
      this.ctx.emit({ k: 'orb:hit', by: pid, id: hitOrb.id, gold: hitOrb.gold, p, points, color })
      return
    }
    if (hitObj) {
      this.ctx.emit({ k: 'shot', by: pid, o, p, hit: hitObj.def.id, color })
      if (hitObj.def.kind === 'robot') {
        const reactions: LabAnim[] = ['jump', 'wave', 'yes', 'dance']
        hitObj.anim = reactions[Math.floor(this.ctx.random() * reactions.length)]
        hitObj.animUntil = now + (hitObj.anim === 'dance' ? 2600 : 1300)
      }
      this.ctx.emit({ k: 'impact', by: pid, id: hitObj.def.id, p, color })
      return
    }
    this.ctx.emit({ k: 'shot', by: pid, o, p, hit: '', color })
  }

  private colorOf(pid: string): string {
    const pl = this.ctx.players().find((p) => p.id === pid)
    return pl ? getCharacter(pl.characterId).accent : '#ffffff'
  }

  private orbPos(orb: Orb, time: number): Vec3 {
    if (!orb.gold) return [orb.cx, orb.y, orb.cz]
    const a = orb.phase + ((time - orb.born) / 1000) * orb.orbitW
    return [orb.cx + Math.cos(a) * orb.orbitR, orb.y, orb.cz + Math.sin(a) * orb.orbitR]
  }

  tick(dt: number): void {
    if (this.ended) return
    const now = this.ctx.now()
    this.stepObjects(dt, now)
    if (this.timed && now >= this.startAt) this.stepOrbs(now)
    if (this.timed && now - this.startAt >= ROUND_MS) this.finish()
  }

  private stepObjects(dt: number, now: number): void {
    for (const o of this.objs) {
      const dx = o.tx - o.x
      const dz = o.tz - o.z
      const dist = Math.hypot(dx, dz)
      const isRobot = o.def.kind === 'robot'
      if (dist > 1e-4) {
        let speed = o.def.speed
        if (isRobot) speed = dist > 0.12 ? 0.38 : 0.2
        const step = Math.min(dist, speed * dt)
        o.x += (dx / dist) * step
        o.z += (dz / dist) * step
        if (isRobot && dist > 0.004) {
          // El robot mira hacia donde camina (giro suave).
          const target = Math.atan2(dx, dz)
          o.r = approachAngle(o.r, target, 9 * dt)
        }
      }
      if (isRobot) {
        if (now < o.animUntil) {
          // Mantiene la reacción en curso.
        } else if (dist > 0.12) o.anim = 'run'
        else if (dist > 0.004) o.anim = 'walk'
        else o.anim = 'idle'
      }
    }
    // Separación entre objetos (círculos) para que no se encimen.
    for (let i = 0; i < this.objs.length; i++) {
      for (let j = i + 1; j < this.objs.length; j++) {
        const a = this.objs[i]
        const b = this.objs[j]
        const dx = b.x - a.x
        const dz = b.z - a.z
        const d = Math.hypot(dx, dz)
        const min = a.def.radius + b.def.radius
        if (d < min && d > 1e-6) {
          const push = (min - d) / 2
          const nx = dx / d
          const nz = dz / d
          // El objeto sostenido empuja; el otro cede.
          const wa = a.heldBy ? 0 : b.heldBy ? 1 : 0.5
          const wb = 1 - wa
          a.x -= nx * push * 2 * wa
          a.z -= nz * push * 2 * wa
          b.x += nx * push * 2 * wb
          b.z += nz * push * 2 * wb
          if (!a.heldBy && wa > 0) {
            a.tx = a.x
            a.tz = a.z
          }
          if (!b.heldBy && wb > 0) {
            b.tx = b.x
            b.tz = b.z
          }
        }
      }
    }
    this.clampAll()
  }

  private stepOrbs(now: number): void {
    const expired = this.orbs.filter((o) => now - o.born > o.life)
    for (const o of expired) this.ctx.emit({ k: 'orb:expire', id: o.id })
    this.orbs = this.orbs.filter((o) => now - o.born <= o.life)
    const target = Math.min(3 + this.ctx.players().length, 8)
    // Aparecen de a uno para que no lleguen todos juntos.
    if (this.orbs.length < target && this.ctx.random() < 0.12) this.spawnOrb(now)
  }

  private spawnOrb(now: number): void {
    const [hx, hz] = this.bounds()
    const gold = this.ctx.random() < 0.16
    const margin = 0.06
    const orbitR = gold ? 0.05 + this.ctx.random() * 0.05 : 0
    const y = 0.05 + this.ctx.random() * 0.12
    let cx = 0
    let cz = 0
    let found = false
    // Busca un lugar libre: lejos de otros orbes y sin cruzar ningún objeto (un orbe
    // dentro de un objeto sería imposible de acertar: el rayo choca antes con el objeto).
    for (let tries = 0; tries < 40 && !found; tries++) {
      cx = (this.ctx.random() * 2 - 1) * (hx - margin - orbitR)
      cz = (this.ctx.random() * 2 - 1) * (hz - margin - orbitR)
      found =
        this.orbs.every((o) => Math.hypot(o.cx - cx, o.cz - cz) > 0.09 + o.orbitR + orbitR) &&
        this.objs.every((o) => y > o.def.height + ORB_RADIUS * 1.5 || Math.abs(Math.hypot(o.x - cx, o.z - cz) - orbitR) > o.def.radius + ORB_RADIUS * 1.5)
    }
    if (!found) return // mesa llena: se reintenta en el próximo tick
    const orb: Orb = {
      id: this.nextOrb++,
      gold,
      cx,
      cz,
      y,
      born: now,
      life: ORB_LIFE_MIN + this.ctx.random() * (ORB_LIFE_MAX - ORB_LIFE_MIN),
      orbitR,
      orbitW: gold ? (this.ctx.random() < 0.5 ? -1 : 1) * (1.6 + this.ctx.random()) : 0,
      phase: this.ctx.random() * Math.PI * 2,
    }
    this.orbs.push(orb)
    this.ctx.emit({ k: 'orb:spawn', id: orb.id, gold, p: this.orbPos(orb, now) })
  }

  private finish(): void {
    this.ended = true
    const players = this.ctx.players()
    const lines = players.map((p) => {
      const st = this.stats.get(p.id) ?? { shots: 0, hits: 0, gold: 0 }
      return {
        playerId: p.id,
        name: p.name,
        color: getCharacter(p.characterId).accent,
        score: this.scores.get(p.id) ?? 0,
        stats: {
          disparos: st.shots,
          aciertos: st.hits,
          dorados: st.gold,
          precision: st.shots ? Math.round((st.hits / st.shots) * 100) : 0,
        },
      }
    })
    lines.sort((a, b) => b.score - a.score)
    const teamScore = lines.reduce((a, l) => a + l.score, 0)
    this.ctx.emit({ k: 'end' })
    this.ctx.end({ outcome: 'finished', teamScore, lines })
  }

  snapshot(): LabSnapshot {
    const now = this.ctx.now()
    const r4 = (v: number) => Math.round(v * 10000) / 10000
    return {
      o: this.objs.map((o) => ({
        i: o.def.id,
        x: r4(o.x),
        z: r4(o.z),
        r: r4(o.r),
        h: o.heldBy,
        ...(o.def.kind === 'robot' ? { a: o.anim } : {}),
      })),
      orbs: this.orbs.map((orb) => {
        const p = this.orbPos(orb, now)
        return {
          i: orb.id,
          g: orb.gold ? 1 : 0,
          x: r4(p[0]),
          y: r4(p[1]),
          z: r4(p[2]),
          l: r4(Math.max(0, 1 - (now - orb.born) / orb.life)),
        }
      }),
      scores: Object.fromEntries(this.scores),
      left: this.timed ? Math.max(0, ROUND_MS - Math.max(0, now - this.startAt)) : -1,
      cd: Math.max(0, this.startAt - now),
    }
  }
}

function dist3(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

function approachAngle(cur: number, target: number, maxStep: number): number {
  let d = target - cur
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return cur + Math.max(-maxStep, Math.min(maxStep, d))
}

export const labGame: ServerGameFactory = {
  id: 'lab',
  dropIn: true,
  create: (ctx) => new LabGame(ctx),
}
