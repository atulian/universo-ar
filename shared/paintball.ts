// Paintball: reglas compartidas entre el servidor y los teléfonos.
//
// No usa la hoja de marcadores: cada teléfono reconoce el cuerpo del rival en su cámara.
// Una mancha se guarda pegada a una PARTE del cuerpo (no a un punto de la pantalla):
//   part  parte del cuerpo
//   u, v  posición dentro de esa parte (−1..1 a lo ancho; a lo largo 0..1, y −1..1 en la cabeza)
//   side  0 = de frente, 1 = de espaldas
// Así cualquier teléfono que vea a esa persona puede dibujarla en el mismo lugar.

export const PART = {
  head: 0,
  torso: 1,
  upperArmL: 2,
  upperArmR: 3,
  foreArmL: 4,
  foreArmR: 5,
  thighL: 6,
  thighR: 7,
  shinL: 8,
  shinR: 9,
} as const

export const PART_COUNT = 10
export const PART_NAME = ['la cabeza', 'el pecho', 'el brazo', 'el brazo', 'el antebrazo', 'el antebrazo', 'la pierna', 'la pierna', 'la pierna', 'la pierna']

/** Superficie visible de cada parte, en torsos² (el largo del torso es la unidad). */
export const PART_AREA = [0.15, 0.7, 0.09, 0.09, 0.07, 0.07, 0.16, 0.16, 0.12, 0.12]
const TOTAL_AREA = 2 * PART_AREA.reduce((a, b) => a + b, 0)

export interface PaintWeapon {
  id: 'pistola' | 'rafaga' | 'escopeta' | 'bomba'
  name: string
  cooldown: number
  mag: number
  reload: number
  pellets: number
  /** Dispersión en torsos (radio). */
  spread: number
  damage: number
  /** Radio de la mancha, en torsos. */
  size: number
}

export const PAINT_WEAPONS: PaintWeapon[] = [
  { id: 'pistola', name: 'Pistola', cooldown: 260, mag: 12, reload: 1100, pellets: 1, spread: 0, damage: 12, size: 0.14 },
  { id: 'rafaga', name: 'Ráfaga', cooldown: 115, mag: 30, reload: 1900, pellets: 1, spread: 0.07, damage: 5, size: 0.095 },
  { id: 'escopeta', name: 'Escopeta', cooldown: 850, mag: 5, reload: 2100, pellets: 6, spread: 0.3, damage: 6, size: 0.09 },
  { id: 'bomba', name: 'Bomba', cooldown: 900, mag: 0, reload: 0, pellets: 9, spread: 0.45, damage: 6, size: 0.19 },
]
export const BOMB = 3
export const PAINT_HP = 100
export const KO_MS = 5000
export const SHIELD_MS = 2000
export const PAINT_COUNTDOWN_MS = 5000
export const KO_POINTS = 50
/** Carga de la bomba por punto de daño. */
export const BOMB_CHARGE = 1.1
/** Modo por rondas: cada caída cierra la ronda y la siguiente arranca con cuenta regresiva. */
export const ROUNDS_TO_WIN = 3
export const ROUND_PAUSE_MS = 2600
export const ROUND_COUNT_MS = 4000
export const MAX_SPLATS = 120

export function partMultiplier(part: number): number {
  return part === PART.head ? 2 : part === PART.torso ? 1 : 0.7
}

export interface Splat {
  id: number
  part: number
  u: number
  v: number
  side: number
  size: number
  seed: number
  /** Índice en `PaintSnapshot.ord` de quien disparó. */
  by: number
}

export const SPLAT_STRIDE = 8

export function packSplats(list: Splat[]): number[] {
  const out: number[] = []
  for (const s of list) out.push(s.id, s.part, Math.round(s.u * 100), Math.round(s.v * 100), s.side, Math.round(s.size * 1000), s.seed, s.by)
  return out
}

export function unpackSplats(a: number[]): Splat[] {
  const out: Splat[] = []
  for (let i = 0; i + SPLAT_STRIDE <= a.length; i += SPLAT_STRIDE) {
    out.push({ id: a[i], part: a[i + 1], u: a[i + 2] / 100, v: a[i + 3] / 100, side: a[i + 4], size: a[i + 5] / 1000, seed: a[i + 6], by: a[i + 7] })
  }
  return out
}

/** Pintura acumulada por parte y lado: cada mancha tapa una fracción de lo que queda limpio. */
export class Coverage {
  private clean = new Float64Array(PART_COUNT * 2).fill(1)
  add(s: Pick<Splat, 'part' | 'side' | 'size'>): void {
    const i = s.part * 2 + s.side
    this.clean[i] *= 1 - Math.min(0.6, (Math.PI * s.size * s.size * 0.7) / PART_AREA[s.part])
  }
  percent(): number {
    let painted = 0
    for (let i = 0; i < this.clean.length; i++) painted += PART_AREA[i >> 1] * (1 - this.clean[i])
    return Math.round((painted / TOTAL_AREA) * 100)
  }
}

export interface PaintPlayerSnap {
  hp: number
  /** Milisegundos que faltan para volver (0 = en juego). */
  ko: number
  /** Protegido al volver. */
  sh: 0 | 1
  score: number
  falls: number
  /** Veces que volteó al rival. */
  downs: number
  pct: number
  ammo: number[]
  /** Milisegundos de recarga que faltan, y de qué arma. */
  rl: number
  rw: number
  bomb: number
}

export interface PaintSnapshot {
  /** Ronda en curso (desde 1). */
  round: number
  phase: 'count' | 'play'
  /** Milisegundos restantes (cuenta regresiva o partida); −1 = sin límite. */
  left: number
  ord: string[]
  colors: string[]
  players: Record<string, PaintPlayerSnap>
  /** Lista completa de manchas por persona (viaja una vez por segundo). */
  splats?: Record<string, number[]>
}

/** Blanco de práctica de un jugador. */
export const targetId = (playerId: string): string => `blanco:${playerId}`

/** Colores de pintura: vivos y bien distintos entre sí. */
const PAINTS = ['#ff2d87', '#19c8ff', '#8dff2a', '#ffb300', '#8a4dff', '#ff5a2b', '#12d68b']

export function assignPaint(wanted: string[]): string[] {
  const out: string[] = []
  for (const w of wanted) {
    const vivid = /^#[0-9a-f]{6}$/i.test(w) && saturation(w) > 0.35
    const ok = vivid && out.every((c) => distance(c, w) > 0.55)
    out.push(ok ? w : (PAINTS.find((c) => out.every((o) => distance(c, o) > 0.55)) ?? PAINTS[0]))
  }
  return out
}

function rgb(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16)
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}
function saturation(h: string): number {
  const c = rgb(h)
  return Math.max(...c) - Math.min(...c)
}
function distance(a: string, b: string): number {
  const x = rgb(a)
  const y = rgb(b)
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2])
}
