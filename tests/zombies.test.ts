// Zombie Table Defense: reglas del mapa y simulación del servidor.

import { describe, expect, it } from 'vitest'
import { defaultCalibration } from '../shared/area'
import type { GameEvent } from '../shared/protocol'
import type { PlayerInfo } from '../shared/types'
import { zombieGame } from '../server/games/zombies'
import type { GameContext } from '../server/games/types'
import {
  DEFENDER,
  PIT_RADIUS,
  WAVE_COUNT,
  WEAPONS,
  Z_STRIDE,
  buildFlowField,
  cellBlocked,
  generateCity,
  waveDef,
  type ZSnapshot,
} from '../shared/zombies'
import { SKILLS, simulate } from '../scripts/simular-zombies'

function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

function setup(seed: number, players = 1, mode = 'coop') {
  let now = 1000
  const events: GameEvent[] = []
  let ended: unknown = null
  const infos = Array.from({ length: players }, (_, i) => ({ id: `p${i + 1}`, name: `J${i + 1}`, characterId: 'volt' }) as PlayerInfo)
  const ctx: GameContext = {
    modeId: mode,
    calibration: () => ({ ...defaultCalibration('table'), version: 1 }),
    players: () => infos,
    pose: () => undefined,
    ping: () => 40,
    emit: (e) => events.push(e),
    now: () => now,
    random: rng(seed),
    end: (r) => {
      ended = r
    },
  }
  const game = zombieGame.create(ctx)
  game.start()
  const advance = (ms: number) => {
    for (let t = 0; t < ms; t += 50) {
      now += 50
      game.tick(0.05)
    }
  }
  const snap = () => game.snapshot() as ZSnapshot
  const zombies = () => {
    const s = snap()
    const out: { id: number; t: number; x: number; z: number; hp: number }[] = []
    for (let i = 0; i < s.z.length; i += Z_STRIDE) out.push({ id: s.z[i], t: s.z[i + 1], x: s.z[i + 2] / 1000, z: s.z[i + 3] / 1000, hp: s.z[i + 5] })
    return out
  }
  return { game, events, advance, snap, zombies, ended: () => ended, time: () => now }
}

describe('Zombie Table Defense: mapa', () => {
  it('la ciudad es igual en el servidor y en cada teléfono (misma semilla)', () => {
    const a = generateCity(0.9, 0.6, 1234)
    const b = generateCity(0.9, 0.6, 1234)
    expect(JSON.stringify(a)).toBe(JSON.stringify(b))
  })

  it('el centro y el anillo de los defensores quedan libres de obstáculos', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const map = generateCity(0.9, 0.6, seed)
      for (const o of map.obstacles) {
        const nx = Math.max(Math.abs(o.x) - o.w / 2, 0)
        const nz = Math.max(Math.abs(o.z) - o.d / 2, 0)
        expect(Math.hypot(nx, nz), `obstáculo ${o.kind} pisa el anillo (semilla ${seed})`).toBeGreaterThan(DEFENDER.ringRadius + 0.01)
      }
    }
  })

  it('desde cada entrada usada hay camino hasta el pozo', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { game } = setup(seed)
      const st = (game as unknown as { debugState(): { map: ReturnType<typeof generateCity> } }).debugState()
      const field = buildFlowField(st.map)
      expect(st.map.gates.length).toBeGreaterThanOrEqual(4)
      for (const g of st.map.gates) {
        expect(cellBlocked(field, g.x, g.z)).toBe(false)
        const i = Math.floor((g.x - field.x0) / 0.01)
        const j = Math.floor((g.z - field.z0) / 0.01)
        expect(Number.isFinite(field.dist[j * field.nx + i]), `entrada sin salida (semilla ${seed})`).toBe(true)
      }
    }
  })
})

