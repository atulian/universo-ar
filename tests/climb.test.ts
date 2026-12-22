import { describe, expect, it } from 'vitest'
import {
  EXIT_X, EXIT_Y, FLOOR_Y, H, JUMP_V, PIECES, W, baseMap, canPlace, dealHand, ledges, newClimber, packPieces, plankSolid, stepClimber, tideAt, unpackPieces,
  type Climber, type Pad, type Piece, type WorldView,
} from '../shared/climb'
import { climbGame } from '../server/games/climb'

const seeded = (s: number) => () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646
const world = (pieces: Piece[], o: Partial<WorldView> = {}): WorldView => ({ pieces, t: 0, broken: new Map(), tide: -9, others: [], ...o })
const run = (c: Climber, w: WorldView, pad: Pad | ((c: Climber, i: number) => Pad), secs: number, stop?: (c: Climber) => boolean) => {
  const out: string[] = []
  for (let i = 0; i < secs * 60; i++) {
    const r = stepClimber(c, typeof pad === 'function' ? pad(c, i) : pad, 1 / 60, w)
    w.t += 1000 / 60
    out.push(...r.bumps)
    if (r.dead !== null) out.push(`muere:${r.dead}`)
    if (r.exit) out.push('sale')
    if (r.dead !== null || r.exit || stop?.(c)) break
  }
  return out
}

/** Robot simple: va al apoyo más cercano de más arriba, salta y se cuelga. Prueba que el mapa se puede. */
function solve(pieces: Piece[], tide: (t: number) => number = () => -9): { ok: boolean; secs: number } {
  const c = newClimber(W / 2, FLOOR_Y)
  const w = world(pieces)
  let i = 0
  let goal: ReturnType<typeof ledges>[number] | undefined
  const at = (l: { x0: number; x1: number }) => Math.max(l.x0 + 0.3, Math.min(l.x1 - 0.3, c.x))
  for (; i < 60 * 60; i++) {
    // Elige a dónde ir parado, y en el aire no cambia de idea.
    if (c.ground) {
      const tops = ledges(w).filter((l) => l.y > c.y + 0.4 && l.y < c.y + 3.2)
      goal = tops.sort((p, q) => Math.abs(at(p) - c.x) - Math.abs(at(q) - c.x) + (p.y - q.y) * 0.2)[0]
    }
    const gx = goal ? at(goal) : W / 2
    const dx = Math.abs(gx - c.x) > 0.15 ? Math.sign(gx - c.x) : 0
    const jump = c.ground ? !!goal && Math.abs(gx - c.x) < 1.6 && i % 4 < 2 : true
    const r = stepClimber(c, { dx, jump }, 1 / 60, w)
    w.t += 1000 / 60
    w.tide = tide(w.t)
    if (r.dead !== null) return { ok: false, secs: i / 60 }
    if (r.exit) return { ok: true, secs: i / 60 }
  }
  return { ok: false, secs: i / 60 }
}

