// El hueco en la pared: una máscara invisible tapa todo menos el recuadro, y adentro hay un
// mundo con profundidad. Unidades en celdas (el grupo raíz se escala al tamaño real).

import {

  BoxGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  PointLight,
  Quaternion,
  RepeatWrapping,
  Shape,
  ShapeGeometry,
  ShaderMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  TorusGeometry,
  TubeGeometry,
  Vector3,
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { EXIT_X, EXIT_Y, FLOOR_Y, H, W } from '../../../shared/climb'
import { setAdditive } from '../../engine/fx/blending'
import { glowTexture } from '../../engine/fx/textures'
import { Kit, weather } from './kit'
import { LANE_Z, disposeTree } from './pieces'

export interface Theme {
  name: string
  bricks: string[]
  mortar: string
  lamp: string
  fill: string
  water: [string, string, string]
  accent: string
  hot?: boolean
}

export const THEMES: Theme[] = [
  { name: 'El sótano', bricks: ['#b4553c', '#9c4633', '#c56a4c', '#8a3d30'], mortar: '#4a3230', lamp: '#ffc67a', fill: '#6d86ff', water: ['#0b8f9c', '#043c55', '#bff8ff'], accent: '#36d1c4' },
  { name: 'Las raíces', bricks: ['#5f8a63', '#4c7355', '#7aa06f', '#3f624c'], mortar: '#25382f', lamp: '#e9ffa0', fill: '#40d6a0', water: ['#7ac043', '#2a5a1e', '#efffc0'], accent: '#c4f25a' },
  { name: 'La caldera', bricks: ['#5a4a63', '#4a3c55', '#6e5a72', '#3c3148'], mortar: '#241b2e', lamp: '#ff9a4a', fill: '#ff5a3c', water: ['#ff7a1f', '#b3200c', '#fff0a0'], accent: '#ffb347', hot: true },
  { name: 'El freezer', bricks: ['#8fb9de', '#7aa5d0', '#a9cdea', '#6a92c0'], mortar: '#3b567d', lamp: '#e8f6ff', fill: '#9a8bff', water: ['#4a8fe0', '#1d3d8f', '#ffffff'], accent: '#a6e4ff' },
]

const DEPTH = 2.5
const M = new Matrix4()
const Q = new Quaternion()
const V = new Vector3()
const S = new Vector3()

function rand(seed: number): () => number {
  let s = seed
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646
}

function plaster(): CanvasTexture {
  // Rajaduras y sombra alrededor del hueco, sobre la pared de verdad.
  const c = document.createElement('canvas')
  c.width = 768
  c.height = 1024
  const g = c.getContext('2d')!
  const r = rand(77)
  const sx = 768 / (W + 5)
  const sy = 1024 / (H + 5)
  const x0 = 2.5 * sx
  const y0 = 2.5 * sy
  g.filter = 'blur(22px)'
  g.fillStyle = 'rgba(8,6,20,0.62)'
  g.fillRect(x0 - 8, y0 - 6, W * sx + 16, H * sy + 22)
  g.filter = 'none'
  g.strokeStyle = 'rgba(20,14,26,0.75)'
  g.lineCap = 'round'
  const crack = (x: number, y: number, a: number, len: number, w: number) => {
    g.beginPath()
    g.moveTo(x, y)
    for (let i = 0; i < len; i++) {
      a += (r() - 0.5) * 1.1
      x += Math.cos(a) * 11
      y += Math.sin(a) * 11
      g.lineWidth = w * (1 - i / len)
      g.lineTo(x, y)
      if (r() < 0.16 && w > 1.5) crack(x, y, a + (r() < 0.5 ? 0.9 : -0.9), len * 0.5, w * 0.6)
    }
    g.stroke()
  }
  for (let i = 0; i < 26; i++) {
    const side = Math.floor(r() * 4)
    const u = r()
    const [x, y, a] =
      side === 0 ? [x0 + u * W * sx, y0, -Math.PI / 2] : side === 1 ? [x0 + u * W * sx, y0 + H * sy, Math.PI / 2] : side === 2 ? [x0, y0 + u * H * sy, Math.PI] : [x0 + W * sx, y0 + u * H * sy, 0]
    crack(x, y, a + (r() - 0.5), 5 + r() * 8, 1.5 + r() * 2.5)
  }
  g.clearRect(x0, y0, W * sx, H * sy)
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  return t
}

/** Resplandor alrededor del hueco, sin tapar lo de adentro. */
function spillTexture(): CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 384
  const g = c.getContext('2d')!
  g.filter = 'blur(20px)'
  g.fillStyle = 'rgba(255,255,255,0.8)'
  g.fillRect(54, 54, 148, 276)
  g.filter = 'none'
  g.clearRect(64, 64, 128, 256)
  return new CanvasTexture(c)
}

