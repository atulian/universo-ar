// Código QR como SVG (se genera en el teléfono, sin servicios externos).

import { useEffect, useState, type ReactElement } from 'react'
import QRCode from 'qrcode'

export function QR({ value, label }: { value: string; label: string }): ReactElement {
  const [svg, setSvg] = useState('')
  useEffect(() => {
    let alive = true
    QRCode.toString(value, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#10112e', light: '#ffffff' } })
      .then((s) => alive && setSvg(s))
      .catch(() => alive && setSvg(''))
    return () => {
      alive = false
    }
  }, [value])
  return <div role="img" aria-label={label} dangerouslySetInnerHTML={{ __html: svg }} />
}
