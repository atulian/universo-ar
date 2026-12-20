// Laboratorio AR (cliente): escena, interpolación de instantáneas, entrada táctil,
// predicción local y efectos sincronizados con los eventos del servidor.

import { Group, Matrix4, Quaternion, Ray, Vector3, type Object3D } from 'three'
import type { GameEvent } from '../../../shared/protocol'
import type { Calibration, Quat, Vec3 } from '../../../shared/types'
import {
  LAB_OBJECTS,
  ORB_HIT_RADIUS,
  SHOT_COOLDOWN_MS,
  rayCylinder,
  raySphere,
  type LabAnim,
  type LabObjSnap,
  type LabSnapshot,
} from '../../../shared/lab'
import { getCharacter } from '../../../shared/characters'
import { Animator } from '../../engine/Animator'
import { audio } from '../../engine/audio'
import { haptic } from '../../engine/haptics'
import { fitHeight, robotModel } from '../../engine/assets'
import { HudStore, type ClientGame, type GameContext, type PointerInput } from '../types'
import {
  areaBounds,
  beacon,
  core,
  crate,
  holdRing,
  orb,
  phoneGhost,
  platform,
  tower,
  type Animated,
} from './models'

export type LabTool = 'move' | 'ping' | 'shoot'

export interface LabHud {
  tool: LabTool
  mode: string
  scores: Record<string, number>
  left: number
  countdown: number
  holding: string
  hint: string
}

interface ObjView {
  id: string
  group: Group
  view: Animated | null
  ring: Object3D | null
  x: number
  z: number
  r: number
  heldBy: string
  robot?: { animator: Animator; anim: LabAnim }
}

interface OrbView {
  id: number
  gold: boolean
  view: Animated
  pos: Vector3
  life: number
  seen: number
}

interface Remote {
  ghost: Animated
  avatar: Group | null
  animator: Animator | null
  characterId: string
  p: Vector3
  q: Quaternion
  tp: Vector3
  tq: Quaternion
  seen: number
  name: string
}

const INTERP_DELAY = 100
const ROBOT_HEIGHT = 0.12

const ANIM_CLIP: Record<LabAnim, string> = {
  idle: 'Idle',
  walk: 'Walking',
  run: 'Running',
  wave: 'Wave',
  jump: 'Jump',
  yes: 'Yes',
  dance: 'Dance',
}

export class LabGame implements ClientGame {
  readonly hud: HudStore<LabHud>
  private root = new Group()
  private objs = new Map<string, ObjView>()
  private orbs = new Map<number, OrbView>()
  private remotes = new Map<string, Remote>()
  private snaps: { t: number; s: LabSnapshot }[] = []
  private decor: Animated[] = []
  private bounds: Animated | null = null
  private dragging: { id: string; x: number; z: number; lastSent: number } | null = null
  private pointerDown: { x: number; y: number; t: number; moved: boolean } | null = null
  private lastShot = 0
  private firing: { x: number; y: number } | null = null
  private disposed = false
  private time = 0

  constructor(private ctx: GameContext) {
    const mode = ctx.room().modeId
    this.hud = new HudStore<LabHud>({
      tool: mode === 'orbs' ? 'shoot' : 'move',
      mode,
      scores: {},
      left: -1,
      countdown: 0,
      holding: '',
      hint: mode === 'orbs' ? 'Tocá los orbes para dispararles' : 'Arrastrá los objetos con el dedo',
    })
    ctx.engine.content.add(this.root)
    this.build()
    this.onCalibration(ctx.calibration())
  }

  // ───────────── Construcción ─────────────

  private build(): void {
    const plat = platform()
    this.root.add(plat.root)
    this.decor.push(plat)
    const makers: Record<string, () => Animated> = { core, crate, tower, beacon }
    for (const def of LAB_OBJECTS) {
      const group = new Group()
      group.position.set(def.start[0], 0, def.start[1])
      let view: Animated | null = null
      if (def.kind !== 'robot') {
        view = makers[def.kind]()
        group.add(view.root)
      }
      this.root.add(group)
      const ov: ObjView = { id: def.id, group, view, ring: null, x: def.start[0], z: def.start[1], r: 0, heldBy: '' }
      this.objs.set(def.id, ov)
      if (def.kind === 'robot') void this.loadRobot(ov)
    }
  }

