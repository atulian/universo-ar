// Ciudad en ruinas sobre la mesa: se construye a partir del mapa compartido (misma semilla en
// todos los teléfonos), con geometría fusionada para dibujarla en pocas llamadas.
// Escala real: el mapa típico mide 0,9 × 0,6 m; un edificio mide entre 4 y 16 cm.

import {
  Box3,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  RepeatWrapping,
  SRGBColorSpace,
  Sprite,
  SpriteMaterial,
  Vector3,
  type Material,
  type Object3D,
  type Texture,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { setAdditive } from '../../engine/fx/blending'
import { glowTexture } from '../../engine/fx/textures'
import { loadGLTF } from '../../engine/assets'
import { BARRICADE_HP, EXPLOSIVE, PLAZA_RADIUS, mulberry32, type CityMap, type Obstacle } from '../../../shared/zombies'

// ───────────── Texturas pintadas en canvas ─────────────

const texCache = new Map<string, CanvasTexture>()

function paint(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true): CanvasTexture {
  const hit = texCache.get(key)
  if (hit) return hit
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d')!)
  const t = new CanvasTexture(c)
  t.wrapS = t.wrapT = RepeatWrapping
  if (srgb) t.colorSpace = SRGBColorSpace
  t.anisotropy = 4
  texCache.set(key, t)
  return t
}

/** Fachada: grilla de ventanas (gris, se tiñe con el color del edificio). */
function facadeTexture(): Texture {
  return paint('facade', 256, 256, (g) => {
    const r = mulberry32(7)
    g.fillStyle = '#d8d8d8'
    g.fillRect(0, 0, 256, 256)
    // Manchas de suciedad y hollín.
    for (let i = 0; i < 90; i++) {
      g.fillStyle = `rgba(40,36,32,${0.04 + r() * 0.08})`
      const x = r() * 256
      const y = r() * 256
      g.beginPath()
      g.ellipse(x, y, 6 + r() * 26, 4 + r() * 18, 0, 0, Math.PI * 2)
      g.fill()
    }
    // 8 × 8 ventanas por celda de textura.
    for (let j = 0; j < 8; j++) {
      // Cornisa entre pisos.
      g.fillStyle = 'rgba(0,0,0,0.18)'
      g.fillRect(0, j * 32 + 29, 256, 3)
      for (let i = 0; i < 8; i++) {
        const x = i * 32 + 7
        const y = j * 32 + 7
        const broken = r() < 0.18
        g.fillStyle = broken ? '#15140f' : '#2b3140'
        g.fillRect(x, y, 18, 18)
        g.fillStyle = 'rgba(255,255,255,0.12)'
        g.fillRect(x, y, 18, 3)
        g.strokeStyle = 'rgba(0,0,0,0.35)'
        g.lineWidth = 2
        g.strokeRect(x, y, 18, 18)
        if (broken) {
          g.strokeStyle = 'rgba(200,210,220,0.35)'
          g.lineWidth = 1
          g.beginPath()
          g.moveTo(x + 2, y + 2)
          g.lineTo(x + 9 + r() * 6, y + 10)
          g.lineTo(x + 16, y + 4)
          g.stroke()
        }
      }
    }
  })
}

/** Ventanas encendidas (luz cálida de sobrevivientes) para el mapa emisivo. */
function facadeGlow(): Texture {
  return paint('facade-glow', 256, 256, (g) => {
    const r = mulberry32(11)
    g.fillStyle = '#000'
    g.fillRect(0, 0, 256, 256)
    for (let j = 0; j < 8; j++) {
      for (let i = 0; i < 8; i++) {
        if (r() > 0.11) continue
        const x = i * 32 + 7
        const y = j * 32 + 7
        const grad = g.createLinearGradient(x, y, x, y + 18)
        grad.addColorStop(0, '#ffcf7a')
        grad.addColorStop(1, '#ff8a2a')
        g.fillStyle = grad
        g.fillRect(x + 1, y + 1, 16, 16)
      }
    }
  })
}

function asphaltTexture(): Texture {
  return paint('asphalt', 256, 256, (g) => {
    const r = mulberry32(3)
    g.fillStyle = '#3a3b40'
    g.fillRect(0, 0, 256, 256)
    const img = g.getImageData(0, 0, 256, 256)
    for (let i = 0; i < img.data.length; i += 4) {
      const n = (r() - 0.5) * 26
      img.data[i] += n
      img.data[i + 1] += n
      img.data[i + 2] += n
    }
    g.putImageData(img, 0, 0)
    // Grietas.
    g.strokeStyle = 'rgba(10,10,12,0.75)'
    for (let k = 0; k < 9; k++) {
      g.lineWidth = 0.8 + r() * 1.4
      g.beginPath()
      let x = r() * 256
      let y = r() * 256
      g.moveTo(x, y)
      for (let s = 0; s < 7; s++) {
        x += (r() - 0.5) * 40
        y += (r() - 0.5) * 40
        g.lineTo(x, y)
      }
      g.stroke()
    }
    // Manchas de aceite.
    for (let k = 0; k < 6; k++) {
      g.fillStyle = `rgba(15,14,18,${0.25 + r() * 0.25})`
      g.beginPath()
      g.ellipse(r() * 256, r() * 256, 8 + r() * 20, 5 + r() * 12, r() * 3, 0, Math.PI * 2)
      g.fill()
    }
  })
}

function concreteTexture(): Texture {
  return paint('concrete', 256, 256, (g) => {
    const r = mulberry32(5)
    g.fillStyle = '#77736c'
    g.fillRect(0, 0, 256, 256)
    const img = g.getImageData(0, 0, 256, 256)
    for (let i = 0; i < img.data.length; i += 4) {
      const n = (r() - 0.5) * 18
      img.data[i] += n
      img.data[i + 1] += n
      img.data[i + 2] += n
    }
    g.putImageData(img, 0, 0)
    // Baldosas de vereda.
    g.strokeStyle = 'rgba(30,28,26,0.35)'
    g.lineWidth = 1.5
    for (let k = 0; k <= 256; k += 32) {
      g.beginPath()
      g.moveTo(k, 0)
      g.lineTo(k, 256)
      g.moveTo(0, k)
      g.lineTo(256, k)
      g.stroke()
    }
    for (let k = 0; k < 40; k++) {
      g.fillStyle = `rgba(50,60,30,${0.1 + r() * 0.2})`
      g.fillRect(r() * 256, r() * 256, 2 + r() * 6, 1 + r() * 3)
    }
  })
}

function plazaTexture(): Texture {
  return paint('plaza', 512, 512, (g) => {
    const r = mulberry32(9)
    g.fillStyle = '#5d5953'
    g.fillRect(0, 0, 512, 512)
    // Adoquines en anillos concéntricos.
    for (let ring = 0; ring < 16; ring++) {
      const rad = 256 - ring * 16
      const n = Math.max(6, Math.floor((rad * Math.PI * 2) / 22))
      for (let k = 0; k < n; k++) {
        const a0 = (k / n) * Math.PI * 2
        const a1 = ((k + 0.92) / n) * Math.PI * 2
        const shade = 80 + Math.floor(r() * 40)
        g.fillStyle = `rgb(${shade},${shade - 4},${shade - 10})`
        g.beginPath()
        g.arc(256, 256, rad - 1, a0, a1)
        g.arc(256, 256, rad - 14, a1, a0, true)
        g.closePath()
        g.fill()
      }
    }
  })
}

function containerTexture(): Texture {
  return paint('container', 128, 64, (g) => {
    g.fillStyle = '#bdbdbd'
    g.fillRect(0, 0, 128, 64)
    for (let x = 0; x < 128; x += 6) {
      g.fillStyle = 'rgba(0,0,0,0.22)'
      g.fillRect(x, 0, 2, 64)
      g.fillStyle = 'rgba(255,255,255,0.18)'
      g.fillRect(x + 3, 0, 1, 64)
    }
    const r = mulberry32(13)
    for (let k = 0; k < 30; k++) {
      g.fillStyle = `rgba(110,55,20,${0.15 + r() * 0.3})`
      g.fillRect(r() * 128, r() * 64, 2 + r() * 8, 2 + r() * 10)
    }
  })
}

// ───────────── Geometría fusionada con colores por vértice ─────────────

class Batch {
  private geos: BufferGeometry[] = []
  add(geo: BufferGeometry, m: Matrix4, color: Color | string, uvScale?: [number, number]): void {
    const g = geo.index ? geo.toNonIndexed() : geo.clone()
    if (uvScale && g.attributes.uv) {
      const uv = g.attributes.uv
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * uvScale[0], uv.getY(i) * uvScale[1])
    }
    g.applyMatrix4(m)
    const c = new Color(color)
    const n = g.attributes.position.count
    const col = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      col[i * 3] = c.r
      col[i * 3 + 1] = c.g
      col[i * 3 + 2] = c.b
    }
    g.setAttribute('color', new Float32BufferAttribute(col, 3))
    if (!g.attributes.uv) g.setAttribute('uv', new Float32BufferAttribute(new Float32Array(n * 2), 2))
    this.geos.push(g)
  }
  get empty(): boolean {
    return this.geos.length === 0
  }
  build(): BufferGeometry {
    const g = mergeGeometries(this.geos, false)!
    g.computeBoundingSphere()
    for (const x of this.geos) x.dispose()
    this.geos = []
    return g
  }
}

