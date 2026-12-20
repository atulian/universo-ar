// Pose de la cámara a partir de los marcadores detectados del tablero.
// Usa las esquinas de TODOS los marcadores visibles: si uno queda tapado, alcanzan los demás.

import { BOARD, BOARD_WIDTH } from '../../shared/board'
import type { DetectedMarker } from './detector'
import { focalFromHomography, type FocalSample } from './math/focal'
import type { V3 } from './math/linalg'
import {
  homography,
  poseFromHomography,
  project,
  refinePose,
  reprojectionRMS,
  type Intrinsics,
  type P2,
  type Pose,
} from './math/pose'

export interface BoardSolution {
  /** Tablero → cámara (convención OpenCV). */
  pose: Pose
  rms: number
  markers: number
  /** Muestra para el estimador de focal (puede ser null si la vista es frontal). */
  focal: FocalSample | null
  /** Ids usados en la solución final. */
  used: number[]
}

/** Correspondencias tablero (metros, z = 0) ↔ imagen. `scale` = ancho real / nominal. */
function correspondences(markers: DetectedMarker[], scale: number) {
  const obj: V3[] = []
  const img: P2[] = []
  const owner: number[] = []
  for (const m of markers) {
    const def = BOARD.find((b) => b.id === m.id)
    if (!def) continue
    for (let k = 0; k < 4; k++) {
      obj.push([def.corners[k][0] * scale, def.corners[k][1] * scale, 0])
      img.push(m.corners[k])
      owner.push(m.id)
    }
  }
  return { obj, img, owner }
}

export function solveBoard(
  markers: DetectedMarker[],
  K: Intrinsics,
  longSide: number,
  boardWidth = BOARD_WIDTH,
  prev?: Pose,
): BoardSolution | null {
  if (markers.length === 0) return null
  const scale = boardWidth / BOARD_WIDTH
  let set = markers
  for (let round = 0; round < 3; round++) {
    const { obj, img, owner } = correspondences(set, scale)
    if (obj.length < 4) return null
    const H = homography(
      obj.map((p) => [p[0], p[1]] as P2),
      img,
    )
    if (!H) return null
    const init = poseFromHomography(H, K)
    if (!init) return null
    // Si hay pose previa y la nueva difiere poco, se parte de la previa (más estable).
    const start = prev && reprojectionRMS(prev, K, obj, img) < reprojectionRMS(init, K, obj, img) ? prev : init
    const pose = refinePose(start, K, obj, img, 10)
    const rms = reprojectionRMS(pose, K, obj, img)
    // Rechazo de marcadores mal leídos: error por marcador muy superior a la mediana.
    if (set.length >= 3) {
      const perMarker = new Map<number, number>()
      for (let i = 0; i < obj.length; i++) {
        const p = project(pose, K, obj[i])
        const e = Math.hypot(p[0] - img[i][0], p[1] - img[i][1])
        perMarker.set(owner[i], Math.max(perMarker.get(owner[i]) ?? 0, e))
      }
      const errs = [...perMarker.values()].sort((a, b) => a - b)
      const median = errs[Math.floor(errs.length / 2)]
      const bad = [...perMarker.entries()].filter(([, e]) => e > Math.max(4, median * 4)).map(([id]) => id)
      if (bad.length && bad.length < set.length) {
        set = set.filter((m) => !bad.includes(m.id))
        continue
      }
    }
    if (pose.t[2] <= 0) return null
    return {
      pose,
      rms,
      markers: set.length,
      focal: focalFromHomography(H, K.cx, K.cy, longSide),
      used: set.map((m) => m.id),
    }
  }
  return null
}
