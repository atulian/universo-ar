// Portada: una casa de juguete abierta de frente. Cada cuarto es un juego que ya está pasando:
// arriba trepan adentro de la pared, en el medio se pintan y abajo los zombies toman la mesa.

import { useEffect, useRef, type ReactElement, type RefObject } from 'react'
import {
  BoxGeometry,
  CanvasTexture,
  CircleGeometry,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Shape,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
  type Material,
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import type { Climber, Piece } from '../../shared/climb'
import { Animator } from '../engine/Animator'
import { fitHeight, humanModel, instantiate, loadGLTF } from '../engine/assets'
import { Engine } from '../engine/Engine'
import { setAdditive } from '../engine/fx/blending'
import { glowTexture } from '../engine/fx/textures'
import { detectProfile } from '../engine/quality'
import { getState } from '../state/store'
import { Actor } from '../games/climb/actor'
import { Kit } from '../games/climb/kit'
import { makePiece, type PieceView } from '../games/climb/pieces'
import { buildPistola, markerMats } from '../games/paintball/markers'
import { splatSprite } from '../games/paintball/paint'
import { findArms, reach, type Arms } from '../games/zombies/survivor'

/** De abajo hacia arriba. */
export const FLOORS = ['zombie-table-defense', 'paintball', 'wall-climbers'] as const

const W = 5.6
const H = 2.4
const BACK = -1.35
const FRONT = 1.1
const TOP = H * 3
/** Alto total, con techo. */
const ROOF = 1.75

const box = (w: number, h: number, d: number, r = 0.04) => new RoundedBoxGeometry(w, h, d, 1, r)
const plain = (w: number, h: number, d: number) => new BoxGeometry(w, h, d)
const rod = (r: number, l: number, s = 10) => new CylinderGeometry(r, r, l, s)

type Tick = (time: number, dt: number) => void

function rng(seed: number): () => number {
  let s = seed
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646
}

function shell(root: Group): void {
  const k = new Kit()
  const out = '#f4f6ff'
  const depth = FRONT - BACK
  const mid = (FRONT + BACK) / 2
  for (const s of [-1, 1]) k.add('matte', box(0.18, TOP + 0.1, depth + 0.1), out, s * (W / 2 + 0.09), TOP / 2, mid)
  for (let i = 0; i <= 3; i++) k.add('matte', box(W + 0.5, 0.17, depth + 0.28, 0.05), i ? out : '#c9d1f5', 0, i * H - 0.085, mid + 0.05)
  // Pisos: tablas en los de abajo, cemento arriba.
  const r = rng(5)
  for (let x = 0; x < 14; x++) {
    const wood = ['#c98548', '#d3925a', '#bd7a40', '#cc8a50'][Math.floor(r() * 4)]
    k.add('matte', plain(W / 14 - 0.012, 0.03, depth), wood, -W / 2 + (x + 0.5) * (W / 14), 0.015, mid)
    k.add('matte', plain(W / 14 - 0.012, 0.03, depth), ['#7d6bd6', '#8876df'][x % 2], -W / 2 + (x + 0.5) * (W / 14), H + 0.015, mid)
  }
  k.add('matte', plain(W, 0.03, depth), '#17898a', 0, H * 2 + 0.015, mid)
  // Paredes del fondo de los dos cuartos de abajo y zócalos.
  k.add('matte', plain(W, H - 0.17, 0.08), '#ffae1f', 0, H / 2 - 0.085, BACK)
  k.add('matte', plain(W, 0.62, 0.05), '#f08a12', 0, 0.31, BACK + 0.06)
  k.add('matte', plain(W, 0.05, 0.08), '#fff3d6', 0, 0.64, BACK + 0.07)
  k.add('matte', plain(W, H - 0.17, 0.08), '#f3efff', 0, H + H / 2 - 0.085, BACK)
  k.add('matte', plain(W, 0.12, 0.06), '#cfc6f5', 0, H + 0.09, BACK + 0.06)
  // Techo a dos aguas.
  const a = Math.atan2(ROOF - 0.15, W / 2 + 0.45)
  const len = Math.hypot(ROOF - 0.15, W / 2 + 0.45) + 0.12
  for (const s of [-1, 1]) {
    const cx = (s * (W / 2 + 0.45)) / 2
    k.add('matte', box(len, 0.16, depth + 0.7, 0.05), '#e8326f', cx, TOP + ROOF / 2 + 0.02, mid + 0.08, 0, 0, -s * a)
    // Hileras de tejas redondeadas.
    for (let j = 0; j < 7; j++) {
      const t = (j + 0.5) / 7
      const x = s * (W / 2 + 0.45) * (1 - t)
      const y = TOP + 0.18 + (ROOF - 0.15) * t
      for (let z = 0; z < 7; z++)
        k.add('matte', box(len / 7 + 0.1, 0.08, (depth + 0.62) / 7 - 0.025, 0.035), ['#ff4f8b', '#ff6199', '#f7437f'][(j + z * 2) % 3], x, y, BACK - 0.2 + ((z + 0.5) * (depth + 0.62)) / 7, 0, 0, -s * (a + 0.07))
    }
  }
  k.add('matte', box(0.34, 0.16, depth + 0.76, 0.06), '#ffd7e5', 0, TOP + ROOF + 0.06, mid + 0.08)
  const tri = new Shape()
  tri.moveTo(-W / 2, 0)
  tri.lineTo(W / 2, 0)
  tri.lineTo(0, ROOF - 0.2)
  k.add('matte', new ExtrudeGeometry(tri, { depth: 0.1, bevelEnabled: false }), out, 0, TOP, FRONT - 0.12)
  k.add('matte', new TorusGeometry(0.36, 0.07, 10, 28), '#ff4f8b', 0, TOP + 0.68, FRONT + 0.02)
  k.add('matte', plain(0.68, 0.05, 0.05), '#ff4f8b', 0, TOP + 0.68, FRONT + 0.02).add('matte', plain(0.05, 0.68, 0.05), '#ff4f8b', 0, TOP + 0.68, FRONT + 0.02)
  // Chimenea.
  k.add('matte', box(0.5, 1.3, 0.5, 0.03), '#d9563a', 1.75, TOP + 1.15, -0.5).add('matte', box(0.64, 0.14, 0.64), out, 1.75, TOP + 1.84, -0.5)
  k.build(root)
  const pane = new Mesh(new CircleGeometry(0.35, 28), new MeshStandardMaterial({ color: '#ffe89a', emissive: '#ffc93b', emissiveIntensity: 0.7, roughness: 0.3 }))
  pane.position.set(0, TOP + 0.68, FRONT)
  root.add(pane)
}

function garden(root: Group): void {
  const k = new Kit()
  k.add('matte', new CylinderGeometry(5.1, 5.3, 0.3, 48), '#2fae5b', 0, -0.33, 0.2)
  k.add('matte', new CylinderGeometry(5.3, 4.2, 0.7, 48), '#8a5638', 0, -0.83, 0.2)
  const r = rng(21)
  const bush = (x: number, z: number, s: number) => {
    for (let i = 0; i < 4; i++) k.add('matte', new DodecahedronGeometry(s * (0.7 + r() * 0.4), 1), ['#259a4e', '#35c26b', '#2aa85a'][i % 3], x + (r() - 0.5) * s * 1.6, -0.18 + s * 0.45, z + (r() - 0.5) * s)
  }
  bush(-3.6, 0.6, 0.42)
  bush(3.65, 0.3, 0.5)
  bush(-4, -0.5, 0.55)
  for (const [x, z, s] of [
    [-3.9, -1.2, 1],
    [4.1, -1.1, 1.25],
  ]) {
    k.add('matte', rod(0.1 * s, 1.2 * s), '#8a5638', x, 0.4 * s, z)
    k.add('matte', new DodecahedronGeometry(0.72 * s, 1), '#35c26b', x, 1.5 * s, z).add('matte', new DodecahedronGeometry(0.52 * s, 1), '#4bd680', x + 0.25 * s, 2.05 * s, z)
  }
  // Buzón.
  k.add('matte', rod(0.04, 0.7), '#f4f6ff', 3.35, 0.15, 1.5).add('matte', box(0.34, 0.24, 0.5, 0.08), '#ffe14d', 3.35, 0.58, 1.5)
  for (let i = 0; i < 4; i++) k.add('matte', new CylinderGeometry(0.3, 0.32, 0.05, 14), '#d8def8', -1.4 + i * 0.12, -0.17, 1.7 + i * 0.62)
  k.build(root)
}

/** Arriba: el hueco en la pared y dos robots trepando con los movimientos del juego. */
function climbRoom(root: Group, ticks: Tick[]): void {
  const y0 = H * 2
  const S = 0.44
  const [hx0, hx1, hy0, hy1] = [-2.35, 2.35, 0.14, 2.02]
  const k = new Kit()
  const wall = '#22c4bd'
  k.add('matte', plain(W, hy0, 0.08), wall, 0, y0 + hy0 / 2, BACK)
  k.add('matte', plain(W, H - 0.17 - hy1, 0.08), wall, 0, y0 + (H - 0.17 + hy1) / 2, BACK)
  for (const s of [-1, 1]) k.add('matte', plain(W / 2 - hx1, H - 0.17, 0.08), wall, s * (W / 2 + hx1) * 0.5, y0 + H / 2 - 0.085, BACK)
  const r = rng(9)
  const brick = ['#d9563a', '#c94a31', '#e2674a', '#b8432c']
  // Fondo del hueco y ladrillos.
  k.add('matte', plain(hx1 - hx0 + 0.4, hy1 - hy0 + 0.3, 0.05), '#5a2418', 0, y0 + (hy0 + hy1) / 2, BACK - 0.86)
  for (let j = 0; j < 12; j++)
    for (let i = 0; i < 14; i++)
      if (r() > 0.05) k.add('matte', plain(0.325, 0.145, 0.08 + r() * 0.03), brick[Math.floor(r() * 4)], hx0 - 0.05 + i * 0.35 + (j % 2) * 0.17, y0 + hy0 + 0.02 + j * 0.165, BACK - 0.81)
  k.add('matte', plain(hx1 - hx0 + 0.3, 0.06, 0.85), '#8d8697', 0, y0 + hy0 - 0.03, BACK - 0.42)
  k.add('matte', plain(hx1 - hx0 + 0.3, 0.06, 0.85), '#5b2a1f', 0, y0 + hy1 + 0.05, BACK - 0.42)
  // Borde roto.
  const edge = (x: number, y: number, rot: number) => k.add('matte', box(0.3 + r() * 0.08, 0.15, 0.24, 0.03), brick[Math.floor(r() * 4)], x + (r() - 0.5) * 0.08, y + (r() - 0.5) * 0.05, BACK + 0.02 + (r() - 0.5) * 0.08, (r() - 0.5) * 0.3, (r() - 0.5) * 0.3, rot + (r() - 0.5) * 0.3)
  for (let x = hx0; x <= hx1; x += 0.33) {
    edge(x, y0 + hy0, 0)
    edge(x, y0 + hy1, 0)
  }
  for (let y = hy0; y <= hy1; y += 0.17) {
    edge(hx0, y0 + y, 0)
    edge(hx1, y0 + y, 0)
  }
  // Escombros y una planta en el piso del cuarto.
  for (let i = 0; i < 12; i++) k.add('matte', box(0.12 + r() * 0.1, 0.09, 0.1, 0.02), brick[i % 4], (r() - 0.5) * 4.6, y0 + 0.07, BACK + 0.35 + r() * 0.7, r(), r() * 3, r() * 0.4)
  k.add('matte', new CylinderGeometry(0.17, 0.12, 0.3, 14), '#ffe14d', 2.5, y0 + 0.18, 0.3)
  for (let i = 0; i < 6; i++) k.add('matte', new ConeGeometry(0.07, 0.62, 5), '#35c26b', 2.5 + Math.cos(i) * 0.1, y0 + 0.6, 0.3 + Math.sin(i) * 0.1, Math.sin(i) * 0.4, 0, -Math.cos(i) * 0.4)
  k.build(root)

  const g = new Group()
  g.position.set(hx0, y0 + hy0, BACK)
  g.scale.setScalar(S)
  root.add(g)
  const pieces: PieceView[] = (
    [
      ['viga', 1.4, 0.5],
      ['tabla', 4.6, 1.3],
      ['viga', 6.6, 1.9],
      ['sierra', 3.8, -0.1],
      ['cable', 7.2, 0.7],
    ] as const
  ).map(([kind, x, y], id) => {
    const v = makePiece({ id, kind, x, y } as unknown as Piece)
    g.add(v.root)
    return v
  })
  // Recorrido cerrado: [x, y] de cada apoyo; entre alturas distintas se salta.
  const stops: [number, number, boolean?][] = [
    [0.6, 0],
    [1.8, 1.12],
    [4, 1.12],
    [4.9, 1.92],
    [6.2, 1.92],
    [7, 2.52],
    [9.1, 2.52],
    [10.1, 0],
    [7.3, 0],
    [3.3, 0, true],
    [0.6, 0],
  ]
  const legs = stops.slice(1).map((b, i) => {
    const a = stops[i]
    const jump = a[1] !== b[1] || !!b[2]
    return { a, b, jump, t: jump ? 0.62 : Math.max(0.25, Math.abs(b[0] - a[0]) / 4.6) }
  })
  const loop = legs.reduce((s, l) => s + l.t + 0.12, 0)
  const pose = (t: number) => {
    let u = ((t % loop) + loop) % loop
    for (const l of legs) {
      if (u < l.t) {
        const f = u / l.t
        const dx = (l.b[0] - l.a[0]) / l.t
        const up = l.jump ? 1.1 * 4 * f * (1 - f) : 0
        return { x: l.a[0] + (l.b[0] - l.a[0]) * f, y: l.a[1] + (l.b[1] - l.a[1]) * f + up, vx: dx, vy: l.jump ? 7 * (0.5 - f) : 0, act: (l.jump ? 'aire' : 'pie') as Climber['act'] }
      }
      u -= l.t
      if (u < 0.12) return { x: l.b[0], y: l.b[1], vx: 0, vy: 0, act: 'pie' as Climber['act'] }
      u -= 0.12
    }
    return { x: 0.6, y: 0, vx: 0, vy: 0, act: 'pie' as Climber['act'] }
  }
  const crew = [new Actor('nova', '', '#ff4f8b', false, 0.1), new Actor('jade', '', '#ffe14d', false, -0.15)]
  crew.forEach((c) => g.add(c.root))
  const face: (1 | -1)[] = [1, 1]
  ticks.push((time, dt) => {
    for (const p of pieces) p.update(time * 1000, undefined, dt)
    crew.forEach((c, i) => {
      const p = pose(time + i * loop * 0.46)
      if (Math.abs(p.vx) > 0.2) face[i] = p.vx > 0 ? 1 : -1
      c.update({ ...p, face: face[i], st: 0 }, dt, time)
      const tag = c.root.children.find((o) => o.type === 'Sprite')
      if (tag) tag.visible = false
    })
  })
}

interface Person {
  root: Group
  anim: Animator | null
  arms: Arms | null
}

function person(parent: Group, id: string, color: string, height: number): Person {
  const p: Person = { root: new Group(), anim: null, arms: null }
  parent.add(p.root)
  void humanModel(id, color)
    .then((inst) => {
      fitHeight(inst.scene, height)
      p.root.add(inst.scene)
      p.anim = new Animator(inst.scene, inst.animations)
      p.anim.play('Idle', { fade: 0 })
      p.anim.update(0.01)
      p.arms = findArms(p.root)
    })
    .catch(() => undefined)
  return p
}

/** En el medio: duelo de pintura. Cada bolita que sale deja una mancha donde pega. */
function paintRoom(root: Group, ticks: Tick[], still: boolean): void {
  const y0 = H
  const k = new Kit()
  // Sillón, alfombra, lámpara, cuadro, mesita.
  const sofa = '#ff7a3c'
  k.add('matte', box(1.7, 0.32, 0.7, 0.1), sofa, 0, y0 + 0.3, -0.72).add('matte', box(1.7, 0.6, 0.24, 0.1), '#f26a2c', 0, y0 + 0.58, -1.02)
  for (const s of [-1, 1]) k.add('matte', box(0.24, 0.5, 0.74, 0.09), '#f26a2c', s * 0.86, y0 + 0.36, -0.72).add('matte', box(0.62, 0.14, 0.5, 0.06), '#ff935f', s * 0.36, y0 + 0.5, -0.66)
  k.add('matte', new CylinderGeometry(1.25, 1.25, 0.025, 40), '#ffe14d', 0, y0 + 0.042, 0.25).add('matte', new CylinderGeometry(0.95, 0.95, 0.03, 40), '#ff4f8b', 0, y0 + 0.045, 0.25)
  k.add('metal', rod(0.025, 1.5), '#30365f', -1.3, y0 + 0.78, -1.05).add('matte', new CylinderGeometry(0.16, 0.27, 0.3, 18), '#ffe14d', -1.3, y0 + 1.6, -1.05).add('metal', new CylinderGeometry(0.17, 0.19, 0.04, 16), '#30365f', -1.3, y0 + 0.05, -1.05)
  k.add('matte', box(0.95, 0.66, 0.06, 0.02), '#2438c9', 0.2, y0 + 1.5, BACK + 0.08).add('matte', plain(0.8, 0.52, 0.07), '#9fe8ff', 0.2, y0 + 1.5, BACK + 0.085)
  k.add('matte', new ConeGeometry(0.22, 0.3, 4), '#35c26b', 0.05, y0 + 1.42, BACK + 0.09, 0, Math.PI / 4).add('matte', new ConeGeometry(0.16, 0.22, 4), '#2aa85a', 0.38, y0 + 1.38, BACK + 0.09, 0, Math.PI / 4)
  k.build(root)

  const colors = ['#ff2d87', '#18b8f0']
  const mats = new Map<string, MeshBasicMaterial>()
  const splatMat = (c: string, v: number) => {
    const key = `${c}${v}`
    let m = mats.get(key)
    if (!m) {
      const t = new CanvasTexture(splatSprite(c, v))
      t.colorSpace = SRGBColorSpace
      m = new MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, side: DoubleSide })
      mats.set(key, m)
    }
    return m
  }
  const plane = new PlaneGeometry(1, 1)
  const splats: { mesh: Mesh; size: number; t: number }[] = []
  let next = 0
  const splat = (at: Vector3, side: 0 | 1 | -1, color: string, seed: number, size: number) => {
    let s = splats[next]
    if (!s) {
      s = { mesh: new Mesh(plane, splatMat(color, 0)), size, t: 0 }
      root.add(s.mesh)
      splats.push(s)
    }
    s.mesh.material = splatMat(color, seed % 4)
    s.mesh.position.copy(at)
    s.mesh.rotation.set(0, side ? (-side * Math.PI) / 2 : 0, 0)
    s.mesh.renderOrder = 2 + next
    s.size = size
    s.t = 0
    next = (next + 1) % 22
  }
  const r = rng(77)
  const wallAt = (x: number) => new Vector3(Math.max(-2.6, Math.min(2.6, x)), y0 + 0.5 + r() * 1.45, BACK + 0.05 + r() * 0.01)
  for (let i = 0; i < 13; i++) splat(wallAt((r() - 0.5) * 5.2), 0, colors[i % 2], i, 0.55 + r() * 0.5)
  for (const s of [-1, 1] as const) for (let i = 0; i < 2; i++) splat(new Vector3(s * (W / 2 - 0.012), y0 + 0.7 + r() * 1, -0.6 + r() * 1), s, colors[s > 0 ? 0 : 1], i + 1, 0.7)

  const people = [person(root, 'nova', colors[0], 1.42), person(root, 'volt', colors[1], 1.42)]
  const guns = colors.map((c) => {
    const holder = new Group()
    const m = buildPistola(markerMats(c))
    m.hand.visible = false
    m.root.rotation.y = Math.PI
    m.root.scale.setScalar(3.3)
    holder.add(m.root)
    holder.traverse((o) => (o.castShadow = true))
    root.add(holder)
    return holder
  })
  const balls = colors.map((c) => new Mesh(new SphereGeometry(0.055, 12, 10), new MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.5, roughness: 0.2 })))
  balls.forEach((b) => ((b.visible = false), root.add(b)))
  const state = [0, 1].map((i) => ({ x: i ? 1.55 : -1.55, goal: i ? 1.55 : -1.55, wait: i * 0.6 + 0.4, shot: -1, kick: 0, from: new Vector3(), to: new Vector3(), n: i }))
  const aim = new Vector3()
  const hand = new Vector3()
  const pole = new Vector3()
  ticks.push((_time, dt) => {
    state.forEach((s, i) => {
      const p = people[i]
      const side = i ? 1 : -1
      const foe = state[1 - i]
      const dx = s.goal - s.x
      const running = Math.abs(dx) > 0.03 && !still
      if (running) s.x += Math.sign(dx) * Math.min(Math.abs(dx), dt * 1.7)
      p.root.position.set(s.x, y0 + 0.03, i ? 0.42 : 0.3)
      const look = running ? (Math.sign(dx) * Math.PI) / 2 : (-side * Math.PI) / 2.6
      let d = look - p.root.rotation.y
      d = Math.atan2(Math.sin(d), Math.cos(d))
      p.root.rotation.y += d * Math.min(1, dt * 10)
      p.anim?.play(running ? 'Run' : 'Idle', { fade: 0.18 })
      p.anim?.update(dt)
      s.kick = Math.max(0, s.kick - dt * 5)
      s.wait -= dt
      if (s.wait <= 0 && s.shot < 0 && !still) {
        s.n++
        s.from.copy(guns[i].position)
        s.to.copy(wallAt(foe.x + (r() - 0.5) * 1.6))
        s.shot = 0
        s.kick = 1
        s.wait = 0.75 + r() * 0.8
        if (s.n % 3 === 0) s.goal = side * (0.95 + r() * 1.35)
      }
      if (s.shot >= 0) {
        s.shot += dt / 0.34
        const b = balls[i]
        b.visible = s.shot < 1
        b.position.lerpVectors(s.from, s.to, Math.min(1, s.shot))
        b.position.y += Math.sin(Math.min(1, s.shot) * Math.PI) * 0.12
        if (s.shot >= 1) {
          s.shot = -1
          splat(s.to, 0, colors[i], s.n, 0.55 + r() * 0.5)
        }
      }
      // La marcadora adelante del pecho, apuntando a la otra persona.
      aim.set(foe.x, y0 + 0.95, 0.1)
      hand.set(s.x - side * (0.36 - s.kick * 0.06), y0 + 0.98 + s.kick * 0.03, (i ? 0.42 : 0.3) + 0.12)
      guns[i].position.copy(hand)
      guns[i].lookAt(root.localToWorld(aim.clone()))
      if (p.arms) {
        p.root.updateMatrixWorld(true)
        root.localToWorld(pole.set(s.x, y0 + 0.3, 0.9))
        const grip = root.localToWorld(hand.clone().add(new Vector3(side * 0.08, -0.12, 0)))
        reach(p.arms.r, grip, pole)
        reach(p.arms.l, grip.add(new Vector3(-side * 0.1, 0.02, -0.03)), pole)
      }
    })
    for (const s of splats) {
      s.t = Math.min(1, s.t + dt * 5)
      s.mesh.scale.setScalar(s.size * (1 - (1 - s.t) ** 3) * (1 + Math.sin(s.t * Math.PI) * 0.2))
    }
  })
}

