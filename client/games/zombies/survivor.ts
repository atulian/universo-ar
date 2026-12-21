// Sobrevivientes: personajes humanos de Quaternius (CC0) con el arma en las manos.
// Las animaciones del modelo (quieto, caminar, correr, golpear, festejar, morir) mueven el
// cuerpo; los brazos se acomodan encima con cinemática inversa de dos huesos para que las
// manos sigan al arma hacia donde apunte el jugador.

import { Box3, Group, Quaternion, Vector3, type AnimationClip, type Bone, type Object3D } from 'three'
import type { WeaponId } from '../../../shared/zombies'
import { loadGLTF } from '../../engine/assets'

/** Los nombres que usa el juego (heredados del robot) apuntan a los clips del humano. */
const ALIAS: Record<string, string> = {
  Walking: 'Walk',
  Running: 'Run',
  ThumbsUp: 'Clapping',
  Yes: 'Clapping',
  No: 'Punch',
  Dance: 'Clapping',
  Wave: 'Clapping',
}

export function withAliases(clips: AnimationClip[]): AnimationClip[] {
  const out = [...clips]
  for (const [alias, real] of Object.entries(ALIAS)) {
    const c = clips.find((x) => x.name === real)
    if (c && !clips.some((x) => x.name === alias)) {
      const copy = c.clone()
      copy.name = alias
      out.push(copy)
    }
  }
  return out
}

export interface Arms {
  r: [Bone, Bone, Bone]
  l: [Bone, Bone, Bone]
  /** Lado de la mano derecha en el espacio del personaje (+1 o −1 en X). */
  side: number
}

export function findArms(root: Object3D): Arms | null {
  // GLTFLoader quita los puntos de los nombres ("UpperArm.R" → "UpperArmR").
  const get = (n: string) => (root.getObjectByName(n) ?? root.getObjectByName(n.replace('.', ''))) as Bone | undefined
  const ru = get('UpperArm.R')
  const rl = get('LowerArm.R')
  const rh = get('Palm.R')
  const lu = get('UpperArm.L')
  const ll = get('LowerArm.L')
  const lh = get('Palm.L')
  if (!ru || !rl || !rh || !lu || !ll || !lh) return null
  root.updateMatrixWorld(true)
  const inv = root.matrixWorld.clone().invert()
  const pr = new Vector3().setFromMatrixPosition(rh.matrixWorld).applyMatrix4(inv)
  return { r: [ru, rl, rh], l: [lu, ll, lh], side: pr.x >= 0 ? 1 : -1 }
}

const va = new Vector3()
const vb = new Vector3()
const vc = new Vector3()
const vd = new Vector3()
const qa = new Quaternion()
const qb = new Quaternion()
const qc = new Quaternion()

/** Gira `bone` (en el mundo) para que `child` quede en dirección a `target`. */
function aim(bone: Bone, child: Object3D, target: Vector3): void {
  const bp = va.setFromMatrixPosition(bone.matrixWorld)
  const cp = vb.setFromMatrixPosition(child.matrixWorld).sub(bp)
  const tp = vc.copy(target).sub(bp)
  if (cp.lengthSq() < 1e-12 || tp.lengthSq() < 1e-12) return
  qa.setFromUnitVectors(cp.normalize(), tp.normalize())
  bone.getWorldQuaternion(qb)
  bone.parent!.getWorldQuaternion(qc)
  bone.quaternion.copy(qc.invert().multiply(qa.multiply(qb)))
  bone.updateMatrixWorld(true)
}

/** Cinemática inversa de dos huesos: el codo dobla hacia `pole`. */
export function reach(chain: [Bone, Bone, Bone], target: Vector3, pole: Vector3): void {
  const [up, low, hand] = chain
  const s = new Vector3().setFromMatrixPosition(up.matrixWorld)
  const e = new Vector3().setFromMatrixPosition(low.matrixWorld)
  const h = new Vector3().setFromMatrixPosition(hand.matrixWorld)
  const a = s.distanceTo(e)
  const b = e.distanceTo(h)
  const dir = vd.copy(target).sub(s)
  const c = Math.min(dir.length(), (a + b) * 0.999)
  if (c < 1e-6) return
  dir.normalize()
  const cosA = Math.min(1, Math.max(-1, (a * a + c * c - b * b) / (2 * a * c)))
  const sinA = Math.sqrt(1 - cosA * cosA)
  const perp = pole.clone().sub(s)
  perp.addScaledVector(dir, -perp.dot(dir))
  if (perp.lengthSq() < 1e-12) perp.set(0, -1, 0)
  perp.normalize()
  const elbow = s.clone().addScaledVector(dir, a * cosA).addScaledVector(perp, a * sinA)
  aim(up, low, elbow)
  aim(low, hand, s.clone().addScaledVector(dir, c))
}

// ───────────── Armas en las manos ─────────────

/** Qué modelo lleva cada arma (las especiales usan el rifle con su color en la boca). */
const GUN_MODEL: Record<WeaponId, 'pistola' | 'escopeta' | 'rifle'> = {
  pistol: 'pistola',
  shotgun: 'escopeta',
  rifle: 'rifle',
  grenade: 'rifle',
  flamer: 'rifle',
  tesla: 'rifle',
  freeze: 'rifle',
  mine: 'pistola',
}

const GUN_LEN: Record<'pistola' | 'escopeta' | 'rifle', number> = { pistola: 0.009, escopeta: 0.02, rifle: 0.018 }

let gunNodes: Promise<Record<string, Object3D>> | null = null

function loadGuns(): Promise<Record<string, Object3D>> {
  gunNodes ??= loadGLTF('models/ciudad.glb').then((g) => {
    const out: Record<string, Object3D> = {}
    for (const n of ['pistola', 'escopeta', 'rifle']) {
      const node = g.scene.getObjectByName(n)
      if (node) out[n] = node
    }
    return out
  })
  return gunNodes
}

/** Modelo de arma con el caño hacia +Z, la empuñadura en el origen. */
export function gunModel(weapon: WeaponId): Promise<Group | null> {
  const kind = GUN_MODEL[weapon]
  return gunOfKind(kind, GUN_LEN[kind])
}

/** Igual, por tipo de modelo y con el largo pedido (metros). */
export async function gunOfKind(kind: 'pistola' | 'escopeta' | 'rifle', length: number): Promise<Group | null> {
  const nodes = await loadGuns().catch(() => null)
  const src = nodes?.[kind]
  if (!src) return null
  const inst = src.clone(true)
  inst.position.set(0, 0, 0)
  inst.updateMatrixWorld(true)
  const box = new Box3().setFromObject(inst)
  const size = box.getSize(new Vector3())
  const k = length / Math.max(size.x, size.z, 1e-6)
  inst.scale.multiplyScalar(k)
  const g = new Group()
  const pivot = new Group()
  pivot.add(inst)
  inst.position.set(-((box.min.x + box.max.x) / 2) * k, -((box.min.y + box.max.y) / 2) * k, -((box.min.z + box.max.z) / 2) * k)
  // El largo pasa a Z, con el caño hacia +Z (los modelos lo traen hacia +X).
  if (size.x > size.z) pivot.rotation.y = -Math.PI / 2
  g.add(pivot)
  g.traverse((o) => {
    const m = o as unknown as { isMesh?: boolean; castShadow: boolean }
    if (m.isMesh) m.castShadow = true
  })
  g.userData.len = length
  return g
}
