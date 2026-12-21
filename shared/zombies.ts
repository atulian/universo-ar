// Zombie Table Defense: reglas compartidas por la simulación (servidor) y la escena (cliente).
// Unidades: metros y segundos, en el sistema del área de juego (Y = normal de la mesa).
// El mapa se genera igual en el servidor y en cada teléfono a partir de (ancho, fondo, semilla).

// ───────────── Zombies ─────────────

export type ZType = 'walker' | 'runner' | 'brute' | 'bloater' | 'mutant' | 'larva' | 'boss'

/** Orden fijo: el índice viaja en las instantáneas. */
export const Z_TYPES: ZType[] = ['walker', 'runner', 'brute', 'bloater', 'mutant', 'larva', 'boss']

export interface ZDef {
  type: ZType
  name: string
  hp: number
  /** Velocidad de avance (m/s). */
  speed: number
  /** Radio de colisión en el plano (m). */
  radius: number
  height: number
  points: number
  /** Infección que suma al llegar al centro (%). */
  infection: number
  /** Cuánto ocupa de la superficie (para el porcentaje de ocupación). */
  weight: number
}

export const ZDEFS: Record<ZType, ZDef> = {
  walker: { type: 'walker', name: 'Común', hp: 3, speed: 0.03, radius: 0.0135, height: 0.048, points: 10, infection: 7, weight: 1 },
  runner: { type: 'runner', name: 'Corredor', hp: 2, speed: 0.075, radius: 0.012, height: 0.046, points: 15, infection: 5, weight: 0.8 },
  brute: { type: 'brute', name: 'Resistente', hp: 16, speed: 0.017, radius: 0.02, height: 0.066, points: 40, infection: 14, weight: 2.5 },
  bloater: { type: 'bloater', name: 'Explosivo', hp: 4, speed: 0.021, radius: 0.018, height: 0.05, points: 25, infection: 10, weight: 1.6 },
  mutant: { type: 'mutant', name: 'Mutante', hp: 9, speed: 0.029, radius: 0.0155, height: 0.056, points: 35, infection: 9, weight: 1.5 },
  larva: { type: 'larva', name: 'Cría', hp: 1, speed: 0.055, radius: 0.0095, height: 0.022, points: 5, infection: 3, weight: 0.4 },
  boss: { type: 'boss', name: 'Coloso', hp: 140, speed: 0.012, radius: 0.036, height: 0.13, points: 500, infection: 45, weight: 8 },
}

export const BLOATER_BLAST = { radius: 0.07, damage: 5 }
export const MUTANT_SPLIT = 3
export const MUTANT_FAST_SPEED = 0.046
/** Crías que salen del centro cada vez que un zombie lo alcanza. */
export const INFECT_SPAWN = 2

/** Banderas de estado en la instantánea. */
export const ZF = { frozen: 1, burning: 2, enraged: 4, stunned: 8, spawned: 16 } as const

/** Animación actual (la elige el servidor, el cliente la interpola). */
export const ZA = { walk: 0, run: 1, attack: 2, emerge: 3, idle: 4, roar: 5, slam: 6, charge: 7 } as const

// ───────────── Armas ─────────────

export type WeaponId = 'pistol' | 'shotgun' | 'rifle' | 'grenade' | 'flamer' | 'tesla' | 'freeze' | 'mine'

export interface WeaponDef {
  id: WeaponId
  name: string
  unlockWave: number
  cooldownMs: number
  damage: number
  /** Velocidad del proyectil (m/s). 0 = instantáneo. */
  speed: number
  range: number
  pellets?: number
  /** Dispersión (rad). */
  spread?: number
  charges?: number
  rechargeMs?: number
  /** Radio de daño en área (m). */
  radius?: number
  /** Dispara solo mientras se mantiene apretado (si no, un disparo por toque). */
  auto: boolean
  color: string
}

export const WEAPONS: WeaponDef[] = [
  { id: 'pistol', name: 'Pistola', unlockWave: 1, cooldownMs: 240, damage: 1, speed: 2.8, range: 0.75, spread: 0.01, auto: true, color: '#ffe08a' },
  { id: 'shotgun', name: 'Escopeta', unlockWave: 1, cooldownMs: 760, damage: 0.8, speed: 2.4, range: 0.34, pellets: 6, spread: 0.17, auto: true, color: '#ffb347' },
  { id: 'rifle', name: 'Rifle', unlockWave: 2, cooldownMs: 105, damage: 0.6, speed: 3.4, range: 0.85, spread: 0.03, auto: true, color: '#9ff0ff' },
  { id: 'grenade', name: 'Granadas', unlockWave: 3, cooldownMs: 600, damage: 5, speed: 0.9, range: 0.55, charges: 3, rechargeMs: 5000, radius: 0.075, auto: false, color: '#9aff6b' },
  { id: 'flamer', name: 'Lanzallamas', unlockWave: 4, cooldownMs: 90, damage: 0.32, speed: 0, range: 0.17, spread: 0.36, auto: true, color: '#ff7a1a' },
  { id: 'tesla', name: 'Rayo', unlockWave: 5, cooldownMs: 850, damage: 2.6, speed: 0, range: 0.5, auto: true, color: '#7fd8ff' },
  { id: 'freeze', name: 'Congelante', unlockWave: 6, cooldownMs: 380, damage: 0.4, speed: 2.0, range: 0.6, radius: 0.035, auto: true, color: '#c8f6ff' },
  { id: 'mine', name: 'Explosivos', unlockWave: 7, cooldownMs: 500, damage: 7, speed: 0, range: 0.6, charges: 2, rechargeMs: 9000, radius: 0.09, auto: false, color: '#ff4d4d' },
]

