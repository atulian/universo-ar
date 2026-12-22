// Wall Climbers: el servidor lleva las fases, el mapa que arman entre todos, el agua, los puntos
// y quién llegó. Cada teléfono mueve a su propio personaje (respuesta inmediata) y el servidor
// controla que ese movimiento sea posible.

import type { GameInput } from '../../shared/protocol'
import {
  BUBBLE_MS,
  BUILD_MS,
  COUNT_MS,
  EXIT_X,
  EXIT_Y,
  FLOOR_Y,
  H,
  PIECES,
  PLANK_BACK_MS,
  PLAYER_W,
  RACE_ROUNDS,
  RESPAWN_MS,
  SCORE_MS,
  TEAM_LEVELS,
  TEAM_LIVES,
  W,
  baseMap,
  canPlace,
  dealHand,
  packPieces,
  pieceDef,
  tideAt,
  type ClimbPhase,
  type ClimbSnapshot,
  type Climber,
  type ClimberSnap,
  type Piece,
  type PieceKind,
} from '../../shared/climb'
import type { GameContext, ServerGame, ServerGameFactory } from './types'

const ACTS: Climber['act'][] = ['pie', 'aire', 'colgado', 'red', 'pared']

interface Runner {
  id: string
  name: string
  color: string
  x: number
  y: number
  vx: number
  vy: number
  face: 1 | -1
  act: Climber['act']
  state: 0 | 1 | 2 | 3
  backAt: number
  safe: { x: number; y: number }
  movedAt: number
  /** Distancia que todavía puede recorrer: se recarga con el tiempo. */
  budget: number
  pts: number
  falls: number
  arrivals: number
  traps: number
  hand: (PieceKind | null)[]
  ok: boolean
  cur: [number, number, number] | null
  gone: boolean
}

class ClimbGame implements ServerGame {
  private runners = new Map<string, Runner>()
  private order: string[] = []
  private pieces: Piece[] = []
  private nextPiece = 100
  private broken = new Map<number, number>()
  private phase: ClimbPhase = 'armar'
  private phaseEnd = 0
  private from = 0
  private round = 1
  private lives = TEAM_LIVES
  private cleared = 0
  private place = 0
  private bonus = 0
  private ended = false
  private readonly race: boolean
  /** Práctica local mientras se espera a alguien: sin agua ni final. */
  private readonly trial: boolean

  constructor(private ctx: GameContext) {
    this.race = ctx.modeId === 'race'
    this.trial = ctx.modeId === 'prueba'
  }

  start(): void {
    this.pieces = baseMap(() => this.ctx.random())
    for (const p of this.ctx.players()) if (p.connected !== false) this.add(p.id, p.name, p.color)
    if (this.trial) {
      for (const kind of ['resorte', 'red', 'cable', 'carro', 'clavos', 'sierra'] as PieceKind[]) this.scatter(kind)
      this.beginClimb(this.ctx.now())
      return
    }
    this.beginBuild(this.ctx.now())
  }

  private scatter(kind: PieceKind): void {
    for (let i = 0; i < 60; i++) {
      const x = Math.floor(this.ctx.random() * W)
      const y = 2 + Math.floor(this.ctx.random() * 9)
      if (!canPlace(this.pieces, kind, x, y)) continue
      this.pieces.push({ id: this.nextPiece++, kind, x, y, by: -1 })
      return
    }
  }

  private add(id: string, name: string, color: string): Runner {
    const r: Runner = {
      id,
      name,
      color,
      x: 0,
      y: FLOOR_Y,
      vx: 0,
      vy: 0,
      face: 1,
      act: 'pie',
      state: 3,
      backAt: 0,
      safe: { x: 0, y: FLOOR_Y },
      movedAt: 0,
      budget: 3,
      pts: 0,
      falls: 0,
      arrivals: 0,
      traps: 0,
      hand: [],
      ok: false,
      cur: null,
      gone: false,
    }
    this.runners.set(id, r)
    this.order.push(id)
    return r
  }

  playerJoined(id: string): void {
    const old = this.runners.get(id)
    if (old) {
      old.gone = false
      return
    }
    const p = this.ctx.players().find((o) => o.id === id)
    const r = this.add(id, p?.name ?? 'Jugador', p?.color ?? '#ffffff')
    if (this.phase === 'armar') r.hand = dealHand(() => this.ctx.random(), this.race)
    // Entra a trepar en la próxima ronda, pero ya puede mirar y armar.
  }

