// Pose de la cámara respecto del tablero plano.
//
// Convención de cámara (OpenCV): x a la derecha, y hacia abajo, z hacia adelante.
// Un punto del tablero X (z = 0) se ve en la imagen como u = f·Xc/Zc + cx, con Xc = R·X + t.

import {
  cross,
  inv3,
  mul3,
  mulV3,
  norm,
  orthonormalize,
  rodrigues,
  solve,
  type M3,
  type V3,
} from './linalg'

export type P2 = [number, number]

export interface Intrinsics {
  f: number
  cx: number
  cy: number
}

export interface Pose {
  /** Rotación tablero → cámara (3×3, fila por fila). */
  R: M3
  /** Traslación tablero → cámara (metros). */
  t: V3
}

/**
 * Homografía plano → imagen por DLT normalizada (Hartley). Requiere ≥ 4 puntos.
 * Devuelve H (3×3) con h33 = 1, o null si el sistema está mal condicionado.
 */
export function homography(src: P2[], dst: P2[]): M3 | null {
  const n = src.length
  if (n < 4 || dst.length !== n) return null
  const Ts = normalizer(src)
  const Td = normalizer(dst)
  const s = src.map((p) => apply(Ts, p))
  const d = dst.map((p) => apply(Td, p))
  // Ecuaciones normales del sistema 2n×8 (h33 = 1).
  const AtA = Array.from({ length: 8 }, () => new Array(8).fill(0))
  const Atb = new Array(8).fill(0)
  for (let i = 0; i < n; i++) {
    const [x, y] = s[i]
    const [u, v] = d[i]
    const r1 = [x, y, 1, 0, 0, 0, -u * x, -u * y]
    const r2 = [0, 0, 0, x, y, 1, -v * x, -v * y]
    for (let a = 0; a < 8; a++) {
      Atb[a] += r1[a] * u + r2[a] * v
      for (let b = 0; b < 8; b++) AtA[a][b] += r1[a] * r1[b] + r2[a] * r2[b]
    }
  }
  const h = solve(AtA, Atb)
  if (!h) return null
  const Hn: M3 = [...h, 1]
  const TdInv = inv3(Td)
  if (!TdInv) return null
  const H = mul3(mul3(TdInv, Hn), Ts)
  const k = H[8]
  if (Math.abs(k) < 1e-14) return null
  return H.map((v) => v / k)
}

function normalizer(pts: P2[]): M3 {
  let mx = 0
  let my = 0
  for (const p of pts) {
    mx += p[0]
    my += p[1]
  }
  mx /= pts.length
  my /= pts.length
  let d = 0
  for (const p of pts) d += Math.hypot(p[0] - mx, p[1] - my)
  d /= pts.length
  const s = d > 1e-12 ? Math.SQRT2 / d : 1
  return [s, 0, -s * mx, 0, s, -s * my, 0, 0, 1]
}

function apply(H: M3, p: P2): P2 {
  const w = H[6] * p[0] + H[7] * p[1] + H[8]
  return [(H[0] * p[0] + H[1] * p[1] + H[2]) / w, (H[3] * p[0] + H[4] * p[1] + H[5]) / w]
}

export function applyHomography(H: M3, p: P2): P2 {
  return apply(H, p)
}

/** Pose inicial a partir de la homografía y la focal. */
export function poseFromHomography(H: M3, K: Intrinsics): Pose | null {
  const Kinv: M3 = [1 / K.f, 0, -K.cx / K.f, 0, 1 / K.f, -K.cy / K.f, 0, 0, 1]
  const M = mul3(Kinv, H)
  const m1: V3 = [M[0], M[3], M[6]]
  const m2: V3 = [M[1], M[4], M[7]]
  const m3: V3 = [M[2], M[5], M[8]]
  let lambda = 2 / (norm(m1) + norm(m2))
  // El tablero tiene que quedar delante de la cámara (z > 0).
  if (m3[2] * lambda < 0) lambda = -lambda
  const r1 = m1.map((v) => v * lambda) as V3
  const r2 = m2.map((v) => v * lambda) as V3
  const r3 = cross(r1, r2)
  const t = m3.map((v) => v * lambda) as V3
  const R = orthonormalize([r1[0], r2[0], r3[0], r1[1], r2[1], r3[1], r1[2], r2[2], r3[2]])
  if (!R.every(Number.isFinite) || !t.every(Number.isFinite)) return null
  return { R, t }
}

