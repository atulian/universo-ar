// Avatares: emblema geométrico sobre el color del jugador.

import type { ReactElement } from 'react'

const GLYPH: Record<string, ReactElement> = {
  visor: (
    <>
      <rect x="11" y="13" width="26" height="24" rx="8" />
      <rect x="14" y="20" width="20" height="7" rx="3.5" fill="var(--av-bg)" />
      <path d="M24 13V8m0 0h4" stroke="currentColor" strokeWidth="3" strokeLinecap="round" fill="none" />
    </>
  ),
  cometa: (
    <>
      <circle cx="30" cy="18" r="8" />
      <path d="M24 24 10 38M27 27l-9 12M21 21 9 30" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" fill="none" />
    </>
  ),
  rayo: <path d="M27 6 12 27h10l-3 15 16-22H25l2-14Z" />,
  orbita: (
    <>
      <circle cx="24" cy="24" r="7" />
      <ellipse cx="24" cy="24" rx="17" ry="7" transform="rotate(-25 24 24)" stroke="currentColor" strokeWidth="3" fill="none" />
    </>
  ),
  cristal: <path d="M24 6 36 20 24 42 12 20Zm-12 14h24" stroke="var(--av-bg)" strokeWidth="1.8" strokeLinejoin="round" />,
  llama: <path d="M24 42c-8 0-12-6-12-12 0-8 8-11 7-20 6 3 9 8 9 13 2-1 3-3 3-6 4 4 5 8 5 12 0 7-5 13-12 13Z" />,
  onda: (
    <path
      d="M7 18c4-5 7-5 11 0s7 5 11 0 7-5 11 0M7 30c4-5 7-5 11 0s7 5 11 0 7-5 11 0"
      stroke="currentColor"
      strokeWidth="3.6"
      strokeLinecap="round"
      fill="none"
    />
  ),
  estrella: <path d="m24 6 5.3 11.6 12.7 1.3-9.5 8.6 2.7 12.5L24 33.6 12.8 40l2.7-12.5L6 18.9l12.7-1.3Z" />,
  escudo: <path d="M24 6 39 11v11c0 10-6.5 17-15 20C15.5 39 9 32 9 22V11Zm0 8v20" stroke="var(--av-bg)" strokeWidth="2.4" />,
  atomo: (
    <>
      <circle cx="24" cy="24" r="4.5" />
      <g stroke="currentColor" strokeWidth="2.6" fill="none">
        <ellipse cx="24" cy="24" rx="16" ry="6.5" />
        <ellipse cx="24" cy="24" rx="16" ry="6.5" transform="rotate(60 24 24)" />
        <ellipse cx="24" cy="24" rx="16" ry="6.5" transform="rotate(-60 24 24)" />
      </g>
    </>
  ),
  pixel: (
    <path d="M14 12h4v4h-4zM30 12h4v4h-4zM18 16h12v4H18zM14 20h20v4H14zM10 24h8v4h-8zM22 24h4v4h-4zM30 24h8v4h-8zM14 28h20v4H14zM14 32h4v4h-4zM30 32h4v4h-4z" />
  ),
  luna: <path d="M31 8a17 17 0 1 0 9 26A14 14 0 0 1 31 8Z" />,
}

export function Avatar({ avatar, color, size = 40 }: { avatar: string; color: string; size?: number }): ReactElement {
  return (
    <svg
      className="avatar"
      width={size}
      height={size}
      viewBox="0 0 48 48"
      aria-hidden="true"
      style={{ ['--av-bg' as string]: color, color: '#10112e' }}
    >
      <rect width="48" height="48" rx="14" fill={color} />
      <g fill="currentColor">{GLYPH[avatar] ?? GLYPH.visor}</g>
    </svg>
  )
}
