// Interfaz de Wall Climbers: marcar el lugar, elegir piezas y trepar. Los controles quedan en
// las esquinas de abajo, donde apoyan los pulgares.

import { useRef, useSyncExternalStore, type PointerEvent, type ReactElement } from 'react'
import { RACE_ROUNDS, TEAM_LEVELS, TEAM_LIVES, pieceDef, type PieceKind } from '../../../shared/climb'
import type { RoomState } from '../../../shared/types'
import { audio } from '../../engine/audio'
import { haptic } from '../../engine/haptics'
import type { HudProps } from '../index'
import type { ClientGame } from '../types'
import { Waiting } from '../Waiting'
import type { ClimbGame, ClimbHudState } from './ClimbGame'

const ICON: Record<PieceKind, ReactElement> = {
  viga: <path d="M3 9h18v5H3zM6 14v4M18 14v4M9 9v5M15 9v5" />,
  tabla: <path d="M3 10l8-1M13 9l8 2M3 13l8-1M13 12l8 2M11 9l1 6M7 17v2M17 18v2" />,
  carro: <path d="M4 8h16v5H4zM2 18h20M8 13v0M7.5 15.5a1.6 1.6 0 1 0 .1 0M16.5 15.5a1.6 1.6 0 1 0 .1 0M8 4l-2 0M18 4l-2 0" />,
  resorte: <path d="M6 5h12M7 5l10 3.5L7 12l10 3.5L7 19M5 20h14" />,
  red: <path d="M6 3v18M12 3v18M18 3v18M4 6h16M4 11h16M4 16h16" />,
  clavos: <path d="M3 19h18M5 19l2.5-11L10 19M9.500 19L12 6l2.500 13M14 19l2.500-11L19 19" />,
  sierra: <path d="M12 4l1.500 2.500L16.500 5l.3 3 3 .3-1.300 2.700L21 12l-2.500 1.200 1.300 2.700-3 .3-.3 3-3-1.500L12 20l-1.500-2.300-3 1.500-.3-3-3-.3 1.300-2.700L3 12l2.500-1.200L4.200 8.300l3-.3.3-3 3 1.500zM12 10.500a1.500 1.500 0 1 0 .1 0" />,
  vapor: <path d="M3 9h5v6H3zM8 10.500h2v3H8zM13 8c2-1.500 3 1.500 5 0s2 0 3 0M13 12c2-1.500 3 1.500 5 0s2 0 3 0M13 16c2-1.500 3 1.500 5 0s2 0 3 0" />,
  cable: <path d="M13 3l-6 10h5l-1 8 6-11h-5zM3 8v8M21 8v8" />,
}

function PieceIcon({ kind }: { kind: PieceKind }): ReactElement {
  return (
    <svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {ICON[kind]}
    </svg>
  )
}

function useClimb(game: ClientGame): [ClimbGame, ClimbHudState] {
  const cg = game as ClimbGame
  return [cg, useSyncExternalStore(cg.hud.subscribe, cg.hud.get)]
}

/** Marcar el lugar: el recuadro sigue a la cámara y al tocar se rompe la pared. */
function Aiming({ cg, hud }: { cg: ClimbGame; hud: ClimbHudState }): ReactElement {
  return (
    <div className="glass calib">
      <p className="calib__title">{hud.bad ? 'Subí un poco la cámara' : hud.surface === 'techo' ? 'Apuntando al techo' : 'Apuntando a la pared'}</p>
      <p className="muted" style={{ fontSize: 'var(--t-s)' }}>
        {hud.gyro
          ? 'Parate a unos dos metros. Si juegan de a varios, pónganse uno al lado del otro y apunten todos al mismo lugar: una ventana, un cuadro o una llave de luz sirven de guía.'
          : 'Este teléfono no comparte hacia dónde apunta: el hueco va a quedar fijo en la pantalla. Se puede jugar igual.'}
      </p>
      <label className="slider-row" style={{ gridTemplateColumns: '64px 1fr' }}>
        Tamaño
        <input type="range" min={0.6} max={1.7} step={0.02} value={hud.size} onChange={(e) => cg.setSize(Number(e.target.value))} aria-label="Tamaño del hueco" />
      </label>
      <button type="button" className="btn btn--primary btn--block btn--big" disabled={hud.bad} onClick={() => void cg.open()}>
        Romper la pared acá
      </button>
    </div>
  )
}

