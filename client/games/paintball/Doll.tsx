// Muñeco con las manchas: muestra dónde te pintaron.

import { useEffect, useRef, type ReactElement } from 'react'
import type { Splat } from '../../../shared/paintball'
import { bodyFrames, bodyPath, dollBody } from './body'
import { drawSplats, setBaseScale } from './paint'

export function Doll({ splats, colors, height, side = 0, label }: { splats: Splat[]; colors: string[]; height: number; side?: 0 | 1; label: string }): ReactElement {
  const ref = useRef<HTMLCanvasElement>(null)
  const w = Math.round(height * 0.62)
  useEffect(() => {
    const c = ref.current
    const g = c?.getContext('2d')
    if (!c || !g) return
    const k = Math.min(3, window.devicePixelRatio || 1)
    c.width = w * k
    c.height = height * k
    setBaseScale(g, k)
    g.clearRect(0, 0, w, height)
    // El alto se aprovecha entero: el cuerpo es más angosto que el lienzo.
    const f = bodyFrames(dollBody(w, height, side))
    if (!f) return
    const path = bodyPath(f)
    g.fillStyle = '#c9cfee'
    g.fill(path)
    drawSplats(g, f, splats.map((s) => ({ ...s, t: -1e6 })), colors, 0, path)
  }, [splats, colors, w, height, side])
  return <canvas ref={ref} className="pb-doll" style={{ width: w, height }} role="img" aria-label={label} />
}
