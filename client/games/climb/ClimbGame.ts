// Wall Climbers en el teléfono: marca el lugar en la pared, muestra el mundo de adentro y mueve
// al personaje propio al instante. Los demás y el mapa llegan del servidor.

import { BufferAttribute, BufferGeometry, Color, InstancedMesh, LineSegments, LineBasicMaterial, Matrix4, MeshStandardMaterial, Plane, Quaternion, Ray, Vector3, Group } from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import type { GameEvent } from '../../../shared/protocol'
import {
  EXIT_Y,
  FLOOR_Y,
  H,
  PIECES,
  PLAYER_H,
  W,
  canPlace,
  newClimber,
  pieceDef,
  stepClimber,
  tideAt,
  unpackPieces,
  type ClimbPhase,
  type ClimbSnapshot,
  type Climber,
  type ClimberSnap,
  type Piece,
  type PieceKind,
} from '../../../shared/climb'
import { climbGame } from '../../../server/games/climb'
import { audio } from '../../engine/audio'
import { haptic } from '../../engine/haptics'
import { HudStore, type ClientGame, type FreeHost, type GameContext, type PointerInput } from '../types'
import { LocalMatch } from '../warmup'
import { Actor, type ActorPose } from './actor'
import { aimFrom, fitCell, placeMatrix, type Aim, type Surface } from './anchor'
import { LANE_Z, disposeTree, makeGhost, makePiece, type PieceView } from './pieces'
import { THEMES, WallWorld, fakeRoom } from './world'

export interface ClimbScore {
  id: string
  name: string
  color: string
  pts: number
  st: number
  me: boolean
  ok: boolean
  /** Altura 0..1. */
  h: number
}

export interface ClimbHudState {
  /** Todavía eligiendo el lugar. */
  aiming: boolean
  surface: Surface
  bad: boolean
  gyro: boolean
  size: number
  virtual: boolean
  /** Practicando en este teléfono mientras se espera. */
  warm: boolean
  phase: ClimbPhase
  left: number
  round: number
  lives: number
  race: boolean
  hand: (PieceKind | null)[]
  pick: number
  canPut: boolean
  ghost: boolean
  ok: boolean
  st: number
  back: number
  scores: ClimbScore[]
  notice: { id: number; text: string; tone: 'good' | 'bad' } | null
  theme: string
  /** 0..1: qué tan cerca está el agua. */
  heat: number
  hot: boolean
  closer: boolean
}

interface Remote {
  at: number
  x: number
  y: number
  s: ClimberSnap
}

const DELAY = 110
const V = new Vector3()
const V2 = new Vector3()

export class ClimbGame implements ClientGame {
  readonly hud: HudStore<ClimbHudState>
  private free: FreeHost
  private root = new Group()
  private world: WallWorld | null = null
  private themeAt = -1
  private room: Group | null = null
  private frame: LineSegments
  private aim: Aim | null = null
  private cell = 0.1
  private q = new Quaternion()
  private hadGyro = false
  private match: LocalMatch | null = null
  private snap: ClimbSnapshot | null = null
  private pieces: Piece[] = []
  private piecesKey = ''
  private views = new Map<number, PieceView>()
  private broken = new Map<number, number>()
  private actors = new Map<string, Actor>()
  private remote = new Map<string, Remote[]>()
  private ghosts = new Map<string, { kind: PieceKind; g: ReturnType<typeof makeGhost> }>()
  private me: Climber = newClimber(W / 2, FLOOR_Y)
  private st: 0 | 1 | 2 | 3 = 3
  private pad = { dx: 0, jump: false }
  private keys = new Set<string>()
  private lastSent = 0
  private sentKey = ''
  private ghostAt = { x: 3, y: 5 }
  private lastMira = 0
  private debris: { mesh: InstancedMesh; vel: Vector3[]; pos: Vector3[]; rot: Vector3[]; t: number } | null = null
  private zoom = { k: 1, x: 0, y: 0 }
  private lastBeep = -1
  private seq = 1
  private roomPhase = ''
  private emitters = 0
  private tideNow = -2

  constructor(private ctx: GameContext) {
    this.free = ctx.free!
    this.hud = new HudStore<ClimbHudState>({
      aiming: true,
      surface: 'pared',
      bad: false,
      gyro: false,
      size: 1,
      virtual: false,
      warm: false,
      phase: 'armar',
      left: 0,
      round: 1,
      lives: 3,
      race: false,
      hand: [],
      pick: -1,
      canPut: false,
      ghost: false,
      ok: false,
      st: 3,
      back: 0,
      scores: [],
      notice: null,
      theme: THEMES[0].name,
      heat: 0,
      hot: false,
      closer: true,
    })
    this.root.matrixAutoUpdate = false
    ctx.engine.area.add(this.root)
    this.frame = this.makeFrame()
    this.root.add(this.frame)
    this.free.setReady(() => !this.hud.state.aiming)
    window.addEventListener('keydown', this.onKey)
    window.addEventListener('keyup', this.onKey)
  }

  // ───────────── Marcar el lugar ─────────────

