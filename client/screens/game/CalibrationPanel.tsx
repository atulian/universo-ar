// Calibración de la superficie (anfitrión) y alineación (invitados).
//
// El anfitrión elige la superficie, el tamaño y la orientación del área (o marca sus cuatro
// esquinas tocando la mesa) y la comparte. Cada teléfono ubica esa área a partir de la hoja
// impresa que ve con su propia cámara: ese es el sistema de referencia común.

import { useEffect, useMemo, useRef, useState, type MutableRefObject, type ReactElement } from 'react'
import { DEFAULT_AREA_SIZE, defaultGravity, fitRectangle, wallRotationFromUp } from '../../../shared/area'
import { getGame } from '../../../shared/games'
import { SURFACE_LABEL, type Calibration, type RoomState, type Surface, type Vec2 } from '../../../shared/types'
import type { ARSession, SessionHud } from '../../app/ARSession'
import { send, sendCalibration } from '../../app/controller'
import { audio } from '../../engine/audio'
import { haptic } from '../../engine/haptics'
import { getState, useStore } from '../../state/store'
import { Avatar } from '../../ui/Avatar'
import { Icon } from '../../ui/icons'

type Draft = { surface: Surface; center: Vec2; baseSize: Vec2; scale: number; rotation: number }

const clampSize = (v: number) => Math.min(3, Math.max(0.25, v))

export interface CornerApi {
  /** Si está marcando esquinas, consume el toque. */
  tap(x: number, y: number): boolean
}

