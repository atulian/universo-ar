// Resultados de la partida con revancha inmediata.

import type { ReactElement, ReactNode } from 'react'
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
  bajas: 'Bajas',
  combos: 'Combos',
  jefes: 'Jefes',
  volteos: 'Caídas del rival',
  cabezas: 'A la cabeza',
  pintado: 'Con pintura',
  llegadas: 'Llegó arriba',
  tropiezos: 'Tropiezos',
  trampas: 'Cayeron en sus trampas',
}

/** Datos que se muestran por jugador (el resto queda para las estadísticas del perfil). */
const HIDDEN_STATS = new Set(['oleada', 'pintado', 'niveles'])

export function ResultsPanel({ room, children }: { room: RoomState; children?: ReactNode }): ReactElement {
  const playerId = useStore((s) => s.playerId)
  const res = room.lastResult
  const host = room.hostId === playerId
  const gameInfo = getGame(room.gameId)
  const mode = gameInfo ? getMode(gameInfo, room.modeId) : null
  const lines = res ? [...res.lines].sort((a, b) => b.score - a.score) : []
  const timed = (mode?.duration ?? 0) > 0
  const versus = room.modeId === 'versus'
  const survival = res?.outcome === 'victory' || res?.outcome === 'defeat'
  const ranked = timed || versus || room.modeId === 'rondas' || room.modeId === 'race'
  const winner = ranked && lines.length > 1 && lines[0].score > (lines[1]?.score ?? -1) ? lines[0] : null
  const wave = lines[0]?.stats.oleada ?? 0
  const winnerName = winner ? (winner.playerId === playerId ? 'vos' : (room.players.find((p) => p.id === winner.playerId)?.name ?? 'otro jugador')) : ''
  let title: string
  let sub = ''
  if (!res) title = 'Fin de la partida'
  else if (room.gameId === 'wall-climbers' && survival) {
    const n = lines[0]?.stats.niveles ?? 0
    title = res.outcome === 'victory' ? '¡Salieron por arriba!' : 'Los alcanzó la marea'
    sub = res.outcome === 'victory' ? `Treparon los ${n} niveles.` : n ? `Pasaron ${n} ${n === 1 ? 'nivel' : 'niveles'}. Con una tabla más llegaban.` : 'No pasaron el primer nivel. Prueben con más apoyos seguidos.'
  } else if (survival) {
    title = res.outcome === 'victory' ? '¡Sobrevivieron!' : 'La ciudad cayó'
    sub =
      res.outcome === 'victory'
        ? `Aguantaron las ${wave} oleadas.`
        : `Llegaron a la oleada ${wave}. ${wave >= 5 ? 'Muy cerca.' : 'La próxima sale mejor.'}`
    if (winner) sub += ` Más puntos: ${winnerName}.`
    else if (!versus && lines.length > 0) sub += ` Equipo: ${res.teamScore.toLocaleString('es-AR')} puntos.`
  } else if (winner) title = winner.playerId === playerId ? '¡Ganaste!' : `Ganó ${winnerName}`
  else if (timed) title = lines.length > 1 ? 'Empate' : `${lines[0]?.score ?? 0} puntos`
  else title = 'Fin de la exploración'
  const showScore = ranked || survival
  return (
    <div className="glass results" role="dialog" aria-label="Resultados">
      <p className="muted" style={{ fontSize: 'var(--t-s)' }}>
        {gameInfo?.name}, {mode?.name.toLowerCase()}
      </p>
      <h2 className="results__title">{title}</h2>
      {sub && <p style={{ color: 'var(--paper-dim)', marginTop: -6, fontSize: 'var(--t-s)' }}>{sub}</p>}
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
                    .filter(([k]) => !HIDDEN_STATS.has(k))
                    .map(([k, v]) => `${STAT_LABEL[k] ?? k} ${k === 'precision' || k === 'pintado' ? `${v} %` : v}`)
                    .join(', ')}
                </span>
              </div>
              {showScore && <b className="records__score">{l.score}</b>}
            </li>
          )
        })}
      </ul>
      {children}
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
