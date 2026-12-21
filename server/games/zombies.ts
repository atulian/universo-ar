// Zombie Table Defense: simulación autoritativa.
// El servidor decide todo lo que importa: aparición y movimiento de los zombies, recorrido de cada
// proyectil con sus colisiones, daño, infección del centro, oleadas, jefes y puntajes.
// Los teléfonos solo mandan intenciones (apuntar y disparar a un punto, cambiar de arma, pararse
// en un lugar del anillo, usar la especial, juntar una mejora) y dibujan lo que el servidor cuenta.

import type { GameInput } from '../../shared/protocol'
import { getCharacter } from '../../shared/characters'
import {
  BARRICADE_HP,
  BLOATER_BLAST,
  BOSS,
  BOSS_INTRO_MS,
  BREAK_MS,
  BUFF,
  COMBO_WINDOW_MS,
  COUNTDOWN_MS,
  DEFENDER,
  FLAME,
  FREEZE,
  FROZEN_DAMAGE,
  GRENADE_GRAVITY,
  INFECTION_DECAY,
  INFECT_SPAWN,
  ITEMS,
  ITEM_KINDS,
  MINE,
  MUTANT_FAST_SPEED,
  MUTANT_SPLIT,
  NAV_CELL,
  PIT_RADIUS,
  PROJECTILE_RADIUS,
  SPECIAL,
  TESLA,
  WAVE_COUNT,
  WEAPONS,
  ZA,
  ZDEFS,
  ZF,
  Z_TYPES,
  buildFlowField,
  capacityFor,
  cellBlocked,
  flowDir,
  flowNext,
  generateCity,
  mapSize,
  segmentBox,
  segmentCapsule,
  waveDef,
  type CityMap,
  type DefenderSnap,
  type FlowField,
  type ItemKind,
  type Obstacle,
  type WeaponDef,
  type ZDef,
  type ZSnapshot,
  type ZType,
  CARDS,
  EXPLOSIVE,
  PERKS,
  PERK_INDEX,
  type Explosive,
  type PerkId,
} from '../../shared/zombies'
import type { GameContext, ServerGame, ServerGameFactory } from './types'

type Phase = ZSnapshot['phase']

interface Zombie {
  id: number
  type: ZType
  def: ZDef
  x: number
  z: number
  vx: number
  vz: number
  rot: number
  hp: number
  maxHp: number
  speed: number
  radius: number
  height: number
  bornAt: number
  emergeUntil: number
  frozenUntil: number
  burnUntil: number
  burnBy: string
  stunUntil: number
  /** Pausa por una acción (agarrar, rugir, golpear). */
  busyUntil: number
  anim: number
  animUntil: number
  enraged: boolean
  dead: boolean
  /** Crías: deambulan antes de volver al centro. */
  wanderX: number
  wanderZ: number
  wanderUntil: number
  /** Corredor: esquive lateral. */
  dodgeUntil: number
  dodgeX: number
  dodgeZ: number
  dodgeReadyAt: number
  zig: number
  /** Resistente: barricada que está rompiendo. */
  smash: number
  /** Últimos dos jugadores distintos que lo dañaron (para el combo). */
  hitA: string
  hitAAt: number
  hitB: string
  hitBAt: number
  /** De dónde vino el último golpe y con qué fuerza (para que el cliente lo haga volar). */
  srcX: number
  srcZ: number
  srcF: number
  boss: BossState | null
}

interface BossState {
  name: string
  scale: number
  phase: number
  nextRoar: number
  nextCharge: number
  nextSlam: number
  chargeUntil: number
  inPit: boolean
  nextPitSpawn: number
}

interface Projectile {
  id: number
  owner: string
  w: WeaponDef
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  travelled: number
  gravity: boolean
  mult: number
  /** Zombies que todavía puede atravesar (balas perforantes) y los que ya tocó. */
  pierce: number
  hitIds: number[]
}

interface Defender {
  id: string
  angle: number
  target: number
  /** El jugador eligió su lugar en el anillo (si no, se usa la posición de su teléfono). */
  standSet: boolean
  x: number
  z: number
  aim: number
  weapon: number
  sp: number
  fuel: number
  charges: number[]
  nextCharge: number[]
  lastFire: number[]
  firingUntil: number
  stunUntil: number
  grabReadyAt: number
  rapidUntil: number
  powerUntil: number
  lastSpecial: number
  /** Niveles de cada carta (orden de PERKS) y cartas ofrecidas en la pausa. */
  perks: number[]
  offer: number[]
}

interface Stats {
  shots: number
  hits: number
  kills: number
  combos: number
  bosses: number
  specials: number
}

interface Mine {
  id: number
  owner: string
  x: number
  z: number
  armAt: number
  dieAt: number
}

interface Item {
  id: number
  kind: ItemKind
  x: number
  z: number
  dieAt: number
}

interface Blast {
  x: number
  y: number
  z: number
  radius: number
  damage: number
  by: string
  kind: string
  stunMs: number
}

const ROUND = (v: number, k = 1000) => Math.round(v * k) / k
const TAU = Math.PI * 2

class ZombieGame implements ServerGame {
  private map!: CityMap
  private field!: FlowField
  private barHp = new Map<number, number>()
  private capacity = 60
  private hx = 0.45
  private hz = 0.3

  private phase: Phase = 'countdown'
  private phaseUntil = 0
  private wave = 0
  private infection = 0
  private occupancy = 0
  private lastArrival = -1e9
  private nextPitSpawn = 0
  private overAt = 0
  private outcome: 'victory' | 'defeat' = 'defeat'

  private zombies: Zombie[] = []
  private projectiles: Projectile[] = []
  private mines: Mine[] = []
  private items: Item[] = []
  private blasts: Blast[] = []
  /** Explosiones que llegan con demora (reacción en cadena). */
  private delayed: { at: number; b: Blast }[] = []
  private expl: { e: Explosive; hp: number }[] = []
  private defenders = new Map<string, Defender>()
  private scores = new Map<string, number>()
  private stats = new Map<string, Stats>()
  private nextId = 1

  /** Cola de grupos por aparecer en la oleada actual. */
  private queue: ZType[][] = []
  private nextGroupAt = 0
  private interval = 1500
  private activeGates: number[] = []
  private bossPending: { hp: number; scale: number; name: string; at: number } | null = null
  private readonly versus: boolean

  constructor(private ctx: GameContext) {
    this.versus = ctx.modeId === 'versus'
  }

  // ───────────── Ciclo de vida ─────────────

  start(): void {
    const cal = this.ctx.calibration()
    const [w, d] = mapSize(cal.size)
    this.hx = w / 2
    this.hz = d / 2
    this.map = generateCity(w, d, Math.floor(this.ctx.random() * 2 ** 31))
    for (const o of this.map.obstacles) if (o.kind === 'barricade') this.barHp.set(o.id, o.hp ?? BARRICADE_HP)
    this.expl = this.map.explosives.map((e) => ({ e, hp: EXPLOSIVE[e.kind].hp }))
    this.rebuildField()
    // Las puertas tapadas se corren hacia adentro hasta encontrar calle; las que no llegan al
    // centro por ningún camino se descartan (un zombie ahí quedaría trabado para siempre).
    this.map.gates = this.map.gates.flatMap((g) => {
      for (let k = 0; k < 8; k++) {
        const x = g.x + g.dx * k * 0.01
        const z = g.z + g.dz * k * 0.01
        if (!cellBlocked(this.field, x, z) && Number.isFinite(fieldDist(this.field, x, z))) return [{ ...g, x, z }]
      }
      return []
    })
    this.capacity = capacityFor(w, d)
    const now = this.ctx.now()
    this.phase = 'countdown'
    this.phaseUntil = now + COUNTDOWN_MS
    this.wave = 1
    for (const p of this.ctx.players()) this.playerJoined(p.id)
    this.ctx.emit({ k: 'countdown', ms: COUNTDOWN_MS })
  }

  playerJoined(pid: string): void {
    if (this.defenders.has(pid)) return
    const n = this.defenders.size
    const angle = Math.PI / 2 + n * ((TAU / 3) * 0.9)
    this.defenders.set(pid, {
      id: pid,
      angle,
      target: angle,
      standSet: false,
      x: Math.cos(angle) * DEFENDER.ringRadius,
      z: Math.sin(angle) * DEFENDER.ringRadius,
      aim: angle + Math.PI,
      weapon: 0,
      sp: 0,
      fuel: 100,
      charges: WEAPONS.map((w) => w.charges ?? 0),
      nextCharge: WEAPONS.map(() => 0),
      lastFire: WEAPONS.map(() => -1e9),
      firingUntil: 0,
      stunUntil: 0,
      grabReadyAt: 0,
      rapidUntil: 0,
      powerUntil: 0,
      lastSpecial: -1e9,
      perks: PERKS.map(() => 0),
      offer: [],
    })
    if (!this.scores.has(pid)) this.scores.set(pid, 0)
    if (!this.stats.has(pid)) this.stats.set(pid, { shots: 0, hits: 0, kills: 0, combos: 0, bosses: 0, specials: 0 })
  }

  playerLeft(pid: string): void {
    this.defenders.delete(pid)
    this.mines = this.mines.filter((m) => m.owner !== pid)
  }

  dispose(): void {
    this.zombies = []
    this.projectiles = []
  }

  // ───────────── Entradas ─────────────

