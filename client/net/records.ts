// Récords del servidor (o de la vista previa local, que corre en la misma página).

import type { RecordEntry } from '../../shared/types'

export async function fetchRecords(gameId: string, modeId: string): Promise<RecordEntry[]> {
  if (__LOCAL_SERVER__) {
    const { localRecords } = await import('../preview/LocalServer')
    return localRecords.top(gameId, modeId, 10)
  }
  const r = await fetch(`/api/records?game=${encodeURIComponent(gameId)}&mode=${encodeURIComponent(modeId)}`)
  if (!r.ok) throw new Error(String(r.status))
  const d = (await r.json()) as { records: RecordEntry[] }
  return d.records
}