function hatchTexture(accent: string): CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')!
  const gr = g.createRadialGradient(128, 128, 10, 128, 128, 128)
  gr.addColorStop(0, '#ffffff')
  gr.addColorStop(0.45, accent)
  gr.addColorStop(1, '#1a2350')
  g.fillStyle = gr
  g.fillRect(0, 0, 256, 256)
  g.fillStyle = 'rgba(16,20,56,0.92)'
  // Flecha hacia arriba.
  g.beginPath()
  g.moveTo(128, 50)
  g.lineTo(196, 126)
  g.lineTo(154, 126)
  g.lineTo(154, 200)
  g.lineTo(102, 200)
  g.lineTo(102, 126)
  g.lineTo(60, 126)
  g.closePath()
  g.fill()
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  return t
}

const WATER_VERT = /* glsl */ `
varying vec2 vP;
void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`
const WATER_FRONT = /* glsl */ `
varying vec2 vP; uniform float t; uniform float level; uniform vec3 a; uniform vec3 b; uniform vec3 foam; uniform float hot;
float wave(float x){ return sin(x*1.7+t*2.1)*0.09 + sin(x*3.9-t*2.9)*0.045 + sin(x*8.1+t*4.3)*0.018; }
void main(){
  float y = level + wave(vP.x) - vP.y;
  if (y < 0.0) discard;
  float deep = clamp(y/6.0, 0.0, 1.0);
  vec3 c = mix(a, b, deep);
  float caustic = sin(vP.x*2.3 + sin(vP.y*1.9 + t*1.3)*1.6 + t) * sin(vP.y*3.1 - t*1.1 + sin(vP.x*1.4)*1.3);
  c += foam * smoothstep(0.55, 1.0, caustic) * mix(0.16, 0.5, hot) * (1.0-deep);
  float edge = smoothstep(0.16, 0.0, y) ;
  c = mix(c, foam, edge);
  float al = mix(mix(0.62, 0.9, deep), 0.97, max(edge, hot));
  gl_FragColor = vec4(c * al, al);
  #include <colorspace_fragment>
}`
const WATER_TOP = /* glsl */ `
varying vec2 vP; uniform float t; uniform vec3 a; uniform vec3 foam; uniform float hot;
void main(){
  float w = sin(vP.x*2.6+t*2.0+vP.y*2.0)*sin(vP.y*4.0-t*1.6+vP.x);
  vec3 c = mix(a, foam, smoothstep(0.35, 1.0, w)*0.6);
  float al = mix(0.72, 0.96, hot);
  gl_FragColor = vec4(c*al, al);
  #include <colorspace_fragment>
}`

export class WallWorld {
  readonly root = new Group()
  /** Lo de adentro: se muestra recién cuando se rompe la pared. */
  readonly inside = new Group()
  readonly theme: Theme
  private mask: Mesh
  private halo: Mesh
  private spill: Mesh
  private lamps: { pivot: Group; light: PointLight; halo: Sprite; phase: number }[] = []
  private front: ShaderMaterial
  private top: Mesh
  private waterFront: Mesh
  private hatch: Mesh
  private rays: Mesh
  private exitLight: PointLight
  private glow = 0
  private own: { dispose(): void }[] = []
  tide = -2

