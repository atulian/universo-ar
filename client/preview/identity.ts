// Identidad para la vista previa en una sola página (sin Node): reemplaza a server/identity.ts.
// No protege contra suplantación; en la vista previa el "servidor" corre en el mismo teléfono.

function randomId(n: number): string {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-'
  const bytes = new Uint8Array(n)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => abc[b & 63]).join('')
}

export function newPlayerId(): string {
  return 'p_' + randomId(12)
}

export function tokenFor(playerId: string): string {
  return 'local-' + playerId
}

export function verifyToken(playerId: unknown, token: unknown): playerId is string {
  return typeof playerId === 'string' && /^p_[A-Za-z0-9_-]{6,20}$/.test(playerId) && token === tokenFor(playerId)
}