  input(pid: string, input: GameInput): void {
    if (this.phase === 'over' || input.k !== 'action') return
    const def = this.defenders.get(pid)
    if (!def) return
    const data = Array.isArray(input.data) ? input.data : []
    const n = (i: number) => (typeof data[i] === 'number' && Number.isFinite(data[i]) ? data[i] : NaN)
    switch (input.a) {
      case 'stand': {
        const a = n(0)
        if (Number.isNaN(a)) return
        def.target = a
        def.standSet = true
        return
      }
      case 'weapon': {
        const w = Math.round(n(0))
        if (this.unlocked(w)) def.weapon = w
        return
      }
      case 'fire': {
        const w = Math.round(n(0))
        if (this.unlocked(w)) def.weapon = w
        const tx = n(1)
        const ty = n(2)
        const tz = n(3)
        if ([tx, ty, tz].some(Number.isNaN)) return
        this.fire(def, [tx, ty, tz], Math.round(n(4)) || 0)
        return
      }
      case 'special': {
        const tx = n(0)
        const tz = n(1)
        if (Number.isNaN(tx) || Number.isNaN(tz)) return
        this.special(def, tx, tz)
        return
      }
      case 'card': {
        const i = Math.round(n(0))
        if (this.phase === 'break' && def.offer.includes(i)) this.choosePerk(def, i)
        return
      }
      case 'pick': {
        const id = Math.round(n(0))
        const item = this.items.find((it) => it.id === id)
        if (item) this.pick(def, item)
        return
      }
      default:
        return
    }
  }

  private unlocked(w: number): boolean {
    return Number.isInteger(w) && w >= 0 && w < WEAPONS.length && WEAPONS[w].unlockWave <= this.wave
  }

  // ───────────── Disparos ─────────────

  private fire(def: Defender, rawTarget: [number, number, number], targetId: number): void {
    const now = this.ctx.now()
    if (now < def.stunUntil) return
    const wi = def.weapon
    const w = WEAPONS[wi]
    const rapid = now < def.rapidUntil ? ITEMS.rapid : 1
    // Tolerancia de 25 ms: el teléfono marca el ritmo con su propio reloj.
    const rate = 1 / (1 + CARDS.rate * this.lvl(def, 'rate'))
    if (now - def.lastFire[wi] < w.cooldownMs * rapid * rate - 25) return
    if (w.charges && def.charges[wi] <= 0) return
    if (w.id === 'flamer' && def.fuel < 4) return

    // Punto apuntado: dentro del mapa y cerca del piso.
    let tx = clamp(rawTarget[0], -this.hx - 0.05, this.hx + 0.05)
    let ty = clamp(rawTarget[1], 0, 0.3)
    let tz = clamp(rawTarget[2], -this.hz - 0.05, this.hz + 0.05)
    // Si el jugador tocó un zombie, se apunta a donde está ahora (y adonde va a estar): compensa la
    // demora de la red sin inventar impactos, porque el proyectil igual tiene que llegar.
    const target = targetId ? this.zombies.find((z) => z.id === targetId && !z.dead) : undefined
    if (target && Math.hypot(target.x - tx, target.z - tz) < 0.14) {
      const ox = def.x
      const oz = def.z
      const tt = w.speed > 0 ? Math.hypot(target.x - ox, target.z - oz) / w.speed : 0
      tx = target.x + target.vx * tt
      tz = target.z + target.vz * tt
      ty = target.height * 0.55
    }

    def.lastFire[wi] = now
    def.firingUntil = now + Math.max(220, w.cooldownMs + 60)
    def.aim = Math.atan2(tx - def.x, tz - def.z)
    const st = this.stats.get(def.id)
    if (st) st.shots++
    if (w.charges) {
      def.charges[wi]--
      if (def.nextCharge[wi] < now) def.nextCharge[wi] = now + this.rechargeMs(def, w)
    }
    const mult = (now < def.powerUntil ? ITEMS.power : 1) * (1 + CARDS.dmg * this.lvl(def, 'dmg'))
    const ox = def.x + Math.sin(def.aim) * 0.009
    const oz = def.z + Math.cos(def.aim) * 0.009
    const oy = DEFENDER.muzzle

    switch (w.id) {
      case 'flamer':
        def.fuel = Math.max(0, def.fuel - (FLAME.fuelUse * w.cooldownMs) / 1000)
        this.flame(def, w, ox, oy, oz, mult)
        return
      case 'tesla':
        this.tesla(def, w, ox, oy, oz, tx, ty, tz, target, mult)
        return
      case 'mine':
        this.placeMine(def, tx, tz)
        return
      default:
        break
    }

    const pellets = w.pellets ?? 1
    const pr: number[] = []
    for (let k = 0; k < pellets; k++) {
      let vx: number
      let vy: number
      let vz: number
      if (w.id === 'grenade') {
        // Tiro parabólico que cae en el punto elegido.
        const dist = Math.hypot(tx - ox, tz - oz)
        const t = clamp(dist / w.speed, 0.3, 0.75)
        vx = (tx - ox) / t
        vz = (tz - oz) / t
        vy = (0 - oy + 0.5 * GRENADE_GRAVITY * t * t) / t
      } else {
        let dx = tx - ox
        let dy = ty - oy
        let dz = tz - oz
        const l = Math.hypot(dx, dy, dz) || 1
        dx /= l
        dy /= l
        dz /= l
        const s = w.spread ?? 0
        if (s > 0) {
          // Dispersión en el plano horizontal (y un poco en altura).
          const a = (this.ctx.random() - 0.5) * s
          const ca = Math.cos(a)
          const sa = Math.sin(a)
          ;[dx, dz] = [dx * ca + dz * sa, -dx * sa + dz * ca]
          dy += (this.ctx.random() - 0.5) * s * 0.25
        }
        vx = dx * w.speed
        vy = dy * w.speed
        vz = dz * w.speed
      }
      const pierce = w.id === 'grenade' || w.id === 'freeze' ? 0 : this.lvl(def, 'pierce')
      const p: Projectile = { id: this.nextId++, owner: def.id, w, x: ox, y: oy, z: oz, vx, vy, vz, travelled: 0, gravity: w.id === 'grenade', mult, pierce, hitIds: [] }
      this.projectiles.push(p)
      pr.push(p.id, ROUND(ox), ROUND(oy), ROUND(oz), ROUND(vx), ROUND(vy), ROUND(vz))
    }
    this.ctx.emit({ k: 'zshot', by: def.id, w: wi, pr })
  }

  private flame(def: Defender, w: WeaponDef, ox: number, oy: number, oz: number, mult: number): void {
    const now = this.ctx.now()
    const half = (w.spread ?? 0.36) / 2
    let hits = 0
    for (const z of this.zombies) {
      if (z.dead) continue
      const dx = z.x - ox
      const dz = z.z - oz
      const d = Math.hypot(dx, dz)
      if (d - z.radius > w.range) continue
      const ang = Math.abs(wrap(Math.atan2(dx, dz) - def.aim))
      if (ang > half + Math.atan2(z.radius, Math.max(d, 1e-3))) continue
      if (this.blockedLine(ox, oy, oz, z.x, z.height * 0.5, z.z)) continue
      z.burnUntil = now + FLAME.burnMs
      z.burnBy = def.id
      this.damage(z, w.damage * mult, def.id)
      hits++
    }
    const st = this.stats.get(def.id)
    if (st && hits) st.hits++
    this.ctx.emit({ k: 'zflame', by: def.id, a: ROUND(def.aim, 100), n: hits })
  }

  private tesla(
    def: Defender,
    w: WeaponDef,
    ox: number,
    oy: number,
    oz: number,
    tx: number,
    ty: number,
    tz: number,
    first: Zombie | undefined,
    mult: number,
  ): void {
    const now = this.ctx.now()
    const reach = (z: Zombie) =>
      !z.dead && Math.hypot(z.x - ox, z.z - oz) - z.radius <= w.range && !this.blockedLine(ox, oy, oz, z.x, z.height * 0.5, z.z)
    let head: Zombie | undefined = first && reach(first) ? first : undefined
    if (!head) {
      // El rayo busca al zombie más cercano a la línea de tiro.
      const aim = Math.atan2(tx - ox, tz - oz)
      let best = 0.3
      for (const z of this.zombies) {
        if (!reach(z)) continue
        const off = Math.abs(wrap(Math.atan2(z.x - ox, z.z - oz) - aim))
        if (off < best) {
          best = off
          head = z
        }
      }
    }
    const pts: number[] = [ROUND(ox), ROUND(oy), ROUND(oz)]
    if (!head) {
      const l = Math.hypot(tx - ox, tz - oz) || 1
      const k = Math.min(1, w.range / l)
      pts.push(ROUND(ox + (tx - ox) * k), ROUND(Math.max(0.004, oy + (ty - oy) * k)), ROUND(oz + (tz - oz) * k))
      this.ctx.emit({ k: 'ztesla', by: def.id, pts })
      return
    }
    const chain: Zombie[] = [head]
    while (chain.length < TESLA.chain) {
      const last = chain[chain.length - 1]
      let next: Zombie | undefined
      let best = TESLA.hop
      for (const z of this.zombies) {
        if (z.dead || chain.includes(z)) continue
        const d = Math.hypot(z.x - last.x, z.z - last.z) - z.radius - last.radius
        if (d < best) {
          best = d
          next = z
        }
      }
      if (!next) break
      chain.push(next)
    }
    let dmg = w.damage * mult
    for (const z of chain) {
      pts.push(ROUND(z.x), ROUND(z.height * 0.55), ROUND(z.z))
      z.stunUntil = Math.max(z.stunUntil, now + 300)
      this.damage(z, dmg, def.id)
      dmg *= TESLA.falloff
    }
    const st = this.stats.get(def.id)
    if (st) st.hits++
    this.ctx.emit({ k: 'ztesla', by: def.id, pts })
  }

