// Muñeco de práctica: un personaje 3D que corre por un galpón. Sirve para probar el juego sin
// cámara ni compañero. Entrega el cuerpo igual que el reconocedor: puntos en la pantalla.

import {
  BoxGeometry,
  CanvasTexture,
  Group,
  LoopOnce,
  AnimationMixer,
  Color,
  GridHelper,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  ShadowMaterial,
  SRGBColorSpace,
  Vector3,
  type AnimationAction,
  type Object3D,
  type PerspectiveCamera,
} from 'three'
import { fitHeight, humanModel } from '../../engine/assets'
import { KP, KP_COUNT, type Body } from './body'
import { splatSprite } from './paint'

const EYE = 1.5

export class PracticeTarget {
  readonly root = new Group()
  /** Galpón de práctica; con la cámara prendida se esconde y queda solo el muñeco. */
  private place = new Group()
  private ground: Mesh
  private yaw0: number | null = null
  yaw = 0
  pitch = -0.08
  private body = new Group()
  private mixer: AnimationMixer | null = null
  private actions = new Map<string, AnimationAction>()
  private current = ''
  private bones: (Object3D | null)[] = []
  private head: Object3D | null = null
  private x = 0
  private z = -3.4
  private r = 0
  private tx = 0
  private tz = -3.4
  private wait = 1.5
  private down = false
  private out = new Float32Array(KP_COUNT * 3)
  private disposed = false

  constructor() {
    this.room()
    this.ground = new Mesh(new PlaneGeometry(12, 12), new ShadowMaterial({ opacity: 0.35 }))
    this.ground.rotation.x = -Math.PI / 2
    this.ground.receiveShadow = true
    this.root.add(this.place, this.ground, this.body)
    void humanModel('nimbus', '#e8ecf5')
      .then((inst) => {
        if (this.disposed) return
        fitHeight(inst.scene, 1.72)
        this.body.add(inst.scene)
        this.mixer = new AnimationMixer(inst.scene)
        for (const c of inst.animations) this.actions.set(c.name, this.mixer.clipAction(c))
        this.findBones(inst.scene)
        this.play('Idle')
      })
      .catch(() => undefined)
  }

