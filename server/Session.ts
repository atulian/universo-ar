// Una conexión WebSocket: identidad, límite de mensajes, validación y despacho.

import type { WebSocket } from 'ws'
import {
  ERROR_TEXT,
  PROTOCOL_VERSION,
  type ClientMessage,
  type ErrorCode,
  type ServerMessage,
} from '../shared/protocol'
import type { PlayerProfile } from '../shared/types'
import { AVATARS, PLAYER_COLORS } from '../shared/characters'
import { color, isObj, oneOf, roomCode, str } from '../shared/validate'
import { newPlayerId, tokenFor, verifyToken } from './identity'
import type { Peer } from './Room'
import type { RoomManager } from './RoomManager'

const RATE_PER_SEC = 60
const RATE_BURST = 120

export function sanitizeProfile(raw: unknown): PlayerProfile {
  const p = isObj(raw) ? raw : {}
  const name = str(p.name, 16) || 'Jugador'
  return {
    name,
    avatar: oneOf(p.avatar, AVATARS) ?? AVATARS[0],
    color: color(p.color) ?? PLAYER_COLORS[0],
  }
}

export class Session implements Peer {
  playerId = ''
  profile: PlayerProfile = sanitizeProfile({})
  rtt = 120
  private tokens = RATE_BURST
  private lastRefill = Date.now()
  private pingSentAt = 0
  private alive = true

  constructor(
    private ws: WebSocket,
    private rooms: RoomManager,
    private onReplace: (playerId: string, session: Session) => void,
  ) {
    ws.on('message', (data, isBinary) => {
      if (isBinary) return this.error('BAD_MESSAGE')
      this.onMessage(data.toString())
    })
    ws.on('pong', () => {
      this.alive = true
      if (this.pingSentAt) {
        const sample = Date.now() - this.pingSentAt
        this.rtt = this.rtt * 0.7 + sample * 0.3
      }
    })
    ws.on('close', () => this.onClose())
    ws.on('error', () => this.onClose())
  }

  /** Latido: mide RTT y corta conexiones muertas. */
  heartbeat(): void {
    if (!this.alive) {
      this.ws.terminate()
      return
    }
    this.alive = false
    this.pingSentAt = Date.now()
    try {
      this.ws.ping()
    } catch {
      /* conexión ya cerrada */
    }
  }

  send(msg: ServerMessage): void {
    if (this.ws.readyState === this.ws.OPEN) this.ws.send(JSON.stringify(msg))
  }

  kick(): void {
    this.closed = true
    this.ws.close(4000, 'replaced')
  }

  private closed = false

  private onClose(): void {
    if (this.closed) return
    this.closed = true
    if (!this.playerId) return
    const room = this.rooms.roomOf(this.playerId)
    room?.disconnect(this)
  }

  private error(code: ErrorCode): void {
    this.send({ t: 'error', code, message: ERROR_TEXT[code] })
  }

  private allow(cost: number): boolean {
    const now = Date.now()
    this.tokens = Math.min(RATE_BURST, this.tokens + ((now - this.lastRefill) / 1000) * RATE_PER_SEC)
    this.lastRefill = now
    if (this.tokens < cost) return false
    this.tokens -= cost
    return true
  }

  private onMessage(text: string): void {
    let msg: ClientMessage
    try {
      const parsed: unknown = JSON.parse(text)
      if (!isObj(parsed) || typeof parsed.t !== 'string') throw new Error('sin tipo')
      msg = parsed as unknown as ClientMessage
    } catch {
      return this.error('BAD_MESSAGE')
    }
    // Las poses y entradas son frecuentes y baratas; el resto cuesta más.
    const cost = msg.t === 'pose' || msg.t === 'input' || msg.t === 'ping' ? 0.5 : 2
    if (!this.allow(cost)) {
      if (msg.t !== 'pose') this.error('RATE_LIMIT')
      return
    }
    if (msg.t === 'ping') {
      this.send({ t: 'pong', c: typeof msg.c === 'number' ? msg.c : 0, s: Date.now() })
      return
    }
    if (msg.t === 'hello') return this.hello(msg)
    if (!this.playerId) return this.error('BAD_MESSAGE')

    switch (msg.t) {
      case 'profile': {
        this.profile = sanitizeProfile(msg.profile)
        this.rooms.roomOf(this.playerId)?.updateProfile(this.playerId, this.profile)
        return
      }
      case 'room:create': {
        const r = this.rooms.create(this, String(msg.gameId), typeof msg.modeId === 'string' ? msg.modeId : undefined)
        if (typeof r === 'string') this.error(r)
        return
      }
      case 'room:join': {
        const code = roomCode(msg.code)
        if (!code) return this.error('ROOM_NOT_FOUND')
        const r = this.rooms.join(this, code)
        if (typeof r === 'string') this.error(r)
        return
      }
      default: {
        const room = this.rooms.roomOf(this.playerId)
        if (!room) {
          if (msg.t !== 'pose' && msg.t !== 'input' && msg.t !== 'calib:status') this.error('NOT_IN_ROOM')
          return
        }
        const err = room.handle(this, msg)
        if (err) this.error(err)
      }
    }
  }

  private hello(msg: Extract<ClientMessage, { t: 'hello' }>): void {
    if (msg.v !== PROTOCOL_VERSION) return this.error('VERSION')
    if (this.playerId) return // ya identificado
    const known = verifyToken(msg.playerId, msg.token)
    this.playerId = known ? (msg.playerId as string) : newPlayerId()
    this.profile = sanitizeProfile(msg.profile)
    this.onReplace(this.playerId, this)
    this.send({
      t: 'welcome',
      playerId: this.playerId,
      token: tokenFor(this.playerId),
      serverTime: Date.now(),
      v: PROTOCOL_VERSION,
    })
    // Si el jugador ya estaba en una sala (recarga o corte), vuelve a su lugar.
    const room = this.rooms.roomOf(this.playerId)
    if (room) room.join(this)
  }
}
