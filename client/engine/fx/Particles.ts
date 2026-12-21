// Sistema de partículas por GPU (Points + shader propio) con piscina fija.
// Dos capas: aditiva (chispas, energía, fuego) y normal (humo, polvo, escombros).

import { setAdditive } from './blending'
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  NormalBlending,
  Points,
  ShaderMaterial,
  Vector3,
  type Blending,
  type Object3D,
} from 'three'

const VERT = /* glsl */ `
attribute float size;
attribute float alpha;
attribute vec3 tint;
varying float vAlpha;
varying vec3 vTint;
uniform float scale;
void main() {
  vAlpha = alpha;
  vTint = tint;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = size * scale / max(0.01, -mv.z);
  gl_Position = projectionMatrix * mv;
}
`

const FRAG = /* glsl */ `
varying float vAlpha;
varying vec3 vTint;
uniform float softness;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  float a = smoothstep(1.0, softness, d) * vAlpha;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vTint * a, a);
}
`

export interface BurstOptions {
  count: number
  color: Color | string
  /** Variación de color hacia blanco (0..1). */
  whiten?: number
  speed: [number, number]
  life: [number, number]
  size: [number, number]
  /** Aceleración (m/s²) en coordenadas del padre. */
  gravity?: Vector3
  drag?: number
  /** Cono de dirección: si se da, las partículas salen alrededor de este vector. */
  dir?: Vector3
  spread?: number
  /** Las partículas crecen (humo) o se achican (chispas) con la edad. */
  grow?: number
  /** Radio de la zona de nacimiento. */
  radius?: number
  /** Opacidad máxima (humo liviano < 1). */
  opacity?: number
}

export class ParticleLayer {
  readonly points: Points
  private pos: Float32Array
  private vel: Float32Array
  private col: Float32Array
  private size: Float32Array
  private baseSize: Float32Array
  private alpha: Float32Array
  private life: Float32Array
  private maxLife: Float32Array
  private grav: Float32Array
  private drag: Float32Array
  private grow: Float32Array
  private peak: Float32Array
  private next = 0
  private alive = 0
  scale = 1

