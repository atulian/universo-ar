// Pantalla de juego: cámara + mundo 3D compartido + calibración + interfaz del juego.

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type PointerEvent as RPointerEvent, type ReactElement, type WheelEvent as RWheelEvent } from 'react'
import type { ServerMessage } from '../../shared/protocol'
import { defaultCalibration } from '../../shared/area'
import { getGame, getMode } from '../../shared/games'
import { SURFACE_LABEL } from '../../shared/types'
import { ARSession } from '../app/ARSession'
import { CameraError } from '../ar/CameraSource'
import { leaveRoom, net, send } from '../app/controller'
import { audio } from '../engine/audio'
import { QUALITY_LABEL } from '../engine/quality'
import { getClientGame } from '../games'
import type { ClientGame, GameContext } from '../games/types'
import { getState, updateSettings, useStore } from '../state/store'
import { Icon } from '../ui/icons'
import { BottomSheet } from '../ui/Sheet'
import { MarkerSheet } from '../ui/MarkerSheet'
import { Coach, GuestCalibration, HostCalibration, type CornerApi } from './game/CalibrationPanel'
import { ResultsPanel } from './game/ResultsPanel'

const DEBUG = (() => {
  try {
    return localStorage.getItem('uar.debug') === '1'
  } catch {
    return false
  }
})()

const TRACK_LABEL: Record<string, [string, string]> = {
  idle: ['Cámara apagada', ''],
  searching: ['Buscando la hoja', 'warn'],
  tracking: ['Hoja a la vista', 'go'],
  bridging: ['Sosteniendo con giroscopio', 'warn'],
  lost: ['Hoja perdida', 'stop'],
}

