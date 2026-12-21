// Registro de juegos del cliente. Para sumar un juego: escena + HUD + entrada en esta lista
// (y su simulación en server/games). El resto de la plataforma no cambia.

import type { ComponentType } from 'react'
import type { RoomState } from '../../shared/types'
import type { ClientGame, GameContext } from './types'
import { LabGame } from './lab/LabGame'
import { LabHud } from './lab/LabHud'
import { PaintballGame } from './paintball/PaintballGame'
import { PaintballHud, PaintballReady, PaintballResults } from './paintball/PaintballHud'
import { ZombieGame } from './zombies/ZombieGame'
import { ZombieHud } from './zombies/ZombieHud'

export interface HudProps {
  game: ClientGame
  room: RoomState
  playerId: string
  phase: 'top' | 'bottom' | 'center'
}

export interface ClientGameDef {
  id: string
  create(ctx: GameContext): ClientGame
  Hud: ComponentType<HudProps>
  /** Preparación propia (juegos sin hoja) y agregado a los resultados. */
  Ready?: ComponentType<{ game: ClientGame; room: RoomState; playerId: string }>
  Results?: ComponentType<{ game: ClientGame; room: RoomState }>
}

const REGISTRY: Record<string, ClientGameDef> = {
  lab: { id: 'lab', create: (ctx) => new LabGame(ctx), Hud: LabHud },
  'zombie-table-defense': { id: 'zombie-table-defense', create: (ctx) => new ZombieGame(ctx), Hud: ZombieHud },
  paintball: { id: 'paintball', create: (ctx) => new PaintballGame(ctx), Hud: PaintballHud, Ready: PaintballReady, Results: PaintballResults },
}

export function getClientGame(id: string): ClientGameDef | null {
  return REGISTRY[id] ?? null
}
