// Zombie Table Defense (cliente): ciudad, multitud de zombies, defensores, armas y efectos.
// Todo lo que importa lo decide el servidor; acá se interpola, se dibuja y se responde al toque
// al instante (fogonazo, sonido y vibración) mientras el disparo real viaja al servidor.

import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  RingGeometry,
  Sprite,
  SpriteMaterial,
  Vector3,
  type Material,
} from 'three'
import type { GameEvent } from '../../../shared/protocol'
import type { Calibration, Quat, Vec3 } from '../../../shared/types'
import { getCharacter } from '../../../shared/characters'
import {
  BUFF,
  DEFENDER,
  ITEM_KINDS,
  PERKS,
  PIT_RADIUS,
  WEAPONS,
  ZDEFS,
  Z_STRIDE,
  Z_TYPES,
  generateCity,
  type DefenderSnap,
  type ItemKind,
  type ZSnapshot,
} from '../../../shared/zombies'
import { Animator } from '../../engine/Animator'
import { audio, type Sfx } from '../../engine/audio'
import { haptic } from '../../engine/haptics'
import { fitHeight, humanModel } from '../../engine/assets'
import { findArms, gunModel, reach, withAliases, type Arms } from './survivor'
import { labelTexture } from '../../engine/fx/textures'
import { HudStore, type ClientGame, type GameContext, type PointerInput } from '../types'
import { buildCity, buildPit, type CityView, type PitView } from './city'
import { Crowd, type ZState } from './crowd'
import { Decals, FlameJet, ITEM_STYLE, ItemView, Lightning, MineView, Projectiles, throwArc } from './zfx'

export type ZPhase = 'loading' | ZSnapshot['phase']

export interface ZBanner {
  id: number
  title: string
  sub: string
  tone: 'wave' | 'boss' | 'clear' | 'unlock' | 'danger' | 'combo' | 'win' | 'lose'
  ms: number
}

export interface ZHud {
  phase: ZPhase
  mode: string
  wave: number
  inf: number
  occ: number
  team: number
  scores: Record<string, number>
  weapon: number
  arms: number
  charges: number[]
  fuel: number
  sp: number
  stunned: boolean
  buffs: number
  boss: { name: string; hp: number; phase: number } | null
  next: number
  left: number
  banner: ZBanner | null
  aiming: boolean
  hint: string
  /** Arma recién habilitada (para resaltarla en la barra). */
  fresh: number
  outcome: '' | 'victory' | 'defeat'
  /** Se acaba de pulsar (para el pulso del contador de infección). */
  infPulse: number
  virtual: boolean
  /** Zombies vivos en la mesa. */
  alive: number
  /** Cartas de mejora que me ofrecen ahora (índices en PERKS) y las que ya tengo. */
  cards: number[]
  perks: number[]
  /** Racha de bajas seguidas (DOBLE, TRIPLE...). */
  streak: { id: number; n: number; text: string } | null
}

interface ParsedSnap {
  t: number
  s: ZSnapshot
  z: Map<number, ZState>
  d: Map<string, DefenderSnap>
}

interface DefView {
  id: string
  group: Group
  body: Group
  animator: Animator | null
  gun: Group
  gunTip: Mesh
  marker: Mesh
  label: Sprite | null
  color: string
  accent: string
  characterId: string
  x: number
  z: number
  r: number
  clip: string
  recoil: number
  stunned: boolean
  moving: number
  lastFlash: number
  weapon: number
  dead: boolean
  /** Brazos del humano (para sostener el arma) y modelo de arma actual. */
  arms: Arms | null
  side: number
  gunKind: string
  gunModel: Group | null
}

interface Firing {
  id: number
  x: number
  y: number
  sx: number
  sy: number
  t: number
  shots: number
  onZombie: boolean
}

interface PendingBoom {
  p: Vector3
  at: number
  run: () => void
}

const INTERP_DELAY = 100
const STAND_EVERY_MS = 250
const BLOOD = '#7a160f'
const GOO = '#3d6b16'
const BOOM_COLOR: Record<string, string> = { grenade: '#ffb347', mine: '#ff5a3d', bloater: '#9cff3d', special: '#ffd23f', tank: '#ff8a2a', car: '#ff6a1a', perk: '#ffb347' }
/** Textos de racha: bajas propias seguidas (menos de 1,4 s entre una y otra). */
const STREAK_TEXT = ['', '', '¡DOBLE!', '¡TRIPLE!', '¡CUÁDRUPLE!', '¡MASACRE!', '¡IMPARABLE!', '¡LEYENDA!']
const STREAK_GAP_MS = 1400
const SHOT_SFX: Record<string, Sfx> = { pistol: 'pistol', shotgun: 'shotgun', rifle: 'rifle', grenade: 'launch', freeze: 'freeze' }
const ITEM_TEXT: Record<ItemKind, string> = {
  rapid: 'Disparo rápido',
  power: 'Daño doble',
  repair: 'Barricadas reparadas',
}

export class ZombieGame implements ClientGame {
  readonly hud: HudStore<ZHud>
  private root = new Group()
  private world = new Group()
  private crowd = new Crowd()
  private cardSent = false
  private streakN = 0
  private streakAt = 0
  private streakId = 0
  /** Congela un instante las animaciones en los golpes fuertes (sensación de impacto). */
  private hitStop = 0
  /** Cámara lenta (muerte del jefe). */
  private slowMo = 0
  private projectiles: Projectiles
  private lightning = new Lightning()
  private flames = new Map<string, FlameJet>()
  private decals = new Decals()
  private city: CityView | null = null
  private pit: PitView | null = null
  private cityKey = ''
  private snaps: ParsedSnap[] = []
  private defs = new Map<string, DefView>()
  private mines = new Map<number, { view: MineView; showAt: number }>()
  private mineLand = new Map<number, number>()
  private items = new Map<number, ItemView>()
  private firing: Firing | null = null
  private lastFire = new Array<number>(WEAPONS.length).fill(-1e9)
  /** Medio ancho y medio largo de la mesa (m). */
  private mapHalf: [number, number] = [0.3, 0.2]
  /** Última arma de fuego continuo elegida: a ella se vuelve cuando se agotan granadas o explosivos. */
  private mainWeapon = 0
  private pressFired = false
  private reticle: Mesh
  private reticleOn = 0
  private lastStand = 0
  private sentStand = NaN
  private shake = 0
  private time = 0
  private disposed = false
  private bannerSeq = 0
  private bannerTimer: ReturnType<typeof setTimeout> | null = null
  private hintTimer: ReturnType<typeof setTimeout> | null = null
  private pendingBooms: PendingBoom[] = []
  private landed: { p: Vector3; at: number }[] = []
  private infShown = 0
  private lastBossHp = -1
  private stunnedUntil = 0
  private tutorialStep = 0
  private ambientT = 0
  private myColor = '#ffd23f'
  private gunGeo = { body: new BoxGeometry(1, 1, 1), barrel: new CylinderGeometry(1, 1, 1, 8) }
  private gunMats: Material[] = []

  constructor(private ctx: GameContext) {
    const mode = ctx.room().modeId
    const virtual = ctx.engine.mode === 'virtual'
    this.hud = new HudStore<ZHud>({
      phase: 'loading',
      mode,
      wave: 0,
      inf: 0,
      occ: 0,
      team: 0,
      scores: {},
      weapon: 0,
      arms: 1,
      charges: WEAPONS.map((w) => w.charges ?? 0),
      fuel: 100,
      sp: 0,
      stunned: false,
      buffs: 0,
      boss: null,
      next: 0,
      left: 0,
      banner: null,
      aiming: false,
      hint: virtual
        ? 'Mantené el dedo sobre los zombies para disparar. Con dos dedos girás y acercás la vista.'
        : 'Mantené el dedo sobre los zombies para disparar. Caminá alrededor de la mesa para moverte.',
      fresh: -1,
      outcome: '',
      infPulse: 0,
      virtual,
      alive: 0,
      cards: [],
      perks: PERKS.map(() => 0),
      streak: null,
    })
    const me = ctx.room().players.find((p) => p.id === ctx.playerId)
    if (me) this.myColor = getCharacter(me.characterId).accent
    this.projectiles = new Projectiles(ctx.engine.fx)
    this.root.add(this.world, this.crowd.root, this.projectiles.root, this.lightning.root, this.decals.root)
    // Mira: anillo en el piso (o sobre el zombie) donde va el disparo.
    this.reticle = new Mesh(
      new RingGeometry(0.008, 0.011, 28),
      new MeshBasicMaterial({ color: new Color(this.myColor), transparent: true, opacity: 0, depthWrite: false, side: DoubleSide }),
    )
    this.reticle.rotation.x = -Math.PI / 2
    this.reticle.renderOrder = 30
    this.root.add(this.reticle)
    ctx.engine.content.add(this.root)
    this.pit = buildPit(PIT_RADIUS)
    this.world.add(this.pit.root)
    if (virtual) ctx.engine.setOrbit(this.virtualYaw(), 0.9, 0.78)
  }

  // ───────────── Construcción ─────────────

  private ensureCity(s: ZSnapshot): void {
    const key = `${s.map.w}:${s.map.d}:${s.map.seed}`
    if (key === this.cityKey) return
    this.cityKey = key
    this.mapHalf = [s.map.w / 2, s.map.d / 2]
    if (this.city) {
      this.world.remove(this.city.root)
      this.city.dispose()
    }
    this.city = buildCity(generateCity(s.map.w, s.map.d, s.map.seed))
    this.world.add(this.city.root)
  }

