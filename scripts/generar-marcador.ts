// Genera public/marcador.svg y public/marcador.pdf (A4 apaisada, tamaño real) desde la
// misma geometría que usa el detector. Uso: npm run marcador

import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { SHEET_H_MM, SHEET_W_MM, sheetGeometry, sheetSvg } from '../shared/boardSvg'

const out = (p: string) => fileURLToPath(new URL(`../public/${p}`, import.meta.url))

// Anchos de Helvetica (1/1000 em) para centrar textos.
const HELV: Record<string, number> = {}
'  278 ! 278 " 355 # 556 $ 556 % 889 & 667 \' 191 ( 333 ) 333 * 389 + 584 , 278 - 333 . 278 / 278 : 278 ; 278 < 584 = 584 > 584 ? 556 @ 1015 [ 278 ] 278 ^ 469 _ 556 { 334 | 260 } 334 ~ 584'
  .split(/(?<=\d) /)
  .forEach((pair) => {
    const ch = pair[0]
    HELV[ch] = Number(pair.slice(2))
  })
HELV[' '] = 278
for (const c of '0123456789') HELV[c] = 556
Object.assign(HELV, {
  A: 667, B: 667, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278, J: 500, K: 667, L: 556, M: 833,
  N: 722, O: 778, P: 667, Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611,
  a: 556, b: 556, c: 500, d: 556, e: 556, f: 278, g: 556, h: 556, i: 222, j: 222, k: 500, l: 222, m: 833,
  n: 556, o: 556, p: 556, q: 556, r: 333, s: 500, t: 278, u: 556, v: 500, w: 722, x: 500, y: 500, z: 500,
})
const BASE: Record<string, string> = { á: 'a', é: 'e', í: 'i', ó: 'o', ú: 'u', ñ: 'n', '«': '<', '»': '>' }

function textWidth(s: string, size: number, bold: boolean): number {
  let w = 0
  for (const ch of s) w += HELV[ch] ?? HELV[BASE[ch] ?? 'n'] ?? 556
  return (w / 1000) * size * (bold ? 1.06 : 1)
}

const WIN_ANSI: Record<string, number> = { á: 0xe1, é: 0xe9, í: 0xed, ó: 0xf3, ú: 0xfa, ñ: 0xf1, '«': 0xab, '»': 0xbb }

function pdfString(s: string): string {
  let r = ''
  for (const ch of s) {
    if (ch === '(' || ch === ')' || ch === '\\') r += `\\${ch}`
    else if (WIN_ANSI[ch]) r += `\\${WIN_ANSI[ch].toString(8)}`
    else r += ch
  }
  return `(${r})`
}

function buildPdf(): Buffer {
  const k = 72 / 25.4
  const W = SHEET_W_MM * k
  const H = SHEET_H_MM * k
  const { rects, texts, lines } = sheetGeometry()
  const f = (v: number) => v.toFixed(3)
  const ops: string[] = []
  for (const r of rects) {
    ops.push(`${r.fill === '#000' ? '0' : '1'} g ${f(r.x * k)} ${f(H - (r.y + r.h) * k)} ${f(r.w * k)} ${f(r.h * k)} re f`)
  }
  ops.push('0 G 1 J')
  for (const l of lines) ops.push(`${f(l.width * k)} w ${f(l.x1 * k)} ${f(H - l.y1 * k)} m ${f(l.x2 * k)} ${f(H - l.y2 * k)} l S`)
  ops.push('0 g')
  for (const t of texts) {
    const size = t.size * k
    const bold = t.weight === 700
    const w = textWidth(t.text, size, bold)
    const x = t.anchor === 'middle' ? t.x * k - w / 2 : t.anchor === 'end' ? t.x * k - w : t.x * k
    ops.push(`BT /${bold ? 'F2' : 'F1'} ${f(size)} Tf ${f(x)} ${f(H - t.y * k)} Td ${pdfString(t.text)} Tj ET`)
  }
  const content = ops.join('\n')
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(W)} ${f(H)}] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>`,
    `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  ]
  let pdf = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'
  const offsets: number[] = []
  objs.forEach((o, i) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'))
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`
  })
  const xref = Buffer.byteLength(pdf, 'latin1')
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`
  for (const off of offsets) pdf += `${String(off).padStart(10, '0')} 00000 n \n`
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(pdf, 'latin1')
}

writeFileSync(out('marcador.svg'), `<?xml version="1.0" encoding="UTF-8"?>\n${sheetSvg({ physical: true })}\n`)
writeFileSync(out('marcador.pdf'), buildPdf())
console.log('Listo: public/marcador.svg y public/marcador.pdf')