  constructor(theme: Theme, low: boolean) {
    this.theme = theme
    this.root.add(this.inside)

    // Máscara: escribe profundidad pero no color, con un agujero del tamaño del hueco.
    const wall = new Shape()
    wall.moveTo(-60, -60)
    wall.lineTo(70, -60)
    wall.lineTo(70, 75)
    wall.lineTo(-60, 75)
    wall.closePath()
    const hole = new Shape()
    hole.moveTo(-0.12, -0.12)
    hole.lineTo(-0.12, H + 0.12)
    hole.lineTo(W + 0.12, H + 0.12)
    hole.lineTo(W + 0.12, -0.12)
    hole.closePath()
    wall.holes.push(hole)
    this.mask = new Mesh(new ShapeGeometry(wall), new MeshBasicMaterial({ colorWrite: false }))
    this.mask.renderOrder = -10
    this.inside.add(this.mask)

    this.bricks()
    this.shell()
    this.dress(low)
    this.border()

    const ptex = plaster()
    const stex = spillTexture()
    this.halo = new Mesh(new PlaneGeometry(W + 5, H + 5), new MeshBasicMaterial({ map: ptex, transparent: true, depthWrite: false }))
    this.halo.position.set(W / 2, H / 2, 0.012)
    this.halo.renderOrder = -5
    // Luz cálida que sale del hueco y pega en la pared de alrededor.
    this.spill = new Mesh(new PlaneGeometry(W * 2, H * 1.5), setAdditive(new MeshBasicMaterial({ map: stex, color: theme.lamp, opacity: 0.5 })))
    this.spill.position.set(W / 2, H / 2, 0.02)
    this.spill.renderOrder = -4
    this.inside.add(this.halo, this.spill)
    this.own.push(ptex, stex)

    // Lamparitas colgando de su cable.
    for (const [x, y, len, on] of [
      [2.1, H, 2.3, 1],
      [8, 9.2, 1.9, low ? 0 : 1],
      [1.4, 6.2, 1.5, 0],
    ] as const) {
      const pivot = new Kit()
        .add('matte', new CylinderGeometry(0.03, 0.03, len, 5), '#1d2034', 0, -len / 2)
        .add('metal', new CylinderGeometry(0.1, 0.3, 0.24, 14, 1, true), '#2f9e94', 0, -len + 0.02)
        .build()
      pivot.position.set(x, y, -1.95)
      const bulb = new Mesh(new SphereGeometry(0.15, 14, 10), new MeshBasicMaterial({ color: new Color(theme.lamp).lerp(new Color('#fff'), 0.55) }))
      bulb.position.y = -len - 0.12
      const halo = new Sprite(setAdditive(new SpriteMaterial({ map: glowTexture(), color: theme.lamp, opacity: 0.75 })))
      halo.scale.setScalar(2.6)
      halo.position.copy(bulb.position)
      const light = new PointLight(theme.lamp, on ? 1 : 0, 0, 2)
      light.position.copy(bulb.position).add(new Vector3(0, -0.1, 0.7))
      light.visible = !!on
      pivot.add(bulb, halo, light)
      this.inside.add(pivot)
      this.lamps.push({ pivot, light, halo, phase: x * 2.3 })
    }
    this.exitLight = new PointLight(theme.accent, 1, 0, 2)
    this.exitLight.position.set(W / 2, EXIT_Y + 1, -0.9)
    this.inside.add(this.exitLight)

    // Compuerta de salida.
    const ht = hatchTexture(theme.accent)
    this.own.push(ht)
    this.hatch = new Mesh(new CircleGeometry(0.98, 40), new MeshBasicMaterial({ map: ht }))
    this.hatch.position.set(W / 2, EXIT_Y + 0.98, -DEPTH + 0.35)
    this.rays = new Mesh(new PlaneGeometry(5.4, 5.4), setAdditive(new MeshBasicMaterial({ map: glowTexture(), color: theme.accent, opacity: 0.5 })))
    this.rays.position.set(W / 2, EXIT_Y + 0.98, -DEPTH + 0.5)
    this.inside.add(this.hatch, this.rays)

    // Agua (o lava): frente con olas y superficie hacia el fondo.
    const u = {
      t: { value: 0 },
      level: { value: -2 },
      a: { value: new Color(theme.water[0]) },
      b: { value: new Color(theme.water[1]) },
      foam: { value: new Color(theme.water[2]) },
      hot: { value: theme.hot ? 1 : 0 },
    }
    this.front = new ShaderMaterial({ vertexShader: WATER_VERT, fragmentShader: WATER_FRONT, uniforms: u, transparent: true, premultipliedAlpha: true, depthWrite: false })
    const topMat = new ShaderMaterial({ vertexShader: WATER_VERT, fragmentShader: WATER_TOP, uniforms: u, transparent: true, premultipliedAlpha: true, depthWrite: false, side: DoubleSide })
    this.waterFront = new Mesh(new PlaneGeometry(W + 0.2, H + 4), this.front)
    this.waterFront.geometry.translate(W / 2, H / 2 - 2, 0)
    this.waterFront.position.z = -0.12
    this.waterFront.renderOrder = 6
    this.top = new Mesh(new PlaneGeometry(W + 0.2, DEPTH), topMat)
    this.top.rotation.x = -Math.PI / 2
    this.top.position.set(W / 2, -2, -DEPTH / 2 - 0.1)
    this.top.renderOrder = 5
    this.inside.add(this.waterFront, this.top)
  }

