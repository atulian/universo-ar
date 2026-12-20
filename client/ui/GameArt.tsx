// Ilustraciones de portada de cada juego (vectoriales, livianas).

import type { ReactElement } from 'react'

function Lab(): ReactElement {
  return (
    <svg viewBox="0 0 320 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <radialGradient id="lab-bg" cx="50%" cy="40%" r="75%">
          <stop offset="0" stopColor="#2b2f8f" />
          <stop offset="1" stopColor="#0b1030" />
        </radialGradient>
        <linearGradient id="lab-top" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#3a40b8" />
          <stop offset="1" stopColor="#1e2270" />
        </linearGradient>
        <radialGradient id="lab-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#7ff3ff" stopOpacity=".9" />
          <stop offset="1" stopColor="#00e5ff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="lab-crystal" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset=".5" stopColor="#7ff3ff" />
          <stop offset="1" stopColor="#7c4dff" />
        </linearGradient>
      </defs>
      <rect width="320" height="200" fill="url(#lab-bg)" />
      {/* Hoja impresa debajo de la plataforma */}
      <path d="M70 150 160 114l90 36-90 36Z" fill="#eef0ff" opacity=".92" />
      {[0, 1, 2].map((i) => (
        <path key={i} d={`M${108 + i * 26} ${146 - i * 10} l12 -5 12 5 -12 5Z`} fill="#10112e" />
      ))}
      {[0, 1, 2].map((i) => (
        <path key={`b${i}`} d={`M${122 + i * 26} ${154 - i * 10} l12 -5 12 5 -12 5Z`} fill="#10112e" />
      ))}
      {/* Plataforma hexagonal */}
      <path d="M100 128 130 112h60l30 16-30 16h-60Z" fill="url(#lab-top)" stroke="#7ff3ff" strokeWidth="1.5" />
      <path d="M100 128v8l30 16h60l30-16v-8l-30 16h-60Z" fill="#141852" />
      <ellipse cx="160" cy="124" rx="70" ry="22" fill="url(#lab-glow)" opacity=".35" />
      {/* Cristal */}
      <path d="M160 52 176 92 160 120 144 92Z" fill="url(#lab-crystal)" />
      <path d="M160 52v68M144 92h32" stroke="#ffffff" strokeOpacity=".5" strokeWidth="1" />
      <circle cx="160" cy="88" r="44" fill="url(#lab-glow)" opacity=".45" />
      <ellipse cx="160" cy="96" rx="34" ry="9" fill="none" stroke="#ffd23f" strokeWidth="2" />
      {/* Orbes */}
      <circle cx="232" cy="66" r="9" fill="#ffd23f" />
      <circle cx="232" cy="66" r="18" fill="#ffd23f" opacity=".2" />
      <circle cx="82" cy="80" r="7" fill="#7ff3ff" />
      <circle cx="82" cy="80" r="15" fill="#7ff3ff" opacity=".2" />
      <circle cx="262" cy="118" r="5" fill="#7ff3ff" />
      {/* Rayo */}
      <path d="M320 10 236 64" stroke="#ff3d9a" strokeWidth="3" strokeLinecap="round" opacity=".9" />
    </svg>
  )
}