  private createDefender(id: string): DefView {
    const player = this.ctx.room().players.find((p) => p.id === id)
    const ch = getCharacter(player?.characterId ?? '')
    const group = new Group()
    const body = new Group()
    group.add(body)
    // Anillo del color del jugador bajo los pies: se reconoce a cada uno desde lejos.
    const marker = new Mesh(
      new RingGeometry(0.011, 0.015, 32),
      new MeshBasicMaterial({ color: new Color(ch.accent), transparent: true, opacity: 0.85, depthWrite: false, side: DoubleSide }),
    )
    marker.rotation.x = -Math.PI / 2
    marker.position.y = 0.0015
    marker.renderOrder = 4
    group.add(marker)
    const gun = this.buildGun(ch.accent)
    group.add(gun)
    const gunTip = gun.userData.tip as Mesh
    let label: Sprite | null = null
    if (id !== this.ctx.playerId && player) {
      label = new Sprite(new SpriteMaterial({ map: labelTexture(player.name, ch.accent), depthTest: false, transparent: true }))
      label.scale.set(0.05, 0.0125, 1)
      label.position.y = DEFENDER.height + 0.018
      label.renderOrder = 40
      group.add(label)
    }
    this.world.add(group)
    const dv: DefView = {
      id,
      group,
      body,
      animator: null,
      gun,
      gunTip,
      marker,
      label,
      color: ch.color,
      accent: ch.accent,
      characterId: player?.characterId ?? '',
      x: 0,
      z: 0,
      r: 0,
      clip: 'Idle',
      recoil: 0,
      stunned: false,
      moving: 0,
      lastFlash: 0,
      weapon: -1,
      dead: false,
      arms: null,
      side: 1,
      gunKind: '',
      gunModel: null,
    }
    this.defs.set(id, dv)
    void humanModel(player?.characterId ?? '', ch.color)
      .then((inst) => {
        if (this.disposed || this.defs.get(id) !== dv) return
        fitHeight(inst.scene, DEFENDER.height)
        dv.body.add(inst.scene)
        dv.animator = new Animator(inst.scene, withAliases(inst.animations))
        dv.animator.play('Idle', { fade: 0 })
        dv.arms = findArms(inst.scene)
        if (dv.arms) {
          dv.side = dv.arms.side
          dv.gun.position.x = dv.side * 0.003
        }
      })
      .catch(() => {
        // Sin modelo: un cuerpo simple del color del personaje para que igual se vea al defensor.
        const m = new Mesh(new CylinderGeometry(0.008, 0.01, DEFENDER.height, 12), new MeshStandardMaterial({ color: ch.color, roughness: 0.5 }))
        m.position.y = DEFENDER.height / 2
        m.castShadow = true
        dv.body.add(m)
      })
    return dv
  }

  private buildGun(accent: string): Group {
    const g = new Group()
    const dark = new MeshStandardMaterial({ color: '#23252e', roughness: 0.45, metalness: 0.7 })
    const tipMat = new MeshBasicMaterial({ color: new Color(accent) })
    this.gunMats.push(dark, tipMat)
    const body = new Mesh(this.gunGeo.body, dark)
    body.scale.set(0.0045, 0.005, 0.012)
    body.position.set(0, 0, 0.002)
    const barrel = new Mesh(this.gunGeo.barrel, dark)
    barrel.scale.set(0.0014, 0.012, 0.0014)
    barrel.rotation.x = Math.PI / 2
    barrel.position.set(0, 0.001, 0.012)
    const tip = new Mesh(this.gunGeo.barrel, tipMat)
    tip.scale.set(0.0017, 0.002, 0.0017)
    tip.rotation.x = Math.PI / 2
    tip.position.set(0, 0.001, 0.018)
    body.castShadow = true
    g.add(body, barrel, tip)
    g.position.set(0.003, DEFENDER.muzzle - 0.003, 0.008)
    g.userData.tip = tip
    return g
  }

  onCalibration(_cal: Calibration): void {
    // El tamaño del mapa lo fija el servidor en la instantánea (se reconstruye si cambia).
  }

  // ───────────── Red ─────────────

  onSnapshot(t: number, state: unknown): void {
    const s = state as ZSnapshot
    if (!s || !Array.isArray(s.z)) return
    this.ensureCity(s)
    const z = new Map<number, ZState>()
    for (let i = 0; i + Z_STRIDE <= s.z.length; i += Z_STRIDE) {
      const type = Z_TYPES[s.z[i + 1]] ?? 'walker'
      z.set(s.z[i], {
        id: s.z[i],
        type,
        x: s.z[i + 2] / 1000,
        z: s.z[i + 3] / 1000,
        rot: s.z[i + 4] / 100,
        hp: s.z[i + 5],
        flags: s.z[i + 6],
        anim: s.z[i + 7],
      })
    }
    const d = new Map<string, DefenderSnap>()
    for (const df of s.def) d.set(df.i, df)
    this.snaps.push({ t, s, z, d })
    while (this.snaps.length > 30) this.snaps.shift()
    this.syncStatic(s)

    const mine = d.get(this.ctx.playerId)
    const prev = this.hud.state
    const arms = s.arms
    let weapon = prev.weapon
    if (!(arms & (1 << weapon))) weapon = 0
    const stunned = mine?.s === 1
    if (stunned && !prev.stunned) {
      this.stunnedUntil = performance.now() + DEFENDER.grabMs
    }
    this.hud.set({
      phase: s.phase,
      wave: s.wave,
      inf: s.inf,
      occ: s.occ,
      team: s.team,
      scores: s.scores,
      arms,
      weapon,
      charges: mine ? mine.ch : prev.charges,
      fuel: mine ? mine.fu : prev.fuel,
      sp: mine ? mine.sp : prev.sp,
      stunned,
      buffs: mine ? mine.bf : 0,
      boss: s.boss ? { name: s.boss.name, hp: s.boss.hp, phase: s.boss.phase } : null,
      next: s.next,
      left: s.left,
      alive: Math.floor(s.z.length / Z_STRIDE),
      cards: this.cardSent && s.phase === 'break' ? [] : (s.cards?.[this.ctx.playerId] ?? []),
      perks: mine?.pk ?? prev.perks,
    })
    if (s.phase !== 'break') this.cardSent = false
    this.tutorial(s)
  }

  /** Barricadas, explosivos y mejoras: aparecen y desaparecen según el servidor. */
  private syncStatic(s: ZSnapshot): void {
    if (this.city && s.ex) {
      const list = this.city.explosives
      let i = 0
      for (const id of list.keys()) this.city.setExplosive(id, s.ex[i++] ?? 100)
    }
    if (this.city) {
      const standing = new Map<number, number>()
      for (let i = 0; i + 1 < s.bar.length; i += 2) standing.set(s.bar[i], s.bar[i + 1])
      for (const [id, b] of this.city.barricades) {
        const hp = standing.get(id)
        const up = hp !== undefined
        if (up && !b.group.visible) {
          // Reparada: vuelve a aparecer con un destello.
          b.group.visible = true
          this.ctx.engine.fx.spawn(new Vector3(b.obstacle.x, 0.005, b.obstacle.z), '#4be39a')
        }
        if (!up && b.group.visible && b.hp > 0) b.group.visible = false
        b.hp = hp ?? 0
        if (up) {
          // Cuanto más dañada, más inclinada y hundida.
          const dmg = 1 - (hp ?? 100) / 100
          b.group.rotation.z = dmg * 0.18 * ((id % 2) * 2 - 1)
          b.group.position.y = -dmg * 0.003
        }
      }
    }
    const now = performance.now()
    const seenM = new Set<number>()
    for (let i = 0; i + 3 < s.mines.length; i += 4) {
      const id = s.mines[i]
      seenM.add(id)
      let m = this.mines.get(id)
      if (!m) {
        const view = new MineView(s.mines[i + 1] / 1000, s.mines[i + 2] / 1000)
        this.world.add(view.root)
        m = { view, showAt: this.mineLand.get(id) ?? now }
        this.mines.set(id, m)
      }
      m.view.setArmed(s.mines[i + 3] === 1, this.time)
    }
    for (const [id, m] of this.mines) {
      if (seenM.has(id)) continue
      this.world.remove(m.view.root)
      m.view.dispose()
      this.mines.delete(id)
    }
    const seenI = new Set<number>()
    for (let i = 0; i + 3 < s.it.length; i += 4) {
      const id = s.it[i]
      seenI.add(id)
      if (!this.items.has(id)) {
        const kind = ITEM_KINDS[s.it[i + 1]] ?? 'rapid'
        const view = new ItemView(kind, s.it[i + 2] / 1000, s.it[i + 3] / 1000)
        this.world.add(view.root)
        this.items.set(id, view)
      }
    }
    for (const [id, v] of this.items) {
      if (seenI.has(id)) continue
      this.world.remove(v.root)
      v.dispose()
      this.items.delete(id)
    }
  }

  onPoses(_poses: Record<string, { p: Vec3; q: Quat }>): void {
    // Cada jugador se ve como su defensor sobre la mesa (la posición la decide el servidor).
  }