  private room(): void {
    const mat = (color: string, rough = 0.9) => new MeshStandardMaterial({ color: new Color(color), roughness: rough })
    const floor = new Mesh(new PlaneGeometry(16, 16), mat('#3a3f63'))
    floor.rotation.x = -Math.PI / 2
    floor.receiveShadow = true
    const grid = new GridHelper(16, 16, 0x6d74b8, 0x4a5088)
    grid.position.y = 0.004
    const add = (w: number, h: number, d: number, x: number, z: number, color: string, ry = 0) => {
      const m = new Mesh(new BoxGeometry(w, h, d), mat(color))
      m.position.set(x, h / 2, z)
      m.rotation.y = ry
      m.castShadow = m.receiveShadow = true
      this.place.add(m)
      return m
    }
    this.place.add(floor, grid)
    add(16, 9, 0.2, 0, -7.6, '#5a4a9c')
    add(0.2, 9, 16, -7.6, 0, '#46408a')
    add(0.2, 9, 16, 7.6, 0, '#46408a')
    // Franja y manchas viejas en la pared: se nota que acá se juega.
    add(15.8, 0.16, 0.04, 0, -7.48, '#ffd23f').position.y = 2.7
    const old: [number, number, number, string][] = [
      [-4.6, 3.9, 1.5, '#19c8ff'],
      [-1.1, 4.9, 1.1, '#ff2d87'],
      [2.2, 3.7, 1.7, '#8dff2a'],
      [4.8, 5.2, 1.3, '#ffb300'],
      [0.4, 1.7, 1, '#ff5a2b'],
      [-3.7, 2, 0.9, '#8a4dff'],
      [4.2, 1.8, 1.2, '#19c8ff'],
    ]
    old.forEach(([x, y, r, color], i) => {
      const tex = new CanvasTexture(splatSprite(color, i))
      tex.colorSpace = SRGBColorSpace
      const m = new Mesh(new PlaneGeometry(r * 2, r * 2), new MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.35 }))
      m.position.set(x, y, -7.44)
      m.receiveShadow = true
      this.place.add(m)
    })
    // Cajas y conos al fondo: nunca tapan al muñeco.
    add(1.1, 1.1, 1.1, -2.7, -6.7, '#c98a3c', 0.2)
    add(0.9, 0.9, 0.9, -1.55, -6.8, '#b5762c', -0.15)
    add(0.8, 0.8, 0.8, -2.5, -6.7, '#d99a48', -0.1).position.y = 1.5
    add(1.3, 1.7, 0.7, 2.9, -6.8, '#2f8f86', -0.1)
    add(0.35, 2.6, 0.35, 0.6, -7.2, '#ffd23f')
  }

  private findBones(scene: Object3D): void {
    const get = (n: string) => scene.getObjectByName(n) ?? scene.getObjectByName(n.replace('.', '')) ?? null
    this.head = get('Head')
    scene.updateMatrixWorld(true)
    // El modelo mira hacia +Z: su izquierda es +X.
    const probe = get('UpperArm.L')
    const p = probe ? scene.parent!.worldToLocal(probe.getWorldPosition(new Vector3())) : new Vector3(1, 0, 0)
    const [L, R] = p.x >= 0 ? ['L', 'R'] : ['R', 'L']
    const names = ['', '', '', `UpperArm.${L}`, `UpperArm.${R}`, `LowerArm.${L}`, `LowerArm.${R}`, `Palm.${L}`, `Palm.${R}`, `UpperLeg.${L}`, `UpperLeg.${R}`, `LowerLeg.${L}`, `LowerLeg.${R}`, `Foot.${L}`, `Foot.${R}`]
    this.bones = names.map((n) => (n ? get(n) : null))
  }

  private play(name: string, once = false): void {
    if (this.current === name) return
    const a = this.actions.get(name)
    if (!a) return
    const prev = this.actions.get(this.current)
    a.reset()
    if (once) {
      a.setLoop(LoopOnce, 1)
      a.clampWhenFinished = true
    }
    a.fadeIn(0.16).play()
    prev?.fadeOut(0.16)
    this.current = name
  }

  look(dx: number, dy: number): void {
    this.yaw = Math.max(-1.1, Math.min(1.1, this.yaw - dx * 0.0035))
    this.pitch = Math.max(-0.6, Math.min(0.45, this.pitch - dy * 0.0035))
  }

  setDown(v: boolean): void {
    if (v === this.down) return
    this.down = v
    if (v) this.play('Death', true)
    else {
      this.x = this.tx = (Math.random() - 0.5) * 3
      this.wait = 0.4
      this.play('Idle')
    }
  }

  /** Le dieron: sale corriendo para otro lado. */
  dodge(): void {
    if (Math.random() < 0.3) this.wait = 0
  }

  /** `ar`: con la cámara de fondo; `gyro` es hacia dónde apunta el teléfono, si se sabe. */
  update(dt: number, camera: PerspectiveCamera, moving: boolean, ar = false, gyro: Quaternion | null = null): void {
    this.place.visible = !ar
    this.ground.visible = ar
    if (gyro) {
      const f = new Vector3(0, 0, -1).applyQuaternion(gyro)
      // El muñeco aparece adelante, mire para donde mire la persona al empezar.
      this.yaw0 ??= Math.atan2(-f.x, -f.z)
      camera.matrix.makeRotationFromQuaternion(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -this.yaw0).multiply(gyro))
    } else {
      camera.matrix.makeRotationY(ar ? 0 : this.yaw)
      camera.matrix.multiply(new Group().matrix.makeRotationX(this.pitch))
    }
    camera.matrix.setPosition(0, EYE, 0)
    camera.updateMatrixWorld(true)
    if (!this.down) {
      const dx = this.tx - this.x
      const dz = this.tz - this.z
      const d = Math.hypot(dx, dz)
      let face = Math.atan2(-this.x, -this.z)
      if (d > 0.08) {
        const v = 1.7
        this.x += (dx / d) * Math.min(d, v * dt)
        this.z += (dz / d) * Math.min(d, v * dt)
        face = Math.atan2(dx, dz)
        this.play('Run')
      } else {
        this.play('Idle')
        this.wait -= dt
        if (this.wait <= 0 && moving) {
          // Pasos cortos: siempre queda dentro de lo que se alcanza a girar.
          this.tx = Math.max(-1.7, Math.min(1.7, this.x + (Math.random() < 0.5 ? -1 : 1) * (0.7 + Math.random() * 1.6)))
          this.tz = -2.6 - Math.random() * 2.2
          this.wait = 0.5 + Math.random() * 1.6
        }
      }
      let dr = face - this.r
      while (dr > Math.PI) dr -= Math.PI * 2
      while (dr < -Math.PI) dr += Math.PI * 2
      this.r += dr * Math.min(1, dt * 9)
    }
    this.body.position.set(this.x, 0, this.z)
    this.body.rotation.y = this.r
    this.mixer?.update(dt)
    this.root.updateMatrixWorld(true)
  }

  /** Cuerpo en píxeles de pantalla. */
  screenBody(camera: PerspectiveCamera, w: number, h: number): Body | null {
    if (!this.head) return null
    const v = new Vector3()
    const put = (i: number) => {
      v.project(camera)
      this.out[i * 3] = ((v.x + 1) / 2) * w
      this.out[i * 3 + 1] = ((1 - v.y) / 2) * h
      this.out[i * 3 + 2] = v.z < 1 ? 1 : 0
    }
    const side = new Vector3(Math.cos(this.r), 0, -Math.sin(this.r))
    const fwd = new Vector3(Math.sin(this.r), 0, Math.cos(this.r))
    const hp = this.head.getWorldPosition(new Vector3())
    const up = new Vector3(0, 1, 0).applyQuaternion(this.head.getWorldQuaternion(this.body.quaternion.clone()))
    hp.addScaledVector(up, 0.11)
    v.copy(hp).addScaledVector(fwd, 0.1)
    put(KP.nose)
    v.copy(hp).addScaledVector(side, 0.08)
    put(KP.earL)
    v.copy(hp).addScaledVector(side, -0.08)
    put(KP.earR)
    for (let i = 3; i < KP_COUNT; i++) {
      const b = this.bones[i]
      if (!b) return null
      b.getWorldPosition(v)
      put(i)
    }
    return this.out
  }

  dispose(): void {
    this.disposed = true
    this.root.traverse((o) => {
      const m = o as Mesh
      if (!m.isMesh) return
      m.geometry.dispose()
      for (const x of Array.isArray(m.material) ? m.material : [m.material]) x.dispose()
    })
    this.root.removeFromParent()
  }
}
