// Simulador de partidas de Zombie Table Defense con jugadores automáticos.
// Sirve para equilibrar la dificultad: corre partidas completas en el servidor real (sin red)
// con bots de distinta habilidad y muestra hasta qué oleada llegan.
//
//   npx tsx scripts/simular-zombies.ts            (resumen)
//   npx tsx scripts/simular-zombies.ts --detalle  (una línea por partida)

import { defaultCalibration } from '../shared/area'
import type { GameEvent } from '../shared/protocol'
import type { PlayerInfo } from '../shared/types'
import { zombieGame } from '../server/games/zombies'
import type { GameContext } from '../server/games/types'
import { DEFENDER, ITEM_KINDS, WEAPONS, Z_STRIDE, segmentBox, generateCity, type ZSnapshot } from '../shared/zombies'

export interface Skill {
  name: string
  /** Probabilidad de tocar justo sobre el zombie (si no, el disparo va al piso cerca). */
  accuracy: number
  /** Fracción del tiempo que está disparando. */
  uptime: number
  /** Demora de reacción (ms). */
  reaction: number
  /** Se mueve alrededor de la mesa hacia el peligro. */
  moves: boolean
  /** Usa armas especiales (granadas, rayo, lanzallamas, especial). */
  tactics: boolean
}

export const SKILLS: Record<string, Skill> = {
  novato: { name: 'novato', accuracy: 0.55, uptime: 0.55, reaction: 450, moves: false, tactics: false },
  medio: { name: 'medio', accuracy: 0.75, uptime: 0.72, reaction: 300, moves: true, tactics: true },
  bueno: { name: 'bueno', accuracy: 0.9, uptime: 0.88, reaction: 200, moves: true, tactics: true },
}

function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

export interface SimResult {
  outcome: string
  wave: number
  minutes: number
  maxInf: number
  maxOcc: number
  kills: number
  score: number
}

export function simulate(seed: number, players: number, skill: Skill, mode = 'coop', maxMinutes = 30): SimResult {
  let now = 1000
  const events: GameEvent[] = []
  let ended: { outcome: string; teamScore: number; lines: { stats: Record<string, number> }[] } | null = null
  const ids = Array.from({ length: players }, (_, i) => `p${i + 1}`)
  const infos: PlayerInfo[] = ids.map((id, i) => ({
    id,
    name: `Bot ${i + 1}`,
    avatar: 'visor',
    color: '#ffffff',
    characterId: 'volt',
    ready: true,
    connected: true,
    aligned: true,
    trackingQuality: 1,
    ping: 40,
    joinedAt: 0,
  }))
  const random = rng(seed)
  const botRnd = rng(seed * 7919 + 13)
  const ctx: GameContext = {
    modeId: mode,
    calibration: () => ({ ...defaultCalibration('table'), version: 1 }),
    players: () => infos,
    pose: () => undefined,
    ping: () => 40,
    emit: (e) => events.push(e),
    now: () => now,
    random,
    end: (r) => {
      ended = r
    },
  }
  const game = zombieGame.create(ctx)
  game.start()
  let snap = game.snapshot() as ZSnapshot
  const map = generateCity(snap.map.w, snap.map.d, snap.map.seed)
  const nextThink = new Map<string, number>()
  const firing = new Map<string, boolean>()
  let maxInf = 0
  let maxOcc = 0

  const los = (ax: number, az: number, bx: number, bz: number, by: number) =>
    !map.obstacles.some((o) => {
      if (o.kind === 'barricade' && !snapHasBar(snap, o.id)) return false
      const t = segmentBox(ax, DEFENDER.muzzle, az, bx, by, bz, o)
      return t !== null && t < 0.98
    })

  for (let step = 0; step < (maxMinutes * 60_000) / 50 && !ended; step++) {
    now += 50
    game.tick(0.05)
    snap = game.snapshot() as ZSnapshot
    maxInf = Math.max(maxInf, snap.inf)
    maxOcc = Math.max(maxOcc, snap.occ)
    const zs: { id: number; t: number; x: number; z: number; hp: number }[] = []
    for (let i = 0; i < snap.z.length; i += Z_STRIDE) {
      zs.push({ id: snap.z[i], t: snap.z[i + 1], x: snap.z[i + 2] / 1000, z: snap.z[i + 3] / 1000, hp: snap.z[i + 5] })
    }
    for (const [k, pid] of ids.entries()) {
      const d = snap.def.find((x) => x.i === pid)
      if (!d) continue
      if ((nextThink.get(pid) ?? 0) > now) continue
      nextThink.set(pid, now + skill.reaction * (0.6 + botRnd() * 0.8))
      // Ocupado (no dispara) una parte del tiempo, como una persona.
      firing.set(pid, botRnd() < skill.uptime)
      // Recoge mejoras.
      if (snap.it.length && botRnd() < 0.5) {
        game.input(pid, { k: 'action', a: 'pick', data: [snap.it[0]] })
      }
      // Moverse hacia el lado con más peligro.
      if (skill.moves && zs.length) {
        let sx = 0
        let sz = 0
        for (const z of zs) {
          const w = 1 / Math.max(0.05, Math.hypot(z.x, z.z))
          sx += z.x * w
          sz += z.z * w
        }
        const base = Math.atan2(sz, sx) + (k - (players - 1) / 2) * 0.9
        game.input(pid, { k: 'action', a: 'stand', data: [base] })
      } else {
        game.input(pid, { k: 'action', a: 'stand', data: [Math.PI / 2 + k * ((Math.PI * 2) / Math.max(players, 1))] })
      }
      if (!firing.get(pid) || d.s) continue
      // Objetivo: el más cercano al centro que se pueda ver.
      const visible = zs
        .filter((z) => Math.hypot(z.x - d.x, z.z - d.z) < 0.85 && los(d.x, d.z, z.x, z.z, 0.02))
        .sort((a, b) => danger(a) - danger(b))
      const target = visible[0]
      if (skill.tactics && d.sp >= 100 && zs.length >= 4) {
        const c = densest(zs)
        game.input(pid, { k: 'action', a: 'special', data: [c[0], c[1]] })
        continue
      }
      if (!target) continue
      const unlocked = WEAPONS.map((w, i) => ((snap.arms >> i) & 1 ? i : -1)).filter((i) => i >= 0)
      let w = unlocked.includes(2) ? 2 : 0
      const dist = Math.hypot(target.x - d.x, target.z - d.z)
      if (skill.tactics) {
        const near = zs.filter((z) => Math.hypot(z.x - target.x, z.z - target.z) < 0.06).length
        if (unlocked.includes(4) && dist < 0.16 && d.fu > 20) w = 4
        else if (unlocked.includes(3) && near >= 3 && d.ch[3] > 0) w = 3
        else if (unlocked.includes(5) && near >= 2) w = 5
        else if (unlocked.includes(1) && dist < 0.22) w = 1
        else if (unlocked.includes(6) && target.t === 2) w = 6
        else if (unlocked.includes(7) && d.ch[7] > 0 && botRnd() < 0.05) w = 7
      }
      const hit = botRnd() < skill.accuracy
      const ox = hit ? 0 : (botRnd() - 0.5) * 0.06
      const oz = hit ? 0 : (botRnd() - 0.5) * 0.06
      game.input(pid, { k: 'action', a: 'fire', data: [w, target.x + ox, 0.015, target.z + oz, hit ? target.id : 0] })
    }
    // Las armas automáticas siguen disparando mientras el bot "mantiene apretado".
    for (const pid of ids) {
      if (!firing.get(pid)) continue
      const d = snap.def.find((x) => x.i === pid)
      if (!d || d.s) continue
      const w = WEAPONS[d.w]
      if (!w.auto) continue
      const target = zs
        .filter((z) => Math.hypot(z.x - d.x, z.z - d.z) < 0.85 && los(d.x, d.z, z.x, z.z, 0.02))
        .sort((a, b) => danger(a) - danger(b))[0]
      if (!target) continue
      const hit = botRnd() < skill.accuracy
      game.input(pid, {
        k: 'action',
        a: 'fire',
        data: [d.w, target.x + (hit ? 0 : (botRnd() - 0.5) * 0.06), 0.015, target.z + (hit ? 0 : (botRnd() - 0.5) * 0.06), hit ? target.id : 0],
      })
    }
  }
  const e = ended as { outcome: string; teamScore: number; lines: { stats: Record<string, number> }[] } | null
  return {
    outcome: e?.outcome ?? 'tiempo',
    wave: snap.wave,
    minutes: Math.round(((now - 1000) / 60000) * 10) / 10,
    maxInf: Math.round(maxInf),
    maxOcc: Math.round(maxOcc),
    kills: e ? e.lines.reduce((a, l) => a + (l.stats.bajas ?? 0), 0) : 0,
    score: e?.teamScore ?? 0,
  }
}

