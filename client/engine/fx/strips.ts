// Líneas con grosor real (las líneas WebGL miden 1 px y no se ven sobre papel blanco).
// Cada segmento se convierte en un rectángulo plano sobre el plano indicado.

import { BufferGeometry, Color, Float32BufferAttribute, Mesh, MeshBasicMaterial } from 'three'

/**
 * segs: lista plana x1, y1, x2, y2 (coordenadas del plano). plane: 'xy' (hoja, z = lift)
 * o 'xz' (área, y = lift).
 */
export function stripGeometry(segs: number[], width: number, plane: 'xy' | 'xz', lift = 0): BufferGeometry {
  const pos: number[] = []
  const h = width / 2
  const put = (a: number, b: number) => (plane === 'xy' ? pos.push(a, b, lift) : pos.push(a, lift, b))
  for (let i = 0; i < segs.length; i += 4) {
    const [x1, y1, x2, y2] = [segs[i], segs[i + 1], segs[i + 2], segs[i + 3]]
    const len = Math.hypot(x2 - x1, y2 - y1) || 1
    // Se alarga medio grosor en cada punta para que las esquinas cierren.
    const dx = ((x2 - x1) / len) * h
    const dy = ((y2 - y1) / len) * h
    const nx = -dy
    const ny = dx
    const ax = x1 - dx
    const ay = y1 - dy
    const bx = x2 + dx
    const by = y2 + dy
    put(ax + nx, ay + ny)
    put(ax - nx, ay - ny)
    put(bx - nx, by - ny)
    put(ax + nx, ay + ny)
    put(bx - nx, by - ny)
    put(bx + nx, by + ny)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(pos, 3))
  return g
}

export function stripMesh(segs: number[], width: number, plane: 'xy' | 'xz', color: string, opacity = 1, lift = 0, onTop = true): Mesh {
  const m = new Mesh(
    stripGeometry(segs, width, plane, lift),
    new MeshBasicMaterial({ color: new Color(color), transparent: true, opacity, depthTest: !onTop, depthWrite: false, toneMapped: false, side: 2 }),
  )
  m.renderOrder = 30
  return m
}

/** Segmentos de un rectángulo centrado. */
export function rectSegs(cx: number, cy: number, w: number, h: number): number[] {
  const x0 = cx - w / 2
  const x1 = cx + w / 2
  const y0 = cy - h / 2
  const y1 = cy + h / 2
  return [x0, y0, x1, y0, x1, y0, x1, y1, x1, y1, x0, y1, x0, y1, x0, y0]
}
