// Muñeco con las manchas: muestra dónde te pintaron. Lleva casco y traje de paintball.

import { useEffect, useRef, type ReactElement } from 'react'
import type { Splat } from '../../../shared/paintball'
import { bodyFrames, bodyPath, dollBody, partPoint } from './body'
import { drawSplats, setBaseScale } from './paint'

/** Dibuja el muñeco en el origen, de `w` × `h`. `k` es la densidad de píxeles del lienzo. */
export function drawDoll(g: CanvasRenderingContext2D, k: number, w: number, h: number, splats: Splat[], colors: string[], side: 0 | 1, team: string): void {
  setBaseScale(g, k)
  const f = bodyFrames(dollBody(w, h, side))
  if (!f) return
  const path = bodyPath(f)
  const u = f.unit
  g.save()
  g.lineJoin = 'round'
  g.lineWidth = u * 0.09
  g.strokeStyle = '#171938'
  g.stroke(path)
  const suit = g.createLinearGradient(0, 0, w, h)
  suit.addColorStop(0, '#f4f6ff')
  suit.addColorStop(1, '#bcc4ec')
  g.fillStyle = suit
  g.fill(path)
  g.clip(path)
  // Botas, guantes y cinturón oscuros.
  g.fillStyle = '#34386b'
  for (const [part, v] of [
    [8, 0.8],
    [9, 0.8],
    [4, 0.82],
    [5, 0.82],
  ]) {
    const [x, y] = partPoint(f.parts[part], 0, v)
    const [x1, y1] = partPoint(f.parts[part], 0, 1.4)
    g.lineWidth = u * 0.34
    g.strokeStyle = '#34386b'
    g.beginPath()
    g.moveTo(x, y)
    g.lineTo(x1, y1)
    g.stroke()
  }
  const t = f.parts[1]
  g.fillRect(t.ox - u, t.oy + u * 0.92, u * 2, u * 0.1)
  // Hombreras del color de la persona.
  g.fillStyle = team
  g.fillRect(t.ox - u, t.oy - u * 0.14, u * 2, u * 0.13)
  g.restore()
  // Casco: visor de frente, correa de espaldas.
  const hd = f.parts[0]
  g.save()
  g.beginPath()
  g.ellipse(hd.ox, hd.oy, u * 0.205, u * 0.275, 0, 0, Math.PI * 2)
  g.fillStyle = team
  g.fill()
  g.clip()
  g.fillStyle = '#171938'
  if (side === 0) {
    g.beginPath()
    g.roundRect(hd.ox - u * 0.17, hd.oy - u * 0.12, u * 0.34, u * 0.17, u * 0.07)
    g.fill()
    g.fillStyle = 'rgba(160,220,255,0.75)'
    g.beginPath()
    g.roundRect(hd.ox - u * 0.13, hd.oy - u * 0.09, u * 0.13, u * 0.045, u * 0.02)
    g.fill()
    g.fillStyle = '#171938'
    for (const i of [-1, 0, 1]) g.fillRect(hd.ox + i * u * 0.055 - u * 0.012, hd.oy + u * 0.12, u * 0.024, u * 0.08)
  } else g.fillRect(hd.ox - u * 0.3, hd.oy - u * 0.07, u * 0.6, u * 0.07)
  g.restore()
  drawSplats(
    g,
    f,
    splats.map((s) => ({ ...s, t: -1e6 })),
    colors,
    0,
    path,
  )
}

export function Doll({ splats, colors, height, side = 0, label, team = '#7c4dff' }: { splats: Splat[]; colors: string[]; height: number; side?: 0 | 1; label: string; team?: string }): ReactElement {
  const ref = useRef<HTMLCanvasElement>(null)
  const w = Math.round(height * 0.62)
  useEffect(() => {
    const c = ref.current
    const g = c?.getContext('2d')
    if (!c || !g) return
    const k = Math.min(3, window.devicePixelRatio || 1)
    c.width = w * k
    c.height = height * k
    drawDoll(g, k, w, height, splats, colors, side, team)
  }, [splats, colors, w, height, side, team])
  return <canvas ref={ref} className="pb-doll" style={{ width: w, height }} role="img" aria-label={label} />
}