export const WEAPON_INDEX: Record<WeaponId, number> = Object.fromEntries(WEAPONS.map((w, i) => [w.id, i])) as Record<WeaponId, number>

export const FLAME = { fuelUse: 28, fuelRegen: 16, burnDps: 0.6, burnMs: 2500 }
export const TESLA = { chain: 4, falloff: 0.75, hop: 0.085 }
export const FREEZE = { slow: 0.25, ms: 3500 }
export const MINE = { trigger: 0.03, armMs: 600, lifeMs: 20000, max: 3 }
export const GRENADE_GRAVITY = 1.6
export const PROJECTILE_RADIUS = 0.004
/** Los zombies congelados reciben más daño. */
export const FROZEN_DAMAGE = 1.5

/** Habilidad especial: se carga con bajas. Dos especiales juntas forman la onda combinada. */
export const SPECIAL = {
  perKill: 3,
  perCombo: 6,
  radius: 0.16,
  damage: 7,
  stunMs: 900,
  comboWindowMs: 3000,
  comboDamage: 3,
  comboCure: 15,
  comboStunMs: 1600,
}

/** Dos jugadores distintos dañan al mismo zombie en esta ventana: combo. */
export const COMBO_WINDOW_MS = 1500

// ───────────── Defensores (personajes de los jugadores) ─────────────

export const DEFENDER = {
  ringRadius: 0.1,
  speed: 0.32,
  height: 0.05,
  /** Altura de la boca del arma. */
  muzzle: 0.034,
  /** Distancia a la que un zombie lo agarra. */
  reach: 0.02,
  /** Tiempo sin poder disparar cuando lo agarran o lo aturde el jefe. */
  grabMs: 800,
  grabCooldownMs: 2200,
}

// ───────────── Mejoras temporales (caen de algunos zombies) ─────────────

export type ItemKind = 'rapid' | 'power' | 'repair'
export const ITEM_KINDS: ItemKind[] = ['rapid', 'power', 'repair']
export const ITEMS = {
  dropChance: 0.05,
  lifeMs: 12000,
  buffMs: 10000,
  /** Fuego rápido: multiplica el tiempo entre disparos. */
  rapid: 0.55,
  /** Munición potenciada: multiplica el daño. */
  power: 1.8,
  /** Reparación: barricadas como nuevas y menos infección. */
  repairCure: 10,
  pickRadius: 0.03,
}
export const BUFF = { rapid: 1, power: 2 } as const

// ───────────── Cartas de mejora (se elige una entre oleadas) ─────────────

export type PerkId = 'dmg' | 'rate' | 'pierce' | 'crit' | 'boom' | 'nade' | 'adren' | 'fire' | 'heal' | 'fort'

export interface PerkDef {
  id: PerkId
  name: string
  text: string
  /** Cuántas veces se puede elegir. */
  max: number
  /** La elige uno y beneficia a todo el equipo. */
  team?: boolean
}

export const PERKS: PerkDef[] = [
  { id: 'dmg', name: 'Calibre pesado', text: '+25 % de daño con todas las armas', max: 4 },
  { id: 'rate', name: 'Gatillo rápido', text: 'Disparás un 18 % más rápido', max: 4 },
  { id: 'pierce', name: 'Balas perforantes', text: 'Cada bala atraviesa un zombie más', max: 2 },
  { id: 'crit', name: 'Tiro certero', text: '15 % de tiros críticos que hacen el triple', max: 3 },
  { id: 'boom', name: 'Carga explosiva', text: 'Tus bajas explotan a veces y arrastran a otros', max: 3 },
  { id: 'nade', name: 'Granadero', text: '+1 granada y +1 explosivo; recargan antes', max: 2 },
  { id: 'adren', name: 'Adrenalina', text: 'El ataque especial se carga un 40 % más rápido', max: 2 },
  { id: 'fire', name: 'Balas incendiarias', text: 'Tus balas prenden fuego a los zombies', max: 1 },
  { id: 'heal', name: 'Purificar', text: 'Baja 25 puntos la infección del centro', max: 9, team: true },
  { id: 'fort', name: 'Refuerzos', text: 'Barricadas nuevas y más resistentes', max: 9, team: true },
]
export const PERK_INDEX: Record<PerkId, number> = Object.fromEntries(PERKS.map((p, i) => [p.id, i])) as Record<PerkId, number>

