// Algunos navegadores (o páginas dentro de un marco aislado) bloquean localStorage.
// En ese caso se usa una memoria temporal: la app funciona, solo que no recuerda nada.
// Este módulo se importa primero, antes que el estado que lee el almacenamiento.

function usable(): boolean {
  try {
    const k = '__uar_probe'
    window.localStorage.setItem(k, '1')
    window.localStorage.removeItem(k)
    return true
  } catch {
    return false
  }
}

if (!usable()) {
  const mem = new Map<string, string>()
  const store: Storage = {
    getItem: (k) => (mem.has(k) ? mem.get(k)! : null),
    setItem: (k, v) => void mem.set(k, String(v)),
    removeItem: (k) => void mem.delete(k),
    clear: () => mem.clear(),
    key: (i) => [...mem.keys()][i] ?? null,
    get length() {
      return mem.size
    },
  }
  try {
    Object.defineProperty(window, 'localStorage', { configurable: true, value: store })
  } catch {
    /* sin almacenamiento: los ajustes no se guardan */
  }
}

export {}
