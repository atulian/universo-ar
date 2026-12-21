// Interfaz de Zombie Table Defense: estado de la ciudad arriba, avisos al centro y arsenal abajo.
// Todo chico y en los bordes: la acción sobre la mesa tiene que quedar a la vista.

import { useEffect, useRef, useSyncExternalStore, type CSSProperties, type ReactElement } from 'react'
import { getCharacter } from '../../../shared/characters'
import type { RoomState } from '../../../shared/types'
import { BUFF, PERKS, PERK_INDEX, WAVE_COUNT, WEAPONS, type WeaponId } from '../../../shared/zombies'
import type { ClientGame } from '../types'
import type { ZombieGame } from './ZombieGame'

const GLYPH: Record<WeaponId | 'special', string> = {
  pistol: 'M4 9h13l1.5-1.5H20V11h-3l-1.5 1.5h-3L12 18H8.5l1-5.5H4z',
  shotgun: 'M2 10h18l1-1.5h1.5V12H15l-2 1.5h-2.5L9.5 18H6l1-4.5H2zM5 12h6',
  rifle: 'M2 11h19.5M2 11v2h11l-1 4h3l1-4h5.5v-2M7 13l-1 3.5M17 9v2',
  grenade: 'M12 21a6 6 0 1 0 0-12 6 6 0 0 0 0 12Zm-2-12V6h4v3m0-3 3-2.5M9 14h6M9 17h6',
  flamer: 'M12 21c-3.5 0-6-2.4-6-5.6 0-3.6 3.2-5.1 3.6-8.9 2.2 1.3 3.4 3.4 3.3 5.3 1-.7 1.6-1.8 1.7-3 1.8 1.7 3.4 4 3.4 6.6 0 3.2-2.5 5.6-6 5.6Zm0 0c-1.4 0-2.4-1-2.4-2.3 0-1.5 1.4-2.2 2.4-3.7 1 1.5 2.4 2.2 2.4 3.7 0 1.3-1 2.3-2.4 2.3Z',
  tesla: 'M13.5 2.5 5 13.5h6l-1.5 8 8.5-11h-6z',
  freeze: 'M12 2.5v19M3.8 7.2l16.4 9.6M3.8 16.8l16.4-9.6M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5M4.5 10.5 7 12l-2.5 1.5M19.5 10.5 17 12l2.5 1.5',
  mine: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0-14v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8M12 10v2',
  special: 'M12 2.5l2.4 6.2 6.6.4-5.1 4.2 1.7 6.4L12 16.1l-5.6 3.6 1.7-6.4L3 9.1l6.6-.4z',
}

function Glyph({ id, size = 22 }: { id: WeaponId | 'special'; size?: number }): ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={GLYPH[id]} />
    </svg>
  )
}

type Props = { game: ClientGame; room: RoomState; playerId: string; phase: 'top' | 'bottom' | 'center' }

