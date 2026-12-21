// Una sala: jugadores, anfitrión, fases, calibración compartida, reconexión y bucle de juego.

import {
  POSE_RELAY_HZ,
  RECONNECT_GRACE_MS,
  SERVER_TICK_HZ,
  type ClientMessage,
  type ErrorCode,
  type GameEvent,
  type ServerMessage,
} from '../shared/protocol'
import type {
  Calibration,
  GameResult,
  PlayerInfo,
  PlayerProfile,
  Quat,
  RoomPhase,
  RoomState,
  Vec3,
} from '../shared/types'
import { CHARACTERS } from '../shared/characters'
import { defaultCalibration } from '../shared/area'
import { getGame, getMode, minPlayers } from '../shared/games'
import { isObj, num, oneOf, quat, unit3, vec2, vec3 } from '../shared/validate'
import { getServerGame } from './games'
import type { ServerGame } from './games/types'

/** Lo que la sala necesita de una conexión. */
export interface Peer {
  readonly playerId: string
  profile: PlayerProfile
  rtt: number
  send(msg: ServerMessage): void
}

interface Seat {
  info: PlayerInfo
  peer: Peer | null
  graceTimer: ReturnType<typeof setTimeout> | null
  pose: { p: Vec3; q: Quat; at: number } | null
}

export interface RoomHooks {
  onEmpty(room: Room): void
  onPlayerRemoved(room: Room, playerId: string): void
  onResult(room: Room, result: GameResult): void
  now(): number
  random(): number
  graceMs?: number
}

export class Room {
  hostId: string
  phase: RoomPhase = 'lobby'
  gameId: string
  modeId: string
  readonly seats = new Map<string, Seat>()
  calibration: Calibration | null = null
  round = 0
  readonly createdAt: number
  lastResult: GameResult | null = null
  closed = false

  private game: ServerGame | null = null
  private gameStartedAt = 0
  private tickTimer: ReturnType<typeof setInterval> | null = null
  private poseTimer: ReturnType<typeof setInterval> | null = null
  private refreshTimer: ReturnType<typeof setInterval> | null = null
  private broadcastQueued = false
  private tick = 0
  private lastTickAt = 0

  constructor(
    readonly code: string,
    host: Peer,
    gameId: string,
    modeId: string,
    private hooks: RoomHooks,
  ) {
    this.hostId = host.playerId
    this.gameId = gameId
    this.modeId = modeId
    this.createdAt = hooks.now()
    this.addSeat(host)
    // Refresco periódico liviano (pings, estados de conexión).
    this.refreshTimer = setInterval(() => this.refreshPings(), 3000)
  }

  get maxPlayers(): number {
    return Math.min(10, getGame(this.gameId)?.maxPlayers ?? 10)
  }

  get players(): PlayerInfo[] {
    return [...this.seats.values()].map((s) => s.info)
  }

  has(playerId: string): boolean {
    return this.seats.has(playerId)
  }

  // ───────────── Entrada y salida ─────────────

  /** Agrega un jugador nuevo o reconecta uno existente. */
  join(peer: Peer): ErrorCode | null {
    if (this.closed) return 'ROOM_NOT_FOUND'
    const seat = this.seats.get(peer.playerId)
    if (seat) {
      this.reattach(seat, peer)
      return null
    }
    if (this.seats.size >= this.maxPlayers) return 'ROOM_FULL'
    if (this.phase === 'playing' && !getServerGame(this.gameId)?.dropIn) return 'IN_PROGRESS'
    this.addSeat(peer)
    if (this.phase === 'playing') this.game?.playerJoined(peer.playerId)
    this.queueBroadcast()
    this.sendSnapshotTo(peer)
    return null
  }

  private addSeat(peer: Peer): void {
    const taken = new Set(this.players.map((p) => p.characterId))
    const free = CHARACTERS.find((c) => !taken.has(c.id)) ?? CHARACTERS[0]
    const info: PlayerInfo = {
      id: peer.playerId,
      ...peer.profile,
      characterId: free.id,
      ready: false,
      connected: true,
      aligned: false,
      trackingQuality: 0,
      ping: Math.round(peer.rtt),
      joinedAt: this.hooks.now(),
    }
    this.seats.set(peer.playerId, { info, peer, graceTimer: null, pose: null })
  }