  onEvent(_t: number, ev: GameEvent): void {
    const fx = this.ctx.engine.fx
    const me = this.ctx.playerId
    const num = (v: unknown) => (typeof v === 'number' ? v : 0)
    const arr = (v: unknown) => (Array.isArray(v) ? (v as number[]) : [])
    const p2 = (v: unknown, y = 0.01) => {
      const a = arr(v)
      return new Vector3(a[0] ?? 0, a.length > 2 ? a[1] : y, a.length > 2 ? a[2] : (a[1] ?? 0))
    }
    switch (ev.k) {
      case 'countdown':
        audio.play('beep')
        this.banner('¡Prepárense!', 'Defiendan el centro de la ciudad', 'wave', 2200)
        break

      case 'zshot': {
        const w = num(ev.w)
        const wd = WEAPONS[w]
        const pr = arr(ev.pr)
        const by = String(ev.by)
        for (let i = 0; i + 6 < pr.length; i += 7) {
          const o = new Vector3(pr[i + 1], pr[i + 2], pr[i + 3])
          this.projectiles.spawn(pr[i], w, o, new Vector3(pr[i + 4], pr[i + 5], pr[i + 6]))
        }
        const dv = this.defs.get(by)
        if (dv) {
          dv.recoil = wd.id === 'shotgun' ? 1 : 0.6
          if (dv.weapon !== w) this.swapGun(dv, w)
        }
        if (by !== me && pr.length >= 4) {
          const o = new Vector3(pr[1], pr[2], pr[3])
          fx.flash(o, wd.color, wd.id === 'shotgun' ? 0.035 : 0.022, 0.07)
          audio.play(SHOT_SFX[wd.id] ?? 'pistol', o)
        }
        break
      }

      case 'zhit': {
        const id = num(ev.id)
        const p = p2(ev.p)
        const w = num(ev.w)
        const wd = WEAPONS[w] ?? WEAPONS[0]
        const crit = num(ev.cr) === 1
        const zid = num(ev.z)
        const onEnd = () => {
          this.hitEffect(p, wd.id, zid, num(ev.k2) === 1, num(ev.o) > 0 || num(ev.ex) > 0, num(ev.g) === 1, num(ev.miss) === 1, id)
          const zv = zid > 0 ? this.crowd.views.get(zid) : undefined
          if (zv && num(ev.k2) !== 1) this.crowd.hit(zid, zv.x - p.x, zv.z - p.z, wd.id === 'shotgun' ? 1.6 : crit ? 2 : 1)
          if (crit) {
            fx.floatText(p.clone().setY(p.y + 0.02), 'CRÍTICO', '#ffd23f', 0.024)
            fx.sparks.burst(p, { count: 14, color: '#ffe27a', whiten: 0.6, speed: [0.08, 0.25], life: [0.15, 0.35], size: [0.002, 0.005] })
            this.hitStop = Math.max(this.hitStop, 0.045)
          }
        }
        if (!this.projectiles.finish(id, p, onEnd)) onEnd()
        break
      }

      case 'zflame': {
        const dv = this.defs.get(String(ev.by))
        if (!dv) break
        const a = num(ev.a)
        const dir = new Vector3(Math.sin(a), 0.08, Math.cos(a))
        const o = new Vector3(dv.x + Math.sin(a) * 0.016, DEFENDER.muzzle, dv.z + Math.cos(a) * 0.016)
        let jet = this.flames.get(String(ev.by))
        if (!jet) {
          const fw = WEAPONS.find((w) => w.id === 'flamer')
          jet = new FlameJet(fw?.range ?? 0.17, fw?.spread ?? 0.36)
          this.flames.set(String(ev.by), jet)
          this.root.add(jet.root)
        }
        jet.fire(o, a)
        // El chorro llega hasta el alcance real del arma (≈17 cm): cuerpo
        // anaranjado con mezcla normal (se ve sobre fondos claros), lenguas
        // aditivas encima y un núcleo casi blanco junto a la boquilla.
        fx.smoke.burst(o, { count: 4, color: '#ff6a12', speed: [0.38, 0.62], life: [0.2, 0.32], size: [0.012, 0.02], dir, spread: 0.26, drag: 2.5, grow: 2.2, opacity: 0.72, gravity: new Vector3(0, 0.12, 0) })
        fx.sparks.burst(o, { count: 12, color: '#ff8a1a', whiten: 0.4, speed: [0.45, 0.8], life: [0.16, 0.3], size: [0.008, 0.018], dir, spread: 0.3, drag: 2.5, grow: 1.8 })
        fx.sparks.burst(o, { count: 4, color: '#fff0b0', whiten: 0.8, speed: [0.25, 0.45], life: [0.08, 0.16], size: [0.005, 0.009], dir, spread: 0.18 })
        fx.flash(o, '#ff9a3a', 0.035, 0.1)
        if (Math.random() < 0.4) fx.smoke.burst(o.clone().addScaledVector(dir, 0.15), { count: 2, color: '#6a625c', speed: [0.01, 0.03], life: [0.5, 0.9], size: [0.014, 0.022], gravity: new Vector3(0, 0.06, 0), grow: 1.5, opacity: 0.4 })
        dv.recoil = Math.max(dv.recoil, 0.25)
        audio.play('flame', o)
        break
      }

      case 'ztesla': {
        const pts = arr(ev.pts)
        const points: Vector3[] = []
        for (let i = 0; i + 2 < pts.length; i += 3) points.push(new Vector3(pts[i], pts[i + 1], pts[i + 2]))
        if (points.length < 2) break
        this.lightning.strike(points, '#8fdcff', 0.32)
        for (let i = 1; i < points.length; i++) {
          fx.flash(points[i], '#9fe4ff', 0.045, 0.14)
          fx.sparks.burst(points[i], { count: 10, color: '#bfeaff', whiten: 0.6, speed: [0.08, 0.25], life: [0.12, 0.3], size: [0.002, 0.005] })
        }
        fx.flash(points[0], '#9fe4ff', 0.03, 0.1)
        const dv = this.defs.get(String(ev.by))
        if (dv) dv.recoil = 0.8
        if (String(ev.by) !== me) audio.play('zap', points[0])
        break
      }

      case 'zmine': {
        const id = num(ev.id)
        const o = p2(ev.o)
        const pa = arr(ev.p)
        const to = new Vector3(pa[0] ?? 0, 0.004, pa[1] ?? 0)
        this.mineLand.set(id, performance.now() + 380)
        const m = this.mines.get(id)
        if (m) m.showAt = performance.now() + 380
        throwArc(fx, this.root, o, to, '#ff4d4d', () => audio.play('mine', to))
        break
      }

      case 'zmineoff':
        this.mineLand.delete(num(ev.id))
        break

      case 'zdeny':
        if (String(ev.by) === me) {
          audio.play('deny')
          haptic('error')
          this.flashHint('Ahí no se puede: elegí la calle, no un edificio')
        }
        break

      case 'zboom': {
        const kind = String(ev.kind)
        const p = p2(ev.p)
        const r = num(ev.r) || 0.07
        const run = () => this.blast(kind, p, r, String(ev.by))
        if (kind === 'grenade') this.whenLanded(p, run)
        else run()
        break
      }

      case 'zdie': {
        const zid = num(ev.z)
        const p = p2(ev.p)
        const t = Z_TYPES[num(ev.t)] ?? 'walker'
        const by = String(ev.by)
        const killer = this.defs.get(by)
        const src = arr(ev.s)
        const force = src.length >= 3 ? src[2] : 0
        const kx = src.length >= 2 ? p.x - src[0] : killer ? p.x - killer.x : 0
        const kz = src.length >= 2 ? p.z - src[1] : killer ? p.z - killer.z : 0
        this.crowd.kill(zid, kx, kz, force >= 0.75 ? force : 0)
        if (by === me) this.countStreak()
        const big = t === 'brute' || t === 'boss'
        fx.sparks.burst(p, { count: big ? 26 : 14, color: t === 'mutant' || t === 'larva' ? '#7a2fd0' : BLOOD, whiten: 0.1, speed: [0.06, 0.2], life: [0.25, 0.55], size: [0.003, 0.007], gravity: new Vector3(0, -0.9, 0), drag: 1.5 })
        this.decals.add(p.x, p.z, (big ? 0.03 : 0.018) * (0.8 + Math.random() * 0.4), t === 'bloater' ? GOO : '#3a0c08', 10)
        const pts = num(ev.pts)
        if (pts > 0) {
          const color = by === me ? this.myColor : (killer?.accent ?? '#ffffff')
          fx.floatText(p.clone().setY(ZDEFS[t].height + 0.012), `+${pts}`, color, by === me ? 0.022 : 0.016)
        }
        if (ev.combo) fx.floatText(p.clone().setY(ZDEFS[t].height + 0.03), 'COMBO', '#ffd23f', 0.02)
        audio.play(t === 'boss' ? 'bigblast' : 'splat', p)
        if (by === me) haptic(big ? 'heavy' : 'hit')
        break
      }

      case 'zinfect': {
        const inf = num(ev.inf)
        const c = new Vector3(0, 0.01, 0)
        fx.sparks.burst(c, { count: 30, color: '#9b3dff', whiten: 0.2, speed: [0.05, 0.22], life: [0.4, 0.9], size: [0.004, 0.01], dir: new Vector3(0, 1, 0), spread: 0.8, gravity: new Vector3(0, -0.3, 0) })
        fx.smoke.burst(c, { count: 8, color: '#4a2470', speed: [0.01, 0.05], life: [0.9, 1.6], size: [0.025, 0.04], gravity: new Vector3(0, 0.05, 0), grow: 1.6, radius: 0.02, opacity: 0.55 })
        fx.ring(c, '#b05cff', PIT_RADIUS * 2.4, 0.6)
        fx.flash(c, '#b05cff', 0.12, 0.3)
        audio.play('infect', c)
        haptic('warning')
        this.shake = Math.max(this.shake, 0.6)
        this.hud.set({ infPulse: this.hud.state.infPulse + 1 })
        const n = num(ev.n)
        this.flashHint(n > 0 ? `¡Un zombie llegó al centro y se multiplicó! Infección ${Math.round(inf)} %` : `¡Infección ${Math.round(inf)} %!`, 2200)
        break
      }

      case 'zpulse': {
        const c = new Vector3(0, 0.006, 0)
        fx.ring(c, '#8a2be2', PIT_RADIUS * 3.5, 0.9)
        audio.play('pulse', c)
        this.hud.set({ infPulse: this.hud.state.infPulse + 1 })
        break
      }

      case 'zspawn': {
        const pa = arr(ev.p)
        const p = new Vector3(pa[0] ?? 0, 0.004, pa[1] ?? 0)
        fx.smoke.burst(p, { count: 6, color: '#5d6a48', speed: [0.01, 0.05], life: [0.6, 1.2], size: [0.014, 0.024], gravity: new Vector3(0, 0.04, 0), grow: 1.4, radius: 0.01, opacity: 0.55 })
        fx.flash(p, '#7dff4a', 0.05, 0.35)
        audio.play(num(ev.t) === Z_TYPES.indexOf('runner') ? 'screech' : 'groan', p)
        break
      }

      case 'zwave': {
        const n = num(ev.n)
        const boss = String(ev.boss ?? '')
        const unlock = arr(ev.unlock)
        audio.play('wave')
        haptic('warning')
        audio.setMusicIntensity(boss ? 0.95 : Math.min(0.85, 0.5 + n * 0.04))
        if (unlock.length) {
          const wi = unlock[0]
          audio.play('unlock')
          this.hud.set({ fresh: wi, weapon: wi })
          if (!WEAPONS[wi].charges) this.mainWeapon = wi
          this.ctx.send({ k: 'action', a: 'weapon', data: [wi] })
          this.banner(`Oleada ${n}`, `Nueva arma: ${WEAPONS[wi].name}`, 'unlock', 2600)
        } else {
          this.banner(`Oleada ${n}`, boss ? 'Se acerca algo enorme…' : n === num(ev.total) ? 'La última. Aguanten.' : 'Vienen por todos lados', boss ? 'danger' : 'wave', 2300)
        }
        break
      }

      case 'zclear': {
        const n = num(ev.n)
        const bonus = num(ev.bonus)
        audio.play('clear')
        haptic('success')
        audio.setMusicIntensity(0.35)
        if (!ev.last) {
          const next = arr(ev.next)
          this.banner(`Oleada ${n} superada`, next.length ? `+${bonus} · Próxima arma: ${WEAPONS[next[0]].name}` : `+${bonus} puntos para cada uno`, 'clear', 2000)
          if (ev.cards) this.cardSent = false
        }
        break
      }

      case 'zboss':
        this.bossEvent(ev)
        break

      case 'zexplode': {
        // La garrafa o el auto chisporrotea un instante antes de estallar (la explosión llega con zboom).
        const pa = arr(ev.p)
        const p = new Vector3(pa[0] ?? 0, ev.kind === 'car' ? 0.014 : 0.016, pa[1] ?? 0)
        fx.flash(p, '#ffcf6a', ev.kind === 'car' ? 0.06 : 0.04, 0.12)
        fx.sparks.burst(p, { count: 18, color: '#ffd27a', whiten: 0.6, speed: [0.05, 0.2], life: [0.1, 0.25], size: [0.002, 0.004] })
        audio.play('fuse', p)
        break
      }

      case 'zperk': {
        const pi = num(ev.p)
        const perk = PERKS[pi]
        if (!perk) break
        const who = String(ev.by)
        if (who === me) {
          audio.play('unlock')
          haptic('success')
          this.flashHint(`${perk.name}: ${perk.text.charAt(0).toLowerCase()}${perk.text.slice(1)}`, 2600)
        } else if (perk.team) {
          const name = this.ctx.room().players.find((x) => x.id === who)?.name ?? 'Tu compañero'
          this.flashHint(`${name} eligió ${perk.name}`, 2200)
        }
        const dv = this.defs.get(who)
        if (dv) {
          const at = new Vector3(dv.x, 0.03, dv.z)
          fx.ring(at.clone().setY(0.003), dv.accent, 0.04, 0.5)
          fx.sparks.burst(at, { count: 20, color: dv.accent, whiten: 0.5, speed: [0.03, 0.12], life: [0.4, 0.8], size: [0.002, 0.005], gravity: new Vector3(0, 0.08, 0) })
        }
        if (perk.id === 'heal') {
          const c = new Vector3(0, 0.01, 0)
          fx.ring(c, '#4be39a', 0.2, 0.9)
          fx.flash(c, '#4be39a', 0.1, 0.4)
        }
        break
      }

      case 'zmutate': {
        const pa = arr(ev.p)
        const p = new Vector3(pa[0] ?? 0, 0.02, pa[1] ?? 0)
        fx.flash(p, '#c06bff', 0.07, 0.35)
        fx.ring(p.clone().setY(0.003), '#c06bff', 0.05, 0.4)
        fx.sparks.burst(p, { count: 16, color: '#b04dff', whiten: 0.3, speed: [0.05, 0.18], life: [0.3, 0.6], size: [0.003, 0.007] })
        audio.play('mutate', p)
        break
      }

      case 'zsplit': {
        const pa = arr(ev.p)
        const p = new Vector3(pa[0] ?? 0, 0.015, pa[1] ?? 0)
        fx.sparks.burst(p, { count: 24, color: '#7a2fd0', speed: [0.06, 0.22], life: [0.3, 0.6], size: [0.003, 0.008], gravity: new Vector3(0, -0.8, 0) })
        this.decals.add(p.x, p.z, 0.03, '#2d0f45', 10)
        audio.play('splat', p)
        break
      }

      case 'zbar': {
        const id = num(ev.id)
        const pa = arr(ev.p)
        const p = new Vector3(pa[0] ?? 0, 0.01, pa[1] ?? 0)
        const b = this.city?.barricades.get(id)
        if (b) {
          b.group.visible = false
          b.hp = 0
        }
        fx.sparks.burst(p, { count: 26, color: '#b08a5a', speed: [0.06, 0.22], life: [0.35, 0.7], size: [0.003, 0.008], gravity: new Vector3(0, -1.2, 0), radius: 0.02 })
        fx.smoke.burst(p, { count: 8, color: '#8a7e6c', speed: [0.01, 0.06], life: [0.7, 1.3], size: [0.018, 0.032], grow: 1.6, radius: 0.02, opacity: 0.6 })
        audio.play('barricade', p)
        this.flashHint('¡Rompieron una barricada!', 1800)
        break
      }

      case 'zdrop': {
        const pa = arr(ev.p)
        const p = new Vector3(pa[0] ?? 0, 0.01, pa[1] ?? 0)
        const kind = String(ev.kind) as ItemKind
        fx.flash(p, ITEM_STYLE[kind]?.color ?? '#ffffff', 0.06, 0.4)
        audio.play('spawn', p)
        if (this.tutorialStep < 3) this.flashHint('¡Cayó una mejora! Tocala para agarrarla', 2600)
        break
      }

      case 'zitem': {
        const kind = String(ev.kind) as ItemKind
        const pa = arr(ev.p)
        const p = new Vector3(pa[0] ?? 0, 0.015, pa[1] ?? 0)
        const color = ITEM_STYLE[kind]?.color ?? '#ffffff'
        fx.ring(p.clone().setY(0.003), color, 0.06, 0.5)
        fx.sparks.burst(p, { count: 22, color, whiten: 0.5, speed: [0.05, 0.2], life: [0.3, 0.7], size: [0.003, 0.007], dir: new Vector3(0, 1, 0), spread: 0.6 })
        audio.play('pickup', p)
        const v = this.items.get(num(ev.id))
        if (v) {
          this.world.remove(v.root)
          v.dispose()
          this.items.delete(num(ev.id))
        }
        const coop = this.hud.state.mode !== 'versus'
        const who = String(ev.by) === me ? 'Agarraste' : 'Tu compañero agarró'
        this.flashHint(`${who}: ${ITEM_TEXT[kind] ?? kind}${coop && kind !== 'repair' ? ' para todo el equipo' : ''}`, 2400)
        if (String(ev.by) === me) haptic('success')
        const dv = this.defs.get(String(ev.by))
        dv?.animator?.play('ThumbsUp', { once: true, then: 'Idle', fade: 0.12 })
        break
      }

      case 'zspecial': {
        const pa = arr(ev.p)
        const p = new Vector3(pa[0] ?? 0, 0.004, pa[1] ?? 0)
        const dv = this.defs.get(String(ev.by))
        const color = dv?.accent ?? '#ffd23f'
        // Columna de energía que cae del cielo antes del estallido (el daño llega con zboom).
        const sky = p.clone().setY(0.35)
        fx.beam(sky, p, color)
        fx.flash(p, color, 0.15, 0.25)
        audio.play('special', p)
        dv?.animator?.play('Jump', { once: true, then: 'Idle', fade: 0.1 })
        if (String(ev.by) === me) haptic('heavy')
        break
      }

      case 'zcombo': {
        const bonus = num(ev.bonus)
        const c = new Vector3(0, 0.006, 0)
        fx.ring(c, '#ffd23f', 0.5, 0.9)
        fx.ring(c, '#4be39a', 0.35, 0.7)
        fx.flash(c, '#ffe9a0', 0.3, 0.35)
        audio.play('combo')
        haptic('success')
        this.shake = Math.max(this.shake, 1)
        this.banner('¡Onda combinada!', `Los dos juntos: −${num(ev.cure)} % de infección · +${bonus}`, 'combo', 2600)
        for (const id of arr(ev.ids) as unknown as string[]) this.defs.get(String(id))?.animator?.play('Yes', { once: true, then: 'Idle', fade: 0.1 })
        break
      }

      case 'zgrab': {
        const by = String(ev.by)
        const dv = this.defs.get(by)
        if (dv) {
          fx.flash(new Vector3(dv.x, 0.02, dv.z), '#ff3b3b', 0.05, 0.25)
          dv.animator?.play('No', { once: true, then: 'Idle', fade: 0.08 })
        }
        if (by === me) {
          audio.play('grabbed')
          haptic('heavy')
          this.stunnedUntil = performance.now() + DEFENDER.grabMs
          this.flashHint('¡Te agarró un zombie! Disparale a los que llegan al anillo', 2000)
        }
        break
      }

      case 'zover': {
        const outcome = ev.outcome === 'victory' ? 'victory' : 'defeat'
        this.firing = null
        this.hud.set({ outcome, aiming: false })
        audio.setMusicIntensity(0.15)
        if (outcome === 'victory') {
          audio.play('victory')
          haptic('success')
          this.banner('¡Sobrevivieron!', `Las ${num(ev.wave)} oleadas, con la ciudad en pie`, 'win', 3400)
          for (const dv of this.defs.values()) dv.animator?.play('Dance', { fade: 0.3 })
          this.fireworks()
        } else {
          audio.play('defeat')
          haptic('error')
          const why = num(ev.inf) >= 100 ? 'La infección cubrió el centro' : 'Los zombies coparon la mesa'
          this.banner('La ciudad cayó', why, 'lose', 4000)
          for (const dv of this.defs.values()) {
            dv.dead = true
            dv.animator?.play('Death', { once: true, fade: 0.2 })
          }
          this.eruption()
        }
        break
      }
    }
  }

