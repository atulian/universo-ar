// Personaje en la escalada: mezcla los clips del robot con poses de brazos hechas a mano
// (colgarse, trepar la red, apoyarse en la pared).

import { BackSide, Color, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, Quaternion, SphereGeometry, Sprite, SpriteMaterial, Vector3, type Object3D, ConeGeometry } from 'three'
import type { Climber } from '../../../shared/climb'
import { getCharacter } from '../../../shared/characters'
import { Animator } from '../../engine/Animator'
import { fitHeight, robotModel } from '../../engine/assets'
import { labelTexture } from '../../engine/fx/textures'
import { LANE_Z } from './pieces'

const HEIGHT = 1.42

export interface ActorPose {
  x: number
  y: number
  vx: number
  vy: number
  face: 1 | -1
  act: Climber['act']
  st: 0 | 1 | 2 | 3
}

const A = new Vector3()
const B = new Vector3()
const D = new Vector3()
const Q1 = new Quaternion()
const Q2 = new Quaternion()
const Q3 = new Quaternion()

export class Actor {
  readonly root = new Group()
  private body = new Group()
  private anim: Animator | null = null
  private bones: Record<string, Object3D | null> = {}
  private bubble: Mesh
  private tag: Sprite
  private arrow: Mesh
  private yaw = 0.9
  private arms = 0
  private squash = 0
  private climb = 0
  private pop = 1
  private last: ActorPose | null = null
  private disposed = false
  private z = LANE_Z

  constructor(
    characterId: string,
    name: string,
    readonly color: string,
    readonly mine: boolean,
    /** Corrimiento hacia adelante o atrás, para que no se encimen. */
    private depth: number,
  ) {
    const ch = getCharacter(characterId)
    this.root.add(this.body)
    void robotModel(ch.color, ch.accent)
      .then((inst) => {
        if (this.disposed) return
        fitHeight(inst.scene, HEIGHT)
        this.body.add(inst.scene)
        this.anim = new Animator(inst.scene, inst.animations)
        this.anim.play('Idle', { fade: 0 })
        const get = (n: string) => inst.scene.getObjectByName(n) ?? inst.scene.getObjectByName(n.replace('.', '')) ?? null
        for (const n of ['UpperArm.L', 'LowerArm.L', 'Palm2.L', 'UpperArm.R', 'LowerArm.R', 'Palm2.R', 'UpperLeg.L', 'LowerLeg.L', 'UpperLeg.R', 'LowerLeg.R']) this.bones[n] = get(n)
      })
      .catch(() => undefined)
    this.bubble = new Mesh(
      new SphereGeometry(1.02, 28, 20),
      new MeshStandardMaterial({ color: '#bfeaff', transparent: true, opacity: 0.26, roughness: 0.05, metalness: 0, depthWrite: false, emissive: new Color(color), emissiveIntensity: 0.25 }),
    )
    const rim = new Mesh(new SphereGeometry(1.05, 28, 20), new MeshBasicMaterial({ color, transparent: true, opacity: 0.35, side: BackSide, depthWrite: false }))
    this.bubble.add(rim)
    this.bubble.position.y = HEIGHT * 0.5
    this.bubble.renderOrder = 8
    this.bubble.visible = false
    this.root.add(this.bubble)
    const tex = labelTexture(name, new Color(color).getHSL({ h: 0, s: 0, l: 0 }).l > 0.6 ? '#161a4d' : '#ffffff', color)
    this.tag = new Sprite(new SpriteMaterial({ map: tex, transparent: true, depthTest: false }))
    const img = tex.image as HTMLCanvasElement
    this.tag.scale.set((img.width / img.height) * 0.52, 0.52, 1)
    this.tag.position.y = HEIGHT + 0.55
    this.tag.renderOrder = 30
    this.tag.visible = !mine
    this.arrow = new Mesh(new ConeGeometry(0.17, 0.28, 4), new MeshBasicMaterial({ color, depthTest: false }))
    this.arrow.rotation.x = Math.PI
    this.arrow.renderOrder = 30
    this.arrow.visible = mine
    this.root.add(this.tag, this.arrow)
    this.root.visible = false
  }

  hop(k = 1): void {
    this.squash = -0.22 * k
  }
  land(k = 1): void {
    this.squash = 0.26 * k
  }
  appear(): void {
    this.pop = 0
  }