  private reattach(seat: Seat, peer: Peer): void {
    if (seat.graceTimer) clearTimeout(seat.graceTimer)
    seat.graceTimer = null
    seat.peer = peer
    seat.info.connected = true
    Object.assign(seat.info, peer.profile)
    this.queueBroadcast()
    this.sendSnapshotTo(peer)
  }

  /** La conexión se cortó: se reserva el lugar durante el período de gracia. */
  disconnect(peer: Peer): void {
    const seat = this.seats.get(peer.playerId)
    if (!seat || seat.peer !== peer) return
    seat.peer = null
    seat.info.connected = false
    seat.info.aligned = false
    seat.graceTimer = setTimeout(
      () => this.remove(peer.playerId, 'left'),
      this.hooks.graceMs ?? RECONNECT_GRACE_MS,
    )
    if (this.hostId === peer.playerId) this.migrateHost()
    this.queueBroadcast()
  }

  remove(playerId: string, reason: 'left' | 'kicked'): void {
    const seat = this.seats.get(playerId)
    if (!seat) return
    if (seat.graceTimer) clearTimeout(seat.graceTimer)
    this.seats.delete(playerId)
    seat.peer?.send({ t: 'room:closed', reason })
    this.game?.playerLeft(playerId)
    this.hooks.onPlayerRemoved(this, playerId)
    if (this.seats.size === 0) {
      this.destroy()
      this.hooks.onEmpty(this)
      return
    }
    if (this.hostId === playerId) this.migrateHost()
    this.queueBroadcast()
  }

  private migrateHost(): void {
    const candidates = this.players
      .filter((p) => p.connected && p.id !== this.hostId)
      .sort((a, b) => a.joinedAt - b.joinedAt)
    const next = candidates[0] ?? this.players.find((p) => p.id !== this.hostId)
    if (next) this.hostId = next.id
  }

  close(): void {
    for (const seat of this.seats.values()) {
      seat.peer?.send({ t: 'room:closed', reason: 'host-closed' })
      if (seat.graceTimer) clearTimeout(seat.graceTimer)
      this.hooks.onPlayerRemoved(this, seat.info.id)
    }
    this.seats.clear()
    this.destroy()
    this.hooks.onEmpty(this)
  }

  private destroy(): void {
    this.closed = true
    this.stopGame()
    if (this.refreshTimer) clearInterval(this.refreshTimer)
    this.refreshTimer = null
  }

  // ───────────── Mensajes ─────────────