function Build({ cg, hud }: { cg: ClimbGame; hud: ClimbHudState }): ReactElement {
  const kind = hud.pick >= 0 ? hud.hand[hud.pick] : null
  const none = hud.hand.every((h) => !h)
  if (none || hud.ok)
    return (
      <div className="cl-build">
        <p className="cl-tip glass">{hud.scores.length > 1 ? 'Listo. Falta que termine el resto' : 'Listo, ya arranca'}</p>
      </div>
    )
  return (
    <div className="cl-build">
      <p className="cl-tip glass">{kind ? `${pieceDef(kind).name}. ${pieceDef(kind).hint}` : 'Elegí una pieza y tocá la pared donde la querés'}</p>
      <div className="cl-hand" role="group" aria-label="Tus piezas">
        {hud.hand.map((h, i) =>
          h ? (
            <button key={i} type="button" className={`cl-card${pieceDef(h).trap ? ' cl-card--trap' : ''}`} aria-pressed={hud.pick === i} onClick={() => cg.choose(i)}>
              <PieceIcon kind={h} />
              <span>{pieceDef(h).name}</span>
            </button>
          ) : (
            <span key={i} className="cl-card cl-card--used" aria-hidden />
          ),
        )}
      </div>
      <div className="btn-row">
        <button type="button" className="btn" onClick={() => cg.setOk(true)}>
          No pongo más
        </button>
        <button type="button" className="btn btn--go" disabled={!kind || !hud.canPut} onClick={() => cg.put()}>
          Poner acá
        </button>
      </div>
    </div>
  )
}

function Pad({ cg }: { cg: ClimbGame }): ReactElement {
  const id = useRef<number | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (id.current !== e.pointerId) return
    const r = ref.current!.getBoundingClientRect()
    const k = (e.clientX - r.left) / r.width - 0.5
    const dx = Math.abs(k) < 0.04 ? 0 : Math.sign(k)
    cg.setDir(dx)
    ref.current!.dataset.dir = String(dx)
  }
  const end = (e: PointerEvent<HTMLDivElement>) => {
    if (id.current !== e.pointerId) return
    id.current = null
    cg.setDir(0)
    ref.current!.dataset.dir = '0'
  }
  return (
    <div className="cl-controls">
      <div
        ref={ref}
        className="cl-pad"
        role="group"
        aria-label="Moverse: izquierda y derecha"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          id.current = e.pointerId
          audio.unlock()
          haptic('tap')
          move(e)
        }}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
      >
        <svg viewBox="0 0 24 24" aria-hidden>
          <path d="M15 5l-7 7 7 7" />
        </svg>
        <svg viewBox="0 0 24 24" aria-hidden>
          <path d="M9 5l7 7-7 7" />
        </svg>
      </div>
      <button
        type="button"
        className="cl-jump"
        aria-label="Saltar"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          haptic('tap')
          cg.setJump(true)
        }}
        onPointerUp={() => cg.setJump(false)}
        onPointerCancel={() => cg.setJump(false)}
        onContextMenu={(e) => e.preventDefault()}
      >
        <svg viewBox="0 0 24 24" aria-hidden>
          <path d="M5 13l7-7 7 7M12 6v13" />
        </svg>
      </button>
    </div>
  )
}

