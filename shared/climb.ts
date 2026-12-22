// Wall Climbers: medidas, piezas y física de la escalada. Lo usan el servidor (para validar) y
// cada teléfono (para mover a su personaje sin esperar a la red).
//
// Unidades: celdas. El mapa mide W × H, con x hacia la derecha, y hacia arriba y (0, 0) abajo a
// la izquierda. Los tiempos de lo que se mueve salen del reloj compartido, así todos ven lo mismo.

export const W = 10
export const H = 15
/** Altura del piso de salida y de la compuerta de arriba. */
export const FLOOR_Y = 0.6
export const EXIT_Y = 13
export const EXIT_X: [number, number] = [3.6, 6.4]

export const PLAYER_W = 0.62
export const PLAYER_H = 1.15

export const BUILD_MS = 30_000
export const COUNT_MS = 3_000
export const SCORE_MS = 4_800
export const RACE_ROUNDS = 4
export const TEAM_LEVELS = 8
export const TEAM_LIVES = 3
export const HAND = 3
export const BUBBLE_MS = 5_000
export const RESPAWN_MS = 1_300
export const MAX_CLIMBERS = 4

export type PieceKind = 'viga' | 'tabla' | 'carro' | 'resorte' | 'red' | 'clavos' | 'sierra' | 'vapor' | 'cable'

export interface PieceDef {
  kind: PieceKind
  name: string
  hint: string
  /** Lugar que ocupa (celdas); la esquina de abajo a la izquierda es la posición. */
  w: number
  h: number
  trap: boolean
  weight: number
}

export const PIECES: PieceDef[] = [
  { kind: 'viga', name: 'Viga', hint: 'Firme: siempre aguanta', w: 3, h: 1, trap: false, weight: 3 },
  { kind: 'tabla', name: 'Tabla floja', hint: 'Se cae al rato de pisarla', w: 2, h: 1, trap: false, weight: 2 },
  { kind: 'carro', name: 'Carro', hint: 'Va y viene', w: 4, h: 1, trap: false, weight: 2 },
  { kind: 'resorte', name: 'Resorte', hint: 'Te manda bien arriba', w: 1, h: 1, trap: false, weight: 2 },
  { kind: 'red', name: 'Red', hint: 'Mantené saltar para subir', w: 1, h: 4, trap: false, weight: 2 },
  { kind: 'clavos', name: 'Clavos', hint: 'No los pises', w: 1, h: 1, trap: true, weight: 2 },
  { kind: 'sierra', name: 'Sierra', hint: 'Corre por su riel', w: 4, h: 1, trap: true, weight: 2 },
  { kind: 'vapor', name: 'Caño de vapor', hint: 'Empuja de costado', w: 4, h: 1, trap: true, weight: 2 },
  { kind: 'cable', name: 'Cable pelado', hint: 'Da corriente cada tanto', w: 3, h: 1, trap: true, weight: 2 },
]

export const pieceDef = (k: PieceKind): PieceDef => PIECES.find((p) => p.kind === k)!

export interface Piece {
  id: number
  kind: PieceKind
  x: number
  y: number
  /** Índice de quién la puso; −1 = parte del mapa. */
  by: number
}

// ───────────── Mapa ─────────────

/** Vigas de base: siempre hay un camino posible, aunque sea largo. */
export function baseMap(random: () => number): Piece[] {
  const out: Piece[] = []
  let side = random() < 0.5 ? 0 : 1
  let id = 1
  for (const y of [2, 4, 6, 8, 10]) {
    const x = side ? 5 + Math.floor(random() * 3) : Math.floor(random() * 3)
    out.push({ id: id++, kind: 'viga', x, y, by: -1 })
    // Cada tanto un segundo apoyo del otro lado abre otro camino.
    if (random() < 0.45) {
      const x2 = side ? Math.floor(random() * 2) : 6 + Math.floor(random() * 2)
      out.push({ id: id++, kind: 'tabla', x: x2, y: y + 1, by: -1 })
    }
    side = side ? 0 : 1
  }
  // Último escalón antes de la compuerta.
  out.push({ id: id++, kind: 'viga', x: side ? 7 : 0, y: 11, by: -1 })
  return out
}

