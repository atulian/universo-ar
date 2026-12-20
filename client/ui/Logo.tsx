// Marca: un marcador fiducial estilizado (el objeto que une a todos los teléfonos).

import type { ReactElement } from 'react'

export function LogoMark({ size = 32 }: { size?: number }): ReactElement {
  // Celdas blancas de un patrón 5×5 dentro de un borde negro, sobre papel amarillo.
  const cells = [
    [0, 0], [2, 0], [4, 0],
    [0, 1], [3, 1],
    [1, 2], [2, 2], [4, 2],
    [0, 3], [2, 3],
    [0, 4], [1, 4], [3, 4], [4, 4],
  ]
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" aria-hidden="true">
      <rect x="0" y="0" width="36" height="36" rx="8" fill="#ffd23f" />
      <rect x="5" y="5" width="26" height="26" rx="2" fill="#10112e" />
      {cells.map(([c, r]) => (
        <rect key={`${c}-${r}`} x={8.7 + c * 3.72} y={8.7 + r * 3.72} width="3.72" height="3.72" fill="#ffd23f" />
      ))}
    </svg>
  )
}

export function Logo({ onClick }: { onClick?: () => void }): ReactElement {
  return (
    <button type="button" className="logo" onClick={onClick} aria-label="Universo AR, inicio">
      <LogoMark />
      <span className="logo__word">
        Universo<span> AR</span>
      </span>
    </button>
  )
}
