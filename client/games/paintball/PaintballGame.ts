// Paintball en el teléfono: arma en primera persona, disparo contra el cuerpo reconocido en la
// cámara, pintura pegada a la persona y pantalla salpicada cuando te dan.

import type { GameEvent, GameInput } from '../../../shared/protocol'
import { getGame, getMode } from '../../../shared/games'
import {
  BOMB,
  PAINT_HP,
  PAINT_WEAPONS,
  PART_NAME,
  targetId,
  unpackSplats,
  type PaintPlayerSnap,
  type PaintSnapshot,
} from '../../../shared/paintball'
import { audio } from '../../engine/audio'
import { haptic } from '../../engine/haptics'
import { HudStore, type ClientGame, type FreeHost, type GameContext, type PointerInput } from '../types'
import { paintballGame } from '../../../server/games/paintball'
import { LocalMatch } from '../warmup'
import { BodyTracker, KP_COUNT, bodyFrames, bodyPath, hitBody, partPoint, type Body, type BodyFrames, type BodyHit } from './body'
import { Droplets, PaintCurtain, ScreenPaint, drawSplats, setBaseScale, type PlacedSplat } from './paint'
import type { PoseSource } from './PoseSource'
import { PracticeTarget } from './target'
import { ViewModel } from './viewmodel'

export interface PaintHud {
  detector: 'off' | 'loading' | 'ready' | 'failed'
  /** Por qué falló el reconocedor. */
  fault: { kind: 'red' | 'viejo' | 'motor'; detail: string } | null
  progress: number
  /** Se ve a alguien en la cámara. */
  body: boolean
  /** La mira está sobre el cuerpo. */
  onTarget: boolean
  selfie: boolean
  virtual: boolean
  /** Practicando mientras se espera; `dummy` = el blanco es el muñeco. */
  warm: boolean
  dummy: boolean
  round: number
  phase: 'count' | 'play'
  left: number
  me: PaintPlayerSnap | null
  foe: PaintPlayerSnap | null
  myColor: string
  foeColor: string
  weapon: number
  ammo: number
  reloading: boolean
  bomb: number
  ko: number
  shield: boolean
  /** Marca de impacto: cambia de id con cada acierto confirmado. */
  mark: { id: number; dmg: number; head: boolean; down: boolean } | null
  notice: { id: number; text: string; tone: 'good' | 'bad' } | null
  /** Cambia cuando hay pintura nueva (para redibujar los muñecos). */
  paintRev: number
}

interface Pending {
  w: number
  at: number
  /** Manchas provisorias: se ven al instante y el servidor las confirma. */
  splats: PlacedSplat[]
  target: string
}

interface Impact {
  at: number
  hits: (BodyHit & { size: number; seed: number })[]
  w: number
  miss: [number, number] | null
  pending: Pending
}

/** Largo típico de un torso, en metros: da la distancia al rival. */
const TORSO_M = 0.5
const HINT_MS = 1700

export class PaintballGame implements ClientGame {
  readonly hud: HudStore<PaintHud>
  readonly splats = new Map<string, PlacedSplat[]>()
  colors: string[] = []
  private free: FreeHost
  private overlay = document.createElement('canvas')
  private g: CanvasRenderingContext2D
  private size = { w: 0, h: 0, k: 0 }
  private view: ViewModel | null = null
  private target: PracticeTarget | null = null
  private pose: PoseSource | null = null
  private poseVideo: HTMLVideoElement | null = null
  private tracker = new BodyTracker()
  private frames: BodyFrames | null = null
  private drops = new Droplets()
  private screen = new ScreenPaint()
  private curtain = new PaintCurtain()
  private turn = { x: 0, y: 0 }
  private wasPlaying = false
  private match: LocalMatch | null = null
  private snap: PaintSnapshot | null = null
  private snapAt = 0
  private ammo = PAINT_WEAPONS.map((w) => w.mag)
  private lastFire = -1e9
  private lastWeapon = 0
  private localReload = 0
  private reloadFrom = 0
  private trigger = false
  private press: { x: number; y: number; t: number; moved: boolean } | null = null
  private pending: Pending[] = []
  private impacts: Impact[] = []
  private seq = 1
  private seed = 1
  private lastBeep = -1
  private lastDeny = 0
  private flipping = false
  private disposed = false

