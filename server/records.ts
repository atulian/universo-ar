// Récords por juego y modo. Interfaz RecordStore para poder cambiar el almacenamiento
// (archivo JSON hoy; Supabase/Postgres más adelante) sin tocar las salas.

import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { dirname } from 'node:path'
import type { RecordEntry } from '../shared/types'

export interface RecordStore {
  add(entry: RecordEntry): void
  top(gameId: string, modeId: string, limit?: number): RecordEntry[]
}

const KEEP = 50

export class JsonRecordStore implements RecordStore {
  private data: Record<string, RecordEntry[]> = {}
  private saveTimer: NodeJS.Timeout | null = null

  constructor(private file: string | null) {
    if (!file) return
    try {
      this.data = JSON.parse(readFileSync(file, 'utf8'))
    } catch {
      this.data = {}
    }
  }

  add(entry: RecordEntry): void {
    const key = `${entry.gameId}:${entry.modeId}`
    const list = (this.data[key] ??= [])
    list.push(entry)
    list.sort((a, b) => b.score - a.score || a.date - b.date)
    list.length = Math.min(list.length, KEEP)
    this.scheduleSave()
  }

  top(gameId: string, modeId: string, limit = 10): RecordEntry[] {
    return (this.data[`${gameId}:${modeId}`] ?? []).slice(0, limit)
  }

  private scheduleSave(): void {
    if (!this.file || this.saveTimer) return
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      if (!this.file) return
      try {
        mkdirSync(dirname(this.file), { recursive: true })
        const tmp = this.file + '.tmp'
        writeFileSync(tmp, JSON.stringify(this.data))
        renameSync(tmp, this.file)
      } catch (err) {
        console.error('[records] no se pudo guardar', err)
      }
    }, 500)
  }
}
