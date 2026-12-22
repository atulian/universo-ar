// Récords del servidor por juego y modo.

import { useEffect, useState, type ReactElement } from 'react'
import type { RecordEntry } from '../../shared/types'
import { GAMES } from '../../shared/games'
import { go } from '../app/controller'
import { fetchRecords } from '../net/records'
import { useStore } from '../state/store'
import { GameArt } from '../ui/GameArt'
import { Icon } from '../ui/icons'

const BOARDS: { gameId: string; modeId: string; title: string; empty: string }[] = [
  { gameId: 'wall-climbers', modeId: 'coop', title: 'Wall Climbers: en equipo', empty: 'Todavía nadie entró en la tabla. Armen el primer mapa y trepen.' },
  { gameId: 'zombie-table-defense', modeId: 'coop', title: 'Zombie Table Defense: cooperativo', empty: 'Todavía nadie entró en la tabla. Defiendan la ciudad y ocupen el primer puesto.' },
  { gameId: 'zombie-table-defense', modeId: 'versus', title: 'Zombie Table Defense: competitivo', empty: 'Todavía nadie entró en la tabla. Jugá una partida competitiva.' },
  { gameId: 'lab', modeId: 'orbs', title: 'Laboratorio AR: caza de orbes', empty: 'Todavía nadie entró en la tabla. Jugá una caza de orbes y ocupá el primer puesto.' },
]

export function Records(): ReactElement {
  const stats = useStore((s) => s.stats)
  const room = useStore((s) => s.room)
  const mine: Record<string, string> = {
    'zombie-table-defense:coop': stats.bestWave > 0 ? `Tu mejor oleada: ${stats.bestWave}. Zombies eliminados: ${stats.kills}.` : 'Todavía no jugaste una partida.',
    'lab:orbs': stats.bestOrbs > 0 ? `Tu mejor marca: ${stats.bestOrbs} puntos` : 'Todavía no jugaste una ronda con tiempo.',
  }

  return (
    <div className="page">
      <header className="topbar">
        <button type="button" className="icon-btn" onClick={() => go(room ? 'room' : 'home')} aria-label="Volver">
          <Icon name="back" />
        </button>
        <span className="topbar__title">Récords</span>
        <span style={{ width: 44 }} />
      </header>

      {BOARDS.map((b) => (
        <Board key={`${b.gameId}:${b.modeId}`} {...b} mine={mine[`${b.gameId}:${b.modeId}`]} />
      ))}

      {GAMES.filter((g) => g.status !== 'available').map((g) => (
        <section key={g.id} className="section">
          <h2 className="section__title">{g.name}</h2>
          <p className="empty">Sus récords aparecen cuando el juego esté disponible (fase {g.phase}).</p>
        </section>
      ))}
    </div>
  )
}

function Board({ gameId, modeId, title, empty, mine }: { gameId: string; modeId: string; title: string; empty: string; mine?: string }): ReactElement {
  const [list, setList] = useState<RecordEntry[] | null>(null)
  const [error, setError] = useState(false)
  const id = `rec-${gameId}-${modeId}`

  useEffect(() => {
    let alive = true
    setList(null)
    setError(false)
    fetchRecords(gameId, modeId)
      .then((records) => alive && setList(records))
      .catch(() => alive && setError(true))
    return () => {
      alive = false
    }
  }, [gameId, modeId])

  return (
    <section className="section" aria-labelledby={id}>
      <div className="game-card__art" style={{ borderRadius: 'var(--r-l)', overflow: 'hidden', aspectRatio: '16 / 7' }}>
        <GameArt id={gameId} />
      </div>
      <div>
        <h2 id={id} className="section__title">
          {title}
        </h2>
        {mine && (
          <p className="muted" style={{ marginTop: 4 }}>
            {mine}
          </p>
        )}
      </div>
      {error && <p className="empty">No se pudieron cargar los récords. Revisá la conexión y volvé a entrar.</p>}
      {!error && list === null && <p className="muted">Cargando…</p>}
      {list && list.length === 0 && (
        <div className="empty">
          <p>{empty}</p>
        </div>
      )}
      {list && list.length > 0 && (
        <ol className="records">
          {list.map((r, i) => (
            <li key={`${r.name}-${r.date}-${i}`}>
              <span className="records__pos">{i + 1}</span>
              <span className="dot" style={{ width: 10, height: 10, justifySelf: 'center', background: i === 0 ? 'var(--signal)' : 'var(--ink-4)' }} />
              <span>
                <b>{r.name}</b>
                <span className="muted" style={{ display: 'block', fontSize: 'var(--t-xs)' }}>
                  {new Date(r.date).toLocaleDateString('es-AR', { day: 'numeric', month: 'short' })}, {r.players} {r.players === 1 ? 'jugador' : 'jugadores'}
                </span>
              </span>
              <span className="records__score">{r.score}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