export const CARDS = {
  choices: 3,
  /** Tiempo para elegir; si no elige, se asigna una al azar. */
  pickMs: 11000,
  /** Cuando todos eligieron, la oleada arranca enseguida. */
  afterAllMs: 1600,
  dmg: 0.25,
  rate: 0.18,
  crit: 0.15,
  critMult: 3,
  boom: 0.2,
  boomRadius: 0.06,
  boomDamage: 4,
  nadeRecharge: 0.7,
  adren: 0.4,
  burnMs: 1800,
  heal: 25,
  fortHp: 1.5,
}

// ───────────── Jefe ─────────────

export const BOSS = {
  /** Fases por vida restante. */
  phase2: 0.66,
  phase3: 0.33,
  roarEveryMs: 7000,
  roarSummon: 3,
  chargeEveryMs: 6000,
  chargeSpeed: 0.08,
  chargeMs: 900,
  slamEveryMs: 5200,
  slamRadius: 0.15,
  slamStunMs: 1200,
  /** Si llega al centro no desaparece: se queda infectando hasta que lo maten. */
  pitInfectPerSec: 3.5,
  pitSpawnMs: 2500,
}

// ───────────── Centro e infección ─────────────

export const PIT_RADIUS = 0.045
export const PLAZA_RADIUS = 0.08
export const INFECTION_DECAY = 0.25 // %/s cuando no hay zombies en el centro
export const WAVE_COUNT = 10
export const COUNTDOWN_MS = 3000
export const BREAK_MS = 5500
export const BOSS_INTRO_MS = 2600

/** Capacidad de la superficie (suma de pesos que la ocupa por completo). */
export function capacityFor(w: number, d: number): number {
  return Math.round(Math.max(40, Math.min(95, 120 * w * d)))
}

// ───────────── Oleadas ─────────────

export interface WaveDef {
  n: number
  counts: Partial<Record<ZType, number>>
  boss?: { hp: number; scale: number; name: string }
  /** Intervalo entre grupos (ms). */
  interval: number
}

const BASE_WAVES: Omit<WaveDef, 'n'>[] = [
  { counts: { walker: 8 }, interval: 1900 },
  { counts: { walker: 11, runner: 3 }, interval: 1700 },
  { counts: { walker: 13, runner: 5, brute: 1 }, interval: 1500 },
  { counts: { walker: 14, runner: 7, brute: 2, bloater: 3 }, interval: 1350 },
  { counts: { walker: 12, runner: 5 }, boss: { hp: 55, scale: 0.78, name: 'Carnicero' }, interval: 1600 },
  { counts: { walker: 18, runner: 10, brute: 3, bloater: 4, mutant: 3 }, interval: 1100 },
  { counts: { walker: 22, runner: 12, brute: 4, bloater: 5, mutant: 4 }, interval: 1000 },
  { counts: { walker: 24, runner: 14, brute: 5, bloater: 6, mutant: 5 }, interval: 900 },
  { counts: { walker: 28, runner: 16, brute: 6, bloater: 6, mutant: 6 }, interval: 820 },
  { counts: { walker: 18, runner: 12, brute: 4, mutant: 3 }, boss: { hp: 135, scale: 1, name: 'Coloso' }, interval: 1100 },
]

/** Oleada `n` (1..10) ajustada a la cantidad de jugadores. */
export function waveDef(n: number, players: number): WaveDef {
  const base = BASE_WAVES[Math.max(0, Math.min(BASE_WAVES.length - 1, n - 1))]
  const p = Math.max(1, players)
  const f = 0.25 + 0.6 * p
  const counts: Partial<Record<ZType, number>> = {}
  for (const [t, c] of Object.entries(base.counts)) counts[t as ZType] = Math.max(1, Math.round((c ?? 0) * f))
  return {
    n,
    counts,
    boss: base.boss ? { ...base.boss, hp: Math.round(base.boss.hp * (0.35 + 0.55 * p)) } : undefined,
    interval: Math.round(base.interval / (0.85 + 0.15 * p)),
  }
}

export function weaponsForWave(n: number): WeaponId[] {
  return WEAPONS.filter((w) => w.unlockWave <= n).map((w) => w.id)
}

// ───────────── Mapa: ciudad en ruinas ─────────────

export type ObstacleKind = 'building' | 'ruin' | 'car' | 'container' | 'barricade' | 'rubble'

export interface Obstacle {
  id: number
  kind: ObstacleKind
  /** Centro y tamaño (rectángulo alineado con los ejes del área). */
  x: number
  z: number
  w: number
  d: number
  h: number
  /** Variante visual (color, forma). */
  v: number
  /** Giro visual leve (no afecta la colisión). */
  rot: number
  /** Vida (solo barricadas). */
  hp?: number
}

export interface Gate {
  x: number
  z: number
  /** Dirección hacia adentro. */
  dx: number
  dz: number
}

export interface Prop {
  kind: 'lamp' | 'barrel' | 'hydrant' | 'sign' | 'debris'
  x: number
  z: number
  rot: number
  v: number
}