  constructor(
    private capacity: number,
    blending: Blending,
    softness = 0.15,
  ) {
    const geo = new BufferGeometry()
    this.pos = new Float32Array(capacity * 3)
    this.vel = new Float32Array(capacity * 3)
    this.col = new Float32Array(capacity * 3)
    this.size = new Float32Array(capacity)
    this.baseSize = new Float32Array(capacity)
    this.alpha = new Float32Array(capacity)
    this.life = new Float32Array(capacity)
    this.maxLife = new Float32Array(capacity)
    this.grav = new Float32Array(capacity * 3)
    this.drag = new Float32Array(capacity)
    this.grow = new Float32Array(capacity)
    this.peak = new Float32Array(capacity)
    geo.setAttribute('position', new BufferAttribute(this.pos, 3))
    geo.setAttribute('tint', new BufferAttribute(this.col, 3))
    geo.setAttribute('size', new BufferAttribute(this.size, 1))
    geo.setAttribute('alpha', new BufferAttribute(this.alpha, 1))
    const mat = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { scale: { value: 600 }, softness: { value: softness } },
      transparent: true,
      depthWrite: false,
      blending: NormalBlending,
      // El shader entrega color premultiplicado.
      premultipliedAlpha: true,
    })
    if (blending === AdditiveBlending) setAdditive(mat, true)
    this.points = new Points(geo, mat)
    this.points.frustumCulled = false
    this.points.renderOrder = blending === AdditiveBlending ? 20 : 10
  }

  setViewportScale(heightPx: number, fovDeg: number): void {
    // Tamaño en metros → píxeles: h / (2·tan(fov/2)).
    const k = heightPx / (2 * Math.tan((fovDeg * Math.PI) / 360))
    ;(this.points.material as ShaderMaterial).uniforms.scale.value = k
  }

  burst(origin: Vector3, o: BurstOptions): void {
    const n = Math.max(1, Math.round(o.count * this.scale))
    const base = new Color(o.color)
    const tmp = new Color()
    const dir = o.dir?.clone().normalize()
    for (let k = 0; k < n; k++) {
      const i = this.next
      this.next = (this.next + 1) % this.capacity
      if (this.life[i] <= 0) this.alive++
      let vx: number, vy: number, vz: number
      // Dirección aleatoria uniforme en la esfera (o en un cono).
      const u = Math.random() * 2 - 1
      const th = Math.random() * Math.PI * 2
      const r = Math.sqrt(1 - u * u)
      vx = r * Math.cos(th)
      vy = u
      vz = r * Math.sin(th)
      if (dir) {
        const s = o.spread ?? 0.5
        vx = dir.x + vx * s
        vy = dir.y + vy * s
        vz = dir.z + vz * s
        const l = Math.hypot(vx, vy, vz) || 1
        vx /= l
        vy /= l
        vz /= l
      }
      const sp = o.speed[0] + Math.random() * (o.speed[1] - o.speed[0])
      const rad = (o.radius ?? 0) * Math.random()
      this.pos[i * 3] = origin.x + vx * rad
      this.pos[i * 3 + 1] = origin.y + vy * rad
      this.pos[i * 3 + 2] = origin.z + vz * rad
      this.vel[i * 3] = vx * sp
      this.vel[i * 3 + 1] = vy * sp
      this.vel[i * 3 + 2] = vz * sp
      tmp.copy(base).lerp(new Color(1, 1, 1), Math.random() * (o.whiten ?? 0))
      this.col[i * 3] = tmp.r
      this.col[i * 3 + 1] = tmp.g
      this.col[i * 3 + 2] = tmp.b
      const life = o.life[0] + Math.random() * (o.life[1] - o.life[0])
      this.life[i] = life
      this.maxLife[i] = life
      this.baseSize[i] = o.size[0] + Math.random() * (o.size[1] - o.size[0])
      this.grav[i * 3] = o.gravity?.x ?? 0
      this.grav[i * 3 + 1] = o.gravity?.y ?? 0
      this.grav[i * 3 + 2] = o.gravity?.z ?? 0
      this.drag[i] = o.drag ?? 1.5
      this.grow[i] = o.grow ?? -0.6
      this.peak[i] = o.opacity ?? 1
    }
  }

  update(dt: number): void {
    if (this.alive <= 0) return
    let alive = 0
    for (let i = 0; i < this.capacity; i++) {
      if (this.life[i] <= 0) {
        if (this.alpha[i] !== 0) {
          this.alpha[i] = 0
          this.size[i] = 0
        }
        continue
      }
      alive++
      this.life[i] -= dt
      const k = Math.max(0, this.life[i] / this.maxLife[i])
      const damp = Math.exp(-this.drag[i] * dt)
      for (let a = 0; a < 3; a++) {
        const j = i * 3 + a
        this.vel[j] = this.vel[j] * damp + this.grav[j] * dt
        this.pos[j] += this.vel[j] * dt
      }
      const age = 1 - k
      this.size[i] = this.baseSize[i] * Math.max(0.05, 1 + this.grow[i] * age)
      // Aparición rápida y desvanecimiento suave.
      this.alpha[i] = Math.min(1, age * 12) * k * this.peak[i]
    }
    this.alive = alive
    const g = this.points.geometry
    g.attributes.position.needsUpdate = true
    g.attributes.tint.needsUpdate = true
    g.attributes.size.needsUpdate = true
    g.attributes.alpha.needsUpdate = true
  }

  attach(parent: Object3D): void {
    parent.add(this.points)
  }

  dispose(): void {
    this.points.geometry.dispose()
    ;(this.points.material as ShaderMaterial).dispose()
  }
}

export function createLayers(capacity: number): { add: ParticleLayer; smoke: ParticleLayer } {
  return {
    add: new ParticleLayer(Math.round(capacity * 0.7), AdditiveBlending, 0.0),
    smoke: new ParticleLayer(Math.round(capacity * 0.3), NormalBlending, 0.35),
  }
}
