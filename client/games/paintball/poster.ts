// Afiche del resultado para compartir. Se dibuja con los muñecos: no usa ninguna foto.

import type { Splat } from '../../../shared/paintball'
import { drawDoll } from './Doll'
import { splatSprite } from './paint'

export interface PosterPerson {
  name: string
  color: string
  score: number
  pct: number
  splats: Splat[]
}

const W = 1080
const H = 1350

export async function makePoster(title: string, unit: string, people: PosterPerson[], colors: string[]): Promise<Blob> {
  await document.fonts?.ready
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')!
  const bg = g.createLinearGradient(0, 0, W, H)
  bg.addColorStop(0, '#3a2580')
  bg.addColorStop(1, '#170d33')
  g.fillStyle = bg
  g.fillRect(0, 0, W, H)
  const [a, b] = people
  const blot = (x: number, y: number, r: number, color: string, seed: number, alpha = 1) => {
    g.globalAlpha = alpha
    g.drawImage(splatSprite(color, seed), x - r, y - r, r * 2, r * 2)
    g.globalAlpha = 1
  }
  blot(60, 330, 330, a.color, 2)
  blot(1030, 420, 350, b.color, 4)
  blot(130, 1190, 250, b.color, 5, 0.9)
  blot(980, 1160, 270, a.color, 1, 0.9)
  g.textAlign = 'center'
  g.fillStyle = '#fff'
  const fit = (text: string, size: number, max: number, font: string, weight: number) => {
    let s = size
    do g.font = `${weight} ${s}px "${font}", system-ui, sans-serif`
    while (g.measureText(text).width > max && (s -= 4) > 20)
  }
  fit(title, 104, W - 120, 'Unbounded Variable', 800)
  g.shadowColor = 'rgba(12,8,36,0.7)'
  g.shadowBlur = 26
  g.fillText(title, W / 2, 175)
  people.forEach((p, i) => {
    const x = i ? 575 : 65
    // Tarjeta oscura: el muñeco se despega de las manchas del fondo.
    g.shadowBlur = 0
    g.fillStyle = 'rgba(16,14,48,0.82)'
    g.beginPath()
    g.roundRect(x, 260, 440, 860, 48)
    g.fill()
    const d = document.createElement('canvas')
    d.width = 372
    d.height = 600
    drawDoll(d.getContext('2d')!, 1, 372, 600, p.splats, colors, 0, p.color)
    g.drawImage(d, x + 34, 285)
    g.fillStyle = '#fff'
    fit(p.name, 54, 390, 'Rubik Variable', 700)
    g.fillText(p.name, x + 220, 950)
    g.fillStyle = p.color
    fit(String(p.score), 84, 390, 'Unbounded Variable', 800)
    g.fillText(String(p.score), x + 220, 1040)
    g.fillStyle = '#c9cfee'
    g.font = '500 32px "Rubik Variable", system-ui, sans-serif'
    g.fillText(`${unit}, ${p.pct}% con pintura`, x + 220, 1090)
  })
  g.fillStyle = '#fff'
  g.shadowBlur = 20
  g.font = '700 40px "Rubik Variable", system-ui, sans-serif'
  g.fillText('Paintball en casa, en Universo AR', W / 2, 1255)
  return new Promise((ok, no) => c.toBlob((x) => (x ? ok(x) : no(new Error('sin imagen'))), 'image/png'))
}

/** Abre el menú de compartir del teléfono; si no existe, descarga la imagen. */
export async function sharePoster(blob: Blob): Promise<'shared' | 'saved' | 'cancelled'> {
  const file = new File([blob], 'paintball.png', { type: 'image/png' })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Paintball en casa' })
      return 'shared'
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled'
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'paintball.png'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
  return 'saved'
}
