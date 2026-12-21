// Efectos propios de Zombie Table Defense: proyectiles que recorren el escenario, rayos,
// manchas en el piso, minas y mejoras. Todo responde a eventos reales del servidor.

import {
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  Vector3,
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import type { Effects } from '../../engine/fx/Effects'
import { setAdditive } from '../../engine/fx/blending'
import { glowTexture } from '../../engine/fx/textures'
import { GRENADE_GRAVITY, WEAPONS, type ItemKind } from '../../../shared/zombies'

const UP = new Vector3(0, 1, 0)
const tmp = new Vector3()

function glow(color: string, size: number, opacity = 1): Sprite {
  const s = new Sprite(setAdditive(new SpriteMaterial({ map: glowTexture(), color: new Color(color), opacity })))
  s.scale.setScalar(size)
  s.renderOrder = 26
  return s
}

// ───────────── Proyectiles ─────────────

interface Tracer {
  id: number
  w: number
  pos: Vector3
  vel: Vector3
  gravity: boolean
  travelled: number
  /** Punto de impacto informado por el servidor (cuando llega). */
  end: Vector3 | null
  onEnd: (() => void) | null
  body: Mesh | null
  head: Sprite
  age: number
  trailT: number
}

export class Projectiles {
  readonly root = new Group()
  private list = new Map<number, Tracer>()
  private beamGeo = new CylinderGeometry(1, 1, 1, 6, 1, true)
  private ballGeo = new SphereGeometry(1, 10, 8)
  private mats = new Map<string, MeshBasicMaterial>()

  constructor(private fx: Effects) {}

  private mat(color: string, opacity = 1): MeshBasicMaterial {
    const key = `${color}:${opacity}`
    let m = this.mats.get(key)
    if (!m) {
      m = setAdditive(new MeshBasicMaterial({ color: new Color(color), opacity, depthWrite: false }))
      this.mats.set(key, m)
    }
    return m
  }

  spawn(id: number, w: number, o: Vector3, vel: Vector3): void {
    const wd = WEAPONS[w]
    const grenade = wd.id === 'grenade'
    const freeze = wd.id === 'freeze'
    let body: Mesh | null = null
    if (grenade) {
      body = new Mesh(this.ballGeo, new MeshStandardMaterial({ color: '#3e5a2a', roughness: 0.5, metalness: 0.4, emissive: new Color('#1a3a0a') }))
      body.scale.setScalar(0.0042)
      body.castShadow = true
    } else if (freeze) {
      body = new Mesh(this.ballGeo, this.mat('#dffaff', 0.9))
      body.scale.setScalar(0.0045)
    } else {
      body = new Mesh(this.beamGeo, this.mat(wd.color, 0.95))
    }
    body.renderOrder = 25
    const head = glow(grenade ? '#9aff6b' : wd.color, grenade ? 0.02 : freeze ? 0.03 : wd.id === 'shotgun' ? 0.012 : 0.018)
    this.root.add(body, head)
    this.list.set(id, { id, w, pos: o.clone(), vel: vel.clone(), gravity: grenade, travelled: 0, end: null, onEnd: null, body, head, age: 0, trailT: 0 })
  }

  /** El servidor informó dónde terminó: el trazo sigue hasta ese punto y ahí ejecuta `onEnd`. */
  finish(id: number, p: Vector3, onEnd: () => void): boolean {
    const tr = this.list.get(id)
    if (!tr) return false
    tr.end = p.clone()
    tr.onEnd = onEnd
    return true
  }

  update(dt: number): void {
    for (const tr of [...this.list.values()]) {
      tr.age += dt
      const wd = WEAPONS[tr.w]
      if (tr.gravity) tr.vel.y -= GRENADE_GRAVITY * dt
      const step = tr.vel.length() * dt
      let done = false
      if (tr.end) {
        // Avanza hacia el punto de impacto real sin pasarse.
        const toEnd = tmp.subVectors(tr.end, tr.pos)
        const dist = toEnd.length()
        if (dist <= step || tr.age > 1.5) {
          tr.pos.copy(tr.end)
          done = true
        } else if (!tr.gravity) {
          tr.pos.addScaledVector(toEnd.normalize(), step)
        } else tr.pos.addScaledVector(tr.vel, dt)
      } else {
        tr.pos.addScaledVector(tr.vel, dt)
        // Sin noticias del servidor: se apaga al alcance máximo (nunca inventa un impacto).
        if (tr.age > 3 || (!tr.gravity && tr.travelled > wd.range * 1.3) || tr.pos.y < -0.02) done = true
      }
      tr.travelled += step
      tr.head.position.copy(tr.pos)
      if (tr.body) {
        if (tr.gravity || wd.id === 'freeze') {
          tr.body.position.copy(tr.pos)
          tr.body.rotation.x += dt * 14
        } else {
          // Estela: cilindro estirado desde atrás hasta la cabeza.
          const len = Math.min(tr.travelled, Math.max(0.02, tr.vel.length() * 0.028))
          const dir = tmp.copy(tr.vel).normalize()
          tr.body.position.copy(tr.pos).addScaledVector(dir, -len / 2)
          tr.body.quaternion.setFromUnitVectors(UP, dir)
          const thick = wd.id === 'shotgun' ? 0.0009 : wd.id === 'rifle' ? 0.0008 : 0.0012
          tr.body.scale.set(thick, len, thick)
        }
      }
      // Humo detrás de la granada y escarcha detrás del congelante.
      tr.trailT -= dt
      if (tr.trailT <= 0 && (tr.gravity || wd.id === 'freeze')) {
        tr.trailT = 0.025
        if (tr.gravity) this.fx.smoke.burst(tr.pos, { count: 2, color: '#8a8a80', speed: [0, 0.01], life: [0.3, 0.6], size: [0.006, 0.01], grow: 1.5 })
        else this.fx.sparks.burst(tr.pos, { count: 3, color: '#c8f6ff', whiten: 0.6, speed: [0.005, 0.03], life: [0.2, 0.4], size: [0.002, 0.004] })
      }
      if (done) {
        this.remove(tr)
        tr.onEnd?.()
      }
    }
  }

  private remove(tr: Tracer): void {
    this.root.remove(tr.head)
    ;(tr.head.material as SpriteMaterial).dispose()
    if (tr.body) {
      this.root.remove(tr.body)
      if (tr.gravity) (tr.body.material as MeshStandardMaterial).dispose()
    }
    this.list.delete(tr.id)
  }

  clear(): void {
    for (const tr of [...this.list.values()]) this.remove(tr)
  }

  dispose(): void {
    this.clear()
    this.beamGeo.dispose()
    this.ballGeo.dispose()
    for (const m of this.mats.values()) m.dispose()
  }
}

// ───────────── Rayos eléctricos ─────────────

/**
 * Chorro del lanzallamas: un cono que coincide con la zona que el servidor
 * quema (alcance y apertura reales del arma), con fuego animado por shader.
 * Se enciende con cada evento `zflame` y se apaga solo si dejan de llegar.
 */
export class FlameJet {
  readonly root = new Group()
  private mat: ShaderMaterial
  private heat = 0

  constructor(range: number, spread: number) {
    const r = Math.tan(spread / 2) * range + 0.006
    const geo = new CylinderGeometry(r, 0.0035, range, 18, 8, true)
    // Base angosta en la boquilla (origen) y boca ancha hacia +Z.
    geo.translate(0, range / 2, 0)
    geo.rotateX(Math.PI / 2)
    this.mat = new ShaderMaterial({
      uniforms: { time: { value: 0 }, heat: { value: 0 }, len: { value: range } },
      vertexShader: `
        varying float vAlong; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        uniform float len;
        void main() {
          vAlong = position.z / len; vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying float vAlong; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        uniform float time; uniform float heat;
        float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        void main() {
          float t = vAlong;
          vec2 q = vec2(vUv.x * 7.0, t * 5.0 - time * 9.0);
          float f = n(q) * 0.6 + n(q * 2.3 + 4.0) * 0.4;
          float edge = pow(abs(dot(vN, vV)), 0.6);
          float a = heat * edge * smoothstep(1.0, 0.55, t) * smoothstep(0.0, 0.06, t) * (0.35 + f * 0.9);
          vec3 c = mix(vec3(1.0, 0.95, 0.65), vec3(1.0, 0.45, 0.06), smoothstep(0.0, 0.45, t));
          c = mix(c, vec3(0.75, 0.12, 0.02), smoothstep(0.5, 1.0, t + (f - 0.5) * 0.3));
          gl_FragColor = vec4(c * (0.8 + f * 0.6), clamp(a, 0.0, 0.92));
        }`,
      transparent: true,
      depthWrite: false,
      side: 2,
    })
    const mesh = new Mesh(geo, this.mat)
    mesh.renderOrder = 22
    mesh.frustumCulled = false
    this.root.add(mesh)
    this.root.visible = false
  }

  fire(o: Vector3, angle: number): void {
    this.root.position.copy(o)
    this.root.rotation.set(0, angle, 0)
    this.heat = 1
    this.root.visible = true
  }

  update(dt: number, t: number): void {
    if (!this.root.visible) return
    // Llegan eventos cada ~90 ms mientras se mantiene el dedo; si se cortan, se apaga.
    this.heat = Math.max(0, this.heat - dt / 0.16)
    this.mat.uniforms.time.value = t
    this.mat.uniforms.heat.value = Math.min(1, this.heat * 1.6)
    this.root.scale.setScalar(0.92 + Math.sin(t * 37) * 0.04 + this.heat * 0.08)
    if (this.heat <= 0) this.root.visible = false
  }

  dispose(): void {
    this.root.removeFromParent()
    ;(this.root.children[0] as Mesh).geometry.dispose()
    this.mat.dispose()
  }
}

export class Lightning {
  readonly root = new Group()
  private bolts: { mesh: Mesh; pts: Vector3[]; age: number; life: number; color: Color }[] = []
  private mat = setAdditive(new MeshBasicMaterial({ color: new Color('#bfeaff'), depthWrite: false, side: 2 }))

  strike(points: Vector3[], color = '#7fd8ff', life = 0.22): void {
    const geo = new BufferGeometry()
    const mesh = new Mesh(geo, this.mat.clone())
    ;(mesh.material as MeshBasicMaterial).color = new Color(color).lerp(new Color('#ffffff'), 0.4)
    mesh.renderOrder = 27
    mesh.frustumCulled = false
    this.root.add(mesh)
    this.bolts.push({ mesh, pts: points.map((p) => p.clone()), age: 0, life, color: new Color(color) })
    this.rebuild(this.bolts[this.bolts.length - 1])
  }

  /** Línea quebrada con ramas finas, recalculada cada cuadro para que titile. */
  private rebuild(b: { mesh: Mesh; pts: Vector3[] }): void {
    const pos: number[] = []
    const quad = (a: Vector3, c: Vector3, w: number) => {
      const d = tmp.subVectors(c, a)
      const side = new Vector3(-d.z, 0, d.x).normalize().multiplyScalar(w)
      if (side.lengthSq() < 1e-12) side.set(w, 0, 0)
      const up = new Vector3(0, w, 0)
      for (const off of [side, up]) {
        pos.push(a.x - off.x, a.y - off.y, a.z - off.z, a.x + off.x, a.y + off.y, a.z + off.z, c.x + off.x, c.y + off.y, c.z + off.z)
        pos.push(a.x - off.x, a.y - off.y, a.z - off.z, c.x + off.x, c.y + off.y, c.z + off.z, c.x - off.x, c.y - off.y, c.z - off.z)
      }
    }
    for (let i = 0; i < b.pts.length - 1; i++) {
      const a = b.pts[i]
      const c = b.pts[i + 1]
      const len = a.distanceTo(c)
      const n = Math.max(3, Math.round(len / 0.012))
      let prev = a.clone()
      for (let k = 1; k <= n; k++) {
        const p = a.clone().lerp(c, k / n)
        if (k < n) p.add(new Vector3((Math.random() - 0.5) * 0.012, (Math.random() - 0.5) * 0.01, (Math.random() - 0.5) * 0.012))
        quad(prev, p, 0.0013)
        // Rama corta ocasional.
        if (k < n && Math.random() < 0.25) {
          const br = p.clone().add(new Vector3((Math.random() - 0.5) * 0.02, Math.random() * 0.01, (Math.random() - 0.5) * 0.02))
          quad(p, br, 0.0005)
        }
        prev = p
      }
    }
    const g = b.mesh.geometry as BufferGeometry
    g.setAttribute('position', new Float32BufferAttribute(pos, 3))
    g.attributes.position.needsUpdate = true
  }

  update(dt: number): void {
    for (const b of this.bolts) {
      b.age += dt
      if (Math.random() < 0.6) this.rebuild(b)
      ;(b.mesh.material as MeshBasicMaterial).opacity = Math.max(0, 1 - b.age / b.life) * (0.7 + Math.random() * 0.3)
    }
    const dead = this.bolts.filter((b) => b.age >= b.life)
    for (const b of dead) {
      this.root.remove(b.mesh)
      b.mesh.geometry.dispose()
      ;(b.mesh.material as MeshBasicMaterial).dispose()
    }
    if (dead.length) this.bolts = this.bolts.filter((b) => b.age < b.life)
  }

  dispose(): void {
    for (const b of this.bolts) {
      b.mesh.geometry.dispose()
      ;(b.mesh.material as MeshBasicMaterial).dispose()
    }
    this.mat.dispose()
  }
}

// ───────────── Manchas en el piso ─────────────

function splatTexture(): CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  for (let k = 0; k < 14; k++) {
    const a = Math.random() * Math.PI * 2
    const r = k === 0 ? 0 : 14 + Math.random() * 40
    const x = 64 + Math.cos(a) * r
    const y = 64 + Math.sin(a) * r
    const rad = k === 0 ? 30 : 4 + Math.random() * 12
    const grad = g.createRadialGradient(x, y, 0, x, y, rad)
    grad.addColorStop(0, 'rgba(255,255,255,0.95)')
    grad.addColorStop(0.7, 'rgba(255,255,255,0.8)')
    grad.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = grad
    g.beginPath()
    g.arc(x, y, rad, 0, Math.PI * 2)
    g.fill()
  }
  return new CanvasTexture(c)
}