  playerLeft(id: string): void {
    const r = this.runners.get(id)
    if (!r) return
    r.gone = true
    r.state = 3
    if (this.ended) return
    const here = this.here()
    if (!here.length || (this.race && here.length < 2)) this.finish()
  }

  private here(): Runner[] {
    return this.order.map((id) => this.runners.get(id)!).filter((r) => !r.gone)
  }

  // ───────────── Fases ─────────────

  private beginBuild(now: number): void {
    this.phase = 'armar'
    this.phaseEnd = now + BUILD_MS
    this.broken.clear()
    this.spawnAll(now)
    for (const r of this.here()) {
      r.hand = dealHand(() => this.ctx.random(), this.race)
      r.ok = false
      r.cur = null
    }
    this.ctx.emit({ k: 'armar', round: this.round })
  }

  private beginCount(now: number): void {
    this.phase = 'cuenta'
    this.phaseEnd = now + COUNT_MS
    this.spawnAll(now)
    for (const r of this.runners.values()) {
      r.hand = []
      r.cur = null
    }
    this.ctx.emit({ k: 'cuenta', round: this.round })
  }

  private beginClimb(now: number): void {
    this.phase = 'trepar'
    this.phaseEnd = 0
    this.from = now
    this.place = 0
    this.broken.clear()
    this.spawnAll(now)
    this.ctx.emit({ k: 'ya' })
  }

  private spawnAll(now: number): void {
    const list = this.here()
    list.forEach((r, i) => {
      r.x = W / 2 + (i - (list.length - 1) / 2) * 1.5
      r.y = FLOOR_Y
      r.vx = r.vy = 0
      r.act = 'pie'
      r.face = i % 2 ? -1 : 1
      r.state = 0
      r.backAt = 0
      r.safe = { x: r.x, y: r.y }
      r.movedAt = now
      r.budget = 3
    })
  }

  private tide(now: number): number {
    return this.trial ? -9 : tideAt(now - this.from, this.round, this.race)
  }

  // ───────────── Entradas ─────────────

  input(pid: string, input: GameInput): void {
    if (input.k !== 'action' || this.ended) return
    const r = this.runners.get(pid)
    if (!r || r.gone) return
    const d = Array.isArray(input.data) ? input.data.map(Number) : []
    if (d.some((v) => !Number.isFinite(v))) return
    const now = this.ctx.now()
    if (this.phase === 'armar') this.build(r, input.a, d)
    else if (this.phase === 'trepar') this.climb(r, input.a, d, now)
  }

  private build(r: Runner, a: string, d: number[]): void {
    if (a === 'poner') {
      const [slot, x, y] = d
      const kind = r.hand[slot]
      if (!kind || !canPlace(this.pieces, kind, x, y)) {
        this.ctx.emit({ k: 'nopuede', by: r.id })
        return
      }
      r.hand[slot] = null
      r.cur = null
      const piece: Piece = { id: this.nextPiece++, kind, x, y, by: this.order.indexOf(r.id) }
      this.pieces.push(piece)
      this.ctx.emit({ k: 'puso', by: r.id, id: piece.id })
      if (r.hand.every((h) => !h)) r.ok = true
    } else if (a === 'mira') {
      const [k, x, y] = d
      r.cur = PIECES[k] && x >= 0 && x <= W && y >= 0 && y <= H ? [k, x, y] : null
    } else if (a === 'listo') {
      r.ok = d[0] !== 0
    }
  }

