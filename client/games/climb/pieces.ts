// Las nueve piezas con las que se arma el mapa. Cada una sabe moverse con el reloj compartido.

import {
  BoxGeometry,
  CatmullRomCurve3,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Shape,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  TorusGeometry,
  TubeGeometry,
  Vector3,
  type Object3D,
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { PLANK_BACK_MS, PLANK_HOLD_MS, cartOffset, pieceDef, sawAt, sparkPulse, steamDir, steamPulse, type Piece, type PieceKind, type Pulse } from '../../../shared/climb'
import { setAdditive } from '../../engine/fx/blending'
import { glowTexture } from '../../engine/fx/textures'
import { Kit } from './kit'

/** Plano por el que corren los personajes (celdas, hacia adentro de la pared). */
export const LANE_Z = -0.95

const WOOD = ['#b8793f', '#a86a34', '#c68a4b']
const IRON = '#8d97ab'
const DARK = '#4a5068'
const RED = '#e5483d'
const YELLOW = '#ffc62e'

const box = (w: number, h: number, d: number, r = 0.04) => new RoundedBoxGeometry(w, h, d, 1, r)
const rod = (r: number, len: number, seg = 10) => new CylinderGeometry(r, r, len, seg)

export interface PieceView {
  root: Group
  /** t = reloj compartido; broken = cuándo pisaron la tabla. */
  update(t: number, broken: number | undefined, dt: number): void
  /** Alguien la usó (resorte). */
  kick?(): void
  pulse?: Pulse
  /** Punto de salida de partículas y su dirección. */
  mouth?: { at: Vector3; dir: number }
}

function bracket(k: Kit, x: number, y: number): void {
  k.add('metal', box(0.12, 0.5, 0.1, 0.02), DARK, x, y - 0.18, LANE_Z - 0.72)
  k.add('metal', rod(0.045, 0.85, 8), IRON, x, y - 0.18, LANE_Z - 0.4, Math.PI / 4)
}

function viga(): PieceView {
  const k = new Kit()
  k.add('matte', box(2.96, 0.2, 1.3, 0.05), WOOD[0], 1.5, 0.52, LANE_Z)
  k.add('matte', box(2.9, 0.22, 0.24, 0.04), WOOD[1], 1.5, 0.32, LANE_Z + 0.46)
  k.add('matte', box(2.9, 0.22, 0.24, 0.04), WOOD[1], 1.5, 0.32, LANE_Z - 0.4)
  for (const x of [0.5, 1.5, 2.5]) k.add('matte', box(0.03, 0.012, 1.28, 0.004), '#6d421d', x, 0.624, LANE_Z)
  for (const x of [0.16, 2.84]) {
    k.add('metal', box(0.2, 0.32, 1.36, 0.03), IRON, x, 0.46, LANE_Z)
    k.add('metal', new SphereGeometry(0.05, 8, 6), '#d9dfec', x, 0.46, LANE_Z + 0.69)
  }
  bracket(k, 0.55, 0.24)
  bracket(k, 2.45, 0.24)
  return { root: k.build(), update() {} }
}

function tabla(): PieceView {
  const root = new Group()
  const boards: Group[] = []
  for (let i = 0; i < 3; i++) {
    const g = new Kit().add('matte', box(1.96, 0.11, 0.38, 0.03), ['#d9b27a', '#caa063', '#e2bf8a'][i]).build()
    g.position.set(1, 0.56, LANE_Z - 0.42 + i * 0.42)
    boards.push(g)
    root.add(g)
  }
  const k = new Kit()
  for (const x of [0.1, 1.9]) {
    k.add('metal', rod(0.03, 1.4, 6), DARK, x, 0.46, LANE_Z, Math.PI / 2)
    k.add('matte', new TorusGeometry(0.09, 0.028, 5, 10), '#e8d9b8', x, 0.56, LANE_Z + 0.62, 0, Math.PI / 2)
    k.add('matte', rod(0.022, 1.1, 5), '#e8d9b8', x, 1.05, LANE_Z - 0.75, 0.25)
  }
  k.build(root)
  return {
    root,
    update(t, broken) {
      const d = broken === undefined ? 1e9 : t - broken
      boards.forEach((b, i) => {
        if (d < PLANK_HOLD_MS) {
          // Tiembla antes de soltarse.
          b.position.y = 0.56 - (d / PLANK_HOLD_MS) * 0.05 + Math.sin(t / 18 + i * 2) * 0.025
          b.rotation.set(0, 0, Math.sin(t / 23 + i) * 0.05)
          b.visible = true
        } else if (d < PLANK_BACK_MS) {
          const s = (d - PLANK_HOLD_MS - i * 50) / 1000
          b.visible = s < 1.3
          b.position.y = 0.5 - Math.max(0, s) * Math.max(0, s) * 9
          b.rotation.set(s * (2 + i), 0, s * (i - 1) * 2.4)
        } else {
          b.visible = true
          const pop = Math.min(1, (d - PLANK_BACK_MS) / 220)
          b.scale.setScalar(0.7 + 0.3 * pop)
          b.position.y = 0.56
          b.rotation.set(0, 0, 0)
        }
      })
    },
  }
}

function carro(p: Piece): PieceView {
  const root = new Kit()
    .add('metal', rod(0.05, 4, 8), IRON, 2, 0.14, LANE_Z + 0.3, 0, 0, Math.PI / 2)
    .add('metal', rod(0.05, 4, 8), IRON, 2, 0.14, LANE_Z - 0.4, 0, 0, Math.PI / 2)
    .add('metal', box(0.14, 0.3, 1.1), DARK, 0.05, 0.14, LANE_Z)
    .add('metal', box(0.14, 0.3, 1.1), DARK, 3.95, 0.14, LANE_Z)
    .build()
  const k = new Kit()
  k.add('metal', box(1.96, 0.24, 1.24, 0.06), '#1fa5a0', 1, 0.5, LANE_Z)
  k.add('matte', box(1.8, 0.03, 1.1, 0.01), '#33475c', 1, 0.615, LANE_Z)
  for (let i = 0; i < 6; i++) k.add('matte', box(0.17, 0.13, 0.02, 0.005), i % 2 ? '#22263a' : YELLOW, 0.2 + i * 0.32, 0.5, LANE_Z + 0.63, 0, 0, 0.35)
  const cart = k.build()
  const wheels: Group[] = []
  for (const x of [0.4, 1.6])
    for (const z of [0.3, -0.4]) {
      const w = new Kit()
        .add('metal', new CylinderGeometry(0.16, 0.16, 0.12, 14), '#2b3046', 0, 0, 0, Math.PI / 2)
        .add('metal', box(0.24, 0.05, 0.13, 0.01), YELLOW)
        .build()
      w.position.set(x, 0.3, LANE_Z + z)
      cart.add(w)
      wheels.push(w)
    }
  root.add(cart)
  return {
    root,
    update(t) {
      cart.position.x = cartOffset(p, t)
      for (const w of wheels) w.rotation.z = -cart.position.x / 0.16
    },
  }
}

class Helix extends CatmullRomCurve3 {
  constructor() {
    const pts: Vector3[] = []
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * Math.PI * 2 * 3.5
      pts.push(new Vector3(Math.cos(a) * 0.24, i / 40, Math.sin(a) * 0.24))
    }
    super(pts)
  }
}

