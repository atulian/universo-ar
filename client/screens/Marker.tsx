// Hoja de marcadores: vista previa, impresión a tamaño real y descarga.

import type { ReactElement } from 'react'
import { go } from '../app/controller'
import { useStore } from '../state/store'
import { Icon } from '../ui/icons'
import { MarkerSheet } from '../ui/MarkerSheet'

export function Marker(): ReactElement {
  const room = useStore((s) => s.room)
  return (
    <div className="page">
      <header className="topbar">
        <button type="button" className="icon-btn" onClick={() => go(room ? 'room' : 'home')} aria-label="Volver">
          <Icon name="back" />
        </button>
        <span className="topbar__title">Hoja de calibración</span>
        <span style={{ width: 44 }} />
      </header>

      <div className="sheet-preview">
        <MarkerSheet />
      </div>

      <div className="btn-row">
        <button type="button" className="btn btn--primary" onClick={() => window.print()}>
          <Icon name="print" /> Imprimir
        </button>
        <a className="btn btn--ghost" href="/marcador.pdf" download="universo-ar-hoja.pdf" style={{ textDecoration: 'none' }}>
          Descargar PDF
        </a>
      </div>

      <ol className="steps">
        <li>
          <div>
            <b>Imprimila en A4 al 100 %</b>
            <p>Sin «ajustar a la página». Comprobá con una regla que la marca de 10 cm mida 10 cm.</p>
          </div>
        </li>
        <li>
          <div>
            <b>Apoyala plana en el centro de la mesa</b>
            <p>Para la pared, pegala derecha con el borde que dice «arriba» hacia el techo. Que no tenga arrugas ni reflejos fuertes.</p>
          </div>
        </li>
        <li>
          <div>
            <b>No la muevas durante la partida</b>
            <p>Es el punto de referencia de todos los teléfonos. Si se mueve, el anfitrión recalibra desde el menú.</p>
          </div>
        </li>
      </ol>

      <div className="panel">
        <b>¿Sin impresora?</b>
        <p className="muted" style={{ fontSize: 'var(--t-s)' }}>
          Mostrá esta hoja en la pantalla de una notebook o tablet apoyada sobre la mesa. Medí el ancho de la grilla de cuadrados (de borde a borde) y cargalo en Ajustes.
        </p>
        <button type="button" className="btn btn--small btn--ghost" style={{ alignSelf: 'flex-start' }} onClick={() => go('settings')}>
          Ir a Ajustes
        </button>
      </div>
    </div>
  )
}
