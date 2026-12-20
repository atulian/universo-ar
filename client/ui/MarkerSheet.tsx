// Vista de la hoja de marcadores generada desde la misma geometría que usa el detector.

import { useMemo, type ReactElement } from 'react'
import { sheetSvg } from '../../shared/boardSvg'

export function MarkerSheet({ physical = false }: { physical?: boolean }): ReactElement {
  const svg = useMemo(() => sheetSvg({ physical }), [physical])
  return <div role="img" aria-label="Hoja de calibración con seis marcadores" dangerouslySetInnerHTML={{ __html: svg }} />
}
