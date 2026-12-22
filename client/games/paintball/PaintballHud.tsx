// Interfaz del Paintball: marcador arriba, mira al centro, arsenal y gatillo abajo.

import { useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties, type ReactElement } from 'react'
import { BOMB, FALLS_TO_WIN, KO_MS, PAINT_WEAPONS, packSplats } from '../../../shared/paintball'
import type { RoomState } from '../../../shared/types'
import { getGame, minPlayers } from '../../../shared/games'
import { send } from '../../app/controller'
import { audio } from '../../engine/audio'
import { haptic } from '../../engine/haptics'
import type { HudProps } from '../index'
import type { ClientGame } from '../types'
import { Doll } from './Doll'
import { saveDolls } from './dolls'
import type { PaintballGame } from './PaintballGame'
import { makePoster, sharePoster } from './poster'
import { toast } from '../../state/store'

const GLYPH = [
  // Siluetas de las tres marcadoras, con la tolva arriba.
  'M4 11h12v4H4zM16 12.2h4.5M20.5 11v3M12.5 15l1 5h-3l-1-5M8 11V9.8M8 9.8a2.9 2.9 0 1 1 .01 0Z',
  'M6.5 10.5h9v4h-9zM15.5 12.5h7M17.5 11v3M19.5 11v3M21.5 11v3M6.5 12.5H4a2 2 0 1 0 0 2.5h2.5M9 14.5l-1 4.5h3l.7-4.5M11 10.5V9M7.5 6.5c0-1.5 1.5-2.5 3.5-2.5s3.5 1 3.5 2.5S13 9 11 9 7.5 8 7.5 6.5Z',
  'M3 10.5h8v5H3zM11 11h11M11 13.5h11M22 10v4.5M14 13.5v3h4v-3M6 15.5l-1 4.5h3l1-4.5M7 10.5V9M4 5.5h6V9H4zM6 5.5V9M8 5.5V9',
  'M12 21a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13Zm0-13V5.5m0 0c0-2 2.5-2.5 4-1.5M8.5 14.5a3.5 3.5 0 0 1 2.5-3',
]

function Glyph({ i, size = 24 }: { i: number; size?: number }): ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={GLYPH[i]} />
    </svg>
  )
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