export function project(pose: Pose, K: Intrinsics, X: V3): P2 {
  const c = mulV3(pose.R, X)
  const z = c[2] + pose.t[2]
  return [K.f * ((c[0] + pose.t[0]) / z) + K.cx, K.f * ((c[1] + pose.t[1]) / z) + K.cy]
}

/** Error cuadrático medio de reproyección (píxeles). */
export function reprojectionRMS(pose: Pose, K: Intrinsics, obj: V3[], img: P2[]): number {
  let s = 0
  for (let i = 0; i < obj.length; i++) {
    const p = project(pose, K, obj[i])
    s += (p[0] - img[i][0]) ** 2 + (p[1] - img[i][1]) ** 2
  }
  return Math.sqrt(s / Math.max(1, obj.length))
}

/**
 * Refina la pose minimizando el error de reproyección (Levenberg-Marquardt,
 * jacobiano analítico). Parámetros: pequeña rotación (Rodrigues) + traslación.
 */
export function refinePose(init: Pose, K: Intrinsics, obj: V3[], img: P2[], iterations = 8): Pose {
  let pose = { R: init.R.slice(), t: [...init.t] as V3 }
  let err = reprojectionRMS(pose, K, obj, img)
  let mu = 1e-3
  for (let it = 0; it < iterations; it++) {
    const JtJ = Array.from({ length: 6 }, () => new Array(6).fill(0))
    const Jtr = new Array(6).fill(0)
    for (let i = 0; i < obj.length; i++) {
      const c = mulV3(pose.R, obj[i])
      const X = c[0] + pose.t[0]
      const Y = c[1] + pose.t[1]
      const Z = c[2] + pose.t[2]
      const iz = 1 / Z
      const u = K.f * X * iz + K.cx
      const v = K.f * Y * iz + K.cy
      const ru = u - img[i][0]
      const rv = v - img[i][1]
      // d(u,v)/d(Xc) para la proyección.
      const du = [K.f * iz, 0, -K.f * X * iz * iz]
      const dv = [0, K.f * iz, -K.f * Y * iz * iz]
      // Perturbación izquierda: Xc' = (I + [w]×)·(R·X) + t → dXc/dw = -[R·X]×.
      const dXdw = [
        [0, c[2], -c[1]],
        [-c[2], 0, c[0]],
        [c[1], -c[0], 0],
      ]
      const Ju = new Array(6)
      const Jv = new Array(6)
      for (let k = 0; k < 3; k++) {
        Ju[k] = du[0] * dXdw[0][k] + du[1] * dXdw[1][k] + du[2] * dXdw[2][k]
        Jv[k] = dv[0] * dXdw[0][k] + dv[1] * dXdw[1][k] + dv[2] * dXdw[2][k]
        Ju[3 + k] = du[k]
        Jv[3 + k] = dv[k]
      }
      for (let a = 0; a < 6; a++) {
        Jtr[a] += Ju[a] * ru + Jv[a] * rv
        for (let b = 0; b < 6; b++) JtJ[a][b] += Ju[a] * Ju[b] + Jv[a] * Jv[b]
      }
    }
    let improved = false
    for (let attempt = 0; attempt < 5; attempt++) {
      const A = JtJ.map((row, i) => row.map((v, j) => (i === j ? v * (1 + mu) + 1e-9 : v)))
      const delta = solve(A, Jtr.map((v) => -v))
      if (!delta) break
      const dR = rodrigues([delta[0], delta[1], delta[2]])
      const cand: Pose = {
        R: orthonormalize(mul3(dR, pose.R)),
        t: [pose.t[0] + delta[3], pose.t[1] + delta[4], pose.t[2] + delta[5]],
      }
      // Ajuste de t por la rotación aplicada a la izquierda: Xc = dR(RX) + t.
      const cerr = reprojectionRMS(cand, K, obj, img)
      if (cerr < err) {
        pose = cand
        err = cerr
        mu = Math.max(1e-7, mu / 3)
        improved = true
        break
      }
      mu *= 8
    }
    if (!improved || err < 1e-6) break
  }
  return pose
}

/** Inversa de la pose: posición y rotación de la cámara en el sistema del tablero. */
export function invertPose(p: Pose): Pose {
  const Rt: M3 = [p.R[0], p.R[3], p.R[6], p.R[1], p.R[4], p.R[7], p.R[2], p.R[5], p.R[8]]
  const t = mulV3(Rt, p.t).map((v) => -v) as V3
  return { R: Rt, t }
}
