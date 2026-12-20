// Pruebas del servidor con conexiones WebSocket reales.

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import { startServer, type RunningServer } from '../server/app'
import { PROTOCOL_VERSION, type ClientMessage, type ServerMessage } from '../shared/protocol'
import type { RoomState } from '../shared/types'
import type { LabSnapshot } from '../shared/lab'
import { defaultCalibration } from '../shared/area'

let srv: RunningServer

beforeAll(async () => {
  srv = await startServer({ port: 0, staticDir: '/nonexistent', dataFile: null, graceMs: 400 })
})
afterAll(async () => {
  await srv.close()
})

class TestClient {
  ws!: WebSocket
  inbox: ServerMessage[] = []
  playerId = ''
  token = ''
  room: RoomState | null = null
  private waiters: { pred: (m: ServerMessage) => boolean; resolve: (m: ServerMessage) => void }[] = []

  constructor(public name: string) {}

  async connect(identity?: { playerId: string; token: string }): Promise<void> {
    this.ws = new WebSocket(`ws://localhost:${srv.port}/ws`)
    this.ws.on('message', (d) => {
      const m = JSON.parse(d.toString()) as ServerMessage
      this.inbox.push(m)
      if (m.t === 'welcome') {
        this.playerId = m.playerId
        this.token = m.token
      }
      if (m.t === 'room') this.room = m.room
      if (m.t === 'room:closed') this.room = null
      this.waiters = this.waiters.filter((w) => {
        if (w.pred(m)) {
          w.resolve(m)
          return false
        }
        return true
      })
    })
    await new Promise<void>((r) => this.ws.once('open', () => r()))
    this.send({
      t: 'hello',
      v: PROTOCOL_VERSION,
      ...identity,
      profile: { name: this.name, avatar: 'visor', color: '#00e5ff' },
    })
    await this.waitFor((m) => m.t === 'welcome')
  }

  send(m: ClientMessage): void {
    this.ws.send(JSON.stringify(m))
  }