const M = new Matrix4()
const Q = new Quaternion()
const UPV = new Vector3(0, 1, 0)
function at(x: number, y: number, z: number, rotY = 0, sx = 1, sy = 1, sz = 1): Matrix4 {
  Q.setFromAxisAngle(UPV, rotY)
  return M.compose(new Vector3(x, y, z), Q, new Vector3(sx, sy, sz))
}

/** Caja con UV en metros (las ventanas mantienen su tamaño en cualquier edificio). */
function wallsGeometry(w: number, h: number, d: number, cell: number): BufferGeometry {
  const g = new BoxGeometry(w, h, d)
  const uv = g.attributes.uv
  // Orden de caras de BoxGeometry: +x, -x, +y, -y, +z, -z (4 vértices cada una).
  const dims: [number, number][] = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ]
  for (let f = 0; f < 6; f++) {
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v
      uv.setXY(i, (uv.getX(i) * dims[f][0]) / cell, (uv.getY(i) * dims[f][1]) / cell)
    }
  }
  return g
}

const BUILDING_COLORS = ['#b9a58e', '#8f9aa6', '#a88471', '#c2b8a0', '#7f8c7a', '#9c8fa3']
const CAR_COLORS = ['#a3342c', '#2c5d8f', '#c9a227', '#4b6b3a', '#d8d4cc', '#3a3a40']
const CONTAINER_COLORS = ['#b5482e', '#2f6f8f', '#3d7a43', '#b08a2c']

