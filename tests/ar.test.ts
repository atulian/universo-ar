// Pruebas del motor AR: matemática de pose, autocalibración de focal, detección sobre
// imágenes sintéticas con verdad de referencia y transformaciones del área de juego.

import { describe, expect, it } from 'vitest'
import { BOARD, BOARD_WIDTH } from '../shared/board'
import { areaToMarker, fitRectangle, markerToArea, wallRotationFromUp } from '../shared/area'
import { homography, poseFromHomography, project, refinePose, type Intrinsics, type Pose } from '../client/ar/math/pose'
import { FocalEstimator, focalFromHomography } from '../client/ar/math/focal'
import { MarkerDetector } from '../client/ar/detector'
import { solveBoard } from '../client/ar/boardPose'
import type { V3 } from '../client/ar/math/linalg'
import { OneEuroVec } from '../client/ar/math/filters'
import { lookAtCamera, renderBoard, type SynthCamera } from '../scripts/synth'

function camPose(cam: SynthCamera): Pose {
  return { R: cam.R, t: cam.t as V3 }
}

function rotErrDeg(a: number[], b: number[]): number {
  // ángulo de Rᵃ·(Rᵇ)ᵀ
  let tr = 0
  for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) tr += a[i * 3 + k] * b[i * 3 + k]
  return (Math.acos(Math.max(-1, Math.min(1, (tr - 1) / 2))) * 180) / Math.PI
}

function camCenter(p: Pose): V3 {
  const R = p.R
  const t = p.t
  return [
    -(R[0] * t[0] + R[3] * t[1] + R[6] * t[2]),
    -(R[1] * t[0] + R[4] * t[1] + R[7] * t[2]),
    -(R[2] * t[0] + R[5] * t[1] + R[8] * t[2]),
  ]
}

const VIEWS: { eye: V3; target: V3; roll?: number }[] = [
  { eye: [0, -0.35, 0.45], target: [0, 0, 0] },
  { eye: [0.3, -0.3, 0.35], target: [0.02, 0.01, 0] },
  { eye: [-0.4, -0.1, 0.3], target: [0, 0, 0], roll: 0.3 },
  { eye: [0.05, -0.55, 0.3], target: [0, 0.03, 0] },
  { eye: [0.2, 0.25, 0.5], target: [0, 0, 0], roll: -0.5 },
]

describe('matemática de pose', () => {
  it('recupera la pose desde correspondencias con ruido subpíxel', () => {
    let seed = 3
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.6
    for (const v of VIEWS) {
      const cam = lookAtCamera(v.eye, v.target, 960, 540, 67, v.roll)
      const K: Intrinsics = { f: cam.f, cx: 480, cy: 270 }
      const truth = camPose(cam)
      const obj: V3[] = BOARD.flatMap((m) => m.corners.map((c) => [c[0], c[1], 0] as V3))
      const img = obj.map((X) => {
        const p = project(truth, K, X)
        return [p[0] + rnd(), p[1] + rnd()] as [number, number]
      })
      const H = homography(
        obj.map((p) => [p[0], p[1]] as [number, number]),
        img,
      )!
      const pose = refinePose(poseFromHomography(H, K)!, K, obj, img)
      expect(rotErrDeg(pose.R, truth.R)).toBeLessThan(0.3)
      const c1 = camCenter(pose)
      const c2 = camCenter(truth)
      expect(Math.hypot(c1[0] - c2[0], c1[1] - c2[1], c1[2] - c2[2])).toBeLessThan(0.004)
    }
  })
})

describe('autocalibración de focal', () => {
  it('estima la focal de vistas inclinadas con error < 3 %', () => {
    for (const fov of [55, 67, 78]) {
      const est = new FocalEstimator()
      for (const v of VIEWS) {
        const cam = lookAtCamera(v.eye, v.target, 960, 540, fov, v.roll)
        const K: Intrinsics = { f: cam.f, cx: 480, cy: 270 }
        const obj = BOARD.flatMap((m) => m.corners.map((c) => [c[0], c[1], 0] as V3))
        const img = obj.map((X) => project(camPose(cam), K, X))
        const H = homography(
          obj.map((p) => [p[0], p[1]] as [number, number]),
          img,
        )!
        for (let i = 0; i < 3; i++) est.add(focalFromHomography(H, 480, 270, 960))
      }
      const fTrue = 0.5 / Math.tan(((fov / 2) * Math.PI) / 180)
      expect(Math.abs(est.value - fTrue) / fTrue).toBeLessThan(0.03)
    }
  })

  it('ignora vistas frontales (sin información de perspectiva)', () => {
    const cam = lookAtCamera([0, -0.0001, 0.5], [0, 0, 0], 960, 540, 60)
    const K: Intrinsics = { f: cam.f, cx: 480, cy: 270 }
    const obj = BOARD.flatMap((m) => m.corners.map((c) => [c[0], c[1], 0] as V3))
    const img = obj.map((X) => project(camPose(cam), K, X))
    const H = homography(
      obj.map((p) => [p[0], p[1]] as [number, number]),
      img,
    )!
    const est = new FocalEstimator()
    const before = est.value
    for (let i = 0; i < 10; i++) est.add(focalFromHomography(H, 480, 270, 960))
    expect(est.value).toBe(before)
  })
})

