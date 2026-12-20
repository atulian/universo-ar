// Protocolo de red. Todos los mensajes son JSON con un campo `t` (tipo).
// Las posiciones viajan SIEMPRE en coordenadas del área de juego (metros).

import type { Calibration, PlayerProfile, Quat, RoomState, Vec3 } from './types'

export const PROTOCOL_VERSION = 1
export const MAX_MESSAGE_BYTES = 16 * 1024
export const SERVER_TICK_HZ = 20
export const POSE_RELAY_HZ = 10
export const RECONNECT_GRACE_MS = 60_000

// ───────────── Cliente → Servidor ─────────────

export type ClientMessage =
  | { t: 'hello'; v: number; playerId?: string; token?: string; profile: PlayerProfile }
  | { t: 'ping'; c: number }
  | { t: 'profile'; profile: PlayerProfile }
  | { t: 'room:create'; gameId: string; modeId?: string }
  | { t: 'room:join'; code: string }
  | { t: 'room:leave' }
  | { t: 'room:close' }
  | { t: 'room:kick'; playerId: string }
  | { t: 'room:game'; gameId: string; modeId: string }
  | { t: 'room:character'; characterId: string }
  | { t: 'room:ready'; ready: boolean }
  | { t: 'room:calibrate' }
  | { t: 'room:start' }
  | { t: 'room:rematch' }
  | { t: 'room:lobby' }
  | { t: 'calib:set'; calibration: Omit<Calibration, 'version'> }
  | { t: 'calib:status'; aligned: boolean; quality: number }
  | { t: 'pose'; p: Vec3; q: Quat }
  | { t: 'input'; seq: number; input: GameInput }

/** Entradas de juego. Cada juego interpreta las suyas; el servidor valida. */
export type GameInput =
  | { k: 'grab'; id: string }
  | { k: 'drag'; id: string; x: number; z: number }
  | { k: 'release'; id: string }
  | { k: 'ping'; x: number; z: number }
  | { k: 'shoot'; o: Vec3; d: Vec3; w?: string }
  | { k: 'action'; a: string; data?: number[] }

// ───────────── Servidor → Cliente ─────────────

export type ServerMessage =
  | { t: 'welcome'; playerId: string; token: string; serverTime: number; v: number }
  | { t: 'pong'; c: number; s: number }
  | { t: 'room'; room: RoomState; you: string }
  | { t: 'room:closed'; reason: 'host-closed' | 'empty' | 'kicked' | 'left' }
  | { t: 'error'; code: ErrorCode; message: string }
  | { t: 'snap'; tick: number; time: number; state: unknown }
  | { t: 'event'; time: number; event: GameEvent }
  | { t: 'poses'; time: number; poses: Record<string, { p: Vec3; q: Quat }> }

export type ErrorCode =
  | 'BAD_MESSAGE'
  | 'VERSION'
  | 'RATE_LIMIT'
  | 'ROOM_NOT_FOUND'
  | 'ROOM_FULL'
  | 'IN_PROGRESS'
  | 'NOT_HOST'
  | 'NOT_IN_ROOM'
  | 'BAD_STATE'
  | 'NOT_READY'
  | 'UNKNOWN_GAME'

export const ERROR_TEXT: Record<ErrorCode, string> = {
  BAD_MESSAGE: 'Mensaje inválido.',
  VERSION: 'La versión de la app no coincide con el servidor. Recargá la página.',
  RATE_LIMIT: 'Demasiadas acciones seguidas.',
  ROOM_NOT_FOUND: 'No existe una sala con ese código.',
  ROOM_FULL: 'La sala está llena.',
  IN_PROGRESS: 'La partida ya empezó.',
  NOT_HOST: 'Solo el anfitrión puede hacer eso.',
  NOT_IN_ROOM: 'No estás en una sala.',
  BAD_STATE: 'No se puede hacer eso ahora.',
  NOT_READY: 'Faltan jugadores por confirmar.',
  UNKNOWN_GAME: 'Ese juego no está disponible.',
}

/** Eventos de juego (instantáneos, para efectos y sonido). */
export interface GameEvent {
  k: string
  by?: string
  [key: string]: unknown
}