  private placeMine(def: Defender, tx: number, tz: number): void {
    const now = this.ctx.now()
    const x = clamp(tx, -this.hx + 0.01, this.hx - 0.01)
    const z = clamp(tz, -this.hz + 0.01, this.hz - 0.01)
    const wi = WEAPONS.findIndex((w) => w.id === 'mine')
    if (cellBlocked(this.field, x, z) && !this.insideBarricadeGap(x, z)) {
      // Sobre un edificio no se puede: se devuelve la carga.
      def.charges[wi]++
      this.ctx.emit({ k: 'zdeny', by: def.id })
      return
    }
    const mine: Mine = { id: this.nextId++, owner: def.id, x, z, armAt: now + MINE.armMs, dieAt: now + MINE.lifeMs }
    const own = this.mines.filter((m) => m.owner === def.id)
    if (own.length >= MINE.max) this.mines = this.mines.filter((m) => m !== own[0])
    this.mines.push(mine)
    this.ctx.emit({ k: 'zmine', by: def.id, id: mine.id, o: [ROUND(def.x), DEFENDER.muzzle, ROUND(def.z)], p: [ROUND(x), ROUND(z)] })
  }

  private insideBarricadeGap(x: number, z: number): boolean {
    // Una celda bloqueada solo por el margen de una calle angosta sigue siendo piso válido.
    return !this.map.obstacles.some(
      (o) => this.obstacleAlive(o) && Math.abs(o.x - x) * 2 < o.w + 0.004 && Math.abs(o.z - z) * 2 < o.d + 0.004,
    )
  }

  private special(def: Defender, tx: number, tz: number): void {
    const now = this.ctx.now()
    if (def.sp < 100 || now < def.stunUntil || this.phase === 'countdown') return
    def.sp = 0
    const x = clamp(tx, -this.hx, this.hx)
    const z = clamp(tz, -this.hz, this.hz)
    const st = this.stats.get(def.id)
    if (st) st.specials++
    this.blasts.push({ x, y: 0.01, z, radius: SPECIAL.radius, damage: SPECIAL.damage, by: def.id, kind: 'special', stunMs: SPECIAL.stunMs })
    // Cooperativo: dos especiales seguidas de jugadores distintos forman la onda combinada.
    const partner = this.versus
      ? undefined
      : [...this.defenders.values()].find((d) => d.id !== def.id && now - d.lastSpecial < SPECIAL.comboWindowMs)
    this.ctx.emit({ k: 'zspecial', by: def.id, p: [ROUND(x), ROUND(z)] })
    if (partner) {
      partner.lastSpecial = -1e9
      def.lastSpecial = -1e9
      for (const zz of this.zombies) {
        if (zz.dead) continue
        zz.stunUntil = Math.max(zz.stunUntil, now + SPECIAL.comboStunMs)
        this.damage(zz, SPECIAL.comboDamage, zz.hitA === partner.id ? partner.id : def.id)
      }
      this.infection = Math.max(0, this.infection - SPECIAL.comboCure)
      const bonus = 150 * this.wave
      for (const d of [def, partner]) {
        this.addScore(d.id, bonus / 2)
        const s = this.stats.get(d.id)
        if (s) s.combos++
      }
      this.ctx.emit({ k: 'zcombo', by: def.id, ids: [def.id, partner.id], cure: SPECIAL.comboCure, bonus })
    } else {
      def.lastSpecial = now
    }
  }

  private pick(def: Defender, item: Item): void {
    const now = this.ctx.now()
    this.items = this.items.filter((it) => it !== item)
    // En cooperativo la mejora es para todo el equipo.
    const who = this.versus ? [def] : [...this.defenders.values()]
    if (item.kind === 'rapid') for (const d of who) d.rapidUntil = now + ITEMS.buffMs
    if (item.kind === 'power') for (const d of who) d.powerUntil = now + ITEMS.buffMs
    if (item.kind === 'repair') {
      let rebuilt = false
      for (const o of this.map.obstacles) {
        if (o.kind !== 'barricade') continue
        if ((this.barHp.get(o.id) ?? 0) <= 0) rebuilt = true
        this.barHp.set(o.id, BARRICADE_HP)
      }
      if (rebuilt) this.rebuildField()
      this.infection = Math.max(0, this.infection - ITEMS.repairCure)
    }
    this.ctx.emit({ k: 'zitem', by: def.id, id: item.id, kind: item.kind, p: [ROUND(item.x), ROUND(item.z)] })
  }

  // ───────────── Simulación ─────────────

  tick(dt: number): void {
    const now = this.ctx.now()
    this.updateDefenders(now, dt)
    if (this.phase === 'over') {
      // Animación de derrota o victoria antes de los resultados: la horda sigue moviéndose.
      this.updateZombies(now, dt, true)
      this.updateProjectiles(now, dt)
      if (now >= this.overAt) this.finish()
      return
    }
    this.updatePhase(now)
    this.spawn(now)
    this.updateZombies(now, dt, false)
    this.updateProjectiles(now, dt)
    this.updateMines(now)
    if (this.delayed.length) {
      const due = this.delayed.filter((d) => d.at <= now)
      if (due.length) {
        this.delayed = this.delayed.filter((d) => d.at > now)
        this.blasts.push(...due.map((d) => d.b))
      }
    }
    this.resolveBlasts()
    this.zombies = this.zombies.filter((z) => !z.dead)
    this.items = this.items.filter((it) => it.dieAt > now)
    this.updateInfection(now, dt)
  }

  private updatePhase(now: number): void {
    if (this.phase === 'countdown' && now >= this.phaseUntil) this.startWave(now)
    else if (this.phase === 'break' && now >= this.phaseUntil) {
      this.wave++
      this.startWave(now)
    } else if (this.phase === 'wave' && !this.queue.length && !this.bossPending && this.zombies.every((z) => z.dead)) {
      this.clearWave(now)
    }
  }

  private startWave(now: number): void {
    this.phase = 'wave'
    // Las garrafas vuelven a aparecer; los autos quemados quedan como chatarra.
    for (const ex of this.expl) if (ex.e.kind === 'tank') ex.hp = EXPLOSIVE.tank.hp
    // Cartas que nadie eligió: se asigna una al azar.
    for (const d of this.defenders.values()) {
      if (d.offer.length) this.choosePerk(d, d.offer[Math.floor(this.ctx.random() * d.offer.length)])
    }
    const def = waveDef(this.wave, Math.max(1, this.defenders.size))
    this.interval = def.interval
    // Grupos: los comunes llegan en manada; el resto de a uno o de a dos.
    const pool: ZType[] = []
    for (const [t, c] of Object.entries(def.counts)) for (let i = 0; i < (c ?? 0); i++) pool.push(t as ZType)
    shuffle(pool, this.ctx.random)
    const groups: ZType[][] = []
    while (pool.length) {
      const t = pool[0]
      const size = t === 'walker' ? 2 + Math.floor(this.ctx.random() * 3) : t === 'runner' ? 1 + Math.floor(this.ctx.random() * 2) : 1
      const g: ZType[] = []
      for (let i = 0; i < pool.length && g.length < size; ) {
        if (pool[i] === t) g.push(...pool.splice(i, 1))
        else i++
      }
      groups.push(g)
    }
    this.queue = groups
    this.nextGroupAt = now + 900
    // Pocas entradas activas por oleada: el peligro tiene dirección y se puede leer.
    const gates = this.map.gates.map((_, i) => i)
    shuffle(gates, this.ctx.random)
    this.activeGates = gates.slice(0, Math.min(gates.length, 2 + Math.floor(this.wave / 3)))
    this.bossPending = def.boss ? { ...def.boss, at: now + BOSS_INTRO_MS } : null
    const unlocked = WEAPONS.map((w, i) => (w.unlockWave === this.wave ? i : -1)).filter((i) => i >= 0)
    this.ctx.emit({ k: 'zwave', n: this.wave, total: WAVE_COUNT, boss: def.boss?.name ?? '', unlock: unlocked })
    if (def.boss) {
      const g = this.bossGate()
      this.ctx.emit({ k: 'zboss', kind: 'intro', name: def.boss.name, p: [ROUND(g.x), ROUND(g.z)], ms: BOSS_INTRO_MS })
    }
  }

  private clearWave(now: number): void {
    const bonus = 50 * this.wave
    for (const pid of this.defenders.keys()) this.addScore(pid, bonus)
    if (this.wave >= WAVE_COUNT) {
      this.ctx.emit({ k: 'zclear', n: this.wave, bonus, last: true })
      this.gameOver('victory', now)
      return
    }
    this.phase = 'break'
    this.phaseUntil = now + Math.max(BREAK_MS, CARDS.pickMs)
    for (const d of this.defenders.values()) d.offer = this.rollOffer(d)
    const next = WEAPONS.map((w, i) => (w.unlockWave === this.wave + 1 ? i : -1)).filter((i) => i >= 0)
    this.ctx.emit({ k: 'zclear', n: this.wave, bonus, next, ms: this.phaseUntil - now, cards: 1 })
  }

