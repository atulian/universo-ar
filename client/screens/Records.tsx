// Récords del servidor por juego y modo.

import { useEffect, useState, type ReactElement } from 'react'
import type { RecordEntry } from '../../shared/types'
import { GAMES } from '../../shared/games'
import { go } from '../app/controller'
import { useStore } from '../state/store'
import { GameArt } from '../ui/GameArt'
import { Icon } from '../ui/icons'

export function Records(): ReactElement {
  const best = useStore((s) => s.stats.bestOrbs)
  const room = useStore((s) => s.room)
  const lab = GAMES.find((g) => g.id === 'lab')!
  const [mode] = useState('orbs')
  const [list, setList] = useState<RecordEntry[] | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let alive = true
    setList(null)
    setError(false)
    fetch(`/api/records?game=lab&mode=${mode}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { records: RecordEntry[] }) => alive && setList(d.records))
      .catch(() => alive && setError(true))
    return () => {
      alive = false
    }
  }, [mode])

  return (
    <div className="page">
      <header className="topbar">
        <button type="button" className="icon-btn" onClick={() => go(room ? 'room' : 'home')} aria-label="Volver">
          <Icon name="back" />
        </button>
        <span className="topbar__title">Récords</span>
        <span style={{ width: 44 }} />
      </header>

      <section className="section" aria-labelledby="rec-lab">
        <div className="game-card__art" style={{ borderRadius: 'var(--r-l)', overflow: 'hidden', aspectRatio: '16 / 7' }}>
          <GameArt id="lab" />
        </div>
        <div>
          <h2 id="rec-lab" className="section__title">
            {lab.name}: caza de orbes
          </h2>
          <p className="muted" style={{ marginTop: 4 }}>
            {best > 0 ? `Tu mejor marca: ${best} puntos` : 'Todavía no jugaste una ronda con tiempo.'}
          </p>
        </div>
        {error && <p className="empty">No se pudieron cargar los récords. Revisá la conexión y volvé a entrar.</p>}
        {!error && list === null && <p className="muted">Cargando…</p>}
        {list && list.length === 0 && (
          <div className="empty">
            <p>Todavía nadie entró en la tabla. Jugá una caza de orbes y ocupá el primer puesto.</p>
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

      {GAMES.filter((g) => g.status !== 'available').map((g) => (
        <section key={g.id} className="section">
          <h2 className="section__title">{g.name}</h2>
          <p className="empty">Sus récords aparecen cuando el juego esté disponible (fase {g.phase}).</p>
        </section>
      ))}
    </div>
  )
}
