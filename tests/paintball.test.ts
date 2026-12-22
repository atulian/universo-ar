import { describe, expect, it } from 'vitest'
import { getMode, getGame, minPlayers } from '../shared/games'
import { BOMB, Coverage, KO_MS, ROUND_COUNT_MS, ROUND_PAUSE_MS, PAINT_COUNTDOWN_MS, PAINT_WEAPONS, PART, assignPaint, packSplats, targetId, unpackSplats, type PaintSnapshot } from '../shared/paintball'
import { paintballGame } from '../server/games/paintball'
import { BodyTracker, KP, bodyFrames, dollBody, hitBody, partPoint } from '../client/games/paintball/body'

function setup(modeId = 'duelo', ids = ['a', 'b']) {
  let now = 1000
  const events: any[] = []
  let result: any = null
  const players = ids.map((id, i) => ({ id, name: id, color: ['#ff2d87', '#19c8ff'][i], characterId: 'volt', connected: true }))
  const game = paintballGame.create({
    modeId,
    calibration: () => ({}) as never,
    players: () => players as never,
    pose: () => null,
    ping: () => 0,
    emit: (e: any) => events.push(e),
    now: () => now,
    random: () => 0.5,
    end: (r: any) => (result = r),
  } as never)
  game.start()
  const step = (ms: number) => {
    for (let t = 0; t < ms; t += 50) {
      now += 50
      game.tick(0.05)
    }
  }
  step(PAINT_COUNTDOWN_MS)
  return {
    game,
    events,
    step,
    advance: (ms: number) => (now += ms),
    fire: (by: string, w: number, ...hits: number[]) => game.input(by, { k: 'action', a: 'fire', data: [w, ...hits] } as never),
    snap: () => game.snapshot() as PaintSnapshot,
    result: () => result,
  }
}
const CHEST = [PART.torso, 0, 0.3, 0]
const HEAD = [PART.head, 0, 0, 0]

describe('Paintball: reglas en el servidor', () => {
  it('un acierto baja vida, gasta una bala y deja la mancha con el color de quien tiró', () => {
    const s = setup()
    s.fire('a', 0, ...CHEST)
    const snap = s.snap()
    expect(snap.players.b.hp).toBe(88)
    expect(snap.players.a.ammo[0]).toBe(11)
    expect(snap.players.a.score).toBe(12)
    const hit = s.events.find((e) => e.k === 'phit')
    const [splat] = unpackSplats(hit.s)
    expect(splat).toMatchObject({ part: PART.torso, by: 0 })
    expect(snap.colors[splat.by]).toBe('#ff2d87')
  })
  it('la cabeza vale doble', () => {
    const s = setup()
    s.fire('a', 0, ...HEAD)
    expect(s.snap().players.b.hp).toBe(76)
  })
  it('no acepta disparos más rápidos que el arma ni sin balas', () => {
    const s = setup()
    s.fire('a', 0, ...CHEST)
    s.fire('a', 0, ...CHEST)
    expect(s.snap().players.b.hp).toBe(88)
    for (let i = 0; i < 20; i++) {
      s.advance(260)
      s.fire('a', 0)
    }
    expect(s.snap().players.a.ammo[0]).toBe(0)
  })
  it('ignora datos inventados: partes que no existen y perdigones de más', () => {
    const s = setup()
    s.fire('a', 0, 99, 0, 0, 0)
    s.advance(500)
    s.fire('a', 0, ...HEAD, ...HEAD, ...HEAD, ...HEAD, ...HEAD)
    s.advance(500)
    s.fire('a', 0, 1, Number.NaN, 0, 0)
    s.fire('a', 7, ...HEAD)
    s.fire('x', 0, ...HEAD)
    expect(s.snap().players.b.hp).toBe(76)
  })
  it('la bomba solo sale con la carga llena', () => {
    const s = setup()
    s.fire('a', BOMB, ...CHEST)
    expect(s.snap().players.b.hp).toBe(100)
  })
  it('recarga sola al vaciarse y tarda lo que dice el arma', () => {
    const s = setup()
    for (let i = 0; i < 5; i++) {
      s.fire('a', 2)
      s.advance(PAINT_WEAPONS[2].cooldown)
    }
    expect(s.snap().players.a.ammo[2]).toBe(0)
    s.step(PAINT_WEAPONS[2].reload)
    expect(s.snap().players.a.ammo[2]).toBe(5)
  })
  it('a cero queda fuera, vuelve con vida y protección, y la pintura se conserva', () => {
    const s = setup()
    for (let i = 0; i < 5; i++) {
      s.fire('a', 0, ...HEAD)
      s.advance(300)
    }
    let p = s.snap().players
    expect(p.b.ko).toBeGreaterThan(0)
    expect(p.a.downs).toBe(1)
    s.fire('b', 0, ...HEAD)
    expect(s.snap().players.a.hp).toBe(100)
    const painted = p.b.pct
    s.step(KO_MS)
    p = s.snap().players
    expect(p.b).toMatchObject({ hp: 100, ko: 0, sh: 1 })
    expect(p.b.pct).toBe(painted)
    s.fire('a', 0, ...HEAD)
    expect(s.snap().players.b.hp).toBe(100)
  })
  it('el duelo termina por tiempo', () => {
    const d = setup()
    d.fire('a', 0, ...CHEST)
    d.step(180_000)
    expect(d.result().lines.find((l: any) => l.playerId === 'a').score).toBe(12)
  })
  it('por rondas: cada caída cierra la ronda, hay cuenta regresiva y gana quien llega a tres', () => {
    const c = setup('rondas')
    for (let k = 1; k <= 3; k++) {
      expect(c.snap()).toMatchObject({ round: k, phase: 'play' })
      while (!c.snap().players.b.ko && !c.result()) {
        c.fire('a', 0, ...HEAD)
        c.step(300)
      }
      if (k === 3) break
      const painted = c.snap().players.b.pct
      c.step(ROUND_PAUSE_MS)
      const s = c.snap()
      expect(s.phase).toBe('count')
      expect(s.left).toBeGreaterThan(3000)
      expect(s.players.b).toMatchObject({ hp: 100, ko: 0, pct: painted })
      // Durante la cuenta no se puede disparar.
      c.fire('a', 0, ...HEAD)
      expect(c.snap().players.b.hp).toBe(100)
      c.step(ROUND_COUNT_MS)
    }
    expect(c.result().lines[0]).toMatchObject({ score: 3 })
  })
  it('mientras se espera se practica sin reloj ni cuenta', () => {
    const w = setup('calentar', ['a'])
    expect(w.snap()).toMatchObject({ phase: 'play', left: -1 })
    w.step(120_000)
    expect(w.result()).toBeFalsy()
    w.fire('a', 0, ...CHEST)
    expect(w.snap().players[targetId('a')].hp).toBe(88)
  })
  it('la práctica es de una sola persona contra un blanco', () => {
    expect(minPlayers(getGame('paintball')!, 'practica')).toBe(1)
    expect(minPlayers(getGame('paintball')!, 'duelo')).toBe(2)
    expect(getMode(getGame('paintball')!, 'practica').virtual).toBe(true)
    const s = setup('practica', ['a'])
    s.fire('a', 0, ...CHEST)
    expect(s.snap().players[targetId('a')].hp).toBe(88)
  })
  it('si alguien se va, la partida termina', () => {
    const s = setup()
    s.game.playerLeft('b')
    expect(s.result().lines.map((l: any) => l.name)).toEqual(['a', 'b'])
  })
})