  /** Elegir una carta de mejora en la pausa entre oleadas. */
  chooseCard(i: number): void {
    if (!this.hud.state.cards.includes(i)) return
    this.cardSent = true
    this.ctx.send({ k: 'action', a: 'card', data: [i] })
    this.hud.set({ cards: [] })
    haptic('select')
    audio.play('tap')
  }

  private countStreak(): void {
    const now = performance.now()
    this.streakN = now - this.streakAt < STREAK_GAP_MS ? this.streakN + 1 : 1
    this.streakAt = now
    if (this.streakN < 2) return
    const text = STREAK_TEXT[Math.min(this.streakN, STREAK_TEXT.length - 1)]
    this.hud.set({ streak: { id: ++this.streakId, n: this.streakN, text } })
    const id = this.streakId
    setTimeout(() => {
      if (this.hud.state.streak?.id === id) this.hud.set({ streak: null })
    }, 1500)
    if (this.streakN >= 4) haptic('heavy')
  }

  private hitEffect(p: Vector3, w: string, zid: number, killed: boolean, obstacle: boolean, ground: boolean, miss: boolean, _pid: number): void {
    const fx = this.ctx.engine.fx
    if (w === 'grenade') {
      // Tocó el piso: si el servidor ya avisó la explosión, estalla ahora; si no, queda anotada.
      const i = this.pendingBooms.findIndex((b) => b.p.distanceTo(p) < 0.03)
      if (i >= 0) this.pendingBooms.splice(i, 1)[0].run()
      else this.landed.push({ p: p.clone(), at: performance.now() })
      return
    }
    if (w === 'freeze') {
      fx.sparks.burst(p, { count: 14, color: '#dffaff', whiten: 0.6, speed: [0.03, 0.12], life: [0.3, 0.6], size: [0.003, 0.007] })
      fx.ring(p.clone().setY(0.003), '#c8f6ff', 0.035, 0.4)
      fx.flash(p, '#c8f6ff', 0.04, 0.2)
      return
    }
    if (zid > 0) {
      fx.sparks.burst(p, { count: killed ? 10 : 6, color: BLOOD, whiten: 0.08, speed: [0.04, 0.15], life: [0.18, 0.4], size: [0.002, 0.005], gravity: new Vector3(0, -0.9, 0) })
      fx.flash(p, '#ffd9a0', 0.014, 0.05)
      if (Math.random() < 0.3) this.decals.add(p.x + (Math.random() - 0.5) * 0.01, p.z + (Math.random() - 0.5) * 0.01, 0.008, '#3a0c08', 7)
      audio.play('hit', p)
      return
    }
    if (obstacle) {
      fx.sparks.burst(p, { count: 6, color: '#ffd28a', whiten: 0.5, speed: [0.05, 0.18], life: [0.1, 0.25], size: [0.0015, 0.003] })
      fx.smoke.burst(p, { count: 2, color: '#8a8478', speed: [0.005, 0.02], life: [0.4, 0.7], size: [0.007, 0.012], grow: 1.3, opacity: 0.55 })
      if (Math.random() < 0.4) audio.play('ricochet', p)
      return
    }
    if (ground || miss) {
      fx.smoke.burst(p, { count: 3, color: '#9a9080', speed: [0.01, 0.04], life: [0.3, 0.6], size: [0.006, 0.011], dir: new Vector3(0, 1, 0), spread: 0.6, grow: 1.3, opacity: 0.5 })
    }
  }