  private climb(r: Runner, a: string, d: number[], now: number): void {
    if (r.state !== 0) return
    if (a === 'pos') {
      const [x, y, vx, vy, f, act] = d
      if (d.length < 6 || x < 0 || x > W || y < -2 || y > H + 1) return
      // Lo más rápido posible es un resorte: más que eso es un salto de mapa.
      r.budget = Math.min(7, r.budget + ((now - r.movedAt) / 1000) * 24)
      r.movedAt = now
      const dist = Math.hypot(x - r.x, y - r.y)
      if (dist > r.budget + 0.6) {
        this.ctx.emit({ k: 'vuelve', to: r.id, x: r.x, y: r.y })
        return
      }
      r.budget -= dist
      r.x = x
      r.y = y
      r.vx = Math.max(-20, Math.min(20, vx))
      r.vy = Math.max(-20, Math.min(20, vy))
      r.face = f < 0 ? -1 : 1
      r.act = ACTS[act] ?? 'aire'
      if (r.act === 'pie' && y > this.tide(now) + 0.5) r.safe = { x, y }
      if (y > this.tide(now) - 0.4) this.rescue(r, now)
    } else if (a === 'tabla') {
      const p = this.pieces.find((o) => o.id === d[0] && o.kind === 'tabla')
      const at = p ? this.broken.get(p.id) : undefined
      if (!p || Math.hypot(r.x - p.x - 1, r.y - p.y) > 3.2 || (at !== undefined && now - at < PLANK_BACK_MS)) return
      this.broken.set(p.id, now)
      this.ctx.emit({ k: 'tabla', id: p.id, at: now })
    } else if (a === 'cae') this.fall(r, d[0], now)
    else if (a === 'llega') this.arrive(r, now)
  }

  private fall(r: Runner, by: number, now: number): void {
    r.falls++
    r.state = 1
    const partner = this.here().some((o) => o !== r && (o.state === 0 || o.state === 2))
    const bubble = !this.race && !this.trial && partner && this.here().some((o) => o !== r && o.state === 0)
    r.backAt = now + (bubble ? BUBBLE_MS : RESPAWN_MS)
    // Una trampa bien puesta suma para quien la puso.
    const trap = this.pieces.find((p) => p.id === by)
    const owner = trap && trap.by >= 0 ? this.runners.get(this.order[trap.by]) : undefined
    if (this.race && owner && owner !== r && pieceDef(trap!.kind).trap) {
      owner.traps++
      owner.pts++
    }
    const spot = this.safeSpot(r, now)
    if (!spot) r.state = 3
    else {
      r.x = spot.x
      r.y = spot.y
    }
    this.ctx.emit({ k: 'cayo', by: r.id, p: by, out: spot ? 0 : 1, own: owner && owner !== r ? owner.id : '', bub: bubble && spot ? 1 : 0 })
  }

  /** Último apoyo firme que siga por encima del agua; si no hay, el más bajo que quede. */
  private safeSpot(r: Runner, now: number): { x: number; y: number } | null {
    const min = this.tide(now + RESPAWN_MS) + 1
    const beams = this.pieces.filter((p) => p.kind === 'viga' && !this.risky(p)).map((p) => ({ x: p.x + 1.5, y: p.y + 0.62 }))
    if (r.safe.y > min && (r.safe.y === FLOOR_Y || beams.some((b) => Math.abs(b.y - r.safe.y) < 0.05 && Math.abs(b.x - r.safe.x) < 1.6))) return r.safe
    if (FLOOR_Y > min) return { x: W / 2, y: FLOOR_Y }
    const up = beams.filter((b) => b.y > min).sort((a, b) => a.y - b.y)
    return up[0] ?? null
  }

  private risky(b: Piece): boolean {
    return this.pieces.some((p) => pieceDef(p.kind).trap && p.y - b.y <= 1 && p.y >= b.y && p.x < b.x + 3 && p.x + pieceDef(p.kind).w > b.x)
  }

  /** En equipo: tocar la burbuja de alguien lo trae de vuelta al instante. */
  private rescue(r: Runner, now: number): void {
    if (this.race || this.trial) return
    for (const o of this.runners.values()) {
      if (o === r || o.state !== 1 || o.gone || Math.hypot(o.x - r.x, o.y + 0.5 - (r.y + 0.5)) > 1.25) continue
      this.revive(o, now)
      this.ctx.emit({ k: 'rescate', by: r.id, to: o.id })
    }
  }

  private revive(r: Runner, now: number): void {
    r.state = 0
    r.backAt = 0
    r.vx = r.vy = 0
    r.act = 'pie'
    r.movedAt = now
    r.budget = 3
    this.ctx.emit({ k: 'volvio', to: r.id, x: r.x, y: r.y })
  }

  private arrive(r: Runner, now: number): void {
    // La última posición enviada tiene que estar cerca de la compuerta.
    if (r.y < EXIT_Y - 1.6 || r.x < EXIT_X[0] - 1.4 - PLAYER_W || r.x > EXIT_X[1] + 1.4 + PLAYER_W) return
    r.state = 2
    r.y = EXIT_Y
    r.arrivals++
    this.place++
    if (this.race) r.pts += this.place === 1 ? 3 : 1
    this.ctx.emit({ k: 'llego', by: r.id, place: this.place, ms: now - this.from })
    if (this.trial) {
      r.state = 1
      r.backAt = now + 1800
      r.x = W / 2
      r.y = FLOOR_Y
      this.place = 0
    }
  }

