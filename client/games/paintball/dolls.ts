// Muñecos guardados: cómo quedó cada persona al final. Solo datos de las manchas, nunca fotos.

export interface SavedDoll {
  at: number
  round: string
  people: { name: string; pct: number; score: number; splats: number[]; color?: string }[]
  colors: string[]
}

const KEY = 'uar.munecos'
const KEEP = 12

export function loadDolls(): SavedDoll[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

export function saveDolls(d: SavedDoll): void {
  try {
    const list = loadDolls().filter((x) => x.round !== d.round)
    localStorage.setItem(KEY, JSON.stringify([d, ...list].slice(0, KEEP)))
  } catch {
    /* sin espacio: el muñeco se ve igual en los resultados */
  }
}
