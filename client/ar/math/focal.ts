// Autocalibración de la distancia focal a partir de homografías del tablero plano.
//
// Con el punto principal en el centro de la imagen y píxeles cuadrados, cada homografía
// H' (imagen centrada) cumple dos restricciones sobre ω = diag(1/f², 1/f², 1):
//   h1ᵀ ω h2 = 0              (r1 ⟂ r2)
//   h1ᵀ ω h1 = h2ᵀ ω h2       (|r1| = |r2|)
// Ambas son lineales en w = f². Cuando la vista es casi frontal no aportan información
// (los términos de perspectiva tienden a cero), por eso cada cuadro pesa según su inclinación.

import type { M3 } from './linalg'

export interface FocalSample {
  /** f / lado largo de la imagen (independiente de la resolución). */
  fNorm: number
  weight: number
}

/** Estimación de un cuadro. `H` va del plano (metros) a píxeles, con cx, cy el centro. */
export function focalFromHomography(H: M3, cx: number, cy: number, longSide: number): FocalSample | null {
  // H' = T·H con T trasladando el punto principal al origen.
  const h11 = H[0] - cx * H[6]
  const h12 = H[1] - cx * H[7]
  const h21 = H[3] - cy * H[6]
  const h22 = H[4] - cy * H[7]
  const h31 = H[6]
  const h32 = H[7]
  // Normaliza para que la escala arbitraria de H no cambie los pesos.
  const s = Math.hypot(h11, h12, h21, h22)
  if (s < 1e-12) return null
  const k = 1 / s
  const a1 = (h11 * h12 + h21 * h22) * k * k
  const a2 = (h11 * h11 + h21 * h21 - h12 * h12 - h22 * h22) * k * k
  // Los términos de perspectiva se expresan en unidades de "lado largo" para que el peso
  // no dependa de la resolución de procesamiento.
  const L = longSide
  const b1 = h31 * h32 * k * k * L * L
  const b2 = (h31 * h31 - h32 * h32) * k * k * L * L
  const bb = b1 * b1 + b2 * b2
  if (bb < 1e-10) return null
  const wNorm = -(a1 * b1 + a2 * b2) / bb // = (f/L)²
  if (!(wNorm > 0)) return null
  const fNorm = Math.sqrt(wNorm)
  return { fNorm, weight: bb }
}

/** Rango plausible: campo visual del lado largo entre 40° y 100°. */
export const F_NORM_MIN = 0.5 / Math.tan((100 / 2) * (Math.PI / 180))
export const F_NORM_MAX = 0.5 / Math.tan((40 / 2) * (Math.PI / 180))
/** Valor inicial típico de la cámara principal de un teléfono (≈ 67° en el lado largo). */
export const F_NORM_DEFAULT = 0.5 / Math.tan((67 / 2) * (Math.PI / 180))

/**
 * Acumula estimaciones por cuadro y entrega una mediana ponderada robusta.
 * Ignora cuadros casi frontales y valores fuera de rango.
 */
export class FocalEstimator {
  private samples: FocalSample[] = []
  private totalWeight = 0
  value = F_NORM_DEFAULT
  locked = false

  constructor(
    private minWeight = 0.004,
    private maxSamples = 240,
    private confidentWeight = 1.2,
  ) {}

  reset(initial = F_NORM_DEFAULT): void {
    this.samples = []
    this.totalWeight = 0
    this.value = initial
    this.locked = false
  }

  /** Confianza 0..1 según la información acumulada. */
  get confidence(): number {
    return Math.min(1, this.totalWeight / this.confidentWeight)
  }

  add(sample: FocalSample | null): void {
    if (!sample || this.locked) return
    if (sample.weight < this.minWeight) return
    if (sample.fNorm < F_NORM_MIN || sample.fNorm > F_NORM_MAX) return
    // Limita el peso de un solo cuadro para que ninguno domine.
    const w = Math.min(sample.weight, 0.08)
    this.samples.push({ fNorm: sample.fNorm, weight: w })
    this.totalWeight += w
    if (this.samples.length > this.maxSamples) {
      const old = this.samples.shift()!
      this.totalWeight -= old.weight
    }
    if (this.samples.length >= 5) this.value = weightedMedian(this.samples)
  }
}

function weightedMedian(s: FocalSample[]): number {
  const sorted = [...s].sort((a, b) => a.fNorm - b.fNorm)
  const total = sorted.reduce((a, x) => a + x.weight, 0)
  let acc = 0
  for (const x of sorted) {
    acc += x.weight
    if (acc >= total / 2) return x.fNorm
  }
  return sorted[sorted.length - 1].fNorm
}
