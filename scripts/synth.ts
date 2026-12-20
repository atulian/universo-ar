// Render sintético de la hoja con marcadores vista desde una cámara conocida.
// Sirve para probar detección, pose y autocalibración con verdad de referencia exacta,
// y para generar el video de "cámara falsa" de las pruebas E2E.

import { BOARD_WIDTH, SHEET_HEIGHT, SHEET_WIDTH, boardIntensity } from '../shared/board'

export interface SynthCamera {
  width: number
  height: number
  f: number
  /** Rotación tablero → cámara (3×3 fila por fila) y traslación (m). */
  R: number[]
  t: number[]
}

/** Cámara que mira al punto `target` del tablero desde `eye` (ambos en metros, sistema hoja). */
export function lookAtCamera(
  eye: [number, number, number],
  target: [number, number, number],
  width: number,
  height: number,
  hfovLongDeg: number,
  roll = 0,
): SynthCamera {
  const long = Math.max(width, height)
  const f = long / 2 / Math.tan(((hfovLongDeg / 2) * Math.PI) / 180)
  // Ejes de la cámara (x derecha, y abajo, z adelante) expresados en el sistema de la hoja.
  const z = norm(sub(target, eye))
  let upHint: [number, number, number] = [0, 1, 0]
  if (Math.abs(dot(z, upHint)) > 0.95) upHint = [0, 0, 1]
  let y = norm(scale(sub(upHint, scale(z, dot(upHint, z))), -1))
  let x = cross(y, z)
  if (roll) {
    const c = Math.cos(roll)
    const s = Math.sin(roll)
    const nx = add(scale(x, c), scale(y, s))
    const ny = add(scale(x, -s), scale(y, c))
    x = nx
    y = ny
  }
  // Filas de R = ejes de la cámara expresados en el sistema de la hoja.
  const R = [...x, ...y, ...z]
  const t = [-dot(x, eye), -dot(y, eye), -dot(z, eye)]
  return { width, height, f, R, t }
}

function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

/** Devuelve RGBA. `boardWidth` permite simular una impresión a otra escala. */
export function renderBoard(
  cam: SynthCamera,
  opts: { boardWidth?: number; noise?: number; seed?: number; occlude?: (x: number, y: number) => boolean } = {},
): Uint8ClampedArray {
  const { width: W, height: H, f, R, t } = cam
  const k = (opts.boardWidth ?? BOARD_WIDTH) / BOARD_WIDTH
  const cx = W / 2
  const cy = H / 2
  // Centro de la cámara en el sistema de la hoja: C = -Rᵀ t.
  const C = [
    -(R[0] * t[0] + R[3] * t[1] + R[6] * t[2]),
    -(R[1] * t[0] + R[4] * t[1] + R[7] * t[2]),
    -(R[2] * t[0] + R[5] * t[1] + R[8] * t[2]),
  ]
  const out = new Uint8ClampedArray(W * H * 4)
  const rand = rng(opts.seed ?? 7)
  const noise = opts.noise ?? 3
  const ss = [0.25, 0.75]
  for (let v = 0; v < H; v++) {
    for (let u = 0; u < W; u++) {
      let r = 0
      let g = 0
      let b = 0
      for (const sy of ss) {
        for (const sx of ss) {
          const dc = [(u + sx - cx) / f, (v + sy - cy) / f, 1]
          const d = [
            R[0] * dc[0] + R[3] * dc[1] + R[6] * dc[2],
            R[1] * dc[0] + R[4] * dc[1] + R[7] * dc[2],
            R[2] * dc[0] + R[5] * dc[1] + R[8] * dc[2],
          ]
          let cr = 40
          let cg = 40
          let cb = 46
          if (Math.abs(d[2]) > 1e-9) {
            const s = -C[2] / d[2]
            if (s > 0) {
              const X = C[0] + d[0] * s
              const Y = C[1] + d[1] * s
              const nx = X / k
              const ny = Y / k
              // Iluminación suave no uniforme.
              const light = 0.82 + 0.18 * Math.cos(X * 2.1 + 0.4) * Math.cos(Y * 1.7 - 0.3)
              if (opts.occlude?.(X, Y)) {
                cr = 180 * light
                cg = 140 * light
                cb = 120 * light
              } else if (Math.abs(nx) <= SHEET_WIDTH / 2 && Math.abs(ny) <= SHEET_HEIGHT / 2) {
                const i = boardIntensity(nx, ny)
                const val = i ? 236 : 22
                cr = val * light
                cg = val * light
                cb = (val + (i ? 4 : 2)) * light
              } else {
                // Mesa de madera procedural.
                const grain = Math.sin(X * 60 + Math.sin(Y * 9) * 3) * 0.5 + 0.5
                const tone = (0.55 + 0.25 * grain) * light
                cr = 150 * tone
                cg = 100 * tone
                cb = 62 * tone
              }
            }
          }
          r += cr
          g += cg
          b += cb
        }
      }
      const i = (v * W + u) * 4
      const n = (rand() - 0.5) * 2 * noise
      out[i] = r / 4 + n
      out[i + 1] = g / 4 + n
      out[i + 2] = b / 4 + n
      out[i + 3] = 255
    }
  }
  return out
}

function sub(a: number[], b: number[]): [number, number, number] {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
function add(a: number[], b: number[]): [number, number, number] {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}
function scale(a: number[], s: number): [number, number, number] {
  return [a[0] * s, a[1] * s, a[2] * s]
}
function dot(a: number[], b: number[]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
function cross(a: number[], b: number[]): [number, number, number] {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
function norm(a: number[]): [number, number, number] {
  const l = Math.hypot(a[0], a[1], a[2])
  return [a[0] / l, a[1] / l, a[2] / l]
}