  /** La granada estalla cuando su trazo toca el piso (el servidor puede avisar un instante antes). */
  private whenLanded(p: Vector3, run: () => void): void {
    const now = performance.now()
    this.landed = this.landed.filter((l) => now - l.at < 1200)
    const near = this.landed.findIndex((l) => l.p.distanceTo(p) < 0.03)
    if (near >= 0) {
      this.landed.splice(near, 1)
      run()
      return
    }
    this.pendingBooms.push({ p, at: now, run })
  }

  private blast(kind: string, p: Vector3, r: number, by: string): void {
    const fx = this.ctx.engine.fx
    if (kind === 'car' || kind === 'tank' || kind === 'boss') this.hitStop = Math.max(this.hitStop, kind === 'car' ? 0.07 : 0.05)
    const dv = this.defs.get(by)
    const color = kind === 'special' ? (dv?.accent ?? BOOM_COLOR.special) : (BOOM_COLOR[kind] ?? '#ffb347')
    const s = r / 0.075
    const ground = p.clone().setY(0.003)
    fx.sparks.burst(p, { count: 46 * s, color, whiten: 0.55, speed: [0.12 * s, 0.5 * s], life: [0.3, 0.7], size: [0.004 * s, 0.011 * s], gravity: new Vector3(0, -0.7, 0), drag: 2.6 })
    fx.sparks.burst(p, { count: 16 * s, color: kind === 'bloater' ? '#d8ff8a' : '#ffe1a0', whiten: 0.5, speed: [0.03, 0.14 * s], life: [0.18, 0.4], size: [0.018 * s, 0.035 * s], drag: 4, grow: 0.9, radius: 0.006 * s })
    // Escombros que caen.
    fx.sparks.burst(p, { count: 14 * s, color: '#3a3430', speed: [0.15, 0.4 * s], life: [0.5, 0.9], size: [0.002, 0.004], gravity: new Vector3(0, -1.6, 0), dir: new Vector3(0, 1, 0), spread: 0.9 })
    const ss = Math.min(1.35, Math.sqrt(s))
    fx.smoke.burst(p, { count: 5 + 4 * ss, color: kind === 'bloater' ? '#6a8a3a' : '#5c5550', speed: [0.01, 0.06 * ss], life: [0.9, 1.6], size: [0.022 * ss, 0.04 * ss], gravity: new Vector3(0, 0.05, 0), drag: 1.1, grow: 1.6, radius: 0.012 * ss, opacity: 0.55 })
    fx.flash(p, color, 0.16 * s, 0.22)
    fx.ring(ground, color, r * 1.15, 0.45)
    this.decals.add(p.x, p.z, r * 0.75, kind === 'bloater' ? '#3a5a1a' : '#241e1a', 12, 0.5)
    if (kind === 'tank' || kind === 'car') {
      // Bola de fuego que sube, columna de humo negro y pedazos que vuelan.
      const k = kind === 'car' ? 1.4 : 1
      fx.smoke.burst(p.clone().setY(0.02), { count: 10 * k, color: '#ff7a1a', speed: [0.03, 0.12 * k], life: [0.35, 0.6], size: [0.025 * k, 0.045 * k], gravity: new Vector3(0, 0.25, 0), drag: 2, grow: 1.8, radius: 0.01 * k, opacity: 0.9 })
      fx.smoke.burst(p.clone().setY(0.03), { count: 8 * k, color: '#2a2420', speed: [0.02, 0.06], life: [1.6, 2.6], size: [0.03 * k, 0.05 * k], gravity: new Vector3(0, 0.07, 0), grow: 2.2, radius: 0.015, opacity: 0.6 })
      fx.sparks.burst(p, { count: 22 * k, color: '#2b2622', speed: [0.25, 0.6 * k], life: [0.7, 1.2], size: [0.003, 0.007 * k], gravity: new Vector3(0, -1.8, 0), dir: new Vector3(0, 1, 0), spread: 1.1 })
      fx.sparks.burst(p, { count: 30 * k, color: '#ffb347', whiten: 0.7, speed: [0.2, 0.55 * k], life: [0.4, 0.9], size: [0.0015, 0.003], gravity: new Vector3(0, -1.2, 0), dir: new Vector3(0, 1, 0), spread: 1.2 })
      this.shake = Math.max(this.shake, 1.1 * k)
    }
    const big = kind === 'special' || kind === 'mine' || kind === 'car' || kind === 'tank' || r > 0.085
    audio.play(big ? 'bigblast' : 'blast', p)
    this.shake = Math.max(this.shake, big ? 1 : 0.55)
    const d = this.distanceToMe(p)
    if (by === this.ctx.playerId || d < 0.12) haptic(big ? 'heavy' : 'hit')
  }

  private distanceToMe(p: Vector3): number {
    const dv = this.defs.get(this.ctx.playerId)
    return dv ? Math.hypot(dv.x - p.x, dv.z - p.z) : 1
  }

