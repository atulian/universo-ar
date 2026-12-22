// Inicio: una casa abierta donde cada cuarto es un juego. Tocar un cuarto lo elige.

import { useRef, useState, type ReactElement } from 'react'
import { GAMES, getGame, minPlayers } from '../../shared/games'
import { createRoom, go, saveProfile } from '../app/controller'
import { audio } from '../engine/audio'
import { useStore } from '../state/store'
import { Avatar } from '../ui/Avatar'
import { GameArt } from '../ui/GameArt'
import { FLOORS, HouseScene } from '../ui/HouseScene'
import { Icon } from '../ui/icons'
import { Logo } from '../ui/Logo'
import { BottomSheet } from '../ui/Sheet'

/** Dónde se juega y qué hace falta tener a mano. */
const NEEDS: Record<string, { where: string; need: string }> = {
  'wall-climbers': { where: 'En la pared o el techo', need: 'Un teléfono por persona. Pónganse uno al lado del otro y apunten al mismo lugar.' },
  paintball: { where: 'Corriendo por la casa', need: 'Dos teléfonos y lugar para moverse. Mientras llega la otra persona practicás con un muñeco.' },
  'zombie-table-defense': { where: 'Arriba de una mesa', need: 'Un teléfono por persona y la hoja de marcas impresa sobre la mesa.' },
  lab: { where: 'Para probar', need: 'La hoja de marcas impresa. Sirve para ver si la cámara la reconoce bien.' },
}

function howMany(id: string): string {
  const g = getGame(id)!
  const min = Math.min(...g.modes.map((m) => minPlayers(g, m.id)))
  return min === g.maxPlayers ? `${min} jugadores` : `De ${min} a ${g.maxPlayers} jugadores`
}

export function Home(): ReactElement {
  const profile = useStore((s) => s.profile)
  const profileSet = useStore((s) => s.profileSet)
  const conn = useStore((s) => s.conn)
  const [play, setPlay] = useState<string | null>(null)
  const frame = useRef<HTMLDivElement>(null)
  const doors = useRef<(HTMLElement | null)[]>([])

  const openPlay = (gameId: string) => {
    audio.unlock()
    audio.play('tap')
    window.scrollTo({ top: 0, behavior: 'smooth' })
    setPlay(gameId)
  }
  const list = [...FLOORS].reverse().map((id) => getGame(id)!)
  const lab = GAMES.find((g) => g.id === 'lab')

  return (
    <div className="home">
      <section className={`house${play ? ' is-open' : ''}`} aria-labelledby="hero-title">
        <header className="topbar house__bar">
          <Logo onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} />
          <button type="button" className="profile-chip" onClick={() => go('profile')} aria-label="Tu perfil">
            <Avatar avatar={profile.avatar} color={profile.color} size={32} />
            <span>{profileSet ? profile.name : 'Crear perfil'}</span>
          </button>
        </header>
        <div className="house__copy">
          <h1 id="hero-title">Tu casa es el juego</h1>
          <p>Elegí un cuarto. Cada persona juega desde su teléfono, sin instalar nada.</p>
          {conn === 'offline' && <p className="house__offline">Sin conexión con el servidor. Reintentando…</p>}
        </div>
        <div className="house__frame" ref={frame} />
        <div className="house__stage">
          <HouseScene focus={play} doors={doors} frame={frame} />
          <div className="house__doors">
            {FLOORS.map((id, i) => {
              const g = getGame(id)!
              return (
                <button
                  key={id}
                  type="button"
                  className={`door door--${id}`}
                  ref={(el) => {
                    doors.current[i] = el
                  }}
                  onClick={() => openPlay(id)}
                >
                  <span className="door__sign">
                    <b>{g.name}</b>
                    <span>{NEEDS[id].where}</span>
                  </span>
                </button>
              )
            })}
          </div>
        </div>
        <div className="house__join">
          <button type="button" className="btn btn--primary btn--big" onClick={() => go('join')}>
            <Icon name="qr" /> Tengo un código
          </button>
        </div>
      </section>

      <div className="page page--wide home__more">
        {__LOCAL_SERVER__ && !__P2P__ && (
          <p className="preview-note">
            Vista previa en una sola página: jugás solo, con la vista 3D y sin cámara. Para jugar en realidad aumentada con otros teléfonos entrá a la versión publicada.
          </p>
        )}
        {list.map((g) => (
          <article key={g.id} className={`game-row game-row--${g.id}`}>
            <div className="game-row__art">
              <GameArt id={g.id} />
            </div>
            <div className="game-row__body">
              <h2>{g.name}</h2>
              <p>{g.description}</p>
              <dl>
                <div>
                  <dt>Cuántos</dt>
                  <dd>{howMany(g.id)}</dd>
                </div>
                <div>
                  <dt>Qué hace falta</dt>
                  <dd>
                    {NEEDS[g.id].need}{' '}
                    {!g.free && (
                      <button type="button" className="link-btn" onClick={() => go('marker')}>
                        Ver la hoja
                      </button>
                    )}
                  </dd>
                </div>
              </dl>
              <button type="button" className="btn btn--primary" onClick={() => openPlay(g.id)}>
                Jugar
              </button>
            </div>
          </article>
        ))}
        {lab && (
          <button type="button" className="lab-row" onClick={() => openPlay('lab')}>
            <span className="lab-row__art">
              <GameArt id="lab" />
            </span>
            <span>
              <b>{lab.name}</b>
              <span>Un rincón para probar la cámara y la hoja antes de la primera partida en la mesa.</span>
            </span>
          </button>
        )}
      </div>

      <BottomSheet open={!!play} onClose={() => setPlay(null)} label="Crear una sala" clear={play !== 'lab'}>
        {play && <PlaySheet gameId={play} needsName={!profileSet} onDone={() => setPlay(null)} />}
      </BottomSheet>
    </div>
  )
}

function PlaySheet({ gameId, needsName, onDone }: { gameId: string; needsName: boolean; onDone: () => void }): ReactElement {
  const game = getGame(gameId)!
  const profile = useStore((s) => s.profile)
  const [name, setName] = useState(profile.name)
  const [mode, setMode] = useState(game.modes[0].id)
  const create = () => {
    if (needsName) {
      const clean = name.trim().slice(0, 16)
      if (!clean) return
      saveProfile({ ...profile, name: clean })
    }
    createRoom(gameId, mode)
    onDone()
  }
  return (
    <>
      <div>
        <h2 className="sheet-title">{game.name}</h2>
        <p className="sheet-lede">{NEEDS[gameId]?.need}</p>
      </div>
      {needsName && (
        <label className="field">
          <span className="field__label">Tu nombre</span>
          <input className="input" value={name} maxLength={16} autoComplete="nickname" onChange={(e) => setName(e.target.value)} placeholder="Cómo te ven los demás" />
        </label>
      )}
      <div className="field">
        <span className="field__label">Modo</span>
        <div className="segmented" role="group" aria-label="Modo de juego">
          {game.modes.map((m) => (
            <button key={m.id} type="button" aria-pressed={mode === m.id} onClick={() => setMode(m.id)}>
              {m.name}
            </button>
          ))}
        </div>
        <span className="field__hint">{game.modes.find((m) => m.id === mode)?.description}</span>
      </div>
      <button type="button" className="btn btn--primary btn--big btn--block" disabled={needsName && !name.trim()} onClick={create}>
        Crear sala
      </button>
      <button type="button" className="link-btn" style={{ alignSelf: 'center' }} onClick={() => (onDone(), go('join'))}>
        Me pasaron un código
      </button>
    </>
  )
}