  private async loadRobot(ov: ObjView): Promise<void> {
    try {
      const inst = await robotModel('#ff7a1a', '#43f0ff')
      if (this.disposed) return
      fitHeight(inst.scene, ROBOT_HEIGHT)
      ov.group.add(inst.scene)
      const animator = new Animator(inst.scene, inst.animations)
      animator.play('Idle', { fade: 0 })
      ov.robot = { animator, anim: 'idle' }
    } catch {
      /* sin modelo: el resto del laboratorio sigue funcionando */
    }
  }

  onCalibration(cal: Calibration): void {
    if (this.bounds) this.root.remove(this.bounds.root)
    this.bounds = areaBounds(cal.size[0], cal.size[1])
    this.root.add(this.bounds.root)
  }

  setTool(tool: LabTool): void {
    this.hud.set({
      tool,
      hint:
        tool === 'move'
          ? 'Arrastrá los objetos con el dedo'
          : tool === 'ping'
            ? 'Tocá la superficie para marcar un punto'
            : 'Tocá para disparar',
    })
    audio.play('tap')
    haptic('tap')
  }

  // ───────────── Red ─────────────

  onSnapshot(t: number, state: unknown): void {
    const s = state as LabSnapshot
    this.snaps.push({ t, s })
    while (this.snaps.length > 30) this.snaps.shift()
    this.hud.set({ scores: s.scores, left: s.left, countdown: s.cd })
  }

  onPoses(poses: Record<string, { p: Vec3; q: Quat }>): void {
    const room = this.ctx.room()
    const now = performance.now()
    for (const [id, pose] of Object.entries(poses)) {
      if (id === this.ctx.playerId) continue
      const player = room.players.find((p) => p.id === id)
      if (!player) continue
      let r = this.remotes.get(id)
      if (!r || r.characterId !== player.characterId || r.name !== player.name) {
        if (r) this.removeRemote(id)
        r = this.createRemote(id, player.name, player.characterId)
        r.p.fromArray(pose.p)
        r.q.fromArray(pose.q)
      }
      r.tp.fromArray(pose.p)
      r.tq.fromArray(pose.q)
      r.seen = now
    }
  }

  private createRemote(id: string, name: string, characterId: string): Remote {
    const ch = getCharacter(characterId)
    const ghost = phoneGhost(name, ch.accent)
    this.root.add(ghost.root)
    const r: Remote = {
      ghost,
      avatar: null,
      animator: null,
      characterId,
      p: new Vector3(),
      q: new Quaternion(),
      tp: new Vector3(),
      tq: new Quaternion(),
      seen: performance.now(),
      name,
    }
    this.remotes.set(id, r)
    void robotModel(ch.color, ch.accent).then((inst) => {
      if (this.disposed || this.remotes.get(id) !== r) return
      fitHeight(inst.scene, ROBOT_HEIGHT * 0.8)
      const g = new Group()
      g.add(inst.scene)
      r.avatar = g
      r.animator = new Animator(inst.scene, inst.animations)
      r.animator.play('Idle', { fade: 0 })
      this.root.add(g)
    })
    return r
  }

  private removeRemote(id: string): void {
    const r = this.remotes.get(id)
    if (!r) return
    this.root.remove(r.ghost.root)
    if (r.avatar) this.root.remove(r.avatar)
    this.remotes.delete(id)
  }

