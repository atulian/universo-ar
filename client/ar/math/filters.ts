// Filtro One Euro (Casiez et al. 2012): suaviza el temblor cuando el teléfono está quieto
// y casi no agrega retraso cuando se mueve rápido.

function alpha(cutoff: number, dt: number): number {
  const tau = 1 / (2 * Math.PI * cutoff)
  return 1 / (1 + tau / dt)
}

export class OneEuroVec {
  private x: number[] | null = null
  private dx: number[] | null = null

  constructor(
    public minCutoff = 1.2,
    public beta = 6,
    public dCutoff = 1.0,
  ) {}

  reset(): void {
    this.x = null
    this.dx = null
  }

  filter(v: number[], dt: number): number[] {
    if (!this.x || !this.dx || dt <= 0) {
      this.x = v.slice()
      this.dx = v.map(() => 0)
      return this.x.slice()
    }
    const ad = alpha(this.dCutoff, dt)
    const rawD = v.map((val, i) => (val - this.x![i]) / dt)
    this.dx = this.dx.map((d, i) => d + ad * (rawD[i] - d))
    const speed = Math.hypot(...this.dx)
    const a = alpha(this.minCutoff + this.beta * speed, dt)
    this.x = this.x.map((val, i) => val + a * (v[i] - val))
    return this.x.slice()
  }
}

export type Q = [number, number, number, number]

export function slerp(a: Q, b: Q, t: number): Q {
  let [bx, by, bz, bw] = b
  let cos = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw
  if (cos < 0) {
    cos = -cos
    bx = -bx
    by = -by
    bz = -bz
    bw = -bw
  }
  let s0: number
  let s1: number
  if (cos > 0.9995) {
    s0 = 1 - t
    s1 = t
  } else {
    const th = Math.acos(cos)
    const sin = Math.sin(th)
    s0 = Math.sin((1 - t) * th) / sin
    s1 = Math.sin(t * th) / sin
  }
  const out: Q = [a[0] * s0 + bx * s1, a[1] * s0 + by * s1, a[2] * s0 + bz * s1, a[3] * s0 + bw * s1]
  const l = Math.hypot(...out)
  return out.map((v) => v / l) as Q
}

export function quatAngle(a: Q, b: Q): number {
  const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3])
  return 2 * Math.acos(Math.min(1, d))
}

/** One Euro para orientaciones: el corte depende de la velocidad angular. */
export class OneEuroQuat {
  private q: Q | null = null
  private speed = 0

  constructor(
    public minCutoff = 1.2,
    public beta = 1.2,
    public dCutoff = 1.0,
  ) {}

  reset(): void {
    this.q = null
    this.speed = 0
  }

  filter(v: Q, dt: number): Q {
    if (!this.q || dt <= 0) {
      this.q = v.slice() as Q
      return this.q.slice() as Q
    }
    const raw = quatAngle(this.q, v) / dt
    this.speed += alpha(this.dCutoff, dt) * (raw - this.speed)
    const a = alpha(this.minCutoff + this.beta * this.speed, dt)
    this.q = slerp(this.q, v, a)
    return this.q.slice() as Q
  }
}
