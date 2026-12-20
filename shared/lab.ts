// Definiciones del Laboratorio AR compartidas por la simulación (servidor) y la escena (cliente).

export type LabKind = 'core' | 'crate' | 'tower' | 'robot' | 'beacon'
export type LabAnim = 'idle' | 'walk' | 'run' | 'wave' | 'jump' | 'yes' | 'dance'

export interface LabObjectDef {
  id: string
  kind: LabKind
  name: string
  /** Radio de colisión en el plano (m). */
  radius: number
  /** Altura aproximada (m), para el rayo de disparo. */
  height: number
  /** Velocidad máxima al arrastrar (m/s). */
  speed: number
  start: [number, number]
}

export const LAB_OBJECTS: LabObjectDef[] = [
  { id: 'core', kind: 'core', name: 'Núcleo', radius: 0.045, height: 0.11, speed: 1.2, start: [0, 0] },
  { id: 'robot', kind: 'robot', name: 'Robot', radius: 0.04, height: 0.12, speed: 0.4, start: [0.17, 0.06] },
  { id: 'crate', kind: 'crate', name: 'Caja', radius: 0.04, height: 0.06, speed: 1.5, start: [-0.17, 0.08] },
  { id: 'tower', kind: 'tower', name: 'Faro', radius: 0.035, height: 0.16, speed: 1.2, start: [-0.12, -0.13] },
  { id: 'beacon', kind: 'beacon', name: 'Antena', radius: 0.03, height: 0.1, speed: 1.5, start: [0.13, -0.13] },
]

export const ORB_RADIUS = 0.022
/** Radio de acierto, más generoso que el visual: el dedo no es un mouse. */
export const ORB_HIT_RADIUS = 0.042
export const SHOT_COOLDOWN_MS = 160
export const SHOT_RANGE = 6
export const COUNTDOWN_MS = 3000

export interface LabObjSnap {
  i: string
  x: number
  z: number
  /** Rotación sobre la normal (rad). */
  r: number
  /** Jugador que lo sostiene ('' si nadie). */
  h: string
  /** Animación actual (solo robot). */
  a?: LabAnim
}

export interface OrbSnap {
  i: number
  g: 0 | 1
  x: number
  y: number
  z: number
  /** Vida restante 0..1 (para desvanecer). */
  l: number
}

export interface LabSnapshot {
  o: LabObjSnap[]
  orbs: OrbSnap[]
  scores: Record<string, number>
  /** ms restantes de la ronda (-1 = sin límite). */
  left: number
  /** ms restantes de cuenta regresiva (0 = en juego). */
  cd: number
}

/** Intersección rayo-esfera. Devuelve la distancia o null. */
export function raySphere(
  o: [number, number, number],
  d: [number, number, number],
  c: [number, number, number],
  r: number,
): number | null {
  const ox = o[0] - c[0]
  const oy = o[1] - c[1]
  const oz = o[2] - c[2]
  const b = ox * d[0] + oy * d[1] + oz * d[2]
  const cc = ox * ox + oy * oy + oz * oz - r * r
  const disc = b * b - cc
  if (disc < 0) return null
  const t = -b - Math.sqrt(disc)
  if (t >= 0) return t
  const t2 = -b + Math.sqrt(disc)
  return t2 >= 0 ? 0 : null
}

/** Intersección rayo-cilindro vertical (eje Y del área) con tapa en `height`. */
export function rayCylinder(
  o: [number, number, number],
  d: [number, number, number],
  cx: number,
  cz: number,
  radius: number,
  height: number,
): number | null {
  const ox = o[0] - cx
  const oz = o[2] - cz
  const a = d[0] * d[0] + d[2] * d[2]
  let best: number | null = null
  if (a > 1e-9) {
    const b = ox * d[0] + oz * d[2]
    const c = ox * ox + oz * oz - radius * radius
    const disc = b * b - a * c
    if (disc >= 0) {
      const t = (-b - Math.sqrt(disc)) / a
      const y = o[1] + d[1] * t
      if (t >= 0 && y >= 0 && y <= height) best = t
    }
  }
  // Tapa superior.
  if (Math.abs(d[1]) > 1e-9) {
    const t = (height - o[1]) / d[1]
    if (t >= 0) {
      const x = ox + d[0] * t
      const z = oz + d[2] * t
      if (x * x + z * z <= radius * radius && (best === null || t < best)) best = t
    }
  }
  return best
}