/** Abajo: la mesa del comedor hecha ciudad, con zombies yendo al centro. */
function zombieRoom(root: Group, ticks: Tick[], low: boolean): void {
  const k = new Kit()
  const top = 0.86
  k.add('matte', box(3.9, 0.1, 1.45, 0.04), '#a9623a', 0, top - 0.05, 0.1)
  for (const x of [-1.75, 1.75]) for (const z of [-0.45, 0.65]) k.add('matte', box(0.13, 0.78, 0.13, 0.03), '#8a4b2a', x, 0.39, z)
  // Sillas en las puntas.
  for (const s of [-1, 1]) {
    k.add('matte', box(0.5, 0.07, 0.5), '#2438c9', s * 2.35, 0.48, 0.1).add('matte', box(0.07, 0.75, 0.48), '#2438c9', s * 2.6, 0.88, 0.1)
    for (const x of [-0.2, 0.2]) for (const z of [-0.2, 0.2]) k.add('matte', plain(0.06, 0.46, 0.06), '#1b2ba6', s * 2.35 + x, 0.25, 0.1 + z)
  }
  // Asfalto, veredas y edificios.
  k.add('matte', box(3.6, 0.03, 1.25, 0.01), '#4a4f6e', 0, top + 0.012, 0.1)
  for (let i = 0; i < 9; i++) if (i !== 4) k.add('matte', plain(0.16, 0.006, 0.025), '#ffe14d', -1.6 + i * 0.4, top + 0.031, 0.2)
  const r = rng(31)
  const tall = ['#8f98c9', '#c7765a', '#d8b48a', '#6f7fc0', '#b0596b']
  for (let i = 0; i < 9; i++) {
    const x = -1.6 + i * 0.4
    if (Math.abs(x) < 0.3) continue
    const h = 0.28 + r() * 0.42
    const c = tall[Math.floor(r() * tall.length)]
    k.add('matte', box(0.32, h, 0.26, 0.012), c, x, top + 0.02 + h / 2, -0.32).add('matte', plain(0.35, 0.03, 0.29), '#4d5480', x, top + h + 0.03, -0.32)
    for (let wy = 0; wy < Math.floor(h / 0.12); wy++) for (let wx = 0; wx < 3; wx++) k.add('matte', plain(0.055, 0.06, 0.02), r() > 0.45 ? '#ffe89a' : '#39406b', x - 0.095 + wx * 0.095, top + 0.09 + wy * 0.12, -0.188)
  }
  for (let i = 0; i < 6; i++) k.add('matte', box(0.15, 0.08, 0.05, 0.01), i % 2 ? '#ff7a1a' : '#f4f6ff', -0.55 + i * 0.22, top + 0.06, 0.6, 0, (r() - 0.5) * 0.4)
  // Lámpara colgante y estante.
  k.add('metal', rod(0.012, 0.55, 6), '#30365f', 0, H - 0.45, 0).add('matte', new CylinderGeometry(0.1, 0.36, 0.24, 24, 1, true), '#35c26b', 0, H - 0.78, 0).add('matte', new CylinderGeometry(0.09, 0.35, 0.235, 24), '#fff3b0', 0, H - 0.785, 0)
  k.add('matte', plain(1.1, 0.05, 0.22), '#a9623a', -1.75, 1.62, BACK + 0.16)
  for (let i = 0; i < 5; i++) k.add('matte', new CylinderGeometry(0.06, 0.05, 0.12 + (i % 3) * 0.04, 12), ['#ff4f8b', '#2438c9', '#35c26b', '#f4f6ff', '#ff7a3c'][i], -2.15 + i * 0.2, 1.72, BACK + 0.17)
  k.build(root)

  const pit = new Mesh(new CircleGeometry(0.2, 28), setAdditive(new MeshBasicMaterial({ color: '#6dff3a' })))
  pit.rotation.x = -Math.PI / 2
  pit.position.set(0, top + 0.034, 0.1)
  const halo = new Mesh(new PlaneGeometry(1.2, 1.2), setAdditive(new MeshBasicMaterial({ map: glowTexture(), color: '#59ff2e', opacity: 0.8, depthWrite: false })))
  halo.rotation.x = -Math.PI / 2
  halo.position.set(0, top + 0.05, 0.1)
  root.add(pit, halo)

  void loadGLTF('models/ciudad.glb')
    .then((g) => {
      for (const [name, x, z, ry, size] of [
        ['taxi', -0.85, 0.05, 1.3, 0.3],
        ['auto-policia', 1.05, 0.38, -1.9, 0.31],
        ['deportivo', 0.72, 0.02, 0.6, 0.28],
        ['farol', -1.3, -0.1, 0, 0.36],
        ['farol', 1.45, -0.1, 0, 0.36],
      ] as const) {
        const node = g.scene.getObjectByName(name)?.clone()
        if (!node) continue
        const wrap = new Group()
        wrap.add(node)
        node.position.set(0, 0, 0)
        node.traverse((o) => (o.castShadow = true))
        root.add(wrap)
        wrap.position.set(x, 0, z)
        wrap.rotation.y = ry
        const s = size / (node.name === 'farol' ? 1 : 1)
        fitHeight(wrap, name === 'farol' ? s : s * 0.42)
        wrap.position.y = top + 0.03
      }
    })
    .catch(() => undefined)

  const horde: { root: Group; anim: Animator | null; a: number; t: number; v: number }[] = []
  for (let i = 0; i < (low ? 6 : 9); i++) {
    const z = { root: new Group(), anim: null as Animator | null, a: (i % 2 ? 0 : Math.PI) + (r() - 0.5) * 1.1, t: r(), v: 0.07 + r() * 0.05 }
    root.add(z.root)
    horde.push(z)
    void instantiate('models/zombie.glb')
      .then((inst) => {
        fitHeight(inst.scene, 0.36)
        z.root.add(inst.scene)
        inst.scene.traverse((o) => {
          const m = (o as Mesh).material as MeshStandardMaterial | undefined
          if (m?.isMeshStandardMaterial) {
            m.color.set(['#7fbf5a', '#93c96a', '#6aa84f'][i % 3])
            m.metalness = 0
            m.roughness = 0.9
          }
        })
        z.anim = new Animator(inst.scene, inst.animations)
        z.anim.play(i % 4 === 3 ? 'Run' : 'Walk', { fade: 0, speed: 1.2 })
        z.anim.update(r() * 2)
      })
      .catch(() => undefined)
  }
  const crew = [person(root, 'kobalt', '#2438c9', 1.5), person(root, 'nimbus', '#ff4f8b', 1.5)]
  crew[0].root.position.set(-0.95, 0.03, -0.92)
  crew[1].root.position.set(1.0, 0.03, -0.92)
  const phones = crew.map((c, i) => {
    const kit = new Kit().add('matte', box(0.3, 0.16, 0.025, 0.02), '#161a4d')
    const p = kit.build()
    p.position.set(c.root.position.x + (i ? -0.12 : 0.12), 1.24, -0.5)
    p.rotation.set(0.5, i ? 0.35 : -0.35, 0)
    root.add(p)
    return p
  })
  const pole = new Vector3()
  ticks.push((time, dt) => {
    ;(halo.material as MeshBasicMaterial).opacity = 0.65 + Math.sin(time * 3) * 0.2
    for (const z of horde) {
      z.t += dt * z.v
      if (z.t > 1) z.t -= 1
      const d = 1.72 * (1 - z.t) + 0.12
      z.root.position.set(Math.cos(z.a) * d, top + 0.03 - Math.max(0, z.t - 0.94) * 5, 0.1 + Math.sin(z.a) * Math.min(d, 0.95) * 0.55)
      z.root.rotation.y = Math.atan2(-Math.cos(z.a), -Math.sin(z.a) * 0.55)
      z.root.scale.setScalar(Math.min(1, z.t * 8))
      z.anim?.update(dt)
    }
    crew.forEach((c, i) => {
      c.root.rotation.y = i ? -0.35 : 0.35
      c.anim?.update(dt)
      if (!c.arms) return
      c.root.updateMatrixWorld(true)
      for (const [chain, s] of [
        [c.arms.r, c.arms.side],
        [c.arms.l, -c.arms.side],
      ] as const) {
        const at = phones[i].localToWorld(new Vector3(s * 0.15, -0.02, -0.02))
        root.localToWorld(pole.set(c.root.position.x + s * 0.6, 0.6, -0.6))
        reach(chain, at, pole)
      }
    })
  })
}

