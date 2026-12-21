// Animación de vértices horneada (VAT) para multitudes.
// Cada clip de un modelo con esqueleto se calcula una sola vez en el teléfono y se guarda en una
// textura (una fila por cuadro, una columna por vértice). Después la GPU dibuja cientos de
// instancias con una sola llamada por tipo, cada una en su propio momento de la animación, y
// mezcla dos clips para pasar de uno a otro sin saltos.

import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DataUtils,
  HalfFloatType,
  Matrix4,
  MeshDepthMaterial,
  NearestFilter,
  RGBADepthPacking,
  RGBAFormat,
  Vector3,
  AnimationMixer,
  type AnimationClip,
  type Bone,
  type Material,
  type Object3D,
  type SkinnedMesh,
} from 'three'

export interface VatClip {
  name: string
  /** Primera fila de la textura. */
  row: number
  frames: number
  duration: number
}

/** Vértices extra pegados a un hueso (ojos, por ejemplo): posiciones en el espacio del hueso. */
export interface VatExtra {
  bone: string
  /**
   * Triángulos sueltos: 9 números por triángulo, desplazamientos desde la posición del hueso
   * en la pose de referencia, en el espacio ya normalizado (altura 1, mirando a +Z).
   */
  tris: number[]
}

export interface VatData {
  /** Geometría base (posición del primer cuadro) con el atributo `vid` (columna de cada vértice). */
  geometry: BufferGeometry
  texture: DataTexture
  clips: Map<string, VatClip>
  /** Hueso con más peso de cada vértice (para pintar partes del cuerpo). */
  bone: Uint16Array
  boneNames: string[]
  /** Cantidad de vértices extra al final (después de los del modelo). */
  extraFrom: number
}

const yieldFrame = () => new Promise<void>((r) => setTimeout(r, 0))

/**
 * Hornea los clips. El resultado queda normalizado: mide 1 de alto, apoya en y = 0, centrado,
 * mirando hacia +Z.
 */
