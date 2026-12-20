// Vibración del teléfono. Android Chrome la soporta; Safari en iPhone no expone esta API.

export type Haptic = 'tap' | 'select' | 'hit' | 'heavy' | 'success' | 'error' | 'warning'

const PATTERNS: Record<Haptic, number | number[]> = {
  tap: 8,
  select: 14,
  hit: 22,
  heavy: [40, 30, 60],
  success: [18, 40, 28],
  error: [60, 40, 60],
  warning: [25, 60, 25],
}

let enabled = true

export function setHapticsEnabled(v: boolean): void {
  enabled = v
}

export function hapticsSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function'
}

export function haptic(kind: Haptic): void {
  if (!enabled || !hapticsSupported()) return
  try {
    navigator.vibrate(PATTERNS[kind])
  } catch {
    /* algunos navegadores bloquean la vibración sin interacción previa */
  }
}