  handle(peer: Peer, msg: ClientMessage): ErrorCode | null {
    const seat = this.seats.get(peer.playerId)
    if (!seat) return 'NOT_IN_ROOM'
    const isHost = peer.playerId === this.hostId
    switch (msg.t) {
      case 'room:leave':
        this.remove(peer.playerId, 'left')
        return null
      case 'room:close':
        if (!isHost) return 'NOT_HOST'
        this.close()
        return null
      case 'room:kick': {
        if (!isHost) return 'NOT_HOST'
        if (typeof msg.playerId !== 'string' || msg.playerId === peer.playerId) return 'BAD_MESSAGE'
        this.remove(msg.playerId, 'kicked')
        return null
      }
      case 'room:game': {
        if (!isHost) return 'NOT_HOST'
        if (this.phase !== 'lobby') return 'BAD_STATE'
        const game = getGame(msg.gameId)
        if (!game || game.status !== 'available' || !getServerGame(game.id)) return 'UNKNOWN_GAME'
        if (this.seats.size > game.maxPlayers) return 'ROOM_FULL'
        if (this.gameId !== game.id) this.calibration = null
        this.gameId = game.id
        this.modeId = getMode(game, String(msg.modeId)).id
        this.queueBroadcast()
        return null
      }
      case 'room:character': {
        const ch = CHARACTERS.find((c) => c.id === msg.characterId)
        if (!ch) return 'BAD_MESSAGE'
        if (this.phase === 'playing') return 'BAD_STATE'
        seat.info.characterId = ch.id
        this.queueBroadcast()
        return null
      }
      case 'room:ready': {
        if (this.phase !== 'calibrating') return 'BAD_STATE'
        seat.info.ready = msg.ready === true
        this.queueBroadcast()
        return null
      }
      case 'room:calibrate': {
        if (!isHost) return 'NOT_HOST'
        if (this.phase === 'playing') this.stopGame()
        this.phase = 'calibrating'
        // Los juegos de cámara libre no usan la hoja: el área es solo un valor por defecto.
        if (getGame(this.gameId)?.free) this.calibration ??= { ...defaultCalibration('table'), version: 1 }
        for (const s of this.seats.values()) s.info.ready = false
        this.queueBroadcast()
        return null
      }
      case 'room:start':
        if (!isHost) return 'NOT_HOST'
        return this.startGame(false)
      case 'room:rematch':
        if (!isHost) return 'NOT_HOST'
        if (this.phase !== 'results') return 'BAD_STATE'
        return this.startGame(true)
      case 'room:lobby':
        if (!isHost) return 'NOT_HOST'
        this.stopGame()
        this.phase = 'lobby'
        for (const s of this.seats.values()) s.info.ready = false
        this.queueBroadcast()
        return null
      case 'calib:set': {
        if (!isHost) return 'NOT_HOST'
        if (this.phase !== 'calibrating' && this.phase !== 'playing') return 'BAD_STATE'
        const cal = this.parseCalibration(msg.calibration)
        if (!cal) return 'BAD_MESSAGE'
        this.calibration = { ...cal, version: (this.calibration?.version ?? 0) + 1 }
        this.game?.calibrationChanged?.()
        this.queueBroadcast()
        return null
      }
      case 'calib:status': {
        const aligned = msg.aligned === true
        const quality = num(msg.quality, 0, 1) ?? 0
        const changed =
          seat.info.aligned !== aligned || Math.abs(seat.info.trackingQuality - quality) > 0.15
        seat.info.aligned = aligned
        seat.info.trackingQuality = Math.round(quality * 100) / 100
        if (changed) this.queueBroadcast()
        return null
      }
      case 'pose': {
        const p = vec3(msg.p, 20)
        const q = quat(msg.q)
        if (!p || !q) return 'BAD_MESSAGE'
        seat.pose = { p, q, at: this.hooks.now() }
        return null
      }
      case 'input': {
        if (this.phase !== 'playing' || !this.game) return null
        if (!isObj(msg.input) || typeof msg.input.k !== 'string') return 'BAD_MESSAGE'
        this.game.input(peer.playerId, msg.input)
        return null
      }
      default:
        return 'BAD_MESSAGE'
    }
  }

  private parseCalibration(raw: unknown): Omit<Calibration, 'version'> | null {
    if (!isObj(raw)) return null
    const game = getGame(this.gameId)
    const surface = oneOf(raw.surface, game?.surfaces ?? ['table'])
    const boardWidth = num(raw.boardWidth, 0.1, 1.2)
    const center = vec2(raw.center, 3)
    const size = vec2(raw.size, 4)
    const rotation = num(raw.rotation, -10, 10)
    const gravity = unit3(raw.gravity)
    if (!surface || boardWidth === null || !center || !size || rotation === null || !gravity) {
      return null
    }
    if (size[0] < 0.2 || size[1] < 0.2) return null
    return { surface, boardWidth, center, size, rotation, gravity }
  }

  // ───────────── Partida ─────────────

  private startGame(rematch: boolean): ErrorCode | null {
    if (!rematch && this.phase !== 'calibrating') return 'BAD_STATE'
    if (!this.calibration) return 'BAD_STATE'
    const game = getGame(this.gameId)
    const factory = getServerGame(this.gameId)
    if (!game || !factory) return 'UNKNOWN_GAME'
    const connected = this.players.filter((p) => p.connected)
    if (connected.length < minPlayers(game, this.modeId)) return 'NOT_READY'
    if (!rematch && connected.some((p) => p.id !== this.hostId && !p.ready)) return 'NOT_READY'

    this.stopGame()
    this.round++
    this.phase = 'playing'
    this.lastResult = null
    this.gameStartedAt = this.hooks.now()
    const room = this
    this.game = factory.create({
      modeId: this.modeId,
      calibration: () => room.calibration!,
      players: () => room.players,
      pose: (id) => room.seats.get(id)?.pose ?? undefined,
      ping: (id) => room.seats.get(id)?.peer?.rtt ?? 150,
      emit: (event) => room.emitEvent(event),
      now: () => room.hooks.now(),
      random: () => room.hooks.random(),
      end: (r) => room.endGame(r),
    })
    this.game.start()
    this.lastTickAt = this.hooks.now()
    this.tickTimer = setInterval(() => this.runTick(), 1000 / SERVER_TICK_HZ)
    this.poseTimer = setInterval(() => this.relayPoses(), 1000 / POSE_RELAY_HZ)
    this.queueBroadcast()
    return null
  }

