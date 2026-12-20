// Tablero de marcadores impreso: el origen físico compartido por todos los teléfonos.
//
// Hoja A4 apaisada con 6 marcadores AprilTag 25h9 (ids 0..5) en una grilla de 3×2.
// Sistema de la hoja: origen en el centro de la grilla, X a la derecha, Y hacia el borde
// superior impreso (donde dice "ARRIBA"), Z saliendo del papel. Unidades: metros.

import type { Vec2 } from './types'

/** Diccionario usado por el detector (nombre en js-aruco2). */
export const DICTIONARY = 'APRILTAG_25h9'

/** Códigos AprilTag 25h9 de los ids 0..5 (5×5 bits, fila por fila, 1 = celda blanca). */
export const MARKER_CODES = [0x155cbf1, 0x1e4d1b6, 0x17b0b68, 0x1eac9cd, 0x12e14ce, 0x3548bb]
export const MARKER_BITS = 5
/** Celdas por lado del cuadrado negro (borde negro de 1 celda + 5 de datos + 1). */
export const MARKER_CELLS = MARKER_BITS + 2

/** Medidas nominales impresas en A4 al 100 % (metros). */
export const MARKER_SIZE = 0.078
export const MARKER_GAP = 0.015
export const BOARD_COLS = 3
export const BOARD_ROWS = 2
export const BOARD_WIDTH = BOARD_COLS * MARKER_SIZE + (BOARD_COLS - 1) * MARKER_GAP // 0.264
export const BOARD_HEIGHT = BOARD_ROWS * MARKER_SIZE + (BOARD_ROWS - 1) * MARKER_GAP // 0.171
export const SHEET_WIDTH = 0.297
export const SHEET_HEIGHT = 0.21

export interface BoardMarker {
  id: number
  /** Centro en el sistema de la hoja (metros, escala nominal). */
  center: Vec2
  /**
   * Esquinas del cuadrado negro en el orden que entrega el detector:
   * superior-izquierda, superior-derecha, inferior-derecha, inferior-izquierda.
   */
  corners: [Vec2, Vec2, Vec2, Vec2]
}

function buildBoard(): BoardMarker[] {
  const out: BoardMarker[] = []
  const h = MARKER_SIZE / 2
  for (let row = 0; row < BOARD_ROWS; row++) {
    for (let col = 0; col < BOARD_COLS; col++) {
      const id = row * BOARD_COLS + col
      const cx = -BOARD_WIDTH / 2 + h + col * (MARKER_SIZE + MARKER_GAP)
      const cy = BOARD_HEIGHT / 2 - h - row * (MARKER_SIZE + MARKER_GAP)
      out.push({
        id,
        center: [cx, cy],
        corners: [
          [cx - h, cy + h],
          [cx + h, cy + h],
          [cx + h, cy - h],
          [cx - h, cy - h],
        ],
      })
    }
  }
  return out
}

export const BOARD: BoardMarker[] = buildBoard()

/** Bits de un marcador como matriz [fila][columna], 1 = blanco. */
export function markerBits(id: number): number[][] {
  const bits = MARKER_CODES[id].toString(2).padStart(MARKER_BITS * MARKER_BITS, '0')
  const rows: number[][] = []
  for (let r = 0; r < MARKER_BITS; r++) {
    rows.push([...bits.slice(r * MARKER_BITS, (r + 1) * MARKER_BITS)].map(Number))
  }
  return rows
}

/**
 * Intensidad (0 negro, 1 blanco) de la hoja en el punto (x, y) en metros, escala nominal.
 * Fuera de los marcadores la hoja es blanca. Se usa para generar imágenes de prueba.
 */
export function boardIntensity(x: number, y: number): number {
  const h = MARKER_SIZE / 2
  for (const m of BOARD) {
    const lx = x - (m.center[0] - h)
    const ly = m.center[1] + h - y
    if (lx < 0 || ly < 0 || lx >= MARKER_SIZE || ly >= MARKER_SIZE) continue
    const cell = MARKER_SIZE / MARKER_CELLS
    const c = Math.floor(lx / cell)
    const r = Math.floor(ly / cell)
    if (c === 0 || r === 0 || c === MARKER_CELLS - 1 || r === MARKER_CELLS - 1) return 0
    return markerBits(m.id)[r - 1][c - 1]
  }
  return 1
}