  onEvent(_t: number, ev: GameEvent): void {
    const fx = this.ctx.engine.fx
    const me = this.ctx.playerId
    const v = (a: unknown) => new Vector3().fromArray(a as number[])
    switch (ev.k) {
      case 'countdown':
        audio.play('beep')
        break
      case 'shot': {
        if (ev.by === me) break // ya se dibujó al disparar
        const o = v(ev.o)
        const p = v(ev.p)
        const from = o.clone().add(p.clone().sub(o).normalize().multiplyScalar(0.04))
        // Los impactos sobre objetos y orbes llegan en sus propios eventos.
        fx.beam(from, p, String(ev.color), () => {
          if (!ev.hit) fx.impact(p, String(ev.color))
        })
        audio.play('shoot', o)
        this.remoteAction(String(ev.by), 'Punch')
        break
      }
      case 'orb:hit': {
        const p = v(ev.p)
        const color = ev.gold ? '#ffcf3d' : '#43f0ff'
        fx.explosion(p, color, ev.gold ? 1.2 : 0.8)
        fx.floatText(p.clone().add(new Vector3(0, 0.03, 0)), `+${ev.points}`, String(ev.color), 0.032)
        audio.play(ev.gold ? 'gold' : 'hit', p)
        audio.play('explosion', p)
        this.removeOrb(Number(ev.id))
        if (ev.by === me) haptic(ev.gold ? 'heavy' : 'hit')
        else this.remoteAction(String(ev.by), 'ThumbsUp')
        break
      }
      case 'orb:spawn': {
        const p = v(ev.p)
        fx.spawn(p, ev.gold ? '#ffcf3d' : '#43f0ff')
        audio.play('spawn', p)
        break
      }
      case 'orb:expire': {
        const o = this.orbs.get(Number(ev.id))
        if (o) {
          fx.smoke.burst(o.pos, { count: 8, color: '#5a6080', speed: [0.01, 0.04], life: [0.4, 0.8], size: [0.02, 0.035], grow: 1 })
          this.removeOrb(o.id)
        }
        break
      }
      case 'impact': {
        const p = v(ev.p)
        fx.impact(p, String(ev.color))
        audio.play('hit', p)
        const obj = this.objs.get(String(ev.id))
        obj?.view?.react?.()
        if (ev.id === 'robot') audio.play('robot', p)
        if (ev.by === me) haptic('hit')
        break
      }
      case 'ping': {
        const p = new Vector3(Number(ev.x), 0, Number(ev.z))
        const pl = this.ctx.room().players.find((x) => x.id === ev.by)
        const color = pl ? getCharacter(pl.characterId).accent : '#ffd23f'
        fx.ping(p, color)
        audio.play('ping', p)
        if (ev.by === me) haptic('select')
        break
      }
      case 'grab': {
        const o = this.objs.get(String(ev.id))
        if (o) audio.play('grab', o.group.position)
        break
      }
      case 'release': {
        const o = this.objs.get(String(ev.id))
        if (o) audio.play('release', o.group.position)
        break
      }
      case 'end':
        audio.play('end')
        haptic('success')
        break
    }
  }

  private remoteAction(id: string, clip: string): void {
    const r = this.remotes.get(id)
    r?.animator?.play(clip, { once: true, then: 'Idle', fade: 0.12 })
  }

  private removeOrb(id: number): void {
    const o = this.orbs.get(id)
    if (!o) return
    this.root.remove(o.view.root)
    this.orbs.delete(id)
  }

  // ───────────── Entrada ─────────────

