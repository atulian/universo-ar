// Dónde está la pared (o el techo) sin usar ninguna hoja: el teléfono se considera quieto en el
// origen y su giroscopio dice hacia dónde mira. Al marcar el recuadro se fija un plano a unos dos
// metros en esa dirección. Si la persona camina, el hueco se corre: por eso se puede recolocar.

import { Matrix4, Quaternion, Vector3 } from 'three'
import { H, W } from '../../../shared/climb'

export const WALL_DISTANCE = 2
export type Surface = 'pared' | 'techo'

export interface Aim {
  surface: Surface
  center: Vector3
  right: Vector3
  up: Vector3
  normal: Vector3
  /** Mira demasiado al piso. */
  bad: boolean
}

const UP = new Vector3(0, 1, 0)

export function aimFrom(q: Quaternion): Aim {
  const f = new Vector3(0, 0, -1).applyQuaternion(q)
  if (f.y > 0.74) {
    const n = new Vector3(0, -1, 0)
    // "Arriba" del mapa = arriba de la pantalla, proyectado en el techo.
    const up = new Vector3(0, 1, 0).applyQuaternion(q)
    up.y = 0
    up.normalize()
    return { surface: 'techo', center: f.multiplyScalar(WALL_DISTANCE / f.y), up, right: new Vector3().crossVectors(up, n), normal: n, bad: false }
  }
  const flat = Math.hypot(f.x, f.z)
  const n = new Vector3(-f.x / flat, 0, -f.z / flat)
  const bad = f.y < -0.62
  return { surface: 'pared', center: f.multiplyScalar(WALL_DISTANCE / Math.max(0.55, flat)), up: UP.clone(), right: new Vector3().crossVectors(UP, n), normal: n, bad }
}

/** Matriz que lleva celdas del mapa (0..W, 0..H) a metros en el lugar marcado. */
export function placeMatrix(a: Aim, cell: number, out = new Matrix4()): Matrix4 {
  const origin = a.center
    .clone()
    .addScaledVector(a.right, (-W / 2) * cell)
    .addScaledVector(a.up, (-H / 2) * cell)
  return out
    .makeBasis(a.right.clone().multiplyScalar(cell), a.up.clone().multiplyScalar(cell), a.normal.clone().multiplyScalar(cell))
    .setPosition(origin)
}

/** Tamaño de celda para que el recuadro entre cómodo en la pantalla. */
export function fitCell(fovDeg: number, aspect: number): number {
  const visH = 2 * WALL_DISTANCE * Math.tan((fovDeg * Math.PI) / 360)
  return Math.min((visH * aspect * 0.95) / (W + 0.6), (visH * 0.7) / H)
}