export interface CityView {
  root: Group
  /** Barricadas (para mostrar daño y caídas). */
  barricades: Map<number, { group: Group; obstacle: Obstacle; hp: number }>
  /** Tachos con fuego y faroles: posiciones para efectos ambientales. */
  fires: Vector3[]
  lamps: Vector3[]
  ruins: Vector3[]
  /** Garrafas y autos explosivos: posición (para los efectos) y si siguen enteros. */
  explosives: Map<number, { kind: 'tank' | 'car'; pos: Vector3; alive: boolean; hp: number }>
  /** Garrafa o auto intacto bajo el dedo (rayo en coordenadas del área), el más cercano. */
  pickExplosive(origin: Vector3, dir: Vector3): Vector3 | null
  /** Muestra un explosivo entero, dañado (titila) o ya estallado (chatarra quemada). */
  setExplosive(id: number, hpPct: number): void
  update(t: number): void
  dispose(): void
}

/** Autos de Quaternius (CC0) para los obstáculos, según su variante. */
const CAR_MODELS = ['auto-1', 'taxi', 'auto-2', 'camioneta', 'deportivo', 'auto-policia']

/** Copia de un nodo del archivo de la ciudad, escalado para que su lado más largo mida `size`. */
function placeModel(src: Object3D, size: number, axis: 'len' | 'height' = 'len'): Group {
  const g = new Group()
  const inst = src.clone(true)
  inst.position.set(0, 0, 0)
  inst.updateMatrixWorld(true)
  const b = new Box3().setFromObject(inst)
  const dims = new Vector3()
  b.getSize(dims)
  const ref = axis === 'height' ? dims.y : Math.max(dims.x, dims.z)
  const k = size / Math.max(1e-6, ref)
  inst.scale.multiplyScalar(k)
  inst.position.set(-((b.min.x + b.max.x) / 2) * k, -b.min.y * k, -((b.min.z + b.max.z) / 2) * k)
  // Si el modelo es más largo en X, se gira para que el largo quede en Z.
  if (axis === 'len' && dims.x > dims.z) {
    const pivot = new Group()
    pivot.add(inst)
    pivot.rotation.y = Math.PI / 2
    g.add(pivot)
  } else g.add(inst)
  g.traverse((o) => {
    const m = o as Mesh
    if (m.isMesh) {
      m.castShadow = true
      m.receiveShadow = true
    }
  })
  return g
}

