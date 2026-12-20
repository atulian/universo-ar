// Identidad de jugador sin base de datos: token = HMAC(secreto, playerId).
// Permite reconectar y recuperar el lugar en la sala sin que otro pueda suplantarte.

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

const SECRET = process.env.UAR_SECRET || randomBytes(32).toString('hex')

export function newPlayerId(): string {
  return 'p_' + randomBytes(9).toString('base64url')
}

export function tokenFor(playerId: string): string {
  return createHmac('sha256', SECRET).update(playerId).digest('base64url')
}

export function verifyToken(playerId: unknown, token: unknown): playerId is string {
  if (typeof playerId !== 'string' || typeof token !== 'string') return false
  if (!/^p_[A-Za-z0-9_-]{6,20}$/.test(playerId)) return false
  const expected = Buffer.from(tokenFor(playerId))
  const given = Buffer.from(token)
  return expected.length === given.length && timingSafeEqual(expected, given)
}
