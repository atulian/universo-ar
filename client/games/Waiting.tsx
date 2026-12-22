// Mientras se espera a la otra persona: quiénes están, invitar con el QR y empezar.
// Lo comparten los juegos sin hoja; queda chico arriba para poder practicar abajo.

import { useState, type ReactElement } from 'react'
import type { RoomState } from '../../shared/types'
import { getGame, minPlayers } from '../../shared/games'
import { send, shareRoomUrl } from '../app/controller'
import { audio } from '../engine/audio'
import { haptic } from '../engine/haptics'
import { Avatar } from '../ui/Avatar'
import { QR } from '../ui/QR'
import { BottomSheet } from '../ui/Sheet'

export function Waiting({ room, playerId, ready, hint, action }: { room: RoomState; playerId: string; ready: boolean; hint?: string; action?: ReactElement }): ReactElement {
  const [invite, setInvite] = useState(false)
  const host = room.hostId === playerId
  const me = room.players.find((p) => p.id === playerId)
  const here = room.players.filter((p) => p.connected)
  const min = minPlayers(getGame(room.gameId)!, room.modeId)
  const missing = min - here.length
  const slow = here.find((p) => p.id !== playerId && p.id !== room.hostId && (!p.ready || !p.aligned))
  const imReady = !!me?.ready
  const text = !ready
    ? (hint ?? 'Preparando')
    : missing > 0
      ? 'Practicá mientras llega la otra persona'
      : host
        ? slow
          ? `${slow.name} se está preparando`
          : here.length > 1
            ? 'Están todos'
            : 'Podés empezar solo o invitar a alguien'
        : imReady
          ? 'Falta que empiece el anfitrión'
          : 'Avisá cuando estés'
  return (
    <div className="glass wait">
      <div className="wait__who">
        {here.map((p) => (
          <span key={p.id} className={`wait__p${p.id === room.hostId || p.ready ? ' is-ok' : ''}`} title={p.name}>
            <Avatar avatar={p.avatar} color={p.color} size={28} />
          </span>
        ))}
        {here.length < room.maxPlayers && (
          <button type="button" className="wait__add" onClick={() => setInvite(true)}>
            Invitar
          </button>
        )}
      </div>
      <p className="wait__text" role="status">
        {text}
      </p>
      {ready &&
        (host ? (
          missing <= 0 && (
            <button
              type="button"
              className="btn btn--go btn--small"
              disabled={!!slow}
              onClick={() => {
                audio.unlock()
                audio.play('confirm')
                send({ t: 'room:start' })
              }}
            >
              Empezar partida
            </button>
          )
        ) : (
          <button
            type="button"
            className={`btn btn--small ${imReady ? 'btn--ghost' : 'btn--go'}`}
            onClick={() => {
              audio.unlock()
              audio.play(imReady ? 'back' : 'ready')
              haptic('select')
              send({ t: 'room:ready', ready: !imReady })
            }}
          >
            {imReady ? 'Todavía no' : 'Estoy listo'}
          </button>
        ))}
      {action}
      <BottomSheet open={invite} onClose={() => setInvite(false)} label="Invitar">
        <h2 style={{ fontSize: 'var(--t-l)' }}>Que escanee este código</h2>
        <div className="wait__qr">
          <QR value={shareRoomUrl(room.code)} label={`Código QR para entrar a la sala ${room.code}`} />
        </div>
        <p style={{ textAlign: 'center' }}>
          O que entre a la página y escriba <b>{room.code}</b>
        </p>
      </BottomSheet>
    </div>
  )
}
