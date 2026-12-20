// Interfaz del Laboratorio sobre la vista AR: herramientas, puntajes, tiempo y cuenta regresiva.

import { useSyncExternalStore, type ReactElement } from 'react'
import { getCharacter } from '../../../shared/characters'
import type { RoomState } from '../../../shared/types'
import { Icon, type IconName } from '../../ui/icons'
import type { ClientGame } from '../types'
import type { LabGame, LabTool } from './LabGame'

const TOOLS: { id: LabTool; label: string; icon: IconName }[] = [
  { id: 'move', label: 'Mover', icon: 'move' },
  { id: 'ping', label: 'Señal', icon: 'ping' },
  { id: 'shoot', label: 'Disparar', icon: 'target' },
]

export function LabHud({ game, room, playerId, phase }: { game: ClientGame; room: RoomState; playerId: string; phase: 'top' | 'bottom' | 'center' }): ReactElement | null {
  const lab = game as LabGame
  const hud = useSyncExternalStore(lab.hud.subscribe, lab.hud.get)
  const timed = hud.mode === 'orbs'

  if (phase === 'center') {
    if (room.phase !== 'playing' || hud.countdown <= 0) return null
    return (
      <div className="countdown" key={Math.ceil(hud.countdown / 1000)} aria-live="assertive">
        {Math.ceil(hud.countdown / 1000)}
      </div>
    )
  }

  if (phase === 'top') {
    if (!timed || room.phase !== 'playing') return null
    const rows = room.players
      .map((p) => ({ p, score: hud.scores[p.id] ?? 0 }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 4)
    const secs = hud.left >= 0 ? Math.ceil(hud.left / 1000) : 0
    return (
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
        <div className={`glass timer${secs <= 10 ? ' timer--hot' : ''}`} aria-label={`${secs} segundos`}>
          {secs}
        </div>
        <div className="glass scoreboard" aria-label="Puntajes">
          {rows.map(({ p, score }) => (
            <div key={p.id} className="scoreboard__row" style={{ opacity: p.id === playerId ? 1 : 0.8 }}>
              <span className="dot" style={{ background: getCharacter(p.characterId).accent }} />
              <span style={{ maxWidth: 90, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {p.id === playerId ? 'Vos' : p.name}
              </span>
              <b>{score}</b>
            </div>
          ))}
        </div>
      </div>
    )
  }

  if (room.phase !== 'playing') return null
  return (
    <>
      <p className="glass hint" aria-live="polite">
        {hud.hint}
      </p>
      <div className="glass tools" role="toolbar" aria-label="Herramientas">
        {TOOLS.map((t) => (
          <button key={t.id} type="button" className="tool" aria-pressed={hud.tool === t.id} onClick={() => lab.setTool(t.id)}>
            <Icon name={t.icon} />
            {t.label}
          </button>
        ))}
      </div>
    </>
  )
}
