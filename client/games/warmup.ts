// Práctica en este teléfono mientras la sala espera a alguien: corre las mismas reglas que el
// servidor, sin pasar por la red.

import type { GameEvent, GameInput } from '../../shared/protocol'
import type { PlayerInfo } from '../../shared/types'
import type { ServerGame, ServerGameFactory } from '../../server/games/types'

const TICK = 50

export class LocalMatch {
  private game: ServerGame
  private next: number
  private closed = false

  constructor(
    factory: ServerGameFactory,
    modeId: string,
    private players: () => PlayerInfo[],
    private onSnapshot: (t: number, state: unknown) => void,
    private onEvent: (t: number, e: GameEvent) => void,
  ) {
    this.game = factory.create({
      modeId,
      calibration: () => {
        throw new Error('Sin área')
      },
      players: () => this.players(),
      pose: () => undefined,
      ping: () => 0,
      // Como por la red: el evento llega después de que termina la acción.
      emit: (e) => queueMicrotask(() => !this.closed && this.onEvent(this.now(), e)),
      now: () => this.now(),
      random: Math.random,
      end: () => undefined,
    })
    this.game.start()
    this.next = this.now()
  }

  now(): number {
    return performance.now()
  }

  send(playerId: string, input: GameInput): void {
    if (!this.closed) this.game.input(playerId, input)
  }

  update(): void {
    const now = this.now()
    if (this.closed || now < this.next) return
    this.next = Math.max(this.next + TICK, now - TICK)
    this.game.tick(TICK / 1000)
    this.onSnapshot(now, structuredClone(this.game.snapshot()))
  }

  close(): void {
    this.closed = true
  }
}
