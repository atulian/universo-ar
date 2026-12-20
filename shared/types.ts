// Tipos comunes a cliente y servidor.

export type Vec2 = [number, number]
export type Vec3 = [number, number, number]
export type Quat = [number, number, number, number]

export type Surface = 'table' | 'wall' | 'ceiling'

export const SURFACE_LABEL: Record<Surface, string> = {
  table: 'Mesa',
  wall: 'Pared',
  ceiling: 'Techo',
}

/**
 * Calibración del área de juego, expresada en el sistema de la HOJA (marcador):
 * origen en el centro de la hoja, X a la derecha, Y hacia el borde superior impreso,
 * Z saliendo del papel. Unidades: metros.
 *
 * El área de juego tiene su propio sistema: origen en `center`, Y = normal de la
 * superficie (hacia los jugadores), X girado `rotation` radianes desde el X de la hoja.
 */
export interface Calibration {
  surface: Surface
  /** Ancho real impreso del tablero completo (metros). A4 al 100 % = 0.261. */
  boardWidth: number
  /** Centro del área en el plano de la hoja (metros). */
  center: Vec2
  /** Ancho (eje X del área) y profundidad (eje Z del área) en metros. */
  size: Vec2
  /** Rotación del área en el plano de la hoja (radianes). */
  rotation: number
  /** Gravedad expresada en coordenadas del área (vector unitario). */
  gravity: Vec3
  /** Se incrementa en cada recalibración. */
  version: number
}

export type RoomPhase = 'lobby' | 'calibrating' | 'playing' | 'results'

export interface PlayerProfile {
  name: string
  avatar: string
  color: string
}

export interface PlayerInfo extends PlayerProfile {
  id: string
  characterId: string
  ready: boolean
  connected: boolean
  /** El teléfono ve el marcador y tiene la calibración aplicada. */
  aligned: boolean
  /** Calidad de seguimiento 0..1 informada por el cliente. */
  trackingQuality: number
  ping: number
  joinedAt: number
}

export interface RoomState {
  code: string
  hostId: string
  phase: RoomPhase
  gameId: string
  modeId: string
  maxPlayers: number
  players: PlayerInfo[]
  calibration: Calibration | null
  /** Número de partida dentro de la sala (revanchas). */
  round: number
  createdAt: number
  lastResult: GameResult | null
}

export interface ScoreLine {
  playerId: string
  name: string
  color: string
  score: number
  stats: Record<string, number>
}

export interface GameResult {
  gameId: string
  modeId: string
  round: number
  outcome: 'victory' | 'defeat' | 'finished'
  teamScore: number
  durationMs: number
  lines: ScoreLine[]
}

export interface RecordEntry {
  name: string
  score: number
  gameId: string
  modeId: string
  players: number
  date: number
}
