// Carga de modelos glTF con caché y clonado seguro de esqueletos.

import { Box3, Color, MeshStandardMaterial, type AnimationClip, type Material, type Mesh, type Object3D } from 'three'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'

const loader = new GLTFLoader()
// Los modelos de personajes, zombies y ciudad vienen comprimidos (scripts/preparar-modelos.mjs).
loader.setMeshoptDecoder(MeshoptDecoder)
const cache = new Map<string, Promise<GLTF>>()

export function assetUrl(path: string): string {
  return `${import.meta.env.BASE_URL}${path.replace(/^\//, '')}`
}

/**
 * En la vista previa de una sola página no se pueden servir archivos .glb: los modelos viajan
 * dentro del código (base64) y se interpretan sin descargar nada.
 */
async function loadInline(path: string): Promise<GLTF> {
  const { default: all } = await import('virtual:modelos')
  const b64 = all[path]
  if (!b64) throw new Error(`Modelo no incluido: ${path}`)
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
  return loader.parseAsync(bin.buffer, '')
}

export function loadGLTF(path: string): Promise<GLTF> {
  let p = cache.get(path)
  if (!p) {
    p = __INLINE_MODELS__ ? loadInline(path) : loader.loadAsync(assetUrl(path))
    cache.set(path, p)
    p.catch(() => cache.delete(path))
  }
  return p
}

export interface ModelInstance {
  scene: Object3D
  animations: AnimationClip[]
}

/** Instancia independiente (con su propio esqueleto y materiales). */
export async function instantiate(path: string): Promise<ModelInstance> {
  const gltf = await loadGLTF(path)
  const scene = cloneSkinned(gltf.scene)
  scene.traverse((o) => {
    const m = o as Mesh
    if (m.isMesh) {
      m.castShadow = true
      m.receiveShadow = true
      m.material = Array.isArray(m.material) ? m.material.map((x) => x.clone()) : m.material.clone()
    }
  })
  return { scene, animations: gltf.animations }
}

/** Robot del catálogo teñido con los colores del personaje. */
export async function robotModel(color: string, accent: string): Promise<ModelInstance> {
  const inst = await instantiate('models/robot.glb')
  inst.scene.traverse((o) => {
    const m = o as Mesh
    if (!m.isMesh) return
    const mats = (Array.isArray(m.material) ? m.material : [m.material]) as Material[]
    for (const mat of mats) {
      const std = mat as MeshStandardMaterial
      if (!std.isMeshStandardMaterial) continue
      if (std.name === 'Main') {
        std.color = new Color(color)
        std.roughness = 0.35
        std.metalness = 0.25
      } else if (std.name === 'Grey') {
        std.roughness = 0.5
        std.metalness = 0.6
      } else if (std.name === 'Black') {
        // Visor y articulaciones con un leve brillo del color de acento.
        std.emissive = new Color(accent)
        std.emissiveIntensity = 0.25
        std.roughness = 0.2
      }
    }
  })
  return inst
}

/**
 * Sobreviviente humano de cada personaje (modelos CC0 de Quaternius). La ropa toma el color
 * del personaje para reconocerlo de lejos.
 */
const HUMAN: Record<string, string> = {
  volt: 'hombre-casual',
  nova: 'mujer-casual',
  kobalt: 'hombre-manga',
  jade: 'mujer-musculosa',
  brasa: 'hombre-camisa',
  nimbus: 'mujer-campera',
}

export function humanPath(characterId: string): string {
  return `models/${HUMAN[characterId] ?? 'hombre-casual'}.glb`
}

export async function humanModel(characterId: string, color: string): Promise<ModelInstance> {
  const inst = await instantiate(humanPath(characterId))
  const main = new Color(color)
  inst.scene.traverse((o) => {
    const m = o as Mesh
    if (!m.isMesh) return
    for (const mat of (Array.isArray(m.material) ? m.material : [m.material]) as MeshStandardMaterial[]) {
      if (!mat.isMeshStandardMaterial) continue
      mat.metalness = 0
      mat.roughness = 0.8
      if (mat.name === 'Shirt' || mat.name === 'Jacket') mat.color.copy(main)
      else if (mat.name === 'LightJacket' || mat.name === 'Shirt2') mat.color.copy(main).multiplyScalar(0.55)
      else if (mat.name === 'Eyes') mat.roughness = 0.2
    }
  })
  return inst
}

export function preloadCore(): void {
  void loadGLTF('models/robot.glb').catch(() => undefined)
}

/** Escala un modelo para que mida `height` metros y lo apoya en y = 0. */
export function fitHeight(obj: Object3D, height: number): void {
  obj.updateMatrixWorld(true)
  const box = new Box3().setFromObject(obj)
  const h = box.max.y - box.min.y
  const s = height / (h > 1e-6 ? h : 1)
  obj.scale.multiplyScalar(s)
  obj.position.y -= box.min.y * s
}
