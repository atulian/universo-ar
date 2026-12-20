// Modelos procedurales del Laboratorio AR (sin descargas, materiales PBR).
// Escala real: el área típica mide 0,9 × 0,6 m; los objetos miden entre 5 y 16 cm.

import {
  BufferGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  RepeatWrapping,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  TorusGeometry,
  type Object3D,
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { setAdditive } from '../../engine/fx/blending'
import { blobShadowTexture, glowTexture, labelTexture } from '../../engine/fx/textures'
import { stripMesh } from '../../engine/fx/strips'

export interface Animated {
  root: Object3D
  update(t: number, dt: number): void
  /** Reacción breve (impacto, pulso). */
  react?(): void
}

function shadowed<T extends Object3D>(o: T): T {
  o.traverse((c) => {
    const m = c as Mesh
    if (m.isMesh) {
      m.castShadow = true
      m.receiveShadow = true
    }
  })
  return o
}

export function glowSprite(color: string, size: number, opacity = 0.9): Sprite {
  const m = setAdditive(new SpriteMaterial({ map: glowTexture(), color: new Color(color), opacity }))
  const s = new Sprite(m)
  s.scale.setScalar(size)
  s.renderOrder = 25
  return s
}

/** Sombra de contacto: oscurece la superficie real justo debajo del objeto. */
export function blobShadow(radius: number, opacity = 0.55): Mesh {
  const m = new Mesh(
    new CircleGeometryLite(),
    new MeshBasicMaterial({ map: blobShadowTexture(), transparent: true, opacity, depthWrite: false }),
  )
  m.rotation.x = -Math.PI / 2
  m.position.y = 0.0008
  m.scale.setScalar(radius * 2)
  m.renderOrder = 1
  return m
}

class CircleGeometryLite extends BufferGeometry {
  constructor() {
    super()
    this.setAttribute('position', new Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3))
    this.setAttribute('uv', new Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2))
    this.setIndex([0, 1, 2, 0, 2, 3])
  }
}

function canvasTex(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): CanvasTexture {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d')!)
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  t.anisotropy = 4
  return t
}

// ───────────── Plataforma central ─────────────

export function platform(): Animated {
  const g = new Group()
  const hexTex = canvasTex(512, 512, (ctx) => {
    ctx.fillStyle = '#121633'
    ctx.fillRect(0, 0, 512, 512)
    const r = 26
    const h = Math.sqrt(3) * r
    ctx.lineWidth = 3
    for (let row = -1; row < 14; row++) {
      for (let col = -1; col < 14; col++) {
        const x = col * r * 1.5
        const y = row * h + (col % 2 ? h / 2 : 0)
        ctx.beginPath()
        for (let k = 0; k < 6; k++) {
          const a = (Math.PI / 3) * k
          ctx.lineTo(x + r * Math.cos(a), y + r * Math.sin(a))
        }
        ctx.closePath()
        ctx.strokeStyle = (row * 7 + col * 3) % 11 === 0 ? '#3df2ff' : '#26306a'
        ctx.stroke()
      }
    }
  })
  hexTex.wrapS = hexTex.wrapT = RepeatWrapping
  const top = new Mesh(
    new CylinderGeometry(0.11, 0.118, 0.012, 6),
    [
      new MeshStandardMaterial({ color: '#1b2048', metalness: 0.8, roughness: 0.35 }),
      new MeshStandardMaterial({
        map: hexTex,
        emissiveMap: hexTex,
        emissive: new Color('#7ff6ff'),
        emissiveIntensity: 0.55,
        metalness: 0.4,
        roughness: 0.45,
      }),
      new MeshStandardMaterial({ color: '#0f1230', metalness: 0.6, roughness: 0.5 }),
    ],
  )
  top.position.y = 0.006
  // Borde luminoso.
  const ringMat = new MeshStandardMaterial({ color: '#0a0f2a', emissive: new Color('#3df2ff'), emissiveIntensity: 2.2 })
  const ring = new Mesh(new TorusGeometry(0.114, 0.0016, 6, 6), ringMat)
  ring.rotation.x = Math.PI / 2
  ring.rotation.z = Math.PI / 6
  ring.position.y = 0.0122
  // Patas de anclaje.
  const legMat = new MeshStandardMaterial({ color: '#2a3060', metalness: 0.9, roughness: 0.3 })
  for (let k = 0; k < 6; k++) {
    const a = (Math.PI / 3) * k + Math.PI / 6
    const leg = new Mesh(new RoundedBoxGeometry(0.03, 0.01, 0.014, 2, 0.003), legMat)
    leg.position.set(Math.cos(a) * 0.12, 0.005, Math.sin(a) * 0.12)
    leg.rotation.y = -a
    g.add(leg)
  }
  g.add(shadowed(top), ring, blobShadow(0.16, 0.4))
  return {
    root: g,
    update: (t) => {
      ringMat.emissiveIntensity = 1.8 + Math.sin(t * 2.2) * 0.5
      hexTex.offset.set(t * 0.01, t * 0.006)
    },
  }
}

