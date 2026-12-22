// Marcadoras de paintball modeladas a medida: plásticos de colores, tolva transparente con las
// bolitas a la vista y una mano enguantada. A propósito parecen juguetes y no armas reales: se
// apuntan a personas. El caño va hacia −Z, la altura es Y y las medidas están en metros.

import {
  CapsuleGeometry,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
  type Material,
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

export interface MarkerMats {
  /** Color de la pintura: brilla un poco. */
  paint: MeshStandardMaterial
  shell: MeshPhysicalMaterial
  dark: MeshStandardMaterial
  light: MeshPhysicalMaterial
  metal: MeshStandardMaterial
  glass: MeshPhysicalMaterial
  glove: MeshStandardMaterial
}

export interface Marker {
  root: Group
  /** Punta del caño. */
  muzzle: Vector3
  /** Pieza que retrocede con cada tiro. */
  slide: Group
  slideTravel: number
  /** Tolva: se levanta al recargar. */
  hopper: Group
  /** Bolitas visibles; se apagan a medida que se gastan. */
  balls: Mesh[]
  hand: Group
}

export function markerMats(color: string): MarkerMats {
  const paint = new Color(color)
  return {
    paint: new MeshStandardMaterial({ color: paint, roughness: 0.22, emissive: paint, emissiveIntensity: 0.22 }),
    shell: new MeshPhysicalMaterial({ color: paint, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.12 }),
    dark: new MeshStandardMaterial({ color: '#23264a', roughness: 0.55 }),
    light: new MeshPhysicalMaterial({ color: '#f4f5ff', roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.2 }),
    metal: new MeshStandardMaterial({ color: '#b9c0e0', roughness: 0.25, metalness: 0.85 }),
    glass: new MeshPhysicalMaterial({ color: '#ffffff', transparent: true, opacity: 0.2, roughness: 0.04, clearcoat: 1, depthWrite: false }),
    glove: new MeshStandardMaterial({ color: '#34386b', roughness: 0.85 }),
  }
}

export function tintMats(m: MarkerMats, color: string): void {
  m.paint.color.set(color)
  m.paint.emissive.set(color)
  m.shell.color.set(color)
}

type At = { p: [number, number, number]; r?: [number, number, number]; s?: [number, number, number] }

function put(parent: Group, geo: BufferGeometry, mat: Material, { p, r, s }: At): Mesh {
  const m = new Mesh(geo, mat)
  m.position.set(...p)
  if (r) m.rotation.set(...r)
  if (s) m.scale.set(...s)
  parent.add(m)
  return m
}

const box = (w: number, h: number, d: number, r = 0.006) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.05, h / 2.05, d / 2.05))
/** Cilindro acostado a lo largo del caño. */
const tube = (r0: number, r1: number, len: number, open = false) => new CylinderGeometry(r0, r1, len, 28, 1, open).rotateX(-Math.PI / 2)
const ring = (r: number, t: number) => new TorusGeometry(r, t, 10, 28)

/** Bolitas acomodadas dentro de una tolva elíptica, de abajo hacia arriba. */
function fill(parent: Group, mat: Material, n: number, a: number, b: number, c: number, r: number): Mesh[] {
  const geo = new SphereGeometry(r, 14, 10)
  const spots: Vector3[] = []
  for (let layer = -1; layer <= 1; layer++) {
    for (let i = -3; i <= 3; i++) {
      for (let j = -3; j <= 3; j++) {
        const v = new Vector3((i + (layer & 1) * 0.5) * r * 1.9, layer * r * 1.65, (j + (layer & 1) * 0.5) * r * 1.9)
        const ia = a - r
        const ib = b - r
        const ic = c - r
        if ((v.x / ia) ** 2 + (v.y / ib) ** 2 + (v.z / ic) ** 2 <= 1.06) spots.push(v)
      }
    }
  }
  spots.sort((p, q) => p.y - q.y || p.lengthSq() - q.lengthSq())
  return spots.slice(0, n).map((v) => put(parent, geo, mat, { p: [v.x, v.y, v.z] }))
}