  waitFor<T extends ServerMessage>(pred: (m: ServerMessage) => boolean, timeout = 3000): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${this.name}: timeout`)), timeout)
      this.waiters.push({
        pred,
        resolve: (m) => {
          clearTimeout(timer)
          resolve(m as T)
        },
      })
    })
  }

  waitRoom(pred: (r: RoomState) => boolean): Promise<RoomState> {
    if (this.room && pred(this.room)) return Promise.resolve(this.room)
    return this.waitFor<Extract<ServerMessage, { t: 'room' }>>((m) => m.t === 'room' && pred(m.room)).then(
      (m) => m.room,
    )
  }

  close(): void {
    this.ws.close()
  }
}

describe('salas multijugador', () => {
  it('crea una sala, otro jugador se une con el código y ambos ven la lista', async () => {
    const a = new TestClient('Ana')
    const b = new TestClient('Beto')
    await a.connect()
    await b.connect()
    a.send({ t: 'room:create', gameId: 'lab', modeId: 'free' })
    const room = await a.waitRoom(() => true)
    expect(room.code).toMatch(/^[A-Z2-9]{4}$/)
    expect(room.hostId).toBe(a.playerId)

    b.send({ t: 'room:join', code: room.code.toLowerCase() })
    const seen = await a.waitRoom((r) => r.players.length === 2)
    expect(seen.players.map((p) => p.name).sort()).toEqual(['Ana', 'Beto'])
    // Personajes distintos asignados automáticamente.
    expect(new Set(seen.players.map((p) => p.characterId)).size).toBe(2)
    a.close()
    b.close()
  })

  it('rechaza códigos inexistentes y acciones de no anfitriones', async () => {
    const a = new TestClient('Ana')
    const b = new TestClient('Beto')
    await a.connect()
    await b.connect()
    b.send({ t: 'room:join', code: 'ZZZZ' })
    const err = await b.waitFor<Extract<ServerMessage, { t: 'error' }>>((m) => m.t === 'error')
    expect(err.code).toBe('ROOM_NOT_FOUND')

    a.send({ t: 'room:create', gameId: 'lab' })
    const room = await a.waitRoom(() => true)
    b.send({ t: 'room:join', code: room.code })
    await b.waitRoom((r) => r.players.length === 2)
    b.send({ t: 'room:calibrate' })
    const err2 = await b.waitFor<Extract<ServerMessage, { t: 'error' }>>((m) => m.t === 'error' && m.code === 'NOT_HOST')
    expect(err2.code).toBe('NOT_HOST')
    a.close()
    b.close()
  })

  it('reconecta al mismo lugar con el token y pasa el anfitrión si se va', async () => {
    const a = new TestClient('Ana')
    const b = new TestClient('Beto')
    await a.connect()
    await b.connect()
    a.send({ t: 'room:create', gameId: 'lab' })
    const room = await a.waitRoom(() => true)
    b.send({ t: 'room:join', code: room.code })
    await a.waitRoom((r) => r.players.length === 2)

    // B se corta y vuelve con su identidad: recupera su lugar automáticamente.
    const identity = { playerId: b.playerId, token: b.token }
    b.close()
    await a.waitRoom((r) => r.players.some((p) => p.id === identity.playerId && !p.connected))
    const b2 = new TestClient('Beto')
    await b2.connect(identity)
    expect(b2.playerId).toBe(identity.playerId)
    const back = await a.waitRoom((r) => r.players.some((p) => p.id === identity.playerId && p.connected))
    expect(back.players.length).toBe(2)

    // Un token falso no permite suplantar.
    const impostor = new TestClient('Malo')
    await impostor.connect({ playerId: identity.playerId, token: 'falso' })
    expect(impostor.playerId).not.toBe(identity.playerId)
    impostor.close()

    // El anfitrión se va: B pasa a ser anfitrión.
    a.send({ t: 'room:leave' })
    const after = await b2.waitRoom((r) => r.players.length === 1)
    expect(after.hostId).toBe(identity.playerId)
    a.close()
    b2.close()
  })

  it('libera el lugar después del período de gracia', async () => {
    const a = new TestClient('Ana')
    const b = new TestClient('Beto')
    await a.connect()
    await b.connect()
    a.send({ t: 'room:create', gameId: 'lab' })
    const room = await a.waitRoom(() => true)
    b.send({ t: 'room:join', code: room.code })
    await a.waitRoom((r) => r.players.length === 2)
    b.close()
    const r = await a.waitRoom((x) => x.players.length === 1)
    expect(r.players[0].id).toBe(a.playerId)
    a.close()
  })

  it('flujo completo: calibrar, listos, jugar, mover objeto, disparar y terminar', async () => {
    const a = new TestClient('Ana')
    const b = new TestClient('Beto')
    await a.connect()
    await b.connect()
    a.send({ t: 'room:create', gameId: 'lab', modeId: 'free' })
    const room = await a.waitRoom(() => true)
    b.send({ t: 'room:join', code: room.code })
    await a.waitRoom((r) => r.players.length === 2)

    a.send({ t: 'room:calibrate' })
    await b.waitRoom((r) => r.phase === 'calibrating')
    // No se puede empezar sin calibración ni con jugadores sin confirmar.
    a.send({ t: 'room:start' })
    await a.waitFor((m) => m.t === 'error' && m.code === 'BAD_STATE')
    a.send({ t: 'calib:set', calibration: defaultCalibration('table') })
    const calibrated = await b.waitRoom((r) => r.calibration !== null)
    expect(calibrated.calibration?.version).toBe(1)
    a.send({ t: 'room:start' })
    await a.waitFor((m) => m.t === 'error' && m.code === 'NOT_READY')
    b.send({ t: 'room:ready', ready: true })
    await a.waitRoom((r) => r.players.find((p) => p.id === b.playerId)?.ready === true)
    a.send({ t: 'room:start' })
    await b.waitRoom((r) => r.phase === 'playing')

    // B agarra la caja y la arrastra; A la ve moverse por las instantáneas del servidor.
    b.send({ t: 'input', seq: 1, input: { k: 'grab', id: 'crate' } })
    b.send({ t: 'input', seq: 2, input: { k: 'drag', id: 'crate', x: 0.3, z: 0.2 } })
    const snap = await a.waitFor<Extract<ServerMessage, { t: 'snap' }>>((m) => {
      if (m.t !== 'snap') return false
      const c = (m.state as LabSnapshot).o.find((o) => o.i === 'crate')
      return !!c && Math.abs(c.x - 0.3) < 0.01 && Math.abs(c.z - 0.2) < 0.01
    })
    const crate = (snap.state as LabSnapshot).o.find((o) => o.i === 'crate')!
    expect(crate.h).toBe(b.playerId)

    // A no puede mover lo que sostiene B (bloqueo de dueño).
    a.send({ t: 'input', seq: 1, input: { k: 'drag', id: 'crate', x: -0.3, z: -0.2 } })
    await new Promise((r) => setTimeout(r, 200))
    const latest = [...a.inbox].reverse().find((m) => m.t === 'snap') as Extract<ServerMessage, { t: 'snap' }>
    const c2 = (latest.state as LabSnapshot).o.find((o) => o.i === 'crate')!
    expect(c2.x).toBeGreaterThan(0.25)

    // No se puede sacar un objeto fuera del área calibrada (0.9 × 0.6 m).
    b.send({ t: 'input', seq: 3, input: { k: 'drag', id: 'crate', x: 5, z: 5 } })
    const clamped = await a.waitFor<Extract<ServerMessage, { t: 'snap' }>>((m) => {
      if (m.t !== 'snap') return false
      const c = (m.state as LabSnapshot).o.find((o) => o.i === 'crate')!
      return c.x > 0.39
    })
    const cc = (clamped.state as LabSnapshot).o.find((o) => o.i === 'crate')!
    expect(cc.x).toBeLessThanOrEqual(0.45 - 0.04 + 1e-6)
    expect(cc.z).toBeLessThanOrEqual(0.3 - 0.04 + 1e-6)

    // Disparo de A apuntando al núcleo (en el centro): ambos reciben el impacto.
    a.send({ t: 'pose', p: [0, 0.4, 0.4], q: [0, 0, 0, 1] })
    const d = [0, 0.05 - 0.4, -0.4]
    const l = Math.hypot(...d)
    a.send({ t: 'input', seq: 2, input: { k: 'shoot', o: [0, 0.4, 0.4], d: d.map((x) => x / l) as [number, number, number] } })
    const ev = await b.waitFor<Extract<ServerMessage, { t: 'event' }>>((m) => m.t === 'event' && m.event.k === 'shot')
    expect(ev.event.hit).toBe('core')
    expect(ev.event.by).toBe(a.playerId)

    // Volver al lobby.
    a.send({ t: 'room:lobby' })
    await b.waitRoom((r) => r.phase === 'lobby')
    a.close()
    b.close()
  })

  it('el anfitrión cierra la sala y todos salen', async () => {
    const a = new TestClient('Ana')
    const b = new TestClient('Beto')
    await a.connect()
    await b.connect()
    a.send({ t: 'room:create', gameId: 'lab' })
    const room = await a.waitRoom(() => true)
    b.send({ t: 'room:join', code: room.code })
    await b.waitRoom((r) => r.players.length === 2)
    a.send({ t: 'room:close' })
    const closed = await b.waitFor<Extract<ServerMessage, { t: 'room:closed' }>>((m) => m.t === 'room:closed')
    expect(closed.reason).toBe('host-closed')
    expect(srv.rooms.rooms.has(room.code)).toBe(false)
    a.close()
    b.close()
  })

  it('soporta 10 jugadores y rechaza el undécimo', async () => {
    const clients = Array.from({ length: 11 }, (_, i) => new TestClient('J' + i))
    for (const c of clients) await c.connect()
    clients[0].send({ t: 'room:create', gameId: 'lab' })
    const room = await clients[0].waitRoom(() => true)
    for (const c of clients.slice(1, 10)) {
      c.send({ t: 'room:join', code: room.code })
      await c.waitRoom(() => true)
    }
    await clients[0].waitRoom((r) => r.players.length === 10)
    clients[10].send({ t: 'room:join', code: room.code })
    const err = await clients[10].waitFor<Extract<ServerMessage, { t: 'error' }>>((m) => m.t === 'error')
    expect(err.code).toBe('ROOM_FULL')
    for (const c of clients) c.close()
  })

  it('ignora mensajes malformados sin caerse', async () => {
    const a = new TestClient('Ana')
    await a.connect()
    a.ws.send('esto no es json')
    await a.waitFor((m) => m.t === 'error' && m.code === 'BAD_MESSAGE')
    a.send({ t: 'room:create', gameId: 'lab' })
    const room = await a.waitRoom(() => true)
    a.send({ t: 'room:calibrate' })
    await a.waitRoom((r) => r.phase === 'calibrating')
    // Calibración con números absurdos: rechazada.
    a.send({ t: 'calib:set', calibration: { ...defaultCalibration('table'), size: [0.01, 0.01] } })
    await a.waitFor((m) => m.t === 'error' && m.code === 'BAD_MESSAGE')
    a.send({ t: 'calib:set', calibration: { ...defaultCalibration('table'), gravity: [0, 0, 0] } })
    await a.waitFor((m) => m.t === 'error' && m.code === 'BAD_MESSAGE')
    expect(room.code).toBeTruthy()
    a.close()
  })
})