// ───────────── Núcleo de energía ─────────────

export function core(): Animated {
  const g = new Group()
  const pedestal = new Mesh(
    new CylinderGeometry(0.02, 0.028, 0.02, 24),
    new MeshStandardMaterial({ color: '#2b2f5a', metalness: 0.9, roughness: 0.25 }),
  )
  pedestal.position.y = 0.01
  const crystalMat = new MeshPhysicalMaterial({
    color: '#6ff8ff',
    emissive: new Color('#21d4ff'),
    emissiveIntensity: 0.9,
    metalness: 0.1,
    roughness: 0.08,
    clearcoat: 1,
    iridescence: 0.6,
    flatShading: true,
  })
  const crystal = new Mesh(new OctahedronGeometry(0.022, 0), crystalMat)
  crystal.scale.set(1, 1.6, 1)
  const inner = new Mesh(new IcosahedronGeometry(0.008, 0), new MeshBasicMaterial({ color: '#ffffff' }))
  const ringMat = new MeshStandardMaterial({ color: '#ffcf5c', metalness: 1, roughness: 0.2, emissive: new Color('#6b4a00') })
  const r1 = new Mesh(new TorusGeometry(0.036, 0.0018, 8, 48), ringMat)
  const r2 = new Mesh(new TorusGeometry(0.03, 0.0014, 8, 48), ringMat)
  const glow = glowSprite('#3df2ff', 0.13, 0.85)
  const floatG = new Group()
  floatG.add(crystal, inner, r1, r2, glow)
  floatG.position.y = 0.065
  g.add(shadowed(pedestal), floatG, blobShadow(0.04))
  shadowed(crystal)
  let pulse = 0
  return {
    root: g,
    react: () => {
      pulse = 1
    },
    update: (t, dt) => {
      floatG.position.y = 0.065 + Math.sin(t * 1.7) * 0.006
      crystal.rotation.y = t * 0.9
      r1.rotation.set(Math.PI / 2 + Math.sin(t * 0.8) * 0.5, t * 1.3, 0)
      r2.rotation.set(Math.cos(t * 0.6) * 0.7, 0, t * -1.6)
      pulse = Math.max(0, pulse - dt * 2.5)
      crystalMat.emissiveIntensity = 0.8 + Math.sin(t * 3) * 0.15 + pulse * 2
      glow.scale.setScalar(0.12 + pulse * 0.1 + Math.sin(t * 3) * 0.005)
    },
  }
}

// ───────────── Caja de suministros ─────────────

