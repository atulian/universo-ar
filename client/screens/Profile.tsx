// Perfil: nombre, avatar, color y estadísticas propias.

import { useMemo, useState, type ReactElement } from 'react'
import { AVATARS, PLAYER_COLORS } from '../../shared/characters'
import { go, saveProfile } from '../app/controller'
import { audio } from '../engine/audio'
import { toast, useStore } from '../state/store'
import { unpackSplats } from '../../shared/paintball'
import { Doll } from '../games/paintball/Doll'
import { loadDolls } from '../games/paintball/dolls'
import { Avatar } from '../ui/Avatar'
import { Icon } from '../ui/icons'

export function Profile(): ReactElement {
  const profile = useStore((s) => s.profile)
  const stats = useStore((s) => s.stats)
  const room = useStore((s) => s.room)
  const [name, setName] = useState(profile.name)
  const [avatar, setAvatar] = useState(profile.avatar)
  const [color, setColor] = useState(profile.color)
  const dirty = name.trim() !== profile.name || avatar !== profile.avatar || color !== profile.color
  const precision = stats.shots ? Math.round((stats.hits / stats.shots) * 100) : 0
  const dolls = useMemo(() => loadDolls().map((d) => ({ ...d, people: d.people.map((p) => ({ ...p, list: unpackSplats(p.splats) })) })), [])
  const minutes = Math.round(stats.playMs / 60000)

  const save = () => {
    const clean = name.trim().slice(0, 16)
    if (!clean) return
    saveProfile({ name: clean, avatar, color })
    audio.play('confirm')
    toast('Perfil guardado', 'success')
    go(room ? 'room' : 'home')
  }

  return (
    <div className="page">
      <header className="topbar">
        <button type="button" className="icon-btn" onClick={() => go(room ? 'room' : 'home')} aria-label="Volver">
          <Icon name="back" />
        </button>
        <span className="topbar__title">Tu perfil</span>
        <span style={{ width: 44 }} />
      </header>

      <div className="row" style={{ gap: 16 }}>
        <Avatar avatar={avatar} color={color} size={84} />
        <label className="field" style={{ flex: 1 }}>
          <span className="field__label">Nombre</span>
          <input className="input" value={name} maxLength={16} autoComplete="nickname" onChange={(e) => setName(e.target.value)} placeholder="Cómo te ven los demás" />
        </label>
      </div>

      <section className="section" aria-labelledby="avatar-title">
        <h2 id="avatar-title" className="section__title">
          Emblema
        </h2>
        <div className="avatar-grid" role="group" aria-label="Emblemas">
          {AVATARS.map((a) => (
            <button key={a} type="button" aria-pressed={avatar === a} aria-label={a} onClick={() => setAvatar(a)}>
              <Avatar avatar={a} color={avatar === a ? color : '#8fa0ff'} size={48} />
            </button>
          ))}
        </div>
        <div className="swatches" role="group" aria-label="Color">
          {PLAYER_COLORS.map((c) => (
            <button key={c} type="button" aria-pressed={color === c} aria-label={`Color ${c}`} style={{ background: c }} onClick={() => setColor(c)} />
          ))}
        </div>
      </section>

      <button type="button" className="btn btn--primary btn--block" disabled={!name.trim() || !dirty} onClick={save}>
        Guardar perfil
      </button>

      <section className="section" aria-labelledby="stats-title">
        <div className="section__head">
          <h2 id="stats-title" className="section__title">
            Estadísticas
          </h2>
          <button type="button" className="link-btn" onClick={() => go('records')}>
            Ver récords
          </button>
        </div>
        <div className="stats">
          <div className="stat">
            <b>{stats.gamesPlayed}</b>
            <span>Partidas</span>
          </div>
          <div className="stat">
            <b>{stats.bestOrbs}</b>
            <span>Mejor caza de orbes</span>
          </div>
          <div className="stat">
            <b>{precision}%</b>
            <span>Precisión</span>
          </div>
          <div className="stat">
            <b>{stats.bestWave}</b>
            <span>Mejor oleada zombie</span>
          </div>
          <div className="stat">
            <b>{stats.kills}</b>
            <span>Zombies eliminados</span>
          </div>
          <div className="stat">
            <b>{stats.roomsCreated}</b>
            <span>Salas creadas</span>
          </div>
          <div className="stat">
            <b>{minutes}</b>
            <span>Minutos jugados</span>
          </div>
        </div>
        <p className="field__hint">Tus estadísticas se guardan en este teléfono.</p>
      </section>

      {dolls.length > 0 && (
        <section className="section" aria-labelledby="dolls-title">
          <h2 id="dolls-title" className="section__title">
            Cómo quedaron en el Paintball
          </h2>
          {dolls.map((d) => (
            <div key={d.round + d.at}>
              <p className="muted" style={{ fontSize: 'var(--t-s)', marginBottom: 6 }}>
                {new Date(d.at).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}
              </p>
              <div className="pb-dolls">
                {d.people.map((p, i) => (
                  <figure key={i}>
                    <div>
                      <Doll splats={p.list} colors={d.colors} height={120} team={p.color} label={`${p.name} de frente`} />
                      <Doll splats={p.list} colors={d.colors} height={120} side={1} team={p.color} label={`${p.name} de espaldas`} />
                    </div>
                    <figcaption>
                      {p.name}: {p.pct}% con pintura
                    </figcaption>
                  </figure>
                ))}
              </div>
            </div>
          ))}
        </section>
      )}
    </div>
  )
}
