// Imágenes de cada juego: capturas del juego de verdad (sin la interfaz encima).

import type { ReactElement } from 'react'
import climb from '../assets/shots/wall-climbers.webp?inline'
import lab from '../assets/shots/lab.webp?inline'
import paintball from '../assets/shots/paintball.webp?inline'
import zombies from '../assets/shots/zombie-table-defense.webp?inline'

const SHOTS: Record<string, string> = { 'wall-climbers': climb, lab, paintball, 'zombie-table-defense': zombies }

export function GameArt({ id }: { id: string }): ReactElement {
  return <img className="shot" src={SHOTS[id] ?? lab} alt="" draggable={false} />
}
