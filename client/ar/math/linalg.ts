// Álgebra lineal mínima para visión por computadora (sin dependencias).
// Matrices 3×3 como arreglos de 9 números en orden fila por fila.

export type M3 = number[]
export type V3 = [number, number, number]

export function mul3(a: M3, b: M3): M3 {
  const o = new Array(9).fill(0)
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++)
      o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]
  return o
}

export function mulV3(m: M3, v: V3): V3 {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ]
}

export function transpose3(m: M3): M3 {
  return [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]
}

export function det3(m: M3): number {
  return (
    m[0] * (m[4] * m[8] - m[5] * m[7]) -
    m[1] * (m[3] * m[8] - m[5] * m[6]) +
    m[2] * (m[3] * m[7] - m[4] * m[6])
  )
}

export function inv3(m: M3): M3 | null {
  const d = det3(m)
  if (Math.abs(d) < 1e-15) return null
  const i = 1 / d
  return [
    (m[4] * m[8] - m[5] * m[7]) * i,
    (m[2] * m[7] - m[1] * m[8]) * i,
    (m[1] * m[5] - m[2] * m[4]) * i,
    (m[5] * m[6] - m[3] * m[8]) * i,
    (m[0] * m[8] - m[2] * m[6]) * i,
    (m[2] * m[3] - m[0] * m[5]) * i,
    (m[3] * m[7] - m[4] * m[6]) * i,
    (m[1] * m[6] - m[0] * m[7]) * i,
    (m[0] * m[4] - m[1] * m[3]) * i,
  ]
}

export function cross(a: V3, b: V3): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

export function norm(a: number[]): number {
  let s = 0
  for (const x of a) s += x * x
  return Math.sqrt(s)
}

/** Rotación más cercana (descomposición polar iterativa). */
export function orthonormalize(m: M3): M3 {
  let x = m.slice()
  for (let k = 0; k < 20; k++) {
    const it = inv3(x)
    if (!it) break
    const itT = transpose3(it)
    const next = x.map((v, i) => 0.5 * (v + itT[i]))
    let diff = 0
    for (let i = 0; i < 9; i++) diff = Math.max(diff, Math.abs(next[i] - x[i]))
    x = next
    if (diff < 1e-12) break
  }
  return x
}

/** Resuelve A·x = b (n×n) por eliminación gaussiana con pivoteo parcial. */
export function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length
  const M = A.map((row, i) => [...row, b[i]])
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r
    if (Math.abs(M[p][c]) < 1e-14) return null
    ;[M[c], M[p]] = [M[p], M[c]]
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c]
      if (f === 0) continue
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]
    }
  }
  const x = new Array(n).fill(0)
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n]
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k]
    x[r] = s / M[r][r]
  }
  return x
}

/** Rotación a partir de un vector de Rodrigues (eje·ángulo). */
export function rodrigues(w: V3): M3 {
  const th = norm(w)
  if (th < 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1]
  const [x, y, z] = [w[0] / th, w[1] / th, w[2] / th]
  const c = Math.cos(th)
  const s = Math.sin(th)
  const C = 1 - c
  return [
    c + x * x * C,
    x * y * C - z * s,
    x * z * C + y * s,
    y * x * C + z * s,
    c + y * y * C,
    y * z * C - x * s,
    z * x * C - y * s,
    z * y * C + x * s,
    c + z * z * C,
  ]
}

/** Matriz de rotación → cuaternión [x, y, z, w]. */
export function matToQuat(m: M3): [number, number, number, number] {
  const tr = m[0] + m[4] + m[8]
  let x: number, y: number, z: number, w: number
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2
    w = 0.25 * s
    x = (m[7] - m[5]) / s
    y = (m[2] - m[6]) / s
    z = (m[3] - m[1]) / s
  } else if (m[0] > m[4] && m[0] > m[8]) {
    const s = Math.sqrt(1 + m[0] - m[4] - m[8]) * 2
    w = (m[7] - m[5]) / s
    x = 0.25 * s
    y = (m[1] + m[3]) / s
    z = (m[2] + m[6]) / s
  } else if (m[4] > m[8]) {
    const s = Math.sqrt(1 + m[4] - m[0] - m[8]) * 2
    w = (m[2] - m[6]) / s
    x = (m[1] + m[3]) / s
    y = 0.25 * s
    z = (m[5] + m[7]) / s
  } else {
    const s = Math.sqrt(1 + m[8] - m[0] - m[4]) * 2
    w = (m[3] - m[1]) / s
    x = (m[2] + m[6]) / s
    y = (m[5] + m[7]) / s
    z = 0.25 * s
  }
  return [x, y, z, w]
}

export function quatToMat(q: [number, number, number, number]): M3 {
  const [x, y, z, w] = q
  return [
    1 - 2 * (y * y + z * z),
    2 * (x * y - z * w),
    2 * (x * z + y * w),
    2 * (x * y + z * w),
    1 - 2 * (x * x + z * z),
    2 * (y * z - x * w),
    2 * (x * z - y * w),
    2 * (y * z + x * w),
    1 - 2 * (x * x + y * y),
  ]
}