  update(p: ActorPose, dt: number, time: number): void {
    this.root.visible = p.st !== 3
    const was = this.last?.st
    this.last = { ...p }
    this.root.position.set(p.x, p.y, 0)
    const goalZ = p.act === 'red' ? LANE_Z - 0.02 : p.act === 'colgado' ? LANE_Z + 0.35 : LANE_Z + this.depth
    this.z += (goalZ - this.z) * Math.min(1, dt * 14)
    this.body.position.z = this.z
    this.tag.position.z = this.z
    this.bubble.position.z = this.z
    const out = p.st === 1
    this.bubble.visible = out
    if (out) {
      this.root.position.y += 0.35 + Math.sin(time * 2.2) * 0.12
      this.bubble.scale.set(1 + Math.sin(time * 5) * 0.03, 1 - Math.sin(time * 5) * 0.03, 1)
    }

    // Clip según lo que hace.
    const a = this.anim
    const speed = Math.abs(p.vx)
    if (a) {
      if (p.st === 2) a.play('Dance', { fade: 0.2 })
      else if (out) a.play('Sitting', { fade: 0.15, once: was !== 1 ? true : undefined })
      else if (p.act === 'pie') a.play(speed > 0.6 ? 'Running' : 'Idle', { fade: 0.1, speed: speed > 0.6 ? 0.7 + speed * 0.16 : 1 })
      else if (p.act === 'red' || p.act === 'colgado') a.play('Idle', { fade: 0.1 })
      else a.play('WalkJump', { fade: 0.1, speed: 0.55 })
      a.update(dt)
    }

    // Hacia dónde mira: tres cuartos al correr, de espaldas al trepar.
    const goalYaw = p.st === 2 ? 0 : out ? Math.sin(time * 0.8) * 0.5 : p.act === 'red' ? Math.PI : p.act === 'colgado' ? Math.PI * 0.86 * -p.face : p.act === 'pie' && speed < 0.6 ? 0.5 * p.face : 1.15 * p.face
    let dy = goalYaw - this.yaw
    while (dy > Math.PI) dy -= Math.PI * 2
    while (dy < -Math.PI) dy += Math.PI * 2
    this.yaw += dy * Math.min(1, dt * 16)
    this.body.rotation.y = this.yaw
    this.body.rotation.z = p.act === 'aire' && !out ? Math.max(-0.2, Math.min(0.2, -p.vx * 0.025)) : 0

    // Aplastarse al caer y estirarse al saltar.
    this.squash += -this.squash * Math.min(1, dt * 11)
    const stretch = p.act === 'aire' ? Math.min(0.12, Math.abs(p.vy) * 0.008) : 0
    this.pop = Math.min(1, this.pop + dt * 3.4)
    const pop = this.pop < 1 ? 1 + Math.sin(this.pop * Math.PI) * 0.35 - (1 - this.pop) ** 2 : 1
    const sy = (1 - this.squash + stretch) * pop
    this.body.scale.set((1 + this.squash * 0.6 - stretch * 0.5) * pop, sy, (1 + this.squash * 0.6 - stretch * 0.5) * pop)

    // Brazos.
    const up = p.st === 0 && p.act !== 'pie' ? 1 : 0
    this.arms += (up - this.arms) * Math.min(1, dt * 18)
    if (this.arms > 0.02 && this.bones['UpperArm.L']) {
      this.climb += dt * (p.act === 'red' ? Math.abs(p.vy) * 2.4 : 0)
      this.root.updateMatrixWorld(true)
      const upW = B.set(0, 1, 0).transformDirection(this.root.matrixWorld).clone()
      const sideW = new Vector3(1, 0, 0).transformDirection(this.body.matrixWorld)
      const inW = new Vector3(0, 0, -1).transformDirection(this.root.matrixWorld)
      const l = Math.sin(this.climb)
      for (const s of ['L', 'R'] as const) {
        const k = s === 'L' ? 1 : -1
        const reach = p.act === 'red' ? 0.75 + 0.45 * l * k : p.act === 'colgado' ? 1.1 : p.vy > 0 ? 0.95 : 0.35
        const open = p.act === 'aire' ? 0.75 : 0.3
        D.copy(upW).multiplyScalar(reach).addScaledVector(sideW, k * open)
        if (p.act !== 'aire') D.addScaledVector(inW, 0.35)
        this.point(`UpperArm.${s}`, `LowerArm.${s}`, D)
        D.copy(upW).multiplyScalar(1).addScaledVector(sideW, -k * 0.1)
        if (p.act === 'aire') D.addScaledVector(sideW, k * 0.5)
        this.point(`LowerArm.${s}`, `Palm2.${s}`, D)
        if (p.act === 'red') {
          D.copy(upW).multiplyScalar(-0.75 - 0.35 * l * k).addScaledVector(inW, 0.55).addScaledVector(sideW, k * 0.35)
          this.point(`UpperLeg.${s}`, `LowerLeg.${s}`, D)
        }
      }
    }
    if (this.arrow.visible) {
      this.arrow.position.set(0, HEIGHT + 0.5 + Math.sin(time * 5) * 0.08, this.z)
      this.arrow.rotation.y = time * 2
    }
  }

  /** Gira un hueso para que apunte hacia `dir` (mundo), mezclado con el clip. */
  private point(bone: string, child: string, dir: Vector3): void {
    const b = this.bones[bone]
    const c = this.bones[child]
    if (!b?.parent || !c) return
    b.getWorldPosition(A)
    c.getWorldPosition(B)
    B.sub(A).normalize()
    Q1.setFromUnitVectors(B, dir.normalize())
    b.getWorldQuaternion(Q2)
    Q2.premultiply(Q1)
    b.parent.getWorldQuaternion(Q3).invert()
    b.quaternion.slerp(Q3.multiply(Q2), this.arms)
    b.updateMatrixWorld(true)
  }

  dispose(): void {
    this.disposed = true
    this.tag.material.map?.dispose()
    this.tag.material.dispose()
    this.root.removeFromParent()
  }
}
