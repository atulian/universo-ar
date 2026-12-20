// Dibujo de la hoja de marcadores (A4 apaisada, milímetros). Una sola fuente de verdad para
// la vista en pantalla, la página imprimible y el PDF/SVG que genera scripts/generar-marcador.ts.

import { BOARD, MARKER_CELLS, MARKER_SIZE, SHEET_HEIGHT, SHEET_WIDTH, markerBits } from './board'

export interface SheetRect {
  x: number
  y: number
  w: number
  h: number
  fill: '#000' | '#fff'
}

export interface SheetText {
  x: number
  y: number
  size: number
  text: string
  anchor: 'start' | 'middle' | 'end'
  weight: 400 | 700
}

export interface SheetLine {
  x1: number
  y1: number
  x2: number
  y2: number
  width: number
}

export const SHEET_W_MM = SHEET_WIDTH * 1000
export const SHEET_H_MM = SHEET_HEIGHT * 1000

/** Hoja → milímetros (origen arriba a la izquierda, Y hacia abajo). */
function toMM(x: number, y: number): [number, number] {
  return [SHEET_W_MM / 2 + x * 1000, SHEET_H_MM / 2 - y * 1000]
}

export function sheetGeometry(): { rects: SheetRect[]; texts: SheetText[]; lines: SheetLine[] } {
  const rects: SheetRect[] = []
  const size = MARKER_SIZE * 1000
  const cell = size / MARKER_CELLS
  for (const m of BOARD) {
    const [x0, y0] = toMM(m.center[0] - MARKER_SIZE / 2, m.center[1] + MARKER_SIZE / 2)
    rects.push({ x: x0, y: y0, w: size, h: size, fill: '#000' })
    const bits = markerBits(m.id)
    for (let r = 0; r < bits.length; r++) {
      for (let c = 0; c < bits[r].length; c++) {
        if (bits[r][c] === 1) rects.push({ x: x0 + (c + 1) * cell, y: y0 + (r + 1) * cell, w: cell, h: cell, fill: '#fff' })
      }
    }
  }
  const texts: SheetText[] = [
    { x: SHEET_W_MM / 2, y: 12, size: 4.2, text: 'Este borde va arriba', anchor: 'middle', weight: 700 },
    { x: 14, y: 12, size: 3.4, text: 'Universo AR', anchor: 'start', weight: 700 },
    { x: SHEET_W_MM - 14, y: 12, size: 3, text: 'Hoja de calibración', anchor: 'end', weight: 400 },
    {
      x: 128,
      y: SHEET_H_MM - 9.5,
      size: 2.9,
      text: 'Imprimí al 100 % (tamaño real). La regla tiene que medir 10 cm.',
      anchor: 'start',
      weight: 700,
    },
    {
      x: 128,
      y: SHEET_H_MM - 5.5,
      size: 2.6,
      text: 'No dobles la hoja ni tapes los cuadrados. Si mide distinto, cargá el ancho en Ajustes.',
      anchor: 'start',
      weight: 400,
    },
  ]
  // Flechas a los costados del texto superior.
  const lines: SheetLine[] = []
  for (const ax of [SHEET_W_MM / 2 - 32, SHEET_W_MM / 2 + 32]) {
    lines.push({ x1: ax, y1: 14, x2: ax, y2: 7, width: 0.6 })
    lines.push({ x1: ax, y1: 7, x2: ax - 2, y2: 9.2, width: 0.6 })
    lines.push({ x1: ax, y1: 7, x2: ax + 2, y2: 9.2, width: 0.6 })
  }
  // Regla de 10 cm para comprobar la escala de impresión.
  const rx = 14
  const ry = SHEET_H_MM - 7
  lines.push({ x1: rx, y1: ry, x2: rx + 100, y2: ry, width: 0.35 })
  for (let i = 0; i <= 100; i += 5) {
    const tall = i % 10 === 0
    lines.push({ x1: rx + i, y1: ry, x2: rx + i, y2: ry - (tall ? 3.2 : 1.8), width: tall ? 0.35 : 0.2 })
  }
  texts.push({ x: rx, y: ry + 3.6, size: 2.4, text: '0', anchor: 'middle', weight: 400 })
  texts.push({ x: rx + 100, y: ry + 3.6, size: 2.4, text: '10 cm', anchor: 'middle', weight: 400 })
  return { rects, texts, lines }
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** SVG con unidades físicas (mm): impreso al 100 % mide exactamente lo nominal. */
export function sheetSvg(opts: { physical?: boolean } = {}): string {
  const { rects, texts, lines } = sheetGeometry()
  const size = opts.physical ? ` width="${SHEET_W_MM}mm" height="${SHEET_H_MM}mm"` : ''
  const out: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SHEET_W_MM} ${SHEET_H_MM}"${size} shape-rendering="crispEdges">`,
    `<rect x="0" y="0" width="${SHEET_W_MM}" height="${SHEET_H_MM}" fill="#fff"/>`,
  ]
  for (const r of rects) out.push(`<rect x="${r.x.toFixed(3)}" y="${r.y.toFixed(3)}" width="${r.w.toFixed(3)}" height="${r.h.toFixed(3)}" fill="${r.fill}"/>`)
  out.push('<g stroke="#000" stroke-linecap="round" shape-rendering="geometricPrecision">')
  for (const l of lines) out.push(`<line x1="${l.x1}" y1="${l.y1}" x2="${l.x2}" y2="${l.y2}" stroke-width="${l.width}"/>`)
  out.push('</g>')
  out.push('<g font-family="Rubik, Helvetica, Arial, sans-serif" fill="#000" shape-rendering="geometricPrecision">')
  for (const t of texts) {
    out.push(`<text x="${t.x}" y="${t.y}" font-size="${t.size}" font-weight="${t.weight}" text-anchor="${t.anchor}">${esc(t.text)}</text>`)
  }
  out.push('</g></svg>')
  return out.join('')
}
