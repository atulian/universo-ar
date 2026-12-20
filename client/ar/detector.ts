// Detección de marcadores AprilTag 25h9 + refinamiento subpíxel de esquinas.
// Funciona igual en un Web Worker, en el hilo principal o en Node (pruebas).

import { AR, CV, type ArDetector, type ArMarker } from './vendor/aruco.js'
import { BOARD, DICTIONARY } from '../../shared/board'

export type Px = [number, number]

export interface DetectedMarker {
  id: number
  /** Esquinas refinadas (píxeles): sup-izq, sup-der, inf-der, inf-izq del marcador. */
  corners: [Px, Px, Px, Px]
  /** Bits erróneos tolerados en la lectura (0 = perfecta). */
  hamming: number
}

const BOARD_IDS = new Set(BOARD.map((m) => m.id))

export class MarkerDetector {
  private det: ArDetector
  private w = 0
  private h = 0

  constructor() {
    // Con distancia mínima 9 entre códigos, aceptar hasta 2 bits errados es seguro.
    this.det = new AR.Detector({ dictionaryName: DICTIONARY, maxHammingDistance: 3 })
  }

  private allocate(w: number, h: number): void {
    this.w = w
    this.h = h
    this.det.grey = new CV.Image(w, h, new Uint8ClampedArray(w * h))
    this.det.thres = new CV.Image(w, h, new Uint8ClampedArray(w * h))
    this.det.homography = new CV.Image(49, 49, new Uint8ClampedArray(49 * 49))
    this.det.binary = new Int32Array((w + 2) * (h + 2))
  }

  /** `rgba`: píxeles RGBA (ImageData.data). */
  detect(rgba: Uint8ClampedArray, w: number, h: number): DetectedMarker[] {
    if (w !== this.w || h !== this.h) this.allocate(w, h)
    // js-aruco escribe en binary con índices crecientes; se limpia por las dudas.
    let raw: ArMarker[]
    try {
      raw = this.det.detect({ width: w, height: h, data: rgba })
    } catch {
      return []
    }
    const best = new Map<number, ArMarker>()
    for (const m of raw) {
      if (!BOARD_IDS.has(m.id)) continue
      const prev = best.get(m.id)
      if (!prev || m.hammingDistance < prev.hammingDistance || perimeter(m) > perimeter(prev)) {
        best.set(m.id, m)
      }
    }
    const grey = this.det.grey.data as Uint8ClampedArray
    const out: DetectedMarker[] = []
    for (const m of best.values()) {
      const corners = m.corners.map((c) => [c.x, c.y] as Px) as [Px, Px, Px, Px]
      // El detector usa "centro del píxel = entero"; la proyección usa centro = i + 0.5.
      const refined = refineCorners(grey, w, h, corners).map((c) => [c[0] + 0.5, c[1] + 0.5] as Px)
      out.push({ id: m.id, corners: refined as [Px, Px, Px, Px], hamming: m.hammingDistance })
    }
    return out
  }
}

function perimeter(m: ArMarker): number {
  let p = 0
  for (let i = 0; i < 4; i++) {
    const a = m.corners[i]
    const b = m.corners[(i + 1) % 4]
    p += Math.hypot(b.x - a.x, b.y - a.y)
  }
  return p
}

function sample(img: Uint8ClampedArray, w: number, h: number, x: number, y: number): number {
  if (x < 0 || y < 0 || x >= w - 1 || y >= h - 1) return -1
  const x0 = x | 0
  const y0 = y | 0
  const fx = x - x0
  const fy = y - y0
  const i = y0 * w + x0
  return (
    (img[i] * (1 - fx) + img[i + 1] * fx) * (1 - fy) + (img[i + w] * (1 - fx) + img[i + w + 1] * fx) * fy
  )
}

