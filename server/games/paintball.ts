// Paintball: el servidor lleva vida, munición, recargas, puntos, tiempos y la lista de manchas.
// Si el disparo dio en el cuerpo lo decide el teléfono que dispara (es el único que ve al
// rival en su cámara); el servidor controla todo lo demás: cadencia, balas, estado y daño.

import type { GameInput } from '../../shared/protocol'
import {
  BOMB,
  BOMB_CHARGE,
  Coverage,
  KO_MS,
  KO_POINTS,
  MAX_SPLATS,
  PAINT_COUNTDOWN_MS,
  PAINT_HP,
  PAINT_WEAPONS,
  PART,
  PART_COUNT,
  ROUNDS_TO_WIN,
  ROUND_COUNT_MS,
  ROUND_PAUSE_MS,
  SHIELD_MS,
  assignPaint,
  packSplats,
  partMultiplier,
  targetId,
  type PaintPlayerSnap,
  type PaintSnapshot,
  type Splat,
} from '../../shared/paintball'
import { getGame, getMode } from '../../shared/games'
import type { GameContext, ServerGame, ServerGameFactory } from './types'

interface Fighter {
  id: string
  hp: number
  koUntil: number
  shieldUntil: number
  score: number
  falls: number
  downs: number
  ammo: number[]
  reloadUntil: number
  reloadWeapon: number
  bomb: number
  lastFire: number
  lastWeapon: number
  shots: number
  hits: number
  heads: number
  splats: Splat[]
  cover: Coverage
}

const PELLET = 4

class PaintballGame implements ServerGame {
  private fighters = new Map<string, Fighter>()
  private order: string[] = []
  /** Nombre y color de quienes empezaron: si alguien se va, su resultado queda completo. */
  private who = new Map<string, { name: string; color: string }>()
  private colors: string[] = []
  private startAt = 0
  private nextId = 1
  private ticks = 0
  private ended = false
  private readonly practice: boolean
  private round = 1
  /** Cuándo arranca la cuenta de la próxima ronda (0 = se está jugando). */
  private nextRoundAt = 0
  private readonly warm: boolean
  private readonly rounds: boolean
  private readonly duration: number

  constructor(private ctx: GameContext) {
    // 'calentar' = práctica sin reloj en el propio teléfono mientras se espera a la otra persona.
    this.warm = ctx.modeId === 'calentar'
    this.practice = this.warm || ctx.modeId === 'practica'
    this.rounds = ctx.modeId === 'rondas'
    this.duration = this.warm ? 0 : getMode(getGame('paintball')!, ctx.modeId).duration * 1000
  }

  start(): void {
    const players = this.ctx.players().filter((p) => p.connected !== false)
    this.order = players.map((p) => p.id)
    this.who = new Map(players.map((p) => [p.id, { name: p.name, color: p.color }]))
    this.colors = assignPaint(players.map((p) => p.color ?? ''))
    for (const id of this.order) {
      this.add(id)
      if (this.practice) this.add(targetId(id))
    }
    const wait = this.warm ? 0 : PAINT_COUNTDOWN_MS
    this.startAt = this.ctx.now() + wait
    this.ctx.emit({ k: 'countdown', ms: wait })
  }

  private add(id: string): void {
    this.fighters.set(id, {
      id,
      hp: PAINT_HP,
      koUntil: 0,
      shieldUntil: 0,
      score: 0,
      falls: 0,
      downs: 0,
      ammo: PAINT_WEAPONS.map((w) => w.mag),
      reloadUntil: 0,
      reloadWeapon: 0,
      bomb: 0,
      lastFire: -1e9,
      lastWeapon: 0,
      shots: 0,
      hits: 0,
      heads: 0,
      splats: [],
      cover: new Coverage(),
    })
  }

  playerJoined(): void {}

  playerLeft(id: string): void {
    if (this.ended || !this.order.includes(id)) return
    // Sin rival no hay partida.
    if (!this.practice) this.finish()
  }