describe('Zombie Table Defense: partida', () => {
  it('sin defensa, los zombies llegan al centro, infectan y se pierde', () => {
    const { advance, events, ended } = setup(7)
    advance(3 * 60_000)
    expect(events.some((e) => e.k === 'zinfect')).toBe(true)
    expect(events.some((e) => e.k === 'zover' && e.outcome === 'defeat')).toBe(true)
    expect((ended() as { outcome: string }).outcome).toBe('defeat')
  })

  it('al llegar al centro aparecen crías nuevas (la infección se multiplica)', () => {
    const { advance, events } = setup(8)
    advance(60_000)
    const inf = events.find((e) => e.k === 'zinfect')!
    expect(inf).toBeTruthy()
    expect(inf.n).toBe(2)
  })

  it('un disparo apuntado a un zombie viaja, lo alcanza y le baja la vida', () => {
    const { game, advance, events, zombies } = setup(9)
    advance(6000)
    const z = zombies()[0]
    expect(z).toBeTruthy()
    const before = events.length
    game.input('p1', { k: 'action', a: 'fire', data: [0, z.x, 0.02, z.z, z.id] })
    const shot = events.slice(before).find((e) => e.k === 'zshot')
    expect(shot, 'el servidor tiene que emitir el disparo').toBeTruthy()
    advance(600)
    const hit = events.slice(before).find((e) => e.k === 'zhit')
    expect(hit).toBeTruthy()
    // Puede pegarle a ese zombie o a otro que se cruzó, pero no "teletransporta" el impacto.
    const p = hit!.p as number[]
    expect(Math.hypot(p[0] - z.x, p[2] - z.z)).toBeLessThan(0.15)
  })

  it('respeta el tiempo entre disparos de cada arma', () => {
    const { game, advance, events } = setup(10)
    advance(4000)
    const n0 = events.filter((e) => e.k === 'zshot').length
    for (let i = 0; i < 10; i++) game.input('p1', { k: 'action', a: 'fire', data: [0, 0.3, 0.01, 0, 0] })
    expect(events.filter((e) => e.k === 'zshot').length - n0).toBe(1)
  })

  it('no deja usar armas que todavía no se desbloquearon', () => {
    const { game, advance, events } = setup(11)
    advance(4000)
    const tesla = WEAPONS.findIndex((w) => w.id === 'tesla')
    game.input('p1', { k: 'action', a: 'fire', data: [tesla, 0.3, 0.01, 0, 0] })
    expect(events.some((e) => e.k === 'ztesla')).toBe(false)
  })

  it('ignora entradas con números inválidos', () => {
    const { game, advance } = setup(12)
    advance(4000)
    expect(() => {
      game.input('p1', { k: 'action', a: 'fire', data: [Number.NaN, Infinity, -Infinity, 1e300, 7] })
      game.input('p1', { k: 'action', a: 'stand', data: [] })
      game.input('p1', { k: 'action', a: 'nada' })
      game.input('p1', { k: 'action', a: 'special', data: [1e9, -1e9] })
      game.input('desconocido', { k: 'action', a: 'fire', data: [0, 0, 0, 0, 0] })
    }).not.toThrow()
  })

  it('las oleadas crecen y se ajustan a la cantidad de jugadores', () => {
    const total = (n: number, p: number) => Object.values(waveDef(n, p).counts).reduce((a, b) => a + (b ?? 0), 0)
    for (let n = 2; n <= WAVE_COUNT - 1; n++) if (n !== 5) expect(total(n, 1)).toBeGreaterThanOrEqual(total(n - 1, 1) - 6)
    expect(total(6, 2)).toBeGreaterThan(total(6, 1))
    expect(waveDef(10, 2).boss!.hp).toBeGreaterThan(waveDef(10, 1).boss!.hp)
  })

  it('el pozo está en el centro del mapa', () => {
    const { zombies, advance } = setup(13)
    advance(30_000)
    // Ningún zombie se queda dentro del pozo (lo alcanzan y desaparecen).
    for (const z of zombies()) if (z.t !== 6) expect(Math.hypot(z.x, z.z)).toBeGreaterThan(PIT_RADIUS * 0.3)
  })
})

describe('Zombie Table Defense: equilibrio (bots)', () => {
  it('un novato no gana, pero pasa las primeras oleadas', () => {
    for (const seed of [101, 202, 303]) {
      const r = simulate(seed, 1, SKILLS.novato)
      expect(r.outcome).toBe('defeat')
      expect(r.wave).toBeGreaterThanOrEqual(3)
    }
  })

  it('dos jugadores buenos ganan las diez oleadas', () => {
    for (const seed of [101, 202]) {
      const r = simulate(seed, 2, SKILLS.bueno)
      expect(r.outcome).toBe('victory')
    }
  })
})