export function canPlace(pieces: Piece[], kind: PieceKind, x: number, y: number): boolean {
  const d = pieceDef(kind)
  if (!Number.isInteger(x) || !Number.isInteger(y)) return false
  if (x < 0 || x + d.w > W || y < 1 || y + d.h > 12) return false
  if (d.trap && y < 2) return false
  for (const p of pieces) {
    const o = pieceDef(p.kind)
    if (x < p.x + o.w && p.x < x + d.w && y < p.y + o.h && p.y < y + d.h) return false
  }
  return true
}

/** Tres piezas al azar: al menos una ayuda y, en carrera, al menos una trampa. */
export function dealHand(random: () => number, race: boolean): PieceKind[] {
  const draw = (list: PieceDef[]): PieceKind => {
    let r = random() * list.reduce((a, p) => a + p.weight, 0)
    for (const p of list) if ((r -= p.weight) < 0) return p.kind
    return list[0].kind
  }
  const help = PIECES.filter((p) => !p.trap)
  const traps = PIECES.filter((p) => p.trap)
  const first = draw(help)
  const second = race ? draw(traps) : draw(help.filter((p) => p.kind !== first))
  const third = draw(PIECES.filter((p) => p.kind !== first && p.kind !== second))
  return [first, second, third]
}

// ───────────── Lo que se mueve ─────────────

const phase = (p: Piece) => p.id * 733

/** Corrimiento horizontal del carro (0..2) en el momento t (ms). */
export const cartOffset = (p: Piece, t: number): number => 1 + Math.sin(((t + phase(p)) / 1900) * Math.PI)
/** Posición de la sierra a lo largo del riel (0..1). */
export const sawAt = (p: Piece, t: number): number => 0.5 + 0.5 * Math.sin(((t + phase(p)) / 1300) * Math.PI)

const cycle = (p: Piece, t: number, total: number) => (((t + phase(p)) % total) + total) % total
export type Pulse = 'off' | 'warn' | 'on'
export function steamPulse(p: Piece, t: number): Pulse {
  const c = cycle(p, t, 3000)
  return c < 1300 ? 'on' : c > 2500 ? 'warn' : 'off'
}
export function sparkPulse(p: Piece, t: number): Pulse {
  const c = cycle(p, t, 2600)
  return c < 1000 ? 'on' : c > 2050 ? 'warn' : 'off'
}
/** El caño sopla hacia el lado con más lugar. */
export const steamDir = (p: Piece): 1 | -1 => (p.x + 2 <= W / 2 ? 1 : -1)

export const PLANK_HOLD_MS = 520
export const PLANK_BACK_MS = 3_200
/** ¿La tabla está puesta? `brokenAt` = cuándo la pisaron. */
export function plankSolid(brokenAt: number | undefined, t: number): boolean {
  if (brokenAt === undefined) return true
  const d = t - brokenAt
  return d < PLANK_HOLD_MS || d > PLANK_BACK_MS
}

/** Altura del agua a los `t` ms de empezada la trepada. */
export function tideAt(t: number, level: number, race: boolean): number {
  const wait = 5_500
  const speed = race ? 0.2 + level * 0.025 : 0.17 + level * 0.03
  return t < wait ? -0.6 : -0.6 + ((t - wait) / 1000) * speed
}

// ───────────── Física del personaje ─────────────

export const RUN = 5.4
export const GRAVITY = 28
export const JUMP_V = 12
export const SPRING_V = 18.5
const STEP = 1 / 120

export interface Climber {
  x: number
  y: number
  vx: number
  vy: number
  face: 1 | -1
  ground: boolean
  /** Pieza en la que está parado o colgado (0 = piso, −1 = compuerta). */
  on: number | null
  act: 'pie' | 'aire' | 'colgado' | 'red' | 'pared'
  /** Segundos que faltan: margen para saltar tarde, salto pedido antes de tocar, colgado, control. */
  coyote: number
  buffer: number
  hang: number
  lock: number
  held: boolean
}

export interface Pad {
  dx: number
  jump: boolean
}

export type Bump = 'salto' | 'pared' | 'resorte' | 'cae' | 'cuelga' | 'sube' | 'cabeza' | 'vapor'
export interface StepResult {
  bumps: Bump[]
  /** Pieza que lo lastimó (0 = agua). */
  dead: number | null
  /** Tabla que acaba de pisar. */
  plank: number | null
  exit: boolean
}