function resorte(): PieceView {
  const root = new Kit()
    .add('metal', box(0.86, 0.12, 0.9, 0.04), DARK, 0.5, 0.06, LANE_Z)
    .add('metal', rod(0.05, 0.7, 8), IRON, 0.5, 0.06, LANE_Z - 0.6, Math.PI / 2)
    .build()
  const coil = new Kit().add('metal', new TubeGeometry(new Helix(), 60, 0.045, 6), '#cfd6e6').build()
  coil.position.set(0.5, 0.12, LANE_Z)
  const cap = new Kit()
    .add('matte', new CylinderGeometry(0.42, 0.38, 0.13, 20), RED)
    .add('matte', new CylinderGeometry(0.22, 0.22, 0.02, 18), '#ffffff', 0, 0.07)
    .build()
  cap.position.set(0.5, 0.56, LANE_Z)
  root.add(coil, cap)
  let v = 0
  let len = 0.4
  return {
    root,
    kick() {
      len = 0.12
      v = 9
    },
    update(_t, _b, dt) {
      v += (0.4 - len) * 420 * dt - v * 9 * dt
      len = Math.max(0.1, Math.min(0.95, len + v * dt))
      coil.scale.y = len
      cap.position.y = 0.16 + len
    },
  }
}

function red(): PieceView {
  const k = new Kit()
  const rope = '#e9d6a8'
  for (let i = 0; i < 4; i++) k.add('matte', rod(0.035, 3.9, 6), i % 2 ? rope : '#d8c18c', 0.08 + i * 0.28, 2, LANE_Z - 0.36)
  for (let i = 0; i < 11; i++) k.add('matte', rod(0.032, 0.88, 6), rope, 0.5, 0.2 + i * 0.36, LANE_Z - 0.34, 0, 0, Math.PI / 2)
  k.add('metal', rod(0.07, 1.1, 10), IRON, 0.5, 3.96, LANE_Z - 0.36, 0, 0, Math.PI / 2)
  for (const x of [0.05, 0.95]) k.add('metal', rod(0.04, 0.6, 6), DARK, x, 3.96, LANE_Z - 0.6, Math.PI / 2)
  for (const x of [0.08, 0.92]) k.add('matte', new SphereGeometry(0.08, 8, 6), '#c9ad72', x, 0.05, LANE_Z - 0.36)
  const root = k.build()
  return {
    root,
    update(t) {
      root.rotation.x = Math.sin(t / 900 + root.position.x) * 0.018
    },
  }
}

