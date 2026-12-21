// Multijugador sin servidor propio (GitHub Pages, Vercel): el teléfono que crea la sala corre
// el servidor de salas en su página y los demás se conectan directo a él por WebRTC.
//
// PeerJS solo presenta a los teléfonos entre sí (su servidor público de señalización y sus
// servidores STUN/TURN); los mensajes del juego viajan de teléfono a teléfono. La sala con
// código ABCD se anuncia con el nombre `universo-ar-1-abcd`.
//
// Para NetClient esto es un WebSocket más: P2PSocket arranca contra el servidor de esta misma
// página y, cuando el jugador entra a una sala que no está acá, cambia de ruta al teléfono que
// la tiene (repite el saludo y el pedido de entrar). Crear una sala siempre vuelve a la ruta local.

import Peer, { type DataConnection, type PeerOptions } from 'peerjs'
import { LocalSocket, acceptRemote, localRoomCodes } from '../preview/LocalServer'

const PREFIX = 'universo-ar-1-'
const CONNECT_TIMEOUT_MS = 15000
/** Cuánto se insiste si la sala todavía no aparece en la red. */
const RETRY_UNAVAILABLE_MS = 8000

const peerName = (code: string) => PREFIX + code.toLowerCase()

/**
 * Opciones de PeerJS. Por defecto, su servicio público. Para pruebas se puede apuntar a otro
 * servidor con localStorage['uar.peer'] = '{"host":"localhost","port":9000,"path":"/","secure":false}'.
 */
function peerOptions(): PeerOptions {
  let extra: PeerOptions = {}
  try {
    const raw = localStorage.getItem('uar.peer')
    if (raw) extra = JSON.parse(raw) as PeerOptions
  } catch {
    extra = {}
  }
  return { debug: 0, ...extra }
}

// ───────────── Anfitrión: anunciar las salas de este teléfono ─────────────

interface Hosted {
  peer: Peer
  failed: boolean
}

const hosted = new Map<string, Hosted>()

function host(code: string): void {
  const peer = new Peer(peerName(code), peerOptions())
  const h: Hosted = { peer, failed: false }
  hosted.set(code, h)
  peer.on('connection', (conn: DataConnection) => {
    conn.on('open', () => acceptRemote(linkOf(conn)))
  })
  // Si se corta la señalización (el teléfono cambió de red), se vuelve a anunciar.
  // Las partidas en curso siguen: van por su propia conexión.
  peer.on('disconnected', () => {
    if (!peer.destroyed && hosted.get(code) === h) setTimeout(() => !peer.destroyed && peer.reconnect(), 1500)
  })
  peer.on('error', (err: { type?: string }) => {
    if (err.type === 'unavailable-id') {
      // Otro teléfono en el mundo ya usa ese código: rarísimo con 4 caracteres al azar.
      h.failed = true
      console.warn(`[p2p] el código ${code} ya está en uso en la red; los demás no podrán entrar`)
    }
  })
}

function syncHosting(): void {
  const codes = new Set(localRoomCodes())
  for (const code of codes) if (!hosted.has(code)) host(code)
  for (const [code, h] of hosted) {
    if (!codes.has(code)) {
      h.peer.destroy()
      hosted.delete(code)
    }
  }
}

let hostingTimer: ReturnType<typeof setInterval> | null = null

/** Anuncia cada sala creada en este teléfono para que otros puedan entrar. */
export function startHosting(): void {
  if (hostingTimer) return
  hostingTimer = setInterval(syncHosting, 200)
  addEventListener('pagehide', () => {
    for (const h of hosted.values()) h.peer.destroy()
  })
}

function linkOf(conn: DataConnection) {
  return {
    send: (data: string) => {
      if (conn.open) void conn.send(data)
    },
    close: () => conn.close(),
    onData: (fn: (data: string) => void) => conn.on('data', (d) => fn(String(d))),
    onClose: (fn: () => void) => {
      let done = false
      const once = () => {
        if (!done) {
          done = true
          fn()
        }
      }
      conn.on('close', once)
      conn.on('error', once)
      conn.peerConnection?.addEventListener('connectionstatechange', () => {
        const st = conn.peerConnection?.connectionState
        if (st === 'failed' || st === 'closed') once()
      })
    },
  }
}

// ───────────── Jugador: una ruta local o hacia el teléfono anfitrión ─────────────

/** Una conexión con un servidor: el de esta página o el de otro teléfono. */
interface Route {
  send(data: string): void
  close(): void
}

interface RouteEvents {
  open(): void
  message(data: string): void
  /** `failed`: no se pudo llegar al otro teléfono. */
  closed(failed: boolean): void
}

function localRoute(ev: RouteEvents): Route {
  const s = new LocalSocket()
  s.onopen = () => ev.open()
  s.onmessage = (m) => ev.message(m.data)
  s.onclose = () => ev.closed(false)
  return s
}

