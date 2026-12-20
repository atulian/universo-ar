// Prueba de cámara sin sala: comprueba que el teléfono reconoce la hoja y que el
// contorno virtual coincide con el papel. Útil antes de jugar y en las pruebas de campo.

import { useEffect, useRef, useState, useSyncExternalStore, type ReactElement } from 'react'
import { defaultCalibration } from '../../shared/area'
import { ARSession } from '../app/ARSession'
import { CameraError } from '../ar/CameraSource'
import { go } from '../app/controller'
import { audio } from '../engine/audio'
import { core, platform, type Animated } from '../games/lab/models'
import { useStore } from '../state/store'
import { Icon } from '../ui/icons'

export function ARTest(): ReactElement {
  const room = useStore((s) => s.room)
  const boardWidth = useStore((s) => s.settings.boardWidth)
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [session, setSession] = useState<ARSession | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    const s = new ARSession(canvasRef.current!, videoRef.current!)
    s.setCalibration({ ...defaultCalibration('table'), boardWidth, version: 1 })
    s.showGuides(true, true)
    const items: Animated[] = [platform(), core()]
    for (const it of items) s.engine.content.add(it.root)
    const off = s.engine.onFrame(({ dt, time }) => items.forEach((it) => it.update(time, dt)))
    setSession(s)
    return () => {
      off()
      s.dispose()
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const hud = useSyncExternalStore(session?.hud.subscribe ?? (() => () => undefined), session?.hud.get ?? (() => null))

  const start = async () => {
    if (!session) return
    audio.unlock()
    setError('')
    try {
      await session.startAR()
    } catch (e) {
      setError(e instanceof CameraError ? e.message : 'No se pudo abrir la cámara.')
    }
  }

  const fov = hud?.fNorm ? Math.round((2 * Math.atan(0.5 / hud.fNorm) * 180) / Math.PI) : 0
  return (
    <div className="stage">
      <video ref={videoRef} playsInline muted />
      <canvas ref={canvasRef} />
      <div className="hud">
        <div className="hud__top">
          <button type="button" className="icon-btn" onClick={() => go(room ? 'room' : 'settings')} aria-label="Volver">
            <Icon name="back" />
          </button>
          {hud && hud.view === 'ar' && (
            <div className="glass debug" style={{ position: 'static' }}>
              {`${hud.tracking === 'tracking' ? 'Hoja a la vista' : hud.tracking === 'bridging' ? 'Sosteniendo con giroscopio' : 'Buscando la hoja'}\n`}
              {`${hud.fps} FPS, detección ${hud.detectMs} ms a ${hud.detectHz} Hz\n`}
              {`marcadores ${hud.markers}/6, calidad ${Math.round(hud.quality * 100)} %\n`}
              {`campo visual ${fov}° (confianza ${hud.focalConfidence})\n`}
              {`giroscopio ${hud.gyro ? 'validado' : 'sin validar'}`}
            </div>
          )}
        </div>
        <div className="hud__bottom">
          {hud?.view === 'ar' ? (
            <p className="glass hint">Los cuadrados amarillos tienen que quedar justo encima de los impresos, también al moverte alrededor de la mesa.</p>
          ) : (
            <div className="glass coach">
              <p>Apuntá a la hoja impresa para comprobar el seguimiento.</p>
              {error && <p className="badge badge--stop" style={{ whiteSpace: 'normal' }}>{error}</p>}
              <button type="button" className="btn btn--primary btn--block" disabled={!session} onClick={start}>
                <Icon name="camera" /> Activar cámara
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
