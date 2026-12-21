// Sala: código y QR para invitar, jugadores conectados, personajes y configuración del anfitrión.

import { useState, type ReactElement } from 'react'
import { CHARACTERS, getCharacter } from '../../shared/characters'
import { GAMES, getGame } from '../../shared/games'
import { closeRoom, go, leaveRoom, send, shareRoomUrl } from '../app/controller'
import { audio } from '../engine/audio'
import { haptic } from '../engine/haptics'
import { toast, useStore } from '../state/store'
import { Avatar } from '../ui/Avatar'
import { CharacterPreview } from '../ui/CharacterPreview'
import { Icon } from '../ui/icons'
import { QR } from '../ui/QR'
import { BottomSheet } from '../ui/Sheet'

export function Lobby(): ReactElement | null {
  const room = useStore((s) => s.room)
  const playerId = useStore((s) => s.playerId)
  const conn = useStore((s) => s.conn)
  const [confirmClose, setConfirmClose] = useState(false)
  if (!room) return null
  const host = room.hostId === playerId
  const me = room.players.find((p) => p.id === playerId)
  const game = getGame(room.gameId)!
  const url = shareRoomUrl(room.code)
  const taken = new Map(room.players.filter((p) => p.id !== playerId).map((p) => [p.characterId, p.name]))

  const share = async () => {
    audio.play('tap')
    const data = { title: 'Universo AR', text: `Sumate a mi sala de ${game.name}: código ${room.code}`, url }
    try {
      if (navigator.share) await navigator.share(data)
      else {
        await navigator.clipboard.writeText(url)
        toast('Enlace copiado', 'success')
      }
    } catch {
      /* el usuario canceló */
    }
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      toast('Enlace copiado', 'success')
    } catch {
      toast(`Código de sala: ${room.code}`, 'info')
    }
  }

  return (
    <div className="page">
      <header className="topbar">
        <button type="button" className="icon-btn" onClick={leaveRoom} aria-label="Salir de la sala">
          <Icon name="back" />
        </button>
        <span className="topbar__title">{game.name}</span>
        <span className={`dot dot--${conn === 'online' ? 'go' : conn === 'offline' ? 'stop' : 'warn'}`} title={conn === 'online' ? 'Conectado' : 'Reconectando'} />
      </header>

      <section className="ticket" aria-label="Invitación a la sala">
        <div>
          <span className="ticket__label">Código de sala</span>
          <p className="ticket__code">{room.code}</p>
          <div className="ticket__actions">
            <button type="button" className="btn btn--small" onClick={share}>
              <Icon name="share" size={18} /> Invitar
            </button>
            <button type="button" className="btn btn--small" onClick={copy}>
              <Icon name="copy" size={18} /> Copiar enlace
            </button>
          </div>
        </div>
        <div className="ticket__qr">
          <QR value={url} label={`Código QR para entrar a la sala ${room.code}`} />
        </div>
      </section>

      <section className="section" aria-labelledby="players-title">
        <div className="section__head">
          <h2 id="players-title" className="section__title">
            Jugadores
          </h2>
          <span className="muted">
            {room.players.length} de {room.maxPlayers}
          </span>
        </div>
        <ul className="players">
          {room.players.map((p) => {
            const ch = getCharacter(p.characterId)
            return (
              <li key={p.id} className={`player${p.connected ? '' : ' player--offline'}`}>
                <Avatar avatar={p.avatar} color={p.color} size={40} />
                <div className="player__main">
                  <span className="player__name">
                    {p.name}
                    {p.id === playerId && <span className="muted"> (vos)</span>}
                  </span>
                  <span className="player__meta">
                    <span style={{ color: ch.accent }}>{ch.name}</span>
                    {p.connected ? (p.ping ? `, ${p.ping} ms` : '') : ', reconectando'}
                  </span>
                </div>
                {p.id === room.hostId && (
                  <span className="badge badge--warn" title="Anfitrión">
                    <Icon name="crown" size={14} />
                  </span>
                )}
                {host && p.id !== playerId && (
                  <button type="button" className="link-btn" style={{ color: 'var(--graphite)', fontSize: 'var(--t-xs)' }} onClick={() => send({ t: 'room:kick', playerId: p.id })}>
                    Sacar
                  </button>
                )}
              </li>
            )
          })}
        </ul>
        {room.players.length === 1 && <p className="muted" style={{ fontSize: 'var(--t-s)' }}>Mostrales el QR a tus amigos: lo escanean con la cámara y entran directo.</p>}
      </section>

      <section className="section" aria-labelledby="char-title">
        <h2 id="char-title" className="section__title">
          Tu personaje
        </h2>
        <div className="character-stage">
          <CharacterPreview characterId={me?.characterId ?? 'volt'} />
          <div className="character-stage__label">
            <b>{getCharacter(me?.characterId ?? 'volt').name}</b>
            <span className="muted">{getCharacter(me?.characterId ?? 'volt').role}</span>
          </div>
        </div>
        <div className="characters" role="group" aria-label="Personajes">
          {CHARACTERS.map((c) => (
            <button
              key={c.id}
              type="button"
              className="character"
              aria-pressed={me?.characterId === c.id}
              onClick={() => {
                audio.play('tap')
                haptic('select')
                send({ t: 'room:character', characterId: c.id })
              }}
            >
              <span style={{ width: 26, height: 26, borderRadius: 8, background: `linear-gradient(135deg, ${c.color}, ${c.accent})` }} />
              <span className="character__name">{c.name}</span>
              <span className="character__role">{taken.get(c.id) ? `También ${taken.get(c.id)}` : c.role}</span>
            </button>
          ))}
        </div>
      </section>

      {host ? (
        <section className="section" aria-labelledby="setup-title">
          <h2 id="setup-title" className="section__title">
            Partida
          </h2>
          <div className="field">
            <span className="field__label">Juego</span>
            <div className="segmented" role="group" aria-label="Juego">
              {GAMES.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  aria-pressed={room.gameId === g.id}
                  disabled={g.status !== 'available'}
                  title={g.status !== 'available' ? `En desarrollo (fase ${g.phase})` : undefined}
                  onClick={() => send({ t: 'room:game', gameId: g.id, modeId: g.modes[0].id })}
                >
                  {g.short}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <span className="field__label">Modo</span>
            <div className="segmented" role="group" aria-label="Modo">
              {game.modes.map((m) => (
                <button key={m.id} type="button" aria-pressed={room.modeId === m.id} onClick={() => send({ t: 'room:game', gameId: game.id, modeId: m.id })}>
                  {m.name}
                </button>
              ))}
            </div>
            <span className="field__hint">{game.modes.find((m) => m.id === room.modeId)?.description}</span>
          </div>
          <button
            type="button"
            className="btn btn--primary btn--big btn--block"
            onClick={() => {
              audio.unlock()
              audio.play('confirm')
              send({ t: 'room:calibrate' })
            }}
          >
            {game.free ? 'Abrir la cámara' : 'Preparar la mesa'}
          </button>
          <p className="muted" style={{ fontSize: 'var(--t-s)', textAlign: 'center' }}>
            {game.free ? (
              'No hace falta la hoja: tu teléfono reconoce a la otra persona.'
            ) : (
              <>
                Tené a mano la hoja impresa.{' '}
                <button type="button" className="link-btn" onClick={() => go('marker')}>
                  Ver la hoja
                </button>
              </>
            )}
          </p>
          <button type="button" className="btn btn--danger btn--block" onClick={() => setConfirmClose(true)}>
            Cerrar la sala
          </button>
        </section>
      ) : (
        <section className="panel" aria-live="polite">
          <b>Esperando al anfitrión</b>
          <p className="muted" style={{ fontSize: 'var(--t-s)' }}>
            {game.free ? 'Cuando arranque se va a abrir la cámara. Busquen un lugar con buena luz.' : 'Cuando prepare la mesa se va a abrir la cámara. Mientras, elegí tu personaje y tené a la vista la hoja impresa.'}
          </p>
          <button type="button" className="btn btn--danger btn--block" onClick={leaveRoom}>
            Salir de la sala
          </button>
        </section>
      )}

      <BottomSheet open={confirmClose} onClose={() => setConfirmClose(false)} label="Cerrar la sala">
        <h2 style={{ fontSize: 'var(--t-l)' }}>¿Cerrar la sala?</h2>
        <p className="muted">Todos los jugadores vuelven al inicio y el código deja de funcionar.</p>
        <div className="btn-row">
          <button type="button" className="btn btn--ghost" onClick={() => setConfirmClose(false)}>
            Seguir en la sala
          </button>
          <button type="button" className="btn btn--primary" onClick={() => (setConfirmClose(false), closeRoom())}>
            Cerrar la sala
          </button>
        </div>
      </BottomSheet>
    </div>
  )
}