describe('Paintball: datos', () => {
  it('las manchas viajan compactas sin perder el lugar', () => {
    const l = [{ id: 7, part: 1, u: -0.42, v: 0.33, side: 1, size: 0.14, seed: 12, by: 0 }]
    expect(unpackSplats(packSplats(l))).toEqual(l)
  })
  it('el porcentaje crece y nunca pasa de 100', () => {
    const c = new Coverage()
    let last = 0
    for (let i = 0; i < 400; i++) {
      c.add({ part: i % 10, side: Math.floor(i / 10) % 2, size: 0.2 })
      expect(c.percent()).toBeGreaterThanOrEqual(last)
      last = c.percent()
    }
    expect(last).toBeLessThanOrEqual(100)
    expect(last).toBeGreaterThan(80)
  })
  it('dos colores parecidos o grises se cambian por pinturas distinguibles', () => {
    const [a, b] = assignPaint(['#ff2d87', '#ff3080'])
    expect(a).toBe('#ff2d87')
    expect(b).not.toBe('#ff3080')
    expect(assignPaint(['#888888'])[0]).not.toBe('#888888')
  })
})

describe('Paintball: cuerpo en pantalla', () => {
  const front = bodyFrames(dollBody(200, 320, 0))!
  const back = bodyFrames(dollBody(200, 320, 1))!
  it('reconoce cada parte y lo que está afuera', () => {
    expect(front.side).toBe(0)
    expect(back.side).toBe(1)
    expect(hitBody(front, 100, 35)?.part).toBe(PART.head)
    expect(hitBody(front, 100, 110)?.part).toBe(PART.torso)
    expect(hitBody(front, 5, 10)).toBeNull()
    // La pierna izquierda de la persona está a la derecha de la imagen.
    expect(hitBody(front, 124, 200)?.part).toBe(PART.thighL)
  })
  it('una mancha se dibuja donde cayó, también si la persona se mueve o se acerca', () => {
    const h = hitBody(front, 112, 105)!
    const [x, y] = partPoint(front.parts[h.part], h.u, h.v)
    expect(Math.hypot(x - 112, y - 105)).toBeLessThan(0.5)
    const near = dollBody(400, 640, 0)
    for (let i = 0; i < near.length; i += 3) near[i] += 50
    const [nx, ny] = partPoint(bodyFrames(near)!.parts[h.part], h.u, h.v)
    expect(nx).toBeCloseTo(274, 0)
    expect(ny).toBeCloseTo(210, 0)
  })
  it('en modo selfie el lado del cuerpo sigue siendo el mismo', () => {
    const m = dollBody(200, 320, 0)
    for (let i = 0; i < m.length; i += 3) m[i] = 200 - m[i]
    const f = bodyFrames(m, true)!
    expect(f.side).toBe(0)
    const h = hitBody(front, 112, 105)!
    expect(partPoint(f.parts[h.part], h.u, h.v)[0]).toBeCloseTo(88, 0)
    const arm = hitBody(front, front.parts[PART.thighL].ox + 4, 200)!
    const p = partPoint(front.parts[arm.part], arm.u, arm.v)
    const q = partPoint(f.parts[arm.part], arm.u, arm.v)
    expect(q[0]).toBeCloseTo(200 - p[0], 0)
  })
  it('el suavizado sigue a alguien que camina sin quedarse atrás', () => {
    const t = new BodyTracker()
    for (let k = 0; k <= 30; k++) {
      const b = dollBody(200, 320, 0)
      for (let i = 0; i < b.length; i += 3) b[i] += k * 10
      t.push(b, k * 50)
    }
    const b = t.get(1550)!
    expect(b[KP.nose * 3]).toBeGreaterThan(100 + 300 - 12)
    expect(b[KP.nose * 3]).toBeLessThan(100 + 310 + 25)
    expect(t.get(2500)).toBeNull()
  })
})