  constructor(private ctx: GameContext) {
    this.free = ctx.free!
    this.g = this.overlay.getContext('2d')!
    this.overlay.className = 'pb-overlay'
    this.overlay.setAttribute('aria-hidden', 'true')
    this.hud = new HudStore<PaintHud>({
      detector: 'off',
      fault: null,
      progress: 0,
      body: false,
      onTarget: false,
      selfie: false,
      virtual: false,
      warm: false,
      dummy: false,
      round: 1,
      phase: 'count',
      left: 0,
      me: null,
      foe: null,
      myColor: '#ff2d87',
      foeColor: '#19c8ff',
      weapon: 0,
      ammo: PAINT_WEAPONS[0].mag,
      reloading: false,
      bomb: 0,
      ko: 0,
      shield: false,
      mark: null,
      notice: null,
      paintRev: 0,
    })
    this.free.setReady(() => this.free.view() === 'virtual' || this.ctx.room()?.modeId === 'practica' || this.hud.state.detector === 'ready')
    this.view = new ViewModel(this.hud.state.myColor)
    window.addEventListener('devicemotion', this.onMotion)
    ctx.engine.area.add(this.view.root)
  }

  /** El arma acompaña el giro del teléfono (donde el navegador lo permite sin pedir permiso). */
  private onMotion = (e: DeviceMotionEvent): void => {
    const r = e.rotationRate
    if (!r || r.alpha === null) return
    const wide = this.size.w > this.size.h
    // Grados por segundo → balanceo de −1 a 1. En vertical el giro lateral es beta.
    this.turn.x = -((wide ? r.alpha : r.beta) ?? 0) / 160
    this.turn.y = -((wide ? r.beta : r.alpha) ?? 0) / 160
  }

  // ───────────── Quién es quién ─────────────

  /** Solo contra el muñeco: modo práctica o mientras se espera a la otra persona. */
  private get practice(): boolean {
    return !!this.match || this.ctx.room()?.modeId === 'practica'
  }

  /** El blanco es el muñeco; si ya hay alguien más en la sala, se practica con esa persona. */
  private get dummy(): boolean {
    if (this.free.view() === 'virtual') return true
    const room = this.ctx.room()
    if (room?.modeId === 'practica') return true
    return !!this.match && !room?.players.some((p) => p.id !== this.ctx.playerId && p.connected)
  }

  private get active(): boolean {
    return !!this.match || this.ctx.room()?.phase === 'playing'
  }

  /** Mientras la sala espera corre una práctica en este teléfono; al empezar se borra todo. */
  private syncMatch(): void {
    const room = this.ctx.room()
    if (!room) return
    const want = room.phase === 'calibrating' && this.free.view() !== 'none'
    if (want && !this.match) {
      this.wipe()
      this.match = new LocalMatch(
        paintballGame,
        'calentar',
        () => this.ctx.room().players.filter((p) => p.id === this.ctx.playerId),
        (_t, s) => this.apply(s as PaintSnapshot),
        (_t, e) => this.handle(e),
      )
    } else if (!want && this.match) {
      this.match.close()
      this.match = null
      this.wipe()
    }
    this.match?.update()
    this.hud.set({ warm: !!this.match, dummy: this.dummy })
  }

  private wipe(): void {
    this.snap = null
    this.splats.clear()
    this.pending = []
    this.impacts = []
    this.ammo = PAINT_WEAPONS.map((w) => w.mag)
    this.localReload = 0
    this.lastBeep = -1
    this.trigger = false
    this.hud.set({ paintRev: this.hud.state.paintRev + 1, notice: null, mark: null, ko: 0, me: null, foe: null, phase: 'count', left: 0, bomb: 0 })
  }

  get foeId(): string {
    const me = this.ctx.playerId
    if (this.practice) return targetId(me)
    return this.snap?.ord.find((id) => id !== me) ?? this.ctx.room()?.players.find((p) => p.id !== me)?.id ?? ''
  }