export function crate(): Animated {
  const tex = canvasTex(256, 256, (ctx) => {
    ctx.fillStyle = '#3a4152'
    ctx.fillRect(0, 0, 256, 256)
    // Paneles y franjas de peligro.
    ctx.fillStyle = '#4a5368'
    ctx.fillRect(24, 24, 208, 208)
    ctx.save()
    ctx.beginPath()
    ctx.rect(24, 168, 208, 40)
    ctx.clip()
    for (let x = -40; x < 260; x += 28) {
      ctx.fillStyle = '#ffc21a'
      ctx.beginPath()
      ctx.moveTo(x, 208)
      ctx.lineTo(x + 14, 208)
      ctx.lineTo(x + 54, 168)
      ctx.lineTo(x + 40, 168)
      ctx.fill()
    }
    ctx.restore()
    ctx.fillStyle = '#20242f'
    for (const [x, y] of [
      [14, 14],
      [242, 14],
      [14, 242],
      [242, 242],
    ]) {
      ctx.beginPath()
      ctx.arc(x, y, 6, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.fillStyle = '#c9d3ff'
    ctx.font = '700 40px "Unbounded Variable", sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText('UAR', 128, 120)
  })
  const mat = new MeshStandardMaterial({ map: tex, metalness: 0.55, roughness: 0.45 })
  const box = new Mesh(new RoundedBoxGeometry(0.055, 0.055, 0.055, 3, 0.005), mat)
  box.position.y = 0.0275
  const light = new Mesh(
    new RoundedBoxGeometry(0.03, 0.004, 0.004, 1, 0.0015),
    new MeshStandardMaterial({ color: '#111', emissive: new Color('#6bff9e'), emissiveIntensity: 2 }),
  )
  light.position.set(0, 0.0552, 0.012)
  const g = new Group()
  g.add(shadowed(box), light, blobShadow(0.05))
  return { root: g, update: () => undefined }
}

// ───────────── Faro con haz giratorio ─────────────

export function tower(): Animated {
  const g = new Group()
  const white = new MeshStandardMaterial({ color: '#eef0ff', roughness: 0.4, metalness: 0.1 })
  const red = new MeshStandardMaterial({ color: '#ff3d5a', roughness: 0.4, metalness: 0.1 })
  const metal = new MeshStandardMaterial({ color: '#23284c', roughness: 0.3, metalness: 0.9 })
  const base = new Mesh(new CylinderGeometry(0.03, 0.034, 0.012, 20), metal)
  base.position.y = 0.006
  g.add(base)
  const segs = 4
  for (let i = 0; i < segs; i++) {
    const h = 0.026
    const r0 = 0.022 - i * 0.0025
    const r1 = r0 - 0.0025
    const s = new Mesh(new CylinderGeometry(r1, r0, h, 20), i % 2 ? red : white)
    s.position.y = 0.012 + h * i + h / 2
    g.add(s)
  }
  const top = 0.012 + 0.026 * segs
  const deck = new Mesh(new CylinderGeometry(0.017, 0.017, 0.004, 20), metal)
  deck.position.y = top + 0.002
  const lampMat = new MeshStandardMaterial({ color: '#fff7d6', emissive: new Color('#ffd86b'), emissiveIntensity: 3 })
  const lamp = new Mesh(new SphereGeometry(0.008, 16, 12), lampMat)
  lamp.position.y = top + 0.014
  const cap = new Mesh(new ConeGeometry(0.014, 0.014, 20), red)
  cap.position.y = top + 0.03
  const beamMat = setAdditive(
    new MeshBasicMaterial({ color: '#ffe08a', opacity: 0.35, side: DoubleSide }),
  )
  const beam = new Mesh(new ConeGeometry(0.03, 0.22, 24, 1, true), beamMat)
  beam.rotation.z = Math.PI / 2
  beam.position.x = 0.11
  const beamPivot = new Group()
  beamPivot.position.y = top + 0.014
  beamPivot.add(beam)
  const glow = glowSprite('#ffd86b', 0.07)
  glow.position.y = top + 0.014
  g.add(deck, lamp, cap, beamPivot, glow, blobShadow(0.045))
  shadowed(g)
  beam.castShadow = false
  return {
    root: g,
    update: (t) => {
      beamPivot.rotation.y = t * 1.4
      glow.material.opacity = 0.7 + Math.sin(t * 6) * 0.2
    },
  }
}

// ───────────── Antena con parábola ─────────────

export function beacon(): Animated {
  const g = new Group()
  const metal = new MeshStandardMaterial({ color: '#b9c2e8', roughness: 0.25, metalness: 0.95 })
  const dark = new MeshStandardMaterial({ color: '#262b52', roughness: 0.4, metalness: 0.8 })
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2
    const leg = new Mesh(new CylinderGeometry(0.0015, 0.0015, 0.06, 6), dark)
    leg.position.set(Math.cos(a) * 0.012, 0.028, Math.sin(a) * 0.012)
    leg.rotation.set(Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35)
    g.add(leg)
  }
  const mast = new Mesh(new CylinderGeometry(0.0025, 0.003, 0.07, 8), metal)
  mast.position.y = 0.035
  const head = new Group()
  head.position.y = 0.07
  const dish = new Mesh(
    new SphereGeometry(0.028, 24, 8, 0, Math.PI * 2, 0, Math.PI / 3.2),
    new MeshStandardMaterial({ color: '#eef0ff', roughness: 0.3, metalness: 0.5, side: DoubleSide }),
  )
  dish.rotation.x = Math.PI
  dish.position.y = 0.026
  const tip = new Mesh(new CylinderGeometry(0.001, 0.001, 0.022, 6), metal)
  tip.position.y = 0.012
  const blinkMat = new MeshStandardMaterial({ color: '#300', emissive: new Color('#ff2d55'), emissiveIntensity: 3 })
  const blink = new Mesh(new SphereGeometry(0.0035, 10, 8), blinkMat)
  blink.position.y = 0.024
  const glow = glowSprite('#ff2d55', 0.035)
  glow.position.y = 0.024
  head.add(dish, tip, blink, glow)
  head.rotation.x = -0.5
  const pivot = new Group()
  pivot.add(head)
  g.add(mast, pivot, blobShadow(0.035))
  shadowed(g)
  return {
    root: g,
    update: (t) => {
      pivot.rotation.y = t * 0.6
      const on = Math.sin(t * 5) > 0.3
      blinkMat.emissiveIntensity = on ? 3.5 : 0.2
      glow.material.opacity = on ? 0.95 : 0.05
    },
  }
}

// ───────────── Orbe de energía ─────────────

export function orb(gold: boolean): Animated {
  const color = gold ? '#ffcf3d' : '#43f0ff'
  const g = new Group()
  const mat = new MeshPhysicalMaterial({
    color,
    emissive: new Color(color),
    emissiveIntensity: 1.4,
    roughness: 0.1,
    metalness: 0.2,
    clearcoat: 1,
    transparent: true,
  })
  const sphere = new Mesh(new SphereGeometry(gold ? 0.018 : 0.022, 24, 16), mat)
  const shell = new Mesh(
    new IcosahedronGeometry(gold ? 0.026 : 0.03, 1),
    setAdditive(new MeshBasicMaterial({ color, wireframe: true, opacity: 0.35 })),
  )
  const glow = glowSprite(color, gold ? 0.1 : 0.11, 0.9)
  g.add(sphere, shell, glow)
  const phase = Math.random() * 10
  return {
    root: g,
    update: (t) => {
      shell.rotation.set(t * 0.7 + phase, t * 1.1, 0)
      glow.scale.setScalar((gold ? 0.1 : 0.11) * (1 + Math.sin(t * 4 + phase) * 0.12))
    },
  }
}

// ───────────── Teléfono de otro jugador ("fantasma de cámara") ─────────────

export function phoneGhost(name: string, color: string): Animated {
  const g = new Group()
  const body = new Mesh(
    new RoundedBoxGeometry(0.072, 0.15, 0.009, 3, 0.006),
    new MeshStandardMaterial({ color: '#15182e', metalness: 0.6, roughness: 0.35, transparent: true, opacity: 0.9 }),
  )
  const screenMat = new MeshBasicMaterial({ color, transparent: true, opacity: 0.55 })
  const screen = new Mesh(new RoundedBoxGeometry(0.064, 0.138, 0.002, 2, 0.004), screenMat)
  screen.position.z = 0.0048
  // Contorno luminoso para que se vea bien sobre el teléfono real.
  const edges = new LineSegments(
    edgeRect(0.076, 0.154),
    setAdditive(new LineBasicMaterial({ color, opacity: 0.95 })),
  )
  // Cono de visión: hacia dónde mira la cámara del jugador (−Z de la cámara).
  const frustum = new LineSegments(frustumGeo(0.18), setAdditive(new LineBasicMaterial({ color, opacity: 0.35 })))
  const tex = labelTexture(name, color)
  const label = new Sprite(new SpriteMaterial({ map: tex, transparent: true, depthTest: false }))
  const aspect = tex.image.width / tex.image.height
  label.scale.set(0.028 * aspect, 0.028, 1)
  label.position.y = 0.11
  label.renderOrder = 40
  g.add(body, screen, edges, frustum, label)
  return {
    root: g,
    update: (t) => {
      screenMat.opacity = 0.45 + Math.sin(t * 3) * 0.1
    },
  }
}

function edgeRect(w: number, h: number): BufferGeometry {
  const x = w / 2
  const y = h / 2
  const geo = new BufferGeometry()
  geo.setAttribute(
    'position',
    new Float32BufferAttribute([-x, -y, 0, x, -y, 0, x, -y, 0, x, y, 0, x, y, 0, -x, y, 0, -x, y, 0, -x, -y, 0], 3),
  )
  return geo
}

function frustumGeo(len: number): BufferGeometry {
  const w = len * 0.45
  const h = len * 0.8
  const pts = [
    [-w, -h, -len],
    [w, -h, -len],
    [w, h, -len],
    [-w, h, -len],
  ]
  const arr: number[] = []
  for (const p of pts) arr.push(0, 0, 0, p[0], p[1], p[2])
  for (let i = 0; i < 4; i++) arr.push(...pts[i], ...pts[(i + 1) % 4])
  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(arr, 3))
  return geo
}

