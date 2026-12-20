// Efectos de alto nivel: explosiones, impactos, rayos con estela, ondas, señales y textos.
// Todo vive en el sistema del área de juego (Y = normal de la superficie).

import {
  AdditiveBlending,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  Sprite,
  SpriteMaterial,
  Vector3,
  type Camera,
  type Object3D,
} from 'three'
import { setAdditive } from './blending'
import { createLayers, type ParticleLayer } from './Particles'
import { flareTexture, glowTexture, labelTexture, ringTexture } from './textures'

interface Live {
  obj: Object3D
  age: number
  life: number
  update: (k: number, age: number) => void
  dispose?: () => void
}

const UP = new Vector3(0, 1, 0)

export class Effects {
  readonly root = new Group()
  readonly sparks: ParticleLayer
  readonly smoke: ParticleLayer
  private live: Live[] = []
  private beamGeo = new CylinderGeometry(1, 1, 1, 8, 1, true)
  private ringGeo = new PlaneGeometry(1, 1)
  private intensity = 1

  constructor(maxParticles: number) {
    const layers = createLayers(maxParticles)
    this.sparks = layers.add
    this.smoke = layers.smoke
    this.sparks.attach(this.root)
    this.smoke.attach(this.root)
    this.root.name = 'fx'
  }

  /** Escala de cantidad de partículas según el perfil gráfico. */
  setScale(particleScale: number): void {
    this.intensity = particleScale
    this.sparks.scale = particleScale
    this.smoke.scale = particleScale
  }

  setViewport(heightPx: number, fovDeg: number): void {
    this.sparks.setViewportScale(heightPx, fovDeg)
    this.smoke.setViewportScale(heightPx, fovDeg)
  }

  private add(l: Live): void {
    this.root.add(l.obj)
    this.live.push(l)
  }

  private glow(color: Color | string, size: number, tex = glowTexture()): Sprite {
    const m = setAdditive(new SpriteMaterial({ map: tex, color: new Color(color), depthTest: true }))
    const s = new Sprite(m)
    s.scale.setScalar(size)
    s.renderOrder = 25
    return s
  }

  // ───────────── Efectos ─────────────

  explosion(p: Vector3, color: string, scale = 1): void {
    const c = new Color(color)
    this.sparks.burst(p, {
      count: 70 * scale,
      color: c,
      whiten: 0.6,
      speed: [0.25 * scale, 0.9 * scale],
      life: [0.35, 0.8],
      size: [0.006 * scale, 0.016 * scale],
      gravity: new Vector3(0, -0.6, 0),
      drag: 2.5,
    })
    this.sparks.burst(p, {
      count: 26 * scale,
      color: '#ffd28a',
      whiten: 0.5,
      speed: [0.05, 0.25 * scale],
      life: [0.2, 0.45],
      size: [0.03 * scale, 0.06 * scale],
      drag: 4,
      grow: 0.8,
      radius: 0.01 * scale,
    })
    this.smoke.burst(p, {
      count: 14 * scale,
      color: '#3a3440',
      speed: [0.02, 0.12 * scale],
      life: [0.8, 1.5],
      size: [0.04 * scale, 0.07 * scale],
      gravity: new Vector3(0, 0.08, 0),
      drag: 1.2,
      grow: 1.6,
      radius: 0.015 * scale,
    })
    this.flash(p, color, 0.22 * scale, 0.22)
    this.ring(p, color, 0.16 * scale, 0.45)
  }

  impact(p: Vector3, color: string): void {
    this.sparks.burst(p, {
      count: 24,
      color,
      whiten: 0.7,
      speed: [0.2, 0.6],
      life: [0.15, 0.4],
      size: [0.004, 0.01],
      gravity: new Vector3(0, -0.8, 0),
      drag: 3,
    })
    this.flash(p, color, 0.09, 0.14, flareTexture())
  }

  /** Destello breve. */
  flash(p: Vector3, color: string, size: number, life: number, tex = glowTexture()): void {
    const s = this.glow(color, size, tex)
    s.position.copy(p)
    this.add({
      obj: s,
      age: 0,
      life,
      update: (k) => {
        s.scale.setScalar(size * (0.6 + 0.6 * (1 - k)))
        ;(s.material as SpriteMaterial).opacity = k
      },
      dispose: () => (s.material as SpriteMaterial).dispose(),
    })
  }