export function GameScreen(): ReactElement | null {
  const room = useStore((s) => s.room)
  const playerId = useStore((s) => s.playerId)
  const showStats = useStore((s) => s.settings.showStats)
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [session, setSession] = useState<ARSession | null>(null)
  const [game, setGame] = useState<ClientGame | null>(null)
  const [camError, setCamError] = useState('')
  const [starting, setStarting] = useState(false)
  const [menu, setMenu] = useState(false)
  const [sheet, setSheet] = useState(false)
  const cornerApi = useRef<CornerApi | null>(null)

  // Sesión AR (una por visita a la pantalla).
  useEffect(() => {
    const s = new ARSession(canvasRef.current!, videoRef.current!)
    setSession(s)
    // Si la cámara ya tiene permiso, arranca sola.
    navigator.permissions
      ?.query({ name: 'camera' as PermissionName })
      .then((st) => {
        if (st.state === 'granted') void (isFree() ? s.startFree() : s.startAR()).catch(() => undefined)
      })
      .catch(() => undefined)
    return () => {
      s.dispose()
      setSession(null)
    }
  }, [])

  const hudStore = session?.hud
  const hud = useSyncExternalStore(
    hudStore?.subscribe ?? noopSubscribe,
    hudStore?.get ?? emptyHud,
  )

  // Calibración compartida → área en este teléfono.
  const calVersion = room?.calibration?.version ?? 0
  useEffect(() => {
    if (!session || !room) return
    session.setCalibration(room.calibration)
  }, [session, calVersion]) // eslint-disable-line react-hooks/exhaustive-deps

  // Escena del juego + mensajes de red.
  const gameId = room?.gameId ?? ''
  useEffect(() => {
    if (!session || !gameId) return
    const def = getClientGame(gameId)
    if (!def) return
    let seq = 0
    const ctx: GameContext = {
      engine: session.engine,
      playerId: getState().playerId,
      room: () => getState().room!,
      calibration: () => getState().room?.calibration ?? { ...defaultCalibration('table'), version: 0 },
      send: (input) => net.send({ t: 'input', seq: ++seq, input }),
      serverNow: () => net.serverNow(),
      hasPose: () => session.hasPose,
      free: {
        video: videoRef.current!,
        view: () => session.hud.state.view,
        facing: () => session.camera?.facing ?? 'environment',
        flip: () => session.startFree(session.camera?.facing === 'user' ? 'environment' : 'user'),
        gyro: () => session.gyroQuaternion(),
        askGyro: () => session.askGyro(),
        setReady: (fn) => (session.freeReady = fn),
      },
    }
    const g = def.create(ctx)
    setGame(g)
    // Gancho de diagnóstico para las pruebas automáticas (solo con uar.debug = 1).
    const debug = DEBUG ? { session, game: g, events: [] as string[], log: [] as { time: number; event: unknown }[] } : null
    if (debug) (window as unknown as { __uar: unknown }).__uar = debug
    const offMsg = net.onMessage((m: ServerMessage) => {
      if (m.t === 'snap') g.onSnapshot(m.time, m.state)
      else if (m.t === 'event') {
        g.onEvent(m.time, m.event)
        if (debug) {
          debug.events.push(`${m.event.k}:${m.event.by ?? ''}`)
          debug.log.push({ time: m.time, event: m.event })
          if (debug.log.length > 400) debug.log.shift()
        }
      } else if (m.t === 'poses') g.onPoses(m.poses)
    })
    const offFrame = session.engine.onFrame(({ dt, time }) => g.update(dt, time))
    return () => {
      offMsg()
      offFrame()
      g.dispose()
      setGame(null)
    }
  }, [session, gameId])

  useEffect(() => {
    if (room?.calibration && game) game.onCalibration(room.calibration)
  }, [game, calVersion]) // eslint-disable-line react-hooks/exhaustive-deps

  // Guías de calibración visibles solo mientras se calibra.
  const phase = room?.phase
  useEffect(() => {
    if (!session) return
    const calibrating = phase === 'calibrating' && !isFree()
    session.showGuides(calibrating, calibrating)
  }, [session, phase])

  // Música según la fase.
  useEffect(() => {
    if (phase === 'playing') {
      audio.startMusic()
      const g = getGame(room!.gameId)
      audio.setMusicIntensity(g && getMode(g, room!.modeId).duration ? 0.8 : 0.4)
    } else if (phase === 'results') {
      audio.setMusicIntensity(0.2)
    } else {
      audio.stopMusic()
    }
  }, [phase]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => audio.stopMusic(), [])

  const startCamera = useCallback(async () => {
    if (!session) return
    audio.unlock()
    setStarting(true)
    setCamError('')
    try {
      await (isFree() ? session.startFree() : session.startAR())
    } catch (e) {
      setCamError(e instanceof CameraError ? e.message : 'No se pudo abrir la cámara. Cerrá otras apps que la estén usando y probá de nuevo.')
    } finally {
      setStarting(false)
    }
  }, [session])

  const startVirtual = useCallback(() => {
    audio.unlock()
    if (isFree()) session?.startFreeVirtual()
    else session?.startVirtual()
  }, [session])

  // ───────────── Toques ─────────────
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gamePointer = useRef<number | null>(null)
  const pinch = useRef(0)
  const mid = useRef<{ x: number; y: number } | null>(null)

  const onDown = (e: RPointerEvent<HTMLDivElement>) => {
    audio.unlock()
    e.currentTarget.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      pinch.current = Math.hypot(a.x - b.x, a.y - b.y)
      mid.current = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      // Sin cámara, dos dedos manejan la vista: el primero deja de actuar en el juego.
      if (hud.view === 'virtual' && game && gamePointer.current !== null) {
        const g = pointers.current.get(gamePointer.current)
        game.onPointer({ kind: 'cancel', x: g?.x ?? e.clientX, y: g?.y ?? e.clientY, id: gamePointer.current })
        gamePointer.current = null
      }
      return
    }
    if (phase === 'calibrating' && cornerApi.current?.tap(e.clientX, e.clientY)) return
    if ((phase === 'playing' || (phase === 'calibrating' && def?.warm)) && game && gamePointer.current === null) {
      if (game.onPointer({ kind: 'down', x: e.clientX, y: e.clientY, id: e.pointerId })) {
        gamePointer.current = e.pointerId
        return
      }
      gamePointer.current = e.pointerId
    }
  }

  const onMove = (e: RPointerEvent<HTMLDivElement>) => {
    const prev = pointers.current.get(e.pointerId)
    if (!prev) return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    let consumed = false
    if (game && gamePointer.current === e.pointerId) {
      consumed = game.onPointer({ kind: 'move', x: e.clientX, y: e.clientY, id: e.pointerId })
    }
    if (consumed || hud.view !== 'virtual' || !session) return
    if (pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()]
      const d = Math.hypot(a.x - b.x, a.y - b.y)
      if (pinch.current > 0) session.engine.zoomBy(pinch.current / d)
      pinch.current = d
      // Arrastrar con dos dedos gira la vista alrededor de la mesa.
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      if (mid.current) {
        session.engine.setAutoRotate(0)
        session.engine.orbitBy(-(m.x - mid.current.x) * 0.008, (m.y - mid.current.y) * 0.006)
      }
      mid.current = m
    } else {
      session.engine.setAutoRotate(0)
      session.engine.orbitBy(-(e.clientX - prev.x) * 0.008, (e.clientY - prev.y) * 0.006)
    }
  }

  const onUp = (e: RPointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId)
    if (pointers.current.size < 2) {
      pinch.current = 0
      mid.current = null
    }
    if (game && gamePointer.current === e.pointerId) {
      game.onPointer({ kind: e.type === 'pointercancel' ? 'cancel' : 'up', x: e.clientX, y: e.clientY, id: e.pointerId })
      gamePointer.current = null
    }
  }

  const onWheel = (e: RWheelEvent) => {
    if (hud.view === 'virtual') session?.engine.zoomBy(e.deltaY > 0 ? 1.08 : 0.93)
  }

  if (!room) return null
  const host = room.hostId === playerId
  const def = getClientGame(room.gameId)
  const Hud = def?.Hud
  const Ready = def?.Ready
  const Results = def?.Results
  const gameInfo = getGame(room.gameId)
  const free = !!gameInfo?.free
  const canVirtual = !free || !!(gameInfo && getMode(gameInfo, room.modeId).virtual)
  const track = TRACK_LABEL[hud.view === 'virtual' ? 'tracking' : hud.tracking] ?? TRACK_LABEL.idle
  const lostDuringPlay = !free && hud.view === 'ar' && phase !== 'calibrating' && (hud.tracking === 'searching' || hud.tracking === 'lost')

  return (
    <div className={`stage${hud.view === 'virtual' ? ' stage--virtual' : ''}`}>
      <video ref={videoRef} playsInline muted />
      <canvas ref={canvasRef} />
      <div
        style={{ position: 'absolute', inset: 0, touchAction: 'none' }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onWheel={onWheel}
        aria-label="Área de juego"
      />

      <div className="hud">
        <div className="hud__top">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-start' }}>
            <button type="button" className="icon-btn" onClick={() => setMenu(true)} aria-label="Menú de la partida">
              <Icon name="menu" />
            </button>
            {hud.view !== 'none' && !free && (
              <div className="glass track-pill" role="status">
                <span className={`dot${track[1] ? ` dot--${track[1]}` : ''}`} />
                {hud.view === 'virtual' ? 'Vista 3D sin cámara' : track[0]}
              </div>
            )}
          </div>
          <div style={{ minWidth: 44, display: 'flex', justifyContent: 'flex-end' }}>
            {Hud && game && (phase !== 'calibrating' || !def?.warm || hud.view !== 'none') && <Hud game={game} room={room} playerId={playerId} phase="top" />}
          </div>
        </div>

        <div className="hud__bottom">
          {phase === 'calibrating' && free && Ready && game && hud.view !== 'none' && <Ready game={game} room={room} playerId={playerId} />}
          {phase === 'calibrating' && !free && session && hud.view !== 'none' && (host ? <HostCalibration session={session} hud={hud} room={room} cornerApi={cornerApi} /> : <GuestCalibration hud={hud} room={room} />)}
          {phase === 'playing' && Hud && game && <Hud game={game} room={room} playerId={playerId} phase="bottom" />}
        </div>
      </div>

      <div className="hud__center">
        {(phase === 'playing' || (phase === 'calibrating' && def?.warm && hud.view !== 'none')) && Hud && game && <Hud game={game} room={room} playerId={playerId} phase="center" />}
        {lostDuringPlay && phase === 'playing' && (
          <div style={{ pointerEvents: 'none' }}>
            <Coach text="Volvé a apuntar a la hoja para seguir viendo el juego." />
          </div>
        )}
      </div>

      {phase === 'results' && (
        <div className="hud" style={{ justifyContent: 'center' }}>
          <ResultsPanel room={room}>{Results && game && <Results game={game} room={room} />}</ResultsPanel>
        </div>
      )}

      {showStats && hud.view !== 'none' && (
        <div className="glass debug" aria-hidden="true">
          {`${hud.fps} FPS  ${QUALITY_LABEL[hud.profile]}\n`}
          {free
            ? ((game as { stats?: string } | null)?.stats ?? '')
            : hud.view === 'ar'
            ? `detección ${hud.detectMs} ms  ${hud.detectHz} Hz\nmarcadores ${hud.markers}/6  calidad ${Math.round(hud.quality * 100)} %\ncampo visual ${fovDeg(hud.fNorm)}°  confianza ${hud.focalConfidence}\ngiroscopio ${hud.gyro ? 'validado' : 'no'}`
            : 'sin cámara'}
        </div>
      )}

      {hud.view === 'none' && (
        <div className="gate">
          <div className="gate__inner">
            <h1 style={{ fontSize: 'var(--t-2xl)' }}>{gameInfo?.name ?? 'Partida'}</h1>
            <p style={{ color: 'var(--paper-dim)' }}>
              {free
                ? def?.gate?.text
                : 'Activá la cámara y apuntala a la hoja impresa: es la referencia que comparten todos los teléfonos para ver el juego en el mismo lugar.'}
            </p>
            <p className="muted" style={{ fontSize: 'var(--t-s)' }}>
              La imagen de la cámara no sale de tu teléfono ni se guarda.
            </p>
            {camError && (
              <p className="badge badge--stop" role="alert" style={{ whiteSpace: 'normal', padding: '10px 14px', fontSize: 'var(--t-s)' }}>
                {camError}
              </p>
            )}
            <button type="button" className="btn btn--primary btn--big" disabled={!session || starting} onClick={startCamera}>
              <Icon name="camera" /> {starting ? 'Abriendo cámara' : 'Activar cámara'}
            </button>
            {canVirtual && (
              <button type="button" className="btn btn--ghost" disabled={!session} onClick={startVirtual}>
                <Icon name="eye" /> {(free && def?.gate?.virtual) || 'Ver en 3D sin cámara'}
              </button>
            )}
            {!free && (
              <button type="button" className="link-btn" style={{ alignSelf: 'center' }} onClick={() => setSheet(true)}>
                No tengo la hoja impresa
              </button>
            )}
          </div>
        </div>
      )}

      <BottomSheet open={menu} onClose={() => setMenu(false)} label="Menú de la partida">
        <h2 style={{ fontSize: 'var(--t-l)' }}>Sala {room.code}</h2>
        {room.calibration && !free && (
          <p className="muted" style={{ fontSize: 'var(--t-s)' }}>
            {SURFACE_LABEL[room.calibration.surface]}, área de {Math.round(room.calibration.size[0] * 100)} × {Math.round(room.calibration.size[1] * 100)} cm
          </p>
        )}
        {host && !free && phase !== 'calibrating' && (
          <button type="button" className="btn btn--block" onClick={() => (send({ t: 'room:calibrate' }), setMenu(false))}>
            <Icon name="grid" /> Recalibrar el área
          </button>
        )}
        {hud.view === 'ar' && !free && (
          <button type="button" className="btn btn--block" onClick={() => (session?.tracker?.resetTracking(false), setMenu(false))}>
            <Icon name="refresh" /> Reiniciar seguimiento
          </button>
        )}
        {hud.view === 'virtual' ? (
          <button type="button" className="btn btn--block" onClick={() => (setMenu(false), void startCamera())}>
            <Icon name="camera" /> Usar la cámara
          </button>
        ) : (
          canVirtual && (
            <button type="button" className="btn btn--block" onClick={() => (startVirtual(), setMenu(false))}>
              <Icon name="eye" /> {(free && def?.gate?.virtual) || 'Ver en 3D sin cámara'}
            </button>
          )
        )}
        <div className="setting">
          <div className="setting__text">
            Diagnóstico
            <span>Cuadros por segundo y datos del seguimiento</span>
          </div>
          <button type="button" role="switch" className="switch" aria-checked={showStats} aria-label="Diagnóstico" onClick={() => updateSettings({ showStats: !showStats })} />
        </div>
        {host && (
          <button type="button" className="btn btn--ghost btn--block" onClick={() => (send({ t: 'room:lobby' }), setMenu(false))}>
            Volver a la sala
          </button>
        )}
        <button type="button" className="btn btn--danger btn--block" onClick={leaveRoom}>
          <Icon name="door" /> Salir de la sala
        </button>
      </BottomSheet>

      <BottomSheet open={sheet} onClose={() => setSheet(false)} label="Hoja de calibración">
        <h2 style={{ fontSize: 'var(--t-l)' }}>La hoja de calibración</h2>
        <div className="sheet-preview">
          <MarkerSheet />
        </div>
        <p className="muted" style={{ fontSize: 'var(--t-s)' }}>
          Imprimila en A4 al 100 % desde Inicio, en «Hoja de marcadores». Si no tenés impresora, podés mostrarla en la pantalla de una notebook o tablet apoyada sobre la mesa y cargar en Ajustes el ancho que mide la grilla.
        </p>
        <button type="button" className="btn btn--block" onClick={() => setSheet(false)}>
          Entendido
        </button>
      </BottomSheet>
    </div>
  )
}

/** El juego de la sala usa la cámara libre, sin hoja. */
function isFree(): boolean {
  return !!getGame(getState().room?.gameId ?? '')?.free
}

function fovDeg(fNorm: number): number {
  if (!fNorm) return 0
  return Math.round((2 * Math.atan(0.5 / fNorm) * 180) / Math.PI)
}

const noopSubscribe = () => () => undefined
const EMPTY = {
  view: 'none' as const,
  tracking: 'idle' as const,
  quality: 0,
  fNorm: 0,
  focalConfidence: 0,
  gyro: false,
  upKnown: false,
  fps: 0,
  detectMs: 0,
  detectHz: 0,
  profile: 'high' as const,
  markers: 0,
}
const emptyHud = () => EMPTY
