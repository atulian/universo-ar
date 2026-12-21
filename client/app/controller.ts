// Controlador de la app: conecta la red con el estado y expone las acciones de la UI.

import { ERROR_TEXT, type ClientMessage, type ServerMessage } from '../../shared/protocol'
import { getGame } from '../../shared/games'
import type { Calibration, PlayerProfile } from '../../shared/types'
import { NetClient } from '../net/NetClient'
import { getState, setState, toast, updateStats, type Screen } from '../state/store'
import { audio } from '../engine/audio'
import { haptic } from '../engine/haptics'

export const net = new NetClient(NetClient.defaultUrl(), () => {
  const p = getState().profile
  return { ...p, name: p.name || 'Jugador' }
})

const ROOM_KEY = 'uar.room'

let started = false

export function startApp(): void {
  if (started) return
  started = true
  net.onStatus((conn) => setState({ conn }))
  net.onMessage(onMessage)
  net.connect()
  // ?sala=CODIGO (desde el QR) → unirse automáticamente.
  const params = new URLSearchParams(location.search)
  const code = params.get('sala')
  if (code) {
    // Sin nombre todavía: se pide en la pantalla de unirse, con el código ya cargado.
    setState({ pendingJoin: code.toUpperCase(), screen: getState().profileSet ? 'home' : 'join' })
    history.replaceState(null, '', location.pathname)
  }
}

function onMessage(msg: ServerMessage): void {
  switch (msg.t) {
    case 'welcome': {
      setState({ playerId: msg.playerId })
      const pending = getState().pendingJoin
      if (pending && getState().profileSet) {
        joinRoom(pending)
      } else if (!getState().room) {
        // Recarga de página dentro de una sala: el servidor nos devuelve solo si seguimos en ella.
        const saved = sessionStorage.getItem(ROOM_KEY)
        if (saved) net.send({ t: 'room:join', code: saved })
      }
      break
    }
    case 'room': {
      const prev = getState().room
      const room = msg.room
      sessionStorage.setItem(ROOM_KEY, room.code)
      let screen: Screen = getState().screen
      if (room.phase === 'lobby') {
        if (screen !== 'profile' && screen !== 'settings') screen = 'room'
      } else {
        screen = 'game'
      }
      if (!prev || prev.code !== room.code) {
        audio.play('join')
        haptic('success')
      } else {
        // Avisos de altas y bajas.
        const prevIds = new Set(prev.players.map((p) => p.id))
        const nowIds = new Set(room.players.map((p) => p.id))
        for (const p of room.players) if (!prevIds.has(p.id)) toast(`${p.name} entró a la sala`, 'info')
        for (const p of prev.players) if (!nowIds.has(p.id)) toast(`${p.name} salió de la sala`, 'info')
        if (prev.hostId !== room.hostId && room.hostId === msg.you) toast('Ahora sos el anfitrión', 'success')
        if (prev.phase !== room.phase && room.phase === 'results') onResults(room)
      }
      setState({ room, screen, pendingJoin: null })
      break
    }
    case 'room:closed': {
      sessionStorage.removeItem(ROOM_KEY)
      const reason = {
        'host-closed': 'El anfitrión cerró la sala.',
        empty: 'La sala se cerró.',
        kicked: 'El anfitrión te sacó de la sala.',
        left: '',
      }[msg.reason]
      if (reason) toast(reason, 'info')
      setState({ room: null, screen: 'home' })
      audio.play('leave')
      break
    }
    case 'error': {
      const pending = getState().pendingJoin
      if (pending && (msg.code === 'ROOM_NOT_FOUND' || msg.code === 'ROOM_FULL' || msg.code === 'IN_PROGRESS')) {
        setState({ pendingJoin: null })
      }
      if (msg.code === 'ROOM_NOT_FOUND' && !getState().room) sessionStorage.removeItem(ROOM_KEY)
      if (msg.code !== 'RATE_LIMIT' && msg.code !== 'NOT_IN_ROOM') {
        toast(ERROR_TEXT[msg.code] ?? msg.message, 'error')
        audio.play('error')
        haptic('error')
      }
      break
    }
    default:
      break
  }
}

function onResults(room: NonNullable<ReturnType<typeof getState>['room']>): void {
  const res = room.lastResult
  if (!res) return
  const me = res.lines.find((l) => l.playerId === getState().playerId)
  const shots = me?.stats.disparos ?? 0
  if (res.gameId === 'zombie-table-defense') {
    updateStats((s) => ({
      gamesPlayed: s.gamesPlayed + 1,
      shots: s.shots + shots,
      hits: s.hits + Math.round((shots * (me?.stats.precision ?? 0)) / 100),
      kills: s.kills + (me?.stats.bajas ?? 0),
      bestWave: Math.max(s.bestWave, me?.stats.oleada ?? 0),
      zombieWins: s.zombieWins + (res.outcome === 'victory' ? 1 : 0),
      playMs: s.playMs + res.durationMs,
    }))
    return
  }
  updateStats((s) => ({
    gamesPlayed: s.gamesPlayed + 1,
    shots: s.shots + shots,
    hits: s.hits + (me?.stats.aciertos ?? 0),
    orbsGold: s.orbsGold + (me?.stats.dorados ?? 0),
    bestOrbs: res.modeId === 'orbs' ? Math.max(s.bestOrbs, me?.score ?? 0) : s.bestOrbs,
    playMs: s.playMs + res.durationMs,
  }))
}

// ───────────── Acciones ─────────────

export function send(msg: ClientMessage): void {
  net.send(msg)
}

export function go(screen: Screen): void {
  audio.unlock()
  setState({ screen })
}

export function createRoom(gameId: string, modeId?: string): void {
  audio.unlock()
  const game = getGame(gameId)
  if (!game || game.status !== 'available') {
    toast('Ese juego todavía no está disponible.', 'info')
    return
  }
  updateStats((s) => ({ roomsCreated: s.roomsCreated + 1 }))
  net.send({ t: 'room:create', gameId, modeId })
}

export function joinRoom(code: string): void {
  audio.unlock()
  const clean = code.trim().toUpperCase()
  setState({ pendingJoin: clean })
  net.send({ t: 'room:join', code: clean })
}

export function leaveRoom(): void {
  net.send({ t: 'room:leave' })
  sessionStorage.removeItem(ROOM_KEY)
  setState({ room: null, screen: 'home' })
}

export function closeRoom(): void {
  net.send({ t: 'room:close' })
}

export function saveProfile(profile: PlayerProfile): void {
  setState({ profile, profileSet: true })
  net.send({ t: 'profile', profile })
  const pending = getState().pendingJoin
  if (pending && !getState().room) joinRoom(pending)
}

export function sendCalibration(cal: Omit<Calibration, 'version'>): void {
  net.send({ t: 'calib:set', calibration: cal })
}

export function isHost(): boolean {
  const s = getState()
  return !!s.room && s.room.hostId === s.playerId
}

export function shareRoomUrl(code: string): string {
  return `${location.origin}${location.pathname}?sala=${code}`
}