/** Garrafas y autos que explotan al recibir disparos (arrastran a los zombies cercanos). */
export interface Explosive {
  id: number
  kind: 'tank' | 'car'
  x: number
  z: number
  /** Autos: el obstáculo que representan (queda como chatarra quemada). */
  ob?: number
}

export const EXPLOSIVE = {
  /** Garrafa: dos tiros. Vuelve a aparecer en cada oleada. */
  tank: { hp: 2, radius: 0.085, damage: 9, hitR: 0.011, h: 0.024 },
  /** Auto: aguanta más y explota una sola vez por partida. */
  car: { hp: 9, radius: 0.11, damage: 12, hitR: 0.02, h: 0.022 },
  /** Demora de la reacción en cadena entre explosivos (ms). */
  chainMs: 140,
}

export interface CityMap {
  w: number
  d: number
  seed: number
  obstacles: Obstacle[]
  gates: Gate[]
  props: Prop[]
  explosives: Explosive[]
  /** Calles (rectángulos) para dibujar el asfalto. */
  streets: { x: number; z: number; w: number; d: number }[]
}

export const BARRICADE_HP = 14
const MIN_W = 0.6
const MIN_D = 0.4

/** Tamaño del mapa para un área calibrada (nunca menor que el mínimo jugable). */
export function mapSize(area: [number, number]): [number, number] {
  return [Math.max(MIN_W, Math.min(2.4, area[0])), Math.max(MIN_D, Math.min(2.4, area[1]))]
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Genera la ciudad: avenidas en cruz hasta la plaza central, calles secundarias,
 * manzanas con edificios (bajos cerca del centro, altos en los bordes), ruinas,
 * autos abandonados, contenedores y barricadas que no cierran del todo el paso.
 */
export function generateCity(w: number, d: number, seed: number): CityMap {
  const rnd = mulberry32(seed)
  const hx = w / 2
  const hz = d / 2
  const AV = 0.064 // ancho de avenida
  const ST = 0.048 // ancho de calle secundaria
  const SIDE = 0.006 // vereda
  const obstacles: Obstacle[] = []
  const props: Prop[] = []
  const tanks: [number, number][] = []
  let nextId = 1

  // Calles en X (horizontales) y en Z (verticales): posiciones de su eje.
  const xLines: { at: number; width: number }[] = [{ at: 0, width: AV }]
  const zLines: { at: number; width: number }[] = [{ at: 0, width: AV }]
  const spacingX = 0.22
  const spacingZ = 0.19
  for (let k = 1; k * spacingX < hx - 0.06; k++) {
    zLines.push({ at: k * spacingX + (rnd() - 0.5) * 0.02, width: ST }, { at: -k * spacingX + (rnd() - 0.5) * 0.02, width: ST })
  }
  for (let k = 1; k * spacingZ < hz - 0.06; k++) {
    xLines.push({ at: k * spacingZ + (rnd() - 0.5) * 0.02, width: ST }, { at: -k * spacingZ + (rnd() - 0.5) * 0.02, width: ST })
  }
  const streets = [
    ...xLines.map((l) => ({ x: 0, z: l.at, w, d: l.width })),
    ...zLines.map((l) => ({ x: l.at, z: 0, w: l.width, d })),
  ]

  const gates: Gate[] = []
  for (const l of xLines) {
    gates.push({ x: -hx + 0.012, z: l.at, dx: 1, dz: 0 }, { x: hx - 0.012, z: l.at, dx: -1, dz: 0 })
  }
  for (const l of zLines) {
    gates.push({ x: l.at, z: -hz + 0.012, dx: 0, dz: 1 }, { x: l.at, z: hz - 0.012, dx: 0, dz: -1 })
  }

  // Manzanas: rectángulos entre calles consecutivas.
  const xs = [-hx, ...zLines.map((l) => l.at).sort((a, b) => a - b), hx]
  const zs = [-hz, ...xLines.map((l) => l.at).sort((a, b) => a - b), hz]
  const halfW = (at: number, lines: { at: number; width: number }[]) => (lines.find((l) => l.at === at)?.width ?? 0) / 2
  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < zs.length - 1; j++) {
      let x0 = xs[i] + (i === 0 ? 0.004 : halfW(xs[i], zLines) + SIDE)
      let x1 = xs[i + 1] - (i === xs.length - 2 ? 0.004 : halfW(xs[i + 1], zLines) + SIDE)
      let z0 = zs[j] + (j === 0 ? 0.004 : halfW(zs[j], xLines) + SIDE)
      let z1 = zs[j + 1] - (j === zs.length - 2 ? 0.004 : halfW(zs[j + 1], xLines) + SIDE)
      // La plaza y el anillo de los defensores quedan libres: se recorta la manzana.
      const R = PLAZA_RADIUS + 0.045
      const nearX = Math.max(0, x0 > 0 ? x0 : x1 < 0 ? -x1 : 0)
      const nearZ = Math.max(0, z0 > 0 ? z0 : z1 < 0 ? -z1 : 0)
      if (Math.hypot(nearX, nearZ) < R) {
        const sx = x0 >= 0 ? 1 : -1
        const sz = z0 >= 0 ? 1 : -1
        const ax0 = sx > 0 ? Math.max(x0, R) : x0
        const ax1 = sx > 0 ? x1 : Math.min(x1, -R)
        const bz0 = sz > 0 ? Math.max(z0, R) : z0
        const bz1 = sz > 0 ? z1 : Math.min(z1, -R)
        const areaA = Math.max(0, ax1 - ax0) * (z1 - z0)
        const areaB = (x1 - x0) * Math.max(0, bz1 - bz0)
        if (areaA >= areaB) {
          x0 = ax0
          x1 = ax1
        } else {
          z0 = bz0
          z1 = bz1
        }
      }
      if (x1 - x0 < 0.03 || z1 - z0 < 0.03) continue
      const cx = (x0 + x1) / 2
      const cz = (z0 + z1) / 2
      const distC = Math.hypot(cx, cz)
      const edge = Math.min(1, distC / Math.hypot(hx, hz))
      const roll = rnd()
      if (roll < 0.14) {
        // Ruina: escombros y paredes rotas (bajos, se puede disparar por encima).
        obstacles.push({ id: nextId++, kind: 'ruin', x: cx, z: cz, w: (x1 - x0) * 0.8, d: (z1 - z0) * 0.8, h: 0.018 + rnd() * 0.02, v: Math.floor(rnd() * 4), rot: 0 })
        props.push({ kind: 'debris', x: cx + (rnd() - 0.5) * 0.03, z: cz + (rnd() - 0.5) * 0.03, rot: rnd() * 6.28, v: Math.floor(rnd() * 3) })
        continue
      }
      if (roll < 0.26) {
        // Playón: autos chocados y contenedores, con garrafas entre medio.
        const n = 1 + Math.floor(rnd() * 3)
        for (let c = 0; c < n; c++) {
          const horiz = rnd() < 0.5
          const car = rnd() < 0.6
          const cw = car ? (horiz ? CAR_L : CAR_W) : horiz ? 0.05 : 0.022
          const cd = car ? (horiz ? CAR_W : CAR_L) : horiz ? 0.022 : 0.05
          const px = x0 + cw / 2 + rnd() * Math.max(0, x1 - x0 - cw)
          const pz = z0 + cd / 2 + rnd() * Math.max(0, z1 - z0 - cd)
          if (obstacles.some((o) => overlap(o, px, pz, cw + 0.008, cd + 0.008))) continue
          const id = nextId++
          obstacles.push({ id, kind: car ? 'car' : 'container', x: px, z: pz, w: cw, d: cd, h: car ? CAR_H : 0.022, v: Math.floor(rnd() * 6), rot: car ? (rnd() - 0.5) * 0.5 : 0 })
        }
        if (rnd() < 0.7) tanks.push([(x0 + x1) / 2 + (rnd() - 0.5) * 0.02, (z0 + z1) / 2 + (rnd() - 0.5) * 0.02])
        continue
      }
      // Edificios: uno o dos por manzana según el tamaño.
      const splitX = x1 - x0 > 0.13 && rnd() < 0.7
      const splitZ = !splitX && z1 - z0 > 0.12 && rnd() < 0.6
      const parts: [number, number, number, number][] = []
      if (splitX) {
        const m = x0 + (x1 - x0) * (0.4 + rnd() * 0.2)
        parts.push([x0, m - 0.004, z0, z1], [m + 0.004, x1, z0, z1])
      } else if (splitZ) {
        const m = z0 + (z1 - z0) * (0.4 + rnd() * 0.2)
        parts.push([x0, x1, z0, m - 0.004], [x0, x1, m + 0.004, z1])
      } else parts.push([x0, x1, z0, z1])
      for (const [a0, a1, b0, b1] of parts) {
        const inset = 0.002 + rnd() * 0.006
        const bw = a1 - a0 - inset * 2
        const bd = b1 - b0 - inset * 2
        if (bw < 0.025 || bd < 0.025) continue
        // Bajos cerca del centro y más altos en los bordes: no tapan la acción.
        const tall = 0.045 + edge * 0.06 + rnd() * 0.025
        const ruined = rnd() < 0.35
        obstacles.push({
          id: nextId++,
          kind: 'building',
          x: (a0 + a1) / 2,
          z: (b0 + b1) / 2,
          w: bw,
          d: bd,
          h: Math.min(0.12, ruined ? tall * 0.6 : tall),
          v: Math.floor(rnd() * 6) + (ruined ? 10 : 0),
          rot: 0,
        })
      }
    }
  }

  // Autos abandonados sobre las avenidas, contra el cordón (dejan pasar por el otro carril).
  const carCount = Math.round(2 + w * d * 10)
  for (let c = 0, tries = 0; c < carCount && tries < 200; tries++) {
    const alongX = rnd() < 0.5
    const line = alongX ? xLines[0] : zLines[0]
    const t = (rnd() * 2 - 1) * ((alongX ? hx : hz) - 0.06)
    if (Math.abs(t) < PLAZA_RADIUS + 0.06) continue
    const side = rnd() < 0.5 ? -1 : 1
    const off = line.at + side * (line.width / 2 - CAR_W / 2 - 0.002)
    const cx = alongX ? t : off
    const cz = alongX ? off : t
    const cw = alongX ? CAR_L : CAR_W
    const cd = alongX ? CAR_W : CAR_L
    if (obstacles.some((o) => overlap(o, cx, cz, cw + 0.03, cd + 0.03))) continue
    obstacles.push({ id: nextId++, kind: 'car', x: cx, z: cz, w: cw, d: cd, h: CAR_H, v: Math.floor(rnd() * 6), rot: (rnd() - 0.5) * 0.3 })
    c++
  }

  // Barricadas en las avenidas, a mitad de camino: cubren media calzada.
  for (const [dx, dz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    const r = PLAZA_RADIUS + 0.07 + rnd() * 0.03
    const side = rnd() < 0.5 ? -1 : 1
    const across = side * AV * 0.27
    const bx = dx * r + (dz !== 0 ? across : 0)
    const bz = dz * r + (dx !== 0 ? across : 0)
    const bw = dx !== 0 ? 0.012 : AV * 0.42
    const bd = dz !== 0 ? 0.012 : AV * 0.42
    if (Math.abs(bx) > hx - 0.04 || Math.abs(bz) > hz - 0.04) continue
    // Sin autos al lado: la barricada tiene que dejar paso por el otro carril.
    for (let k = obstacles.length - 1; k >= 0; k--) {
      const o = obstacles[k]
      if (o.kind === 'car' && Math.abs(o.x - bx) < 0.06 && Math.abs(o.z - bz) < 0.06) obstacles.splice(k, 1)
    }
    obstacles.push({ id: nextId++, kind: 'barricade', x: bx, z: bz, w: bw, d: bd, h: 0.014, v: Math.floor(rnd() * 2), rot: 0, hp: BARRICADE_HP })
  }

  // Detalles: faroles en esquinas, tachos con fuego, hidrantes, carteles.
  for (const zl of zLines) {
    for (const xl of xLines) {
      if (Math.hypot(zl.at, xl.at) < PLAZA_RADIUS + 0.02) continue
      if (rnd() < 0.55) {
        const sx = rnd() < 0.5 ? -1 : 1
        const sz = rnd() < 0.5 ? -1 : 1
        props.push({ kind: 'lamp', x: zl.at + sx * (zl.width / 2 + 0.003), z: xl.at + sz * (xl.width / 2 + 0.003), rot: 0, v: 0 })
      }
    }
  }
  for (let k = 0; k < Math.round(3 + w * d * 10); k++) {
    const s = streets[Math.floor(rnd() * streets.length)]
    const alongX = s.w > s.d
    const t = (rnd() * 2 - 1) * ((alongX ? hx : hz) - 0.04)
    if (Math.abs(t) < PLAZA_RADIUS + 0.03) continue
    const side = rnd() < 0.5 ? -1 : 1
    const off = (alongX ? s.z : s.x) + side * ((alongX ? s.d : s.w) / 2 + 0.002)
    const kind = (['tank', 'barrel', 'hydrant', 'sign'] as const)[Math.floor(rnd() * 4)]
    if (kind === 'tank') tanks.push([alongX ? t : off, alongX ? off : t])
    else props.push({ kind, x: alongX ? t : off, z: alongX ? off : t, rot: rnd() * 6.28, v: Math.floor(rnd() * 3) })
  }

  // Explosivos: garrafas (lejos del anillo de los defensores) y todos los autos.
  const explosives: Explosive[] = []
  for (const [x, z] of tanks) {
    if (Math.hypot(x, z) < PLAZA_RADIUS + 0.05) continue
    if (obstacles.some((o) => overlap(o, x, z, 0.012, 0.012))) continue
    if (explosives.some((e) => Math.hypot(e.x - x, e.z - z) < 0.03)) continue
    explosives.push({ id: nextId++, kind: 'tank', x, z })
  }
  for (const o of obstacles) if (o.kind === 'car') explosives.push({ id: nextId++, kind: 'car', x: o.x, z: o.z, ob: o.id })

  return { w, d, seed, obstacles, gates, props, streets, explosives }
}