  get order(): string[] {
    return this.snap?.ord ?? []
  }

  get foeName(): string {
    if (this.dummy) return 'Muñeco'
    return this.ctx.room()?.players.find((p) => (this.match ? p.id !== this.ctx.playerId : p.id === this.foeId))?.name ?? 'tu rival'
  }

  // ───────────── Red ─────────────

  onSnapshot(_t: number, state: unknown): void {
    this.syncMatch()
    if (!this.match) this.apply(state as PaintSnapshot)
  }

  private apply(s: PaintSnapshot): void {
    if (!s?.players) return
    this.snap = s
    const now = performance.now()
    this.snapAt = now
    this.colors = s.colors
    const me = s.players[this.ctx.playerId] ?? null
    const foe = s.players[this.foeId] ?? null
    if (me) this.syncAmmo(me, now)
    if (s.splats) {
      for (const id in s.splats) this.mergeSplats(id, unpackSplats(s.splats[id]), true)
    }
    const myColor = s.colors[s.ord.indexOf(this.ctx.playerId)] ?? this.hud.state.myColor
    this.view?.setColor(myColor)
    this.hud.set({
      phase: s.phase,
      round: s.round,
      me,
      foe,
      myColor,
      foeColor: this.practice ? myColor : (s.colors[s.ord.indexOf(this.foeId)] ?? this.hud.state.foeColor),
      bomb: me?.bomb ?? 0,
      shield: !!me?.sh,
    })
    this.target?.setDown(!!foe?.ko)
  }

  /** La munición se descuenta al instante acá; se corrige con el servidor cuando se calma el fuego. */
  private syncAmmo(me: PaintPlayerSnap, now: number): void {
    if (now - this.lastFire > 500 && now > this.localReload) this.ammo = [...me.ammo]
    if (me.rl > 0 && this.localReload < now && now - this.lastFire > 500) {
      const total = PAINT_WEAPONS[me.rw].reload
      this.localReload = now + me.rl
      this.reloadFrom = this.localReload - total
    }
  }

  private mergeSplats(id: string, list: ReturnType<typeof unpackSplats>, full: boolean): void {
    const have = this.splats.get(id) ?? []
    const byId = new Map(have.map((s) => [s.id, s]))
    const now = performance.now()
    const next = list.map((s) => byId.get(s.id) ?? { ...s, t: full ? now - 1000 : now })
    // Las provisorias (id negativo) siguen hasta que llegue su confirmación.
    const local = have.filter((s) => s.id < 0)
    const merged = full ? [...next, ...local] : [...have, ...next.filter((s) => !byId.has(s.id))]
    if (merged.length === have.length && merged.every((s, i) => s === have[i])) return
    this.splats.set(id, merged)
    this.hud.set({ paintRev: this.hud.state.paintRev + 1 })
  }

  onEvent(_t: number, e: GameEvent): void {
    this.syncMatch()
    if (!this.match) this.handle(e)
  }