export function buildCity(map: CityMap): CityView {
  const root = new Group()
  root.name = 'city'
  const r = mulberry32(map.seed ^ 0x5bd1)
  const hx = map.w / 2
  const hz = map.d / 2

  // ── Piso: vereda/hormigón, calles de asfalto, plaza ──
  const groundMat = new MeshStandardMaterial({ map: concreteTexture(), roughness: 0.95, metalness: 0 })
  groundMat.map!.repeat.set(map.w / 0.08, map.d / 0.08)
  const ground = new Mesh(new BoxGeometry(map.w, 0.003, map.d), groundMat)
  ground.position.y = -0.0012
  ground.receiveShadow = true
  root.add(ground)

  const roads = new Batch()
  const plane = new BoxGeometry(1, 0.0006, 1)
  for (const s of map.streets) {
    roads.add(plane, at(s.x, 0.0004, s.z, 0, s.w, 1, s.d), '#ffffff', [s.w / 0.12, s.d / 0.12])
  }
  const asphalt = new MeshStandardMaterial({ map: asphaltTexture(), roughness: 0.88, vertexColors: true })
  const roadMesh = new Mesh(roads.build(), asphalt)
  roadMesh.receiveShadow = true
  root.add(roadMesh)

  // Marcas viales: líneas discontinuas en las avenidas y sendas peatonales cerca de la plaza.
  const marks = new Batch()
  const mark = new BoxGeometry(1, 0.0004, 1)
  for (const s of map.streets) {
    const alongX = s.w > s.d
    const len = alongX ? s.w : s.d
    const width = alongX ? s.d : s.w
    if (width < 0.045) continue
    for (let t = -len / 2 + 0.02; t < len / 2 - 0.02; t += 0.03) {
      if (Math.abs(t) < PLAZA_RADIUS + 0.02) continue
      const x = alongX ? t : s.x
      const z = alongX ? s.z : t
      marks.add(mark, at(x, 0.0009, z, 0, alongX ? 0.014 : 0.0018, 1, alongX ? 0.0018 : 0.014), '#e7c64a')
    }
    // Senda peatonal antes de la plaza.
    for (const sign of [-1, 1]) {
      const t0 = sign * (PLAZA_RADIUS + 0.035)
      for (let k = -2; k <= 2; k++) {
        const off = k * (width / 5.5)
        marks.add(mark, at(alongX ? t0 : s.x + off, 0.0009, alongX ? s.z + off : t0, 0, alongX ? 0.012 : 0.0045, 1, alongX ? 0.0045 : 0.012), '#e9e6df')
      }
    }
  }
  if (!marks.empty) root.add(new Mesh(marks.build(), new MeshStandardMaterial({ vertexColors: true, roughness: 0.7 })))

  const plaza = new Mesh(
    new CylinderGeometry(PLAZA_RADIUS + 0.045, PLAZA_RADIUS + 0.045, 0.0012, 48),
    new MeshStandardMaterial({ map: plazaTexture(), roughness: 0.9 }),
  )
  plaza.position.y = 0.0006
  plaza.receiveShadow = true
  root.add(plaza)

  // Borde del tablero: cordón bajo, como una maqueta sobre la mesa.
  const rim = new Batch()
  const rimGeo = new BoxGeometry(1, 1, 1)
  const RIM_H = 0.005
  rim.add(rimGeo, at(0, RIM_H / 2, -hz - 0.004, 0, map.w + 0.016, RIM_H, 0.008), '#2a2622')
  rim.add(rimGeo, at(0, RIM_H / 2, hz + 0.004, 0, map.w + 0.016, RIM_H, 0.008), '#2a2622')
  rim.add(rimGeo, at(-hx - 0.004, RIM_H / 2, 0, 0, 0.008, RIM_H, map.d), '#2a2622')
  rim.add(rimGeo, at(hx + 0.004, RIM_H / 2, 0, 0, 0.008, RIM_H, map.d), '#2a2622')

  // ── Edificios ──
  const walls = new Batch()
  const details = new Batch()
  const box = new BoxGeometry(1, 1, 1)
  const cyl = new CylinderGeometry(0.5, 0.5, 1, 12)
  const ruins: Vector3[] = []
  const fires: Vector3[] = []
  const lamps: Vector3[] = []
  const barricades = new Map<number, { group: Group; obstacle: Obstacle; hp: number }>()
  const cars = new Batch()
  const containers = new Batch()
  const carObs: Obstacle[] = []

  for (const o of map.obstacles) {
    switch (o.kind) {
      case 'building': {
        const ruined = o.v >= 10
        const base = new Color(BUILDING_COLORS[o.v % BUILDING_COLORS.length])
        if (ruined) base.lerp(new Color('#3c3530'), 0.45)
        const geo = wallsGeometry(o.w, o.h, o.d, 0.032)
        // Desfase aleatorio de la textura: cada edificio con su patrón de ventanas.
        const uv = geo.attributes.uv
        const ou = Math.floor(r() * 8) / 8
        const ov = Math.floor(r() * 8) / 8
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) + ou, uv.getY(i) + ov)
        walls.add(geo, at(o.x, o.h / 2, o.z), base)
        geo.dispose()
        // Planta baja más oscura (locales con persianas).
        details.add(box, at(o.x, 0.006, o.z, 0, o.w + 0.0015, 0.012, o.d + 0.0015), base.clone().multiplyScalar(0.55))
        // Techo: azotea con parapeto.
        details.add(box, at(o.x, o.h + 0.0012, o.z, 0, o.w + 0.002, 0.0024, o.d + 0.002), base.clone().multiplyScalar(0.7))
        details.add(box, at(o.x, o.h + 0.0026, o.z, 0, o.w - 0.004, 0.0008, o.d - 0.004), '#4a4640')
        if (ruined) {
          // Columnas y muros quebrados que asoman del último piso.
          const n = 2 + Math.floor(r() * 3)
          for (let k = 0; k < n; k++) {
            const px = o.x + (r() - 0.5) * (o.w - 0.006)
            const pz = o.z + (r() - 0.5) * (o.d - 0.006)
            const ph = 0.01 + r() * 0.03
            details.add(box, at(px, o.h + ph / 2, pz, r() * 0.4, 0.004 + r() * 0.006, ph, 0.004 + r() * 0.006), base.clone().multiplyScalar(0.8))
          }
          ruins.push(new Vector3(o.x, o.h + 0.01, o.z))
        } else {
          // Equipos de aire, tanques de agua y antenas.
          const n = Math.floor(r() * 3)
          for (let k = 0; k < n; k++) {
            const px = o.x + (r() - 0.5) * (o.w - 0.012)
            const pz = o.z + (r() - 0.5) * (o.d - 0.012)
            details.add(box, at(px, o.h + 0.0045, pz, 0, 0.007, 0.005, 0.006), '#9aa0a6')
          }
          if (r() < 0.45) {
            const px = o.x + (r() - 0.5) * (o.w - 0.016)
            const pz = o.z + (r() - 0.5) * (o.d - 0.016)
            details.add(cyl, at(px, o.h + 0.009, pz, 0, 0.009, 0.01, 0.009), '#6d4c35')
            details.add(cyl, at(px, o.h + 0.0035, pz, 0, 0.002, 0.005, 0.002), '#333')
          }
          if (r() < 0.35) details.add(cyl, at(o.x + o.w * 0.3, o.h + 0.014, o.z - o.d * 0.25, 0, 0.0008, 0.026, 0.0008), '#2c2c30')
        }
        break
      }
      case 'ruin': {
        // Paredes derrumbadas y montañas de escombros (bajas: se puede disparar por encima).
        const col = new Color('#6e655b')
        const n = 5 + Math.floor(r() * 5)
        for (let k = 0; k < n; k++) {
          const px = o.x + (r() - 0.5) * o.w
          const pz = o.z + (r() - 0.5) * o.d
          const s = 0.006 + r() * 0.016
          details.add(box, at(px, s * 0.3, pz, r() * 3, s, s * 0.6, s * (0.6 + r())), col.clone().multiplyScalar(0.7 + r() * 0.4))
        }
        // Un trozo de pared en pie.
        const vertical = r() < 0.5
        details.add(
          box,
          at(o.x + (r() - 0.5) * o.w * 0.5, o.h / 2, o.z + (r() - 0.5) * o.d * 0.5, 0, vertical ? 0.004 : o.w * 0.6, o.h, vertical ? o.d * 0.6 : 0.004),
          col.clone().multiplyScalar(0.85),
        )
        ruins.push(new Vector3(o.x, 0.01, o.z))
        break
      }
      case 'car': {
        carObs.push(o)
        const c = new Color(CAR_COLORS[o.v % CAR_COLORS.length]).multiplyScalar(0.75)
        const long = o.w > o.d
        const L = long ? o.w : o.d
        const W = long ? o.d : o.w
        const rot = (long ? 0 : Math.PI / 2) + o.rot
        // Carrocería, cabina, vidrios y ruedas.
        const m = new Matrix4()
        const add = (geo: BufferGeometry, lx: number, ly: number, lz: number, sx: number, sy: number, sz: number, color: Color | string, rx = 0) => {
          const local = new Matrix4().compose(
            new Vector3(lx, ly, lz),
            new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), rx),
            new Vector3(sx, sy, sz),
          )
          m.copy(at(o.x, 0, o.z, rot)).multiply(local)
          cars.add(geo, m, color)
        }
        add(box, 0, 0.0055, 0, L, 0.006, W, c)
        add(box, -L * 0.05, 0.0105, 0, L * 0.5, 0.005, W * 0.86, c.clone().multiplyScalar(0.85))
        add(box, -L * 0.05, 0.0105, 0, L * 0.52, 0.0035, W * 0.88, '#1d2430')
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(cyl, sx * L * 0.32, 0.0028, sz * W * 0.45, 0.0056, 0.003, 0.0056, '#141414', Math.PI / 2)
        break
      }
      case 'container': {
        const c = CONTAINER_COLORS[o.v % CONTAINER_COLORS.length]
        containers.add(box, at(o.x, o.h / 2, o.z, 0, o.w, o.h, o.d), c, [Math.max(o.w, o.d) / 0.03, 1])
        // Tapa con borde, un poco más oscura.
        containers.add(box, at(o.x, o.h + 0.0006, o.z, 0, o.w + 0.001, 0.0012, o.d + 0.001), new Color(c).multiplyScalar(0.75))
        break
      }
      case 'barricade': {
        const group = buildBarricade(o)
        root.add(group)
        barricades.set(o.id, { group, obstacle: o, hp: BARRICADE_HP })
        break
      }
      case 'rubble':
        details.add(box, at(o.x, o.h / 2, o.z, r(), o.w, o.h, o.d), '#5d554c')
        break
    }
  }

  // ── Detalles urbanos ──
  for (const p of map.props) {
    switch (p.kind) {
      case 'lamp':
        lamps.push(new Vector3(p.x, 0.031, p.z))
        break
      case 'barrel':
        if (p.v !== 2) fires.push(new Vector3(p.x, 0.013, p.z))
        break
      case 'hydrant':
        details.add(cyl, at(p.x, 0.003, p.z, 0, 0.004, 0.006, 0.004), '#b8322b')
        details.add(cyl, at(p.x, 0.0065, p.z, 0, 0.003, 0.002, 0.003), '#b8322b')
        break
      case 'sign':
        break
      case 'debris': {
        for (let k = 0; k < 4; k++) {
          const s = 0.003 + r() * 0.006
          details.add(box, at(p.x + (r() - 0.5) * 0.02, s * 0.3, p.z + (r() - 0.5) * 0.02, r() * 3, s, s * 0.5, s), '#4d4740')
        }
        break
      }
    }
  }

  // Bocas de alcantarilla en las entradas: de ahí salen los zombies.
  for (const g of map.gates) {
    details.add(cyl, at(g.x, 0.0007, g.z, 0, 0.022, 0.0012, 0.022), '#1c1d1f')
    details.add(cyl, at(g.x, 0.0011, g.z, 0, 0.016, 0.0008, 0.016), '#0a1405')
  }

  const wallMat = new MeshStandardMaterial({
    map: facadeTexture(),
    emissiveMap: facadeGlow(),
    emissive: new Color('#ffb060'),
    emissiveIntensity: 1.3,
    roughness: 0.85,
    vertexColors: true,
  })
  const wallMesh = new Mesh(walls.build(), wallMat)
  wallMesh.castShadow = true
  wallMesh.receiveShadow = true
  root.add(wallMesh)
  const detailMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })
  const detailMesh = new Mesh(details.build(), detailMat)
  detailMesh.castShadow = true
  detailMesh.receiveShadow = true
  root.add(detailMesh)
  const rimMesh = new Mesh(rim.build(), detailMat)
  rimMesh.receiveShadow = true
  root.add(rimMesh)
  // Autos simples mientras carga el archivo de modelos (y si no carga).
  let carMesh: Mesh | null = null
  if (!cars.empty) {
    carMesh = new Mesh(cars.build(), new MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.35 }))
    carMesh.castShadow = true
    carMesh.receiveShadow = true
    root.add(carMesh)
  }

  // ── Explosivos: garrafas y autos ──
  const explosives = new Map<number, { kind: 'tank' | 'car'; pos: Vector3; alive: boolean; hp: number }>()
  const exGroups = new Map<number, Group>()
  const burnt = new MeshStandardMaterial({ color: '#1d1a18', roughness: 1, metalness: 0.1 })
  const tankFallback = new Mesh(new CylinderGeometry(0.0055, 0.0055, EXPLOSIVE.tank.h, 12), new MeshStandardMaterial({ color: '#c8c8c8', roughness: 0.5 }))
  tankFallback.position.y = EXPLOSIVE.tank.h / 2
  for (const e of map.explosives) {
    explosives.set(e.id, { kind: e.kind, pos: new Vector3(e.x, e.kind === 'car' ? 0.012 : EXPLOSIVE.tank.h * 0.6, e.z), alive: true, hp: 100 })
    if (e.kind !== 'tank') continue
    const g = new Group()
    g.position.set(e.x, 0, e.z)
    g.rotation.y = r() * 6.28
    g.add(tankFallback.clone())
    root.add(g)
    exGroups.set(e.id, g)
  }
  const carGroups = new Map<number, Group>()
  // Cinta de peligro roja bajo cada garrafa: se ve a distancia que eso explota.
  const ringMat = new MeshBasicMaterial({ color: '#ff3b1f', transparent: true, opacity: 0.55, depthWrite: false })
  const ringGeo = new CylinderGeometry(0.011, 0.011, 0.0006, 20, 1, true)
  for (const g of exGroups.values()) {
    const ring = new Mesh(ringGeo, ringMat)
    ring.position.y = 0.0008
    g.add(ring)
  }

  let disposed = false
  void loadGLTF('models/ciudad.glb')
    .then((gltf) => {
      if (disposed) return
      const node = (name: string) => gltf.scene.getObjectByName(name)
      // Autos.
      const carNodes = CAR_MODELS.map(node).filter((n): n is Object3D => !!n)
      if (carNodes.length) {
        if (carMesh) {
          root.remove(carMesh)
          carMesh.geometry.dispose()
        }
        for (const o of carObs) {
          const long = o.w > o.d
          const L = long ? o.w : o.d
          const g = placeModel(carNodes[o.v % carNodes.length], L * 1.05)
          g.position.set(o.x, 0, o.z)
          g.rotation.y = (long ? Math.PI / 2 : 0) + o.rot
          root.add(g)
          carGroups.set(o.id, g)
        }
        for (const e of map.explosives) {
          if (e.kind === 'car' && e.ob !== undefined && carGroups.has(e.ob)) exGroups.set(e.id, carGroups.get(e.ob)!)
        }
      }
      // Garrafas.
      const tank = node('garrafa')
      if (tank) {
        for (const e of map.explosives) {
          if (e.kind !== 'tank') continue
          const g = exGroups.get(e.id)
          if (!g) continue
          g.remove(g.children[0])
          g.add(placeModel(tank, EXPLOSIVE.tank.h, 'height'))
        }
      }
      // Faroles, carteles, tachos y conos.
      const lamp = node('farol')
      const stop = node('pare')
      const light = node('semaforo')
      const can = node('tacho')
      const cone = node('cono')
      for (const p of map.props) {
        let src: Object3D | undefined
        let h = 0
        if (p.kind === 'lamp') {
          src = lamp
          h = 0.034
        } else if (p.kind === 'sign') {
          src = p.v === 0 && light ? light : stop
          h = 0.026
        } else if (p.kind === 'barrel') {
          src = can
          h = 0.013
        } else if (p.kind === 'debris') {
          src = cone
          h = 0.009
        }
        if (!src) continue
        const g = placeModel(src, h, 'height')
        g.position.set(p.x, 0, p.z)
        g.rotation.y = p.rot
        root.add(g)
      }
    })
    .catch(() => undefined)
  if (!containers.empty) {
    const cm = new Mesh(containers.build(), new MeshStandardMaterial({ map: containerTexture(), vertexColors: true, roughness: 0.7, metalness: 0.3 }))
    cm.castShadow = true
    cm.receiveShadow = true
    root.add(cm)
  }

  // Brillos de faroles (algunos titilan) y de los tachos con fuego.
  const glows: { s: Sprite; base: number; flicker: number; phase: number }[] = []
  const lampMat = setAdditive(new SpriteMaterial({ map: glowTexture(), color: new Color('#ffd9a0'), opacity: 0.75 }))
  for (const p of lamps) {
    const s = new Sprite(lampMat.clone())
    s.position.copy(p)
    s.scale.setScalar(0.03)
    root.add(s)
    glows.push({ s, base: 0.75, flicker: r() < 0.3 ? 1 : 0, phase: r() * 10 })
  }
  const fireMat = setAdditive(new SpriteMaterial({ map: glowTexture(), color: new Color('#ff8a2a'), opacity: 0.8 }))
  for (const p of fires) {
    const s = new Sprite(fireMat.clone())
    s.position.copy(p).add(new Vector3(0, 0.004, 0))
    s.scale.setScalar(0.035)
    root.add(s)
    glows.push({ s, base: 0.8, flicker: 2, phase: r() * 10 })
  }

  const blink: { g: Group; id: number }[] = []
  return {
    root,
    barricades,
    fires,
    lamps,
    ruins,
    explosives,
    pickExplosive(origin: Vector3, dir: Vector3) {
      let best: Vector3 | null = null
      let bestT = Infinity
      for (const ex of explosives.values()) {
        if (!ex.alive) continue
        // Generoso a propósito: en un teléfono el dedo tapa el objetivo.
        const r = ex.kind === 'car' ? 0.026 : 0.016
        const t = ex.pos.clone().sub(origin).dot(dir)
        if (t <= 0 || t >= bestT) continue
        const c = origin.clone().addScaledVector(dir, t)
        if (c.distanceTo(ex.pos) < r) {
          bestT = t
          best = ex.pos
        }
      }
      return best ? best.clone() : null
    },
    setExplosive(id: number, hpPct: number) {
      const ex = explosives.get(id)
      if (!ex) return
      const alive = hpPct > 0
      ex.hp = hpPct
      const g = exGroups.get(id)
      if (ex.alive === alive) {
        if (alive && hpPct < 100 && g && !blink.some((b) => b.id === id)) blink.push({ g, id })
        return
      }
      ex.alive = alive
      if (!g) return
      if (ex.kind === 'tank') {
        g.visible = alive
        g.scale.setScalar(alive ? 0.01 : 1)
        if (alive) blink.push({ g, id })
      } else if (!alive) {
        // Auto estallado: chatarra negra que sigue humeando.
        g.traverse((o) => {
          const m = o as Mesh
          if (m.isMesh) m.material = burnt
        })
        g.position.y = -0.002
        g.rotation.z = (r() - 0.5) * 0.25
        fires.push(ex.pos.clone().setY(0.016))
      }
    },
    update(t: number) {
      // Garrafas que reaparecen (crecen) o están dañadas (titilan en rojo).
      for (let i = blink.length - 1; i >= 0; i--) {
        const b = blink[i]
        const ex = explosives.get(b.id)!
        if (ex.kind === 'tank' && b.g.scale.x < 1) b.g.scale.setScalar(Math.min(1, b.g.scale.x + 0.05))
        const hurt = ex.alive && ex.hp < 100
        b.g.traverse((o) => {
          const m = o as Mesh
          if (!m.isMesh) return
          const mat = m.material as MeshStandardMaterial
          if (!mat.isMeshStandardMaterial || mat === burnt) return
          if (!mat.userData.own) {
            m.material = mat.clone()
            ;(m.material as Material).userData.own = true
          }
          const own = m.material as MeshStandardMaterial
          own.emissive.set('#ff2a10')
          own.emissiveIntensity = hurt ? 0.35 + 0.35 * Math.sin(t * 18) : 0
        })
        if (!hurt && (ex.kind !== 'tank' || b.g.scale.x >= 1)) blink.splice(i, 1)
      }
      for (const g of glows) {
        const m = g.s.material as SpriteMaterial
        if (g.flicker === 1) m.opacity = Math.sin(t * 13 + g.phase) > 0.85 || Math.sin(t * 3.1 + g.phase) > 0.97 ? 0.1 : g.base
        else if (g.flicker === 2) {
          const k = 0.75 + 0.25 * Math.sin(t * 17 + g.phase) * Math.sin(t * 7.3 + g.phase * 2)
          m.opacity = g.base * k
          g.s.scale.setScalar(0.03 + 0.008 * k)
        }
      }
    },
    dispose() {
      disposed = true
      root.traverse((o) => {
        const mesh = o as Mesh
        if (mesh.isMesh) mesh.geometry.dispose()
      })
      box.dispose()
      cyl.dispose()
      plane.dispose()
      mark.dispose()
      rimGeo.dispose()
    },
  }
}