function Zombies(): ReactElement {
  return (
    <svg viewBox="0 0 320 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <radialGradient id="z-bg" cx="50%" cy="60%" r="80%">
          <stop offset="0" stopColor="#3a1410" />
          <stop offset="1" stopColor="#120a06" />
        </radialGradient>
        <radialGradient id="z-inf" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#b6ff3b" stopOpacity=".95" />
          <stop offset=".6" stopColor="#5f9e00" stopOpacity=".5" />
          <stop offset="1" stopColor="#5f9e00" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="320" height="200" fill="url(#z-bg)" />
      {/* Mesa en perspectiva con ciudad */}
      <path d="M20 170 160 112l140 58-140 30Z" fill="#2a201a" />
      {[
        [70, 140, 18, 30],
        [96, 128, 14, 44],
        [212, 130, 16, 38],
        [240, 144, 20, 26],
        [130, 160, 14, 22],
      ].map(([x, y, w, h], i) => (
        <g key={i}>
          <rect x={x} y={y - h} width={w} height={h} fill="#1a1412" />
          <rect x={x + w} y={y - h + 4} width={w * 0.5} height={h - 2} fill="#0e0b0a" />
          <rect x={x + 3} y={y - h + 6} width="3" height="3" fill="#ffb300" opacity=".6" />
        </g>
      ))}
      <ellipse cx="166" cy="150" rx="46" ry="16" fill="url(#z-inf)" />
      {/* Zombies */}
      {[
        [44, 168, 1],
        [270, 172, 1.1],
        [190, 186, 0.9],
        [120, 118, 0.7],
      ].map(([x, y, s], i) => (
        <g key={`z${i}`} transform={`translate(${x} ${y}) scale(${s})`}>
          <ellipse cx="0" cy="0" rx="9" ry="3" fill="#000" opacity=".4" />
          <rect x="-6" y="-26" width="12" height="20" rx="4" fill="#5f7a3a" />
          <circle cx="0" cy="-32" r="7" fill="#8fae5a" />
          <circle cx="-2.5" cy="-33" r="1.6" fill="#ff3b3b" />
          <circle cx="2.5" cy="-33" r="1.6" fill="#ff3b3b" />
          <path d="M6 -22h10M6 -18h9" stroke="#8fae5a" strokeWidth="3" strokeLinecap="round" />
          <path d="M-3 -6v6M3 -6v6" stroke="#3b4a24" strokeWidth="3" strokeLinecap="round" />
        </g>
      ))}
      {/* Disparo */}
      <path d="M0 60 150 140" stroke="#ffd23f" strokeWidth="3" strokeLinecap="round" />
      <circle cx="150" cy="140" r="10" fill="#ffd23f" opacity=".5" />
    </svg>
  )
}

function Climbers(): ReactElement {
  return (
    <svg viewBox="0 0 320 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="w-bg" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#1b2a6b" />
          <stop offset="1" stopColor="#2a0f40" />
        </linearGradient>
        <linearGradient id="w-lava" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#ffb300" />
          <stop offset="1" stopColor="#ff3d2e" />
        </linearGradient>
      </defs>
      <rect width="320" height="200" fill="url(#w-bg)" />
      {/* Paredes que se cierran */}
      <path d="M0 0h70l-18 200H0Z" fill="#141a44" />
      <path d="M320 0h-70l18 200h52Z" fill="#141a44" />
      <path d="M70 0 52 200M250 0l18 200" stroke="#ff3d9a" strokeWidth="2" opacity=".7" />
      {/* Presas */}
      {[
        [110, 40],
        [180, 30],
        [140, 80],
        [210, 90],
        [100, 120],
        [170, 130],
        [220, 150],
      ].map(([x, y], i) => (
        <path key={i} d={`M${x} ${y} l14 -4 10 6 -6 8 -16 0Z`} fill={i % 2 ? '#7c4dff' : '#00e5ff'} />
      ))}
      {/* Escaladores */}
      <g transform="translate(142 66)">
        <circle cx="0" cy="-10" r="7" fill="#ffc21a" />
        <rect x="-6" y="-3" width="12" height="16" rx="4" fill="#ffc21a" />
        <path d="M-6 0-14-10M6 0l8-12M-3 13-8 24M3 13l6 9" stroke="#ffc21a" strokeWidth="4" strokeLinecap="round" />
      </g>
      <g transform="translate(206 120)">
        <circle cx="0" cy="-10" r="7" fill="#ff3d9a" />
        <rect x="-6" y="-3" width="12" height="16" rx="4" fill="#ff3d9a" />
        <path d="M-6 0l-10-8M6 0l6-14M-3 13l-4 11M3 13l8 7" stroke="#ff3d9a" strokeWidth="4" strokeLinecap="round" />
      </g>
      {/* Zona peligrosa que sube */}
      <path d="M0 176c30-10 50 8 80 0s50-12 80 0 50 10 80 0 50-8 80 0v24H0Z" fill="url(#w-lava)" />
      <path d="M0 176c30-10 50 8 80 0s50-12 80 0 50 10 80 0 50-8 80 0" stroke="#fff36b" strokeWidth="2" fill="none" />
    </svg>
  )
}

export function GameArt({ id }: { id: string }): ReactElement {
  if (id === 'zombie-table-defense') return <Zombies />
  if (id === 'wall-climbers') return <Climbers />
  return <Lab />
}
