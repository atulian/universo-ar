// Ajustes: sonido, vibración, gráficos, seguimiento AR y privacidad.

import { useState, type ReactElement } from 'react'
import { BOARD_WIDTH } from '../../shared/board'
import { go } from '../app/controller'
import { audio } from '../engine/audio'
import { haptic, hapticsSupported } from '../engine/haptics'
import { QUALITY_LABEL, detectProfile, type QualitySetting } from '../engine/quality'
import { updateSettings, useStore } from '../state/store'
import { Icon } from '../ui/icons'

const QUALITIES: QualitySetting[] = ['auto', 'ultra', 'high', 'performance']

export function Settings(): ReactElement {
  const s = useStore((st) => st.settings)
  const room = useStore((st) => st.room)
  const [widthCm, setWidthCm] = useState((s.boardWidth * 100).toFixed(1))
  const [fov, setFov] = useState(s.focal ? String(Math.round((2 * Math.atan(0.5 / s.focal) * 180) / Math.PI)) : '67')

  const saveWidth = (v: string) => {
    setWidthCm(v)
    const n = Number(v.replace(',', '.'))
    if (n >= 10 && n <= 120) updateSettings({ boardWidth: n / 100 })
  }

  return (
    <div className="page">
      <header className="topbar">
        <button type="button" className="icon-btn" onClick={() => go(room ? 'room' : 'home')} aria-label="Volver">
          <Icon name="back" />
        </button>
        <span className="topbar__title">Ajustes</span>
        <span style={{ width: 44 }} />
      </header>

      <section className="panel" aria-labelledby="sound-title">
        <h2 id="sound-title" className="section__title">
          Sonido y vibración
        </h2>
        <label className="slider-row">
          <span>Efectos</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={s.sfx}
            onChange={(e) => updateSettings({ sfx: Number(e.target.value) })}
            onPointerUp={() => (audio.unlock(), audio.play('hit'))}
          />
          <output>{Math.round(s.sfx * 100)}%</output>
        </label>
        <label className="slider-row">
          <span>Música</span>
          <input type="range" min={0} max={1} step={0.05} value={s.music} onChange={(e) => updateSettings({ music: Number(e.target.value) })} />
          <output>{Math.round(s.music * 100)}%</output>
        </label>
        <div className="setting">
          <div className="setting__text">
            Vibración
            <span>{hapticsSupported() ? 'Al disparar, acertar y en momentos clave' : 'Este navegador no permite vibrar (Safari en iPhone)'}</span>
          </div>
          <button
            type="button"
            role="switch"
            className="switch"
            aria-checked={s.haptics}
            aria-label="Vibración"
            disabled={!hapticsSupported()}
            onClick={() => {
              updateSettings({ haptics: !s.haptics })
              haptic('select')
            }}
          />
        </div>
      </section>

      <section className="panel" aria-labelledby="gfx-title">
        <h2 id="gfx-title" className="section__title">
          Gráficos
        </h2>
        <div className="segmented" role="group" aria-label="Perfil gráfico">
          {QUALITIES.map((q) => (
            <button key={q} type="button" aria-pressed={s.quality === q} onClick={() => updateSettings({ quality: q })}>
              {QUALITY_LABEL[q]}
            </button>
          ))}
        </div>
        <p className="field__hint">
          {s.quality === 'auto'
            ? `Automático elige ${QUALITY_LABEL[detectProfile()]} para este teléfono y baja resolución y efectos si no sostiene la fluidez.`
            : 'Si el teléfono no sostiene la fluidez, primero baja la resolución y después los efectos secundarios. El juego no cambia.'}
        </p>
        <div className="setting">
          <div className="setting__text">
            Diagnóstico en pantalla
            <span>Cuadros por segundo y datos del seguimiento</span>
          </div>
          <button type="button" role="switch" className="switch" aria-checked={s.showStats} aria-label="Diagnóstico" onClick={() => updateSettings({ showStats: !s.showStats })} />
        </div>
      </section>

      <section className="panel" aria-labelledby="ar-title">
        <h2 id="ar-title" className="section__title">
          Realidad aumentada
        </h2>
        <label className="field">
          <span className="field__label">Ancho de la grilla impresa (cm)</span>
          <input className="input" inputMode="decimal" value={widthCm} onChange={(e) => saveWidth(e.target.value)} />
          <span className="field__hint">
            Impresa al 100 % mide {(BOARD_WIDTH * 100).toFixed(1)} cm, de borde a borde de los cuadrados. El anfitrión comparte este valor con la sala.
          </span>
        </label>
        <div className="setting">
          <div className="setting__text">
            Giroscopio
            <span>Suaviza el movimiento y sostiene la imagen si la hoja sale de cuadro un momento</span>
          </div>
          <button type="button" role="switch" className="switch" aria-checked={s.gyro} aria-label="Giroscopio" onClick={() => updateSettings({ gyro: !s.gyro })} />
        </div>
        <div className="setting">
          <div className="setting__text">
            Lente automática
            <span>Se mide sola mirando la hoja desde distintos ángulos</span>
          </div>
          <button
            type="button"
            role="switch"
            className="switch"
            aria-checked={s.focal === null}
            aria-label="Lente automática"
            onClick={() => updateSettings({ focal: s.focal === null ? 0.5 / Math.tan(((Number(fov) || 67) * Math.PI) / 360) : null })}
          />
        </div>
        {s.focal !== null && (
          <label className="field">
            <span className="field__label">Campo visual horizontal de la cámara (grados)</span>
            <input
              className="input"
              inputMode="numeric"
              value={fov}
              onChange={(e) => {
                setFov(e.target.value)
                const d = Number(e.target.value)
                if (d >= 40 && d <= 100) updateSettings({ focal: 0.5 / Math.tan((d * Math.PI) / 360) })
              }}
            />
          </label>
        )}
        <button type="button" className="btn btn--ghost btn--small" style={{ alignSelf: 'flex-start' }} onClick={() => go('ar')}>
          <Icon name="camera" size={18} /> Probar la cámara con la hoja
        </button>
      </section>

      <section className="panel" aria-labelledby="privacy-title">
        <h2 id="privacy-title" className="section__title">
          Privacidad
        </h2>
        <p className="muted" style={{ fontSize: 'var(--t-s)' }}>
          La imagen de la cámara se analiza dentro de tu teléfono para encontrar la hoja o, en el Paintball, la silueta de la otra persona. No se envía a ningún servidor ni se guarda. A la sala solo viajan tu nombre, tu emblema, la posición del teléfono respecto de la hoja y tus acciones de juego.
        </p>
      </section>
    </div>
  )
}