describe('detección sobre imágenes sintéticas', () => {
  const detector = new MarkerDetector()

  it('detecta los 6 marcadores con esquinas precisas y en el orden del tablero', () => {
    for (const v of VIEWS.slice(0, 4)) {
      const cam = lookAtCamera(v.eye, v.target, 640, 480, 67, v.roll)
      const rgba = renderBoard(cam, { seed: 11 })
      const found = detector.detect(rgba, 640, 480)
      expect(found.map((m) => m.id).sort()).toEqual([0, 1, 2, 3, 4, 5])
      const K: Intrinsics = { f: cam.f, cx: 320, cy: 240 }
      let maxErr = 0
      for (const m of found) {
        const def = BOARD.find((b) => b.id === m.id)!
        m.corners.forEach((c, k) => {
          const p = project(camPose(cam), K, [def.corners[k][0], def.corners[k][1], 0])
          maxErr = Math.max(maxErr, Math.hypot(p[0] - c[0], p[1] - c[1]))
        })
      }
      expect(maxErr).toBeLessThan(1.0)
    }
  })

  it('calcula la pose de la cámara desde la imagen (error < 1 cm y < 1°)', () => {
    for (const v of VIEWS.slice(0, 4)) {
      const cam = lookAtCamera(v.eye, v.target, 640, 480, 67, v.roll)
      const found = detector.detect(renderBoard(cam, { seed: 5 }), 640, 480)
      const K: Intrinsics = { f: cam.f, cx: 320, cy: 240 }
      const sol = solveBoard(found, K, 640)!
      expect(sol).toBeTruthy()
      expect(sol.rms).toBeLessThan(1)
      expect(rotErrDeg(sol.pose.R, cam.R)).toBeLessThan(1)
      const c1 = camCenter(sol.pose)
      const c2 = camCenter(camPose(cam))
      expect(Math.hypot(c1[0] - c2[0], c1[1] - c2[1], c1[2] - c2[2])).toBeLessThan(0.01)
    }
  })

  it('sigue funcionando con marcadores tapados (mano sobre la hoja)', () => {
    const cam = lookAtCamera([0.1, -0.35, 0.4], [0, 0, 0], 640, 480, 67)
    // Tapa toda la mitad derecha de la hoja.
    const rgba = renderBoard(cam, { occlude: (x) => x > 0.03 })
    const found = detector.detect(rgba, 640, 480)
    expect(found.length).toBeGreaterThanOrEqual(2)
    expect(found.length).toBeLessThan(6)
    const sol = solveBoard(found, { f: cam.f, cx: 320, cy: 240 }, 640)!
    const c1 = camCenter(sol.pose)
    const c2 = camCenter(camPose(cam))
    expect(Math.hypot(c1[0] - c2[0], c1[1] - c2[1], c1[2] - c2[2])).toBeLessThan(0.015)
  })

  it('autocalibra la focal a partir de imágenes reales del detector', () => {
    const fovTrue = 72
    const est = new FocalEstimator()
    for (let i = 0; i < 3; i++) {
      for (const v of VIEWS.slice(0, 4)) {
        const cam = lookAtCamera(v.eye, v.target, 640, 480, fovTrue, v.roll)
        const found = detector.detect(renderBoard(cam, { seed: 20 + i }), 640, 480)
        // Se resuelve con la focal actual del estimador (como en el teléfono).
        const sol = solveBoard(found, { f: est.value * 640, cx: 320, cy: 240 }, 640)
        est.add(sol?.focal ?? null)
      }
    }
    const fTrue = 0.5 / Math.tan(((fovTrue / 2) * Math.PI) / 180)
    expect(Math.abs(est.value - fTrue) / fTrue).toBeLessThan(0.05)
  })

  it('dos cámaras distintas ubican el mismo punto físico en el mismo lugar', () => {
    // Punto físico de la mesa (8 cm a la derecha y 5 cm "abajo" del centro de la hoja, 4 cm de alto).
    const P: V3 = [0.08, -0.05, 0.04]
    const results = [VIEWS[0], VIEWS[2]].map((v) => {
      const cam = lookAtCamera(v.eye, v.target, 640, 480, 67, v.roll)
      const found = detector.detect(renderBoard(cam), 640, 480)
      const K: Intrinsics = { f: cam.f, cx: 320, cy: 240 }
      const sol = solveBoard(found, K, 640)!
      // Dónde dibuja cada teléfono el punto P (según su pose estimada) vs dónde está realmente.
      const drawn = project(sol.pose, K, P)
      const real = project(camPose(cam), K, P)
      return Math.hypot(drawn[0] - real[0], drawn[1] - real[1])
    })
    for (const errPx of results) expect(errPx).toBeLessThan(2)
  })
})