  private bricks(): void {
    const { bricks, mortar } = this.theme
    const r = rand(1234)
    const back = new Mesh(new PlaneGeometry(W + 1, H + 1), new MeshStandardMaterial({ color: mortar, roughness: 1 }))
    back.position.set(W / 2, H / 2, -DEPTH)
    back.receiveShadow = true
    this.inside.add(back)
    const rows = Math.ceil(H / 0.56)
    const cols = Math.ceil(W / 1.18) + 1
    const geo = new RoundedBoxGeometry(1.1, 0.49, 0.42, 1, 0.055)
    const mat = weather(new MeshStandardMaterial({ roughness: 0.92 }), [3, 5, 3], 0.4)
    const mesh = new InstancedMesh(geo, mat, rows * cols)
    let n = 0
    for (let i = 0; i < rows; i++)
      for (let j = 0; j < cols; j++) {
        const x = j * 1.18 + (i % 2 ? 0 : 0.59) - 0.2
        const y = i * 0.56 + 0.28
        // Algunos faltan y se ve lo oscuro de atrás; otros sobresalen.
        const gone = r() < 0.035
        V.set(x, y, -DEPTH + (gone ? -0.4 : 0.06 + r() * 0.1 + (r() < 0.08 ? 0.12 : 0)))
        Q.set(0, 0, (r() - 0.5) * 0.03, 1).normalize()
        M.compose(V, Q, S.set(1, 1, 1))
        mesh.setMatrixAt(n, M)
        const c = new Color(bricks[Math.floor(r() * bricks.length)])
        mesh.setColorAt(n++, c.multiplyScalar(0.5 + r() * 0.2))
      }
    mesh.receiveShadow = true
    this.inside.add(mesh)
  }

