// Resultados de la partida con revancha inmediata.

import type { ReactElement } from 'react'
import type { RoomState } from '../../../shared/types'
import { getGame, getMode } from '../../../shared/games'
import { getCharacter } from '../../../shared/characters'
import { leaveRoom, send } from '../../app/controller'
import { audio } from '../../engine/audio'
import { useStore } from '../../state/store'
import { Avatar } from '../../ui/Avatar'

const STAT_LABEL: Record<string, string> = {
  disparos: 'Disparos',
  aciertos: 'Aciertos',
  dorados: 'Dorados',
  precision: 'Precisión',
}

export function ResultsPanel({ room }: { room: RoomState }): ReactElement {
  const playerId = useStore((s) => s.playerId)
  const res = room.lastResult
  const host = room.hostId === playerId
  const gameInfo = getGame(room.gameId)
  const mode = gameInfo ? getMode(gameInfo, room.modeId) : null
  const lines = res ? [...res.lines].sort((a, b) => b.score - a.score) : []
  const timed = (mode?.duration ?? 0) > 0
  const winner = timed && lines.length > 1 && lines[0].score > (lines[1]?.score ?? -1) ? lines[0] : null
  const title = !res
    ? 'Fin de la partida'
    : winner
      ? winner.playerId === playerId
        ? '¡Ganaste!'
        : `Ganó ${room.players.find((p) => p.id === winner.playerId)?.name ?? 'otro jugador'}`
      : timed
        ? lines.length > 1
          ? 'Empate'
          : `${lines[0]?.score ?? 0} puntos`
        : 'Fin de la exploración'
  return (
    <div className="glass results" role="dialog" aria-label="Resultados">
      <p className="muted" style={{ fontSize: 'var(--t-s)' }}>
        {gameInfo?.name}, ronda {room.round}
      </p>
      <h2 className="results__title">{title}</h2>
      <ul className="players">
        {lines.map((l, i) => {
          const p = room.players.find((x) => x.id === l.playerId)
          return (
            <li key={l.playerId} className="player" style={{ background: 'rgba(38,42,94,0.6)' }}>
              <span className="records__pos" style={{ width: 20 }}>
                {i + 1}
              </span>
              <Avatar avatar={p?.avatar ?? 'visor'} color={p?.color ?? getCharacter(p?.characterId ?? '').color} size={36} />
              <div className="player__main">
                <span className="player__name">{l.playerId === playerId ? `${l.name} (vos)` : l.name}</span>
                <span className="player__meta">
                  {Object.entries(l.stats)
                    .map(([k, v]) => `${STAT_LABEL[k] ?? k} ${k === 'precision' ? `${v} %` : v}`)
                    .join(', ')}
                </span>
              </div>
              {timed && <b className="records__score">{l.score}</b>}
            </li>
          )
        })}
      </ul>
      {host ? (
        <div className="btn-row">
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => {
              audio.play('confirm')
              send({ t: 'room:rematch' })
            }}
          >
            Revancha
          </button>
          <button type="button" className="btn btn--ghost" onClick={() => send({ t: 'room:lobby' })}>
            Volver a la sala
          </button>
        </div>
      ) : (
        <p className="muted">El anfitrión elige si juegan la revancha.</p>
      )}
      <button type="button" className="link-btn" style={{ alignSelf: 'center' }} onClick={leaveRoom}>
        Salir de la sala
      </button>
    </div>
  )
}
