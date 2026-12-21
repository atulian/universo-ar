// Catálogo de videojuegos. Agregar un juego nuevo empieza por acá.

import type { Surface } from './types'

export interface GameMode {
  id: string
  name: string
  description: string
  /** Duración de la partida en segundos (0 = sin límite). */
  duration: number
  /** Mínimo de jugadores de este modo (si es distinto al del juego). */
  minPlayers?: number
  /** Se puede jugar sin cámara, contra un blanco virtual. */
  virtual?: boolean
}

export interface GameInfo {
  id: string
  name: string
  /** Nombre corto para el selector de la sala. */
  short: string
  tagline: string
  description: string
  surfaces: Surface[]
  defaultSurface: Surface
  minPlayers: number
  maxPlayers: number
  modes: GameMode[]
  status: 'available' | 'coming-soon'
  phase: 1 | 2 | 3
  /** Colores de la tarjeta (degradado). */
  palette: [string, string, string]
  features: string[]
  /** Se juega con la cámara libre por la casa: sin hoja de marcadores ni área calibrada. */
  free?: boolean
}

export const GAMES: GameInfo[] = [
  {
    id: 'lab',
    name: 'Laboratorio AR',
    short: 'Laboratorio',
    tagline: 'El campo de pruebas del Universo',
    description:
      'Un diorama holográfico sobre tu mesa. Mové objetos, guiá al robot, marcá puntos y ' +
      'competí cazando orbes de energía. Sirve para comprobar que todos los teléfonos ven ' +
      'el mismo mundo en el mismo lugar.',
    surfaces: ['table', 'wall', 'ceiling'],
    defaultSurface: 'table',
    minPlayers: 1,
    maxPlayers: 10,
    modes: [
      {
        id: 'free',
        name: 'Exploración libre',
        description: 'Mové objetos, guiá al robot y dejá señales. Sin tiempo.',
        duration: 0,
      },
      {
        id: 'orbs',
        name: 'Caza de orbes',
        description: '60 segundos. Tocá los orbes para dispararles. Los dorados valen triple.',
        duration: 60,
      },
    ],
    status: 'available',
    phase: 1,
    palette: ['#00e5ff', '#7c4dff', '#0b1030'],
    features: ['Hasta 10 jugadores', 'Mesa, pared o techo', 'Récords'],
  },
  {
    id: 'zombie-table-defense',
    name: 'Zombie Table Defense',
    short: 'Zombies',
    tagline: 'Defendé el centro. Que no se propague.',
    description:
      'Tu mesa se convierte en una ciudad en ruinas. Los zombies avanzan desde los bordes y, ' +
      'si llegan al centro, la infección se multiplica. Cooperá con tu equipo y usá todo el ' +
      'arsenal antes de que ocupen la superficie.',
    surfaces: ['table'],
    defaultSurface: 'table',
    minPlayers: 1,
    maxPlayers: 4,
    modes: [
      { id: 'coop', name: 'Cooperativo', description: 'Sobrevivan juntos a las oleadas.', duration: 0 },
      { id: 'versus', name: 'Competitivo', description: 'Misma horda, puntajes separados.', duration: 0 },
    ],
    status: 'available',
    phase: 2,
    palette: ['#b6ff3b', '#ff3b3b', '#120a06'],
    features: ['Cooperativo 2 jugadores', 'Jefes y oleadas', '8 armas y ataque especial'],
  },
  {
    id: 'paintball',
    name: 'Paintball en casa',
    short: 'Paintball',
    tagline: 'Pintalo antes de que te pinte.',
    description:
      'Tu teléfono es la marcadora. Buscá a tu rival por la casa, apuntale con la cámara y ' +
      'dispará: la pintura le queda pegada al cuerpo y se mueve con esa persona. Sin hoja ' +
      'impresa: solo dos teléfonos y ganas de correr.',
    surfaces: ['table'],
    defaultSurface: 'table',
    minPlayers: 2,
    maxPlayers: 2,
    modes: [
      { id: 'duelo', name: 'Duelo', description: '3 minutos, 1 contra 1. Gana quien suma más puntos.', duration: 180 },
      { id: 'caidas', name: 'A 5 caídas', description: '1 contra 1 sin reloj. Gana quien voltea cinco veces al otro.', duration: 0 },
      { id: 'practica', name: 'Práctica', description: '60 segundos para vos solo: pintá a quien tengas cerca o a un muñeco virtual.', duration: 60, minPlayers: 1, virtual: true },
    ],
    status: 'available',
    phase: 3,
    palette: ['#ff2d87', '#19c8ff', '#1a0f2e'],
    features: ['1 contra 1', 'Sin hoja impresa', 'La pintura queda en el cuerpo'],
    free: true,
  },
  {
    id: 'wall-climbers',
    name: 'Wall Climbers',
    short: 'Escalada',
    tagline: 'Escalá antes de que la pared se cierre.',
    description:
      'La pared se convierte en un mundo vertical lleno de trampas. Escalá, saltá y rescatá a ' +
      'tu compañero mientras el peligro sube desde abajo. También en modo 1 contra 1.',
    surfaces: ['wall'],
    defaultSurface: 'wall',
    minPlayers: 1,
    maxPlayers: 2,
    modes: [
      { id: 'coop', name: 'Cooperativo', description: 'Escalen juntos y ayúdense.', duration: 0 },
      { id: 'race', name: '1 contra 1', description: 'Gana quien llega primero.', duration: 0 },
    ],
    status: 'coming-soon',
    phase: 3,
    palette: ['#ffb300', '#ff3d7f', '#160b1e'],
    features: ['8 mundos', 'Cooperativo y 1v1', 'Pared que se cierra'],
  },
]

export const DEFAULT_GAME_ID = 'lab'

export function getGame(id: string): GameInfo | undefined {
  return GAMES.find((g) => g.id === id)
}

export function getMode(game: GameInfo, modeId: string): GameMode {
  return game.modes.find((m) => m.id === modeId) ?? game.modes[0]
}

export function minPlayers(game: GameInfo, modeId: string): number {
  return getMode(game, modeId).minPlayers ?? game.minPlayers
}