export function ZombieHud({ game, room, playerId, phase }: Props): ReactElement | null {
  const zg = game as ZombieGame
  const hud = useSyncExternalStore(zg.hud.subscribe, zg.hud.get)
  if (room.phase !== 'playing') return null

  if (phase === 'top') {
    const versus = hud.mode === 'versus'
    const me = hud.scores[playerId] ?? 0
    const others = room.players.filter((p) => p.id !== playerId)
    const zombies = hud.alive + hud.left
    return (
      <div className="zt-status glass" aria-label="Estado de la ciudad">
        <div className="zt-status__head">
          <span className="zt-wave">
            Oleada <b>{Math.max(1, hud.wave)}</b>
            <span className="zt-wave__of">/{WAVE_COUNT}</span>
          </span>
          <span className="zt-score" aria-label={versus ? 'Tu puntaje' : 'Puntaje del equipo'}>
            {(versus ? me : hud.team).toLocaleString('es-AR')}
          </span>
        </div>
        <Meter label="Infección" value={hud.inf} tone="inf" pulse={hud.infPulse} />
        <Meter label="Mesa ocupada" value={hud.occ} tone="occ" />
        {hud.boss && (
          <div className="zt-boss" role="status">
            <div className="zt-boss__name">
              {hud.boss.name}
              <span>fase {hud.boss.phase}</span>
            </div>
            <div className="zt-bar zt-bar--boss">
              <i style={{ width: `${hud.boss.hp}%` }} />
            </div>
          </div>
        )}
        <div className="zt-status__foot">
          {hud.phase === 'break' ? (
            <span>Próxima oleada en {Math.ceil(hud.next / 1000)}</span>
          ) : (
            <span>{zombies > 0 ? `${zombies} zombies` : ' '}</span>
          )}
          {others.length > 0 && (
            <span className="zt-mates">
              {others.map((p) => (
                <span key={p.id} className="zt-mate" title={p.name}>
                  <i style={{ background: getCharacter(p.characterId).accent, opacity: p.connected ? 1 : 0.35 }} />
                  {versus ? (hud.scores[p.id] ?? 0) : p.name.slice(0, 8)}
                </span>
              ))}
            </span>
          )}
        </div>
      </div>
    )
  }

  if (phase === 'center') {
    return (
      <>
        {hud.stunned && <div className="zt-stun" aria-hidden />}
        {hud.aiming && <div className="zt-aim" aria-hidden />}
        {hud.phase === 'countdown' && hud.next > 0 && (
          <div className="countdown" key={`cd${Math.ceil(hud.next / 1000)}`} aria-live="assertive">
            {Math.ceil(hud.next / 1000)}
          </div>
        )}
        {hud.streak && (
          <div key={`s${hud.streak.id}`} className={`zt-streak${hud.streak.n >= 5 ? ' is-huge' : ''}`} aria-live="polite">
            {hud.streak.text}
            <span>{hud.streak.n} seguidas</span>
          </div>
        )}
        {hud.phase === 'break' && hud.cards.length > 0 && (
          <div className="zt-cards" role="dialog" aria-label="Elegí una mejora">
            <p className="zt-cards__title">
              Elegí una mejora <span>{Math.ceil(hud.next / 1000)} s</span>
            </p>
            <div className="zt-cards__row">
              {hud.cards.map((i, k) => {
                const perk = PERKS[i]
                if (!perk) return null
                const lvl = hud.perks[i] ?? 0
                return (
                  <button
                    key={perk.id}
                    type="button"
                    className={`zt-card${perk.team ? ' is-team' : ''}`}
                    style={{ '--k': k } as CSSProperties}
                    onClick={() => zg.chooseCard(i)}
                  >
                    <strong>{perk.name}</strong>
                    <span>{perk.text}</span>
                    {perk.max > 1 && perk.max < 9 && (
                      <span className="zt-card__lvl" aria-label={`Nivel ${lvl + 1} de ${perk.max}`}>
                        {Array.from({ length: perk.max }, (_, j) => (
                          <i key={j} className={j <= lvl ? 'on' : ''} />
                        ))}
                      </span>
                    )}
                    {perk.team && <em>Para todo el equipo</em>}
                  </button>
                )
              })}
            </div>
          </div>
        )}
        {hud.banner && (
          <div key={`b${hud.banner.id}`} className={`zt-banner zt-banner--${hud.banner.tone}`} style={{ '--ms': `${hud.banner.ms}ms` } as CSSProperties} role="status" aria-live="polite">
            <strong>{hud.banner.title}</strong>
            {hud.banner.sub && <span>{hud.banner.sub}</span>}
          </div>
        )}
      </>
    )
  }

  // Abajo: consejo, arsenal y ataque especial.
  const ready = hud.sp >= 100
  return (
    <>
      {hud.hint && !(hud.phase === 'break' && hud.cards.length > 0) && (
        <p className="glass hint zt-hint" aria-live="polite">
          {hud.hint}
        </p>
      )}
      <div className="zt-arsenal" role="toolbar" aria-label="Armas">
        <div className="zt-weapons glass">
          {WEAPONS.map((w, i) => {
            const open = (hud.arms & (1 << i)) !== 0
            if (!open) return null
            const sel = hud.weapon === i
            const charges = w.charges ? (hud.charges[i] ?? 0) : -1
            return (
              <button
                key={w.id}
                type="button"
                className={`zt-weapon${sel ? ' is-on' : ''}${hud.fresh === i ? ' is-new' : ''}${charges === 0 ? ' is-empty' : ''}`}
                aria-pressed={sel}
                aria-label={w.name}
                onClick={() => zg.selectWeapon(i)}
                style={{ '--wc': w.color } as CSSProperties}
              >
                {sel && <Cooldown game={zg} index={i} />}
                <Glyph id={w.id} />
                <span className="zt-weapon__name">{w.name}</span>
                {charges >= 0 && (
                  <span className="zt-pips" aria-label={`${charges} cargas`}>
                    {Array.from({ length: (w.charges ?? 0) + (hud.perks[PERK_INDEX.nade] ?? 0) }, (_, k) => (
                      <i key={k} className={k < charges ? 'on' : ''} />
                    ))}
                  </span>
                )}
                {w.id === 'flamer' && (
                  <span className="zt-fuel" aria-label={`Combustible ${hud.fuel} %`}>
                    <i style={{ width: `${hud.fuel}%` }} />
                  </span>
                )}
              </button>
            )
          })}
          {hud.buffs > 0 && (
            <span className="zt-buffs" aria-label="Mejoras activas">
              {hud.buffs & BUFF.rapid ? <b style={{ color: '#43f0ff' }}>×2 ritmo</b> : null}
              {hud.buffs & BUFF.power ? <b style={{ color: '#ff5a6a' }}>×2 daño</b> : null}
            </span>
          )}
        </div>
        <button
          type="button"
          className={`zt-special${ready ? ' is-ready' : ''}${hud.aiming ? ' is-aiming' : ''}`}
          aria-label={ready ? 'Ataque especial listo' : `Ataque especial ${hud.sp} %`}
          aria-pressed={hud.aiming}
          onClick={() => zg.toggleSpecial()}
          style={{ '--sp': `${hud.sp * 3.6}deg` } as CSSProperties}
        >
          <Glyph id="special" size={26} />
          <span>{hud.aiming ? 'Elegí' : ready ? 'Especial' : `${hud.sp} %`}</span>
        </button>
      </div>
    </>
  )
}

function Meter({ label, value, tone, pulse }: { label: string; value: number; tone: 'inf' | 'occ'; pulse?: number }): ReactElement {
  const v = Math.max(0, Math.min(100, value))
  const hot = v >= 70
  return (
    <div className={`zt-meter zt-meter--${tone}${hot ? ' is-hot' : ''}`}>
      <div className="zt-meter__row">
        <span>{label}</span>
        <b key={pulse}>{Math.round(v)} %</b>
      </div>
      <div className="zt-bar" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v)} aria-label={label}>
        <i style={{ width: `${v}%` }} />
      </div>
    </div>
  )
}

/** Anillo de recarga del arma elegida: se dibuja cuadro a cuadro sin pasar por React. */
function Cooldown({ game, index }: { game: ZombieGame; index: number }): ReactElement {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    let raf = 0
    const tick = () => {
      const el = ref.current
      if (el) el.style.setProperty('--cd', `${game.cooldown(index) * 360}deg`)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [game, index])
  return <span ref={ref} className="zt-cd" aria-hidden />
}
