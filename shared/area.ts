// Transformaciones entre el sistema de la hoja y el del área de juego.
// Sin dependencias de Three.js para poder usarse también en el servidor.

import type { Calibration, Surface, Vec2, Vec3 } from './types'
import { BOARD_WIDTH } from './board'

export interface AreaBasis {
  origin: Vec3
  x: Vec3
  y: Vec3
  z: Vec3
}

/**
 * Ejes del área expresados en el sistema de la hoja.
 * X = ancho del área (girado `rotation` en el plano), Y = normal de la hoja,
 * Z = X × Y (apunta hacia el borde inferior de la hoja cuando rotation = 0).
 */
export function areaBasis(cal: Pick<Calibration, 'center' | 'rotation'>): AreaBasis {
  const c = Math.cos(cal.rotation)
  const s = Math.sin(cal.rotation)
  return {
    origin: [cal.center[0], cal.center[1], 0],
    x: [c, s, 0],
    y: [0, 0, 1],
    z: [s, -c, 0],
  }
}

export function markerToArea(cal: Pick<Calibration, 'center' | 'rotation'>, p: Vec3): Vec3 {
  const b = areaBasis(cal)
  const d: Vec3 = [p[0] - b.origin[0], p[1] - b.origin[1], p[2] - b.origin[2]]
  return [dot(d, b.x), dot(d, b.y), dot(d, b.z)]
}

export function areaToMarker(cal: Pick<Calibration, 'center' | 'rotation'>, p: Vec3): Vec3 {
  const b = areaBasis(cal)
  return [
    b.origin[0] + b.x[0] * p[0] + b.y[0] * p[1] + b.z[0] * p[2],
    b.origin[1] + b.x[1] * p[0] + b.y[1] * p[1] + b.z[1] * p[2],
    b.origin[2] + b.x[2] * p[0] + b.y[2] * p[1] + b.z[2] * p[2],
  ]
}

export const DEFAULT_AREA_SIZE: Record<Surface, Vec2> = {
  table: [0.9, 0.6],
  wall: [0.8, 1.2],
  ceiling: [0.9, 0.9],
}

export function defaultGravity(surface: Surface): Vec3 {
  if (surface === 'table') return [0, -1, 0]
  if (surface === 'ceiling') return [0, 1, 0]
  // Pared con la hoja derecha: "arriba" es el borde superior de la hoja = -Z del área.
  return [0, 0, 1]
}

export function defaultCalibration(surface: Surface): Omit<Calibration, 'version'> {
  return {
    surface,
    boardWidth: BOARD_WIDTH,
    center: [0, 0],
    size: [...DEFAULT_AREA_SIZE[surface]] as Vec2,
    rotation: 0,
    gravity: defaultGravity(surface),
  }
}

/**
 * Rotación del área para una pared, a partir de la dirección "arriba" medida
 * (vector unitario en el plano de la hoja). Deja el X del área horizontal y -Z hacia arriba.
 */
export function wallRotationFromUp(up: Vec2): number {
  return Math.atan2(-up[0], up[1])
}

/**
 * Ajusta un rectángulo a 4 puntos tocados en cualquier orden.
 * Devuelve centro, tamaño (ancho ≥ profundidad no se fuerza) y rotación.
 */
export function fitRectangle(points: Vec2[]): { center: Vec2; size: Vec2; rotation: number } {
  if (points.length !== 4) throw new Error('Se necesitan 4 puntos')
  const cx = points.reduce((a, p) => a + p[0], 0) / 4
  const cy = points.reduce((a, p) => a + p[1], 0) / 4
  // Orden angular alrededor del centroide → cuadrilátero sin cruces.
  const q = [...points].sort(
    (a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx),
  )
  const edges = [0, 1, 2, 3].map((i) => {
    const a = q[i]
    const b = q[(i + 1) % 4]
    return [b[0] - a[0], b[1] - a[1]] as Vec2
  })
  const len = (v: Vec2) => Math.hypot(v[0], v[1])
  // Pares de lados opuestos: (0,2) y (1,3). Se toma como "ancho" el par más largo.
  const pairA = (len(edges[0]) + len(edges[2])) / 2
  const pairB = (len(edges[1]) + len(edges[3])) / 2
  const widthPair = pairA >= pairB ? [0, 2] : [1, 3]
  const e1 = edges[widthPair[0]]
  const e2 = edges[widthPair[1]]
  // Los lados opuestos apuntan en sentidos contrarios: se invierte uno antes de promediar.
  const dir: Vec2 = [e1[0] - e2[0], e1[1] - e2[1]]
  let rotation = Math.atan2(dir[1], dir[0])
  // Normaliza a (-π/2, π/2] para que el área no quede "dada vuelta".
  if (rotation > Math.PI / 2) rotation -= Math.PI
  if (rotation <= -Math.PI / 2) rotation += Math.PI
  // Tamaño: extensión de los puntos proyectados sobre los ejes del rectángulo.
  const ax: Vec2 = [Math.cos(rotation), Math.sin(rotation)]
  const az: Vec2 = [Math.sin(rotation), -Math.cos(rotation)]
  const proj = (p: Vec2, a: Vec2) => (p[0] - cx) * a[0] + (p[1] - cy) * a[1]
  const xs = q.map((p) => proj(p, ax))
  const zs = q.map((p) => proj(p, az))
  // Promedio entre la extensión total y la media de lados: robusto ante toques imprecisos.
  const w = (Math.max(...xs) - Math.min(...xs) + Math.max(pairA, pairB)) / 2
  const d = (Math.max(...zs) - Math.min(...zs) + Math.min(pairA, pairB)) / 2
  return { center: [cx, cy], size: [w, d], rotation }
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