describe('área de juego', () => {
  it('ajusta un rectángulo a 4 toques en cualquier orden', () => {
    const rot = 0.3
    const c = Math.cos(rot)
    const s = Math.sin(rot)
    const pts = [
      [-0.4, -0.25],
      [0.4, -0.25],
      [0.4, 0.25],
      [-0.4, 0.25],
    ].map(([x, y]) => [0.05 + x * c - y * s, 0.02 + x * s + y * c] as [number, number])
    const shuffled = [pts[2], pts[0], pts[3], pts[1]]
    const r = fitRectangle(shuffled)
    expect(r.center[0]).toBeCloseTo(0.05, 4)
    expect(r.center[1]).toBeCloseTo(0.02, 4)
    expect(r.size[0]).toBeCloseTo(0.8, 3)
    expect(r.size[1]).toBeCloseTo(0.5, 3)
    expect(Math.abs(Math.sin(r.rotation - rot))).toBeLessThan(1e-6)
  })

  it('las transformaciones hoja ⇄ área son inversas y la normal es Y', () => {
    const cal = { center: [0.1, -0.05] as [number, number], rotation: 0.7 }
    const p: V3 = [0.2, 0.3, 0.05]
    const a = markerToArea(cal, p)
    const back = areaToMarker(cal, a)
    back.forEach((v, i) => expect(v).toBeCloseTo(p[i], 10))
    // Un punto sobre la normal de la hoja tiene Y de área = altura.
    expect(markerToArea(cal, [0.1, -0.05, 0.07])[1]).toBeCloseTo(0.07, 10)
  })

  it('en una pared deja el -Z del área apuntando hacia arriba', () => {
    const up: [number, number] = [Math.sin(0.4), Math.cos(0.4)]
    const rot = wallRotationFromUp(up)
    const cal = { center: [0, 0] as [number, number], rotation: rot }
    // "Arriba" en la hoja (dirección up) expresado en el área debe ser -Z.
    const a = markerToArea(cal, [up[0], up[1], 0])
    expect(a[2]).toBeCloseTo(-1, 6)
    expect(a[0]).toBeCloseTo(0, 6)
  })
})

describe('filtro One Euro', () => {
  it('reduce el temblor en reposo y sigue el movimiento rápido', () => {
    const f = new OneEuroVec(1.2, 6)
    let seed = 1
    const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.004
    let rawVar = 0
    let filtVar = 0
    for (let i = 0; i < 300; i++) {
      const raw = [0.3 + noise(), noise(), 0.5 + noise()]
      const out = f.filter(raw, 1 / 30)
      if (i > 30) {
        rawVar += (raw[0] - 0.3) ** 2
        filtVar += (out[0] - 0.3) ** 2
      }
    }
    expect(filtVar).toBeLessThan(rawVar * 0.25)
    // Movimiento rápido de 0.5 m/s: el retraso queda por debajo de 2 cm.
    let x = 0.3
    let last = [0, 0, 0]
    for (let i = 0; i < 30; i++) {
      x += 0.5 / 30
      last = f.filter([x, 0, 0.5], 1 / 30)
    }
    expect(x - last[0]).toBeLessThan(0.02)
  })
})

it('el tablero mide lo esperado', () => {
  expect(BOARD_WIDTH).toBeCloseTo(0.264, 6)
})