function clavos(): PieceView {
  const k = new Kit().add('metal', box(0.94, 0.14, 1.1, 0.03), DARK, 0.5, 0.07, LANE_Z)
  for (const [x, z] of [
    [0.2, 0.3],
    [0.5, 0.36],
    [0.8, 0.3],
    [0.34, -0.05],
    [0.66, -0.05],
    [0.2, -0.38],
    [0.5, -0.4],
    [0.8, -0.38],
  ])
    k.add('metal', new ConeGeometry(0.11, 0.52, 10), '#e4e9f5', x, 0.38, LANE_Z + z)
  k.add('matte', box(0.96, 0.05, 0.03, 0.01), RED, 0.5, 0.07, LANE_Z + 0.56)
  return { root: k.build(), update() {} }
}

function sawBlade(): ExtrudeGeometry {
  const s = new Shape()
  const n = 16
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2
    const b = ((i + 0.72) / n) * Math.PI * 2
    if (!i) s.moveTo(Math.cos(a) * 0.62, Math.sin(a) * 0.62)
    else s.lineTo(Math.cos(a) * 0.62, Math.sin(a) * 0.62)
    s.lineTo(Math.cos(b) * 0.48, Math.sin(b) * 0.48)
  }
  s.closePath()
  return new ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.015, bevelSegments: 1 })
}