  private gameOver(outcome: 'victory' | 'defeat', now: number): void {
    this.phase = 'over'
    this.outcome = outcome
    this.overAt = now + (outcome === 'defeat' ? 4200 : 3600)
    this.projectiles = []
    this.ctx.emit({ k: 'zover', outcome, wave: this.wave, inf: ROUND(this.infection, 10), occ: ROUND(this.occupancy, 10) })
  }

  private spawn(now: number): void {
    if (this.phase !== 'wave') return
    if (this.queue.length && now >= this.nextGroupAt) {
      const g = this.queue.shift()!
      const gate = this.map.gates[this.activeGates[Math.floor(this.ctx.random() * this.activeGates.length)]]
      g.forEach((t, i) => {
        const across = (i - (g.length - 1) / 2) * 0.016
        this.addZombie(t, gate.x + gate.dz * across - gate.dx * i * 0.01, gate.z + gate.dx * across - gate.dz * i * 0.01, now + i * 180)
      })
      this.ctx.emit({ k: 'zspawn', p: [ROUND(gate.x), ROUND(gate.z)], n: g.length, t: Z_TYPES.indexOf(g[0]) })
      this.nextGroupAt = now + this.interval * (0.8 + this.ctx.random() * 0.4)
    }
    if (this.bossPending && now >= this.bossPending.at) {
      const b = this.bossPending
      this.bossPending = null
      const gate = this.bossGate()
      const z = this.addZombie('boss', gate.x, gate.z, now)
      z.maxHp = z.hp = b.hp
      z.radius = ZDEFS.boss.radius * b.scale
      z.height = ZDEFS.boss.height * b.scale
      z.emergeUntil = now + 1400
      z.boss = { name: b.name, scale: b.scale, phase: 1, nextRoar: now + 5000, nextCharge: 0, nextSlam: 0, chargeUntil: 0, inPit: false, nextPitSpawn: 0 }
      this.ctx.emit({ k: 'zboss', kind: 'arrive', name: b.name, id: z.id, p: [ROUND(z.x), ROUND(z.z)] })
    }
  }

  /** El jefe entra por la entrada activa más lejana: su llegada tiene que dar tiempo a pelearlo. */
  private bossGate() {
    let best = this.map.gates[this.activeGates[0]]
    for (const i of this.activeGates) {
      const g = this.map.gates[i]
      if (fieldDist(this.field, g.x, g.z) > fieldDist(this.field, best.x, best.z)) best = g
    }
    return best
  }

  private addZombie(type: ZType, x: number, z: number, bornAt: number): Zombie {
    const def = ZDEFS[type]
    const zz: Zombie = {
      id: this.nextId++,
      type,
      def,
      x: clamp(x, -this.hx + 0.005, this.hx - 0.005),
      z: clamp(z, -this.hz + 0.005, this.hz - 0.005),
      vx: 0,
      vz: 0,
      rot: Math.atan2(-x, -z),
      hp: def.hp,
      maxHp: def.hp,
      speed: def.speed * (0.9 + this.ctx.random() * 0.2),
      radius: def.radius,
      height: def.height,
      bornAt,
      emergeUntil: bornAt + 650,
      frozenUntil: 0,
      burnUntil: 0,
      burnBy: '',
      stunUntil: 0,
      busyUntil: 0,
      anim: ZA.emerge,
      animUntil: 0,
      enraged: false,
      dead: false,
      wanderX: 0,
      wanderZ: 0,
      wanderUntil: 0,
      dodgeUntil: 0,
      dodgeX: 0,
      dodgeZ: 0,
      dodgeReadyAt: 0,
      zig: this.ctx.random() * TAU,
      smash: 0,
      hitA: '',
      hitAAt: -1e9,
      hitB: '',
      hitBAt: -1e9,
      srcX: 0,
      srcZ: 0,
      srcF: 0,
      boss: null,
    }
    this.zombies.push(zz)
    return zz
  }

  /** Cría que sale del pozo y se aleja antes de volver. */
  private addLarva(x: number, z: number, now: number, wander: boolean): Zombie {
    const l = this.addZombie('larva', x, z, now)
    l.emergeUntil = now + 500
    if (wander) {
      const a = this.ctx.random() * TAU
      const r = 0.13 + this.ctx.random() * 0.12
      let wx = Math.cos(a) * r
      let wz = Math.sin(a) * r
      if (cellBlocked(this.field, wx, wz)) {
        wx *= 0.7
        wz *= 0.7
      }
      l.wanderX = clamp(wx, -this.hx + 0.03, this.hx - 0.03)
      l.wanderZ = clamp(wz, -this.hz + 0.03, this.hz - 0.03)
      l.wanderUntil = now + 5000 + this.ctx.random() * 3000
    }
    return l
  }

  private updateDefenders(now: number, dt: number): void {
    for (const d of this.defenders.values()) {
      if (!d.standSet) {
        const pose = this.ctx.pose(d.id)
        if (pose && Math.hypot(pose.p[0], pose.p[2]) > 0.05) d.target = Math.atan2(pose.p[2], pose.p[0])
      }
      const maxStep = (DEFENDER.speed / DEFENDER.ringRadius) * dt
      d.angle = approachAngle(d.angle, d.target, maxStep)
      d.x = Math.cos(d.angle) * DEFENDER.ringRadius
      d.z = Math.sin(d.angle) * DEFENDER.ringRadius
      if (now > d.firingUntil + 600) d.aim = approachAngle(d.aim, Math.atan2(-d.x, -d.z) + Math.PI, 4 * dt)
      d.fuel = Math.min(100, d.fuel + (now > d.firingUntil ? FLAME.fuelRegen * dt : 0))
      WEAPONS.forEach((w, i) => {
        if (!w.charges) return
        const max = w.charges + this.lvl(d, 'nade')
        if (d.charges[i] < max && now >= d.nextCharge[i]) {
          d.charges[i]++
          d.nextCharge[i] = d.charges[i] < max ? now + this.rechargeMs(d, w) : 0
        }
      })
    }
  }

  private updateZombies(now: number, dt: number, frenzy: boolean): void {
    const defs = [...this.defenders.values()]
    for (const z of this.zombies) {
      if (z.dead) continue
      // Quemaduras.
      if (now < z.burnUntil) this.damage(z, FLAME.burnDps * dt, z.burnBy, true)
      if (z.dead) continue
      if (z.boss) this.bossBrain(z, now)
      const px = z.x
      const pz = z.z
      if (now < z.emergeUntil) {
        z.anim = ZA.emerge
        z.vx = z.vz = 0
        continue
      }
      if (now < z.stunUntil || now < z.busyUntil) {
        z.vx = z.vz = 0
        if (now >= z.animUntil) z.anim = ZA.idle
        continue
      }
      let speed = z.speed * (now < z.frozenUntil ? FREEZE.slow : 1)
      if (z.boss && z.enraged) speed *= 1.3
      let dx: number
      let dz: number
      // Objetivo: el pozo central, salvo crías que deambulan o resistentes rompiendo barricadas.
      if (z.type === 'larva' && now < z.wanderUntil) {
        const ex = z.wanderX - z.x
        const ez = z.wanderZ - z.z
        const l = Math.hypot(ex, ez)
        if (l < 0.01) {
          dx = dz = 0
        } else {
          dx = ex / l
          dz = ez / l
        }
      } else if (z.type === 'brute' && this.bruteTarget(z, now)) {
        continue
      } else if (frenzy && this.outcome === 'defeat') {
        // Derrota: la horda se desparrama por la mesa.
        ;[dx, dz] = [Math.sin(z.zig + now / 900), Math.cos(z.zig + now / 1100)]
      } else {
        // Gradiente suave del campo, corregido hacia la mejor celda vecina (evita empates que
        // dejan al zombie yendo y viniendo detrás de un auto).
        const g = flowDir(this.field, z.x, z.z)
        const nb = flowNext(this.field, z.x, z.z)
        ;[dx, dz] = nb ? norm(g[0] * 0.6 + nb[0], g[1] * 0.6 + nb[1]) : g
      }
      if (z.boss && now < z.boss.chargeUntil) speed = BOSS.chargeSpeed
      // Corredor: zigzag y esquive.
      if (z.type === 'runner' || (z.type === 'mutant' && z.enraged)) {
        const w = Math.sin(now / 230 + z.zig) * 0.45
        ;[dx, dz] = norm(dx + -dz * w, dz + dx * w)
      }
      let mx = dx * speed * dt
      let mz = dz * speed * dt
      if (now < z.dodgeUntil) {
        mx += z.dodgeX * dt
        mz += z.dodgeZ * dt
      }
      this.moveZombie(z, mx, mz)
      z.vx = (z.x - px) / Math.max(dt, 1e-3)
      z.vz = (z.z - pz) / Math.max(dt, 1e-3)
      if (Math.hypot(z.vx, z.vz) > 1e-4) z.rot = approachAngle(z.rot, Math.atan2(z.vx, z.vz), 8 * dt)
      if (now >= z.animUntil) {
        z.anim =
          z.boss && now < z.boss.chargeUntil
            ? ZA.charge
            : z.type === 'runner' || (z.type === 'mutant' && z.enraged) || z.type === 'larva'
              ? ZA.run
              : ZA.walk
      }

      if (frenzy) continue
      // Llegó al centro: infecta y se multiplica.
      if (Math.hypot(z.x, z.z) < PIT_RADIUS && !(z.type === 'larva' && now < z.wanderUntil)) {
        if (z.boss) this.bossInPit(z, now, dt)
        else this.reachPit(z, now)
        continue
      }
      // Agarra a un defensor que se le cruza.
      for (const d of defs) {
        if (now < d.grabReadyAt) continue
        if (Math.hypot(d.x - z.x, d.z - z.z) < DEFENDER.reach + z.radius) {
          d.stunUntil = now + DEFENDER.grabMs
          d.grabReadyAt = now + DEFENDER.grabCooldownMs
          z.busyUntil = now + 500
          z.anim = ZA.attack
          z.animUntil = now + 500
          this.ctx.emit({ k: 'zgrab', by: d.id, z: z.id })
        }
      }
    }
    this.separate()
  }