  private rival(id: string): Fighter | undefined {
    if (this.practice) return this.fighters.get(targetId(id))
    const other = this.order.find((o) => o !== id)
    return other ? this.fighters.get(other) : undefined
  }

  input(pid: string, input: GameInput): void {
    if (input.k !== 'action' || this.ended) return
    const me = this.fighters.get(pid)
    const now = this.ctx.now()
    if (!me || !this.order.includes(pid) || now < this.startAt || this.nextRoundAt || me.koUntil) return
    const data = Array.isArray(input.data) ? input.data : []
    if (input.a === 'reload') this.reload(me, Number(data[0]), now)
    else if (input.a === 'fire') this.fire(me, data, now)
  }

  private reload(me: Fighter, w: number, now: number): void {
    const def = PAINT_WEAPONS[w]
    if (!def || w === BOMB || me.reloadUntil || me.ammo[w] >= def.mag) return
    me.reloadUntil = now + def.reload
    me.reloadWeapon = w
  }

  private fire(me: Fighter, data: unknown[], now: number): void {
    const w = Number(data[0])
    const def = PAINT_WEAPONS[w]
    if (!def) return
    // Un poco de tolerancia: los mensajes no llegan con separación exacta.
    if (now - me.lastFire < PAINT_WEAPONS[me.lastWeapon].cooldown * 0.75) return
    if (w === BOMB) {
      if (me.bomb < 100) return
      me.bomb = 0
    } else {
      if (me.ammo[w] <= 0) return
      // Disparar otra arma corta la recarga en curso.
      if (me.reloadUntil && me.reloadWeapon === w) return
      me.reloadUntil = 0
      me.ammo[w]--
    }
    me.lastFire = now
    me.lastWeapon = w
    me.shots++
    if (w !== BOMB && me.ammo[w] === 0) this.reload(me, w, now)

    const foe = this.rival(me.id)
    const pellets: Splat[] = []
    let damage = 0
    let head = false
    for (let i = 0; i < def.pellets; i++) {
      const at = 1 + i * PELLET
      const part = Number(data[at])
      const u = Number(data[at + 1])
      const v = Number(data[at + 2])
      const side = Number(data[at + 3]) === 1 ? 1 : 0
      if (!Number.isInteger(part) || part < 0 || part >= PART_COUNT || !(Math.abs(u) <= 1.01) || !(Math.abs(v) <= 1.01)) break
      if (part === PART.head) head = true
      damage += def.damage * partMultiplier(part)
      pellets.push({
        id: this.nextId++,
        part,
        u,
        v,
        side,
        size: def.size * (0.85 + this.ctx.random() * 0.35),
        seed: Math.floor(this.ctx.random() * 1000),
        by: this.order.indexOf(me.id),
      })
    }
    if (!pellets.length || !foe || foe.koUntil || now < foe.shieldUntil) {
      this.ctx.emit({ k: 'pshot', by: me.id, w, block: pellets.length && foe && !foe.koUntil ? 1 : 0 })
      return
    }
    damage = Math.round(damage)
    me.hits++
    if (head) me.heads++
    if (w !== BOMB) me.bomb = Math.min(100, me.bomb + damage * BOMB_CHARGE)
    foe.hp = Math.max(0, foe.hp - damage)
    for (const s of pellets) {
      foe.splats.push(s)
      foe.cover.add(s)
    }
    if (foe.splats.length > MAX_SPLATS) foe.splats.splice(0, foe.splats.length - MAX_SPLATS)
    me.score += damage
    const down = foe.hp <= 0
    this.ctx.emit({ k: 'phit', by: me.id, to: foe.id, w, dmg: damage, head: head ? 1 : 0, down: down ? 1 : 0, s: packSplats(pellets) })
    if (down) this.knockOut(foe, me, now)
  }

  private knockOut(foe: Fighter, by: Fighter, now: number): void {
    foe.falls++
    by.downs++
    by.score += KO_POINTS
    foe.koUntil = now + (this.practice ? 1800 : KO_MS)
    foe.reloadUntil = 0
    if (!this.rounds) return
    if (by.downs >= ROUNDS_TO_WIN) this.finish()
    else {
      this.nextRoundAt = now + ROUND_PAUSE_MS
      foe.koUntil = this.nextRoundAt
    }
  }