  /** Onda expansiva sobre la superficie (o alrededor de un punto). */
  ring(p: Vector3, color: string, radius: number, life: number, normal = UP): void {
    const m = setAdditive(
      new MeshBasicMaterial({ map: ringTexture(), color: new Color(color), side: DoubleSide, depthWrite: false }),
    )
    const mesh = new Mesh(this.ringGeo, m)
    mesh.position.copy(p)
    mesh.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), normal)
    mesh.renderOrder = 22
    this.add({
      obj: mesh,
      age: 0,
      life,
      update: (k) => {
        const e = 1 - k
        const s = radius * 2 * (0.15 + 0.85 * (1 - (1 - e) * (1 - e)))
        mesh.scale.set(s, s, s)
        m.opacity = k * k
      },
      dispose: () => m.dispose(),
    })
  }

  /** Rayo de energía de `a` a `b`: cabeza luminosa que viaja + estela que se desvanece. */
  beam(a: Vector3, b: Vector3, color: string, onArrive?: () => void): void {
    const dir = new Vector3().subVectors(b, a)
    const len = dir.length()
    if (len < 1e-4) return
    const q = new Quaternion().setFromUnitVectors(UP, dir.clone().normalize())
    const coreMat = setAdditive(new MeshBasicMaterial({ color: new Color(color).lerp(new Color('#ffffff'), 0.5) }))
    const outerMat = setAdditive(new MeshBasicMaterial({ color: new Color(color), opacity: 0.5 }))
    const group = new Group()
    const core = new Mesh(this.beamGeo, coreMat)
    const outer = new Mesh(this.beamGeo, outerMat)
    group.add(core, outer)
    group.quaternion.copy(q)
    group.renderOrder = 24
    const head = this.glow(color, 0.05)
    this.root.add(head)
    const travel = Math.min(0.12, 0.04 + len * 0.05)
    let arrived = false
    const tmp = new Vector3()
    this.add({
      obj: group,
      age: 0,
      life: travel + 0.28,
      update: (_k, age) => {
        const t = Math.min(1, age / travel)
        // La estela se extiende desde el origen hasta la cabeza y luego se adelgaza.
        const tail = Math.max(0, (age - travel) / 0.28)
        const start = tail * len
        const end = t * len
        const seg = Math.max(1e-4, end - start)
        tmp.copy(dir).normalize().multiplyScalar(start + seg / 2).add(a)
        group.position.copy(tmp)
        const fade = 1 - tail
        core.scale.set(0.0022 * fade + 0.0004, seg, 0.0022 * fade + 0.0004)
        outer.scale.set(0.006 * fade + 0.001, seg, 0.006 * fade + 0.001)
        outerMat.opacity = 0.45 * fade
        coreMat.opacity = fade
        head.position.copy(dir).normalize().multiplyScalar(end).add(a)
        ;(head.material as SpriteMaterial).opacity = t < 1 ? 1 : fade
        if (t >= 1 && !arrived) {
          arrived = true
          onArrive?.()
        }
      },
      dispose: () => {
        coreMat.dispose()
        outerMat.dispose()
        this.root.remove(head)
        ;(head.material as SpriteMaterial).dispose()
      },
    })
    // Chispas en la boca del disparo.
    this.sparks.burst(a, {
      count: 8,
      color,
      whiten: 0.8,
      speed: [0.05, 0.2],
      life: [0.08, 0.18],
      size: [0.004, 0.008],
      dir: dir.clone().normalize(),
      spread: 0.6,
    })
  }

  /** Señal: columna de luz y anillos sobre un punto de la superficie. */
  ping(p: Vector3, color: string): void {
    const m = setAdditive(new MeshBasicMaterial({ color: new Color(color), opacity: 0.6 }))
    const pillar = new Mesh(this.beamGeo, m)
    pillar.position.copy(p).add(new Vector3(0, 0.12, 0))
    pillar.scale.set(0.004, 0.24, 0.004)
    this.add({
      obj: pillar,
      age: 0,
      life: 1.6,
      update: (k) => {
        m.opacity = 0.6 * k
        pillar.scale.x = pillar.scale.z = 0.004 + 0.006 * (1 - k)
      },
      dispose: () => m.dispose(),
    })
    const base = p.clone().add(new Vector3(0, 0.002, 0))
    this.ring(base, color, 0.07, 0.9)
    setTimeout(() => this.ring(base, color, 0.07, 0.9), 280)
    setTimeout(() => this.ring(base, color, 0.07, 0.9), 560)
    this.flash(base.clone().add(new Vector3(0, 0.01, 0)), color, 0.08, 0.6)
  }

  /** Brillo ascendente al aparecer algo. */
  spawn(p: Vector3, color: string): void {
    this.sparks.burst(p, {
      count: 30,
      color,
      whiten: 0.5,
      speed: [0.03, 0.12],
      life: [0.5, 1.0],
      size: [0.004, 0.009],
      gravity: new Vector3(0, 0.15, 0),
      drag: 1,
      radius: 0.03,
    })
    this.ring(p.clone().setY(0.002), color, 0.05, 0.6)
  }

  /** Texto flotante (puntos, avisos). */
  floatText(p: Vector3, text: string, color: string, size = 0.03): void {
    const tex = labelTexture(text, color, 'transparent')
    const m = new SpriteMaterial({ map: tex, transparent: true, depthTest: false })
    const s = new Sprite(m)
    const aspect = tex.image.width / tex.image.height
    s.scale.set(size * aspect, size, 1)
    s.position.copy(p)
    s.renderOrder = 40
    const start = p.clone()
    this.add({
      obj: s,
      age: 0,
      life: 1.1,
      update: (k, age) => {
        s.position.copy(start).add(new Vector3(0, 0.05 * Math.sqrt(age), 0))
        m.opacity = Math.min(1, k * 2)
      },
      dispose: () => {
        m.dispose()
        tex.dispose()
      },
    })
  }

  update(dt: number, _camera?: Camera): void {
    for (const l of this.live) {
      l.age += dt
      l.update(Math.max(0, 1 - l.age / l.life), l.age)
    }
    const dead = this.live.filter((l) => l.age >= l.life)
    if (dead.length) {
      for (const l of dead) {
        this.root.remove(l.obj)
        l.dispose?.()
      }
      this.live = this.live.filter((l) => l.age < l.life)
    }
    this.sparks.update(dt)
    this.smoke.update(dt)
    void AdditiveBlending
    void this.intensity
  }

  dispose(): void {
    for (const l of this.live) l.dispose?.()
    this.live = []
    this.sparks.dispose()
    this.smoke.dispose()
    this.beamGeo.dispose()
    this.ringGeo.dispose()
  }
}
