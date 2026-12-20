// Texturas generadas en tiempo de ejecución (sin descargas): halos, chispas, humo, etiquetas.

import { CanvasTexture, SRGBColorSpace, type Texture } from 'three'

const cache = new Map<string, Texture>()

function make(key: string, size: number, draw: (ctx: CanvasRenderingContext2D, s: number) => void): Texture {
  const hit = cache.get(key)
  if (hit) return hit
  const c = document.createElement('canvas')
  c.width = c.height = size
  const ctx = c.getContext('2d')!
  draw(ctx, size)
  const tex = new CanvasTexture(c)
  tex.colorSpace = SRGBColorSpace
  cache.set(key, tex)
  return tex
}

/** Halo radial suave (para brillos aditivos). */
export function glowTexture(): Texture {
  return make('glow', 128, (ctx, s) => {
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2)
    g.addColorStop(0, 'rgba(255,255,255,1)')
    g.addColorStop(0.18, 'rgba(255,255,255,0.75)')
    g.addColorStop(0.45, 'rgba(255,255,255,0.22)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, s, s)
  })
}

/** Destello en cruz para impactos. */
export function flareTexture(): Texture {
  return make('flare', 128, (ctx, s) => {
    ctx.translate(s / 2, s / 2)
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, s / 2)
    g.addColorStop(0, 'rgba(255,255,255,1)')
    g.addColorStop(0.25, 'rgba(255,255,255,0.35)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(-s / 2, -s / 2, s, s)
    ctx.globalCompositeOperation = 'lighter'
    for (const rot of [0, Math.PI / 2]) {
      ctx.save()
      ctx.rotate(rot)
      const lg = ctx.createLinearGradient(-s / 2, 0, s / 2, 0)
      lg.addColorStop(0, 'rgba(255,255,255,0)')
      lg.addColorStop(0.5, 'rgba(255,255,255,0.9)')
      lg.addColorStop(1, 'rgba(255,255,255,0)')
      ctx.fillStyle = lg
      ctx.fillRect(-s / 2, -2, s, 4)
      ctx.restore()
    }
  })
}

/** Sombra de contacto (mancha oscura difusa) para apoyar objetos sobre la superficie real. */
export function blobShadowTexture(): Texture {
  return make('blob', 128, (ctx, s) => {
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2)
    g.addColorStop(0, 'rgba(0,0,0,0.75)')
    g.addColorStop(0.5, 'rgba(0,0,0,0.35)')
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, s, s)
  })
}

/** Anillo luminoso para ondas expansivas y señales. */
export function ringTexture(): Texture {
  return make('ring', 256, (ctx, s) => {
    const g = ctx.createRadialGradient(s / 2, s / 2, s * 0.3, s / 2, s / 2, s / 2)
    g.addColorStop(0, 'rgba(255,255,255,0)')
    g.addColorStop(0.7, 'rgba(255,255,255,0.15)')
    g.addColorStop(0.88, 'rgba(255,255,255,1)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, s, s)
  })
}

/** Etiqueta de texto (nombres, puntos flotantes). */
export function labelTexture(text: string, color = '#ffffff', bg = 'rgba(8,10,24,0.72)'): CanvasTexture {
  const c = document.createElement('canvas')
  const ctx = c.getContext('2d')!
  const font = '700 44px "Rubik Variable", system-ui, sans-serif'
  ctx.font = font
  const w = Math.ceil(ctx.measureText(text).width) + 40
  c.width = w
  c.height = 72
  ctx.font = font
  if (bg !== 'transparent') {
    ctx.fillStyle = bg
    const r = 30
    ctx.beginPath()
    ctx.roundRect(2, 2, w - 4, 68, r)
    ctx.fill()
    ctx.strokeStyle = color
    ctx.lineWidth = 3
    ctx.stroke()
  }
  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, w / 2, 38)
  const tex = new CanvasTexture(c)
  tex.colorSpace = SRGBColorSpace
  return tex
}