  onPointer(p: PointerInput): boolean {
    if (!this.ctx.hasPose()) return false
    const tool = this.hud.state.tool
    if (p.kind === 'down') {
      this.pointerDown = { x: p.x, y: p.y, t: performance.now(), moved: false }
      if (tool === 'shoot') {
        this.firing = { x: p.x, y: p.y }
        this.shoot(p.x, p.y)
        return true
      }
      if (tool === 'move') {
        const ray = this.ctx.engine.screenRay(p.x, p.y)
        const hit = this.pickObject(ray)
        if (hit) {
          const o = this.objs.get(hit)!
          if (o.heldBy && o.heldBy !== this.ctx.playerId) {
            audio.play('error')
            this.hud.set({ hint: 'Otro jugador lo está moviendo' })
            return true
          }
          this.dragging = { id: hit, x: o.x, z: o.z, lastSent: 0 }
          this.ctx.send({ k: 'grab', id: hit })
          this.hud.set({ holding: hit })
          haptic('select')
          audio.play('grab', o.group.position)
          return true
        }
      }
      return false
    }
    if (p.kind === 'move') {
      if (this.pointerDown && Math.hypot(p.x - this.pointerDown.x, p.y - this.pointerDown.y) > 8) this.pointerDown.moved = true
      if (this.firing) {
        this.firing = { x: p.x, y: p.y }
        return true
      }
      if (this.dragging) {
        const pt = this.ctx.engine.surfacePoint(p.x, p.y)
        if (pt) {
          const cal = this.ctx.calibration()
          const [hx, hz] = [cal.size[0] / 2, cal.size[1] / 2]
          this.dragging.x = Math.max(-hx, Math.min(hx, pt.x))
          this.dragging.z = Math.max(-hz, Math.min(hz, pt.z))
          const now = performance.now()
          if (now - this.dragging.lastSent > 33) {
            this.dragging.lastSent = now
            this.ctx.send({ k: 'drag', id: this.dragging.id, x: this.dragging.x, z: this.dragging.z })
          }
        }
        return true
      }
      return false
    }
    // up / cancel
    const down = this.pointerDown
    this.pointerDown = null
    const wasFiring = !!this.firing
    this.firing = null
    if (this.dragging) {
      this.ctx.send({ k: 'drag', id: this.dragging.id, x: this.dragging.x, z: this.dragging.z })
      this.ctx.send({ k: 'release', id: this.dragging.id })
      this.dragging = null
      this.hud.set({ holding: '' })
      return true
    }
    // Un toque corto sobre la superficie deja una señal (con Señal, o con Mover fuera de un objeto).
    if (p.kind === 'up' && !wasFiring && down && !down.moved && performance.now() - down.t < 450) {
      const pt = this.ctx.engine.surfacePoint(p.x, p.y)
      const cal = this.ctx.calibration()
      if (pt && Math.abs(pt.x) <= cal.size[0] / 2 + 0.05 && Math.abs(pt.z) <= cal.size[1] / 2 + 0.05) {
        this.ctx.send({ k: 'ping', x: pt.x, z: pt.z })
        return true
      }
    }
    return wasFiring
  }

  private pickObject(ray: Ray): string | null {
    let best: string | null = null
    let bestT = Infinity
    const o: Vec3 = [ray.origin.x, ray.origin.y, ray.origin.z]
    const d: Vec3 = [ray.direction.x, ray.direction.y, ray.direction.z]
    for (const def of LAB_OBJECTS) {
      const ov = this.objs.get(def.id)!
      // Radio un poco más grande para que sea fácil agarrar con el dedo.
      const t = rayCylinder(o, d, ov.x, ov.z, def.radius * 1.5, def.height * 1.1)
      if (t !== null && t < bestT) {
        bestT = t
        best = def.id
      }
    }
    return best
  }

