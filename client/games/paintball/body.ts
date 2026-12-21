// Geometría del cuerpo en pantalla: a partir de los puntos que reconoce el teléfono arma un
// sistema de coordenadas por parte (cabeza, torso, brazos, piernas). Con eso se sabe en qué
// parte cae un disparo y dónde dibujar cada mancha. Sin dependencias: se prueba con tests.

import { PART, PART_COUNT } from '../../../shared/paintball'

/** Puntos que se usan, en este orden: x, y, visibilidad. */
export const KP = {
  nose: 0,
  earL: 1,
  earR: 2,
  shL: 3,
  shR: 4,
  elL: 5,
  elR: 6,
  wrL: 7,
  wrR: 8,
  hipL: 9,
  hipR: 10,
  knL: 11,
  knR: 12,
  anL: 13,
  anR: 14,
} as const
export const KP_COUNT = 15
/** Índices correspondientes en los 33 puntos de MediaPipe Pose. */
export const MEDIAPIPE_INDEX = [0, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]

/** x, y, visibilidad de cada punto, en píxeles de pantalla. */
export type Body = Float32Array

export const VISIBLE = 0.45

export interface PartFrame {
  ox: number
  oy: number
  /** Vector de u = 1 (a lo ancho). */
  ax: number
  ay: number
  /** Vector de v = 1 (a lo largo). */
  bx: number
  by: number
  /** Medio ancho que se ve (nunca cero, aunque esté de costado). */
  half: number
  ok: boolean
}

export interface BodyFrames {
  parts: PartFrame[]
  /** Largo del torso en píxeles: la unidad de medida. */
  unit: number
  /** 0 = de frente, 1 = de espaldas. */
  side: 0 | 1
  /** Qué tan de frente (+) o de espaldas (−) está, −1..1 aprox. */
  facing: number
}

const LIMBS: [number, number, number, number][] = [
  // parte, desde, hasta, medio ancho (en torsos)
  [PART.upperArmL, KP.shL, KP.elL, 0.1],
  [PART.upperArmR, KP.shR, KP.elR, 0.1],
  [PART.foreArmL, KP.elL, KP.wrL, 0.08],
  [PART.foreArmR, KP.elR, KP.wrR, 0.08],
  [PART.thighL, KP.hipL, KP.knL, 0.15],
  [PART.thighR, KP.hipR, KP.knR, 0.15],
  [PART.shinL, KP.knL, KP.anL, 0.11],
  [PART.shinR, KP.knR, KP.anR, 0.11],
]

const none = (): PartFrame => ({ ox: 0, oy: 0, ax: 0, ay: 0, bx: 0, by: 0, half: 0, ok: false })

/** `mirror`: la imagen está espejada (cámara de selfie). */
export function bodyFrames(b: Body, mirror = false): BodyFrames | null {
  const X = (i: number) => b[i * 3]
  const Y = (i: number) => b[i * 3 + 1]
  const V = (i: number) => b[i * 3 + 2]
  if (V(KP.shL) < VISIBLE && V(KP.shR) < VISIBLE) return null
  const smx = (X(KP.shL) + X(KP.shR)) / 2
  const smy = (Y(KP.shL) + Y(KP.shR)) / 2
  const hmx = (X(KP.hipL) + X(KP.hipR)) / 2
  const hmy = (Y(KP.hipL) + Y(KP.hipR)) / 2
  const shoulderW = Math.hypot(X(KP.shL) - X(KP.shR), Y(KP.shL) - Y(KP.shR))
  const torso = Math.hypot(hmx - smx, hmy - smy)
  const unit = Math.max(torso, shoulderW * 1.3)
  if (!(unit > 8)) return null
  const flip = mirror ? -1 : 1
  const facing = (flip * (X(KP.shL) - X(KP.shR))) / (unit * 0.7)
  const side: 0 | 1 = facing >= 0 ? 0 : 1
  const leftSign = X(KP.shL) >= X(KP.shR) ? 1 : -1
  const parts = Array.from({ length: PART_COUNT }, none)

  // Torso: u hacia el hombro izquierdo de la persona, v de los hombros a la cadera.
  {
    let ax = ((X(KP.shL) - X(KP.shR)) / 2) * 1.12
    let ay = ((Y(KP.shL) - Y(KP.shR)) / 2) * 1.12
    const half = Math.max(Math.hypot(ax, ay), unit * 0.2)
    const len = Math.hypot(ax, ay)
    if (len < half) {
      // De costado: el torso no desaparece, se ve su espesor.
      if (len > 1e-3) {
        ax *= half / len
        ay *= half / len
      } else {
        ax = half * leftSign
        ay = 0
      }
    }
    const tl = torso || 1
    parts[PART.torso] = { ox: smx, oy: smy, ax, ay, bx: ((hmx - smx) / tl) * Math.max(torso, unit * 0.7), by: ((hmy - smy) / tl) * Math.max(torso, unit * 0.7), half, ok: true }
  }

  // Cabeza: elipse centrada entre las orejas.
  {
    const ears = V(KP.earL) >= VISIBLE || V(KP.earR) >= VISIBLE
    const hx = ears ? (X(KP.earL) + X(KP.earR)) / 2 : X(KP.nose)
    const hy = ears ? (Y(KP.earL) + Y(KP.earR)) / 2 : Y(KP.nose)
    let ux = smx - hx
    let uy = smy - hy
    const n = Math.hypot(ux, uy) || 1
    ux /= n
    uy /= n
    const r = unit * 0.2
    // v = −1 arriba de la cabeza, v = 1 en la pera.
    parts[PART.head] = {
      ox: hx - ux * unit * 0.04,
      oy: hy - uy * unit * 0.04,
      ax: uy * r * leftSign,
      ay: -ux * r * leftSign,
      bx: ux * unit * 0.27,
      by: uy * unit * 0.27,
      half: r,
      ok: ears || V(KP.nose) >= VISIBLE,
    }
  }

  for (const [part, i, j, w] of LIMBS) {
    const bx = X(j) - X(i)
    const by = Y(j) - Y(i)
    const len = Math.hypot(bx, by)
    const half = unit * w
    const k = len > 1e-3 ? (half / len) * flip : 0
    parts[part] = {
      ox: X(i),
      oy: Y(i),
      ax: len > 1e-3 ? by * k : half,
      ay: len > 1e-3 ? -bx * k : 0,
      bx,
      by,
      half,
      ok: V(i) >= VISIBLE && V(j) >= VISIBLE && len > unit * 0.06,
    }
  }
  return { parts, unit, side, facing }
}