/** Barricada: bolsas de arena con caballetes de madera y cinta de peligro. */
function buildBarricade(o: Obstacle): Group {
  const g = new Group()
  g.position.set(o.x, 0, o.z)
  const along = o.w > o.d ? 0 : Math.PI / 2
  const L = Math.max(o.w, o.d)
  const bag = new MeshStandardMaterial({ color: '#a8946a', roughness: 1 })
  const wood = new MeshStandardMaterial({ color: '#7a5634', roughness: 0.9 })
  const stripe = new MeshStandardMaterial({ color: '#e7b923', roughness: 0.6, emissive: new Color('#3a2a00') })
  const geo = new BoxGeometry(1, 1, 1)
  const inner = new Group()
  inner.rotation.y = along
  const n = Math.max(3, Math.round(L / 0.007))
  for (let row = 0; row < 2; row++) {
    for (let k = 0; k < n - row; k++) {
      const b = new Mesh(geo, bag)
      b.scale.set(0.0072, 0.004, 0.006)
      b.position.set(-L / 2 + 0.0036 + (k + row * 0.5) * (L / n), 0.002 + row * 0.0038, 0)
      b.rotation.y = (k % 2) * 0.15
      b.castShadow = true
      inner.add(b)
    }
  }
  for (const s of [-1, 1]) {
    const post = new Mesh(geo, wood)
    post.scale.set(0.0016, 0.014, 0.0016)
    post.position.set(s * (L / 2 - 0.002), 0.007, -0.004)
    post.castShadow = true
    inner.add(post)
  }
  const tape = new Mesh(geo, stripe)
  tape.scale.set(L, 0.0018, 0.0012)
  tape.position.set(0, 0.012, -0.004)
  inner.add(tape)
  g.add(inner)
  return g
}