export interface WorldView {
  pieces: Piece[]
  /** Reloj compartido (ms). */
  t: number
  broken: Map<number, number>
  tide: number
  /** Otros personajes, para rebotar en la cabeza. */
  others: { x: number; y: number }[]
}

export function newClimber(x: number, y: number): Climber {
  return { x, y, vx: 0, vy: 0, face: 1, ground: false, on: null, act: 'aire', coyote: 0, buffer: 0, hang: 0, lock: 0, held: false }
}

interface Ledge {
  id: number
  x0: number
  x1: number
  y: number
  vx: number
}

/** Todo lo que se puede pisar en el momento t. Se atraviesa desde abajo. */
export function ledges(w: WorldView): Ledge[] {
  const out: Ledge[] = [
    { id: 0, x0: 0, x1: W, y: FLOOR_Y, vx: 0 },
    { id: -1, x0: EXIT_X[0] - 0.4, x1: EXIT_X[1] + 0.4, y: EXIT_Y, vx: 0 },
  ]
  for (const p of w.pieces) {
    const top = p.y + 0.62
    if (p.kind === 'viga') out.push({ id: p.id, x0: p.x, x1: p.x + 3, y: top, vx: 0 })
    else if (p.kind === 'tabla') {
      if (plankSolid(w.broken.get(p.id), w.t)) out.push({ id: p.id, x0: p.x, x1: p.x + 2, y: top, vx: 0 })
    } else if (p.kind === 'carro') {
      const x = p.x + cartOffset(p, w.t)
      out.push({ id: p.id, x0: x, x1: x + 2, y: top, vx: (cartOffset(p, w.t + 16) - cartOffset(p, w.t)) / 0.016 })
    }
  }
  return out
}

const HALF = PLAYER_W / 2

export function stepClimber(c: Climber, pad: Pad, dt: number, w: WorldView): StepResult {
  const res: StepResult = { bumps: [], dead: null, plank: null, exit: false }
  if (pad.jump && !c.held) c.buffer = 0.13
  // Soltar el botón corta el salto: tocar poco salta poco.
  if (!pad.jump && c.held && c.vy > 5 && c.act === 'aire' && c.lock <= 0) c.vy *= 0.5
  c.held = pad.jump
  const n = Math.max(1, Math.min(12, Math.ceil(dt / STEP)))
  for (let i = 0; i < n && res.dead === null; i++) tick(c, pad, dt / n, w, res)
  return res
}