export function ClimbHud({ game, room, playerId, phase }: HudProps): ReactElement | null {
  const [cg, hud] = useClimb(game)
  if (room.phase !== 'playing' && room.phase !== 'calibrating') return null
  const wait = room.phase === 'calibrating'

  if (phase === 'top') {
    if (wait)
      return (
        <Waiting
          room={room}
          playerId={playerId}
          ready={!hud.aiming}
          hint="Primero marcá el lugar"
          action={
            hud.aiming ? undefined : (
              <button type="button" className="link-btn" onClick={() => cg.replace()}>
                Mover el hueco
              </button>
            )
          }
        />
      )
    return (
      <div className="cl-top">
        <div className="glass cl-round">
          <b>{hud.race ? `Ronda ${hud.round} de ${RACE_ROUNDS}` : `Nivel ${hud.round} de ${TEAM_LEVELS}`}</b>
          {!hud.race && (
            <span className="cl-lives" aria-label={`${hud.lives} vidas`}>
              {Array.from({ length: TEAM_LIVES }, (_, i) => (
                <i key={i} className={i < hud.lives ? 'on' : ''} />
              ))}
            </span>
          )}
        </div>
        <ul className="cl-scores" aria-label="Jugadores">
          {hud.scores.map((s) => (
            <li key={s.id} className={`glass${s.st === 3 ? ' is-out' : ''}`} style={{ '--c': s.color } as React.CSSProperties}>
              <i style={{ height: `${s.h * 100}%` }} />
              <span>{s.me ? 'Vos' : s.name.slice(0, 9)}</span>
              {hud.race && <b>{s.pts}</b>}
              {hud.phase === 'armar' && s.ok && <em>listo</em>}
              {s.st === 2 && <em>llegó</em>}
            </li>
          ))}
        </ul>
        {!hud.aiming && (
          <div className="cl-tools">
            <button type="button" className="icon-btn" aria-label={hud.closer ? 'Alejar' : 'Acercar'} aria-pressed={hud.closer} onClick={() => cg.toggleCloser()}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d={`M10.500 4a6.500 6.500 0 1 0 .1 0M15.500 15.500L20 20M7.500 10.500h6${hud.closer ? '' : 'M10.500 7.500v6'}`} />
              </svg>
            </button>
            <button type="button" className="icon-btn" aria-label="Mover el hueco" onClick={() => cg.replace()}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3" />
              </svg>
            </button>
          </div>
        )}
      </div>
    )
  }

  if (phase === 'center') {
    if (hud.aiming) return null
    const text =
      hud.phase === 'armar' && !wait
        ? hud.left > 0 && (
            <p key="armar" className={`cl-clock${hud.left <= 5 ? ' is-hot' : ''}`}>
              {hud.left}
            </p>
          )
        : null
    return (
      <>
        {text}
        {hud.phase === 'cuenta' && hud.left > 0 && (
          <div className="cl-count">
            <p>{hud.theme}</p>
            <b key={hud.left} className="big-count">
              {hud.left}
            </b>
          </div>
        )}
        {hud.phase === 'puntos' && (
          <div className="glass cl-score">
            <p className="calib__title">{hud.race ? `Ronda ${hud.round}` : hud.scores.every((s) => s.st === 2) ? '¡Nivel superado!' : hud.lives > 0 ? 'No llegaron todos' : 'Se quedaron sin vidas'}</p>
            <ul>
              {[...hud.scores]
                .sort((a, b) => b.pts - a.pts)
                .map((s) => (
                  <li key={s.id}>
                    <i style={{ background: s.color }} />
                    <span>{s.me ? 'Vos' : s.name}</span>
                    <em>{s.st === 2 ? 'Llegó' : 'No llegó'}</em>
                    {hud.race && <b>{s.pts}</b>}
                  </li>
                ))}
            </ul>
            {!hud.race && hud.lives > 0 && !hud.scores.every((s) => s.st === 2) && <p className="muted">Repiten el nivel con más piezas puestas.</p>}
          </div>
        )}
        {hud.notice && (
          <p key={hud.notice.id} className={`cl-notice cl-notice--${hud.notice.tone}`} role="status">
            {hud.notice.text}
          </p>
        )}
        {hud.phase === 'trepar' && hud.st === 1 && hud.back > 1 && <p className="cl-back">Volvés en {hud.back}</p>}
        {hud.heat > 0 && <div className={`cl-heat${hud.hot ? ' cl-heat--hot' : ''}`} style={{ opacity: hud.heat }} aria-hidden />}
      </>
    )
  }

  // Abajo
  if (hud.aiming) return <Aiming cg={cg} hud={hud} />
  if (hud.phase === 'armar') return <Build cg={cg} hud={hud} />
  if (hud.phase === 'trepar' || hud.phase === 'cuenta')
    return (
      <>
        {wait && <p className="cl-tip glass">Llegá a la compuerta de arriba. En el borde se cuelga solo.</p>}
        {hud.st === 3 ? <p className="cl-tip glass">Entrás en la próxima ronda. Mirá cómo la hacen</p> : hud.st === 2 ? <p className="cl-tip glass">¡Llegaste! Mirá al resto</p> : <Pad cg={cg} />}
      </>
    )
  return null
}

export function ClimbReady({ game, room, playerId }: { game: ClientGame; room: RoomState; playerId: string }): ReactElement | null {
  return <ClimbHud game={game} room={room} playerId={playerId} phase="bottom" />
}