// ───────────── Pozo de infección ─────────────

export interface PitView {
  root: Group
  setInfection(v: number): void
  update(t: number, dt: number): void
  dispose(): void
}

/** Cráter con energía oscura que gira; la mancha de corrupción crece con la infección. */
export function buildPit(radius: number): PitView {
  const root = new Group()
  const crater = new Mesh(
    new CylinderGeometry(radius * 1.05, radius * 0.75, 0.004, 40, 1, true),
    new MeshStandardMaterial({ color: '#1a1020', roughness: 1, side: 2 }),
  )
  crater.position.y = 0.001
  root.add(crater)
  const lip = new Mesh(new CylinderGeometry(radius * 1.12, radius * 1.12, 0.0025, 40), new MeshStandardMaterial({ color: '#2a2230', roughness: 0.95 }))
  lip.position.y = 0.0012
  lip.receiveShadow = true
  root.add(lip)

  const swirlTex = paint('pit-swirl', 256, 256, (g) => {
    const grad = g.createRadialGradient(128, 128, 4, 128, 128, 128)
    grad.addColorStop(0, '#ffffff')
    grad.addColorStop(0.35, '#b26bff')
    grad.addColorStop(0.7, '#3d0f66')
    grad.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = grad
    g.fillRect(0, 0, 256, 256)
    g.globalCompositeOperation = 'lighter'
    for (let k = 0; k < 5; k++) {
      g.strokeStyle = `rgba(150,255,120,${0.35 - k * 0.05})`
      g.lineWidth = 6 - k
      g.beginPath()
      for (let a = 0; a < Math.PI * 3; a += 0.05) {
        const rr = 8 + a * 12 + k * 3
        const x = 128 + Math.cos(a + k * 1.3) * rr
        const y = 128 + Math.sin(a + k * 1.3) * rr
        if (a === 0) g.moveTo(x, y)
        else g.lineTo(x, y)
      }
      g.stroke()
    }
  })
  const swirlMat = setAdditive(new MeshBasicMaterial({ map: swirlTex, color: new Color('#c08aff'), depthWrite: false, opacity: 0.8 }))
  const swirl = new Mesh(new CylinderGeometry(radius * 0.95, radius * 0.95, 0.0002, 40), swirlMat)
  swirl.position.y = 0.0028
  root.add(swirl)
  const swirl2 = new Mesh(swirl.geometry, swirlMat.clone())
  ;(swirl2.material as MeshBasicMaterial).color = new Color('#7dff6a')
  swirl2.position.y = 0.003
  swirl2.scale.setScalar(0.7)
  root.add(swirl2)

  const corruptionTex = paint('corruption', 256, 256, (g) => {
    const r = mulberry32(21)
    const grad = g.createRadialGradient(128, 128, 10, 128, 128, 128)
    grad.addColorStop(0, 'rgba(60,10,90,0.95)')
    grad.addColorStop(0.6, 'rgba(40,10,60,0.6)')
    grad.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = grad
    g.fillRect(0, 0, 256, 256)
    // Venas que se extienden.
    g.strokeStyle = 'rgba(140,255,110,0.55)'
    for (let k = 0; k < 14; k++) {
      g.lineWidth = 1 + r() * 2
      g.beginPath()
      let x = 128
      let y = 128
      let a = r() * Math.PI * 2
      g.moveTo(x, y)
      for (let s = 0; s < 14; s++) {
        a += (r() - 0.5) * 0.9
        x += Math.cos(a) * 8
        y += Math.sin(a) * 8
        g.lineTo(x, y)
      }
      g.stroke()
    }
  })
  const corruptionMat = new MeshBasicMaterial({ map: corruptionTex, transparent: true, depthWrite: false, opacity: 0 })
  const corruption = new Mesh(new CylinderGeometry(1, 1, 0.0002, 48), corruptionMat)
  corruption.position.y = 0.0016
  root.add(corruption)

  const glowMat = setAdditive(new SpriteMaterial({ map: glowTexture(), color: new Color('#a65cff'), opacity: 0.7 }))
  const glow = new Sprite(glowMat)
  glow.position.y = 0.012
  glow.scale.setScalar(radius * 3)
  root.add(glow)

  let infection = 0
  let shown = 0
  return {
    root,
    setInfection(v: number) {
      infection = v
    },
    update(t: number, dt: number) {
      shown += (infection - shown) * Math.min(1, dt * 3)
      const k = shown / 100
      swirl.rotation.y = -t * (0.8 + k * 2)
      swirl2.rotation.y = t * (1.3 + k * 3)
      swirlMat.opacity = 0.45 + 0.5 * k + 0.1 * Math.sin(t * 4)
      const cr = radius * (1.2 + k * 4.2)
      corruption.scale.set(cr, 1, cr)
      corruption.rotation.y = t * 0.05
      corruptionMat.opacity = Math.min(1, k * 1.4)
      glowMat.opacity = 0.35 + 0.6 * k + 0.12 * Math.sin(t * 5)
      glow.scale.setScalar(radius * (2.4 + 2.5 * k))
    },
    dispose() {
      root.traverse((o) => {
        const mesh = o as Mesh
        if (mesh.isMesh) mesh.geometry.dispose()
      })
    },
  }
}