// ───────────── Límites del área ─────────────

export function areaBounds(w: number, d: number, color = '#ffd23f'): Animated {
  const g = new Group()
  const x = w / 2
  const z = d / 2
  const L = Math.min(0.08, Math.min(w, d) * 0.15)
  const corner: number[] = []
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]) {
    const cx = sx * x
    const cz = sz * z
    corner.push(cx, cz, cx - sx * L, cz, cx, cz, cx, cz - sz * L)
  }
  const corners = stripMesh(corner, 0.005, 'xz', color, 0.95, 0.0015, false)
  // Borde punteado tenue.
  const dash: number[] = []
  const step = 0.03
  const edge = (ax: number, az: number, bx: number, bz: number) => {
    const len = Math.hypot(bx - ax, bz - az)
    for (let s = L + step; s < len - L - step / 2; s += step * 2) {
      const t0 = s / len
      const t1 = Math.min(1, (s + step) / len)
      dash.push(ax + (bx - ax) * t0, az + (bz - az) * t0, ax + (bx - ax) * t1, az + (bz - az) * t1)
    }
  }
  edge(-x, -z, x, -z)
  edge(x, -z, x, z)
  edge(x, z, -x, z)
  edge(-x, z, -x, -z)
  const dashes = stripMesh(dash, 0.0025, 'xz', color, 0.45, 0.0012, false)
  const mat = corners.material as MeshBasicMaterial
  g.add(corners, dashes)
  return {
    root: g,
    update: (t) => {
      mat.opacity = 0.75 + Math.sin(t * 2) * 0.2
    },
  }
}

/** Anillo de selección bajo un objeto sostenido. */
export function holdRing(color: string): Mesh {
  const m = new Mesh(
    new TorusGeometry(0.05, 0.002, 6, 48),
    setAdditive(new MeshBasicMaterial({ color, opacity: 0.9 })),
  )
  m.rotation.x = Math.PI / 2
  m.position.y = 0.003
  return m
}
