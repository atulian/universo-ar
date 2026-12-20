// Saneamiento de datos que llegan por la red. El servidor nunca confía en el cliente.

import type { Vec2, Vec3, Quat } from './types'

export function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

export function num(v: unknown, min: number, max: number): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null
  return Math.min(max, Math.max(min, v))
}

export function vec2(v: unknown, lim = 100): Vec2 | null {
  if (!Array.isArray(v) || v.length !== 2) return null
  const a = num(v[0], -lim, lim)
  const b = num(v[1], -lim, lim)
  return a === null || b === null ? null : [a, b]
}

export function vec3(v: unknown, lim = 100): Vec3 | null {
  if (!Array.isArray(v) || v.length !== 3) return null
  const out = v.map((x) => num(x, -lim, lim))
  return out.some((x) => x === null) ? null : (out as Vec3)
}

export function unit3(v: unknown): Vec3 | null {
  const a = vec3(v, 10)
  if (!a) return null
  const l = Math.hypot(a[0], a[1], a[2])
  if (l < 1e-6) return null
  return [a[0] / l, a[1] / l, a[2] / l]
}

export function quat(v: unknown): Quat | null {
  if (!Array.isArray(v) || v.length !== 4) return null
  const q = v.map((x) => num(x, -2, 2))
  if (q.some((x) => x === null)) return null
  const [x, y, z, w] = q as number[]
  const l = Math.hypot(x, y, z, w)
  if (l < 1e-6) return null
  return [x / l, y / l, z / l, w / l]
}

export function str(v: unknown, maxLen: number): string | null {
  if (typeof v !== 'string') return null
  // Quita caracteres de control y espacios sobrantes.
  const clean = v.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e]/g, '').trim()
  return clean.slice(0, maxLen)
}

export function oneOf<T extends string>(v: unknown, options: readonly T[]): T | null {
  return typeof v === 'string' && (options as readonly string[]).includes(v) ? (v as T) : null
}

export function color(v: unknown): string | null {
  return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : null
}

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const ROOM_CODE_LENGTH = 4

export function roomCode(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const c = v.trim().toUpperCase()
  const re = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`)
  return re.test(c) ? c : null
}