  private moveZombie(z: Zombie, mx: number, mz: number): void {
    const free = (x: number, zz: number) =>
      Math.abs(x) < this.hx - 0.003 && Math.abs(zz) < this.hz - 0.003 && (!cellBlocked(this.field, x, zz) || this.insidePit(x, zz))
    // Si quedó dentro de un bloqueo (empujado), puede salir libremente.
    const stuck = cellBlocked(this.field, z.x, z.z)
    if (stuck || free(z.x + mx, z.z + mz)) {
      z.x = clamp(z.x + mx, -this.hx + 0.003, this.hx - 0.003)
      z.z = clamp(z.z + mz, -this.hz + 0.003, this.hz - 0.003)
    } else if (Math.abs(mx) > 1e-7 && free(z.x + mx, z.z)) z.x += mx
    else if (Math.abs(mz) > 1e-7 && free(z.x, z.z + mz)) z.z += mz
    else {
      // Trabado contra una esquina: va al centro de la mejor celda vecina.
      const n = flowNext(this.field, z.x, z.z)
      const step = Math.hypot(mx, mz)
      if (n && free(z.x + n[0] * step, z.z + n[1] * step)) {
        z.x += n[0] * step
        z.z += n[1] * step
      }
    }
  }

  private insidePit(x: number, z: number): boolean {
    return Math.hypot(x, z) < PIT_RADIUS
  }

  private separate(): void {
    const zs = this.zombies
    for (let i = 0; i < zs.length; i++) {
      const a = zs[i]
      if (a.dead) continue
      for (let j = i + 1; j < zs.length; j++) {
        const b = zs[j]
        if (b.dead) continue
        const dx = b.x - a.x
        const dz = b.z - a.z
        const min = (a.radius + b.radius) * 0.85
        if (Math.abs(dx) > min || Math.abs(dz) > min) continue
        const d = Math.hypot(dx, dz)
        if (d >= min || d < 1e-6) continue
        const push = (min - d) / 2
        const ux = dx / d
        const uz = dz / d
        // El más grande empuja más.
        const wa = b.radius / (a.radius + b.radius)
        const wb = 1 - wa
        this.nudge(a, -ux * push * 2 * wa, -uz * push * 2 * wa)
        this.nudge(b, ux * push * 2 * wb, uz * push * 2 * wb)
      }
    }
  }

  private nudge(z: Zombie, dx: number, dz: number): void {
    const x = z.x + dx
    const zz = z.z + dz
    if (cellBlocked(this.field, x, zz) && !cellBlocked(this.field, z.x, z.z)) return
    z.x = clamp(x, -this.hx + 0.003, this.hx - 0.003)
    z.z = clamp(zz, -this.hz + 0.003, this.hz - 0.003)
  }

  /** El resistente rompe una barricada cercana. Devuelve true si está ocupado en eso. */
  private bruteTarget(z: Zombie, now: number): boolean {
    let bar: Obstacle | undefined
    if (z.smash) bar = this.map.obstacles.find((o) => o.id === z.smash && this.obstacleAlive(o))
    if (!bar) {
      z.smash = 0
      const dz = Math.hypot(z.x, z.z)
      bar = this.map.obstacles.find(
        (o) => o.kind === 'barricade' && this.obstacleAlive(o) && Math.hypot(o.x - z.x, o.z - z.z) < 0.07 && Math.hypot(o.x, o.z) < dz,
      )
      if (!bar) return false
      z.smash = bar.id
    }
    // Camina hasta tocarla y la golpea.
    const ex = clamp(z.x, bar.x - bar.w / 2, bar.x + bar.w / 2) - z.x
    const ez = clamp(z.z, bar.z - bar.d / 2, bar.z + bar.d / 2) - z.z
    const gap = Math.hypot(ex, ez)
    if (gap > z.radius + 0.004) {
      const speed = z.speed * (now < z.frozenUntil ? FREEZE.slow : 1)
      const step = Math.min(gap, speed * 0.05)
      z.x += (ex / gap) * step
      z.z += (ez / gap) * step
      z.rot = approachAngle(z.rot, Math.atan2(ex, ez), 0.4)
      z.anim = ZA.walk
      return true
    }
    z.anim = ZA.slam
    z.vx = z.vz = 0
    const hp = (this.barHp.get(bar.id) ?? 0) - 3 * 0.05 * (now < z.frozenUntil ? FREEZE.slow : 1)
    this.barHp.set(bar.id, hp)
    if (hp <= 0) this.breakBarricade(bar)
    return true
  }

  private breakBarricade(bar: Obstacle): void {
    this.barHp.set(bar.id, 0)
    this.rebuildField()
    this.ctx.emit({ k: 'zbar', id: bar.id, hp: 0, p: [ROUND(bar.x), ROUND(bar.z)] })
  }

  private bossBrain(z: Zombie, now: number): void {
    const b = z.boss!
    const ratio = z.hp / z.maxHp
    const phase = ratio > BOSS.phase2 ? 1 : ratio > BOSS.phase3 ? 2 : 3
    if (phase !== b.phase) {
      b.phase = phase
      z.enraged = phase >= 2
      z.busyUntil = now + 1100
      z.anim = ZA.roar
      z.animUntil = now + 1100
      b.nextCharge = now + 2500
      b.nextSlam = now + 2500
      this.ctx.emit({ k: 'zboss', kind: 'phase', phase, id: z.id, p: [ROUND(z.x), ROUND(z.z)] })
    }
    if (now < z.emergeUntil || now < z.busyUntil || now < z.stunUntil) return
    if (now >= b.nextRoar) {
      b.nextRoar = now + BOSS.roarEveryMs * (phase === 1 ? 1 : 1.4)
      z.busyUntil = now + 1200
      z.anim = ZA.roar
      z.animUntil = now + 1200
      const kind: ZType = phase === 3 ? 'runner' : 'walker'
      // Lejos del centro los invoca a su alrededor; cerca, llama a la horda desde los bordes
      // (si salieran al lado del pozo, entrarían sin que nadie pueda reaccionar).
      const near = Math.hypot(z.x, z.z) < 0.2
      for (let i = 0; i < BOSS.roarSummon; i++) {
        if (near) {
          const g = this.map.gates[this.activeGates[i % this.activeGates.length]]
          this.addZombie(kind, g.x, g.z, now + 300 + i * 150)
          continue
        }
        const a = (i / BOSS.roarSummon) * TAU + this.ctx.random()
        const r = z.radius + 0.025
        const x = z.x + Math.cos(a) * r
        const zz = z.z + Math.sin(a) * r
        if (!cellBlocked(this.field, x, zz)) this.addZombie(kind, x, zz, now + 300 + i * 150)
      }
      this.ctx.emit({ k: 'zboss', kind: 'roar', id: z.id, p: [ROUND(z.x), ROUND(z.z)] })
      return
    }
    if (phase >= 2 && now >= b.nextCharge) {
      b.nextCharge = now + BOSS.chargeEveryMs
      b.chargeUntil = now + BOSS.chargeMs
      this.ctx.emit({ k: 'zboss', kind: 'charge', id: z.id, p: [ROUND(z.x), ROUND(z.z)] })
    }
    if (now < b.chargeUntil) {
      // La embestida rompe las barricadas que toca.
      for (const o of this.map.obstacles) {
        if (o.kind !== 'barricade' || !this.obstacleAlive(o)) continue
        if (Math.abs(o.x - z.x) < o.w / 2 + z.radius + 0.01 && Math.abs(o.z - z.z) < o.d / 2 + z.radius + 0.01) this.breakBarricade(o)
      }
    }
    if (phase === 3 && now >= b.nextSlam && now >= b.chargeUntil) {
      b.nextSlam = now + BOSS.slamEveryMs
      z.busyUntil = now + 900
      z.anim = ZA.slam
      z.animUntil = now + 900
      const stunned: string[] = []
      for (const d of this.defenders.values()) {
        if (Math.hypot(d.x - z.x, d.z - z.z) < BOSS.slamRadius) {
          d.stunUntil = now + BOSS.slamStunMs
          stunned.push(d.id)
        }
      }
      this.ctx.emit({ k: 'zboss', kind: 'slam', id: z.id, p: [ROUND(z.x), ROUND(z.z)], r: BOSS.slamRadius, hit: stunned })
    }
  }