/** Autos: largo, ancho y alto. */
const CAR_L = 0.05
const CAR_W = 0.023
const CAR_H = 0.019

function overlap(o: Obstacle, x: number, z: number, w: number, d: number): boolean {
  return Math.abs(o.x - x) * 2 < o.w + w && Math.abs(o.z - z) * 2 < o.d + d
}

// ───────────── Navegación: campo de flujo hacia el centro ─────────────

export const NAV_CELL = 0.01

export interface FlowField {
  nx: number
  nz: number
  x0: number
  z0: number
  /** Distancia al centro por celda (Infinity = bloqueada). */
  dist: Float32Array
  blocked: Uint8Array
}

/** Calcula el campo de flujo (Dijkstra 8-vecinos desde el pozo central). */
export function buildFlowField(map: CityMap, alive: (o: Obstacle) => boolean = () => true, pad = 0.005): FlowField {
  const nx = Math.ceil(map.w / NAV_CELL)
  const nz = Math.ceil(map.d / NAV_CELL)
  const x0 = -map.w / 2
  const z0 = -map.d / 2
  const n = nx * nz
  const blocked = new Uint8Array(n)
  for (const o of map.obstacles) {
    if (!alive(o)) continue
    const i0 = Math.max(0, Math.floor((o.x - o.w / 2 - pad - x0) / NAV_CELL))
    const i1 = Math.min(nx - 1, Math.floor((o.x + o.w / 2 + pad - x0) / NAV_CELL))
    const j0 = Math.max(0, Math.floor((o.z - o.d / 2 - pad - z0) / NAV_CELL))
    const j1 = Math.min(nz - 1, Math.floor((o.z + o.d / 2 + pad - z0) / NAV_CELL))
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) blocked[j * nx + i] = 1
  }
  const dist = new Float32Array(n).fill(Infinity)
  // Cola de prioridad simple (montículo binario) sobre índices.
  const heap: number[] = []
  const push = (idx: number) => {
    heap.push(idx)
    let c = heap.length - 1
    while (c > 0) {
      const p = (c - 1) >> 1
      if (dist[heap[p]] <= dist[heap[c]]) break
      ;[heap[p], heap[c]] = [heap[c], heap[p]]
      c = p
    }
  }
  const pop = () => {
    const top = heap[0]
    const last = heap.pop()!
    if (heap.length) {
      heap[0] = last
      let c = 0
      for (;;) {
        const l = c * 2 + 1
        const r = l + 1
        let m = c
        if (l < heap.length && dist[heap[l]] < dist[heap[m]]) m = l
        if (r < heap.length && dist[heap[r]] < dist[heap[m]]) m = r
        if (m === c) break
        ;[heap[m], heap[c]] = [heap[c], heap[m]]
        c = m
      }
    }
    return top
  }
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const cx = x0 + (i + 0.5) * NAV_CELL
      const cz = z0 + (j + 0.5) * NAV_CELL
      if (Math.hypot(cx, cz) <= PIT_RADIUS * 0.6) {
        const idx = j * nx + i
        blocked[idx] = 0
        dist[idx] = 0
        push(idx)
      }
    }
  }
  const D = Math.SQRT2
  while (heap.length) {
    const idx = pop()
    const i = idx % nx
    const j = (idx - i) / nx
    const base = dist[idx]
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue
        const ii = i + di
        const jj = j + dj
        if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue
        const k = jj * nx + ii
        if (blocked[k]) continue
        // Sin cortar esquinas de obstáculos en diagonal.
        if (di && dj && (blocked[j * nx + ii] || blocked[jj * nx + i])) continue
        const nd = base + (di && dj ? D : 1)
        if (nd < dist[k]) {
          dist[k] = nd
          push(k)
        }
      }
    }
  }
  return { nx, nz, x0, z0, dist, blocked }
}