function sierra(p: Piece): PieceView {
  const root = new Kit()
    .add('metal', box(3.7, 0.12, 0.12, 0.02), DARK, 2, 0.5, LANE_Z - 0.62)
    .add('metal', box(3.4, 0.05, 0.16, 0.01), '#23283c', 2, 0.5, LANE_Z - 0.55)
    .add('metal', box(0.18, 0.4, 0.3), IRON, 0.12, 0.5, LANE_Z - 0.7)
    .add('metal', box(0.18, 0.4, 0.3), IRON, 3.88, 0.5, LANE_Z - 0.7)
    .build()
  const blade = new Kit()
    .add('metal', sawBlade(), '#dfe5f2')
    .add('metal', new CylinderGeometry(0.2, 0.2, 0.16, 16), RED, 0, 0, 0.03, Math.PI / 2)
    .add('metal', new CylinderGeometry(0.07, 0.07, 0.7, 10), DARK, 0, 0, -0.25, Math.PI / 2)
    .build()
  blade.position.set(0, 0.5, LANE_Z)
  root.add(blade)
  return {
    root,
    update(t) {
      blade.position.x = 0.6 + sawAt(p, t) * 2.8
      blade.rotation.z = -(t / 1000) * 15
    },
  }
}

function vapor(p: Piece): PieceView {
  const dir = steamDir(p)
  const x = dir > 0 ? 0.35 : 3.65
  const root = new Kit()
    .add('metal', new CylinderGeometry(0.2, 0.2, 1.5, 16), '#c06a3a', x, 0.5, LANE_Z - 0.7, Math.PI / 2)
    .add('metal', new TorusGeometry(0.24, 0.07, 8, 18), '#7d3f20', x, 0.5, LANE_Z - 0.3)
    .add('metal', new CylinderGeometry(0.2, 0.2, 0.5, 16), '#c06a3a', x + dir * 0.18, 0.5, LANE_Z, 0, 0, Math.PI / 2)
    .add('metal', new CylinderGeometry(0.29, 0.22, 0.2, 16), '#e79a5e', x + dir * 0.45, 0.5, LANE_Z, 0, 0, -dir * Math.PI / 2)
    .add('metal', new TorusGeometry(0.17, 0.035, 6, 16), RED, x, 0.86, LANE_Z, Math.PI / 2)
    .add('metal', rod(0.03, 0.2, 6), DARK, x, 0.76, LANE_Z)
    .build()
  const v: PieceView = {
    root,
    pulse: 'off',
    mouth: { at: new Vector3(x + dir * 0.6, 0.5, LANE_Z), dir },
    update(t) {
      v.pulse = steamPulse(p, t)
      root.position.z = v.pulse === 'warn' ? Math.sin(t / 14) * 0.02 : 0
    },
  }
  return v
}

function cable(p: Piece): PieceView {
  const root = new Kit()
    .add('metal', box(0.24, 0.62, 0.5, 0.05), DARK, 0.14, 0.31, LANE_Z)
    .add('metal', box(0.24, 0.62, 0.5, 0.05), DARK, 2.86, 0.31, LANE_Z)
    .add('matte', box(0.02, 0.24, 0.24, 0.005), YELLOW, 0.27, 0.36, LANE_Z)
    .add('metal', new SphereGeometry(0.14, 14, 10), '#e8b04c', 0.32, 0.5, LANE_Z)
    .add('metal', new SphereGeometry(0.14, 14, 10), '#e8b04c', 2.68, 0.5, LANE_Z)
    .add('matte', new TubeGeometry(new CatmullRomCurve3([new Vector3(0.2, 0.1, LANE_Z - 0.3), new Vector3(0.9, 0.16, LANE_Z - 0.5), new Vector3(1.6, -0.02, LANE_Z - 0.4), new Vector3(2.8, 0.1, LANE_Z - 0.3)]), 24, 0.05, 6), '#20243a')
    .build()
  const mat = setAdditive(new MeshBasicMaterial({ color: '#9ff3ff', side: DoubleSide, opacity: 1 }))
  const arcs: Mesh[] = []
  for (let a = 0; a < 2; a++) {
    const m = new Mesh(new PlaneGeometry(1, 1, 14, 1), mat)
    m.frustumCulled = false
    m.renderOrder = 22
    arcs.push(m)
    root.add(m)
  }
  const glow = new Sprite(setAdditive(new SpriteMaterial({ map: glowTexture(), color: '#4fd8ff', opacity: 0 })))
  glow.scale.set(4.2, 1.8, 1)
  glow.position.set(1.5, 0.5, LANE_Z + 0.2)
  root.add(glow)
  let last = 0
  const v: PieceView = {
    root,
    pulse: 'off',
    update(t) {
      v.pulse = sparkPulse(p, t)
      const on = v.pulse === 'on'
      const warn = v.pulse === 'warn'
      glow.material.opacity = on ? 0.55 + Math.random() * 0.3 : warn && Math.random() < 0.4 ? 0.35 : 0.03
      const slot = Math.floor(t / 45)
      for (const [i, m] of arcs.entries()) {
        m.visible = on || (warn && i === 0 && slot % 3 === 0)
        if (!m.visible || slot === last) continue
        const pos = m.geometry.attributes.position
        const n = pos.count / 2
        const w = on ? 0.05 : 0.018
        for (let j = 0; j < n; j++) {
          const u = j / (n - 1)
          const env = Math.sin(u * Math.PI)
          const y = 0.5 + (Math.random() - 0.5) * 0.42 * env
          pos.setXYZ(j, 0.35 + u * 2.3, y + w, LANE_Z + 0.05 * i)
          pos.setXYZ(j + n, 0.35 + u * 2.3, y - w, LANE_Z + 0.05 * i)
        }
        pos.needsUpdate = true
      }
      last = slot
    },
  }
  return v
}

