// Conexión WebSocket con el servidor: reconexión automática con espera creciente,
// identidad persistente, sincronía de reloj por ping y cola de envíos mientras se reconecta.

import {
  PROTOCOL_VERSION,
  type ClientMessage,
  type ServerMessage,
} from '../../shared/protocol'
import type { PlayerProfile } from '../../shared/types'

export type ConnStatus = 'idle' | 'connecting' | 'online' | 'reconnecting' | 'offline'

type Listener = (msg: ServerMessage) => void

const ID_KEY = 'uar.identity'

let socketFactory: (url: string) => WebSocket = (url) => new WebSocket(url)

/** Reemplaza el transporte (la vista previa usa un servidor dentro de la misma página). */
export function setSocketFactory(f: (url: string) => WebSocket): void {
  socketFactory = f
}

export class NetClient {
  status: ConnStatus = 'idle'
  playerId = ''
  rtt = 0
  /** serverTime ≈ performance.now() + offset */
  private offset = 0
  private bestRtt = Infinity
  private ws: WebSocket | null = null
  private listeners = new Set<Listener>()
  private statusListeners = new Set<(s: ConnStatus) => void>()
  private queue: ClientMessage[] = []
  private attempt = 0
  private pingTimer: ReturnType<typeof setInterval> | null = null
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private welcomed = false
  private wantOpen = false

  constructor(
    private url: string,
    private getProfile: () => PlayerProfile,
  ) {}

  static defaultUrl(): string {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:'
    return `${proto}//${location.host}/ws`
  }

  onMessage(fn: Listener): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  onStatus(fn: (s: ConnStatus) => void): () => void {
    this.statusListeners.add(fn)
    return () => this.statusListeners.delete(fn)
  }

  serverNow(): number {
    return performance.now() + this.offset
  }

  connect(): void {
    this.wantOpen = true
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return
    this.setStatus(this.attempt > 0 ? 'reconnecting' : 'connecting')
    let ws: WebSocket
    try {
      ws = socketFactory(this.url)
    } catch {
      this.scheduleRetry()
      return
    }
    this.ws = ws
    this.welcomed = false
    ws.onopen = () => {
      const id = this.loadIdentity()
      this.rawSend({ t: 'hello', v: PROTOCOL_VERSION, ...id, profile: this.getProfile() })
      this.sendPing()
    }
    ws.onmessage = (ev) => {
      let msg: ServerMessage
      try {
        msg = JSON.parse(ev.data as string)
      } catch {
        return
      }
      if (msg.t === 'welcome') {
        // Cada bienvenida es un servidor (o un teléfono anfitrión) con su propio reloj:
        // la sincronía empieza de nuevo.
        this.bestRtt = Infinity
        this.offset = 0
        this.rtt = 0
        this.welcomed = true
        this.attempt = 0
        this.playerId = msg.playerId
        localStorage.setItem(ID_KEY, JSON.stringify({ playerId: msg.playerId, token: msg.token }))
        this.setStatus('online')
        this.flush()
        if (this.pingTimer) clearInterval(this.pingTimer)
        this.pingTimer = setInterval(() => this.sendPing(), 2000)
      } else if (msg.t === 'pong') {
        this.onPong(msg.c, msg.s)
        return
      }
      for (const fn of this.listeners) fn(msg)
    }
    ws.onclose = () => {
      if (this.pingTimer) clearInterval(this.pingTimer)
      this.pingTimer = null
      if (this.ws === ws) this.ws = null
      if (this.wantOpen) this.scheduleRetry()
      else this.setStatus('offline')
    }
    ws.onerror = () => ws.close()
  }

  disconnect(): void {
    this.wantOpen = false
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.ws?.close()
  }

  /** Envía; si no hay conexión, encola (salvo mensajes efímeros como poses). */
  send(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.welcomed) {
      this.rawSend(msg)
    } else if (msg.t !== 'pose' && msg.t !== 'input' && msg.t !== 'calib:status') {
      this.queue.push(msg)
      if (this.queue.length > 30) this.queue.shift()
    }
  }

  private rawSend(msg: ClientMessage): void {
    this.ws?.send(JSON.stringify(msg))
  }

  private flush(): void {
    const q = this.queue
    this.queue = []
    for (const m of q) this.rawSend(m)
  }

  private scheduleRetry(): void {
    this.attempt++
    this.setStatus('reconnecting')
    const delay = Math.min(5000, 400 * 2 ** Math.min(this.attempt - 1, 4)) + Math.random() * 250
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.retryTimer = setTimeout(() => this.connect(), delay)
  }

  private sendPing(): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.rawSend({ t: 'ping', c: performance.now() })
  }

  private onPong(c: number, s: number): void {
    const now = performance.now()
    const rtt = now - c
    this.rtt = this.rtt ? this.rtt * 0.7 + rtt * 0.3 : rtt
    // El desfase se estima con la muestra de menor RTT (la más confiable).
    if (rtt <= this.bestRtt * 1.2 || this.offset === 0) {
      this.bestRtt = Math.min(this.bestRtt, rtt)
      this.offset = s + rtt / 2 - now
    }
  }

  private setStatus(s: ConnStatus): void {
    if (this.status === s) return
    this.status = s
    for (const fn of this.statusListeners) fn(s)
  }

  private loadIdentity(): { playerId?: string; token?: string } {
    try {
      const raw = localStorage.getItem(ID_KEY)
      if (!raw) return {}
      const v = JSON.parse(raw)
      return typeof v.playerId === 'string' && typeof v.token === 'string' ? v : {}
    } catch {
      return {}
    }
  }
}