/** Dirección (unitaria) para avanzar hacia el centro desde (x, z). */
export function flowDir(f: FlowField, x: number, z: number): [number, number] {
  const i = Math.floor((x - f.x0) / NAV_CELL)
  const j = Math.floor((z - f.z0) / NAV_CELL)
  const at = (ii: number, jj: number) => (ii < 0 || jj < 0 || ii >= f.nx || jj >= f.nz ? Infinity : f.dist[jj * f.nx + ii])
  const here = at(i, j)
  if (!Number.isFinite(here)) {
    // Fuera del campo o dentro de un obstáculo: ir directo al centro.
    const l = Math.hypot(x, z) || 1
    return [-x / l, -z / l]
  }
  // Gradiente suavizado por diferencias centrales con los vecinos válidos.
  let gx = 0
  let gz = 0
  for (let dj = -1; dj <= 1; dj++) {
    for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue
      const v = at(i + di, j + dj)
      if (!Number.isFinite(v)) continue
      const diff = here - v
      const len = Math.hypot(di, dj)
      gx += (di / len) * diff
      gz += (dj / len) * diff
    }
  }
  const l = Math.hypot(gx, gz)
  if (l < 1e-6) {
    const k = Math.hypot(x, z) || 1
    return [-x / k, -z / k]
  }
  return [gx / l, gz / l]
}