/** Mano derecha con guante sobre la empuñadura, con el antebrazo que sale de cuadro. */
function glove(m: MarkerMats, tilt: number): Group {
  const g = new Group()
  put(g, new CapsuleGeometry(0.0165, 0.03, 6, 16), m.glove, { p: [0.004, -0.006, 0.016], s: [1.05, 1, 1.15] })
  for (let i = 0; i < 3; i++) {
    // Tres dedos envuelven la empuñadura; el índice queda en el gatillo.
    put(g, new CapsuleGeometry(0.0072, 0.022, 5, 12), m.glove, { p: [-0.003, -0.002 - i * 0.0145, -0.0165 + i * 0.001], r: [0, 0, Math.PI / 2] })
    put(g, box(0.009, 0.009, 0.004, 0.002), m.shell, { p: [0.0205, -0.002 - i * 0.0145, -0.006], r: [0, 0.35, 0] })
  }
  put(g, new CapsuleGeometry(0.0068, 0.024, 5, 12), m.glove, { p: [0.0165, 0.017, -0.012], r: [Math.PI / 2, 0, 0.12] })
  put(g, new CapsuleGeometry(0.0078, 0.02, 5, 12), m.glove, { p: [-0.016, 0.017, 0.006], r: [1.25, 0, 0.1] })
  const arm = new Group()
  arm.position.set(0.006, -0.026, 0.03)
  arm.rotation.set(-0.95 - tilt, 0, 0.24)
  put(arm, new CylinderGeometry(0.0225, 0.024, 0.02, 24), m.shell, { p: [0, -0.012, 0] })
  put(arm, new CylinderGeometry(0.0235, 0.034, 0.19, 24), m.light, { p: [0, -0.115, 0] })
  put(arm, ring(0.0265, 0.0022).rotateX(Math.PI / 2), m.shell, { p: [0, -0.052, 0] })
  g.add(arm)
  g.rotation.x = tilt
  return g
}

function base(): Pick<Marker, 'root' | 'slide' | 'hopper'> {
  const root = new Group()
  const slide = new Group()
  const hopper = new Group()
  root.add(slide, hopper)
  return { root, slide, hopper }
}

/** Pistola: corta y redondeada, con una burbuja de pintura arriba. */
export function buildPistola(m: MarkerMats): Marker {
  const { root, slide, hopper } = base()
  put(root, box(0.03, 0.026, 0.115, 0.01), m.shell, { p: [0, 0, -0.012] })
  put(root, box(0.0315, 0.008, 0.07, 0.003), m.light, { p: [0, -0.002, -0.02] })
  put(root, box(0.024, 0.014, 0.05, 0.006), m.dark, { p: [0, -0.017, -0.03] })
  put(root, tube(0.0095, 0.0095, 0.05), m.dark, { p: [0, 0.003, -0.09] })
  put(root, ring(0.0105, 0.0032), m.paint, { p: [0, 0.003, -0.115] })
  // Empuñadura y guardamonte.
  put(root, box(0.023, 0.062, 0.03, 0.009), m.dark, { p: [0, -0.04, 0.026], r: [-0.24, 0, 0] })
  put(root, new TorusGeometry(0.014, 0.0022, 8, 20), m.dark, { p: [0, -0.024, -0.002], r: [0, Math.PI / 2, 0] })
  put(root, box(0.006, 0.015, 0.005, 0.002), m.paint, { p: [0, -0.021, 0], r: [0.2, 0, 0] })
  put(slide, box(0.022, 0.012, 0.06, 0.005), m.light, { p: [0, 0.0155, 0.012] })
  for (let i = 0; i < 3; i++) put(slide, box(0.0235, 0.009, 0.003, 0.001), m.dark, { p: [0, 0.0155, 0.022 + i * 0.007] })
  hopper.position.set(0, 0.033, -0.034)
  put(hopper, new CylinderGeometry(0.0085, 0.0095, 0.014, 20), m.dark, { p: [0, -0.018, 0] })
  put(hopper, new SphereGeometry(0.0205, 28, 20), m.glass, { p: [0, 0, 0], s: [1, 0.92, 1.2] })
  put(hopper, new SphereGeometry(0.007, 16, 10), m.shell, { p: [0, 0.018, 0], s: [1, 0.5, 1] })
  const balls = fill(hopper, m.paint, 12, 0.0205, 0.0188, 0.0246, 0.0058)
  const hand = glove(m, -0.24)
  hand.position.set(0, -0.034, 0.024)
  root.add(hand)
  return { root, slide, hopper, balls, hand, slideTravel: 0.014, muzzle: new Vector3(0, 0.003, -0.12) }
}