  /** El jefe se planta en el pozo: la infección sube sin parar y salen crías hasta que lo maten. */
  private bossInPit(z: Zombie, now: number, dt: number): void {
    const b = z.boss!
    this.lastArrival = now
    this.infection = Math.min(100, this.infection + BOSS.pitInfectPerSec * dt)
    z.x *= 0.9
    z.z *= 0.9
    if (!b.inPit) {
      b.inPit = true
      b.nextPitSpawn = now + 800
      this.ctx.emit({ k: 'zboss', kind: 'pit', id: z.id, p: [ROUND(z.x), ROUND(z.z)] })
    }
    if (now >= z.animUntil) {
      z.anim = ZA.roar
      z.animUntil = now + 1200
    }
    if (now >= b.nextPitSpawn) {
      b.nextPitSpawn = now + BOSS.pitSpawnMs
      const a = this.ctx.random() * TAU
      this.addLarva(Math.cos(a) * (z.radius + 0.01), Math.sin(a) * (z.radius + 0.01), now, true)
      this.ctx.emit({ k: 'zpulse', inf: ROUND(this.infection, 10) })
    }
  }

  private reachPit(z: Zombie, now: number): void {
    z.dead = true
    this.lastArrival = now
    this.infection = Math.min(100, this.infection + z.def.infection)
    // Se multiplica: salen crías del pozo.
    // Las crías no se multiplican de nuevo: así la bola crece, pero no sin control.
    const n = z.type === 'larva' ? 0 : INFECT_SPAWN
    for (let i = 0; i < n; i++) {
      const a = this.ctx.random() * TAU
      this.addLarva(Math.cos(a) * PIT_RADIUS * 0.5, Math.sin(a) * PIT_RADIUS * 0.5, now + i * 220, true)
    }
    this.ctx.emit({ k: 'zinfect', z: z.id, t: Z_TYPES.indexOf(z.type), inf: ROUND(this.infection, 10), n, p: [ROUND(z.x), ROUND(z.z)] })
  }

  private updateInfection(now: number, dt: number): void {
    if (now - this.lastArrival > 3000) this.infection = Math.max(0, this.infection - INFECTION_DECAY * dt)
    // Con mucha infección, el pozo larga crías solo.
    if (this.phase === 'wave' && this.infection >= 40 && now >= this.nextPitSpawn) {
      this.nextPitSpawn = now + Math.max(4000, 14000 - this.infection * 100)
      const a = this.ctx.random() * TAU
      this.addLarva(Math.cos(a) * PIT_RADIUS * 0.5, Math.sin(a) * PIT_RADIUS * 0.5, now, true)
      this.ctx.emit({ k: 'zpulse', inf: ROUND(this.infection, 10) })
    }
    let weight = 0
    for (const z of this.zombies) weight += z.boss ? ZDEFS.boss.weight * z.boss.scale : z.def.weight
    this.occupancy = Math.min(100, (weight / this.capacity) * 100)
    if (this.phase !== 'over' && (this.infection >= 100 || this.occupancy >= 100)) this.gameOver('defeat', now)
  }

  // ───────────── Proyectiles ─────────────

  private updateProjectiles(now: number, dt: number): void {
    const keep: Projectile[] = []
    for (const p of this.projectiles) {
      if (this.stepProjectile(p, now, dt)) keep.push(p)
    }
    this.projectiles = keep
  }

  /** Avanza un proyectil. Devuelve false cuando impacta o se pierde. */
  private stepProjectile(p: Projectile, now: number, dt: number): boolean {
    const ax = p.x
    const ay = p.y
    const az = p.z
    if (p.gravity) p.vy -= GRENADE_GRAVITY * dt
    const bx = ax + p.vx * dt
    const by = ay + p.vy * dt
    const bz = az + p.vz * dt
    const len = Math.hypot(bx - ax, by - ay, bz - az)
    let bestT = Infinity
    let hitZ: Zombie | null = null
    let hitO: Obstacle | null = null
    const mx = (ax + bx) / 2
    const mz = (az + bz) / 2
    for (const z of this.zombies) {
      if (z.dead || now < z.emergeUntil - 300 || p.hitIds.includes(z.id)) continue
      if (Math.hypot(z.x - mx, z.z - mz) > len / 2 + z.radius + 0.01) continue
      const t = segmentCapsule(ax, ay, az, bx, by, bz, z.x, z.z, z.height, z.radius + PROJECTILE_RADIUS)
      if (t !== null && t < bestT) {
        bestT = t
        hitZ = z
      }
    }
    for (const o of this.map.obstacles) {
      if (!this.obstacleAlive(o)) continue
      const t = segmentBox(ax, ay, az, bx, by, bz, o, PROJECTILE_RADIUS * 0.5)
      if (t !== null && t < bestT) {
        bestT = t
        hitZ = null
        hitO = o
      }
    }
    // Garrafas (los autos son obstáculos: se detectan arriba y se dañan al impactar).
    let hitE: { e: Explosive; hp: number } | null = null
    for (const ex of this.expl) {
      if (ex.hp <= 0 || ex.e.kind !== 'tank') continue
      if (Math.hypot(ex.e.x - mx, ex.e.z - mz) > len / 2 + 0.03) continue
      const t = segmentCapsule(ax, ay, az, bx, by, bz, ex.e.x, ex.e.z, EXPLOSIVE.tank.h, EXPLOSIVE.tank.hitR + PROJECTILE_RADIUS)
      if (t !== null && t < bestT) {
        bestT = t
        hitZ = null
        hitO = null
        hitE = ex
      }
    }
    if (hitO && hitO.kind === 'car') hitE = this.expl.find((ex) => ex.e.ob === hitO!.id && ex.hp > 0) ?? null
    let ground = false
    if (by <= 0 && bestT === Infinity) {
      bestT = ay / Math.max(ay - by, 1e-6)
      ground = true
    }
    if (bestT === Infinity) {
      p.x = bx
      p.y = by
      p.z = bz
      p.travelled += len
      const out = Math.abs(bx) > this.hx + 0.08 || Math.abs(bz) > this.hz + 0.08
      if (out || (!p.gravity && p.travelled > p.w.range) || p.travelled > 2) {
        this.ctx.emit({ k: 'zhit', id: p.id, p: [ROUND(bx), ROUND(by), ROUND(bz)], z: 0, miss: 1 })
        return false
      }
      return true
    }
    const hx = ax + (bx - ax) * bestT
    const hy = Math.max(0, ay + (by - ay) * bestT)
    const hz = az + (bz - az) * bestT
    const st = this.stats.get(p.owner)
    if (p.w.id === 'grenade') {
      this.blasts.push({ x: hx, y: hy, z: hz, radius: p.w.radius ?? 0.075, damage: p.w.damage * p.mult, by: p.owner, kind: 'grenade', stunMs: 250 })
      this.ctx.emit({ k: 'zhit', id: p.id, p: [ROUND(hx), ROUND(hy), ROUND(hz)], z: 0, w: 3 })
      return false
    }
    if (hitZ) {
      if (st) st.hits++
      let killed: boolean
      let crit = false
      if (p.w.id === 'freeze') {
        // Congelante: daño leve y hielo en un área chica.
        killed = this.damage(hitZ, p.w.damage * p.mult, p.owner)
        for (const z of this.zombies) {
          if (z.dead) continue
          if (Math.hypot(z.x - hx, z.z - hz) < (p.w.radius ?? 0.035) + z.radius) {
            z.frozenUntil = now + (z.boss ? FREEZE.ms * 0.4 : FREEZE.ms)
            z.burnUntil = 0
          }
        }
      } else {
        const owner = this.defenders.get(p.owner)
        crit = !!owner && this.ctx.random() < CARDS.crit * this.lvl(owner, 'crit')
        if (owner && this.lvl(owner, 'fire') > 0) {
          hitZ.burnUntil = now + CARDS.burnMs
          hitZ.burnBy = p.owner
        }
        const sl = Math.hypot(p.vx, p.vz) || 1
        hitZ.srcX = hitZ.x - (p.vx / sl) * 0.1
        hitZ.srcZ = hitZ.z - (p.vz / sl) * 0.1
        hitZ.srcF = p.w.id === 'shotgun' ? 0.6 : 0
        killed = this.damage(hitZ, p.w.damage * p.mult * (crit ? CARDS.critMult : 1), p.owner)
        // Retroceso leve en la dirección del disparo.
        if (!killed && !hitZ.boss) this.nudge(hitZ, (p.vx / sl) * 0.0025, (p.vz / sl) * 0.0025)
      }
      this.ctx.emit({ k: 'zhit', id: p.id, p: [ROUND(hx), ROUND(hy), ROUND(hz)], z: hitZ.id, k2: killed ? 1 : 0, w: WEAPONS.indexOf(p.w), cr: crit ? 1 : 0 })
      if (p.pierce > 0) {
        // Sigue de largo: atraviesa al zombie.
        p.pierce--
        p.hitIds.push(hitZ.id)
        p.x = hx + p.vx * 0.002
        p.y = hy
        p.z = hz + p.vz * 0.002
        p.travelled += len * bestT
        return true
      }
      return false
    }
    if (hitE) {
      if (st) st.hits++
      this.damageExplosive(hitE, p.w.damage * p.mult, p.owner)
      this.ctx.emit({ k: 'zhit', id: p.id, p: [ROUND(hx), ROUND(hy), ROUND(hz)], z: 0, ex: hitE.e.id, w: WEAPONS.indexOf(p.w) })
      return false
    }
    this.ctx.emit({ k: 'zhit', id: p.id, p: [ROUND(hx), ROUND(hy), ROUND(hz)], z: 0, o: hitO ? hitO.id : 0, g: ground ? 1 : 0, w: WEAPONS.indexOf(p.w) })
    return false
  }

