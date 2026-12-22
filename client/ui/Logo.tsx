// Marca: una casa con una ventana que es el visor de la cámara.

import type { ReactElement } from 'react'

export function LogoMark({ size = 36 }: { size?: number }): ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" aria-hidden="true">
      <path d="M18 2.6 33.4 15a1.8 1.8 0 0 1-1.1 3.2H30V31a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V18.2H3.7A1.8 1.8 0 0 1 2.6 15Z" fill="#ffe14d" />
      <path d="M12 20.5v-2.6a1.4 1.4 0 0 1 1.4-1.4H16M20 16.5h2.6a1.4 1.4 0 0 1 1.4 1.4v2.6M24 24.5v2.6a1.4 1.4 0 0 1-1.4 1.4H20M16 28.5h-2.6a1.4 1.4 0 0 1-1.4-1.4v-2.6" fill="none" stroke="#161a4d" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="18" cy="22.5" r="2.5" fill="#ff4f8b" />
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