function tick(c: Climber, pad: Pad, dt: number, w: WorldView, res: StepResult): void {
  const list = ledges(w)
  c.buffer = Math.max(0, c.buffer - dt)
  c.coyote = Math.max(0, c.coyote - dt)
  c.lock = Math.max(0, c.lock - dt)
  if (Math.abs(pad.dx) > 0.2 && c.lock <= 0) c.face = pad.dx > 0 ? 1 : -1

  // Colgado del borde: un instante y sube solo (o al toque, si saltás).
  if (c.act === 'colgado') {
    const l = list.find((o) => o.id === c.on)
    if (!l) c.act = 'aire'
    else {
      c.x += l.vx * dt
      c.y = l.y - PLAYER_H + 0.12
      c.vx = c.vy = 0
      c.hang -= dt
      if (c.buffer > 0 || c.hang <= 0) {
        c.act = 'aire'
        c.vy = 9.2
        c.buffer = 0
        c.on = null
        res.bumps.push('sube')
      }
      hazards(c, w, res, dt)
      return
    }
  }

  // Red: se agarra al tocarla en el aire; mantener saltar sube.
  const net = w.pieces.find((p) => p.kind === 'red' && Math.abs(c.x - (p.x + 0.5)) < 0.62 && c.y + 0.8 > p.y && c.y + 0.35 < p.y + 4)
  if (net && c.lock <= 0 && (c.act === 'red' || (!c.ground && c.vy < 7))) {
    if (c.act !== 'red') res.bumps.push('cuelga')
    c.act = 'red'
    c.on = net.id
    c.ground = false
    c.vx = pad.dx * 2.6
    c.vy = pad.jump ? 5 : -0.7
    c.x += c.vx * dt
    c.y += c.vy * dt
    if (c.y + 0.42 >= net.y + 4) {
      // Arriba de todo: impulso para soltarse.
      c.act = 'aire'
      c.vy = 10.5
      c.lock = 0.22
      res.bumps.push('salto')
    }
    clampX(c)
    hazards(c, w, res, dt)
    return
  }
  if (c.act === 'red') {
    c.act = 'aire'
    if (pad.jump) c.vy = Math.max(c.vy, 8)
    c.lock = 0.12
  }

  // Correr: arranca y frena rápido, un poco menos en el aire.
  const target = pad.dx * RUN
  const acc = c.ground ? 62 : c.lock > 0 ? 8 : 40
  c.vx += Math.max(-acc * dt, Math.min(acc * dt, target - c.vx))
  c.vy = Math.max(-17, c.vy - GRAVITY * (c.vy < 0 ? 1.12 : 1) * dt)

  // Pared del hueco: resbala despacio y permite saltar para el otro lado.
  const wall = c.x <= HALF + 0.02 && pad.dx < -0.2 ? -1 : c.x >= W - HALF - 0.02 && pad.dx > 0.2 ? 1 : 0
  if (!c.ground && wall && c.vy < 0) {
    c.vy = Math.max(c.vy, -2.4)
    c.act = 'pared'
  } else if (c.act === 'pared') c.act = 'aire'

  if (c.buffer > 0) {
    if (c.ground || c.coyote > 0) {
      c.vy = JUMP_V
      c.buffer = c.coyote = 0
      c.ground = false
      c.act = 'aire'
      c.on = null
      res.bumps.push('salto')
    } else if (wall) {
      c.vy = JUMP_V * 0.96
      c.vx = -wall * RUN * 1.05
      c.face = wall > 0 ? -1 : 1
      c.lock = 0.2
      c.buffer = 0
      c.act = 'aire'
      res.bumps.push('pared')
    }
  }

  const prevY = c.y
  if (c.ground && c.on !== null) {
    const l = list.find((o) => o.id === c.on)
    if (l) c.x += l.vx * dt
  }
  c.x += c.vx * dt
  c.y += c.vy * dt
  clampX(c)

  // Apoyarse: solo cayendo y si los pies estaban arriba del borde.
  const was = c.ground
  c.ground = false
  if (c.vy <= 0) {
    let best: Ledge | null = null
    for (const l of list) {
      if (c.x + HALF * 0.75 < l.x0 || c.x - HALF * 0.75 > l.x1) continue
      if (prevY >= l.y - 0.09 && c.y <= l.y + 0.001 && (!best || l.y > best.y)) best = l
    }
    if (best) {
      if (!was && c.vy < -7) res.bumps.push('cae')
      c.y = best.y
      c.vy = 0
      c.ground = true
      c.act = 'pie'
      c.on = best.id
      c.coyote = 0.1
      const p = w.pieces.find((o) => o.id === best!.id)
      if (p?.kind === 'tabla' && w.broken.get(p.id) === undefined) res.plank = p.id
      if (p?.kind === 'tabla' && w.t - (w.broken.get(p.id) ?? w.t) > PLANK_BACK_MS) res.plank = p.id
      if (best.id === -1) res.exit = true
    }
  }
  if (!c.ground) {
    if (was) {
      c.act = 'aire'
      c.on = null
    }
    // Casi llega: se cuelga del borde.
    if (c.vy <= 0 && c.vy > -11 && c.lock <= 0 && c.act !== 'pared') {
      const hands = c.y + PLAYER_H
      for (const l of list) {
        if (l.id === 0) continue
        const near = c.x + HALF + 0.2 > l.x0 && c.x - HALF - 0.2 < l.x1
        if (near && hands >= l.y && hands < l.y + 0.34) {
          c.act = 'colgado'
          c.on = l.id
          c.hang = 0.2
          c.x = Math.max(l.x0 + 0.1, Math.min(l.x1 - 0.1, c.x))
          c.vx = c.vy = 0
          res.bumps.push('cuelga')
          return
        }
      }
    }
    // Rebotar en la cabeza de otra persona da un salto extra.
    if (c.vy < 0) {
      for (const o of w.others) {
        if (Math.abs(o.x - c.x) < 0.6 && prevY >= o.y + PLAYER_H - 0.25 && c.y <= o.y + PLAYER_H + 0.05) {
          c.vy = 14.2
          res.bumps.push('cabeza')
        }
      }
    }
  }
  hazards(c, w, res, dt)
}