  private handle(e: GameEvent): void {
    const me = this.ctx.playerId
    if (e.k === 'countdown') {
      this.splats.clear()
      this.pending = []
      this.impacts = []
      this.ammo = PAINT_WEAPONS.map((w) => w.mag)
      this.localReload = 0
      this.lastBeep = -1
      this.target?.setDown(false)
      this.curtain.clear()
      this.hud.set({ paintRev: this.hud.state.paintRev + 1, notice: null, mark: null, ko: 0 })
      return
    }
    if (e.k === 'round') {
      // Ronda nueva: vida, balas y telón limpios. Las manchas quedan.
      this.ammo = PAINT_WEAPONS.map((w) => w.mag)
      this.localReload = 0
      this.lastBeep = -1
      this.curtain.open(performance.now())
      this.hud.set({ ko: 0, notice: null, mark: null })
      audio.play('wave')
      haptic('warning')
      return
    }
    if (e.k === 'pshot') {
      if (e.by === me) this.settle(Number(e.w))
      if (e.by === me && e.block) this.notice('Protegido: acaba de volver', 'bad')
      return
    }
    if (e.k === 'pback') {
      if (e.to === me) {
        this.curtain.open(performance.now())
        this.notice('¡De vuelta! Dos segundos de protección', 'good')
        audio.play('go')
        haptic('success')
      }
      return
    }
    if (e.k !== 'phit') return
    const list = unpackSplats(e.s as number[])
    const to = String(e.to)
    if (e.by === me) {
      // La mancha confirmada reemplaza a la provisoria sin volver a "aparecer".
      const was = this.settle(Number(e.w))
      this.mergeSplats(to, list, false)
      if (was) for (const s of this.splats.get(to) ?? []) if (list.some((l) => l.id === s.id)) s.t = was.at
      const head = !!e.head
      const down = !!e.down
      this.hud.set({ mark: { id: this.seq++, dmg: Number(e.dmg), head, down } })
      if (down) {
        this.burstBody()
        this.notice(this.practice ? '¡Lo pintaste entero!' : `¡Volteaste a ${this.foeName}!`, 'good')
        audio.play('combo')
        haptic('heavy')
      } else if (head) {
        audio.play('gold')
        haptic('success')
      } else haptic('hit')
      this.target?.dodge()
      return
    }
    this.mergeSplats(to, list, false)
    if (to !== me) return
    // Me dieron: pintura en la pantalla, sonido y vibración.
    const now = performance.now()
    this.screen.add(this.size.w, this.size.h, this.hud.state.foeColor, e.down ? 6 : Math.min(3, 1 + Math.floor(Number(e.dmg) / 18)), now)
    audio.play('paint')
    if (e.down) {
      audio.play('defeat')
      this.curtain.close(this.hud.state.foeColor, now)
    }
    haptic(e.down ? 'heavy' : 'hit')
    if (!e.down && list.length) this.notice(`Te dieron en ${PART_NAME[list[0].part]}`, 'bad')
  }

  /** Al voltearlo, la pintura salta de todo el cuerpo. */
  private burstBody(): void {
    const f = this.frames
    if (!f) return
    for (const p of f.parts) {
      if (!p.ok) continue
      const [x, y] = partPoint(p, 0, 0.5)
      this.drops.burst(x, y, this.hud.state.myColor, 13, Math.max(260, f.unit * 3.2), Math.max(3, f.unit * 0.045))
    }
    const t = f.parts[1]
    this.drops.ring(t.ox, t.oy + t.by / 2, this.hud.state.myColor, f.unit * 1.7)
  }

  private settle(w: number): Pending | null {
    const i = this.pending.findIndex((p) => p.w === w)
    if (i < 0) return null
    const [p] = this.pending.splice(i, 1)
    this.dropProvisional(p)
    return p
  }

  private dropProvisional(p: Pending): void {
    if (!p.splats.length) return
    const have = this.splats.get(p.target)
    if (have) this.splats.set(p.target, have.filter((s) => !p.splats.includes(s)))
    // Si el impacto todavía viaja, que no agregue manchas al llegar.
    for (const im of this.impacts) if (im.pending === p) im.hits = []
  }

  onPoses(): void {}
  onCalibration(): void {}

  // ───────────── Controles ─────────────

  onPointer(p: PointerInput): boolean {
    if (this.free.view() !== 'virtual') {
      // Con la cámara: tocar en cualquier lado dispara; mantener sigue disparando.
      this.trigger = p.kind === 'down' || (p.kind === 'move' && this.trigger)
      if (p.kind === 'down') this.fire()
      return true
    }
    if (p.kind === 'down') this.press = { x: p.x, y: p.y, t: performance.now(), moved: false }
    else if (this.press && p.kind === 'move') {
      const dx = p.x - this.press.x
      const dy = p.y - this.press.y
      if (this.press.moved || Math.hypot(dx, dy) > 6) {
        this.press.moved = true
        this.target?.look(dx, dy)
        this.turn.x = dx / 26
        this.turn.y = dy / 26
        this.press.x = p.x
        this.press.y = p.y
      }
    } else if (this.press) {
      if (p.kind === 'up' && !this.press.moved) this.fire()
      this.press = null
    }
    return true
  }