const MAKE: Record<PieceKind, (p: Piece) => PieceView> = { viga, tabla, carro, resorte, red, clavos, sierra, vapor, cable }

export function makePiece(p: Piece, ownerColor?: string): PieceView {
  const v = MAKE[p.kind](p)
  v.root.position.set(p.x, p.y, 0)
  if (ownerColor && pieceDef(p.kind).trap) {
    // Banderita del color de quien puso la trampa.
    const d = pieceDef(p.kind)
    const flag = new Mesh(new PlaneGeometry(0.34, 0.2), new MeshStandardMaterial({ color: ownerColor, side: DoubleSide, roughness: 0.6 }))
    flag.position.set(d.w - 0.02, 0.98, LANE_Z - 0.55)
    const pole = new Mesh(rod(0.02, 0.5, 5), METAL_POLE)
    pole.position.set(d.w - 0.2, 0.84, LANE_Z - 0.55)
    v.root.add(flag, pole)
  }
  return v
}

const METAL_POLE = new MeshStandardMaterial({ color: '#dfe5f2', roughness: 0.4, metalness: 0.6 })

/** La misma pieza, translúcida: para elegir el lugar. */
export function makeGhost(kind: PieceKind): { root: Group; setOk(ok: boolean): void; dispose(): void } {
  const v = makePiece({ id: 0, kind, x: 0, y: 0, by: -1 })
  v.update(0, undefined, 0.016)
  const mat = new MeshBasicMaterial({ color: '#5dff9b', transparent: true, opacity: 0.55, depthWrite: false })
  v.root.traverse((o: Object3D) => {
    const m = o as Mesh
    if (m.isMesh) {
      m.material = mat
      m.castShadow = false
    } else if ((o as Sprite).isSprite) o.visible = false
  })
  const d = pieceDef(kind)
  const base = new Mesh(new BoxGeometry(d.w, d.h, 0.02), new MeshBasicMaterial({ color: '#5dff9b', transparent: true, opacity: 0.22, depthWrite: false }))
  base.position.set(d.w / 2, d.h / 2, LANE_Z - 0.4)
  v.root.add(base)
  return {
    root: v.root,
    setOk(ok) {
      const c = ok ? '#5dff9b' : '#ff4a4a'
      mat.color.set(c)
      ;(base.material as MeshBasicMaterial).color.set(c)
    },
    dispose() {
      disposeTree(v.root)
      mat.dispose()
    },
  }
}

export function disposeTree(root: Object3D): void {
  root.traverse((o) => {
    const m = o as Mesh
    if (m.isMesh) m.geometry.dispose()
  })
  root.removeFromParent()
}