  // ───────────── Bucle ─────────────

  tick(): void {
    if (this.ended) return
    const now = this.ctx.now()
    if (this.phase === 'armar') {
      const list = this.here()
      if (now >= this.phaseEnd || (list.length > 0 && list.every((r) => r.ok))) this.beginCount(now)
    } else if (this.phase === 'cuenta') {
      if (now >= this.phaseEnd) this.beginClimb(now)
    } else if (this.phase === 'trepar') {
      const tide = this.tide(now)
      for (const r of this.runners.values()) {
        if (r.state === 0 && !r.gone && r.y + 1.6 < tide) this.fall(r, 0, now)
        if (r.state !== 1 || r.gone || now < r.backAt) continue
        if (r.y < tide + 0.3) {
          const spot = this.safeSpot(r, now)
          if (!spot) {
            r.state = 3
            this.ctx.emit({ k: 'cayo', by: r.id, p: 0, out: 1, own: '', bub: 0 })
            continue
          }
          r.x = spot.x
          r.y = spot.y
        }
        this.revive(r, now)
      }
      if (!this.trial && this.here().every((r) => r.state >= 2)) this.endRound(now)
    } else if (now >= this.phaseEnd) this.nextRound(now)
  }

  private endRound(now: number): void {
    const list = this.here()
    const all = list.length > 0 && list.every((r) => r.state === 2)
    if (!this.race) {
      if (all) {
        this.cleared++
        this.bonus += Math.max(0, 60 - Math.floor((now - this.from) / 1000)) * 10
      } else this.lives--
    }
    this.phase = 'puntos'
    this.phaseEnd = now + SCORE_MS
    this.ctx.emit({ k: 'ronda', win: all ? 1 : 0, round: this.round })
  }

  private nextRound(now: number): void {
    if (this.race ? this.round >= RACE_ROUNDS : this.lives <= 0 || this.cleared >= TEAM_LEVELS) {
      this.finish()
      return
    }
    // En equipo, si no llegaron repiten el nivel con más piezas puestas.
    this.round = this.race ? this.round + 1 : this.cleared + 1
    this.beginBuild(now)
  }

  private finish(): void {
    if (this.ended) return
    this.ended = true
    const team = this.cleared * 1000 + this.bonus
    const lines = this.order.map((id) => {
      const r = this.runners.get(id)!
      const stats: Record<string, number> = { llegadas: r.arrivals, tropiezos: r.falls }
      if (this.race) stats.trampas = r.traps
      else stats.niveles = this.cleared
      return { playerId: id, name: r.name, color: r.color, score: this.race ? r.pts : team, stats }
    })
    this.ctx.end({
      outcome: this.race ? 'finished' : this.cleared >= TEAM_LEVELS ? 'victory' : 'defeat',
      teamScore: this.race ? lines.reduce((a, l) => a + l.score, 0) : team,
      lines,
    })
  }

  snapshot(): ClimbSnapshot {
    const now = this.ctx.now()
    const players: Record<string, ClimberSnap> = {}
    const r2 = (v: number) => Math.round(v * 100) / 100
    this.order.forEach((id, i) => {
      const r = this.runners.get(id)!
      if (r.gone) return
      players[id] = {
        i,
        x: r2(r.x),
        y: r2(r.y),
        vx: r2(r.vx),
        vy: r2(r.vy),
        f: r.face,
        a: r.act,
        st: r.state,
        back: r.backAt ? Math.max(0, Math.round(r.backAt - now)) : 0,
        pts: r.pts,
        falls: r.falls,
        hand: r.hand,
        ok: r.ok ? 1 : 0,
        cur: r.cur,
      }
    })
    return {
      phase: this.phase,
      left: this.phaseEnd ? Math.max(0, this.phaseEnd - now) : -1,
      from: this.from,
      round: this.round,
      lives: this.lives,
      pieces: packPieces(this.pieces),
      broken: [...this.broken],
      ord: this.order,
      players,
    }
  }
}

export const climbGame: ServerGameFactory = {
  id: 'wall-climbers',
  dropIn: true,
  create: (ctx) => new ClimbGame(ctx),
}