  setTrigger(on: boolean): void {
    this.trigger = on
    if (on) this.fire()
  }

  setWeapon(i: number): void {
    if (i === this.hud.state.weapon) return
    // Cambiar de arma corta la recarga.
    this.localReload = 0
    this.view?.setWeapon(i)
    audio.play('tap')
    haptic('select')
    this.hud.set({ weapon: i })
  }

  reload(): void {
    const w = this.hud.state.weapon
    const now = performance.now()
    if (now < this.localReload || this.ammo[w] >= PAINT_WEAPONS[w].mag || !this.canAct()) return
    this.startReload(w, now)
    this.send('reload', [w])
  }

  private startReload(w: number, now: number): void {
    this.reloadFrom = now
    // Un pelo más que el servidor, así el primer disparo no llega antes de tiempo.
    this.localReload = now + PAINT_WEAPONS[w].reload + 90
    audio.play('reload')
  }

  throwBomb(): void {
    if (this.hud.state.bomb >= 100) this.fire(BOMB)
  }

  async flip(): Promise<void> {
    if (this.flipping || this.free.view() !== 'ar') return
    this.flipping = true
    this.trigger = false
    this.pose?.stop()
    this.poseVideo = null
    this.tracker.reset()
    try {
      await this.free.flip()
    } catch {
      this.notice('No se pudo cambiar de cámara', 'bad')
    }
    this.hud.set({ selfie: this.free.facing() === 'user' })
    this.flipping = false
  }

  private send(a: string, data: number[]): void {
    const input = { k: 'action', a, data } as GameInput
    if (this.match) this.match.send(this.ctx.playerId, input)
    else this.ctx.send(input)
  }

  private canAct(): boolean {
    return this.active && this.snap?.phase === 'play' && !this.hud.state.ko && !this.hud.state.selfie
  }

  private fire(w = this.hud.state.weapon): void {
    const now = performance.now()
    if (!this.canAct() || now - this.lastFire < PAINT_WEAPONS[this.lastWeapon].cooldown) return
    const def = PAINT_WEAPONS[w]
    if (w !== BOMB) {
      if (now < this.localReload) return
      if (this.ammo[w] <= 0) {
        if (now - this.lastDeny > 300) audio.play('deny')
        this.lastDeny = now
        this.reload()
        return
      }
      this.ammo[w]--
    } else this.hud.set({ bomb: 0 })
    this.lastFire = now
    this.lastWeapon = w

    const { w: W, h: H } = this.size
    const f = this.frames
    const cx = W / 2
    const cy = H / 2
    const spreadPx = def.spread * (f ? f.unit : H * 0.16)
    const slack = f ? Math.max(9, f.unit * (def.spread > 0.1 ? 0.03 : 0.07)) : 0
    const hits: Impact['hits'] = []
    let miss: [number, number] | null = null
    for (let i = 0; i < def.pellets; i++) {
      const a = Math.random() * Math.PI * 2
      const r = Math.sqrt(Math.random()) * spreadPx
      const x = cx + Math.cos(a) * r
      const y = cy + Math.sin(a) * r
      const hit = f ? hitBody(f, x, y, slack) : null
      if (hit) hits.push({ ...hit, size: def.size, seed: this.seed++ })
      else miss = [x, y]
    }
    const r2 = (v: number) => Math.round(v * 100) / 100
    const foeKo = !!this.hud.state.foe?.ko
    this.send('fire', [w, ...hits.flatMap((h) => [h.part, r2(h.u), r2(h.v), h.side])])

    const dist = f ? Math.max(0.8, Math.min(9, (TORSO_M * this.focalPx()) / f.unit)) : 7
    const flight = this.view?.shoot(this.ctx.engine.camera, 0, 0, dist, w === BOMB) ?? 80
    const pending: Pending = { w, at: now + flight, splats: [], target: this.foeId }
    this.pending.push(pending)
    this.impacts.push({ at: now + flight, hits: foeKo ? [] : hits, w, miss: hits.length ? null : miss, pending })
    audio.play('marker')
    haptic('tap')
    if (w !== BOMB && this.ammo[w] === 0) this.startReload(w, now)
  }