  private shoot(x: number, y: number): void {
    const now = performance.now()
    if (now - this.lastShot < SHOT_COOLDOWN_MS + 10) return
    if (this.hud.state.countdown > 0) return
    this.lastShot = now
    const engine = this.ctx.engine
    const ray = engine.screenRay(x, y)
    const o: Vec3 = [ray.origin.x, ray.origin.y, ray.origin.z]
    const d: Vec3 = [ray.direction.x, ray.direction.y, ray.direction.z]
    this.ctx.send({ k: 'shoot', o, d })
    // Predicción local: el rayo se dibuja ya, sin esperar al servidor.
    let bestT = 4
    let hitSomething = false
    for (const orbV of this.orbs.values()) {
      const t = raySphere(o, d, [orbV.pos.x, orbV.pos.y, orbV.pos.z], ORB_HIT_RADIUS)
      if (t !== null && t < bestT) {
        bestT = t
        hitSomething = true
      }
    }
    for (const def of LAB_OBJECTS) {
      const ov = this.objs.get(def.id)!
      const t = rayCylinder(o, d, ov.x, ov.z, def.radius, def.height)
      if (t !== null && t < bestT) {
        bestT = t
        hitSomething = true
      }
    }
    if (!hitSomething && d[1] < -1e-3) bestT = Math.min(bestT, -o[1] / d[1])
    const end = ray.origin.clone().addScaledVector(ray.direction, bestT)
    // El rayo sale un poco por debajo del centro de la pantalla (como un arma en mano).
    const camQ = new Quaternion()
    engine.camera.matrixWorld.decompose(new Vector3(), camQ, new Vector3())
    const areaInv = new Matrix4().copy(engine.area.matrixWorld).invert()
    const down = new Vector3(0, -1, 0).applyQuaternion(camQ).transformDirection(areaInv)
    const start = ray.origin.clone().addScaledVector(ray.direction, 0.06).addScaledVector(down, 0.025)
    const me = this.ctx.room().players.find((p) => p.id === this.ctx.playerId)
    const color = me ? getCharacter(me.characterId).accent : '#ffffff'
    engine.fx.beam(start, end, color, () => {
      if (!hitSomething) engine.fx.impact(end, color)
    })
    audio.play('shoot')
    haptic('tap')
  }

  // ───────────── Cuadro a cuadro ─────────────

  update(dt: number, time: number): void {
    this.time = time
    for (const d of this.decor) d.update(time, dt)
    this.bounds?.update(time, dt)
    if (this.firing && this.hud.state.tool === 'shoot') this.shoot(this.firing.x, this.firing.y)
    this.applySnapshots()
    for (const o of this.objs.values()) {
      o.view?.update(time, dt)
      o.robot?.animator.update(dt)
    }
    for (const orbV of this.orbs.values()) {
      orbV.view.update(time, dt)
      orbV.view.root.position.copy(orbV.pos)
      const s = Math.min(1, orbV.life * 4) // se achica en su último cuarto de vida
      orbV.view.root.scale.setScalar(0.4 + 0.6 * s)
    }
    this.updateRemotes(dt, time)
  }

  private applySnapshots(): void {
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
    const room = this.ctx.room()
    for (const sb of b.s.o) {
      const sa = a.s.o.find((x) => x.i === sb.i) ?? sb
      const ov = this.objs.get(sb.i)
      if (!ov) continue
      this.applyObject(ov, sa, sb, k, room.players)
    }
    // Orbes: altas, bajas y posiciones.
    const present = new Set<number>()
    for (const ob of b.s.orbs) {
      present.add(ob.i)
      const oa = a.s.orbs.find((x) => x.i === ob.i) ?? ob
      let v = this.orbs.get(ob.i)
      if (!v) {
        const view = orb(ob.g === 1)
        this.root.add(view.root)
        v = { id: ob.i, gold: ob.g === 1, view, pos: new Vector3(ob.x, ob.y, ob.z), life: ob.l, seen: 0 }
        this.orbs.set(ob.i, v)
      }
      v.pos.set(lerp(oa.x, ob.x, k), lerp(oa.y, ob.y, k), lerp(oa.z, ob.z, k))
      v.life = lerp(oa.l, ob.l, k)
    }
    for (const id of [...this.orbs.keys()]) if (!present.has(id) && !a.s.orbs.some((x) => x.i === id)) this.removeOrb(id)
  }