  /** Los dos vuelven con todo; la pintura y la carga de la bomba quedan. */
  private nextRound(now: number): void {
    this.nextRoundAt = 0
    this.round++
    this.startAt = now + ROUND_COUNT_MS
    for (const f of this.fighters.values()) {
      f.hp = PAINT_HP
      f.koUntil = f.shieldUntil = f.reloadUntil = 0
      f.ammo = PAINT_WEAPONS.map((w) => w.mag)
    }
    this.ctx.emit({ k: 'round', n: this.round, ms: ROUND_COUNT_MS })
  }

  tick(): void {
    if (this.ended) return
    this.ticks++
    const now = this.ctx.now()
    if (this.nextRoundAt) {
      if (now >= this.nextRoundAt) this.nextRound(now)
      return
    }
    for (const f of this.fighters.values()) {
      if (f.koUntil && now >= f.koUntil) {
        f.koUntil = 0
        f.hp = PAINT_HP
        f.ammo = PAINT_WEAPONS.map((w) => w.mag)
        if (this.practice) {
          // El blanco de práctica vuelve limpio; entre personas la pintura queda.
          f.splats = []
          f.cover = new Coverage()
        } else f.shieldUntil = now + SHIELD_MS
        this.ctx.emit({ k: 'pback', to: f.id })
      }
      if (f.reloadUntil && now >= f.reloadUntil) {
        f.ammo[f.reloadWeapon] = PAINT_WEAPONS[f.reloadWeapon].mag
        f.reloadUntil = 0
      }
    }
    if (this.duration && now >= this.startAt + this.duration) this.finish()
  }

  private finish(): void {
    if (this.ended) return
    this.ended = true
    const lines = this.order.map((id) => {
      const f = this.fighters.get(id)!
      const p = this.who.get(id)
      const stats: Record<string, number> = {
        volteos: f.downs,
        cabezas: f.heads,
        precision: f.shots ? Math.round((f.hits / f.shots) * 100) : 0,
      }
      if (!this.practice) stats.pintado = f.cover.percent()
      return { playerId: id, name: p?.name ?? 'Jugador', color: p?.color ?? '#ffffff', score: this.rounds ? f.downs : f.score, stats }
    })
    this.ctx.end({ outcome: 'finished', teamScore: lines.reduce((a, l) => a + l.score, 0), lines })
  }

  snapshot(): PaintSnapshot {
    const now = this.ctx.now()
    const players: Record<string, PaintPlayerSnap> = {}
    for (const f of this.fighters.values()) {
      players[f.id] = {
        hp: f.hp,
        ko: f.koUntil ? Math.max(1, Math.round(f.koUntil - now)) : 0,
        sh: now < f.shieldUntil ? 1 : 0,
        score: f.score,
        falls: f.falls,
        downs: f.downs,
        pct: f.cover.percent(),
        ammo: f.ammo,
        rl: f.reloadUntil ? Math.max(1, Math.round(f.reloadUntil - now)) : 0,
        rw: f.reloadWeapon,
        bomb: Math.floor(f.bomb),
      }
    }
    const counting = now < this.startAt
    const snap: PaintSnapshot = {
      round: this.round,
      phase: counting ? 'count' : 'play',
      left: counting ? this.startAt - now : this.duration ? Math.max(0, this.startAt + this.duration - now) : -1,
      ord: this.order,
      colors: this.colors,
      players,
    }
    if (this.ended || this.ticks % 20 === 0) {
      snap.splats = {}
      for (const f of this.fighters.values()) snap.splats[f.id] = packSplats(f.splats)
    }
    return snap
  }
}

export const paintballGame: ServerGameFactory = {
  id: 'paintball',
  dropIn: false,
  create: (ctx) => new PaintballGame(ctx),
}