/**
 * Afina las esquinas ajustando una recta a cada borde del cuadrado negro:
 * a lo largo de cada lado se busca, en la dirección normal, el punto de máximo gradiente
 * (con interpolación parabólica) y las esquinas son las intersecciones de rectas vecinas.
 */
export function refineCorners(
  img: Uint8ClampedArray,
  w: number,
  h: number,
  c: [Px, Px, Px, Px],
): [Px, Px, Px, Px] {
  const lines: { p: Px; d: Px }[] = []
  for (let e = 0; e < 4; e++) {
    const a = c[e]
    const b = c[(e + 1) % 4]
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const len = Math.hypot(dx, dy)
    if (len < 8) return c
    const ux = dx / len
    const uy = dy / len
    const nx = -uy
    const ny = ux
    // El radio de búsqueda no debe alcanzar los bits internos (1/7 del lado).
    const r = Math.max(1.5, Math.min(4, len / 18))
    const samples = Math.max(6, Math.min(24, Math.floor(len / 4)))
    const pts: Px[] = []
    for (let s = 0; s < samples; s++) {
      const t = 0.12 + (0.76 * s) / (samples - 1)
      const px = a[0] + dx * t
      const py = a[1] + dy * t
      let bestG = 0
      let bestO = 0
      const step = 0.5
      const prof: number[] = []
      for (let o = -r - step; o <= r + step + 1e-9; o += step) {
        prof.push(sample(img, w, h, px + nx * o, py + ny * o))
      }
      if (prof.some((v) => v < 0)) continue
      const grads: number[] = []
      for (let k = 1; k < prof.length - 1; k++) grads.push(Math.abs(prof[k + 1] - prof[k - 1]))
      let bi = -1
      for (let k = 0; k < grads.length; k++) {
        if (grads[k] > bestG) {
          bestG = grads[k]
          bi = k
        }
      }
      if (bi <= 0 || bi >= grads.length - 1 || bestG < 12) continue
      const g0 = grads[bi - 1]
      const g1 = grads[bi]
      const g2 = grads[bi + 1]
      const denom = g0 - 2 * g1 + g2
      const sub = Math.abs(denom) > 1e-9 ? (0.5 * (g0 - g2)) / denom : 0
      bestO = -r + (bi + Math.max(-0.5, Math.min(0.5, sub))) * step
      pts.push([px + nx * bestO, py + ny * bestO])
    }
    if (pts.length < 4) return c
    lines.push(fitLine(pts))
  }
  const out: Px[] = []
  for (let i = 0; i < 4; i++) {
    // La esquina i está entre el lado (i-1) y el lado i.
    const p = intersect(lines[(i + 3) % 4], lines[i])
    if (!p || Math.hypot(p[0] - c[i][0], p[1] - c[i][1]) > 4) return c
    out.push(p)
  }
  return out as [Px, Px, Px, Px]
}

function fitLine(pts: Px[]): { p: Px; d: Px } {
  let mx = 0
  let my = 0
  for (const p of pts) {
    mx += p[0]
    my += p[1]
  }
  mx /= pts.length
  my /= pts.length
  let sxx = 0
  let sxy = 0
  let syy = 0
  for (const p of pts) {
    const x = p[0] - mx
    const y = p[1] - my
    sxx += x * x
    sxy += x * y
    syy += y * y
  }
  // Dirección principal (autovector de mayor autovalor de la covarianza).
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy)
  return { p: [mx, my], d: [Math.cos(theta), Math.sin(theta)] }
}

function intersect(l1: { p: Px; d: Px }, l2: { p: Px; d: Px }): Px | null {
  const det = l1.d[0] * l2.d[1] - l1.d[1] * l2.d[0]
  if (Math.abs(det) < 1e-6) return null
  const dx = l2.p[0] - l1.p[0]
  const dy = l2.p[1] - l1.p[1]
  const t = (dx * l2.d[1] - dy * l2.d[0]) / det
  return [l1.p[0] + l1.d[0] * t, l1.p[1] + l1.d[1] * t]
}
