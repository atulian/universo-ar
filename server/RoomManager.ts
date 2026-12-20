// Alta, búsqueda y baja de salas. Mantiene el índice jugador → sala.

import { randomInt } from 'node:crypto'
import type { ErrorCode } from '../shared/protocol'
import type { GameResult } from '../shared/types'
import { getGame, getMode } from '../shared/games'
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '../shared/validate'
import { getServerGame } from './games'
import { Room, type Peer } from './Room'
import type { RecordStore } from './records'

export interface RoomManagerOptions {
  records: RecordStore
  graceMs?: number
  now?: () => number
  random?: () => number
}

export class RoomManager {
  readonly rooms = new Map<string, Room>()
  private byPlayer = new Map<string, Room>()

  constructor(private opts: RoomManagerOptions) {}

  roomOf(playerId: string): Room | undefined {
    const room = this.byPlayer.get(playerId)
    if (room && (room.closed || !room.has(playerId))) {
      this.byPlayer.delete(playerId)
      return undefined
    }
    return room
  }

  create(peer: Peer, gameId: string, modeId?: string): Room | ErrorCode {
    const game = getGame(gameId)
    if (!game || game.status !== 'available' || !getServerGame(gameId)) return 'UNKNOWN_GAME'
    this.leaveCurrent(peer)
    const code = this.newCode()
    const room = new Room(code, peer, game.id, getMode(game, modeId ?? '').id, {
      onEmpty: (r) => this.rooms.delete(r.code),
      onPlayerRemoved: (r, id) => {
        if (this.byPlayer.get(id) === r) this.byPlayer.delete(id)
      },
      onResult: (r, result) => this.saveRecords(r, result),
      now: this.opts.now ?? Date.now,
      random: this.opts.random ?? Math.random,
      graceMs: this.opts.graceMs,
    })
    this.rooms.set(code, room)
    this.byPlayer.set(peer.playerId, room)
    room.queueBroadcast()
    return room
  }

  join(peer: Peer, code: string): Room | ErrorCode {
    const room = this.rooms.get(code)
    if (!room || room.closed) return 'ROOM_NOT_FOUND'
    if (this.roomOf(peer.playerId) !== room) this.leaveCurrent(peer)
    const err = room.join(peer)
    if (err) return err
    this.byPlayer.set(peer.playerId, room)
    return room
  }

  private leaveCurrent(peer: Peer): void {
    const current = this.roomOf(peer.playerId)
    if (current) current.remove(peer.playerId, 'left')
  }

  private newCode(): string {
    for (let attempt = 0; attempt < 1000; attempt++) {
      let code = ''
      for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
        code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)]
      }
      if (!this.rooms.has(code)) return code
    }
    throw new Error('No hay códigos de sala libres')
  }

  private saveRecords(room: Room, result: GameResult): void {
    const players = result.lines.length
    for (const line of result.lines) {
      if (line.score <= 0) continue
      this.opts.records.add({
        name: line.name,
        score: line.score,
        gameId: result.gameId,
        modeId: result.modeId,
        players,
        date: Date.now(),
      })
    }
    void room
  }

  closeAll(): void {
    for (const room of [...this.rooms.values()]) room.close()
  }

  stats(): { rooms: number; players: number } {
    let players = 0
    for (const r of this.rooms.values()) players += r.seats.size
    return { rooms: this.rooms.size, players }
  }
}
