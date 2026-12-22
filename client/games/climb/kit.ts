// Piezas armadas con muchas partes chicas pero dibujadas de una sola vez: cada parte aporta su
// color y todo se une en dos mallas (mate y metal). El material agrega vetas y suciedad.

import { BufferAttribute, Color, Euler, Group, Matrix4, Mesh, MeshStandardMaterial, Quaternion, Vector3, type BufferGeometry } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/** Vetas y manchas por posición, sin texturas ni coordenadas UV. */
export function weather(m: MeshStandardMaterial, stretch: [number, number, number], amount: number): MeshStandardMaterial {
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPosW;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vPosW = position;
        #ifdef USE_INSTANCING
          vPosW = (instanceMatrix * vec4(position, 1.0)).xyz;
        #endif`,
      )
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vPosW;
        float h31(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float n31(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
          return mix(mix(mix(h31(i), h31(i+vec3(1,0,0)), f.x), mix(h31(i+vec3(0,1,0)), h31(i+vec3(1,1,0)), f.x), f.y),
                     mix(mix(h31(i+vec3(0,0,1)), h31(i+vec3(1,0,1)), f.x), mix(h31(i+vec3(0,1,1)), h31(i+vec3(1,1,1)), f.x), f.y), f.z); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 wp = vPosW * vec3(${stretch.map((v) => v.toFixed(2)).join(',')});
        float gr = n31(wp) * 0.6 + n31(wp * 2.7 + 5.0) * 0.4;
        diffuseColor.rgb *= 1.0 + (gr - 0.5) * ${(amount * 2).toFixed(2)};`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + (gr - 0.5) * 0.35, 0.05, 1.0);')
  }
  m.customProgramCacheKey = () => `clima:${stretch.join()}:${amount}`
  return m
}

export const MATTE = weather(new MeshStandardMaterial({ vertexColors: true, roughness: 0.78 }), [1.6, 9, 7], 0.34)
export const METAL = weather(new MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.75 }), [4, 4, 4], 0.22)

const Q = new Quaternion()
const ONE = new Vector3(1, 1, 1)

export class Kit {
  private matte: BufferGeometry[] = []
  private metal: BufferGeometry[] = []

  add(kind: 'matte' | 'metal', geo: BufferGeometry, color: string, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): this {
    const g = geo.index ? geo.toNonIndexed() : geo.clone()
    geo.dispose()
    g.applyMatrix4(new Matrix4().compose(new Vector3(x, y, z), Q.setFromEuler(new Euler(rx, ry, rz)), ONE))
    for (const n of Object.keys(g.attributes)) if (n !== 'position' && n !== 'normal') g.deleteAttribute(n)
    const c = new Color(color)
    const n = g.attributes.position.count
    const arr = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) c.toArray(arr, i * 3)
    g.setAttribute('color', new BufferAttribute(arr, 3))
    ;(kind === 'matte' ? this.matte : this.metal).push(g)
    return this
  }

  build(into = new Group()): Group {
    for (const [list, mat] of [
      [this.matte, MATTE],
      [this.metal, METAL],
    ] as const) {
      if (!list.length) continue
      const m = new Mesh(mergeGeometries(list), mat)
      m.castShadow = m.receiveShadow = true
      into.add(m)
      for (const g of list) g.dispose()
    }
    this.matte = []
    this.metal = []
    return into
  }
}
