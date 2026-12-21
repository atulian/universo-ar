// Registro de simulaciones de juego. Un juego nuevo se agrega acá.

import { labGame } from './lab'
import { paintballGame } from './paintball'
import { zombieGame } from './zombies'
import type { ServerGameFactory } from './types'

const FACTORIES: ServerGameFactory[] = [labGame, zombieGame, paintballGame]

export function getServerGame(id: string): ServerGameFactory | undefined {
  return FACTORIES.find((f) => f.id === id)
}