export class Decals {
  readonly root = new Group()
  private geo = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
  private tex = splatTexture()
  private items: { mesh: Mesh; age: number; life: number; peak: number }[] = []

  add(x: number, z: number, size: number, color: string, life = 9, opacity = 0.85): void {
    const m = new MeshBasicMaterial({ map: this.tex, color: new Color(color), transparent: true, depthWrite: false, opacity })
    const mesh = new Mesh(this.geo, m)
    mesh.position.set(x, 0.0018 + Math.random() * 0.0004, z)
    mesh.rotation.y = Math.random() * Math.PI * 2
    mesh.scale.setScalar(size)
    mesh.renderOrder = 2
    this.root.add(mesh)
    this.items.push({ mesh, age: 0, life, peak: opacity })
    if (this.items.length > 60) this.drop(this.items.shift()!)
  }

  private drop(it: { mesh: Mesh }): void {
    this.root.remove(it.mesh)
    ;(it.mesh.material as MeshBasicMaterial).dispose()
  }

  update(dt: number): void {
    for (const it of this.items) {
      it.age += dt
      const k = it.age / it.life
      ;(it.mesh.material as MeshBasicMaterial).opacity = it.peak * Math.min(1, (1 - k) * 3)
    }
    const dead = this.items.filter((it) => it.age >= it.life)
    for (const it of dead) this.drop(it)
    if (dead.length) this.items = this.items.filter((it) => it.age < it.life)
  }

