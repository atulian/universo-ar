// Inicio: portada 3D en vivo, catálogo y cómo se juega.

import { useState, type ReactElement } from 'react'
import { GAMES, getGame, type GameInfo } from '../../shared/games'
import { createRoom, go, saveProfile } from '../app/controller'
import { audio } from '../engine/audio'
import { useStore } from '../state/store'
import { Avatar } from '../ui/Avatar'
import { GameArt } from '../ui/GameArt'
import { HeroScene } from '../ui/HeroScene'
import { Icon } from '../ui/icons'
import { Logo } from '../ui/Logo'
import { BottomSheet } from '../ui/Sheet'

export function Home(): ReactElement {
  const profile = useStore((s) => s.profile)
  const profileSet = useStore((s) => s.profileSet)
  const conn = useStore((s) => s.conn)
  const [play, setPlay] = useState<string | null>(null)
  const [info, setInfo] = useState<GameInfo | null>(null)

  const openPlay = (gameId = 'zombie-table-defense') => {
    audio.unlock()
    audio.play('tap')
    setPlay(gameId)
  }

  return (
    <div className="page page--wide">
      <header className="topbar">
        <Logo onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} />
        <button type="button" className="profile-chip" onClick={() => go('profile')} aria-label="Tu perfil">
          <Avatar avatar={profile.avatar} color={profile.color} size={32} />
          <span>{profileSet ? profile.name : 'Crear perfil'}</span>
        </button>
      </header>

      <section className="hero" aria-labelledby="hero-title">
        <div className="hero__stage">
          <HeroScene />
          <span className="hero__hint">Tocá los orbes</span>
        </div>
        <div className="hero__copy reveal">
          <h1 id="hero-title" className="hero__title">
            Tu mesa es el tablero
          </h1>
          <p className="hero__lede">
            Juegos 3D en realidad aumentada. Cada uno juega desde su teléfono y todos ven el mismo mundo, en el mismo lugar de la mesa.
          </p>
          <div className="hero__actions">
            <button type="button" className="btn btn--primary btn--big" onClick={() => openPlay()}>
              <Icon name="play" /> Jugar
            </button>
            <button type="button" className="btn btn--ghost" onClick={() => go('join')}>
              <Icon name="qr" /> Unirme a una sala
            </button>
          </div>
          {conn === 'offline' && <p className="badge badge--stop">Sin conexión con el servidor. Reintentando…</p>}
          {__LOCAL_SERVER__ && !__P2P__ && (
            <p className="preview-note">
              Vista previa en una sola página: jugás solo, con la vista 3D y sin cámara. Para jugar en realidad aumentada con otros teléfonos hace falta publicar el servidor.
            </p>
          )}
        </div>
      </section>

      <section className="section" aria-labelledby="catalog-title">
        <div className="section__head">
          <h2 id="catalog-title" className="section__title">
            Juegos
          </h2>
        </div>
        <div className="catalog">
          {GAMES.map((g) => {
            const live = g.status === 'available'
            return (
              <button
                key={g.id}
                type="button"
                className={`game-card${live ? ' game-card--featured' : ' game-card--locked'}`}
                onClick={() => (live ? openPlay(g.id) : setInfo(g))}
              >
                <div className="game-card__art">
                  <GameArt id={g.id} />
                </div>
                <span className={`game-card__status${live ? ' game-card__status--live' : ''}`}>
                  {live ? 'Disponible' : `En desarrollo, fase ${g.phase}`}
                </span>
                <div className="game-card__body">
                  <span className="game-card__name">{g.name}</span>
                  <span className="game-card__tagline">{g.tagline}</span>
                  <span className="tags">
                    {g.features.map((f) => (
                      <span key={f} className="tag">
                        {f}
                      </span>
                    ))}
                  </span>
                </div>
              </button>
            )
          })}
        </div>
      </section>

      <section className="section" aria-labelledby="how-title">
        <h2 id="how-title" className="section__title">
          Cómo se juega
        </h2>
        <ol className="steps">
          <li>
            <div>
              <b>Imprimí la hoja de calibración</b>
              <p>Es la referencia que ven todos los teléfonos. Va apoyada en la mesa o pegada en la pared.</p>
              <button type="button" className="link-btn" onClick={() => go('marker')}>
                Ver la hoja
              </button>
            </div>
          </li>
          <li>
            <div>
              <b>Creá una sala y compartí el QR</b>
              <p>Tus amigos lo escanean con la cámara del teléfono y entran directo, sin instalar nada.</p>
            </div>
          </li>
          <li>
            <div>
              <b>Marcá el área y jueguen</b>
              <p>El anfitrión elige dónde se juega; los demás apuntan a la hoja y ven el mismo mundo.</p>
            </div>
          </li>
        </ol>
      </section>

      <BottomSheet open={!!play} onClose={() => setPlay(null)} label="Crear una sala">
        {play && <PlaySheet gameId={play} needsName={!profileSet} onDone={() => setPlay(null)} />}
      </BottomSheet>

      <BottomSheet open={!!info} onClose={() => setInfo(null)} label={info?.name ?? ''}>
        {info && (
          <>
            <div className="game-card__art" style={{ borderRadius: 'var(--r-m)', overflow: 'hidden' }}>
              <GameArt id={info.id} />
            </div>
            <h2 style={{ fontSize: 'var(--t-xl)' }}>{info.name}</h2>
            <p style={{ color: 'var(--paper-dim)' }}>{info.description}</p>
            <p className="muted" style={{ fontSize: 'var(--t-s)' }}>
              Llega en la fase {info.phase} del proyecto, una vez que el motor compartido esté probado en teléfonos reales.
            </p>
            <button type="button" className="btn btn--block" onClick={() => setInfo(null)}>
              Volver
            </button>
          </>
        )}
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
      <h2 style={{ fontSize: 'var(--t-xl)' }}>{game.name}</h2>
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