  private focalPx(): number {
    return this.size.h / 2 / Math.tan((this.ctx.engine.camera.fov * Math.PI) / 360)
  }

  private land(im: Impact, now: number): void {
    const color = this.hud.state.myColor
    const f = this.frames
    if (im.hits.length) {
      audio.play('paint')
      const by = this.snap?.ord.indexOf(this.ctx.playerId) ?? 0
      const mine: PlacedSplat[] = im.hits.map((h) => ({ id: -this.seq++, part: h.part, u: h.u, v: h.v, side: h.side, size: h.size, seed: h.seed, by, t: now }))
      if (this.pending.includes(im.pending)) {
        im.pending.splats = mine
        this.splats.set(im.pending.target, [...(this.splats.get(im.pending.target) ?? []), ...mine])
      }
      if (f) {
        for (const h of im.hits) {
          const p = f.parts[h.part]
          if (!p.ok) continue
          const [x, y] = partPoint(p, h.u, h.v)
          this.drops.ring(x, y, color, Math.max(12, h.size * f.unit * 1.7))
          this.drops.burst(x, y, color, im.hits.length > 2 ? 7 : 14, Math.max(120, f.unit * 1.6), Math.max(2, f.unit * 0.028))
        }
      }
    } else if (im.miss) {
      this.drops.burst(im.miss[0], im.miss[1], color, 7, 130, 2.4)
    }
  }

  private notice(text: string, tone: 'good' | 'bad'): void {
    const id = this.seq++
    this.hud.set({ notice: { id, text, tone } })
    setTimeout(() => {
      if (this.hud.state.notice?.id === id) this.hud.set({ notice: null })
    }, HINT_MS)
  }

  // ───────────── Cuadro a cuadro ─────────────

  private async loadDetector(): Promise<void> {
    if (__INLINE_MODELS__ || this.hud.state.detector !== 'off') return
    this.hud.set({ detector: 'loading', progress: 0, fault: null })
    let PoseSource: typeof import('./PoseSource').PoseSource
    try {
      ;({ PoseSource } = await import('./PoseSource'))
    } catch (e) {
      this.hud.set({ detector: 'failed', fault: { kind: 'red', detail: String(e) } })
      return
    }
    if (this.disposed) return
    const src: PoseSource = new PoseSource(
      (pts, t) => this.onBody(pts, t),
      () => this.hud.set({ detector: src.status, progress: Math.round(src.progress * 100), fault: src.status === 'failed' ? { kind: src.fault, detail: src.detail } : null }),
    )
    this.pose = src
  }

  retryDetector(): void {
    this.pose?.dispose()
    this.pose = null
    this.poseVideo = null
    this.hud.set({ detector: 'off' })
    void this.loadDetector()
  }

  /** Puntos normalizados del video → píxeles de pantalla (object-fit: cover, y espejo en selfie). */
  private onBody(pts: Float32Array | null, t: number): void {
    const v = this.free.video
    if (!pts || !v.videoWidth || this.flipping) return
    const { w: W, h: H } = this.size
    const s = Math.max(W / v.videoWidth, H / v.videoHeight)
    const dw = v.videoWidth * s
    const dh = v.videoHeight * s
    const mirror = this.free.facing() === 'user'
    for (let i = 0; i < KP_COUNT; i++) {
      const x = (W - dw) / 2 + pts[i * 3] * dw
      pts[i * 3] = mirror ? W - x : x
      pts[i * 3 + 1] = (H - dh) / 2 + pts[i * 3 + 1] * dh
    }
    this.tracker.push(pts, t)
  }

