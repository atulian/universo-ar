// Interfaz que implementa cada juego en el cliente.

import type { GameEvent, GameInput } from '../../shared/protocol'
import type { Calibration, Quat, RoomState, Vec3 } from '../../shared/types'
import type { Quaternion } from 'three'
import type { Engine } from '../engine/Engine'

/** Cámara libre: para los juegos que no usan la hoja. */
export interface FreeHost {
  video: HTMLVideoElement
  view(): 'none' | 'ar' | 'virtual'
  facing(): 'environment' | 'user'
  flip(): Promise<void>
  /** Hacia dónde apunta el teléfono (null si no hay giroscopio o falta el permiso). */
  gyro(): Quaternion | null
  askGyro(): Promise<boolean>
  /** El juego dice cuándo este teléfono ya puede jugar. */
  setReady(fn: () => boolean): void
}

export interface GameContext {
  engine: Engine
  playerId: string
  room(): RoomState
  calibration(): Calibration
  send(input: GameInput): void
  serverNow(): number
  /** El teléfono ve la hoja (o está en modo sin cámara). */
  hasPose(): boolean
  free?: FreeHost
}

export interface PointerInput {
  kind: 'down' | 'move' | 'up' | 'cancel'
  x: number
  y: number
  id: number
}

export interface ClientGame {
  onSnapshot(serverTime: number, state: unknown): void
  onEvent(serverTime: number, event: GameEvent): void
  onPoses(poses: Record<string, { p: Vec3; q: Quat }>): void
  /** Devuelve true si el juego usó el toque (si no, la vista sin cámara lo usa para orbitar). */
  onPointer(p: PointerInput): boolean
  onCalibration(cal: Calibration): void
  update(dt: number, time: number): void
  dispose(): void
}

/** Pequeño observable para que la interfaz React lea el estado del juego. */
export class HudStore<T extends object> {
  private subs = new Set<() => void>()
  constructor(public state: T) {}
  set(patch: Partial<T>): void {
    let changed = false
    for (const k in patch) {
      if (this.state[k] !== patch[k]) {
        changed = true
        break
      }
    }
    if (!changed) return
    this.state = { ...this.state, ...patch }
    for (const fn of this.subs) fn()
  }
  subscribe = (fn: () => void): (() => void) => {
    this.subs.add(fn)
    return () => this.subs.delete(fn)
  }
  get = (): T => this.state
}