/** Prioridad de un objetivo (menor = más urgente): el más cercano al centro, y el jefe cuando se acerca. */
function danger(z: { x: number; z: number; t: number }): number {
  const d = Math.hypot(z.x, z.z)
  return z.t === 6 ? d - 0.15 : d
}

function snapHasBar(s: ZSnapshot, id: number): boolean {
  for (let i = 0; i < s.bar.length; i += 2) if (s.bar[i] === id) return true
  return false
}

function densest(zs: { x: number; z: number }[]): [number, number] {
  let best: [number, number] = [zs[0].x, zs[0].z]
  let bestN = 0
  for (const a of zs) {
    const n = zs.filter((b) => Math.hypot(a.x - b.x, a.z - b.z) < 0.12).length
    if (n > bestN) {
      bestN = n
      best = [a.x, a.z]
    }
  }
  return best
}

void ITEM_KINDS

// ───────────── Línea de comandos ─────────────

if (process.argv[1]?.endsWith('simular-zombies.ts')) {
  const detail = process.argv.includes('--detalle')
  const seeds = Number(process.argv.find((a) => a.startsWith('--partidas='))?.split('=')[1] ?? 6)
  const combos: [number, string][] = [
    [1, 'novato'],
    [1, 'medio'],
    [1, 'bueno'],
    [2, 'novato'],
    [2, 'medio'],
    [2, 'bueno'],
  ]
  const only = process.argv.find((a) => a.startsWith('--solo='))?.split('=')[1]
  for (const [players, skillName] of combos) {
    if (only && `${players}-${skillName}` !== only) continue
    const results: SimResult[] = []
    for (let s = 1; s <= seeds; s++) {
      const r = simulate(s * 101, players, SKILLS[skillName])
      results.push(r)
      if (detail) console.log(`  ${players}J ${skillName} semilla ${s}:`, JSON.stringify(r))
    }
    const wins = results.filter((r) => r.outcome === 'victory').length
    const avgWave = results.reduce((a, r) => a + r.wave, 0) / results.length
    const avgMin = results.reduce((a, r) => a + r.minutes, 0) / results.length
    console.log(
      `${players} jugador${players > 1 ? 'es' : ''}, ${skillName.padEnd(6)}: ganan ${wins}/${results.length}, ` +
        `oleada media ${avgWave.toFixed(1)}, ${avgMin.toFixed(1)} min, ` +
        `oleadas: ${results.map((r) => (r.outcome === 'victory' ? 'G' : r.wave)).join(' ')}`,
    )
  }
}