export async function bakeVat(root: Object3D, clips: AnimationClip[], fps: number, extras: VatExtra[] = []): Promise<VatData> {
  let mesh: SkinnedMesh | null = null
  root.traverse((o) => {
    if (!mesh && (o as SkinnedMesh).isSkinnedMesh) mesh = o as SkinnedMesh
  })
  if (!mesh) throw new Error('El modelo no tiene esqueleto')
  const sm = mesh as SkinnedMesh
  const geo = sm.geometry
  const pos = geo.attributes.position
  const si = geo.attributes.skinIndex
  const sw = geo.attributes.skinWeight
  const V0 = pos.count
  const bones = sm.skeleton.bones
  const boneNames = bones.map((b) => b.name)

  // Posiciones en el espacio de enlace y hueso dominante de cada vértice.
  const bindPos = new Float32Array(V0 * 3)
  const v = new Vector3()
  const dominant = new Uint16Array(V0)
  const idx = new Uint16Array(V0 * 4)
  const wts = new Float32Array(V0 * 4)
  for (let i = 0; i < V0; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(sm.bindMatrix)
    bindPos.set([v.x, v.y, v.z], i * 3)
    let best = 0
    let bestW = -1
    for (let k = 0; k < 4; k++) {
      const j = si.getComponent(i, k)
      const w = sw.getComponent(i, k)
      idx[i * 4 + k] = j
      wts[i * 4 + k] = w
      if (w > bestW) {
        bestW = w
        best = j
      }
    }
    dominant[i] = best
  }

  const mixer = new AnimationMixer(root)
  const pose = (clip: AnimationClip, t: number) => {
    mixer.stopAllAction()
    const a = mixer.clipAction(clip)
    a.reset().play()
    mixer.setTime(t)
    root.updateMatrixWorld(true)
    sm.skeleton.update()
  }

  // Normalización a partir del primer cuadro del clip de reposo (o del primero que haya).
  const ref = clips.find((c) => /idle/i.test(c.name)) ?? clips[0]
  pose(ref, 0)
  const world = new Float32Array(V0 * 3)
  const skinAll = (out: Float32Array, m: Matrix4) => {
    const bm = sm.skeleton.boneMatrices as Float32Array
    const e = m.elements
    for (let i = 0; i < V0; i++) {
      const px = bindPos[i * 3]
      const py = bindPos[i * 3 + 1]
      const pz = bindPos[i * 3 + 2]
      let x = 0
      let y = 0
      let z = 0
      for (let k = 0; k < 4; k++) {
        const w = wts[i * 4 + k]
        if (w === 0) continue
        const o = idx[i * 4 + k] * 16
        x += w * (bm[o] * px + bm[o + 4] * py + bm[o + 8] * pz + bm[o + 12])
        y += w * (bm[o + 1] * px + bm[o + 5] * py + bm[o + 9] * pz + bm[o + 13])
        z += w * (bm[o + 2] * px + bm[o + 6] * py + bm[o + 10] * pz + bm[o + 14])
      }
      out[i * 3] = e[0] * x + e[4] * y + e[8] * z + e[12]
      out[i * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]
      out[i * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14]
    }
  }
  const toWorld = new Matrix4().multiplyMatrices(sm.matrixWorld, sm.bindMatrixInverse)
  skinAll(world, toWorld)
  const box = new Box3()
  for (let i = 0; i < V0; i++) box.expandByPoint(v.set(world[i * 3], world[i * 3 + 1], world[i * 3 + 2]))
  // Hacia dónde mira: de los talones a las puntas de los pies (si el esqueleto las tiene).
  const find = (re: RegExp) => bones.find((b) => re.test(b.name))
  const foot = find(/^LeftFoot$|^Foot\.L$/)
  const toe = find(/^LeftToe_End$|^LeftToeBase$/)
  let yaw = 0
  if (foot && toe) {
    const a = new Vector3().setFromMatrixPosition(foot.matrixWorld)
    const b = new Vector3().setFromMatrixPosition(toe.matrixWorld)
    yaw = -Math.atan2(b.x - a.x, b.z - a.z)
  }
  const h = Math.max(1e-6, box.max.y - box.min.y)
  const cx = (box.min.x + box.max.x) / 2
  const cz = (box.min.z + box.max.z) / 2
  const norm = new Matrix4()
    .makeRotationY(yaw)
    .multiply(new Matrix4().makeScale(1 / h, 1 / h, 1 / h))
    .multiply(new Matrix4().makeTranslation(-cx, -box.min.y, -cz))

  // Vértices extra (ojos): se ubican en el espacio del hueso en la pose de referencia.
  const extraLocal: { bone: Bone; pts: Vector3[] }[] = []
  const toNorm = new Matrix4().multiplyMatrices(norm, toWorld)
  const normInv = norm.clone().invert()
  for (const ex of extras) {
    const bone = bones.find((b) => b.name === ex.bone)
    if (!bone) continue
    const inv = bone.matrixWorld.clone().invert()
    const at = new Vector3().setFromMatrixPosition(bone.matrixWorld).applyMatrix4(norm)
    const pts: Vector3[] = []
    for (let i = 0; i < ex.tris.length; i += 3) {
      pts.push(new Vector3(ex.tris[i], ex.tris[i + 1], ex.tris[i + 2]).add(at).applyMatrix4(normInv).applyMatrix4(inv))
    }
    extraLocal.push({ bone, pts })
  }
  const extraCount = extraLocal.reduce((n, e) => n + e.pts.length, 0)
  const V = V0 + extraCount
  if (V > 4096) throw new Error('Demasiados vértices para la textura de animación')

  // Cuadros de cada clip.
  const list: VatClip[] = []
  let rows = 0
  for (const c of clips) {
    const frames = Math.max(2, Math.round(c.duration * fps))
    list.push({ name: c.name, row: rows, frames, duration: c.duration })
    rows += frames
  }
  const data = new Uint16Array(V * rows * 4)
  const frame = new Float32Array(V0 * 3)
  const tmp = new Vector3()
  const firstFrame = new Float32Array(V * 3)
  for (let ci = 0; ci < clips.length; ci++) {
    const c = clips[ci]
    const info = list[ci]
    for (let f = 0; f < info.frames; f++) {
      pose(c, (f / info.frames) * c.duration)
      toWorld.multiplyMatrices(sm.matrixWorld, sm.bindMatrixInverse)
      toNorm.multiplyMatrices(norm, toWorld)
      skinAll(frame, toNorm)
      const rowBase = (info.row + f) * V * 4
      for (let i = 0; i < V0; i++) {
        const o = rowBase + i * 4
        data[o] = DataUtils.toHalfFloat(frame[i * 3])
        data[o + 1] = DataUtils.toHalfFloat(frame[i * 3 + 1])
        data[o + 2] = DataUtils.toHalfFloat(frame[i * 3 + 2])
        data[o + 3] = 15360 // 1.0
      }
      let k = V0
      for (const ex of extraLocal) {
        for (const p of ex.pts) {
          tmp.copy(p).applyMatrix4(ex.bone.matrixWorld).applyMatrix4(norm)
          const o = rowBase + k * 4
          data[o] = DataUtils.toHalfFloat(tmp.x)
          data[o + 1] = DataUtils.toHalfFloat(tmp.y)
          data[o + 2] = DataUtils.toHalfFloat(tmp.z)
          data[o + 3] = 15360
          k++
        }
      }
      if (ci === clips.indexOf(ref) && f === 0) {
        firstFrame.set(frame)
        let kk = V0
        for (const ex of extraLocal) for (const p of ex.pts) {
          tmp.copy(p).applyMatrix4(ex.bone.matrixWorld).applyMatrix4(norm)
          firstFrame.set([tmp.x, tmp.y, tmp.z], kk * 3)
          kk++
        }
      }
    }
    await yieldFrame()
  }
  mixer.stopAllAction()

  const texture = new DataTexture(data, V, rows, RGBAFormat, HalfFloatType)
  texture.minFilter = NearestFilter
  texture.magFilter = NearestFilter
  texture.generateMipmaps = false
  texture.needsUpdate = true

  // Geometría: índices del modelo + triángulos sueltos de los extras.
  const out = new BufferGeometry()
  out.setAttribute('position', new BufferAttribute(firstFrame, 3))
  const vid = new Float32Array(V)
  for (let i = 0; i < V; i++) vid[i] = i
  out.setAttribute('vid', new BufferAttribute(vid, 1))
  const index: number[] = []
  if (geo.index) for (let i = 0; i < geo.index.count; i++) index.push(geo.index.getX(i))
  else for (let i = 0; i < V0; i++) index.push(i)
  for (let i = V0; i < V; i++) index.push(i)
  out.setIndex(index)
  const bone = new Uint16Array(V)
  bone.set(dominant)
  let k = V0
  for (const ex of extraLocal) for (let j = 0; j < ex.pts.length; j++) bone[k++] = bones.indexOf(ex.bone)
  return { geometry: out, texture, clips: new Map(list.map((c) => [c.name, c])), bone, boneNames, extraFrom: V0 }
}