/** Dirección hacia el centro de la celda vecina más cercana al pozo (para destrabarse en esquinas). */
export function flowNext(f: FlowField, x: number, z: number): [number, number] | null {
  const i = Math.floor((x - f.x0) / NAV_CELL)
  const j = Math.floor((z - f.z0) / NAV_CELL)
  let best = Infinity
  let bi = -1
  let bj = -1
  for (let dj = -1; dj <= 1; dj++) {
    for (let di = -1; di <= 1; di++) {
      const ii = i + di
      const jj = j + dj
      if (ii < 0 || jj < 0 || ii >= f.nx || jj >= f.nz) continue
      const v = f.dist[jj * f.nx + ii]
      if (v < best) {
        best = v
        bi = ii
        bj = jj
      }
    }
  }
  if (bi < 0) return null
  const cx = f.x0 + (bi + 0.5) * NAV_CELL - x
  const cz = f.z0 + (bj + 0.5) * NAV_CELL - z
  const l = Math.hypot(cx, cz)
  return l < 1e-6 ? null : [cx / l, cz / l]
}

export function cellBlocked(f: FlowField, x: number, z: number): boolean {
  const i = Math.floor((x - f.x0) / NAV_CELL)
  const j = Math.floor((z - f.z0) / NAV_CELL)
  if (i < 0 || j < 0 || i >= f.nx || j >= f.nz) return true
  return f.blocked[j * f.nx + i] === 1
}