  private bossEvent(ev: GameEvent): void {
    const fx = this.ctx.engine.fx
    const pa = Array.isArray(ev.p) ? (ev.p as number[]) : [0, 0]
    const p = new Vector3(pa[0] ?? 0, 0.01, pa[1] ?? 0)
    switch (ev.kind) {
      case 'intro':
        audio.play('roar', p)
        haptic('warning')
        this.shake = Math.max(this.shake, 0.8)
        this.banner(String(ev.name), 'Jefe zombie', 'boss', 2600)
        fx.ring(p.clone().setY(0.004), '#ff3b3b', 0.08, 1.2)
        fx.flash(p, '#ff3b3b', 0.1, 0.8)
        break
      case 'arrive':
        fx.smoke.burst(p, { count: 14, color: '#6a645c', speed: [0.02, 0.1], life: [1, 2], size: [0.03, 0.05], gravity: new Vector3(0, 0.04, 0), grow: 1.8, radius: 0.03, opacity: 0.6 })
        fx.ring(p.clone().setY(0.004), '#ff6b3b', 0.12, 0.7)
        fx.sparks.burst(p, { count: 30, color: '#6b5a48', speed: [0.1, 0.3], life: [0.4, 0.8], size: [0.003, 0.007], gravity: new Vector3(0, -1.4, 0), dir: new Vector3(0, 1, 0), spread: 0.9 })
        audio.play('slam', p)
        this.shake = Math.max(this.shake, 1)
        haptic('heavy')
        break
      case 'roar':
        fx.ring(p.clone().setY(0.006), '#ff4d4d', 0.14, 0.8)
        fx.ring(p.clone().setY(0.03), '#ff8a5a', 0.1, 0.6)
        audio.play('roar', p)
        break
      case 'charge':
        fx.smoke.burst(p, { count: 8, color: '#7a7064', speed: [0.02, 0.08], life: [0.5, 0.9], size: [0.016, 0.03], grow: 1.5, radius: 0.02, opacity: 0.55 })
        audio.play('screech', p)
        this.flashHint('¡El jefe embiste! Rompe las barricadas a su paso', 1800)
        break
      case 'slam': {
        const r = typeof ev.r === 'number' ? ev.r : 0.15
        fx.ring(p.clone().setY(0.004), '#ffb347', r, 0.55)
        fx.ring(p.clone().setY(0.004), '#ff5a3d', r * 0.6, 0.4)
        fx.sparks.burst(p, { count: 40, color: '#7a6a58', speed: [0.1, 0.35], life: [0.4, 0.8], size: [0.003, 0.008], gravity: new Vector3(0, -1.5, 0), dir: new Vector3(0, 1, 0), spread: 1 })
        fx.smoke.burst(p, { count: 12, color: '#7a7268', speed: [0.04, 0.14], life: [0.7, 1.3], size: [0.024, 0.04], grow: 1.6, radius: 0.03, opacity: 0.6 })
        audio.play('slam', p)
        this.shake = Math.max(this.shake, 1.2)
        const hit = Array.isArray(ev.hit) ? (ev.hit as unknown[]).map(String) : []
        if (hit.includes(this.ctx.playerId)) {
          haptic('heavy')
          this.stunnedUntil = performance.now() + 1200
          this.flashHint('¡El golpe del jefe te aturdió!', 1600)
        } else if (this.distanceToMe(p) < 0.25) haptic('hit')
        break
      }
      case 'phase':
        fx.flash(p.clone().setY(0.05), '#ff3b3b', 0.2, 0.5)
        fx.ring(p.clone().setY(0.004), '#ff3b3b', 0.18, 0.8)
        audio.play('roar', p)
        haptic('warning')
        this.banner(`¡Fase ${String(ev.phase)}!`, Number(ev.phase) === 2 ? 'El jefe ahora embiste' : 'Golpea el piso: alejate', 'danger', 1800)
        break
      case 'pit':
        fx.ring(new Vector3(0, 0.005, 0), '#b05cff', 0.12, 1)
        audio.play('infect')
        haptic('warning')
        this.banner('¡El jefe llegó al centro!', 'Está infectando sin parar: liquidenlo ya', 'danger', 2400)
        break
      case 'die': {
        const fx2 = this.ctx.engine.fx
        this.slowMo = 1.3
        haptic('success')
        audio.play('bigblast', p)
        this.shake = Math.max(this.shake, 1.4)
        this.banner(`${String(ev.name)} cayó`, '¡Jefe derrotado!', 'clear', 2400)
        // Cadena de estallidos sobre el cuerpo.
        for (let i = 0; i < 5; i++) {
          setTimeout(() => {
            if (this.disposed) return
            const q = p.clone().add(new Vector3((Math.random() - 0.5) * 0.05, 0.02 + Math.random() * 0.05, (Math.random() - 0.5) * 0.05))
            fx2.sparks.burst(q, { count: 30, color: i % 2 ? '#ffb347' : BLOOD, whiten: 0.4, speed: [0.1, 0.35], life: [0.3, 0.7], size: [0.004, 0.01], gravity: new Vector3(0, -0.8, 0), drag: 2 })
            fx2.flash(q, '#ffb347', 0.1, 0.2)
            audio.play('blast', q)
          }, i * 140)
        }
        this.decals.add(p.x, p.z, 0.06, '#2a0806', 14)
        break
      }
    }
  }

  private fireworks(): void {
    const fx = this.ctx.engine.fx
    const colors = ['#ffd23f', '#4be39a', '#43f0ff', '#ff7a1a', '#ff5ad1']
    for (let i = 0; i < 10; i++) {
      setTimeout(() => {
        if (this.disposed) return
        const p = new Vector3((Math.random() - 0.5) * 0.5, 0.12 + Math.random() * 0.12, (Math.random() - 0.5) * 0.35)
        const c = colors[i % colors.length]
        fx.sparks.burst(p, { count: 50, color: c, whiten: 0.5, speed: [0.12, 0.3], life: [0.6, 1.2], size: [0.003, 0.007], gravity: new Vector3(0, -0.25, 0), drag: 1.2 })
        fx.flash(p, c, 0.08, 0.3)
        audio.play('blast', p)
      }, 300 + i * 260)
    }
  }

  private eruption(): void {
    const fx = this.ctx.engine.fx
    const c = new Vector3(0, 0.01, 0)
    for (let i = 0; i < 6; i++) {
      setTimeout(() => {
        if (this.disposed) return
        fx.sparks.burst(c, { count: 60, color: '#9b3dff', whiten: 0.25, speed: [0.1, 0.4], life: [0.6, 1.2], size: [0.005, 0.012], dir: new Vector3(0, 1, 0), spread: 0.7, gravity: new Vector3(0, -0.4, 0) })
        fx.smoke.burst(c, { count: 12, color: '#3a1858', speed: [0.03, 0.12], life: [1.4, 2.4], size: [0.04, 0.07], gravity: new Vector3(0, 0.06, 0), grow: 2, radius: 0.04, opacity: 0.6 })
        fx.ring(c, '#b05cff', 0.2 + i * 0.08, 0.9)
        this.shake = Math.max(this.shake, 1)
        audio.play(i % 2 ? 'pulse' : 'infect')
      }, i * 380)
    }
  }

  /**
   * Sin cámara cada jugador mira la mesa desde otro lado (como si estuvieran
   * sentados alrededor), así los defensores no quedan uno encima del otro.
   */
  private virtualYaw(): number {
    const ids = this.ctx.room().players.map((p) => p.id)
    const i = Math.max(0, ids.indexOf(this.ctx.playerId))
    return 0.55 + (i * Math.PI * 2) / Math.max(2, ids.length)
  }

  /** Arma sin cargas a la que volver: la última elegida o la mejor desbloqueada. */
  private fallbackWeapon(): number {
    const s = this.hud.state
    const ok = (i: number) => (s.arms & (1 << i)) !== 0 && !WEAPONS[i].charges
    if (ok(this.mainWeapon)) return this.mainWeapon
    for (const i of [2, 0, 1]) if (ok(i)) return i
    return -1
  }

  // ───────────── Interfaz (llamada desde el HUD) ─────────────

  selectWeapon(i: number): void {
    const s = this.hud.state
    if (!(s.arms & (1 << i))) return
    if (s.weapon === i) return
    this.hud.set({ weapon: i, fresh: s.fresh === i ? -1 : s.fresh, aiming: false })
    if (!WEAPONS[i].charges) this.mainWeapon = i
    this.ctx.send({ k: 'action', a: 'weapon', data: [i] })
    audio.play('tap')
    haptic('select')
  }

  toggleSpecial(): void {
    const s = this.hud.state
    if (s.sp < 100) {
      audio.play('deny')
      return
    }
    this.hud.set({ aiming: !s.aiming })
    audio.play(s.aiming ? 'back' : 'confirm')
    haptic('select')
    if (!s.aiming) this.flashHint('Tocá la mesa donde querés lanzar el ataque especial', 2600)
  }

  /** Fracción de recarga del arma (0 = lista) para el anillo del botón. */
  cooldown(i: number): number {
    const w = WEAPONS[i]
    const rapid = this.hud.state.buffs & BUFF.rapid ? 0.55 : 1
    const left = w.cooldownMs * rapid - (performance.now() - this.lastFire[i])
    return Math.max(0, Math.min(1, left / (w.cooldownMs * rapid)))
  }

  private banner(title: string, sub: string, tone: ZBanner['tone'], ms: number): void {
    const id = ++this.bannerSeq
    this.hud.set({ banner: { id, title, sub, tone, ms } })
    if (this.bannerTimer) clearTimeout(this.bannerTimer)
    this.bannerTimer = setTimeout(() => {
      if (this.hud.state.banner?.id === id) this.hud.set({ banner: null })
    }, ms)
  }

  private flashHint(text: string, ms = 2400): void {
    this.hud.set({ hint: text })
    if (this.hintTimer) clearTimeout(this.hintTimer)
    this.hintTimer = setTimeout(() => {
      if (this.hud.state.hint === text) this.hud.set({ hint: '' })
    }, ms)
  }