/** Ráfaga: larga, con caño ventilado, tolva grande y garrafa de aire atrás. */
export function buildRafaga(m: MarkerMats): Marker {
  const { root, slide, hopper } = base()
  put(root, box(0.034, 0.036, 0.15, 0.011), m.light, { p: [0, 0, 0] })
  put(root, box(0.0355, 0.012, 0.11, 0.004), m.shell, { p: [0, 0.004, -0.004] })
  put(root, box(0.022, 0.008, 0.13, 0.003), m.dark, { p: [0, 0.02, 0] })
  // Caño con funda de aros: se ve la pintura por las ranuras.
  put(root, tube(0.0085, 0.0085, 0.15), m.paint, { p: [0, 0.003, -0.15] })
  for (let i = 0; i < 7; i++) put(root, ring(0.0125, 0.0036), i === 6 ? m.shell : m.dark, { p: [0, 0.003, -0.088 - i * 0.0195] })
  for (const a of [0, 1, 2]) {
    const t = (a / 3) * Math.PI * 2 + Math.PI / 2
    put(root, new CylinderGeometry(0.0022, 0.0022, 0.125, 8).rotateX(Math.PI / 2), m.dark, { p: [Math.cos(t) * 0.0125, 0.003 + Math.sin(t) * 0.0125, -0.146] })
  }
  put(root, box(0.021, 0.056, 0.026, 0.009), m.dark, { p: [0, -0.043, 0.03], r: [-0.22, 0, 0] })
  put(root, box(0.018, 0.044, 0.02, 0.008), m.shell, { p: [0, -0.036, -0.06], r: [0.12, 0, 0] })
  put(root, new TorusGeometry(0.0145, 0.0022, 8, 20), m.dark, { p: [0, -0.026, 0.002], r: [0, Math.PI / 2, 0] })
  put(root, box(0.006, 0.015, 0.005, 0.002), m.paint, { p: [0, -0.024, 0.004], r: [0.2, 0, 0] })
  // Garrafa de aire.
  const tank = new Group()
  tank.position.set(0, -0.012, 0.115)
  tank.rotation.x = 0.16
  put(tank, new CapsuleGeometry(0.0195, 0.065, 10, 26).rotateX(Math.PI / 2), m.shell, { p: [0, 0, 0] })
  put(tank, tube(0.0201, 0.0201, 0.016), m.light, { p: [0, 0, -0.004] })
  put(tank, tube(0.009, 0.009, 0.02), m.metal, { p: [0, 0, -0.058] })
  root.add(tank)
  put(slide, box(0.008, 0.01, 0.018, 0.003), m.paint, { p: [0.021, 0.004, 0.034] })
  hopper.position.set(0, 0.052, -0.012)
  put(hopper, new CylinderGeometry(0.0105, 0.012, 0.018, 20), m.dark, { p: [0, -0.024, 0] })
  put(hopper, new SphereGeometry(0.028, 30, 22), m.glass, { p: [0, 0, 0], s: [0.95, 0.85, 1.55] })
  put(hopper, box(0.016, 0.006, 0.05, 0.003), m.shell, { p: [0, 0.0225, 0] })
  const balls = fill(hopper, m.paint, 30, 0.0266, 0.0238, 0.0434, 0.0066)
  const hand = glove(m, -0.22)
  hand.position.set(0, -0.037, 0.028)
  root.add(hand)
  return { root, slide, hopper, balls, hand, slideTravel: 0.012, muzzle: new Vector3(0, 0.003, -0.228) }
}