// ───────────── Colisiones ─────────────

/** Segmento (a → b) contra caja alineada de piso a `h`. Devuelve t en [0,1] o null. */
export function segmentBox(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  o: { x: number; z: number; w: number; d: number; h: number },
  pad = 0,
): number | null {
  const min = [o.x - o.w / 2 - pad, -1, o.z - o.d / 2 - pad]
  const max = [o.x + o.w / 2 + pad, o.h + pad, o.z + o.d / 2 + pad]
  const a = [ax, ay, az]
  const d = [bx - ax, by - ay, bz - az]
  let t0 = 0
  let t1 = 1
  for (let k = 0; k < 3; k++) {
    if (Math.abs(d[k]) < 1e-9) {
      if (a[k] < min[k] || a[k] > max[k]) return null
    } else {
      let ta = (min[k] - a[k]) / d[k]
      let tb = (max[k] - a[k]) / d[k]
      if (ta > tb) [ta, tb] = [tb, ta]
      t0 = Math.max(t0, ta)
      t1 = Math.min(t1, tb)
      if (t0 > t1) return null
    }
  }
  return t0
}

/** Segmento contra el cuerpo de un zombie (cápsula vertical). Devuelve t en [0,1] o null. */
export function segmentCapsule(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cz: number,
  height: number,
  radius: number,
): number | null {
  // Muestreo fino del segmento: suficiente para proyectiles de pocos centímetros por paso.
  const len = Math.hypot(bx - ax, by - ay, bz - az)
  const steps = Math.max(2, Math.ceil(len / (radius * 0.5)))
  for (let s = 0; s <= steps; s++) {
    const t = s / steps
    const x = ax + (bx - ax) * t
    const y = ay + (by - ay) * t
    const z = az + (bz - az) * t
    const cy = Math.max(radius * 0.6, Math.min(height - radius * 0.4, y))
    if (Math.hypot(x - cx, y - cy, z - cz) <= radius) return t
  }
  return null
}

// ───────────── Red ─────────────

/** Valores por zombie en la instantánea (lista plana). */
export const Z_STRIDE = 8 // id, tipo, x(mm), z(mm), giro(centirad), vida(%), banderas, animación

export interface DefenderSnap {
  i: string
  x: number
  z: number
  /** Hacia dónde apunta (rad). */
  r: number
  /** Arma elegida (índice en WEAPONS). */
  w: number
  /** Carga de la especial (0..100). */
  sp: number
  /** Combustible del lanzallamas (0..100). */
  fu: number
  /** Cargas disponibles por arma (granadas, explosivos). */
  ch: number[]
  /** Está disparando (para la animación). */
  f: 0 | 1
  /** Agarrado o aturdido (no puede disparar). */
  s: 0 | 1
  /** Mejoras activas (BUFF). */
  bf: number
  /** Cartas elegidas: niveles en el orden de PERKS. */
  pk: number[]
}

export interface ZSnapshot {
  map: { w: number; d: number; seed: number }
  phase: 'countdown' | 'wave' | 'break' | 'over'
  wave: number
  /** Infección del centro (0..100). */
  inf: number
  /** Ocupación de la superficie (0..100). */
  occ: number
  z: number[]
  def: DefenderSnap[]
  scores: Record<string, number>
  team: number
  /** Barricadas: [id, vida %] (solo las que siguen en pie). */
  bar: number[]
  /** Explosivos: [id, x(mm), z(mm), armado] */
  mines: number[]
  /** Jefe en juego: id del zombie, vida (%), nombre, fase (1..3) y escala del modelo. */
  boss: { id: number; hp: number; name: string; phase: number; scale: number } | null
  /** ms hasta la próxima oleada (en pausa) o de cuenta regresiva. */
  next: number
  /** Zombies que quedan por aparecer en esta oleada. */
  left: number
  /** Mejoras en el piso: [id, tipo (ITEM_KINDS), x(mm), z(mm)] */
  it: number[]
  /** Armas habilitadas en esta oleada. */
  arms: number
  /** Explosivos del mapa: vida (%) en el orden de map.explosives; 0 = ya explotó. */
  ex: number[]
  /** Cartas ofrecidas en la pausa: por jugador, índices en PERKS (vacío si ya eligió). */
  cards: Record<string, number[]>
}