  /** Costados, piso y techo del hueco. */
  private shell(): void {
    const { mortar, bricks } = this.theme
    const mat = weather(new MeshStandardMaterial({ color: new Color(bricks[1]).lerp(new Color(mortar), 0.45), roughness: 0.95 }), [2, 1.8, 2], 0.5)
    const add = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const m = new Mesh(new BoxGeometry(w, h, d), mat)
      m.position.set(x, y, z)
      m.receiveShadow = true
      this.inside.add(m)
    }
    add(0.4, H + 1, DEPTH, -0.2, H / 2, -DEPTH / 2)
    add(0.4, H + 1, DEPTH, W + 0.2, H / 2, -DEPTH / 2)
    add(W + 1, 0.4, DEPTH, W / 2, H + 0.2, -DEPTH / 2)
    // Piso: losa con escombros.
    const r = rand(55)
    const k = new Kit()
    k.add('matte', new RoundedBoxGeometry(W + 0.1, 0.7, DEPTH - 0.1, 1, 0.06), '#8d8794', W / 2, FLOOR_Y - 0.35, -DEPTH / 2)
    for (let i = 0; i < 26; i++) {
      const s = 0.12 + r() * 0.24
      k.add('matte', new RoundedBoxGeometry(s * 1.5, s, s * 1.2, 1, 0.03), [bricks[0], '#a49cab', bricks[2]][i % 3], r() * W, FLOOR_Y + s * 0.4, r() < 0.5 ? -0.12 - r() * 0.2 : -1.8 - r() * 0.45, r(), r() * 3, r())
    }
    // Rejilla de llegada.
    for (let i = 0; i < 10; i++) k.add('metal', new BoxGeometry(0.1, 0.1, 1.35), '#c5cde0', EXIT_X[0] - 0.4 + 0.05 + (i * (EXIT_X[1] - EXIT_X[0] + 0.7)) / 9, EXIT_Y - 0.06, LANE_Z)
    for (const z of [-0.65, 0, 0.65]) k.add('metal', new BoxGeometry(EXIT_X[1] - EXIT_X[0] + 0.8, 0.13, 0.09), this.theme.accent, W / 2, EXIT_Y - 0.08, LANE_Z + z)
    // Marco de la compuerta, con sus remaches.
    k.add('metal', new TorusGeometry(1.12, 0.17, 10, 36), '#d5dbe8', W / 2, EXIT_Y + 0.98, -DEPTH + 0.4)
    for (let i = 0; i < 12; i++) k.add('metal', new SphereGeometry(0.06, 8, 6), '#8892a8', W / 2 + Math.cos((i / 12) * 6.283) * 1.12, EXIT_Y + 0.98 + Math.sin((i / 12) * 6.283) * 1.12, -DEPTH + 0.58)
    k.build(this.inside)
  }

  /** Caños, tirantes y cables que corren por dentro de la pared. */
  private dress(low: boolean): void {
    const k = new Kit()
    const copper = '#c9743f'
    const teal = '#3a8f96'
    const pipe = (pts: [number, number, number][], rad: number, color: string) =>
      k.add('metal', new TubeGeometry(new CatmullRomCurve3(pts.map((p) => new Vector3(...p)), false, 'catmullrom', 0.05), low ? 40 : 80, rad, low ? 8 : 14), color)
    pipe([[0.7, -0.5, -2.05], [0.7, 4.4, -2.05], [0.75, 4.7, -2.05], [2.9, 4.75, -2.05], [3, 5, -2.05], [3, 15.5, -2.05]], 0.17, copper)
    pipe([[9.4, -0.5, -2], [9.4, 7.3, -2], [9.35, 7.6, -2], [6.8, 7.65, -2], [6.7, 7.9, -2], [6.7, 11.4, -2], [6.9, 11.7, -2], [10.4, 11.7, -2]], 0.24, teal)
    pipe([[5.05, -0.5, -2.15], [5.05, 11.2, -2.15]], 0.1, '#9aa3b8')
    for (const [x, y, rad, c] of [
      [0.7, 2.2, 0.17, copper],
      [3, 8.4, 0.17, copper],
      [9.4, 3.4, 0.24, teal],
      [6.7, 9.7, 0.24, teal],
      [5.05, 6, 0.1, '#9aa3b8'],
    ] as const) {
      k.add('metal', new CylinderGeometry(rad * 1.45, rad * 1.45, 0.14, 16), c, x, y, x > 9 || x === 6.7 ? -2 : x === 5.05 ? -2.15 : -2.05)
      k.add('metal', new CylinderGeometry(rad * 1.45, rad * 1.45, 0.14, 16), c, x, y + 0.18, x > 9 || x === 6.7 ? -2 : x === 5.05 ? -2.15 : -2.05)
    }
    // Válvula y manómetro.
    k.add('metal', new TorusGeometry(0.34, 0.06, 8, 22), '#e5483d', 9.4, 5.2, -1.6)
    for (let i = 0; i < 3; i++) k.add('metal', new BoxGeometry(0.62, 0.06, 0.05), '#e5483d', 9.4, 5.2, -1.6, 0, 0, (i * Math.PI) / 3)
    k.add('metal', new CylinderGeometry(0.06, 0.06, 0.4, 8), '#8892a8', 9.4, 5.2, -1.8, Math.PI / 2)
    k.add('metal', new CylinderGeometry(0.36, 0.36, 0.14, 24), '#e8b04c', 3, 11.3, -1.8, Math.PI / 2)
    k.add('matte', new CylinderGeometry(0.29, 0.29, 0.02, 24), '#fbfbff', 3, 11.3, -1.72, Math.PI / 2)
    k.add('matte', new BoxGeometry(0.03, 0.24, 0.02), '#e5483d', 3.05, 11.36, -1.7, 0, 0, -0.7)
    // Cables colgando.
    for (const [x0, x1, y, sag, c] of [
      [-0.2, 4.6, 13.6, 1.1, '#232741'],
      [4.2, 10.2, 12.7, 1.4, '#a3352c'],
      [-0.2, 5, 7.6, 0.8, '#232741'],
    ] as const)
      k.add('matte', new TubeGeometry(new CatmullRomCurve3([new Vector3(x0, y, -1.9), new Vector3((x0 + x1) / 2, y - sag, -1.75), new Vector3(x1, y + 0.2, -1.95)]), 28, 0.045, 6), c)
    // Tirantes de madera contra los costados.
    for (const x of [0.12, W - 0.12]) k.add('matte', new RoundedBoxGeometry(0.34, H + 0.5, 0.42, 1, 0.03), '#96683a', x, H / 2, -1.75)
    k.build(this.inside)
  }

  /** Ladrillos rotos en el borde: tapan la unión entre lo real y lo virtual. */
  private border(): void {
    const { bricks } = this.theme
    const r = rand(909)
    const geo = new RoundedBoxGeometry(0.9, 0.5, 0.5, 1, 0.07)
    const pos = geo.attributes.position
    for (let i = 0; i < pos.count; i++) {
      // Mellado, igual para los vértices que comparten esquina.
      const kx = Math.sin(pos.getX(i) * 91.7 + pos.getY(i) * 47.3) * 0.05
      pos.setXYZ(i, pos.getX(i) + kx, pos.getY(i) + kx * 0.8, pos.getZ(i) - kx)
    }
    geo.computeVertexNormals()
    const mesh = new InstancedMesh(geo, weather(new MeshStandardMaterial({ roughness: 0.95 }), [4, 4, 4], 0.45), 150)
    let n = 0
    const put = (x: number, y: number, rot: number) => {
      if (n >= 150) return
      const s = 0.7 + r() * 0.55
      V.set(x, y, -0.12 + r() * 0.16)
      Q.setFromAxisAngle(S.set(r() - 0.5, r() - 0.5, 3).normalize(), rot + (r() - 0.5) * 0.5)
      M.compose(V, Q, S.set(s, 0.75 + r() * 0.5, 0.75 + r() * 0.5))
      mesh.setMatrixAt(n, M)
      const c = r() < 0.1 ? new Color('#d8cfc6') : new Color(bricks[Math.floor(r() * bricks.length)])
      mesh.setColorAt(n++, c.multiplyScalar(0.9 + r() * 0.25))
    }
    for (let y = -0.2; y < H + 0.3; y += 0.46) {
      put(-0.22 - r() * 0.18, y, r() < 0.5 ? 0 : 0.2)
      put(W + 0.22 + r() * 0.18, y, r() < 0.5 ? 0 : -0.2)
    }
    for (let x = 0; x < W + 0.2; x += 0.62) {
      put(x, -0.2 - r() * 0.14, r() * 0.3)
      put(x, H + 0.2 + r() * 0.14, r() * 0.3)
    }
    mesh.count = n
    mesh.castShadow = mesh.receiveShadow = true
    this.inside.add(mesh)
  }

  /** `heat` = 0..1: cuánto apura el agua. */
  update(time: number, dt: number, scale: number, heat: number): void {
    // La luz puntual se mide en metros: se ajusta al tamaño real del hueco.
    const k = (scale / 0.1) ** 2
    for (const l of this.lamps) {
      l.pivot.rotation.z = Math.sin(time * 1.1 + l.phase) * 0.06
      const f = 0.94 + Math.sin(time * 13 + l.phase) * 0.03 + (Math.sin(time * 0.7 + l.phase * 3) > 0.985 ? -0.5 : 0)
      l.light.intensity = 0.34 * k * f
      l.halo.material.opacity = 0.7 * f
    }
    this.glow += dt
    const pulse = 0.5 + 0.5 * Math.sin(this.glow * 3)
    this.exitLight.intensity = (0.16 + 0.1 * pulse) * k
    ;(this.rays.material as MeshBasicMaterial).opacity = 0.35 + 0.25 * pulse
    this.rays.scale.setScalar(1 + 0.06 * pulse)
    this.front.uniforms.t.value = time * (1 + heat * 0.5)
    this.front.uniforms.level.value = this.tide
    this.top.position.y = this.tide
    this.top.visible = this.waterFront.visible = this.tide > -1.2
  }

  dispose(): void {
    this.root.traverse((o) => {
      const m = o as Mesh
      const mat = m.material as MeshBasicMaterial | undefined
      if (mat && !mat.vertexColors) mat.dispose()
      if ((m as InstancedMesh).isInstancedMesh) (m as InstancedMesh).dispose()
    })
    disposeTree(this.root)
    for (const o of this.own) o.dispose()
  }
}

