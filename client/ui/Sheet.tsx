// Hoja inferior modal (patrón nativo en teléfonos).

import { useEffect, type ReactElement, type ReactNode } from 'react'

export function BottomSheet({ open, onClose, label, clear, children }: { open: boolean; onClose: () => void; label: string; clear?: boolean; children: ReactNode }): ReactElement | null {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className={`scrim${clear ? ' scrim--clear' : ''}`} onClick={onClose}>
      <div className="bottom-sheet" role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.stopPropagation()}>
        <div className="bottom-sheet__grip" />
        {children}
      </div>
    </div>
  )
}