export function PaintballHud({ game, room, playerId, phase }: HudProps): ReactElement | null {
  const pg = game as PaintballGame
  const hud = useSyncExternalStore(pg.hud.subscribe, pg.hud.get)
  if (room.phase !== 'playing') return null
  const { me, foe } = hud
  const practice = room.modeId === 'practica'
  const falls = room.modeId === 'caidas'
  const tint = { '--mine': hud.myColor, '--theirs': hud.foeColor } as CSSProperties

  if (phase === 'top') {
    return (
      <div className="pb-board glass" style={tint} aria-label="Marcador">
        {hud.phase === 'play' && hud.left >= 0 && <b className={`pb-clock${hud.left <= 10 ? ' is-hot' : ''}`}>{clock(hud.left)}</b>}
        {falls && <span className="pb-goal">A {FALLS_TO_WIN} caídas</span>}
        <div className="pb-side pb-side--mine">
          <span>{practice ? 'Puntos' : 'Vos'}</span>
          <b>{falls ? (me?.downs ?? 0) : (me?.score ?? 0)}</b>
          {!practice && <small>{me?.pct ?? 0}% con pintura</small>}
        </div>
        {!practice && (
          <div className="pb-side pb-side--theirs">
            <span>{pg.foeName.slice(0, 10)}</span>
            <b>{falls ? (foe?.downs ?? 0) : (foe?.score ?? 0)}</b>
            <small>{foe?.pct ?? 0}% con pintura</small>
          </div>
        )}
      </div>
    )
  }

  if (phase === 'center') {
    const count = hud.phase === 'count'
    return (
      <>
        {!hud.selfie && !hud.ko && !count && (
          <div className={`pb-cross${hud.onTarget ? ' is-on' : ''}`} style={tint} aria-hidden>
            <i />
            <i />
            <i />
            <i />
            {hud.mark && (
              <span key={hud.mark.id} className={`pb-mark${hud.mark.head ? ' is-head' : ''}`}>
                <em>{hud.mark.head ? `¡Cabeza! ${hud.mark.dmg}` : hud.mark.dmg}</em>
              </span>
            )}
          </div>
        )}
        {count && hud.left > 0 && (
          <div className="pb-count" style={tint}>
            {!practice && (
              <div className="pb-vs">
                <span className="pb-vs__a">{room.players.find((p) => p.id === playerId)?.name ?? 'Vos'}</span>
                <i>contra</i>
                <span className="pb-vs__b">{pg.foeName}</span>
              </div>
            )}
            <div className="countdown" key={hud.left} aria-live="assertive">
              {hud.left}
            </div>
            <p>{practice ? 'Preparate' : 'Alejate de tu rival'}</p>
          </div>
        )}
        {hud.ko > 0 && (
          <div className="pb-ko" style={tint} role="status">
            <strong>¡Te pintaron!</strong>
            <span className="pb-ko__n" key={hud.ko}>
              {hud.ko}
            </span>
            <span>Tu pintura queda. Volvés con la vida llena.</span>
            <div className="pb-ko__bar">
              <i style={{ animationDuration: `${KO_MS}ms` }} />
            </div>
          </div>
        )}
        {!count && !hud.ko && !hud.body && !hud.virtual && !hud.selfie && <p className="pb-hint glass">Buscá a {practice ? 'alguien' : pg.foeName} con la cámara</p>}
        {hud.notice && !hud.ko && (
          <p key={hud.notice.id} className={`pb-notice pb-notice--${hud.notice.tone}`} role="status">
            {hud.notice.text}
          </p>
        )}
      </>
    )
  }

  const def = PAINT_WEAPONS[hud.weapon]
  return (
    <div className="pb-bottom" style={tint}>
      <div className="pb-left">
        {!practice && <MyDoll pg={pg} rev={hud.paintRev} id={playerId} hp={me?.hp ?? 0} />}
        {!hud.virtual && (
          <button type="button" className="btn btn--small pb-flip" onClick={() => void pg.flip()} aria-pressed={hud.selfie}>
            {hud.selfie ? 'Volver a jugar' : 'Verme'}
          </button>
        )}
      </div>
      {!hud.selfie && (
        <div className="pb-right">
          <div className="pb-weapons" role="group" aria-label="Armas">
            {PAINT_WEAPONS.slice(0, BOMB).map((w, i) => (
              <button key={w.id} type="button" aria-pressed={hud.weapon === i} aria-label={w.name} onClick={() => pg.setWeapon(i)}>
                <Glyph i={i} />
              </button>
            ))}
          </div>
          <div className="pb-shoot">
            <button type="button" className={`pb-bomb${hud.bomb >= 100 ? ' is-ready' : ''}`} style={{ '--k': `${hud.bomb * 3.6}deg` } as CSSProperties} disabled={hud.bomb < 100} onClick={() => pg.throwBomb()} aria-label={hud.bomb >= 100 ? 'Tirar bomba de pintura' : `Bomba de pintura al ${hud.bomb} %`}>
              <Glyph i={BOMB} />
            </button>
            <button type="button" className="pb-ammo" onClick={() => pg.reload()} aria-label={hud.reloading ? 'Recargando' : `Recargar ${def.name}: quedan ${hud.ammo}`}>
              <b>{hud.reloading ? '···' : hud.ammo}</b>
              <span>{hud.reloading ? 'Cargando' : 'Recargar'}</span>
            </button>
            <button
              type="button"
              className="pb-fire"
              aria-label="Disparar"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId)
                audio.unlock()
                pg.setTrigger(true)
              }}
              onPointerUp={() => pg.setTrigger(false)}
              onPointerCancel={() => pg.setTrigger(false)}
              onContextMenu={(e) => e.preventDefault()}
            >
              <i />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function MyDoll({ pg, rev, id, hp }: { pg: PaintballGame; rev: number; id: string; hp: number }): ReactElement {
  const list = useMemo(() => pg.splats.get(id) ?? [], [pg, rev, id])
  return (
    <div className="pb-me glass">
      <Doll splats={list} colors={pg.colors} height={92} team={pg.hud.state.myColor} label={`Dónde te pintaron: ${list.length} manchas`} />
      <div className="pb-hp" role="meter" aria-label="Tu vida" aria-valuenow={hp} aria-valuemin={0} aria-valuemax={100}>
        <i style={{ height: `${hp}%`, background: hp > 50 ? 'var(--go)' : hp > 25 ? '#ffb300' : 'var(--stop)' }} />
      </div>
    </div>
  )
}

/** Qué decir según por qué no arrancó el reconocedor. */
const FAULT = {
  red: ['Se cortó la descarga', 'El reconocedor pesa unos 20 MB y no terminó de bajar. Acercate al Wi-Fi y tocá Reintentar.'],
  viejo: ['Hay que actualizar el teléfono', 'El reconocedor necesita iOS 16.4 o más nuevo en iPhone, o un Chrome actualizado en Android.'],
  motor: ['No arrancó el reconocedor', 'Tocá Reintentar. Si sigue igual, cerrá otras aplicaciones, volvé a entrar y mandá una captura del detalle.'],
} as const

/** Preparación: cargar el reconocedor y comprobar que ve a la otra persona. */
export function PaintballReady({ game, room, playerId }: { game: ClientGame; room: RoomState; playerId: string }): ReactElement {
  const pg = game as PaintballGame
  const hud = useSyncExternalStore(pg.hud.subscribe, pg.hud.get)
  const host = room.hostId === playerId
  const me = room.players.find((p) => p.id === playerId)
  const practice = room.modeId === 'practica'
  const here = hud.virtual || hud.detector === 'ready'
  const others = room.players.filter((p) => p.id !== playerId && p.connected)
  const enough = room.players.filter((p) => p.connected).length >= minPlayers(getGame(room.gameId)!, room.modeId)
  const waiting = practice ? undefined : others.find((p) => !p.ready || !p.aligned)
  const ready = !!me?.ready
  if (hud.detector === 'failed' && !hud.virtual) {
    return (
      <div className="glass calib" role="alert">
        <p className="calib__title">{FAULT[hud.fault?.kind ?? 'motor'][0]}</p>
        <p className="muted" style={{ fontSize: 'var(--t-s)' }}>
          {FAULT[hud.fault?.kind ?? 'motor'][1]}
        </p>
        <button type="button" className="btn btn--primary btn--block" onClick={() => pg.retryDetector()}>
          Reintentar
        </button>
        {hud.fault?.detail && (
          <details className="pb-detail">
            <summary>Detalle del error</summary>
            <p>{hud.fault.detail}</p>
            <p>{navigator.userAgent}</p>
          </details>
        )}
      </div>
    )
  }
  return (
    <div className="glass calib">
      <p className="calib__title">{!here ? 'Preparando el reconocedor' : hud.virtual ? 'Práctica con el muñeco' : hud.body ? 'Te reconoce a la otra persona' : 'Apuntá a la otra persona'}</p>
      {!here ? (
        <>
          <div className="pb-load" role="progressbar" aria-valuenow={hud.progress} aria-valuemin={0} aria-valuemax={100} aria-label="Descarga del reconocedor">
            <i style={{ width: `${Math.max(4, hud.progress)}%` }} />
          </div>
          <p className="muted" style={{ fontSize: 'var(--t-s)' }}>Es una descarga de unos 20 MB, solo la primera vez.</p>
        </>
      ) : (
        <p className="muted" style={{ fontSize: 'var(--t-s)' }}>
          {hud.virtual
            ? 'Arrastrá para mirar alrededor. Tocá la pantalla o el botón redondo para disparar.'
            : hud.body
              ? 'La silueta verde es lo que ve el teléfono. Tocá la pantalla para disparar; en la cabeza vale doble.'
              : 'Que se vea de la cabeza a la cintura, a dos o tres metros y con buena luz.'}
        </p>
      )}
      <p className="pb-care">Mirá por dónde caminás: nada de correr por escaleras.</p>
      {host ? (
        <>
          <button
            type="button"
            className="btn btn--go btn--block"
            disabled={!here || !enough || !!waiting}
            onClick={() => {
              audio.unlock()
              audio.play('confirm')
              send({ t: 'room:start' })
            }}
          >
            Empezar partida
          </button>
          {!enough && <p className="muted" style={{ fontSize: 'var(--t-s)' }}>Falta la otra persona. Volvé a la sala para mostrarle el QR.</p>}
          {enough && waiting && <p className="muted" style={{ fontSize: 'var(--t-s)' }}>Esperando a {waiting.name}.</p>}
        </>
      ) : (
        <button
          type="button"
          className={`btn btn--block ${ready ? 'btn--ghost' : 'btn--go'}`}
          disabled={!here}
          onClick={() => {
            audio.unlock()
            audio.play(ready ? 'back' : 'ready')
            haptic('select')
            send({ t: 'room:ready', ready: !ready })
          }}
        >
          {ready ? 'Todavía no' : 'Estoy listo'}
        </button>
      )}
    </div>
  )
}

/** Cómo quedó cada persona. Se guarda en este teléfono para verlo después en el perfil. */
export function PaintballResults({ game, room }: { game: ClientGame; room: RoomState }): ReactElement | null {
  const pg = game as PaintballGame
  const hud = useSyncExternalStore(pg.hud.subscribe, pg.hud.get)
  const practice = room.modeId === 'practica'
  const lines = room.lastResult?.lines ?? []
  const key = `${room.code}:${room.round}`
  const total = hud.paintRev
  const [busy, setBusy] = useState(false)
  const colorOf = (id: string) => pg.colors[pg.order.indexOf(id)] ?? '#7c4dff'
  const share = async () => {
    setBusy(true)
    try {
      const sorted = [...lines].sort((a, b) => b.score - a.score)
      const tie = sorted[0].score === sorted[1].score
      const blob = await makePoster(
        tie ? '¡Empate!' : `Ganó ${sorted[0].name}`,
        room.modeId === 'caidas' ? 'derribos' : 'puntos',
        sorted.map((l) => ({ name: l.name, color: colorOf(l.playerId), score: l.score, pct: l.stats.pintado ?? 0, splats: pg.splats.get(l.playerId) ?? [] })),
        pg.colors,
      )
      if ((await sharePoster(blob)) === 'saved') toast('Imagen guardada en tus descargas', 'success')
    } catch {
      toast('No se pudo crear la imagen. Probá de nuevo.', 'error')
    }
    setBusy(false)
  }
  useEffect(() => {
    if (practice || lines.length < 2) return
    saveDolls({
      at: Date.now(),
      round: key,
      people: lines.map((l) => ({ name: l.name, pct: l.stats.pintado ?? 0, score: l.score, color: colorOf(l.playerId), splats: packSplats((pg.splats.get(l.playerId) ?? []).filter((s) => s.id >= 0)) })),
      colors: pg.colors,
    })
  }, [key, total]) // eslint-disable-line react-hooks/exhaustive-deps
  if (practice || lines.length < 2) return null
  return (
    <>
    <div className="pb-dolls">
      {lines.map((l) => {
        const list = pg.splats.get(l.playerId) ?? []
        return (
          <figure key={l.playerId}>
            <div>
              <Doll splats={list} colors={pg.colors} height={128} team={colorOf(l.playerId)} label={`${l.name} de frente`} />
              <Doll splats={list} colors={pg.colors} height={128} side={1} team={colorOf(l.playerId)} label={`${l.name} de espaldas`} />
            </div>
            <figcaption>
              {l.name}: {l.stats.pintado ?? 0}% con pintura
            </figcaption>
          </figure>
        )
      })}
    </div>
    <button type="button" className="btn btn--block" disabled={busy} onClick={() => void share()}>
      {busy ? 'Armando la imagen' : 'Compartir cómo quedaron'}
    </button>
    </>
  )
}