/** Escopeta: dos bocas anchas, tambor al costado y corredera que se bombea sola. */
export function buildEscopeta(m: MarkerMats): Marker {
  const { root, slide, hopper } = base()
  put(root, box(0.042, 0.038, 0.12, 0.012), m.shell, { p: [0, 0, 0.012] })
  put(root, box(0.044, 0.01, 0.085, 0.004), m.light, { p: [0, 0.006, 0.012] })
  for (const x of [-0.0125, 0.0125]) {
    put(root, tube(0.0118, 0.0112, 0.16), m.dark, { p: [x, 0.006, -0.12] })
    put(root, ring(0.0122, 0.0034), m.paint, { p: [x, 0.006, -0.2] })
    put(root, tube(0.0095, 0.0095, 0.004), m.paint, { p: [x, 0.006, -0.194] })
  }
  put(root, box(0.052, 0.007, 0.014, 0.003), m.light, { p: [0, 0.0175, -0.165] })
  put(root, box(0.007, 0.01, 0.008, 0.003), m.paint, { p: [0, 0.0235, -0.18] })
  put(slide, box(0.05, 0.026, 0.062, 0.011), m.light, { p: [0, -0.011, -0.108] })
  for (let i = 0; i < 4; i++) put(slide, box(0.0515, 0.02, 0.0045, 0.002), m.shell, { p: [0, -0.012, -0.088 - i * 0.0135] })
  put(root, box(0.024, 0.058, 0.03, 0.01), m.dark, { p: [0, -0.044, 0.042], r: [-0.3, 0, 0] })
  put(root, new TorusGeometry(0.0155, 0.0024, 8, 20), m.dark, { p: [0, -0.028, 0.012], r: [0, Math.PI / 2, 0] })
  put(root, box(0.007, 0.016, 0.005, 0.002), m.paint, { p: [0, -0.026, 0.014], r: [0.2, 0, 0] })
  // Tambor acostado: cinco bolas grandes a la vista.
  hopper.position.set(0, 0.045, 0.008)
  put(hopper, new CylinderGeometry(0.011, 0.013, 0.014, 20), m.dark, { p: [0, -0.02, 0] })
  put(hopper, new CylinderGeometry(0.031, 0.031, 0.024, 36), m.glass, { p: [0, 0, 0] })
  put(hopper, new CylinderGeometry(0.0325, 0.0325, 0.005, 36), m.dark, { p: [0, -0.013, 0] })
  put(hopper, ring(0.031, 0.0022).rotateX(Math.PI / 2), m.shell, { p: [0, 0.012, 0] })
  put(hopper, new CylinderGeometry(0.0085, 0.0085, 0.027, 20), m.light, { p: [0, 0, 0] })
  const geo = new SphereGeometry(0.0095, 18, 12)
  const balls = [0, 1, 2, 3, 4].map((i) => {
    const a = (i / 5) * Math.PI * 2 - Math.PI / 2
    return put(hopper, geo, m.paint, { p: [Math.cos(a) * 0.0195, 0, Math.sin(a) * 0.0195] })
  })
  const hand = glove(m, -0.3)
  hand.position.set(0, -0.039, 0.04)
  root.add(hand)
  return { root, slide, hopper, balls, hand, slideTravel: 0.034, muzzle: new Vector3(0, 0.006, -0.206) }
}
