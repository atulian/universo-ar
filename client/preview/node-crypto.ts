// Lo poco de node:crypto que usa el servidor de salas, para correrlo en el navegador.
export function randomInt(max: number): number {
  const a = new Uint32Array(1)
  crypto.getRandomValues(a)
  return a[0] % max
}