  private syncView(): void {
    const view = this.free.view()
    const virtual = view === 'virtual'
    const canvas = this.ctx.engine.canvas
    // Con cámara la pintura va detrás del arma; sin cámara, delante del muñeco.
    const before = this.dummy ? canvas.nextSibling : canvas
    if (view !== 'none' && (this.overlay.parentNode !== canvas.parentNode || this.overlay.nextSibling !== before)) {
      if (this.overlay !== before) canvas.parentNode?.insertBefore(this.overlay, before)
    }
    const dummy = this.dummy && view !== 'none'
    if (dummy && !this.target) {
      this.target = new PracticeTarget()
      this.ctx.engine.area.add(this.target.root)
    } else if (!dummy && this.target) {
      this.target.dispose()
      this.target = null
      this.ctx.engine.camera.matrix.identity()
      this.ctx.engine.camera.updateMatrixWorld(true)
    }
    if (view === 'ar' && this.ctx.room().modeId !== 'practica') {
      void this.loadDetector()
      if (this.pose && !this.flipping && this.poseVideo !== this.free.video) {
        this.poseVideo = this.free.video
        this.pose.start(this.free.video)
      }
    } else if (this.poseVideo) {
      this.pose?.stop()
      this.poseVideo = null
    }
    this.hud.set({ virtual })
  }

  update(dt: number): void {
    // Al salir de la sala queda algún cuadro sin partida.
    if (!this.ctx.room()) return
    const now = performance.now()
    const engine = this.ctx.engine
    this.syncMatch()
    this.syncView()
    const w = engine.canvas.clientWidth
    const h = engine.canvas.clientHeight
    const k = Math.min(2, window.devicePixelRatio || 1)
    if (w !== this.size.w || h !== this.size.h || k !== this.size.k) {
      this.size = { w, h, k }
      this.overlay.width = Math.round(w * k)
      this.overlay.height = Math.round(h * k)
    }
    const st = this.hud.state
    const playing = this.active
    const ar = this.free.view() === 'ar'
    if (this.target) this.target.update(dt, engine.camera, playing && this.snap?.phase === 'play', ar, ar ? this.free.gyro() : null)
    const body: Body | null = this.target ? this.target.screenBody(engine.camera, w, h) : this.tracker.get(now)
    const mirror = this.free.view() === 'ar' && this.free.facing() === 'user'
    this.frames = body ? bodyFrames(body, mirror) : null

    // Tiempos.
    const age = now - this.snapAt
    if (this.snap) {
      const left = this.snap.left < 0 ? -1 : Math.max(0, Math.ceil((this.snap.left - age) / 1000))
      const ko = st.me?.ko ? Math.max(1, Math.ceil((st.me.ko - age) / 1000)) : 0
      if (playing && left !== this.lastBeep) {
        if (this.snap.phase === 'count' && left > 0 && left <= 3) audio.play('beep')
        if (this.snap.phase === 'play' && left > 0 && left <= 5) audio.play('beep')
        this.lastBeep = left
      }
      this.hud.set({ left, ko })
    }
    if (this.localReload && now >= this.localReload) {
      this.localReload = 0
      this.ammo[st.weapon] = PAINT_WEAPONS[st.weapon].mag
    }
    const reloading = now < this.localReload
    this.view?.setReload(reloading ? (now - this.reloadFrom) / (this.localReload - this.reloadFrom) : 0)
    const aim = this.frames && !st.selfie ? hitBody(this.frames, w / 2, h / 2, Math.max(9, this.frames.unit * 0.07)) : null
    this.hud.set({ body: !!this.frames, onTarget: !!aim, reloading, ammo: this.ammo[st.weapon] })

    if (this.trigger && playing) this.fire()
    this.view?.setAmmo(st.weapon, Math.max(0, this.ammo[st.weapon]))
    this.view?.update(dt, engine.camera, this.turn, st.selfie || !!st.ko || !playing)
    this.turn.x *= 0.9
    this.turn.y *= 0.9
    if (this.wasPlaying && this.ctx.room().phase === 'results') this.finale(now)
    this.wasPlaying = this.ctx.room().phase === 'playing'
    this.impacts = this.impacts.filter((im) => {
      if (now < im.at) return true
      this.land(im, now)
      return false
    })
    // Disparos que el servidor nunca contestó: la mancha provisoria se retira.
    while (this.pending.length && now - this.pending[0].at > 1500) this.dropProvisional(this.pending.shift()!)

    this.draw(now, dt)
  }