  private updateMines(now: number): void {
    const keep: Mine[] = []
    for (const m of this.mines) {
      if (now >= m.dieAt) {
        this.ctx.emit({ k: 'zmineoff', id: m.id })
        continue
      }
      const armed = now >= m.armAt
      const trig = armed && this.zombies.some((z) => !z.dead && now >= z.emergeUntil && Math.hypot(z.x - m.x, z.z - m.z) < MINE.trigger + z.radius)
      if (trig) {
        const w = WEAPONS.find((x) => x.id === 'mine')!
        this.blasts.push({ x: m.x, y: 0.005, z: m.z, radius: w.radius ?? 0.09, damage: w.damage, by: m.owner, kind: 'mine', stunMs: 400 })
        this.ctx.emit({ k: 'zmineoff', id: m.id, boom: 1 })
        continue
      }
      keep.push(m)
    }
    this.mines = keep
  }

  /** Explosiones pendientes (en cadena: un explosivo puede hacer estallar a otro). */
  private resolveBlasts(): void {
    const now = this.ctx.now()
    for (let guard = 0; this.blasts.length && guard < 64; guard++) {
      const b = this.blasts.shift()!
      let hits = 0
      for (const z of this.zombies) {
        if (z.dead) continue
        const d = Math.hypot(z.x - b.x, z.z - b.z) - z.radius
        if (d > b.radius) continue
        const fall = 1 - 0.5 * clamp(d / b.radius, 0, 1)
        z.stunUntil = Math.max(z.stunUntil, now + b.stunMs)
        if (!z.boss) {
          const l = Math.hypot(z.x - b.x, z.z - b.z) || 1
          this.nudge(z, ((z.x - b.x) / l) * 0.008 * fall, ((z.z - b.z) / l) * 0.008 * fall)
        }
        z.srcX = b.x
        z.srcZ = b.z
        z.srcF = b.kind === 'perk' ? 0.8 : b.kind === 'bloater' ? 1 : 1.3 * fall
        this.damage(z, b.damage * fall, b.by)
        hits++
      }
      // Las explosiones hacen estallar garrafas y autos cercanos (en cadena, con demora).
      for (const ex of this.expl) {
        if (ex.hp <= 0) continue
        const d = Math.hypot(ex.e.x - b.x, ex.e.z - b.z)
        if (d < b.radius + (ex.e.kind === 'car' ? 0.02 : 0.008)) this.damageExplosive(ex, b.damage * (1 - 0.5 * clamp(d / b.radius, 0, 1)) + 1, b.by)
      }
      if (b.by && hits) {
        const st = this.stats.get(b.by)
        if (st && b.kind !== 'bloater') st.hits++
      }
      // Los explosivos aturden al defensor que está muy cerca.
      if (b.kind === 'bloater') {
        for (const d of this.defenders.values()) {
          if (Math.hypot(d.x - b.x, d.z - b.z) < b.radius * 0.6) d.stunUntil = Math.max(d.stunUntil, now + 600)
        }
      }
      this.ctx.emit({ k: 'zboom', kind: b.kind, by: b.by, p: [ROUND(b.x), ROUND(b.y), ROUND(b.z)], r: b.radius, n: hits })
    }
    this.blasts = []
  }

  // ───────────── Daño y bajas ─────────────

  /** Aplica daño. Devuelve true si lo mató. */
  private damage(z: Zombie, amount: number, by: string, dot = false): boolean {
    if (z.dead || amount <= 0) return false
    const now = this.ctx.now()
    z.hp -= amount * (now < z.frozenUntil && !dot ? FROZEN_DAMAGE : 1)
    if (by) {
      if (by !== z.hitA) {
        z.hitB = z.hitA
        z.hitBAt = z.hitAAt
        z.hitA = by
      }
      z.hitAAt = now
    }
    if (z.type === 'mutant' && !z.enraged && z.hp > 0 && z.hp < z.maxHp * 0.5) {
      // Mutante herido: se transforma y acelera.
      z.enraged = true
      z.speed = MUTANT_FAST_SPEED
      z.busyUntil = now + 700
      z.anim = ZA.roar
      z.animUntil = now + 700
      this.ctx.emit({ k: 'zmutate', z: z.id, p: [ROUND(z.x), ROUND(z.z)] })
    }
    if (z.hp <= 0) {
      this.kill(z, by)
      return true
    }
    return false
  }

  private kill(z: Zombie, by: string): void {
    z.dead = true
    const now = this.ctx.now()
    // Combo cooperativo: dos jugadores distintos lo dañaron hace poco.
    const combo = !this.versus && !!z.hitB && z.hitB !== z.hitA && now - z.hitBAt < COMBO_WINDOW_MS
    const pts = Math.round((z.boss ? ZDEFS.boss.points * z.boss.scale : z.def.points) * (combo ? 1.5 : 1))
    const killer = by || z.hitA
    if (killer) {
      this.addScore(killer, combo ? Math.ceil(pts / 2) : pts)
      if (combo) this.addScore(z.hitB, Math.floor(pts / 2))
      const st = this.stats.get(killer)
      if (st) {
        st.kills++
        if (combo) st.combos++
        if (z.boss) st.bosses++
      }
      for (const pid of combo ? [killer, z.hitB] : [killer]) {
        const d = this.defenders.get(pid)
        if (d) d.sp = Math.min(100, d.sp + (SPECIAL.perKill * (z.boss ? 6 : 1) + (combo ? SPECIAL.perCombo : 0)) * (1 + CARDS.adren * this.lvl(d, 'adren')))
      }
    }
    this.ctx.emit({
      k: 'zdie',
      z: z.id,
      t: Z_TYPES.indexOf(z.type),
      by: killer,
      pts,
      combo: combo ? z.hitB : '',
      p: [ROUND(z.x), ROUND(z.height * 0.5), ROUND(z.z)],
      s: [ROUND(z.srcX), ROUND(z.srcZ), ROUND(z.srcF, 100)],
    })
    // Carga explosiva: a veces la baja estalla y arrastra a los de al lado.
    const kd = killer ? this.defenders.get(killer) : undefined
    if (kd && z.type !== 'bloater' && this.ctx.random() < CARDS.boom * this.lvl(kd, 'boom')) {
      this.blasts.push({ x: z.x, y: 0.01, z: z.z, radius: CARDS.boomRadius, damage: CARDS.boomDamage, by: killer, kind: 'perk', stunMs: 200 })
    }
    if (z.type === 'bloater') {
      this.blasts.push({ x: z.x, y: z.height * 0.4, z: z.z, radius: BLOATER_BLAST.radius, damage: BLOATER_BLAST.damage, by: killer, kind: 'bloater', stunMs: 300 })
    }
    if (z.type === 'mutant') {
      for (let i = 0; i < MUTANT_SPLIT; i++) {
        const a = (i / MUTANT_SPLIT) * TAU + this.ctx.random()
        this.addLarva(z.x + Math.cos(a) * 0.012, z.z + Math.sin(a) * 0.012, now + 120, false)
      }
      this.ctx.emit({ k: 'zsplit', z: z.id, n: MUTANT_SPLIT, p: [ROUND(z.x), ROUND(z.z)] })
    }
    if (z.boss) {
      this.blasts.push({ x: z.x, y: 0.02, z: z.z, radius: 0.12, damage: 6, by: killer, kind: 'boss', stunMs: 800 })
      this.dropItem(z.x + 0.02, z.z)
      this.dropItem(z.x - 0.02, z.z)
      this.ctx.emit({ k: 'zboss', kind: 'die', id: z.id, name: z.boss.name, p: [ROUND(z.x), ROUND(z.z)] })
    } else if (z.type !== 'larva' && this.ctx.random() < ITEMS.dropChance) {
      this.dropItem(z.x, z.z)
    }
  }

  private dropItem(x: number, z: number): void {
    if (this.items.length >= 3) return
    const kind = ITEM_KINDS[Math.floor(this.ctx.random() * ITEM_KINDS.length)]
    const it: Item = { id: this.nextId++, kind, x, z, dieAt: this.ctx.now() + ITEMS.lifeMs }
    this.items.push(it)
    this.ctx.emit({ k: 'zdrop', id: it.id, kind, p: [ROUND(x), ROUND(z)] })
  }

  private addScore(pid: string, pts: number): void {
    if (!pid) return
    this.scores.set(pid, (this.scores.get(pid) ?? 0) + Math.round(pts))
  }

  // ───────────── Explosivos del mapa ─────────────

  private damageExplosive(ex: { e: Explosive; hp: number }, amount: number, by: string): void {
    if (ex.hp <= 0) return
    ex.hp -= amount
    if (ex.hp > 0) return
    ex.hp = 0
    const def = EXPLOSIVE[ex.e.kind]
    const b: Blast = { x: ex.e.x, y: 0.01, z: ex.e.z, radius: def.radius, damage: def.damage, by, kind: ex.e.kind, stunMs: 500 }
    this.delayed.push({ at: this.ctx.now() + EXPLOSIVE.chainMs, b })
    this.ctx.emit({ k: 'zexplode', id: ex.e.id, kind: ex.e.kind, by, p: [ROUND(ex.e.x), ROUND(ex.e.z)], ms: EXPLOSIVE.chainMs })
  }

