// Guías visuales de calibración: contorno de la hoja y de sus marcadores (para comprobar a
// simple vista que el seguimiento coincide con el papel), grilla del área, esquinas marcadas.

import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
  Sprite,
  SpriteMaterial,
  type Object3D,
} from 'three'
import { BOARD, BOARD_WIDTH, SHEET_HEIGHT, SHEET_WIDTH } from '../../shared/board'
import type { Vec2 } from '../../shared/types'
import { setAdditive } from '../engine/fx/blending'
import { glowTexture, labelTexture } from '../engine/fx/textures'
import { rectSegs, stripMesh } from '../engine/fx/strips'

const YELLOW = '#ffd23f'

function lines(arr: number[], color: string, opacity: number): LineSegments {
  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(arr, 3))
  const l = new LineSegments(geo, new LineBasicMaterial({ color, opacity, transparent: true, depthWrite: false, toneMapped: false }))
  l.renderOrder = 28
  return l
}

/** Contorno de la hoja y de los 6 marcadores, en el sistema de la hoja (plano z = 0). */
export class SheetGuide {
  readonly root = new Group()
  private markers: Mesh

  constructor() {
    const sheet = stripMesh(rectSegs(0, 0, SHEET_WIDTH, SHEET_HEIGHT), 0.0015, 'xy', YELLOW, 0.7, 0.0008)
    const segs: number[] = []
    for (const m of BOARD) {
      const [a, , c] = m.corners
      segs.push(...rectSegs(m.center[0], m.center[1], c[0] - a[0], a[1] - c[1]))
    }
    // Contorno oscuro debajo y amarillo encima: se lee tanto sobre el blanco como sobre el negro.
    const shadow = stripMesh(segs, 0.0042, 'xy', '#10112e', 0.55, 0.001)
    this.markers = stripMesh(segs, 0.0022, 'xy', YELLOW, 1, 0.0012)
    // Flecha hacia el borde superior de la hoja.
    const arrow = stripMesh([0, 0.092, 0, 0.112, -0.012, 0.1, 0, 0.112, 0.012, 0.1, 0, 0.112], 0.002, 'xy', YELLOW, 0.9, 0.001)
    shadow.renderOrder = 29
    this.root.add(sheet, shadow, this.markers, arrow)
  }

  setBoardWidth(w: number): void {
    this.root.scale.setScalar(w / BOARD_WIDTH)
  }

  update(t: number): void {
    ;(this.markers.material as MeshBasicMaterial).opacity = 0.75 + Math.sin(t * 4) * 0.25
  }
}

/** Grilla del área de juego (en el sistema del área: plano XZ, Y = normal). */
export class AreaGrid {
  readonly root = new Group()
  private grid: LineSegments | null = null
  private frame: Mesh | null = null
  private axis: Mesh | null = null

  setSize(w: number, d: number): void {
    if (this.grid) this.root.remove(this.grid)
    if (this.frame) this.root.remove(this.frame)
    if (this.axis) this.root.remove(this.axis)
    const step = 0.05
    const g: number[] = []
    const hx = w / 2
    const hz = d / 2
    for (let x = -Math.floor(hx / step) * step; x <= hx + 1e-6; x += step) g.push(x, 0.001, -hz, x, 0.001, hz)
    for (let z = -Math.floor(hz / step) * step; z <= hz + 1e-6; z += step) g.push(-hx, 0.001, z, hx, 0.001, z)
    this.grid = lines(g, '#c9d2ff', 0.35)
    this.frame = stripMesh(rectSegs(0, 0, w, d), 0.004, 'xz', YELLOW, 0.95, 0.002)
    // Flecha del lado "frente" del área (borde +Z): ayuda a orientarla.
    this.axis = stripMesh([-0.04, hz + 0.02, 0, hz + 0.045, 0, hz + 0.045, 0.04, hz + 0.02], 0.004, 'xz', YELLOW, 0.9, 0.002)
    this.root.add(this.grid, this.frame, this.axis)
  }

  update(t: number): void {
    if (this.grid) (this.grid.material as LineBasicMaterial).opacity = 0.28 + Math.sin(t * 2.2) * 0.08
  }
}

/** Marcas de las esquinas tocadas por el anfitrión (sistema de la hoja). */
export class CornerPins {
  readonly root = new Group()
  private pins: Object3D[] = []

  set(points: Vec2[]): void {
    for (const p of this.pins) this.root.remove(p)
    this.pins = points.map((p, i) => {
      const g = new Group()
      const ring = new Mesh(
        new RingGeometry(0.012, 0.016, 32),
        setAdditive(new MeshBasicMaterial({ color: YELLOW, opacity: 0.95 })),
      )
      const glow = new Sprite(setAdditive(new SpriteMaterial({ map: glowTexture(), color: YELLOW, opacity: 0.7 })))
      glow.scale.setScalar(0.05)
      const tex = labelTexture(String(i + 1), '#10112e', YELLOW)
      const label = new Sprite(new SpriteMaterial({ map: tex, depthTest: false }))
      const aspect = tex.image.width / tex.image.height
      label.scale.set(0.022 * aspect, 0.022, 1)
      label.position.z = 0.03
      label.renderOrder = 40
      g.add(ring, glow, label)
      g.position.set(p[0], p[1], 0.001)
      return g
    })
    for (const p of this.pins) this.root.add(p)
  }
}