function clampX(c: Climber): void {
  if (c.x < HALF) {
    c.x = HALF
    c.vx = Math.max(0, c.vx)
  }
  if (c.x > W - HALF) {
    c.x = W - HALF
    c.vx = Math.min(0, c.vx)
  }
}

function hazards(c: Climber, w: WorldView, res: StepResult, dt: number): void {
  if (c.y + PLAYER_H * 0.45 < w.tide) {
    res.dead = 0
    return
  }
  const cx = c.x
  const cy = c.y + PLAYER_H * 0.5
  for (const p of w.pieces) {
    if (p.kind === 'resorte') {
      if (c.vy <= 0 && Math.abs(cx - (p.x + 0.5)) < 0.72 && c.y > p.y + 0.15 && c.y < p.y + 0.78) {
        c.vy = SPRING_V
        c.ground = false
        c.act = 'aire'
        c.on = null
        c.coyote = 0
        c.lock = 0.05
        res.bumps.push('resorte')
      }
    } else if (p.kind === 'clavos') {
      if (Math.abs(cx - (p.x + 0.5)) < 0.62 && c.y < p.y + 0.62 && c.y + PLAYER_H > p.y + 0.1) res.dead = p.id
    } else if (p.kind === 'sierra') {
      const sx = p.x + 0.6 + sawAt(p, w.t) * 2.8
      if (Math.hypot(cx - sx, (cy - (p.y + 0.5)) * 0.8) < 0.78) res.dead = p.id
    } else if (p.kind === 'cable') {
      if (sparkPulse(p, w.t) === 'on' && cx > p.x + 0.1 && cx < p.x + 2.9 && c.y < p.y + 0.72 && c.y + PLAYER_H > p.y + 0.3) res.dead = p.id
    } else if (p.kind === 'vapor') {
      const dir = steamDir(p)
      const x0 = dir > 0 ? p.x + 0.8 : p.x
      if (steamPulse(p, w.t) === 'on' && cx > x0 && cx < x0 + 3.2 && c.y < p.y + 0.95 && c.y + PLAYER_H > p.y + 0.05) {
        c.vx += dir * 120 * dt
        c.vx = Math.max(-11, Math.min(11, c.vx))
        c.vy = Math.max(c.vy, -1)
        c.lock = Math.max(c.lock, 0.06)
        if (c.act === 'colgado' || c.act === 'red') c.act = 'aire'
        if (!res.bumps.includes('vapor')) res.bumps.push('vapor')
      }
    }
    if (res.dead !== null) return
  }
}

// ───────────── Red ─────────────

export type ClimbPhase = 'armar' | 'cuenta' | 'trepar' | 'puntos'

export interface ClimberSnap {
  /** Orden y color. */
  i: number
  x: number
  y: number
  vx: number
  vy: number
  f: 1 | -1
  a: Climber['act']
  /** 0 = juega, 1 = esperando volver (o en burbuja), 2 = llegó, 3 = quedó afuera. */
  st: 0 | 1 | 2 | 3
  /** ms para volver. */
  back: number
  pts: number
  falls: number
  hand: (PieceKind | null)[]
  ok: 0 | 1
  /** Pieza que está por poner: [índice de tipo, x, y]. */
  cur: [number, number, number] | null
}

export interface ClimbSnapshot {
  phase: ClimbPhase
  /** ms que faltan en esta fase (−1 = sin límite). */
  left: number
  /** Momento (reloj del servidor) en que empezó a subir. */
  from: number
  round: number
  lives: number
  pieces: [number, number, number, number, number][]
  broken: [number, number][]
  ord: string[]
  players: Record<string, ClimberSnap>
}

export const packPieces = (list: Piece[]): ClimbSnapshot['pieces'] =>
  list.map((p) => [p.id, PIECES.findIndex((d) => d.kind === p.kind), p.x, p.y, p.by])
export const unpackPieces = (list: ClimbSnapshot['pieces']): Piece[] =>
  list.map(([id, k, x, y, by]) => ({ id, kind: PIECES[k].kind, x, y, by }))