  // ───────────── Cartas de mejora ─────────────

  private lvl(d: Defender, id: PerkId): number {
    return d.perks[PERK_INDEX[id]] ?? 0
  }

  private rechargeMs(d: Defender, w: WeaponDef): number {
    return (w.rechargeMs ?? 5000) * Math.pow(CARDS.nadeRecharge, this.lvl(d, 'nade'))
  }

  /** Tres cartas distintas que todavía se pueden subir; las de equipo, solo si sirven ahora. */
  private rollOffer(d: Defender): number[] {
    const damaged = this.map.obstacles.some((o) => o.kind === 'barricade' && (this.barHp.get(o.id) ?? 0) < BARRICADE_HP * 0.7)
    const pool = PERKS.map((p, i) => ({ p, i })).filter(({ p, i }) => {
      if (d.perks[i] >= p.max) return false
      if (p.id === 'heal') return this.infection >= 12
      if (p.id === 'fort') return damaged
      if (p.id === 'nade') return this.wave + 1 >= 3
      return true
    })
    shuffle(pool, this.ctx.random)
    // La de equipo útil aparece primero si hay una (la infección alta es una urgencia).
    pool.sort((a, b) => (b.p.team ? 1 : 0) - (a.p.team ? 1 : 0))
    const urgent = pool.filter((x) => x.p.team).slice(0, 1)
    const rest = pool.filter((x) => !x.p.team)
    return [...urgent, ...rest].slice(0, CARDS.choices).map((x) => x.i)
  }

  private choosePerk(d: Defender, i: number): void {
    const p = PERKS[i]
    if (!p || d.perks[i] >= p.max) return
    d.perks[i]++
    d.offer = []
    const now = this.ctx.now()
    if (p.id === 'heal') this.infection = Math.max(0, this.infection - CARDS.heal)
    if (p.id === 'fort') {
      for (const o of this.map.obstacles) if (o.kind === 'barricade') this.barHp.set(o.id, Math.round(BARRICADE_HP * CARDS.fortHp))
      this.rebuildField()
    }
    if (p.id === 'nade') {
      WEAPONS.forEach((w, wi) => {
        if (w.charges) d.charges[wi] = Math.min(w.charges + this.lvl(d, 'nade'), d.charges[wi] + 1)
      })
    }
    this.ctx.emit({ k: 'zperk', by: d.id, p: i, lvl: d.perks[i] })
    if (this.phase === 'break' && [...this.defenders.values()].every((x) => !x.offer.length)) {
      this.phaseUntil = Math.min(this.phaseUntil, now + CARDS.afterAllMs)
    }
  }

  // ───────────── Utilidades ─────────────

  private obstacleAlive(o: Obstacle): boolean {
    return o.kind !== 'barricade' || (this.barHp.get(o.id) ?? 0) > 0
  }

  private rebuildField(): void {
    this.field = buildFlowField(this.map, (o) => this.obstacleAlive(o))
  }

  /** ¿Hay un edificio u obstáculo alto entre dos puntos? */
  private blockedLine(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    for (const o of this.map.obstacles) {
      if (!this.obstacleAlive(o)) continue
      const t = segmentBox(ax, ay, az, bx, by, bz, o)
      if (t !== null && t < 0.98) return true
    }
    return false
  }

  // ───────────── Final ─────────────

  private finish(): void {
    if (this.phase !== 'over' || this.overAt === Infinity) return
    this.overAt = Infinity
    const lines = this.ctx.players().map((p) => {
      const st = this.stats.get(p.id) ?? { shots: 0, hits: 0, kills: 0, combos: 0, bosses: 0, specials: 0 }
      return {
        playerId: p.id,
        name: p.name,
        color: getCharacter(p.characterId).accent,
        score: this.scores.get(p.id) ?? 0,
        stats: {
          bajas: st.kills,
          disparos: st.shots,
          precision: st.shots ? Math.min(100, Math.round((st.hits / st.shots) * 100)) : 0,
          combos: st.combos,
          jefes: st.bosses,
          oleada: this.wave,
        },
      }
    })
    lines.sort((a, b) => b.score - a.score)
    const teamScore = lines.reduce((a, l) => a + l.score, 0)
    this.ctx.end({ outcome: this.outcome, teamScore, lines })
  }

  snapshot(): ZSnapshot {
    const now = this.ctx.now()
    const z: number[] = []
    for (const zz of this.zombies) {
      if (zz.dead) continue
      let f = 0
      if (now < zz.frozenUntil) f |= ZF.frozen
      if (now < zz.burnUntil) f |= ZF.burning
      if (zz.enraged) f |= ZF.enraged
      if (now < zz.stunUntil) f |= ZF.stunned
      if (now < zz.emergeUntil) f |= ZF.spawned
      z.push(
        zz.id,
        Z_TYPES.indexOf(zz.type),
        Math.round(zz.x * 1000),
        Math.round(zz.z * 1000),
        Math.round(wrap(zz.rot) * 100),
        Math.max(0, Math.round((zz.hp / zz.maxHp) * 100)),
        f,
        zz.anim,
      )
    }
    const def: DefenderSnap[] = [...this.defenders.values()].map((d) => ({
      i: d.id,
      x: ROUND(d.x, 10000),
      z: ROUND(d.z, 10000),
      r: ROUND(wrap(d.aim), 100),
      w: d.weapon,
      sp: Math.round(d.sp),
      fu: Math.round(d.fuel),
      ch: d.charges.slice(),
      f: now < d.firingUntil ? 1 : 0,
      s: now < d.stunUntil ? 1 : 0,
      bf: (now < d.rapidUntil ? BUFF.rapid : 0) | (now < d.powerUntil ? BUFF.power : 0),
      pk: d.perks.slice(),
    }))
    const bar: number[] = []
    for (const o of this.map.obstacles) {
      if (o.kind !== 'barricade') continue
      const hp = this.barHp.get(o.id) ?? 0
      if (hp > 0) bar.push(o.id, Math.round((hp / BARRICADE_HP) * 100))
    }
    const boss = this.zombies.find((zz) => zz.boss && !zz.dead)
    let arms = 0
    WEAPONS.forEach((w, i) => {
      if (w.unlockWave <= this.wave) arms |= 1 << i
    })
    return {
      map: { w: this.map.w, d: this.map.d, seed: this.map.seed },
      phase: this.phase,
      wave: this.wave,
      inf: ROUND(this.infection, 10),
      occ: ROUND(this.occupancy, 10),
      z,
      def,
      scores: Object.fromEntries(this.scores),
      team: [...this.scores.values()].reduce((a, b) => a + b, 0),
      bar,
      mines: this.mines.flatMap((m) => [m.id, Math.round(m.x * 1000), Math.round(m.z * 1000), now >= m.armAt ? 1 : 0]),
      boss: boss?.boss
        ? { id: boss.id, hp: Math.max(0, Math.round((boss.hp / boss.maxHp) * 100)), name: boss.boss.name, phase: boss.boss.phase, scale: boss.boss.scale }
        : null,
      next: this.phase === 'countdown' || this.phase === 'break' ? Math.max(0, this.phaseUntil - now) : 0,
      left: this.queue.reduce((a, g) => a + g.length, 0) + (this.bossPending ? 1 : 0),
      it: this.items.flatMap((it) => [it.id, ITEM_KINDS.indexOf(it.kind), Math.round(it.x * 1000), Math.round(it.z * 1000)]),
      arms,
      ex: this.expl.map((x) => Math.max(0, Math.round((x.hp / EXPLOSIVE[x.e.kind].hp) * 100))),
      cards: Object.fromEntries([...this.defenders.values()].map((d) => [d.id, d.offer.slice()])),
    }
  }

  // Solo para pruebas.
  debugState() {
    return { zombies: this.zombies, defenders: this.defenders, map: this.map, field: this.field, projectiles: this.projectiles }
  }
}

function fieldDist(f: FlowField, x: number, z: number): number {
  const i = Math.floor((x - f.x0) / NAV_CELL)
  const j = Math.floor((z - f.z0) / NAV_CELL)
  if (i < 0 || j < 0 || i >= f.nx || j >= f.nz) return Infinity
  return f.dist[j * f.nx + i]
}

function clamp(v: number, a: number, b: number): number {
  return v < a ? a : v > b ? b : v
}

function wrap(a: number): number {
  while (a > Math.PI) a -= TAU
  while (a < -Math.PI) a += TAU
  return a
}

function approachAngle(cur: number, target: number, maxStep: number): number {
  const d = wrap(target - cur)
  return wrap(cur + Math.max(-maxStep, Math.min(maxStep, d)))
}

function norm(x: number, z: number): [number, number] {
  const l = Math.hypot(x, z) || 1
  return [x / l, z / l]
}

function shuffle<T>(a: T[], rnd: () => number): void {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
}

export type { ZombieGame }

export const zombieGame: ServerGameFactory = {
  id: 'zombie-table-defense',
  dropIn: true,
  create: (ctx) => new ZombieGame(ctx),
}