  private applyObject(ov: ObjView, sa: LabObjSnap, sb: LabObjSnap, k: number, players: { id: string; characterId: string }[]): void {
    let x = lerp(sa.x, sb.x, k)
    let z = lerp(sa.z, sb.z, k)
    const mine = this.dragging?.id === ov.id
    if (mine && this.dragging) {
      // Predicción: el objeto que arrastro sigue al dedo sin esperar al servidor.
      const def = LAB_OBJECTS.find((d) => d.id === ov.id)!
      const step = def.speed * (1 / 60) * 1.5
      const dx = this.dragging.x - ov.x
      const dz = this.dragging.z - ov.z
      const dist = Math.hypot(dx, dz)
      x = dist > step ? ov.x + (dx / dist) * step : this.dragging.x
      z = dist > step ? ov.z + (dz / dist) * step : this.dragging.z
      if (def.kind === 'robot') {
        x = lerp(ov.x, lerp(sa.x, sb.x, k), 0.5)
        z = lerp(ov.z, lerp(sa.z, sb.z, k), 0.5)
      }
    }
    const moving = Math.hypot(x - ov.x, z - ov.z)
    ov.x = x
    ov.z = z
    ov.r = lerpAngle(sa.r, sb.r, k)
    ov.group.position.set(x, 0, z)
    ov.group.rotation.y = ov.r
    // Inclinación leve al moverse (sensación de inercia) para objetos que no son el robot.
    if (!ov.robot && ov.view) {
      ov.view.root.position.y = ov.heldBy ? 0.012 : 0
      ov.view.root.rotation.z = lerp(ov.view.root.rotation.z, Math.min(0.25, moving * 25), 0.2)
    }
    if (ov.robot) {
      const anim = sb.a ?? 'idle'
      if (anim !== ov.robot.anim) {
        const once = anim === 'jump' || anim === 'wave' || anim === 'yes'
        ov.robot.animator.play(ANIM_CLIP[anim], { fade: 0.2, once, then: 'Idle' })
        ov.robot.anim = anim
        if (once || anim === 'dance') audio.play('robot', ov.group.position)
      }
    }
    if (sb.h !== ov.heldBy) {
      ov.heldBy = sb.h
      if (ov.ring) {
        ov.group.remove(ov.ring)
        ov.ring = null
      }
      if (sb.h) {
        const pl = players.find((p) => p.id === sb.h)
        ov.ring = holdRing(pl ? getCharacter(pl.characterId).accent : '#ffffff')
        ov.group.add(ov.ring)
      }
    }
    if (ov.ring) ov.ring.rotation.z = this.time * 2
  }

  private updateRemotes(dt: number, time: number): void {
    const now = performance.now()
    const cal = this.ctx.calibration()
    const [hx, hz] = [cal.size[0] / 2, cal.size[1] / 2]
    const alpha = 1 - Math.exp(-dt * 12)
    for (const [id, r] of this.remotes) {
      if (now - r.seen > 4000 || !this.ctx.room().players.some((p) => p.id === id && p.connected)) {
        this.removeRemote(id)
        continue
      }
      r.p.lerp(r.tp, alpha)
      r.q.slerp(r.tq, alpha)
      r.ghost.root.position.copy(r.p)
      r.ghost.root.quaternion.copy(r.q)
      r.ghost.update(time, dt)
      // Avatar del jugador parado en el borde del área más cercano a su teléfono.
      if (r.avatar) {
        const ex = Math.max(-hx + 0.04, Math.min(hx - 0.04, r.p.x))
        const ez = Math.max(-hz + 0.04, Math.min(hz - 0.04, r.p.z))
        const onEdgeX = Math.abs(r.p.x) / hx > Math.abs(r.p.z) / hz
        const target = onEdgeX ? new Vector3(Math.sign(r.p.x) * (hx - 0.04), 0, ez) : new Vector3(ex, 0, Math.sign(r.p.z) * (hz - 0.04))
        r.avatar.position.lerp(target, alpha * 0.5)
        r.avatar.rotation.y = Math.atan2(-r.avatar.position.x, -r.avatar.position.z)
        r.animator?.update(dt)
      }
    }
  }

  /** Puntajes ordenados para el HUD. */
  get myScore(): number {
    return this.hud.state.scores[this.ctx.playerId] ?? 0
  }

  dispose(): void {
    this.disposed = true
    this.ctx.engine.content.remove(this.root)
    this.root.traverse((o) => {
      const m = o as unknown as { geometry?: { dispose(): void } }
      m.geometry?.dispose()
    })
  }
}

function lerp(a: number, b: number, k: number): number {
  return a + (b - a) * k
}

function lerpAngle(a: number, b: number, k: number): number {
  let d = b - a
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return a + d * k
}
