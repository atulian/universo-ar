// Simulación del Laboratorio en el servidor: colisiones de disparos y aparición de orbes.

import { describe, expect, it } from 'vitest'
import { defaultCalibration } from '../shared/area'
import { LAB_OBJECTS, ORB_HIT_RADIUS, ORB_RADIUS, rayCylinder, type LabSnapshot } from '../shared/lab'
import type { GameEvent } from '../shared/protocol'
import type { PlayerInfo, Vec3 } from '../shared/types'
import { getServerGame } from '../server/games'
import type { GameContext } from '../server/games/types'

function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

function setup(seed: number) {
  let now = 1000
  const events: GameEvent[] = []
  const player: PlayerInfo = {
    id: 'p1',
    name: 'Ana',
    avatar: 'visor',
    color: '#ffffff',
    characterId: 'volt',
    ready: true,
    connected: true,
    aligned: true,
    trackingQuality: 1,
    ping: 40,
    joinedAt: 0,
  }
  // Teléfono a 60 cm del centro, 45 cm de alto, del lado del frente del área.
  const eye: Vec3 = [0.05, 0.45, 0.6]
  const ctx: GameContext = {
    modeId: 'orbs',
    calibration: () => ({ ...defaultCalibration('table'), version: 1 }),
    players: () => [player],
    pose: () => ({ p: eye, q: [0, 0, 0, 1] }),
    ping: () => 40,
    emit: (e) => events.push(e),
    now: () => now,
    random: rng(seed),
    end: () => undefined,
  }
  const game = getServerGame('lab')!.create(ctx)
  game.start()
  const advance = (ms: number) => {
    for (let t = 0; t < ms; t += 50) {
      now += 50
      game.tick(0.05)
    }
  }
  return { game, events, eye, advance, time: () => now }
}

describe('Laboratorio: orbes y disparos', () => {
  it('los orbes nunca aparecen dentro de un objeto', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { game, advance } = setup(seed)
      advance(3000 + 20000)
      const snap = game.snapshot() as LabSnapshot
      for (const orb of snap.orbs) {
        for (const def of LAB_OBJECTS) {
          const o = snap.o.find((x) => x.i === def.id)!
          const d = Math.hypot(orb.x - o.x, orb.z - o.z)
          const inside = d < def.radius + ORB_RADIUS && orb.y < def.height + ORB_RADIUS
          expect(inside, `orbe ${orb.i} dentro de ${def.id} (semilla ${seed})`).toBe(false)
        }
      }
    }
  })

  it('apuntar al centro de un orbe visible siempre acierta', () => {
    let shots = 0
    let hits = 0
    let occluded = 0
    for (let seed = 1; seed <= 15; seed++) {
      const { game, events, eye, advance } = setup(seed)
      advance(3000)
      for (let round = 0; round < 25; round++) {
        advance(900)
        const snap = game.snapshot() as LabSnapshot
        const orb = snap.orbs.find((o) => o.g === 0)
        if (!orb) continue
        const dir: Vec3 = [orb.x - eye[0], orb.y - eye[1], orb.z - eye[2]]
        const n = Math.hypot(...dir)
        const d = dir.map((v) => v / n) as Vec3
        // ¿Hay un objeto delante del orbe desde este punto de vista?
        const blocked = snap.o.some((o) => {
          const def = LAB_OBJECTS.find((x) => x.id === o.i)!
          const t = rayCylinder(eye, d, o.x, o.z, def.radius, def.height)
          return t !== null && t < n - ORB_HIT_RADIUS
        })
        const before = events.length
        game.input('p1', { k: 'shoot', o: eye, d })
        // Otro orbe delante en la misma línea también cuenta: el tiro pegó en un orbe.
        const hit = events.slice(before).some((e) => e.k === 'orb:hit')
        shots++
        if (blocked) occluded++
        else expect(hit, `orbe ${orb.i} visible no acertado (semilla ${seed})`).toBe(true)
        if (hit) hits++
      }
    }
    expect(shots).toBeGreaterThan(200)
    // Los únicos fallos posibles son orbes tapados por un objeto.
    expect(hits + occluded).toBeGreaterThanOrEqual(shots)
  })

  it('el disparo falla si pasa lejos de todo', () => {
    const { game, events, eye, advance } = setup(3)
    advance(3500)
    const before = events.length
    game.input('p1', { k: 'shoot', o: eye, d: [0, 1, 0] })
    const shot = events.slice(before).find((e) => e.k === 'shot')
    expect(shot?.hit).toBe('')
  })
})