  private runTick(): void {
    if (!this.game) return
    const now = this.hooks.now()
    const dt = Math.min(0.1, (now - this.lastTickAt) / 1000)
    this.lastTickAt = now
    this.game.tick(dt)
    if (!this.game) return // la partida pudo terminar en este tick
    this.tick++
    const msg: ServerMessage = { t: 'snap', tick: this.tick, time: now, state: this.game.snapshot() }
    this.broadcast(msg)
  }

  private endGame(r: Pick<GameResult, 'outcome' | 'teamScore' | 'lines'>): void {
    const result: GameResult = {
      gameId: this.gameId,
      modeId: this.modeId,
      round: this.round,
      durationMs: this.hooks.now() - this.gameStartedAt,
      ...r,
    }
    // Último estado antes de cerrar, para que todos vean el final.
    if (this.game) {
      this.broadcast({ t: 'snap', tick: ++this.tick, time: this.hooks.now(), state: this.game.snapshot() })
    }
    this.stopGame()
    this.lastResult = result
    this.phase = 'results'
    this.hooks.onResult(this, result)
    this.queueBroadcast()
  }

  private stopGame(): void {
    if (this.tickTimer) clearInterval(this.tickTimer)
    if (this.poseTimer) clearInterval(this.poseTimer)
    this.tickTimer = null
    this.poseTimer = null
    this.game?.dispose?.()
    this.game = null
  }

  private emitEvent(event: GameEvent): void {
    this.broadcast({ t: 'event', time: this.hooks.now(), event })
  }

  private relayPoses(): void {
    const now = this.hooks.now()
    const poses: Record<string, { p: Vec3; q: Quat }> = {}
    for (const [id, seat] of this.seats) {
      if (seat.pose && seat.info.connected && now - seat.pose.at < 2000) {
        poses[id] = { p: seat.pose.p, q: seat.pose.q }
      }
    }
    if (Object.keys(poses).length) this.broadcast({ t: 'poses', time: now, poses })
  }

  private sendSnapshotTo(peer: Peer): void {
    if (this.game && this.phase === 'playing') {
      peer.send({ t: 'snap', tick: this.tick, time: this.hooks.now(), state: this.game.snapshot() })
    }
  }

  // ───────────── Difusión ─────────────

  state(): RoomState {
    return {
      code: this.code,
      hostId: this.hostId,
      phase: this.phase,
      gameId: this.gameId,
      modeId: this.modeId,
      maxPlayers: this.maxPlayers,
      players: this.players,
      calibration: this.calibration,
      round: this.round,
      createdAt: this.createdAt,
      lastResult: this.lastResult,
    }
  }

  /** Agrupa varios cambios seguidos en un solo envío de estado. */
  queueBroadcast(): void {
    if (this.broadcastQueued || this.closed) return
    this.broadcastQueued = true
    queueMicrotask(() => {
      this.broadcastQueued = false
      if (this.closed) return
      const room = this.state()
      for (const seat of this.seats.values()) {
        seat.peer?.send({ t: 'room', room, you: seat.info.id })
      }
    })
  }

  private broadcast(msg: ServerMessage): void {
    for (const seat of this.seats.values()) seat.peer?.send(msg)
  }

  private refreshPings(): void {
    let changed = false
    for (const seat of this.seats.values()) {
      if (!seat.peer) continue
      const ping = Math.round(seat.peer.rtt)
      if (Math.abs(ping - seat.info.ping) > 25) {
        seat.info.ping = ping
        changed = true
      }
    }
    if (changed) this.queueBroadcast()
  }

  updateProfile(playerId: string, profile: PlayerProfile): void {
    const seat = this.seats.get(playerId)
    if (!seat) return
    Object.assign(seat.info, profile)
    this.queueBroadcast()
  }
}