  /** Final: el color de quien ganó cae como un telón y deja ver el resultado. */
  private finale(now: number): void {
    const lines = this.ctx.room().lastResult?.lines ?? []
    const best = [...lines].sort((a, b) => b.score - a.score)[0]
    const i = this.snap?.ord.indexOf(best?.playerId ?? '') ?? -1
    this.curtain.close(this.colors[i] ?? this.hud.state.myColor, now)
    setTimeout(() => this.curtain.open(performance.now()), 950)
    audio.play(this.practice || best?.playerId === this.ctx.playerId ? 'victory' : 'end')
  }

  private draw(now: number, dt: number): void {
    const g = this.g
    const { w, h, k } = this.size
    setBaseScale(g, k)
    g.clearRect(0, 0, w, h)
    const f = this.frames
    const st = this.hud.state
    const phase = this.ctx.room().phase
    if (f) {
      const path = bodyPath(f)
      const who = st.selfie ? this.ctx.playerId : this.foeId
      const info = st.selfie ? st.me : st.foe
      if (phase === 'calibrating' && !this.target) {
        // Al preparar: se ve la silueta que reconoce el teléfono.
        g.fillStyle = 'rgba(141,255,42,0.22)'
        g.fill(path)
        g.strokeStyle = '#8dff2a'
        g.lineWidth = 2
        g.stroke(path)
      }
      drawSplats(g, f, this.splats.get(who) ?? [], this.colors, now, path)
      if (this.active && info && !st.selfie) {
        if (info.sh) {
          g.fillStyle = `rgba(127,243,255,${0.16 + 0.08 * Math.sin(now / 90)})`
          g.fill(path)
        }
        this.drawTag(g, f, info)
      }
    }
    this.drops.draw(g, dt)
    this.screen.draw(g, now)
    this.curtain.draw(g, w, h, now)
  }

  /** Nombre y vida sobre la cabeza del rival. */
  private drawTag(g: CanvasRenderingContext2D, f: BodyFrames, p: PaintPlayerSnap): void {
    const head = f.parts[0]
    const top = head.ok ? Math.min(head.oy - Math.abs(head.by), head.oy + head.by) - 16 : f.parts[1].oy - f.unit * 0.55
    const x = head.ok ? head.ox : f.parts[1].ox
    // Debajo del marcador, para que no se tapen.
    const y = Math.max(112, top)
    const bw = Math.max(56, Math.min(120, f.unit * 0.8))
    g.font = '700 13px "Rubik Variable", system-ui, sans-serif'
    g.textAlign = 'center'
    g.lineWidth = 3
    g.strokeStyle = 'rgba(8,9,28,0.75)'
    g.fillStyle = '#eef0ff'
    const text = p.ko ? 'Fuera de juego' : this.foeName
    g.strokeText(text, x, y - 6)
    g.fillText(text, x, y - 6)
    g.fillStyle = 'rgba(8,9,28,0.7)'
    g.beginPath()
    g.roundRect(x - bw / 2 - 2, y - 1, bw + 4, 9, 4.5)
    g.fill()
    const k = Math.max(0, p.hp / PAINT_HP)
    if (k > 0) {
      g.fillStyle = k > 0.5 ? '#8dff2a' : k > 0.25 ? '#ffb300' : '#ff4d4d'
      g.beginPath()
      g.roundRect(x - bw / 2, y + 1, Math.max(5, bw * k), 5, 2.5)
      g.fill()
    }
  }

  get stats(): string {
    return this.pose ? `cuerpo ${Math.round(this.pose.ms)} ms  ${Math.round(this.pose.hz)} Hz ${this.pose.delegate}` : ''
  }

  get duration(): number {
    return getMode(getGame('paintball')!, this.ctx.room().modeId).duration
  }

  dispose(): void {
    this.disposed = true
    this.match?.close()
    window.removeEventListener('devicemotion', this.onMotion)
    this.pose?.dispose()
    this.view?.dispose()
    this.target?.dispose()
    this.overlay.remove()
    this.free.setReady(() => false)
  }
}
