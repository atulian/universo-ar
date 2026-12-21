// Servidor de salas dentro del navegador. Lo usan la vista previa de una sola página (jugar
// solo) y la versión publicada sin Node (GitHub Pages, Vercel), donde el teléfono que crea la
// sala hace de servidor y los demás se conectan a él por WebRTC (ver net/p2p.ts).

import type { RecordEntry } from '../../shared/types'
import type { RecordStore } from '../../server/records'
import { RoomManager } from '../../server/RoomManager'
import { Session } from '../../server/Session'

const RECORDS_KEY = 'uar.records'

/** Récords de este teléfono: quedan guardados en el navegador entre visitas. */
class MemoryRecords implements RecordStore {
  private data: Record<string, RecordEntry[]> = {}
  constructor() {
    try {
      const raw = localStorage.getItem(RECORDS_KEY)
      if (raw) this.data = JSON.parse(raw) ?? {}
    } catch {
      this.data = {}
    }
  }
  add(entry: RecordEntry): void {
    const key = `${entry.gameId}:${entry.modeId}`
    const list = (this.data[key] ??= [])
    list.push(entry)
    list.sort((a, b) => b.score - a.score || a.date - b.date)
    list.length = Math.min(list.length, 50)
    try {
      localStorage.setItem(RECORDS_KEY, JSON.stringify(this.data))
    } catch {
      // Sin almacenamiento: quedan solo en memoria.
    }
  }
  top(gameId: string, modeId: string, limit = 10): RecordEntry[] {
    return (this.data[`${gameId}:${modeId}`] ?? []).slice(0, limit)
  }
}

export const localRecords = new MemoryRecords()
const rooms = new RoomManager({ records: localRecords })
const sessions = new Map<string, Session>()

type Handler = (...args: never[]) => void

/** Lado "servidor" de la conexión: imita la API de `ws` que usa Session. */
class ServerSide {
  readonly OPEN = 1
  readyState = 1
  private handlers = new Map<string, Handler[]>()
  constructor(private toClient: (data: string) => void, private onClosed: () => void) {}
  on(ev: string, fn: Handler): void {
    const list = this.handlers.get(ev) ?? []
    list.push(fn)
    this.handlers.set(ev, list)
  }
  emit(ev: string, ...args: unknown[]): void {
    for (const fn of this.handlers.get(ev) ?? []) (fn as (...a: unknown[]) => void)(...args)
  }
  send(data: string): void {
    if (this.readyState === 1) setTimeout(() => this.toClient(data), 0)
  }
  ping(): void {
    setTimeout(() => this.emit('pong'), 0)
  }
  terminate(): void {
    this.close()
  }
  close(): void {
    if (this.readyState !== 1) return
    this.readyState = 3
    this.emit('close')
    this.onClosed()
  }
}

/** Códigos de las salas que corren en este teléfono. */
export function localRoomCodes(): string[] {
  return [...rooms.rooms.keys()]
}

/** Atiende con el servidor de esta página a un jugador conectado desde otro lado. */
function attach(server: ServerSide): void {
  const session: Session = new Session(server as never, rooms, (playerId, s) => {
    const prev = sessions.get(playerId)
    if (prev && prev !== s) prev.kick()
    sessions.set(playerId, s)
  })
  server.on('close', () => {
    if (session.playerId && sessions.get(session.playerId) === session) sessions.delete(session.playerId)
  })
}

/** Canal de texto de otro teléfono (una conexión WebRTC). */
export interface RemoteLink {
  send(data: string): void
  close(): void
  onData(fn: (data: string) => void): void
  onClose(fn: () => void): void
}

/** Un jugador de otro teléfono entra a este servidor. */
export function acceptRemote(link: RemoteLink): void {
  const server = new ServerSide(
    (data) => link.send(data),
    () => link.close(),
  )
  attach(server)
  link.onData((data) => server.emit('message', data, false))
  link.onClose(() => server.close())
}

/** Lado "cliente": imita la API de WebSocket del navegador que usa NetClient. */
export class LocalSocket {
  readyState = 0
  onopen: (() => void) | null = null
  onmessage: ((ev: { data: string }) => void) | null = null
  onclose: (() => void) | null = null
  onerror: (() => void) | null = null
  private server: ServerSide

  constructor() {
    this.server = new ServerSide(
      (data) => {
        if (this.readyState === 1) this.onmessage?.({ data })
      },
      () => this.close(),
    )
    attach(this.server)
    setTimeout(() => {
      this.readyState = 1
      this.onopen?.()
    }, 0)
  }

  send(data: string): void {
    if (this.readyState !== 1) return
    setTimeout(() => this.server.emit('message', data, false), 0)
  }

  close(): void {
    if (this.readyState === 3) return
    this.readyState = 3
    this.server.close()
    setTimeout(() => this.onclose?.(), 0)
  }
}

setInterval(() => {
  for (const s of sessions.values()) s.heartbeat()
}, 5000)