export interface BodyHit {
  part: number
  u: number
  v: number
  side: 0 | 1
}

/** Orden de prueba: lo que suele quedar adelante va primero. */
const ORDER = [PART.head, PART.foreArmL, PART.foreArmR, PART.upperArmL, PART.upperArmR, PART.torso, PART.shinL, PART.shinR, PART.thighL, PART.thighR]

/**
 * Parte del cuerpo bajo un punto. `slack` (píxeles) perdona la imprecisión del pulso: si el
 * punto cae apenas afuera, cuenta en el borde más cercano.
 */
export function hitBody(f: BodyFrames, x: number, y: number, slack = 0): BodyHit | null {
  let best: BodyHit | null = null
  let bestD = Infinity
  for (const part of ORDER) {
    const p = f.parts[part]
    if (!p.ok) continue
    const dx = x - p.ox
    const dy = y - p.oy
    const det = p.ax * p.by - p.ay * p.bx
    if (Math.abs(det) < 1e-6) continue
    let u = (dx * p.by - dy * p.bx) / det
    let v = (p.ax * dy - p.ay * dx) / det
    if (part === PART.head) {
      const r = Math.hypot(u, v)
      if (r > 1) {
        u /= r
        v /= r
      }
    } else {
      u = Math.max(-1, Math.min(1, u))
      v = Math.max(0, Math.min(1, v))
    }
    const d = Math.hypot(p.ox + u * p.ax + v * p.bx - x, p.oy + u * p.ay + v * p.by - y)
    if (d < 0.75) return { part, u, v, side: f.side }
    if (d <= slack && d < bestD) {
      bestD = d
      best = { part, u, v, side: f.side }
    }
  }
  return best
}

/** Punto en pantalla de una posición guardada en una parte. */
export function partPoint(p: PartFrame, u: number, v: number): [number, number] {
  return [p.ox + u * p.ax + v * p.bx, p.oy + u * p.ay + v * p.by]
}