function remoteRoute(code: string, ev: RouteEvents): Route {
  const peer = new Peer(peerOptions())
  let conn: DataConnection | null = null
  let opened = false
  let ended = false
  const end = (failed: boolean) => {
    if (ended) return
    ended = true
    clearTimeout(timer)
    peer.destroy()
    ev.closed(failed && !opened)
  }
  const timer = setTimeout(() => end(true), CONNECT_TIMEOUT_MS)
  const started = performance.now()
  const dial = () => {
    if (ended) return
    const c = peer.connect(peerName(code), { reliable: true, serialization: 'raw' })
    conn = c
    const link = linkOf(c)
    c.on('open', () => {
      if (ended || conn !== c) return
      opened = true
      clearTimeout(timer)
      ev.open()
    })
    link.onData((d) => !ended && conn === c && ev.message(d))
    link.onClose(() => {
      if (conn === c && opened) end(false)
    })
  }
  peer.on('open', dial)
  peer.on('error', (err: { type?: string }) => {
    // La sala puede estar anunciándose recién (se acaba de crear): se reintenta un rato.
    if (err.type === 'peer-unavailable' && !opened && performance.now() - started < RETRY_UNAVAILABLE_MS) {
      setTimeout(dial, 700)
      return
    }
    end(true)
  })
  return {
    send: (data) => {
      if (conn?.open) void conn.send(data)
    },
    close: () => {
      ended = true
      clearTimeout(timer)
      conn?.close()
      peer.destroy()
    },
  }
}

const ROOM_NOT_FOUND = JSON.stringify({
  t: 'error',
  code: 'ROOM_NOT_FOUND',
  message: 'No se encontró la sala. Revisá el código y que el teléfono que la creó tenga la página abierta.',
})

/** Imita la API de WebSocket que usa NetClient. */
export class P2PSocket {
  readyState = 0
  onopen: (() => void) | null = null
  onmessage: ((ev: { data: string }) => void) | null = null
  onclose: (() => void) | null = null
  onerror: (() => void) | null = null

  /** 'local' o el código de la sala del otro teléfono. */
  private target = 'local'
  private route: Route
  private routeOpen = false
  private hello: string | null = null
  /** Último cambio de perfil: el saludo guardado puede tener el nombre viejo. */
  private profile: string | null = null
  private queue: string[] = []

  constructor() {
    this.route = this.openRoute('local')
  }

  send(data: string): void {
    if (this.readyState !== 1) return
    const next = this.routeFor(data)
    if (next !== null && next !== this.target) {
      // Cambio de servidor: saludo de nuevo y después el pedido que lo provocó.
      this.switchTo(next, data)
      return
    }
    if (this.routeOpen) this.route.send(data)
    else this.queue.push(data)
  }

  close(): void {
    if (this.readyState === 3) return
    this.readyState = 3
    this.route.close()
    setTimeout(() => this.onclose?.(), 0)
  }

  /** A qué servidor tiene que ir este mensaje (null: al actual). */
  private routeFor(data: string): string | null {
    if (data.includes('"t":"hello"')) {
      this.hello = data
      this.profile = null
      return null
    }
    if (data.includes('"t":"profile"')) {
      this.profile = data
      return null
    }
    if (data.includes('"t":"room:create"')) return 'local'
    if (data.includes('"t":"room:join"')) {
      try {
        const code = String((JSON.parse(data) as { code?: unknown }).code ?? '').toUpperCase()
        if (!code) return null
        return localRoomCodes().includes(code) ? 'local' : code
      } catch {
        return null
      }
    }
    return null
  }

  /** Lo que un servidor nuevo necesita antes de cualquier pedido: saludo y perfil al día. */
  private greeting(): string[] {
    return [this.hello, this.profile].filter((m): m is string => m !== null)
  }

  private switchTo(target: string, first: string): void {
    const old = this.route
    this.route = { send: () => undefined, close: () => undefined }
    old.close()
    this.queue = [...this.greeting(), first]
    this.route = this.openRoute(target)
  }

  private openRoute(target: string): Route {
    this.target = target
    this.routeOpen = false
    let route: Route | null = null
    const current = () => route !== null && this.route === route
    const ev: RouteEvents = {
      open: () => {
        if (!current()) return
        this.routeOpen = true
        if (this.readyState === 0) {
          this.readyState = 1
          this.onopen?.()
        }
        const q = this.queue
        this.queue = []
        for (const m of q) route!.send(m)
      },
      message: (data) => {
        if (current() && this.readyState === 1) this.onmessage?.({ data })
      },
      closed: (failed) => {
        if (!current() || this.readyState === 3) return
        if (failed && target !== 'local') {
          // No se llegó al otro teléfono: se avisa como sala inexistente y se vuelve a la local.
          this.onmessage?.({ data: ROOM_NOT_FOUND })
          this.queue = this.greeting()
          this.route = this.openRoute('local')
          return
        }
        this.readyState = 3
        this.onclose?.()
      },
    }
    route = target === 'local' ? localRoute(ev) : remoteRoute(target, ev)
    return route
  }
}