function smoke(root: Group, ticks: Tick[]): void {
  const m = new InstancedMesh(new SphereGeometry(0.2, 10, 8), new MeshStandardMaterial({ color: '#ffffff', roughness: 1, transparent: true, opacity: 0.85 }), 5)
  m.frustumCulled = false
  root.add(m)
  const o = new Object3D()
  ticks.push((time) => {
    for (let i = 0; i < 5; i++) {
      const t = (time * 0.16 + i / 5) % 1
      o.position.set(1.75 + t * 0.9, TOP + 1.95 + t * 0.8, -0.5)
      o.scale.setScalar(Math.sin(Math.min(1, t * 1.15) * Math.PI) * (0.6 + t * 0.6))
      o.updateMatrix()
      m.setMatrixAt(i, o.matrix)
    }
    m.instanceMatrix.needsUpdate = true
  })
}

export function HouseScene({ focus, doors, frame }: { focus: string | null; doors: RefObject<(HTMLElement | null)[]>; frame: RefObject<HTMLElement | null> }): ReactElement {
  const ref = useRef<HTMLCanvasElement>(null)
  const focusRef = useRef(focus)
  focusRef.current = focus

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let engine: Engine
    const chosen = getState().settings.quality
    const prof = chosen === 'auto' ? detectProfile() : chosen
    try {
      engine = new Engine(canvas, prof === 'ultra' ? 'high' : prof)
    } catch {
      return // sin WebGL: los cuartos siguen siendo botones con su nombre
    }
    engine.setFree(true)
    engine.renderer.setClearColor(0x000000, 0)
    const { sun, hemi } = engine
    sun.position.set(-5, 13, 13)
    sun.target.position.set(0, 3.6, -0.3)
    sun.intensity = 2.5
    sun.color.set('#fff2d8')
    hemi.color.set('#dfe6ff')
    hemi.groundColor.set('#a08cff')
    hemi.intensity = 1.25
    const sc = sun.shadow.camera
    sc.left = sc.bottom = -6.6
    sc.right = sc.top = 6.6
    sc.near = 4
    sc.far = 32
    sc.updateProjectionMatrix()
    sun.shadow.normalBias = 0.03

    const house = new Group()
    engine.content.add(house)
    const ticks: Tick[] = []
    shell(house)
    garden(house)
    climbRoom(house, ticks)
    paintRoom(house, ticks, reduced)
    zombieRoom(house, ticks, prof === 'performance')
    smoke(house, ticks)

    const cam = new PerspectiveCamera(20, 1, 0.5, 90)
    const eye = new Vector3()
    const at = new Vector3(0, 4.1, 0)
    let dist = 0
    const shift = { x: 1e9, y: 1e9 }
    let turn = 0
    let sway = 0
    const start = performance.now()
    const v = new Vector3()
    const place = () => {
      const w = canvas.clientWidth
      const h = canvas.clientHeight
      doors.current?.forEach((el, i) => {
        if (!el) return
        const p = (x: number, y: number) => {
          v.set(x, y, FRONT).project(engine.camera)
          return [((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h]
        }
        const [x0, y0] = p(-W / 2, i * H + H - 0.17)
        const [x1, y1] = p(W / 2, i * H)
        el.style.transform = `translate(${x0.toFixed(1)}px, ${y0.toFixed(1)}px)`
        el.style.width = `${(x1 - x0).toFixed(1)}px`
        el.style.height = `${(y1 - y0).toFixed(1)}px`
      })
    }
    const off = engine.onFrame(({ time, dt }) => {
      const w = canvas.clientWidth || 1
      const h = canvas.clientHeight || 1
      const half = Math.tan((cam.fov * Math.PI) / 360)
      const aspect = w / h
      const room = FLOORS.indexOf(focusRef.current as (typeof FLOORS)[number])
      // La casa entra en el espacio libre de la portada; el cuarto elegido, arriba de la hoja.
      const cr = canvas.getBoundingClientRect()
      const fr = frame.current?.getBoundingClientRect() ?? cr
      const area = { x: fr.left - cr.left, y: fr.top - cr.top, w: fr.width, h: fr.height }
      if (room >= 0) {
        const sheet = document.querySelector('.bottom-sheet')?.getBoundingClientRect()
        area.x = 0
        area.w = w
        area.y = 0
        area.h = Math.max(140, (sheet ? sheet.top - cr.top : h * 0.45) + 14)
      }
      const [cw, ch] = room < 0 ? [W + 0.75, TOP + ROOF + 0.75] : [W + 0.2, H + 0.1]
      const fit = Math.min(area.w / cw, area.h / ch) // píxeles por metro en el frente
      const goal = h / (2 * half * fit) + FRONT
      const k = dist ? 1 - Math.exp(-dt * (reduced ? 60 : 5)) : 1
      const ty = room < 0 ? (TOP + ROOF) / 2 - 0.08 : room * H + H / 2 - 0.08
      if (!dist && !reduced) dist = goal * 1.25
      dist += (goal - dist) * k
      at.y += (ty - at.y) * k
      const j = shift.x === 1e9 ? 1 : k
      shift.x = (shift.x === 1e9 ? 0 : shift.x) + (w / 2 - (area.x + area.w / 2) - (shift.x === 1e9 ? 0 : shift.x)) * j
      shift.y = (shift.y === 1e9 ? 0 : shift.y) + (h / 2 - (area.y + area.h / 2) - (shift.y === 1e9 ? 0 : shift.y)) * j
      sway += (turn - sway) * Math.min(1, dt * 4)
      const intro = reduced ? 1 : Math.min(1, (performance.now() - start) / 1500)
      const yaw = (reduced ? 0 : Math.sin(time * 0.35) * 0.05 + sway) * (room < 0 ? 1 : 0.4) - (1 - intro) ** 3 * 0.9
      eye.set(Math.sin(yaw) * dist, at.y + dist * 0.045, Math.cos(yaw) * dist)
      cam.position.copy(eye)
      cam.lookAt(0, at.y, 0)
      cam.updateMatrix()
      engine.camera.matrix.copy(cam.matrix)
      engine.camera.fov = cam.fov
      engine.camera.aspect = aspect
      engine.camera.near = 0.5
      engine.camera.far = 90
      engine.camera.setViewOffset(w, h, shift.x, shift.y, w, h)
      engine.camera.updateProjectionMatrix()
      engine.camera.updateMatrixWorld(true)
      for (const t of ticks) t(time, dt)
      place()
    })
    const onMove = (e: PointerEvent) => {
      turn = (e.clientX / window.innerWidth - 0.5) * -0.22
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    let seen = true
    const sync = () => (seen && !document.hidden ? engine.start() : engine.stop())
    const io = new IntersectionObserver(([e]) => {
      seen = e.isIntersecting
      sync()
    })
    io.observe(canvas)
    document.addEventListener('visibilitychange', sync)
    return () => {
      off()
      io.disconnect()
      window.removeEventListener('pointermove', onMove)
      document.removeEventListener('visibilitychange', sync)
      house.traverse((o) => {
        const m = o as Mesh
        if (!m.isMesh) return
        m.geometry.dispose()
        for (const x of (Array.isArray(m.material) ? m.material : [m.material]) as Material[]) x.dispose()
      })
      engine.dispose()
    }
  }, [doors, frame])

  return <canvas ref={ref} className="house__canvas" aria-hidden="true" />
}