export function HostCalibration({
  session,
  hud,
  room,
  cornerApi,
}: {
  session: ARSession
  hud: SessionHud
  room: RoomState
  cornerApi: MutableRefObject<CornerApi | null>
}): ReactElement {
  const game = getGame(room.gameId)
  const surfaces = game?.surfaces ?? ['table']
  const boardWidth = useStore((s) => s.settings.boardWidth)
  const [editing, setEditing] = useState(!room.calibration)
  const [marking, setMarking] = useState(false)
  const [points, setPoints] = useState<Vec2[]>([])
  const [draft, setDraft] = useState<Draft>(() => fromCalibration(room.calibration, game?.defaultSurface ?? 'table'))
  const autoDone = useRef(!!room.calibration)
  const guess = session.surfaceGuess()
  const hasPose = hud.view === 'virtual' || hud.tracking === 'tracking' || hud.tracking === 'bridging'

  // Primera vez que se ve la hoja: superficie sugerida por el giroscopio y área de frente al anfitrión.
  useEffect(() => {
    if (autoDone.current || !hasPose) return
    autoDone.current = true
    const surface = guess && surfaces.includes(guess) ? guess : draft.surface
    setDraft((d) => ({ ...d, surface, baseSize: [...DEFAULT_AREA_SIZE[surface]] as Vec2, rotation: autoRotation(session, surface) }))
  }, [hasPose, guess]) // eslint-disable-line react-hooks/exhaustive-deps

  const size: Vec2 = [clampSize(draft.baseSize[0] * draft.scale), clampSize(draft.baseSize[1] * draft.scale)]

  // Vista previa en vivo del área (solo mientras se edita).
  useEffect(() => {
    if (!editing) {
      session.setCalibration(room.calibration)
      return
    }
    session.previewArea({ center: draft.center, size, rotation: draft.rotation })
  }, [editing, draft, room.calibration?.version]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    session.pins.set(marking ? points : [])
  }, [marking, points, session])

  // Toques sobre la mesa para marcar esquinas.
  useEffect(() => {
    cornerApi.current = {
      tap: (x, y) => {
        if (!marking) return false
        const p = session.sheetPoint(x, y)
        if (!p) {
          audio.play('error')
          return true
        }
        audio.play('tap')
        haptic('select')
        setPoints((prev) => {
          const next = [...prev, p]
          if (next.length === 4) {
            const r = fitRectangle(next)
            setDraft((d) => ({ ...d, center: r.center, baseSize: [clampSize(r.size[0]), clampSize(r.size[1])], scale: 1, rotation: r.rotation }))
            setMarking(false)
            audio.play('confirm')
            return []
          }
          return next
        })
        return true
      },
    }
    return () => {
      cornerApi.current = null
    }
  }, [marking, session, cornerApi])

  const share = () => {
    const cal: Omit<Calibration, 'version'> = {
      surface: draft.surface,
      boardWidth,
      center: draft.center,
      size,
      rotation: draft.rotation,
      gravity: defaultGravity(draft.surface),
    }
    sendCalibration(cal)
    setEditing(false)
    audio.play('confirm')
    haptic('success')
  }

  if (!hasPose && editing) {
    return <Coach text="Apuntá la cámara a la hoja impresa. Cuando la reconozca vas a ver sus cuadrados remarcados en amarillo." />
  }

  if (marking) {
    return (
      <div className="glass calib">
        <p className="calib__title">Tocá las 4 esquinas del área ({points.length}/4)</p>
        <p className="muted" style={{ fontSize: 'var(--t-s)' }}>
          Sobre la mesa, en cualquier orden. Mantené la hoja a la vista mientras marcás.
        </p>
        <div className="btn-row">
          <button type="button" className="btn btn--ghost btn--small" disabled={!points.length} onClick={() => setPoints((p) => p.slice(0, -1))}>
            Deshacer
          </button>
          <button type="button" className="btn btn--ghost btn--small" onClick={() => (setMarking(false), setPoints([]))}>
            Cancelar
          </button>
        </div>
      </div>
    )
  }

  if (!editing && room.calibration) {
    return <StartPanel room={room} onEdit={() => (setDraft(fromCalibration(room.calibration, draft.surface)), setEditing(true))} />
  }

  return (
    <div className="glass calib">
      <div className="row row--between">
        <p className="calib__title">Prepará el área de juego</p>
        {guess && guess !== draft.surface && surfaces.includes(guess) && (
          <button type="button" className="link-btn" onClick={() => setDraft((d) => ({ ...d, surface: guess, baseSize: [...DEFAULT_AREA_SIZE[guess]] as Vec2, rotation: autoRotation(session, guess) }))}>
            Parece {SURFACE_LABEL[guess].toLowerCase()}
          </button>
        )}
      </div>
      {surfaces.length > 1 && (
        <div className="segmented" role="group" aria-label="Superficie">
          {surfaces.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={draft.surface === s}
              onClick={() => setDraft((d) => ({ ...d, surface: s, baseSize: [...DEFAULT_AREA_SIZE[s]] as Vec2, center: [0, 0], scale: 1, rotation: autoRotation(session, s) }))}
            >
              {SURFACE_LABEL[s]}
            </button>
          ))}
        </div>
      )}
      <label className="slider-row">
        <span>Tamaño</span>
        <input
          type="range"
          min={0.4}
          max={2.2}
          step={0.05}
          value={draft.scale}
          onChange={(e) => setDraft((d) => ({ ...d, scale: Number(e.target.value) }))}
        />
        <output>
          {Math.round(size[0] * 100)}×{Math.round(size[1] * 100)}
        </output>
      </label>
      <label className="slider-row">
        <span>Giro</span>
        <input
          type="range"
          min={-180}
          max={180}
          step={1}
          value={Math.round((draft.rotation * 180) / Math.PI)}
          onChange={(e) => setDraft((d) => ({ ...d, rotation: (Number(e.target.value) * Math.PI) / 180 }))}
        />
        <output>{Math.round((draft.rotation * 180) / Math.PI)}°</output>
      </label>
      <div className="btn-row">
        <button type="button" className="btn btn--ghost btn--small" onClick={() => setDraft((d) => ({ ...d, rotation: wrap(d.rotation + Math.PI / 2) }))}>
          <Icon name="refresh" size={18} /> Girar 90°
        </button>
        <button type="button" className="btn btn--ghost btn--small" onClick={() => (setPoints([]), setMarking(true))}>
          <Icon name="grid" size={18} /> Marcar esquinas
        </button>
      </div>
      <button type="button" className="btn btn--primary btn--block" onClick={share}>
        Compartir esta área
      </button>
    </div>
  )
}

function StartPanel({ room, onEdit }: { room: RoomState; onEdit: () => void }): ReactElement {
  const playerId = useStore((s) => s.playerId)
  const others = room.players.filter((p) => p.id !== playerId && p.connected)
  const pending = others.filter((p) => !p.ready)
  const start = () => {
    audio.unlock()
    send({ t: 'room:start' })
  }
  return (
    <div className="glass calib">
      <div className="row row--between">
        <p className="calib__title">Área compartida</p>
        <button type="button" className="link-btn" onClick={onEdit}>
          Ajustar
        </button>
      </div>
      <PlayerAlignment room={room} />
      <button type="button" className="btn btn--go btn--block" disabled={pending.length > 0} onClick={start}>
        <Icon name="play" size={20} />
        {pending.length ? `Esperando a ${pending.length === 1 ? pending[0].name : `${pending.length} jugadores`}` : 'Empezar partida'}
      </button>
    </div>
  )
}