describe('física de la escalada', () => {
  it('salta unas dos celdas y media y cae parado', () => {
    const c = newClimber(5, FLOOR_Y)
    const w = world([])
    run(c, w, { dx: 0, jump: false }, 0.1)
    expect(c.ground).toBe(true)
    let top = 0
    run(c, w, (k) => ((top = Math.max(top, k.y)), { dx: 0, jump: true }), 1)
    expect(top - FLOOR_Y).toBeGreaterThan(2.3)
    expect(top - FLOOR_Y).toBeLessThan((JUMP_V * JUMP_V) / 56 + 0.1)
    expect(c.ground).toBe(true)
  })
  it('da lo mismo a 30 que a 120 cuadros por segundo', () => {
    const go = (fps: number) => {
      const c = newClimber(2, FLOOR_Y)
      const w = world([])
      for (let i = 0; i < fps * 0.8; i++) stepClimber(c, { dx: 1, jump: i / fps > 0.1 }, 1 / fps, w)
      return c
    }
    expect(Math.abs(go(30).x - go(120).x)).toBeLessThan(0.15)
    expect(Math.abs(go(30).y - go(120).y)).toBeLessThan(0.35)
  })
  it('se cuelga del borde y sube solo', () => {
    const c = newClimber(4.1, 2)
    const w = world([{ id: 7, kind: 'viga', x: 5, y: 3, by: -1 }])
    c.vy = 5.6
    const log = run(c, w, { dx: 1, jump: false }, 1.2, (k) => k.ground && k.on === 7)
    expect(log).toContain('cuelga')
    expect(log).toContain('sube')
    expect(c.on).toBe(7)
  })
  it('salta de pared en pared', () => {
    const c = newClimber(0.31, 5)
    c.vy = -1
    const w = world([])
    const log = run(c, w, (k, i) => ({ dx: -1, jump: i > 5 && k.vx <= 0.01 }), 0.3)
    expect(log).toContain('pared')
    expect(c.vx).toBeGreaterThan(0)
  })
  it('el resorte, la red y la cabeza de otro dan altura', () => {
    const top = (p: Piece[], others: { x: number; y: number }[] = [], jump = false) => {
      const c = newClimber(5.5, 4.5)
      let y = 0
      run(c, world(p, { others }), (k) => ((y = Math.max(y, k.y)), { dx: 0, jump }), 2)
      return y
    }
    expect(top([{ id: 1, kind: 'resorte', x: 5, y: 1, by: 0 }])).toBeGreaterThan(6.5)
    expect(top([{ id: 1, kind: 'red', x: 5, y: 3, by: 0 }], [], true)).toBeGreaterThan(8)
    expect(top([], [{ x: 5.5, y: FLOOR_Y }])).toBeGreaterThan(4.6)
  })
  it('las trampas y el agua lastiman; el cable solo cuando tiene corriente', () => {
    const fall = (p: Piece, t = 0) => run(newClimber(p.x + 0.5, p.y + 1.6), world([p], { t }), { dx: 0, jump: false }, 0.4)
    expect(fall({ id: 3, kind: 'clavos', x: 4, y: 3, by: 0 })).toContain('muere:3')
    const zap = { id: 3, kind: 'cable', x: 4, y: 3, by: 0 } as Piece
    const start = 2600 - ((3 * 733) % 2600)
    expect(fall(zap, start + 50)).toContain('muere:3')
    expect(fall(zap, start + 1050)).not.toContain('muere:3')
    expect(run(newClimber(5, FLOOR_Y), world([], { tide: 2 }), { dx: 0, jump: false }, 0.1)).toContain('muere:0')
  })
  it('la tabla aguanta un rato, se cae y vuelve', () => {
    expect(plankSolid(undefined, 0)).toBe(true)
    expect(plankSolid(1000, 1300)).toBe(true)
    expect(plankSolid(1000, 2000)).toBe(false)
    expect(plankSolid(1000, 4500)).toBe(true)
  })
})

describe('mapa', () => {
  it('todos los mapas de base se pueden trepar antes que el agua', () => {
    let slow = 0
    for (let s = 1; s <= 60; s++) {
      const r = solve(baseMap(seeded(s * 7919)), (t) => tideAt(t, 1, true))
      expect(r.ok, `mapa ${s} (${r.secs.toFixed(1)} s)`).toBe(true)
      slow = Math.max(slow, r.secs)
    }
    expect(slow).toBeLessThan(40)
  })
  it('no deja encimar piezas ni salirse', () => {
    const p = baseMap(seeded(3))
    expect(canPlace(p, 'viga', p[0].x, p[0].y)).toBe(false)
    expect(canPlace([], 'viga', W - 2, 5)).toBe(false)
    expect(canPlace([], 'red', 3, 10)).toBe(false)
    expect(canPlace([], 'clavos', 3, 1)).toBe(false)
    expect(canPlace([], 'viga', 3, 5)).toBe(true)
  })
  it('reparte ayudas y trampas', () => {
    const trap = (k: string) => PIECES.find((p) => p.kind === k)!.trap
    for (let s = 1; s < 40; s++) {
      const h = dealHand(seeded(s * 31), true)
      expect(new Set(h).size).toBe(3)
      expect(h.some(trap)).toBe(true)
      expect(h.some((k) => !trap(k))).toBe(true)
    }
  })
  it('las piezas viajan y vuelven iguales', () => {
    const p = baseMap(seeded(9))
    expect(unpackPieces(packPieces(p))).toEqual(p)
  })
})

function setup(modeId: string, ids = ['a', 'b']) {
  const s: any = { now: 1000, events: [], result: null }
  const players = ids.map((id) => ({ id, name: id.toUpperCase(), color: '#fff', connected: true }))
  const g = climbGame.create({
    modeId, calibration: () => null as never, players: () => players as never, pose: () => undefined, ping: () => 40,
    emit: (e) => s.events.push(e), now: () => s.now, random: seeded(77), end: (r) => (s.result = r),
  })
  g.start()
  const act = (id: string, a: string, data: number[] = []) => g.input(id, { k: 'action', a, data })
  const wait = (ms: number) => { for (const end = s.now + ms; s.now < end; ) { s.now += 50; g.tick(0.05) } }
  const snap = () => g.snapshot() as any
  const climbTo = (id: string, x: number, y: number) => {
    const p = snap().players[id]
    const n = Math.ceil(Math.hypot(x - p.x, y - p.y) / 0.5)
    for (let i = 1; i <= n; i++) { s.now += 40; act(id, 'pos', [p.x + ((x - p.x) * i) / n, p.y + ((y - p.y) * i) / n, 0, 0, 1, 1]) }
  }
  const skipBuild = () => { for (const id of ids) act(id, 'listo', [1]); wait(100); wait(3050) }
  return { g, s, act, wait, snap, climbTo, skipBuild, players }
}