/** Silueta del cuerpo (para que la pintura no se salga de la persona). */
export function bodyPath(f: BodyFrames): Path2D {
  const path = new Path2D()
  const capsule = (x0: number, y0: number, x1: number, y1: number, r0: number, r1: number) => {
    const a = Math.atan2(y1 - y0, x1 - x0)
    const c = new Path2D()
    c.arc(x0, y0, r0, a + Math.PI / 2, a - Math.PI / 2 + Math.PI * 2)
    c.arc(x1, y1, r1, a - Math.PI / 2, a + Math.PI / 2)
    c.closePath()
    path.addPath(c)
  }
  const h = f.parts[PART.head]
  if (h.ok) {
    const e = new Path2D()
    e.ellipse(h.ox, h.oy, Math.hypot(h.ax, h.ay), Math.hypot(h.bx, h.by), Math.atan2(h.ay, h.ax), 0, Math.PI * 2)
    path.addPath(e)
  }
  const t = f.parts[PART.torso]
  if (t.ok) {
    const r = f.unit * 0.09
    const inset = Math.max(0, 1 - r / t.half)
    // Tres franjas a lo largo dan un torso con hombros redondeados.
    const poly = new Path2D()
    const p = (u: number, v: number) => partPoint(t, u, v)
    const pts = [p(-inset, -0.1), p(inset, -0.1), p(1.02, 0.05), p(0.92, 0.55), p(0.95, 1.08), p(-0.95, 1.08), p(-0.92, 0.55), p(-1.02, 0.05)]
    // Mismo sentido de giro que las cápsulas: así las zonas superpuestas no se anulan.
    if (t.ax * t.by - t.ay * t.bx < 0) pts.reverse()
    pts.forEach(([x, y], i) => (i ? poly.lineTo(x, y) : poly.moveTo(x, y)))
    poly.closePath()
    path.addPath(poly)
  }
  for (const [part, , , w] of LIMBS) {
    const p = f.parts[part]
    if (!p.ok) continue
    const r = f.unit * w
    capsule(p.ox, p.oy, p.ox + p.bx, p.oy + p.by, r * 1.08, r * 0.92)
  }
  return path
}

/** Cuerpo de muñeco (de pie, brazos algo abiertos) para el indicador y los resultados. */
export function dollBody(w: number, h: number, side: 0 | 1): Body {
  // Persona mirando a la cámara: su izquierda está a la derecha de la imagen.
  const pts: [number, number][] = [
    [0.5, 0.115],
    [0.555, 0.11],
    [0.445, 0.11],
    [0.64, 0.225],
    [0.36, 0.225],
    [0.755, 0.36],
    [0.245, 0.36],
    [0.83, 0.485],
    [0.17, 0.485],
    [0.595, 0.505],
    [0.405, 0.505],
    [0.625, 0.715],
    [0.375, 0.715],
    [0.64, 0.92],
    [0.36, 0.92],
  ]
  const b = new Float32Array(KP_COUNT * 3)
  pts.forEach(([x, y], i) => {
    b[i * 3] = (side ? 1 - x : x) * w
    b[i * 3 + 1] = y * h
    b[i * 3 + 2] = 1
  })
  return b
}

// ───────────── Suavizado ─────────────

/**
 * Suaviza los puntos y los adelanta al presente. Quieto: filtra el temblor. En movimiento:
 * sigue de cerca y compensa lo que tardó el reconocimiento.
 */
export class BodyTracker {
  private pos = new Float32Array(KP_COUNT * 3)
  private vel = new Float32Array(KP_COUNT * 2)
  private at = 0
  private seen = -1e9
  private out = new Float32Array(KP_COUNT * 3)

  push(raw: Body, t: number): void {
    const dt = (t - this.at) / 1000
    if (t - this.seen > 500 || dt <= 0) {
      this.pos.set(raw)
      this.vel.fill(0)
    } else {
      const unit = Math.max(20, Math.hypot(raw[KP.shL * 3] - raw[KP.hipL * 3], raw[KP.shL * 3 + 1] - raw[KP.hipL * 3 + 1]))
      for (let i = 0; i < KP_COUNT; i++) {
        this.pos[i * 3 + 2] += (raw[i * 3 + 2] - this.pos[i * 3 + 2]) * 0.6
        for (let c = 0; c < 2; c++) {
          const k = i * 3 + c
          const vi = i * 2 + c
          const pred = this.pos[k] + this.vel[vi] * dt
          const err = raw[k] - pred
          // Cuanto más lejos cae de lo esperado, más se le cree a la medición.
          const g = Math.min(0.9, 0.35 + (Math.abs(err) / unit) * 5)
          this.pos[k] = pred + err * g
          this.vel[vi] += (g * 0.55 * err) / Math.max(dt, 0.016)
          this.vel[vi] *= 0.9
        }
      }
    }
    this.at = t
    this.seen = t
  }

  /** Cuerpo estimado en el instante `t`, o null si hace rato que no se ve. */
  get(t: number, holdMs = 350): Body | null {
    const age = t - this.seen
    if (age > holdMs) return null
    const lead = Math.min(0.12, Math.max(0, (t - this.at) / 1000))
    this.out.set(this.pos)
    for (let i = 0; i < KP_COUNT; i++) {
      this.out[i * 3] += this.vel[i * 2] * lead
      this.out[i * 3 + 1] += this.vel[i * 2 + 1] * lead
    }
    return this.out
  }

  reset(): void {
    this.seen = -1e9
  }
}