export function PlayerAlignment({ room }: { room: RoomState }): ReactElement {
  const playerId = useStore((s) => s.playerId)
  return (
    <ul className="players" aria-label="Estado de cada teléfono">
      {room.players.map((p) => {
        const status = !p.connected ? ['Sin conexión', 'stop'] : p.aligned ? (p.ready || p.id === room.hostId ? ['Listo', 'go'] : ['Ve el área', 'warn']) : ['Buscando la hoja', 'warn']
        return (
          <li key={p.id} className="player" style={{ background: 'rgba(38,42,94,0.6)', padding: '6px 10px' }}>
            <Avatar avatar={p.avatar} color={p.color} size={28} />
            <span className="player__name" style={{ flex: 1, fontSize: 'var(--t-s)' }}>
              {p.id === playerId ? `${p.name} (vos)` : p.name}
            </span>
            <span className={`badge badge--${status[1]}`}>{status[0]}</span>
          </li>
        )
      })}
    </ul>
  )
}

export function GuestCalibration({ hud, room }: { hud: SessionHud; room: RoomState }): ReactElement {
  const playerId = useStore((s) => s.playerId)
  const me = room.players.find((p) => p.id === playerId)
  const hasPose = hud.view === 'virtual' || hud.tracking === 'tracking' || hud.tracking === 'bridging'
  if (!room.calibration) {
    return (
      <Coach
        text={
          hasPose
            ? 'Ya ves la hoja. El anfitrión está marcando el área de juego.'
            : 'Apuntá la cámara a la hoja impresa mientras el anfitrión marca el área.'
        }
      />
    )
  }
  if (!hasPose) return <Coach text="Buscá la hoja con la cámara para ubicar el área compartida." />
  const ready = !!me?.ready
  return (
    <div className="glass calib">
      <p className="calib__title">{ready ? 'Esperando al anfitrión' : '¿Ves el área sobre la mesa?'}</p>
      <p className="muted" style={{ fontSize: 'var(--t-s)' }}>
        Los cuadrados amarillos tienen que coincidir con los de la hoja. Si no coinciden, revisá en Ajustes el ancho impreso.
      </p>
      <button
        type="button"
        className={`btn btn--block ${ready ? 'btn--ghost' : 'btn--go'}`}
        onClick={() => {
          audio.unlock()
          audio.play(ready ? 'back' : 'ready')
          haptic('select')
          send({ t: 'room:ready', ready: !ready })
        }}
      >
        {ready ? 'Todavía no' : 'Estoy listo'}
      </button>
    </div>
  )
}

export function Coach({ text }: { text: string }): ReactElement {
  const sheetCells = useMemo(
    () =>
      [0, 1, 2, 3, 4, 5].map((i) => ({
        left: `${8 + (i % 3) * 30}%`,
        top: `${12 + Math.floor(i / 3) * 44}%`,
      })),
    [],
  )
  return (
    <div className="glass coach" role="status">
      <div className="coach__sheet" aria-hidden="true">
        {sheetCells.map((s, i) => (
          <i key={i} style={s} />
        ))}
      </div>
      <p>{text}</p>
    </div>
  )
}

function fromCalibration(cal: Calibration | null, fallback: Surface): Draft {
  if (!cal) return { surface: fallback, center: [0, 0], baseSize: [...DEFAULT_AREA_SIZE[fallback]] as Vec2, scale: 1, rotation: 0 }
  return { surface: cal.surface, center: cal.center, baseSize: cal.size, scale: 1, rotation: cal.rotation }
}

/** Orientación inicial: frente del área hacia el anfitrión (mesa/techo) o X horizontal (pared). */
function autoRotation(session: ARSession, surface: Surface): number {
  if (surface === 'wall') {
    const up = session.upOnSheet()
    return up ? wallRotationFromUp(up) : 0
  }
  const t = session.tracker
  if (!t || !t.hasPose) return 0
  const cx = t.position.x
  const cy = t.position.y
  if (Math.hypot(cx, cy) < 0.05) return 0
  // +Z del área = (sin r, −cos r) en el plano de la hoja → que apunte hacia el teléfono.
  const r = Math.atan2(cx, -cy)
  // Se ajusta a múltiplos de 90° respecto de la hoja (la hoja suele estar alineada con la mesa).
  return wrap(Math.round(r / (Math.PI / 2)) * (Math.PI / 2))
}

function wrap(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2
  while (a <= -Math.PI) a += Math.PI * 2
  return a
}

export function isHostNow(room: RoomState): boolean {
  return room.hostId === getState().playerId
}