  private makeFrame(): LineSegments {
    const pts: number[] = []
    const line = (x0: number, y0: number, x1: number, y1: number) => pts.push(x0, y0, 0, x1, y1, 0)
    // Cuadrícula tenue y esquinas gruesas (varias líneas juntas).
    for (let x = 0; x <= W; x += 2) line(x, 0, x, H)
    for (let y = 0; y <= H; y += 2.5) line(0, y, W, y)
    for (let k = 0; k < 6; k++) {
      const o = k * 0.05
      const L = 1.6
      for (const [cx, sx] of [
        [0, 1],
        [W, -1],
      ])
        for (const [cy, sy] of [
          [0, 1],
          [H, -1],
        ]) {
          line(cx - o * sx, cy - o * sy, cx + L * sx, cy - o * sy)
          line(cx - o * sx, cy - o * sy, cx - o * sx, cy + L * sy)
        }
    }
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(pts), 3))
    const m = new LineSegments(g, new LineBasicMaterial({ color: '#ffe14d', transparent: true, opacity: 0.95 }))
    m.frustumCulled = false
    return m
  }

  setSize(v: number): void {
    this.hud.set({ size: v })
  }

  /** Acá se abre el hueco. */
  async open(): Promise<void> {
    if (!this.hud.state.aiming || !this.aim) return
    audio.unlock()
    if (!this.free.gyro() && this.free.view() === 'ar') await this.free.askGyro()
    this.hud.set({ aiming: false })
    this.placeSun()
    this.burstWall()
    audio.play('bigblast')
    haptic('heavy')
  }

  /** Volver a apuntar: si el hueco se corrió o cambiaron de lugar. */
  replace(): void {
    this.hud.set({ aiming: true })
    this.pad = { dx: 0, jump: false }
    audio.play('back')
  }

  private updateAim(): void {
    const e = this.ctx.engine
    const virtual = this.free.view() === 'virtual'
    const gyro = virtual ? null : this.free.gyro()
    if (gyro) {
      // Filtro liviano: saca el temblor sin que se note demora.
      const ang = this.q.angleTo(gyro)
      this.q.slerp(gyro, this.hadGyro ? Math.min(1, 0.35 + ang * 12) : 1)
      this.hadGyro = true
    } else if (!this.hadGyro || virtual) this.q.identity()
    e.setCameraPose(V.set(0, 0, 0), this.q)
    const st = this.hud.state
    if (st.aiming) {
      this.aim = aimFrom(this.q)
      this.cell = fitCell(e.camera.fov, e.camera.aspect) * st.size
      this.root.matrix.copy(placeMatrix(this.aim, this.cell))
      this.root.matrixWorldNeedsUpdate = true
      this.hud.set({ surface: this.aim.surface, bad: this.aim.bad })
    }
    this.hud.set({ gyro: virtual || !!gyro, virtual })
    if (virtual && !this.room) {
      this.room = fakeRoom()
      this.root.add(this.room)
    } else if (!virtual && this.room) {
      disposeTree(this.room)
      this.room = null
    }
  }

  private placeSun(): void {
    const e = this.ctx.engine
    const a = this.aim!
    const half = (H / 2) * this.cell
    e.sun.target.position.copy(a.center)
    e.sun.position.copy(a.center).addScaledVector(a.normal, half * 2.2).addScaledVector(a.up, half * 1.5).addScaledVector(a.right, -half * 0.9)
    e.sun.intensity = 2.3
    e.hemi.intensity = 0.8
    const c = e.sun.shadow.camera
    c.left = c.bottom = -half * 1.25
    c.right = c.top = half * 1.25
    c.near = 0.05
    c.far = half * 6
    c.updateProjectionMatrix()
    e.sun.target.updateMatrixWorld()
  }

  /** La pared se rompe: pedazos que saltan hacia la cámara y caen. */
  private burstWall(): void {
    const n = 70
    const geo = new RoundedBoxGeometry(1.1, 0.8, 0.45, 1, 0.08)
    const mesh = new InstancedMesh(geo, new MeshStandardMaterial({ roughness: 0.95 }), n)
    mesh.frustumCulled = false
    const vel: Vector3[] = []
    const pos: Vector3[] = []
    const rot: Vector3[] = []
    const g = this.gravity()
    for (let i = 0; i < n; i++) {
      const x = ((i % 7) + 0.5) * (W / 7)
      const y = (Math.floor(i / 7) + 0.5) * (H / 10)
      pos.push(new Vector3(x, y, 0.1))
      vel.push(new Vector3((x - W / 2) * 0.9 + (Math.random() - 0.5) * 4, (y - H / 2) * 0.5 + Math.random() * 5, 3 + Math.random() * 6).addScaledVector(g, -0.08))
      rot.push(new Vector3(Math.random() * 9 - 4.5, Math.random() * 9 - 4.5, Math.random() * 9 - 4.5))
      mesh.setColorAt(i, new Color(i % 3 ? THEMES[Math.max(0, this.themeAt)].bricks[i % 4] : '#efe9e1'))
    }
    this.root.add(mesh)
    this.debris = { mesh, vel, pos, rot, t: 0 }
    const fx = this.ctx.engine.fx
    for (let i = 0; i < 9; i++) {
      this.toArea(V.set(Math.random() * W, Math.random() * H, 0.3))
      fx.smoke.burst(V, { count: 16, color: '#cfc4bb', speed: [0.05, 0.4], life: [0.7, 1.6], size: [0.08, 0.2], drag: 2.4, grow: 1.4, opacity: 0.5 })
    }
    this.toArea(V.set(W / 2, H / 2, 0.4))
    fx.sparks.burst(V, { count: 60, color: '#ffd28a', speed: [0.4, 1.6], life: [0.3, 0.8], size: [0.006, 0.016], drag: 1.6 })
  }

  /** Gravedad de verdad (hacia el piso de la casa) en el sistema del mapa. */
  private gravity(): Vector3 {
    return new Vector3(0, -26, 0).applyMatrix4(new Matrix4().extractRotation(this.root.matrix).invert())
  }

  private updateDebris(dt: number): void {
    const d = this.debris
    if (!d) return
    d.t += dt
    const g = this.gravity()
    const m = new Matrix4()
    const q = new Quaternion()
    for (let i = 0; i < d.pos.length; i++) {
      d.vel[i].addScaledVector(g, dt)
      d.pos[i].addScaledVector(d.vel[i], dt)
      q.setFromAxisAngle(V.copy(d.rot[i]).normalize(), d.rot[i].length() * d.t)
      m.compose(d.pos[i], q, V2.setScalar(Math.max(0.001, 1 - Math.max(0, d.t - 1) * 1.6)))
      d.mesh.setMatrixAt(i, m)
    }
    d.mesh.instanceMatrix.needsUpdate = true
    if (d.t > 1.7) {
      d.mesh.geometry.dispose()
      ;(d.mesh.material as MeshStandardMaterial).dispose()
      d.mesh.dispose()
      d.mesh.removeFromParent()
      this.debris = null
    }
  }

  private toArea(v: Vector3): Vector3 {
    return v.applyMatrix4(this.root.matrix)
  }

  // ───────────── Red ─────────────

  private clock(): number {
    return this.match ? this.match.now() : this.ctx.serverNow()
  }

  private send(a: string, data: number[] = []): void {
    const input = { k: 'action' as const, a, data }
    if (this.match) this.match.send(this.ctx.playerId, input)
    else this.ctx.send(input)
  }

  onSnapshot(t: number, state: unknown): void {
    this.syncMatch()
    if (!this.match) this.apply(t, state as ClimbSnapshot)
  }

  onEvent(t: number, e: GameEvent): void {
    this.syncMatch()
    if (!this.match) this.handle(t, e)
  }

  private apply(t: number, s: ClimbSnapshot): void {
    if (!s?.players) return
    this.snap = s
    const key = s.pieces.map((p) => p[0]).join()
    if (key !== this.piecesKey) {
      this.piecesKey = key
      this.pieces = unpackPieces(s.pieces)
      this.syncPieces()
    }
    for (const [id, at] of s.broken) if ((this.broken.get(id) ?? 0) < at) this.broken.set(id, at)
    for (const id in s.players) {
      const p = s.players[id]
      if (id === this.ctx.playerId) continue
      const list = this.remote.get(id) ?? []
      list.push({ at: t, x: p.x, y: p.y, s: p })
      if (list.length > 8) list.shift()
      this.remote.set(id, list)
    }
    const mine = s.players[this.ctx.playerId]
    if (mine) {
      // El estado manda; la posición propia la lleva este teléfono salvo que la corrijan.
      if (mine.st !== this.st && !(this.st === 1 && mine.st === 0)) this.st = mine.st
      if (s.phase !== 'trepar') this.resetTo(mine.x, mine.y)
      this.hud.set({ hand: mine.hand, ok: !!mine.ok, st: this.st })
      if (this.hud.state.pick >= 0 && !mine.hand[this.hud.state.pick]) this.choose(mine.hand.findIndex((h) => h))
    }
    this.hud.set({ phase: s.phase, round: s.round, lives: s.lives, race: this.ctx.room()?.modeId === 'race' && !this.match })
    this.setTheme((s.round - 1) % THEMES.length)
  }

  private resetTo(x: number, y: number): void {
    const held = this.me.held
    this.me = newClimber(x, y)
    this.me.held = held
    this.me.ground = true
    this.me.act = 'pie'
  }

  private nameOf(id: string): string {
    return id === this.ctx.playerId ? 'vos' : (this.ctx.room()?.players.find((p) => p.id === id)?.name ?? 'Alguien')
  }

  private spot(id: string): Vector3 {
    const a = this.actors.get(id)
    const v = new Vector3(a?.root.position.x ?? 5, (a?.root.position.y ?? 5) + PLAYER_H / 2, LANE_Z + 0.4)
    return this.toArea(v)
  }

  private handle(_t: number, e: GameEvent): void {
    const me = this.ctx.playerId
    const fx = this.ctx.engine.fx
    const accent = THEMES[Math.max(0, this.themeAt)].accent
    switch (e.k) {
      case 'armar':
        this.broken.clear()
        this.hud.set({ pick: -1 })
        audio.play('wave')
        break
      case 'cuenta':
        this.choose(-1)
        this.lastBeep = -1
        break
      case 'ya':
        audio.play('go')
        haptic('success')
        break
      case 'puso': {
        const p = this.pieces.find((o) => o.id === e.id) ?? this.snapPiece(Number(e.id))
        audio.play('barricade')
        haptic(e.by === me ? 'success' : 'tap')
        if (p) {
          const d = pieceDef(p.kind)
          fx.smoke.burst(this.toArea(V.set(p.x + d.w / 2, p.y + d.h / 2, 0)), { count: 14, color: '#d8cfc6', speed: [0.04, 0.22], life: [0.3, 0.7], size: [0.03, 0.08], drag: 3, grow: 1.2, opacity: 0.5 })
        }
        break
      }
      case 'nopuede':
        if (e.by === me) {
          this.notice('Ahí no entra', 'bad')
          audio.play('deny')
        }
        break
      case 'tabla':
        this.broken.set(Number(e.id), Number(e.at))
        audio.play('ricochet')
        break
      case 'cayo': {
        const p = this.spot(String(e.by))
        const wet = Number(e.p) === 0
        const th = THEMES[Math.max(0, this.themeAt)]
        fx.sparks.burst(p, { count: 46, color: wet ? th.water[2] : '#ffd23f', speed: [0.15, 0.8], life: [0.3, 0.8], size: [0.008, 0.022], gravity: new Vector3(0, -1.4, 0), drag: 1.4 })
        fx.ring(p, wet ? th.water[0] : '#ff5a3c', 0.22, 0.4, this.aim?.normal)
        audio.play(wet ? 'splat' : 'hit', p)
        if (e.by === me) {
          haptic('heavy')
          this.st = e.out ? 3 : 1
          audio.play('grabbed')
          if (e.out) this.notice('Quedaste afuera de esta ronda', 'bad')
          else if (e.bub) this.notice('Que alguien te toque para volver ya', 'bad')
        } else if (e.own === me) {
          this.notice(`¡${this.nameOf(String(e.by))} cayó en tu trampa! +1`, 'good')
          audio.play('gold')
        } else if (e.bub) this.notice(`Tocá la burbuja de ${this.nameOf(String(e.by))}`, 'good')
        break
      }
      case 'volvio':
        this.actors.get(String(e.to))?.appear()
        if (e.to === me) {
          this.st = 0
          this.resetTo(Number(e.x), Number(e.y))
          audio.play('spawn')
        }
        break
      case 'rescate':
        fx.ring(this.spot(String(e.to)), accent, 0.3, 0.5, this.aim?.normal)
        audio.play('combo')
        haptic('success')
        this.notice(e.by === me ? `¡Rescataste a ${this.nameOf(String(e.to))}!` : e.to === me ? `¡Te rescató ${this.nameOf(String(e.by))}!` : '¡Rescate!', 'good')
        break
      case 'vuelve':
        if (e.to === me) this.resetTo(Number(e.x), Number(e.y))
        break
      case 'llego': {
        const p = this.toArea(new Vector3(W / 2, EXIT_Y + 1, LANE_Z))
        for (const c of [accent, '#ffd23f', '#ff4f8b', '#ffffff']) fx.sparks.burst(p, { count: 26, color: c, speed: [0.2, 0.9], life: [0.5, 1.2], size: [0.008, 0.02], gravity: new Vector3(0, -0.8, 0), drag: 1.2 })
        fx.ring(p, accent, 0.45, 0.6, this.aim?.normal)
        audio.play(e.by === me ? 'victory' : 'gold')
        if (e.by === me) {
          this.st = 2
          haptic('success')
        }
        if (!this.match) {
          const sec = (Number(e.ms) / 1000).toFixed(1).replace('.', ',')
          this.notice(e.by === me ? `¡Llegaste en ${sec} s!` : `${this.nameOf(String(e.by))} llegó`, 'good')
        }
        break
      }
      case 'ronda':
        audio.play(e.win ? 'clear' : this.hud.state.race ? 'end' : 'defeat')
        break
      default:
        break
    }
  }

  private snapPiece(id: number): Piece | undefined {
    return this.snap ? unpackPieces(this.snap.pieces).find((p) => p.id === id) : undefined
  }

  private notice(text: string, tone: 'good' | 'bad'): void {
    const id = this.seq++
    this.hud.set({ notice: { id, text, tone } })
    setTimeout(() => {
      if (this.hud.state.notice?.id === id) this.hud.set({ notice: null })
    }, 2300)
  }

  onPoses(): void {}
  onCalibration(): void {}

  // ───────────── Armar el mapa ─────────────

  choose(slot: number): void {
    const kind = slot >= 0 ? this.hud.state.hand[slot] : null
    if (!kind) {
      this.hud.set({ pick: -1, ghost: false })
      return
    }
    audio.play('tap')
    haptic('select')
    // Arranca cerca de donde estaba, en el primer lugar libre.
    const d = pieceDef(kind)
    let best = { x: 0, y: 4 }
    let bd = 1e9
    for (let y = 1; y <= 12 - d.h; y++)
      for (let x = 0; x <= W - d.w; x++) {
        if (!canPlace(this.pieces, kind, x, y)) continue
        const dist = Math.hypot(x - this.ghostAt.x, (y - this.ghostAt.y) * 0.9)
        if (dist < bd) {
          bd = dist
          best = { x, y }
        }
      }
    this.ghostAt = best
    this.hud.set({ pick: slot, ghost: true, canPut: bd < 1e9 })
    this.sendMira(true)
  }

  put(): void {
    const st = this.hud.state
    if (st.pick < 0 || !st.canPut) return
    this.send('poner', [st.pick, this.ghostAt.x, this.ghostAt.y])
  }

  setOk(ok: boolean): void {
    this.send('listo', [ok ? 1 : 0])
    audio.play(ok ? 'ready' : 'back')
  }

  private sendMira(force = false): void {
    const now = performance.now()
    if (!force && now - this.lastMira < 90) return
    this.lastMira = now
    const kind = this.hud.state.hand[this.hud.state.pick]
    if (kind) this.send('mira', [PIECES.findIndex((p) => p.kind === kind), this.ghostAt.x, this.ghostAt.y])
  }

  onPointer(p: PointerInput): boolean {
    const st = this.hud.state
    if (st.aiming || st.phase !== 'armar' || p.kind === 'up' || p.kind === 'cancel') return true
    if (st.pick < 0) {
      const first = st.hand.findIndex((h) => h)
      if (p.kind === 'down' && first >= 0) this.choose(first)
      else return true
    }
    const kind = this.hud.state.hand[this.hud.state.pick]
    if (!kind) return true
    const ray = this.ctx.engine.screenRay(p.x, p.y)
    const inv = this.root.matrix.clone().invert()
    const o = ray.origin.clone().applyMatrix4(inv)
    const d = ray.direction.clone().transformDirection(inv)
    const hit = new Ray(o, d).intersectPlane(new Plane(new Vector3(0, 0, 1), -LANE_Z), V)
    if (!hit) return true
    const def = pieceDef(kind)
    // Un poco arriba del dedo, para que se vea.
    const x = Math.max(0, Math.min(W - def.w, Math.round(hit.x - def.w / 2)))
    const y = Math.max(1, Math.min(12 - def.h, Math.round(hit.y - def.h / 2 + 0.6)))
    if (x !== this.ghostAt.x || y !== this.ghostAt.y) {
      this.ghostAt = { x, y }
      haptic('tap')
      this.hud.set({ canPut: canPlace(this.pieces, kind, x, y) })
      this.sendMira()
    }
    return true
  }

  // ───────────── Controles ─────────────

  setDir(dx: number): void {
    this.pad.dx = dx
  }
  setJump(on: boolean): void {
    this.pad.jump = on
  }
  toggleCloser(): void {
    this.hud.set({ closer: !this.hud.state.closer })
  }

  private onKey = (e: KeyboardEvent): void => {
    if (e.type === 'keydown') this.keys.add(e.code)
    else this.keys.delete(e.code)
    const l = this.keys.has('ArrowLeft') || this.keys.has('KeyA')
    const r = this.keys.has('ArrowRight') || this.keys.has('KeyD')
    if (/Arrow|Key[ADW]|Space/.test(e.code)) {
      this.pad.dx = (r ? 1 : 0) - (l ? 1 : 0)
      this.pad.jump = this.keys.has('Space') || this.keys.has('ArrowUp') || this.keys.has('KeyW')
    }
  }

  // ───────────── Mundo ─────────────

  private setTheme(i: number): void {
    if (i === this.themeAt && this.world) return
    this.world?.dispose()
    this.themeAt = i
    this.world = new WallWorld(THEMES[i], this.ctx.engine.profile.id === 'performance')
    this.root.add(this.world.root)
    this.hud.set({ theme: THEMES[i].name, hot: !!THEMES[i].hot })
  }

  private syncPieces(): void {
    const ids = new Set(this.pieces.map((p) => p.id))
    for (const [id, v] of this.views)
      if (!ids.has(id)) {
        disposeTree(v.root)
        this.views.delete(id)
      }
    for (const p of this.pieces) {
      if (this.views.has(p.id)) continue
      const owner = p.by >= 0 ? this.snap?.ord[p.by] : undefined
      const color = this.ctx.room()?.players.find((o) => o.id === owner)?.color
      const v = makePiece(p, color)
      this.views.set(p.id, v)
      this.root.add(v.root)
    }
  }

  private syncMatch(): void {
    const room = this.ctx.room()
    if (!room) return
    const aiming = this.hud.state.aiming
    if (room.phase !== this.roomPhase) {
      this.roomPhase = room.phase
      if (room.phase === 'playing' || room.phase === 'lobby') {
        this.match?.close()
        this.match = null
        this.clear()
      }
    }
    if (room.phase === 'calibrating' && !aiming && !this.match) {
      this.clear()
      this.match = new LocalMatch(
        climbGame,
        'prueba',
        () => this.ctx.room().players.filter((p) => p.id === this.ctx.playerId),
        (t, s) => this.apply(t, s as ClimbSnapshot),
        (t, e) => this.handle(t, e),
      )
    }
    this.match?.update()
    this.hud.set({ warm: !!this.match })
  }

  private clear(): void {
    this.snap = null
    this.pieces = []
    this.piecesKey = ''
    this.syncPieces()
    this.broken.clear()
    this.remote.clear()
    this.st = 3
    this.hud.set({ pick: -1, ghost: false, hand: [], scores: [], notice: null })
  }

  update(dt: number, time: number): void {
    const room = this.ctx.room()
    if (!room || this.free.view() === 'none') return
    this.syncMatch()
    this.updateAim()
    if (!this.world) this.setTheme(0)
    const st = this.hud.state
    const open = !st.aiming
    this.world!.inside.visible = open
    this.frame.visible = !open
    const plug = this.room?.getObjectByName('tapa')
    if (plug) plug.visible = !open
    for (const v of this.views.values()) v.root.visible = open
    if (!open) {
      const m = this.frame.material as LineBasicMaterial
      m.color.set(st.bad ? '#ff5a4a' : '#ffe14d')
      m.opacity = 0.75 + Math.sin(time * 4) * 0.2
      for (const a of this.actors.values()) a.root.visible = false
      this.setZoom(1, 0, 0, dt)
      return
    }
    const t = this.clock()
    this.simulate(dt, t)
    this.animate(dt, time, t)
    this.updateDebris(dt)
    this.follow(dt)
    this.updateHud(t)
  }

  private simulate(dt: number, t: number): void {
    const s = this.snap
    if (!s) return
    const climbing = s.phase === 'trepar'
    this.tideNow = climbing ? (this.match ? -2 : tideAt(t - s.from, s.round, this.hud.state.race)) : s.phase === 'puntos' ? this.tideNow : -2
    if (!climbing || this.st !== 0 || (this.ctx.room().phase !== 'playing' && !this.match)) return
    const others: { x: number; y: number }[] = []
    for (const [id, a] of this.actors) if (id !== this.ctx.playerId && s.players[id]?.st === 0) others.push({ x: a.root.position.x, y: a.root.position.y })
    const r = stepClimber(this.me, this.pad, Math.min(dt, 0.05), { pieces: this.pieces, t, broken: this.broken, tide: this.tideNow, others })
    const actor = this.actors.get(this.ctx.playerId)
    for (const b of r.bumps) {
      if (b === 'salto' || b === 'sube') {
        audio.play('hop')
        actor?.hop()
      } else if (b === 'pared') {
        audio.play('hop')
        actor?.hop()
        this.dust(this.me.x + (this.me.face > 0 ? -0.35 : 0.35), this.me.y + 0.5)
      } else if (b === 'cae') {
        audio.play('step')
        actor?.land()
        this.dust(this.me.x, this.me.y)
      } else if (b === 'resorte' || b === 'cabeza') {
        audio.play('boing')
        haptic('hit')
        actor?.hop(1.5)
        const p = this.pieces.find((o) => o.kind === 'resorte' && Math.abs(o.x + 0.5 - this.me.x) < 1)
        if (p) this.views.get(p.id)?.kick?.()
      } else if (b === 'cuelga') {
        audio.play('grab')
        haptic('tap')
      }
    }
    if (r.plank !== null) {
      this.broken.set(r.plank, t)
      this.send('tabla', [r.plank])
      haptic('tap')
    }
    const now = performance.now()
    const acts = ['pie', 'aire', 'colgado', 'red', 'pared']
    const r2 = (v: number) => Math.round(v * 100) / 100
    const push = () => {
      const c = this.me
      const data = [r2(c.x), r2(c.y), r2(c.vx), r2(c.vy), c.face, acts.indexOf(c.act)]
      const key = data.join()
      if (key === this.sentKey) return
      this.sentKey = key
      this.lastSent = now
      this.send('pos', data)
    }
    if (r.dead !== null) {
      push()
      this.st = 1
      this.send('cae', [r.dead])
    } else if (r.exit) {
      push()
      this.st = 2
      this.send('llega')
    } else if (now - this.lastSent > 48) push()
  }

  private dust(x: number, y: number): void {
    this.ctx.engine.fx.smoke.burst(this.toArea(V.set(x, y + 0.08, LANE_Z + 0.3)), { count: 7, color: '#cfc6bd', speed: [0.02, 0.12], life: [0.25, 0.5], size: [0.015, 0.035], drag: 3, grow: 1.3, opacity: 0.5 })
  }

  private animate(dt: number, time: number, t: number): void {
    const s = this.snap
    const world = this.world!
    const surface = this.me.y - this.tideNow
    const heat = this.st === 0 && this.tideNow > -1 ? Math.max(0, Math.min(1, 1 - (surface - 0.5) / 4)) : 0
    world.tide += (this.tideNow - world.tide) * Math.min(1, dt * 6)
    world.update(time, dt, this.cell, heat)
    this.hud.set({ heat: Math.round(heat * 10) / 10 })
    if (s?.phase === 'trepar') audio.setMusicIntensity(0.55 + heat * 0.45)
    for (const [id, v] of this.views) v.update(t, this.broken.get(id), dt)
    this.emit(dt)
    if (!s) return

    // Personajes.
    const players = this.ctx.room().players
    for (const id of s.ord) {
      const p = s.players[id]
      const info = players.find((o) => o.id === id)
      if (!p || !info) {
        const gone = this.actors.get(id)
        if (gone) gone.root.visible = false
        continue
      }
      let a = this.actors.get(id)
      if (!a) {
        a = new Actor(info.characterId, info.name, info.color, id === this.ctx.playerId, [0, -0.35, 0.32, -0.6][p.i % 4])
        this.actors.set(id, a)
        this.root.add(a.root)
      }
      a.update(id === this.ctx.playerId ? this.myPose(p) : this.remotePose(id, p, t), dt, time)
    }

    // Lo que está eligiendo cada uno.
    const want = new Map<string, { kind: PieceKind; x: number; y: number; ok: boolean }>()
    if (s.phase === 'armar') {
      const mine = this.hud.state.hand[this.hud.state.pick]
      if (mine) want.set(this.ctx.playerId, { kind: mine, ...this.ghostAt, ok: this.hud.state.canPut })
      for (const id in s.players) {
        const c = s.players[id].cur
        if (id !== this.ctx.playerId && c) want.set(id, { kind: PIECES[c[0]].kind, x: c[1], y: c[2], ok: true })
      }
    }
    for (const [id, g] of this.ghosts)
      if (want.get(id)?.kind !== g.kind) {
        g.g.dispose()
        this.ghosts.delete(id)
      }
    for (const [id, w] of want) {
      let g = this.ghosts.get(id)
      if (!g) {
        g = { kind: w.kind, g: makeGhost(w.kind) }
        this.ghosts.set(id, g)
        this.root.add(g.g.root)
        g.g.root.position.set(w.x, w.y, 0)
      }
      const r = g.g.root.position
      r.x += (w.x - r.x) * Math.min(1, dt * 22)
      r.y += (w.y - r.y) * Math.min(1, dt * 22)
      r.z = 0.05 + Math.sin(time * 5) * 0.05
      g.g.setOk(w.ok)
    }
  }

  private myPose(p: ClimberSnap): ActorPose {
    if (this.st !== 0) return { x: p.st === 0 ? this.me.x : p.x, y: p.st === 0 ? this.me.y : p.y, vx: 0, vy: 0, face: this.me.face, act: 'pie', st: this.st }
    const c = this.me
    return { x: c.x, y: c.y, vx: c.vx, vy: c.vy, face: c.face, act: c.act, st: 0 }
  }

  private remotePose(id: string, p: ClimberSnap, t: number): ActorPose {
    const list = this.remote.get(id) ?? []
    const at = t - DELAY
    let x = p.x
    let y = p.y
    for (let i = list.length - 1; i > 0; i--) {
      const a = list[i - 1]
      const b = list[i]
      if (at < a.at) continue
      // Un salto grande es una vuelta o un corte: no se interpola.
      const far = Math.hypot(b.x - a.x, b.y - a.y) > 3
      const k = far ? 1 : Math.min(1.35, (at - a.at) / Math.max(1, b.at - a.at))
      x = a.x + (b.x - a.x) * k
      y = a.y + (b.y - a.y) * k
      break
    }
    return { x, y, vx: p.vx, vy: p.vy, face: p.f, act: p.a, st: p.st }
  }

  /** Vapor, chispas y burbujas: salen solo cuando la trampa de verdad está activa. */
  private emit(dt: number): void {
    this.emitters += dt
    if (this.emitters < 0.045) return
    this.emitters = 0
    const fx = this.ctx.engine.fx
    const c = this.cell
    for (const v of this.views.values()) {
      if (v.mouth && v.pulse !== 'off') {
        const on = v.pulse === 'on'
        const dir = V2.set(v.mouth.dir, 0.05, 0).transformDirection(this.root.matrix).clone()
        this.toArea(V.copy(v.mouth.at).add(v.root.position))
        fx.smoke.burst(V, { count: on ? 5 : 1, color: '#f4f8ff', speed: on ? [c * 5, c * 9] : [c, c * 2], life: [0.28, 0.5], size: [c * 0.5, c * 0.9], dir, spread: 0.14, drag: 1.6, grow: 1.6, opacity: on ? 0.6 : 0.35 })
      } else if (v.pulse === 'on' && Math.random() < 0.6) {
        this.toArea(V.set(0.4 + Math.random() * 2.2, 0.5, LANE_Z + 0.2).add(v.root.position))
        fx.sparks.burst(V, { count: 5, color: '#8fefff', whiten: 0.7, speed: [c, c * 6], life: [0.12, 0.35], size: [0.004, 0.01], gravity: new Vector3(0, -1.2, 0) })
      }
    }
    if (this.tideNow > -0.6) {
      const th = THEMES[Math.max(0, this.themeAt)]
      this.toArea(V.set(Math.random() * W, this.tideNow - Math.random() * 0.4, -0.3))
      fx.sparks.burst(V, { count: th.hot ? 3 : 1, color: th.water[2], speed: [c * 0.5, c * 2], life: [0.4, 1], size: [0.004, 0.012], dir: V2.set(0, 1, 0).transformDirection(this.root.matrix).clone(), spread: 0.4 })
    }
  }

  // ───────────── Cámara ─────────────

  private setZoom(k: number, x: number, y: number, dt: number): void {
    const z = this.zoom
    const e = Math.min(1, dt * 4)
    z.k += (k - z.k) * e
    z.x += (x - z.x) * e
    z.y += (y - z.y) * e
    if (z.k < 1.004 && k === 1) z.k = 1
    if (z.k === 1) z.x = z.y = 0
    const w = this.ctx.engine.canvas.clientWidth
    const h = this.ctx.engine.canvas.clientHeight
    const cx = Math.max(0, Math.min(w - w / z.k, z.x))
    const cy = Math.max(0, Math.min(h - h / z.k, z.y))
    this.ctx.engine.setZoom(z.k, cx, cy)
    const v = this.free.video
    v.style.transformOrigin = '0 0'
    v.style.transform = z.k > 1.001 ? `scale(${z.k}) translate(${-cx}px, ${-cy}px)` : ''
  }

  /** Acompaña al personaje: imagen y mundo se agrandan juntos, así el hueco no se despega. */
  private follow(dt: number): void {
    const st = this.hud.state
    const on = st.closer && (st.phase === 'trepar' || st.phase === 'cuenta') && (this.st === 0 || this.st === 1)
    if (!on) return this.setZoom(1, 0, 0, dt)
    const e = this.ctx.engine
    const w = e.canvas.clientWidth
    const h = e.canvas.clientHeight
    const a = this.actors.get(this.ctx.playerId)
    this.toArea(V.set(a?.root.position.x ?? W / 2, (a?.root.position.y ?? 1) + 1, LANE_Z))
    // Posición en pantalla sin acercamiento.
    const z = this.zoom
    V.project(e.camera)
    const cz = z.k > 1.001 ? z.k : 1
    const ox = Math.max(0, Math.min(w - w / cz, z.x))
    const oy = Math.max(0, Math.min(h - h / cz, z.y))
    const sx = ox + (((V.x + 1) / 2) * w) / cz
    const sy = oy + (((1 - V.y) / 2) * h) / cz
    const k = 1.42
    this.setZoom(k, sx - w / k / 2, sy - (h / k) * 0.5, dt)
  }

  private updateHud(t: number): void {
    const s = this.snap
    if (!s) return
    const age = Math.max(0, t - this.lastSnapAt())
    const left = s.left < 0 ? -1 : Math.max(0, Math.ceil((s.left - age) / 1000))
    if (left !== this.lastBeep && left > 0) {
      if (s.phase === 'cuenta' || (s.phase === 'armar' && left <= 5)) {
        audio.play('beep')
        if (s.phase === 'cuenta') haptic('select')
      }
    }
    this.lastBeep = left
    const mine = s.players[this.ctx.playerId]
    const players = this.ctx.room().players
    const scores = s.ord
      .filter((id) => s.players[id])
      .map((id) => {
        const p = s.players[id]
        const info = players.find((o) => o.id === id)
        return { id, name: info?.name ?? '', color: info?.color ?? '#fff', pts: p.pts, st: p.st, me: id === this.ctx.playerId, ok: !!p.ok, h: Math.round(Math.min(1, Math.max(0, p.y / EXIT_Y)) * 50) / 50 }
      })
    const same = scores.length === this.hud.state.scores.length && scores.every((x, i) => JSON.stringify(x) === JSON.stringify(this.hud.state.scores[i]))
    this.hud.set({ left, st: this.st, back: this.st === 1 && mine ? Math.ceil(mine.back / 1000) : 0, ...(same ? {} : { scores }) })
  }

  private snapT = 0
  private snapRef: ClimbSnapshot | null = null
  private lastSnapAt(): number {
    if (this.snapRef !== this.snap) {
      this.snapRef = this.snap
      this.snapT = this.clock()
    }
    return this.snapT
  }

  get stats(): string {
    const i = this.ctx.engine.renderer.info.render
    return `${i.calls} dibujos  ${Math.round(i.triangles / 1000)} mil triángulos\ngiroscopio ${this.free.gyro() ? 'sí' : 'no'}`
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey)
    window.removeEventListener('keyup', this.onKey)
    this.match?.close()
    for (const v of this.views.values()) disposeTree(v.root)
    for (const a of this.actors.values()) a.dispose()
    for (const g of this.ghosts.values()) g.g.dispose()
    this.world?.dispose()
    if (this.room) disposeTree(this.room)
    this.frame.geometry.dispose()
    this.root.removeFromParent()
    this.free.video.style.transform = ''
    this.ctx.engine.setZoom(1, 0, 0)
    this.free.setReady(() => false)
  }
}