  dispose(): void {
    for (const it of this.items) this.drop(it)
    this.geo.dispose()
    this.tex.dispose()
  }
}

// ───────────── Minas y mejoras ─────────────

export class MineView {
  readonly root = new Group()
  private light: Sprite
  private armed = false
  private born = 0
  constructor(x: number, z: number) {
    const body = new Mesh(new CylinderGeometry(0.008, 0.009, 0.004, 16), new MeshStandardMaterial({ color: '#3a3f33', metalness: 0.5, roughness: 0.5 }))
    body.position.y = 0.002
    body.castShadow = true
    const cap = new Mesh(new CylinderGeometry(0.003, 0.003, 0.002, 10), new MeshStandardMaterial({ color: '#8a1a1a', emissive: new Color('#5a0000') }))
    cap.position.y = 0.0048
    this.light = glow('#ff3030', 0.02)
    this.light.position.y = 0.006
    this.root.add(body, cap, this.light)
    this.root.position.set(x, 0, z)
  }
  setArmed(v: boolean, t: number): void {
    if (v && !this.armed) this.born = t
    this.armed = v
  }
  update(t: number): void {
    const m = this.light.material as SpriteMaterial
    m.opacity = this.armed ? (Math.sin((t - this.born) * 12) > 0 ? 1 : 0.15) : 0.3
  }
  dispose(): void {
    this.root.traverse((o) => {
      const mesh = o as Mesh
      if (mesh.isMesh) {
        mesh.geometry.dispose()
        ;(mesh.material as MeshStandardMaterial).dispose()
      }
    })
    ;(this.light.material as SpriteMaterial).dispose()
  }
}

