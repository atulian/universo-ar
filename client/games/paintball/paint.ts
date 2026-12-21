// Pintura en 2D: manchas con brillo y chorreado, pegadas al cuerpo y recortadas a la silueta,
// más las gotas que saltan al impactar.

import { PART, type Splat } from '../../../shared/paintball'
import { bodyPath, partPoint, type BodyFrames } from './body'

const SPRITE = 192
const VARIANTS = 7
const sprites = new Map<string, HTMLCanvasElement>()

function rng(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16)
  const f = (c: number) => Math.round(k < 0 ? c * (1 + k) : c + (255 - c) * k)
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`
}

/** Mancha: salpicadura irregular con lóbulos, gotas sueltas, chorreado, volumen y brillo. */
export function splatSprite(color: string, seed: number): HTMLCanvasElement {
  const variant = seed % VARIANTS
  const key = `${color}:${variant}`
  const have = sprites.get(key)
  if (have) return have
  const c = document.createElement('canvas')
  c.width = c.height = SPRITE
  const g = c.getContext('2d')!
  const r = rng(variant + 11)
  const C = SPRITE / 2
  const R = SPRITE * 0.25
  const shape = new Path2D()
  const N = 72
  const lobes = Array.from({ length: 9 }, (_, i) => ({ a: (i / 9) * Math.PI * 2 + (r() - 0.5) * 0.5, h: 0.12 + r() * 0.55, w: 5 + r() * 9 }))
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2
    let k = 0.86
    for (const l of lobes) k += l.h * Math.pow(Math.max(0, Math.cos(a - l.a)), l.w * 3)
    k += Math.sin(a * 7 + variant) * 0.025
    const x = C + Math.cos(a) * R * k
    const y = C + Math.sin(a) * R * k
    if (i) shape.lineTo(x, y)
    else shape.moveTo(x, y)
  }
  shape.closePath()
  const dot = (x: number, y: number, rad: number) => {
    const d = new Path2D()
    d.arc(x, y, rad, 0, Math.PI * 2)
    shape.addPath(d)
  }
  for (let i = 0; i < 13; i++) {
    const a = r() * Math.PI * 2
    const d = R * (1.25 + r() * 0.65)
    dot(C + Math.cos(a) * d, C + Math.sin(a) * d, 1.5 + r() * r() * 8)
  }
  for (let i = 0; i < 3; i++) {
    const x = C + (r() - 0.5) * R * 1.2
    const len = R * (0.65 + r() * 0.85)
    const w = 2.5 + r() * 3
    const d = new Path2D()
    d.roundRect(x - w, C + R * 0.3, w * 2, len, w)
    shape.addPath(d)
    dot(x, C + R * 0.3 + len - w * 0.4, w * 1.5)
  }
  // Borde más oscuro (la pintura tiene espesor) y cuerpo con luz de arriba.
  g.save()
  g.shadowColor = 'rgba(0,0,0,0.45)'
  g.shadowBlur = 5
  g.shadowOffsetY = 2
  g.fillStyle = shade(color, -0.35)
  g.fill(shape)
  g.restore()
  g.save()
  g.clip(shape)
  const grad = g.createRadialGradient(C - R * 0.35, C - R * 0.45, R * 0.1, C, C, R * 1.9)
  grad.addColorStop(0, shade(color, 0.28))
  grad.addColorStop(0.45, color)
  grad.addColorStop(1, shade(color, -0.22))
  g.fillStyle = grad
  g.translate(0, -1.6)
  g.fill(shape)
  g.translate(0, 1.6)
  // Reflejos húmedos.
  g.fillStyle = 'rgba(255,255,255,0.75)'
  g.beginPath()
  g.ellipse(C - R * 0.36, C - R * 0.42, R * 0.24, R * 0.1, -0.7, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = 'rgba(255,255,255,0.4)'
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI * (0.3 + r() * 0.7)
    g.beginPath()
    g.ellipse(C + Math.cos(a) * R * 0.75, C + Math.sin(a) * R * 0.72, 3 + r() * 5, 2, a + Math.PI / 2, 0, Math.PI * 2)
    g.fill()
  }
  g.restore()
  sprites.set(key, c)
  return c
}

/** El dibujo de la mancha ocupa más que su núcleo (gotas y chorreado). */
const SPRITE_SCALE = 0.5 / 0.25

export interface PlacedSplat extends Splat {
  /** Momento en que apareció (para el "plop"). */
  t: number
}

export function drawSplats(g: CanvasRenderingContext2D, f: BodyFrames, list: PlacedSplat[], colors: string[], now: number, path = bodyPath(f)): void {
  if (!list.length) return
  // De perfil se ve un poco de cada lado: la pintura aparece y desaparece de a poco.
  const front = Math.max(0, Math.min(1, (f.facing + 0.12) / 0.24))
  g.save()
  g.clip(path)
  for (const s of list) {
    const p = f.parts[s.part]
    if (!p?.ok) continue
    const alpha = s.part === PART.torso || s.part === PART.head ? (s.side === 0 ? front : 1 - front) : s.side === f.side ? 1 : 0
    if (alpha < 0.02) continue
    const [x, y] = partPoint(p, s.u, s.v)
    const age = now - s.t
    const pop = age < 160 ? 0.55 + 0.6 * Math.sin((Math.min(1, age / 160) * Math.PI) / 1.6) : 1
    const r = s.size * f.unit * SPRITE_SCALE * pop
    const ang = Math.atan2(p.by, p.bx) - Math.PI / 2
    // Al girar el torso la mancha se angosta con él.
    const squeeze = s.part === PART.torso ? Math.min(1, Math.max(0.45, p.half / (f.unit * 0.37))) : 1
    g.globalAlpha = alpha * 0.96
    g.translate(x, y)
    g.rotate(ang)
    g.scale(squeeze, 1)
    g.drawImage(splatSprite(colors[s.by] ?? '#ff2d87', s.seed), -r, -r, r * 2, r * 2)
    g.setTransform(baseScale(g), 0, 0, baseScale(g), 0, 0)
  }
  g.restore()
}

const scaleOf = new WeakMap<CanvasRenderingContext2D, number>()
/** Densidad de píxeles del lienzo (se fija al redimensionar). */
export function setBaseScale(g: CanvasRenderingContext2D, k: number): void {
  scaleOf.set(g, k)
  g.setTransform(k, 0, 0, k, 0, 0)
}
function baseScale(g: CanvasRenderingContext2D): number {
  return scaleOf.get(g) ?? 1
}

// ───────────── Gotas ─────────────

interface Drop {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  life: number
  max: number
  color: string
}

export class Droplets {
  private list: Drop[] = []

  burst(x: number, y: number, color: string, n: number, power: number, size: number): void {
    for (let i = 0; i < n && this.list.length < 220; i++) {
      const a = Math.random() * Math.PI * 2
      const v = power * (0.25 + Math.random() * 0.9)
      const max = 0.35 + Math.random() * 0.4
      this.list.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - power * 0.35, r: size * (0.35 + Math.random()), life: max, max, color })
    }
  }

  draw(g: CanvasRenderingContext2D, dt: number): void {
    const keep: Drop[] = []
    for (const d of this.list) {
      d.life -= dt
      if (d.life <= 0) continue
      d.vy += 1500 * dt
      d.vx *= 1 - 1.6 * dt
      d.x += d.vx * dt
      d.y += d.vy * dt
      const k = Math.min(1, (d.life / d.max) * 2)
      const speed = Math.hypot(d.vx, d.vy)
      g.fillStyle = d.color
      g.beginPath()
      g.ellipse(d.x, d.y, d.r * k * (1 + Math.min(1.6, speed / 500)), d.r * k, Math.atan2(d.vy, d.vx), 0, Math.PI * 2)
      g.fill()
      keep.push(d)
    }
    this.list = keep
  }
}

/** Pintura sobre la propia pantalla cuando te dan: cae y se borra, sin tapar la mira. */
export class ScreenPaint {
  private list: { x: number; y: number; r: number; t: number; color: string; seed: number }[] = []

  add(w: number, h: number, color: string, n: number, now: number): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2
      this.list.push({
        x: w / 2 + Math.cos(a) * w * (0.42 + Math.random() * 0.1),
        y: h / 2 + Math.sin(a) * h * (0.32 + Math.random() * 0.14),
        r: Math.min(w, h) * (0.09 + Math.random() * 0.1),
        t: now,
        color,
        seed: Math.floor(Math.random() * 1000),
      })
    }
    if (this.list.length > 7) this.list.splice(0, this.list.length - 7)
  }

  draw(g: CanvasRenderingContext2D, now: number): void {
    this.list = this.list.filter((s) => now - s.t < 1700)
    for (const s of this.list) {
      const age = (now - s.t) / 1700
      const pop = Math.min(1, (now - s.t) / 90)
      const r = s.r * (0.6 + 0.4 * pop) * 2
      g.globalAlpha = 0.9 * Math.min(1, (1 - age) * 2.2)
      g.drawImage(splatSprite(s.color, s.seed), s.x - r, s.y - r + age * 60, r * 2, r * 2 * (1 + age * 0.25))
    }
    g.globalAlpha = 1
  }
}
