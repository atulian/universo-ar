// Personajes y avatares disponibles en la plataforma.

export interface Character {
  id: string
  name: string
  role: string
  /** Color principal del cuerpo. */
  color: string
  /** Color de acento (emisivo, estelas). */
  accent: string
}

export const CHARACTERS: Character[] = [
  { id: 'volt', name: 'Volt', role: 'Velocista', color: '#ffc21a', accent: '#fff36b' },
  { id: 'nova', name: 'Nova', role: 'Estratega', color: '#ff3d9a', accent: '#ff9ad0' },
  { id: 'kobalt', name: 'Kobalt', role: 'Tanque', color: '#2f6bff', accent: '#7fb0ff' },
  { id: 'jade', name: 'Jade', role: 'Exploradora', color: '#19d38a', accent: '#8bffcb' },
  { id: 'brasa', name: 'Brasa', role: 'Demoledor', color: '#ff6a1a', accent: '#ffb27a' },
  { id: 'nimbus', name: 'Nimbus', role: 'Soporte', color: '#d9e6f2', accent: '#7ff3ff' },
]

export function getCharacter(id: string): Character {
  return CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0]
}

/** Avatares: emblema + par de colores. Se dibujan como SVG en el cliente. */
export const AVATARS = [
  'visor',
  'cometa',
  'rayo',
  'orbita',
  'cristal',
  'llama',
  'onda',
  'estrella',
  'escudo',
  'atomo',
  'pixel',
  'luna',
] as const

export type AvatarId = (typeof AVATARS)[number]

export const PLAYER_COLORS = [
  '#00e5ff',
  '#ff3d9a',
  '#b6ff3b',
  '#ffb300',
  '#7c4dff',
  '#ff5a36',
  '#19d38a',
  '#f2f2f2',
]