  /** Tutorial breve: tres consejos en los primeros momentos de la partida. */
  private tutorial(s: ZSnapshot): void {
    if (this.tutorialStep === 0 && s.phase === 'wave') {
      this.tutorialStep = 1
      this.flashHint('Si un zombie llega al centro, se multiplica. ¡Que no llegue!', 4200)
    } else if (this.tutorialStep === 1 && s.wave >= 1 && s.phase === 'break') {
      this.tutorialStep = 2
      this.flashHint('Cada baja carga tu ataque especial. Si los dos lo lanzan juntos, hace una onda combinada.', 4500)
    } else if (this.tutorialStep === 2 && s.wave >= 2 && s.phase === 'break') {
      this.tutorialStep = 3
      this.flashHint('Elegí el arma abajo: la escopeta es ideal de cerca y el rifle de lejos.', 4000)
    }
  }

  // ───────────── Entrada ─────────────

  onPointer(p: PointerInput): boolean {
    if (!this.ctx.hasPose()) return false
    const engine = this.ctx.engine
    if (p.kind === 'down') {
      if (this.hud.state.phase === 'over' || this.hud.state.phase === 'loading') return false
      if (this.hud.state.aiming) {
        const pt = engine.surfacePoint(p.x, p.y)
        if (pt) {
          this.ctx.send({ k: 'action', a: 'special', data: [pt.x, pt.z] })
          this.hud.set({ aiming: false })
        }
        return true
      }
      // Mejoras en el piso: un toque cerca las agarra.
      const ray = engine.screenRay(p.x, p.y)
      for (const [id, v] of this.items) {
        const c = v.root.position.clone().setY(0.015)
        const t = c.clone().sub(ray.origin).dot(ray.direction)
        if (t <= 0) continue
        const closest = ray.origin.clone().addScaledVector(ray.direction, t)
        if (closest.distanceTo(c) < 0.032) {
          this.ctx.send({ k: 'action', a: 'pick', data: [id] })
          haptic('select')
          return true
        }
      }
      const onZombie = !!this.crowd.pick(ray.origin, ray.direction) || !!this.city?.pickExplosive(ray.origin, ray.direction)
      // Sin cámara: arrastrar desde fuera de la mesa gira la vista. Sobre la
      // ciudad el dedo siempre dispara (girar con dos dedos), así apuntar
      // rápido nunca mueve la cámara sin querer.
      if (this.hud.state.virtual && !onZombie) {
        const g = engine.surfacePoint(p.x, p.y)
        if (!g || Math.abs(g.x) > this.mapHalf[0] + 0.01 || Math.abs(g.z) > this.mapHalf[1] + 0.01) return false
      }
      this.firing = { id: p.id, x: p.x, y: p.y, sx: p.x, sy: p.y, t: performance.now(), shots: 0, onZombie }
      this.pressFired = false
      this.tryFire()
      return true
    }
    const f = this.firing
    if (!f || f.id !== p.id) return false
    if (p.kind === 'move') {
      f.x = p.x
      f.y = p.y
      return true
    }
    this.firing = null
    return true
  }

  private tryFire(): void {
    const f = this.firing
    if (!f) return
    const s = this.hud.state
    if (s.phase === 'countdown' || s.phase === 'over' || s.phase === 'loading') return
    const now = performance.now()
    if (s.stunned || now < this.stunnedUntil) return
    const wi = s.weapon
    const w = WEAPONS[wi]
    if (!w.auto && this.pressFired) return
    const rapid = s.buffs & BUFF.rapid ? 0.55 : 1
    if (now - this.lastFire[wi] < w.cooldownMs * rapid + 12) return
    if (w.charges && (s.charges[wi] ?? 0) <= 0) {
      // Sin cargas: se vuelve solo al arma principal y el toque dispara igual.
      const fb = this.fallbackWeapon()
      if (fb >= 0 && fb !== wi) {
        this.hud.set({ weapon: fb, aiming: false })
        this.ctx.send({ k: 'action', a: 'weapon', data: [fb] })
        this.flashHint(`${w.name}: recargando. Vuelve ${WEAPONS[fb].name}.`, 1400)
        this.tryFire()
        return
      }
      if (!this.pressFired) {
        this.pressFired = true
        audio.play('deny')
        this.flashHint(`${w.name}: recargando…`, 1200)
      }
      return
    }
    if (w.id === 'flamer' && s.fuel < 4) {
      if (!this.pressFired) {
        this.pressFired = true
        this.flashHint('Lanzallamas sin combustible: se recarga solo', 1200)
      }
      return
    }
    const engine = this.ctx.engine
    const ray = engine.screenRay(f.x, f.y)
    const zv = this.crowd.pick(ray.origin, ray.direction)
    let target: Vector3 | null
    let targetId = 0
    const boom = zv || w.id === 'mine' ? null : this.city?.pickExplosive(ray.origin, ray.direction) ?? null
    if (zv && w.id !== 'mine') {
      target = new Vector3(zv.x, ZDEFS[zv.type].height * zv.scale * 0.55, zv.z)
      targetId = zv.id
    } else if (boom) {
      // Garrafa o auto: se apunta al centro, no al piso detrás.
      target = boom
    } else {
      target = engine.surfacePoint(f.x, f.y)
    }
    if (!target) return
    this.lastFire[wi] = now
    this.pressFired = true
    f.shots++
    this.ctx.send({ k: 'action', a: 'fire', data: [wi, round(target.x), round(target.y), round(target.z), targetId] })
    // Respuesta inmediata en este teléfono: fogonazo, retroceso, sonido y vibración.
    this.reticle.position.set(target.x, target.y + 0.002, target.z)
    this.reticleOn = 1
    const dv = this.defs.get(this.ctx.playerId)
    if (dv) {
      const a = Math.atan2(target.x - dv.x, target.z - dv.z)
      dv.r = a
      dv.group.rotation.y = a
      dv.recoil = w.id === 'shotgun' ? 1 : 0.6
      const muzzle = new Vector3(dv.x + Math.sin(a) * 0.018, DEFENDER.muzzle, dv.z + Math.cos(a) * 0.018)
      if (w.id !== 'mine' && w.id !== 'flamer') engine.fx.flash(muzzle, w.color, w.id === 'shotgun' ? 0.035 : 0.022, 0.07)
    }
    const sfx: Sfx | null = w.id === 'tesla' ? 'zap' : w.id === 'flamer' ? null : w.id === 'mine' ? null : (SHOT_SFX[w.id] ?? 'pistol')
    if (sfx) audio.play(sfx)
    if (w.id !== 'flamer' && w.id !== 'rifle') haptic('tap')
    else if (f.shots % 4 === 1) haptic('tap')
  }

  // ───────────── Cuadro a cuadro ─────────────

  update(dt: number, time: number): void {
    this.time = time
    const now = performance.now()
    const virtual = this.ctx.engine.mode === 'virtual'
    if (virtual !== this.hud.state.virtual) {
      this.hud.set({ virtual })
      // Sin cámara: un poco más cerca y más alto que la vista general, para ver bien a los zombies.
      if (virtual) this.ctx.engine.setOrbit(this.virtualYaw(), 0.9, 0.78)
      if (this.tutorialStep === 0 && this.hud.state.hint.startsWith('Mantené'))
        this.hud.set({
          hint: virtual
            ? 'Mantené el dedo sobre los zombies para disparar. Con dos dedos girás y acercás la vista.'
            : 'Mantené el dedo sobre los zombies para disparar. Caminá alrededor de la mesa para moverte.',
        })
    }
    if (this.firing) this.tryFire()
    this.applySnapshots(dt)
    // Golpes fuertes: las animaciones se congelan un instante. Muerte del jefe: cámara lenta.
    // Solo afecta lo que se dibuja; las posiciones siguen llegando del servidor.
    this.hitStop = Math.max(0, this.hitStop - dt)
    this.slowMo = Math.max(0, this.slowMo - dt)
    const vdt = this.hitStop > 0 ? dt * 0.05 : this.slowMo > 0 ? dt * 0.3 : dt
    this.crowd.update(vdt, time)
    this.projectiles.update(dt)
    this.lightning.update(dt)
    for (const j of this.flames.values()) j.update(dt, time)
    this.decals.update(dt)
    this.city?.update(time)
    // Infección: el cráter se oscurece y crece con suavidad.
    this.infShown += (this.hud.state.inf - this.infShown) * Math.min(1, dt * 3)
    if (this.pit) {
      this.pit.setInfection(this.hud.state.inf)
      this.pit.update(time, dt)
    }
    for (const [, m] of this.mines) {
      m.view.root.visible = now >= m.showAt
      m.view.update(time)
    }
    for (const v of this.items.values()) v.update(time)
    // Granadas que el servidor hizo estallar: si el trazo ya no aparece, se espera un poco y listo.
    if (this.pendingBooms.length) {
      this.pendingBooms = this.pendingBooms.filter((b) => {
        if (now - b.at > 700) {
          b.run()
          return false
        }
        return true
      })
    }
    // Mira.
    this.reticleOn = this.firing ? Math.max(this.reticleOn, 0.6) : Math.max(0, this.reticleOn - dt * 4)
    const rm = this.reticle.material as MeshBasicMaterial
    rm.opacity = this.reticleOn * 0.9
    this.reticle.visible = rm.opacity > 0.01
    this.reticle.rotation.z += dt * 3
    // Temblor breve en golpes grandes (milímetros: no estorba para apuntar).
    if (this.shake > 0.01) {
      const a = this.shake * 0.0018
      this.root.position.set((Math.random() - 0.5) * a, 0, (Math.random() - 0.5) * a)
      this.shake *= Math.exp(-dt * 9)
    } else if (this.root.position.lengthSq() > 0) {
      this.root.position.set(0, 0, 0)
      this.shake = 0
    }
    this.sendStand(now)
    this.ambient(dt)
  }