describe('partida de escalada', () => {
  it('arma, cuenta y trepa', () => {
    const t = setup('race')
    expect(t.snap().phase).toBe('armar')
    const hand = t.snap().players.a.hand
    let done = false
    for (let y = 2; y < 11 && !done; y++) for (let x = 0; x < W && !done; x++) {
      const before = t.snap().pieces.length
      t.act('a', 'poner', [0, x, y])
      done = t.snap().pieces.length > before
    }
    expect(done).toBe(true)
    expect(t.snap().players.a.hand[0]).toBe(null)
    t.act('a', 'poner', [0, 0, 0])
    expect(t.snap().players.a.hand.slice(1)).toEqual(hand.slice(1))
    t.act('a', 'listo', [1])
    t.wait(200)
    expect(t.snap().phase).toBe('armar')
    t.act('b', 'listo', [1])
    t.wait(100)
    expect(t.snap().phase).toBe('cuenta')
    t.wait(3050)
    expect(t.snap().phase).toBe('trepar')
  })
  it('rechaza un salto de mapa y llegar sin haber subido', () => {
    const t = setup('race')
    t.skipBuild()
    t.act('a', 'llega')
    expect(t.snap().players.a.st).toBe(0)
    t.act('a', 'pos', [5, EXIT_Y, 0, 0, 1, 0])
    expect(t.snap().players.a.y).toBeLessThan(2)
    expect(t.s.events.some((e: any) => e.k === 'vuelve')).toBe(true)
  })
  it('carrera: 3 y 1 por llegar, cuatro rondas y final', () => {
    const t = setup('race')
    for (let r = 0; r < 4; r++) {
      t.skipBuild()
      for (const id of ['a', 'b']) { t.climbTo(id, (EXIT_X[0] + EXIT_X[1]) / 2, EXIT_Y); t.act(id, 'llega') }
      t.wait(100)
      expect(t.snap().phase).toBe('puntos')
      t.wait(4900)
    }
    expect(t.s.result.lines.map((l: any) => l.score)).toEqual([12, 4])
  })
  it('caer en una trampa ajena suma a quien la puso; el agua te deja afuera', () => {
    const t = setup('race')
    const g = t.g as any
    g.pieces.push({ id: 500, kind: 'clavos', x: 9, y: 11, by: 1 })
    t.skipBuild()
    t.act('a', 'cae', [500])
    expect(t.snap().players.b.pts).toBe(1)
    expect(t.snap().players.a.st).toBe(1)
    t.wait(1400)
    expect(t.snap().players.a.st).toBe(0)
    t.wait(75_000)
    expect(t.snap().round > 1 || t.snap().phase !== 'trepar').toBe(true)
  })
  it('equipo: la burbuja se rescata, hay vidas y termina', () => {
    const t = setup('coop')
    t.skipBuild()
    t.act('a', 'cae', [0])
    const a = t.snap().players.a
    expect(a.st).toBe(1)
    expect(a.back).toBeGreaterThan(4000)
    t.climbTo('b', a.x, a.y)
    expect(t.snap().players.a.st).toBe(0)
    expect(t.s.events.some((e: any) => e.k === 'rescate')).toBe(true)
    for (let i = 0; i < 3; i++) { if (i) t.skipBuild(); t.wait(110_000) }
    expect(t.s.result.outcome).toBe('defeat')
  })
  it('se puede solo, sumar gente a mitad y seguir si alguien se va', () => {
    const t = setup('coop', ['a'])
    t.players.push({ id: 'b', name: 'B', color: '#fff', connected: true })
    t.g.playerJoined('b')
    expect(t.snap().players.b.hand.length).toBe(3)
    t.g.playerLeft('b')
    expect(t.s.result).toBe(null)
    t.g.playerLeft('a')
    expect(t.s.result).toBeTruthy()
  })
  it('la práctica no tiene agua ni final', () => {
    const t = setup('prueba', ['a'])
    expect(t.snap().phase).toBe('trepar')
    t.wait(120_000)
    expect(t.snap().players.a.st).toBe(0)
    expect(H).toBeGreaterThan(EXIT_Y)
  })
})