const VERT_DECL = /* glsl */ `
uniform highp sampler2D vatTex;
attribute float vid;
attribute vec4 clipA;
attribute vec4 clipB;
#ifdef VAT_FX
attribute vec4 zfx;
attribute float glow;
varying vec4 vZfx;
varying float vGlow;
#endif
vec3 vatFetch(float row, float frames, float t) {
  float f0 = floor(t);
  float a = t - f0;
  float i0 = mod(f0, frames);
  float i1 = mod(f0 + 1.0, frames);
  vec3 p0 = texelFetch(vatTex, ivec2(int(vid), int(row + i0)), 0).xyz;
  vec3 p1 = texelFetch(vatTex, ivec2(int(vid), int(row + i1)), 0).xyz;
  return mix(p0, p1, a);
}
`
const VERT_BEGIN = /* glsl */ `
vec3 transformed = vatFetch(clipA.x, clipA.y, clipA.z);
if (clipB.w > 0.001) transformed = mix(transformed, vatFetch(clipB.x, clipB.y, clipB.z), clipB.w);
#ifdef VAT_FX
vZfx = zfx;
vGlow = glow;
#endif
`

/**
 * Adapta un material estándar a la animación horneada. Atributos por instancia:
 * clipA = (fila, cuadros, tiempo en cuadros, —), clipB = (fila, cuadros, tiempo, peso de mezcla),
 * zfx = (destello, hielo, fuego, brillo extra). Por vértice: glow (partes que brillan).
 */
export function vatMaterial<M extends Material>(mat: M, tex: DataTexture): M {
  mat.defines = { ...(mat.defines ?? {}), VAT_FX: '' }
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.vatTex = { value: tex }
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_DECL}`)
      .replace('#include <begin_vertex>', VERT_BEGIN)
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vZfx;\nvarying float vGlow;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.9, 1.0), vZfx.y * 0.7);
        #ifdef USE_COLOR
        totalEmissiveRadiance += vColor.rgb * vGlow * (1.8 + vZfx.w * 2.5);
        #endif
        totalEmissiveRadiance += vec3(1.0, 0.42, 0.1) * vZfx.z * 0.55 + vec3(0.25, 0.55, 0.75) * vZfx.y * 0.25;
        totalEmissiveRadiance += vec3(vZfx.x * 0.95);`,
      )
  }
  mat.customProgramCacheKey = () => 'vat-fx'
  return mat
}

/** Material de sombra que sigue la misma animación. */
export function vatDepthMaterial(tex: DataTexture): MeshDepthMaterial {
  const m = new MeshDepthMaterial({ depthPacking: RGBADepthPacking })
  m.onBeforeCompile = (sh) => {
    sh.uniforms.vatTex = { value: tex }
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_DECL}`)
      .replace('#include <begin_vertex>', VERT_BEGIN)
  }
  m.customProgramCacheKey = () => 'vat-depth'
  return m
}
