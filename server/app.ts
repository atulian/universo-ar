// Servidor Universo AR: sirve la web compilada, el WebSocket de salas y la API de récords.
// `startServer` se usa desde index.ts (producción) y desde las pruebas.

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { extname, join, normalize, resolve } from 'node:path'
import { WebSocketServer } from 'ws'
import { MAX_MESSAGE_BYTES } from '../shared/protocol'
import { JsonRecordStore } from './records'
import { RoomManager } from './RoomManager'
import { Session } from './Session'

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.wasm': 'application/wasm',
  '.task': 'application/octet-stream',
  '.woff2': 'font/woff2',
  '.pdf': 'application/pdf',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

function serveStatic(STATIC_DIR: string, req: IncomingMessage, res: ServerResponse, pathname: string): void {
  let rel = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, '')
  if (rel.includes('..')) rel = ''
  let file = join(STATIC_DIR, rel)
  if (!file.startsWith(STATIC_DIR)) file = join(STATIC_DIR, 'index.html')
  if (!existsSync(file) || statSync(file).isDirectory()) {
    // Rutas de la app → index.html (la app maneja ?sala=CODIGO).
    file = join(STATIC_DIR, extname(rel) ? '__404__' : 'index.html')
    if (!existsSync(file)) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('No encontrado')
      return
    }
  }
  const ext = extname(file)
  const immutable = rel.startsWith('assets/')
  res.writeHead(200, {
    'content-type': MIME[ext] ?? 'application/octet-stream',
    'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    'x-content-type-options': 'nosniff',
    // La cámara solo se pide desde este mismo sitio.
    'permissions-policy': 'camera=(self), gyroscope=(self), accelerometer=(self)',
  })
  if (req.method === 'HEAD') return void res.end()
  createReadStream(file).pipe(res)
}

export interface ServerOptions {
  port: number
  staticDir: string
  dataFile: string | null
  graceMs?: number
}

export interface RunningServer {
  port: number
  rooms: RoomManager
  close(): Promise<void>
}

export function startServer(opts: ServerOptions): Promise<RunningServer> {
  const STATIC_DIR = resolve(opts.staticDir)
  const records = new JsonRecordStore(opts.dataFile)
  const rooms = new RoomManager({ records, graceMs: opts.graceMs })
  const sessions = new Map<string, Session>()

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (url.pathname === '/api/health') {
      return json(res, 200, { ok: true, uptime: Math.round(process.uptime()), ...rooms.stats() })
    }
    if (url.pathname === '/api/records') {
      const game = url.searchParams.get('game') ?? 'lab'
      const mode = url.searchParams.get('mode') ?? 'orbs'
      return json(res, 200, { records: records.top(game, mode, 10) })
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405)
      return void res.end()
    }
    serveStatic(STATIC_DIR, req, res, url.pathname)
  })

  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: MAX_MESSAGE_BYTES })

  wss.on('connection', (ws) => {
    const session: Session = new Session(ws, rooms, (playerId, s) => {
      // Un mismo jugador en otra pestaña o tras reconectar: la conexión vieja se reemplaza.
      const prev = sessions.get(playerId)
      if (prev && prev !== s) prev.kick()
      sessions.set(playerId, s)
    })
    ws.on('close', () => {
      if (session.playerId && sessions.get(session.playerId) === session) sessions.delete(session.playerId)
    })
  })

  const heartbeat = setInterval(() => {
    for (const s of sessions.values()) s.heartbeat()
  }, 5000)

  return new Promise((resolveStart) => {
    server.listen(opts.port, () => {
      const addr = server.address()
      const port = typeof addr === 'object' && addr ? addr.port : opts.port
      resolveStart({
        port,
        rooms,
        close: () =>
          new Promise<void>((done) => {
            clearInterval(heartbeat)
            rooms.closeAll()
            for (const c of wss.clients) c.terminate()
            wss.close()
            server.close(() => done())
          }),
      })
    })
  })
}