  private ambient(dt: number): void {
    if (!this.city) return
    this.ambientT -= dt
    if (this.ambientT > 0) return
    this.ambientT = 0.12
    const fx = this.ctx.engine.fx
    // Humo de los incendios y brasas que suben: la ciudad se siente viva.
    for (const f of this.city.fires) {
      if (Math.random() < 0.5) fx.smoke.burst(f, { count: 1, color: '#3e3a38', speed: [0.008, 0.02], life: [1.4, 2.4], size: [0.01, 0.016], gravity: new Vector3(0.004, 0.03, 0), grow: 2, radius: 0.004, opacity: 0.4 })
      if (Math.random() < 0.4) fx.sparks.burst(f, { count: 1, color: '#ff8a2a', whiten: 0.3, speed: [0.01, 0.03], life: [0.6, 1.1], size: [0.0015, 0.003], gravity: new Vector3(0, 0.04, 0), radius: 0.004 })
    }
    if (this.infShown > 15 && Math.random() < this.infShown / 120) {
      const a = Math.random() * Math.PI * 2
      const p = new Vector3(Math.cos(a) * PIT_RADIUS * 0.6, 0.004, Math.sin(a) * PIT_RADIUS * 0.6)
      fx.sparks.burst(p, { count: 2, color: '#9b3dff', whiten: 0.2, speed: [0.01, 0.04], life: [0.8, 1.4], size: [0.002, 0.004], gravity: new Vector3(0, 0.03, 0) })
    }
  }

  /** El defensor se para en el lado del anillo más cercano a este teléfono. */
  private sendStand(now: number): void {
    if (now - this.lastStand < STAND_EVERY_MS || !this.ctx.hasPose()) return
    this.lastStand = now
    const { p } = this.ctx.engine.cameraInArea()
    if (Math.hypot(p.x, p.z) < 0.05) return
    const a = Math.atan2(p.z, p.x)
    if (!Number.isNaN(this.sentStand) && Math.abs(wrap(a - this.sentStand)) < 0.08) return
    this.sentStand = a
    this.ctx.send({ k: 'action', a: 'stand', data: [round(a)] })
  }

  private applySnapshots(dt: number): void {
    if (!this.snaps.length) return
    const renderT = this.ctx.serverNow() - INTERP_DELAY
    let a = this.snaps[0]
    let b = this.snaps[this.snaps.length - 1]
    for (let i = 0; i < this.snaps.length - 1; i++) {
      if (this.snaps[i].t <= renderT && this.snaps[i + 1].t >= renderT) {
        a = this.snaps[i]
        b = this.snaps[i + 1]
        break
      }
    }
    if (renderT >= b.t) a = b
    const k = b.t > a.t ? Math.min(1, Math.max(0, (renderT - a.t) / (b.t - a.t))) : 1
    const states: ZState[] = []
    for (const zb of b.z.values()) {
      const za = a.z.get(zb.id)
      if (!za) {
        states.push(zb)
        continue
      }
      states.push({ ...zb, x: lerp(za.x, zb.x, k), z: lerp(za.z, zb.z, k), rot: lerpAngle(za.rot, zb.rot, k) })
    }
    this.crowd.sync(states, performance.now() / 1000)
    if (b.s.boss) {
      const bv = this.crowd.views.get(b.s.boss.id)
      if (bv) bv.scale = b.s.boss.scale
    }
    // Defensores.
    for (const db of b.d.values()) {
      const da = a.d.get(db.i) ?? db
      let dv = this.defs.get(db.i)
      if (!dv) {
        dv = this.createDefender(db.i)
        dv.x = db.x
        dv.z = db.z
        dv.r = db.r
      }
      this.applyDefender(dv, da, db, k, dt)
    }
    for (const [id, dv] of this.defs) {
      if (b.d.has(id)) continue
      this.world.remove(dv.group)
      this.defs.delete(id)
    }
    // Barra del jefe: avisa en el HUD cuando baja de golpe.
    if (b.s.boss && b.s.boss.hp !== this.lastBossHp) this.lastBossHp = b.s.boss.hp
  }

  private applyDefender(dv: DefView, da: DefenderSnap, db: DefenderSnap, k: number, dt: number): void {
    const x = lerp(da.x, db.x, k)
    const z = lerp(da.z, db.z, k)
    const moved = Math.hypot(x - dv.x, z - dv.z) / Math.max(dt, 1e-3)
    dv.moving += (moved - dv.moving) * Math.min(1, dt * 10)
    dv.x = x
    dv.z = z
    const mine = dv.id === this.ctx.playerId
    // El propio defensor gira al instante hacia donde apunta el dedo; los demás, según el servidor.
    const targetR = mine && this.firing ? dv.r : lerpAngle(da.r, db.r, k)
    dv.r = lerpAngle(dv.r, targetR, Math.min(1, dt * 18))
    dv.group.position.set(x, 0, z)
    dv.group.rotation.y = dv.r
    dv.recoil = Math.max(0, dv.recoil - dt * 7)
    dv.gun.position.z = 0.008 - dv.recoil * 0.004
    dv.gun.rotation.x = -dv.recoil * 0.35
    const wi = mine ? this.hud.state.weapon : db.w
    if (wi !== dv.weapon) this.swapGun(dv, wi)
    const wcolor = WEAPONS[mine ? this.hud.state.weapon : db.w]?.color ?? '#ffffff'
    ;(dv.gunTip.material as MeshBasicMaterial).color.set(wcolor)
    const ring = dv.marker.material as MeshBasicMaterial
    const stunned = db.s === 1
    ring.color.set(stunned ? '#ff3b3b' : db.bf ? '#ffd23f' : dv.accent)
    ring.opacity = 0.6 + Math.sin(this.time * (db.bf ? 8 : 2)) * 0.25
    if (!dv.dead && dv.animator) {
      const clip = stunned ? 'No' : dv.moving > 0.06 ? 'Running' : dv.moving > 0.012 ? 'Walking' : 'Idle'
      if (clip !== dv.clip) {
        // Las animaciones de una sola vez (pulgar, salto, festejo) no se cortan por caminar.
        dv.clip = clip
        dv.animator.play(clip, { fade: 0.18 })
      }
    }
    dv.animator?.update(dt)
    dv.stunned = stunned
    this.holdGun(dv)
  }

  /** Cambia el modelo de arma en las manos (el caño de color de cada arma queda en la punta). */
  private swapGun(dv: DefView, wi: number): void {
    dv.weapon = wi
    const w = WEAPONS[wi] ?? WEAPONS[0]
    void gunModel(w.id).then((g) => {
      if (!g || this.disposed || dv.weapon !== wi) return
      if (dv.gunModel) dv.gun.remove(dv.gunModel)
      dv.gunModel = g
      dv.gunKind = w.id
      dv.gun.add(g)
      // El arma de verdad reemplaza la simple; la punta de color marca el arma elegida.
      for (const c of dv.gun.children) if (c !== g && c !== dv.gunTip) c.visible = false
      const len = (g.userData.len as number) ?? 0.016
      dv.gunTip.position.set(0, 0.0008, len * 0.55)
      dv.gunTip.scale.set(0.0012, 0.0016, 0.0012)
    })
  }

  /** Las manos van al arma: la derecha a la empuñadura y la izquierda adelante. */
  private holdGun(dv: DefView): void {
    const arms = dv.arms
    const clip = dv.animator?.currentName ?? ''
    if (!arms || dv.dead || clip === 'No' || clip === 'Clapping' || clip === 'Dance' || clip === 'Death' || clip === 'Yes' || clip === 'ThumbsUp') {
      dv.gun.visible = !dv.dead
      return
    }
    dv.gun.visible = true
    dv.group.updateMatrixWorld(true)
    const len = (dv.gunModel?.userData.len as number) ?? 0.016
    // La muñeca va un poco por encima y detrás de la empuñadura: así la mano la envuelve.
    const grip = dv.gun.localToWorld(new Vector3(0, 0.0012, -len * 0.38))
    const fore = dv.gun.localToWorld(new Vector3(0, 0.0006, len * (len < 0.012 ? -0.12 : 0.22)))
    const side = dv.side
    reach(arms.r, grip, dv.group.localToWorld(new Vector3(side * 0.03, 0.01, -0.01)))
    reach(arms.l, fore, dv.group.localToWorld(new Vector3(-side * 0.03, 0.01, -0.005)))
  }

  dispose(): void {
    this.disposed = true
    if (this.bannerTimer) clearTimeout(this.bannerTimer)
    if (this.hintTimer) clearTimeout(this.hintTimer)
    this.ctx.engine.content.remove(this.root)
    this.city?.dispose()
    this.pit?.dispose()
    this.crowd.dispose()
    this.projectiles.dispose()
    this.lightning.dispose()
    for (const j of this.flames.values()) j.dispose()
    this.flames.clear()
    this.decals.dispose()
    for (const m of this.mines.values()) m.view.dispose()
    for (const v of this.items.values()) v.dispose()
    this.gunGeo.body.dispose()
    this.gunGeo.barrel.dispose()
    for (const m of this.gunMats) m.dispose()
    this.reticle.geometry.dispose()
    ;(this.reticle.material as Material).dispose()
    for (const dv of this.defs.values()) {
      dv.marker.geometry.dispose()
      ;(dv.marker.material as Material).dispose()
      if (dv.label) {
        ;(dv.label.material as SpriteMaterial).map?.dispose()
        ;(dv.label.material as SpriteMaterial).dispose()
      }
    }
  }
}

function round(v: number): number {
  return Math.round(v * 10000) / 10000
}

function lerp(a: number, b: number, k: number): number {
  return a + (b - a) * k
}

function wrap(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2
  while (a < -Math.PI) a += Math.PI * 2
  return a
}

function lerpAngle(a: number, b: number, k: number): number {
  return a + wrap(b - a) * k
}