/** Pared de mentira para jugar sin cámara. */
export function fakeRoom(): Group {
  const g = new Group()
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const x = c.getContext('2d')!
  x.fillStyle = '#3f5fd0'
  x.fillRect(0, 0, 128, 128)
  x.fillStyle = '#4a6be0'
  for (let i = 0; i < 4; i++) x.fillRect(i * 32, 0, 16, 128)
  const t = new CanvasTexture(c)
  t.wrapS = t.wrapT = RepeatWrapping
  t.repeat.set(14, 14)
  t.colorSpace = SRGBColorSpace
  // Pared con el agujero justo donde está el hueco.
  const s = new Shape()
  s.moveTo(-30, -30)
  s.lineTo(40, -30)
  s.lineTo(40, 45)
  s.lineTo(-30, 45)
  s.closePath()
  const h = new Shape()
  h.moveTo(-0.1, -0.1)
  h.lineTo(-0.1, H + 0.1)
  h.lineTo(W + 0.1, H + 0.1)
  h.lineTo(W + 0.1, -0.1)
  h.closePath()
  s.holes.push(h)
  const geo = new ShapeGeometry(s)
  const uv = geo.attributes.uv
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 70, uv.getY(i) / 70)
  const wall = new Mesh(geo, new MeshStandardMaterial({ map: t, roughness: 0.95 }))
  wall.position.z = -0.01
  wall.receiveShadow = true
  wall.renderOrder = -12
  // Mientras se apunta, la pared está entera.
  const plug = new Mesh(new PlaneGeometry(W + 0.2, H + 0.2), new MeshStandardMaterial({ map: t.clone(), roughness: 0.95 }))
  const pt = (plug.material as MeshStandardMaterial).map!
  pt.repeat.set((14 * (W + 0.2)) / 70, (14 * (H + 0.2)) / 70)
  pt.offset.set(14 * (-0.1 / 70) + 14 * 100, 14 * (-0.1 / 70) + 14 * 100)
  plug.position.set(W / 2, H / 2, -0.01)
  plug.name = 'tapa'
  plug.receiveShadow = true
  g.add(plug)
  const zoc = new Mesh(new BoxGeometry(70, 1, 0.3), new MeshStandardMaterial({ color: '#f3efe8', roughness: 0.7 }))
  zoc.position.set(5, -3.2, 0.1)
  g.add(wall, zoc)
  return g
}