export const ITEM_STYLE: Record<ItemKind, { color: string; label: string }> = {
  rapid: { color: '#ffd23f', label: 'Fuego rápido' },
  power: { color: '#ff4b4b', label: 'Munición potenciada' },
  repair: { color: '#4be39a', label: 'Reparación' },
}

export class ItemView {
  readonly root = new Group()
  private crate: Mesh
  private halo: Sprite
  private pillar: Mesh
  readonly kind: ItemKind
  constructor(kind: ItemKind, x: number, z: number) {
    this.kind = kind
    const st = ITEM_STYLE[kind]
    this.crate = new Mesh(
      new RoundedBoxGeometry(0.013, 0.013, 0.013, 2, 0.002),
      new MeshStandardMaterial({ color: '#2a2d3a', metalness: 0.6, roughness: 0.35, emissive: new Color(st.color), emissiveIntensity: 0.35 }),
    )
    const gem = new Mesh(new OctahedronGeometry(0.005), new MeshBasicMaterial({ color: new Color(st.color), toneMapped: false }))
    gem.position.y = 0.0105
    this.crate.add(gem)
    this.crate.castShadow = true
    this.halo = glow(st.color, 0.05, 0.8)
    this.pillar = new Mesh(new CylinderGeometry(0.004, 0.009, 0.08, 12, 1, true), setAdditive(new MeshBasicMaterial({ color: new Color(st.color), opacity: 0.22, depthWrite: false })))
    this.pillar.position.y = 0.04
    this.root.add(this.crate, this.halo, this.pillar)
    this.root.position.set(x, 0, z)
  }
  update(t: number): void {
    this.crate.position.y = 0.014 + Math.sin(t * 3) * 0.003
    this.crate.rotation.y = t * 1.6
    this.halo.position.y = this.crate.position.y
    ;(this.halo.material as SpriteMaterial).opacity = 0.55 + 0.3 * Math.sin(t * 5)
  }
  dispose(): void {
    this.root.traverse((o) => {
      const mesh = o as Mesh
      if (mesh.isMesh) {
        mesh.geometry.dispose()
        ;(mesh.material as MeshStandardMaterial).dispose()
      }
    })
    ;(this.halo.material as SpriteMaterial).dispose()
  }
}

/** Arco de lanzamiento (mina): la cabeza vuela del defensor al punto elegido. */
export function throwArc(fx: Effects, root: Group, from: Vector3, to: Vector3, color: string, onLand: () => void): void {
  const s = glow(color, 0.02)
  root.add(s)
  const start = performance.now()
  const dur = 380
  const tick = () => {
    const k = Math.min(1, (performance.now() - start) / dur)
    s.position.lerpVectors(from, to, k)
    s.position.y += Math.sin(k * Math.PI) * 0.06
    if (k < 1) requestAnimationFrame(tick)
    else {
      root.remove(s)
      ;(s.material as SpriteMaterial).dispose()
      fx.sparks.burst(to, { count: 10, color, speed: [0.02, 0.08], life: [0.2, 0.4], size: [0.003, 0.006] })
      onLand()
    }
  }
  requestAnimationFrame(tick)
}

export { glow as glowSprite }
export const _q = new Quaternion()
