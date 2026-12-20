// Interfaz que implementa la simulación de cada juego en el servidor.

import type { GameEvent, GameInput } from '../../shared/protocol'
import type { Calibration, GameResult, PlayerInfo, Quat, Vec3 } from '../../shared/types'

export interface GameContext {
  readonly modeId: string
  calibration(): Calibration
  players(): PlayerInfo[]
  /** Última pose conocida del teléfono de un jugador (coordenadas del área). */
  pose(playerId: string): { p: Vec3; q: Quat } | undefined
  /** Latencia de ida y vuelta del jugador (ms). */
  ping(playerId: string): number
  emit(event: GameEvent): void
  now(): number
  random(): number
  /** Termina la partida; la sala pasa a resultados y guarda récords. */
  end(result: Pick<GameResult, 'outcome' | 'teamScore' | 'lines'>): void
}

export interface ServerGame {
  start(): void
  tick(dt: number): void
  input(playerId: string, input: GameInput): void
  snapshot(): unknown
  playerJoined(playerId: string): void
  playerLeft(playerId: string): void
  calibrationChanged?(): void
  dispose?(): void
}

export interface ServerGameFactory {
  id: string
  /** Permite entrar a una partida ya empezada. */
  dropIn: boolean
  create(ctx: GameContext): ServerGame
}
