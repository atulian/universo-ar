// Orientación del teléfono (giroscopio + acelerómetro) como cuaternión de cámara trasera.
// Usa la misma fórmula que DeviceOrientationControls de three.js: el resultado es la
// orientación de una cámara Three.js que mira por la parte trasera del teléfono, en un
// sistema terrestre con Y hacia arriba. Contempla la rotación de pantalla.

import { Euler, Quaternion, Vector3 } from 'three'

type IOSPermission = { requestPermission?: () => Promise<'granted' | 'denied'> }

const ZEE = new Vector3(0, 0, 1)
const Q1 = new Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5))

export class DeviceOrientationSource {
  readonly quaternion = new Quaternion()
  /** Hubo al menos una lectura válida. */
  valid = false
  lastAt = 0
  private euler = new Euler()
  private q0 = new Quaternion()
  private listening = false

  static supported(): boolean {
    return typeof window !== 'undefined' && 'DeviceOrientationEvent' in window
  }

  /** En iPhone hay que pedir permiso desde un toque del usuario. */
  async requestPermission(): Promise<boolean> {
    if (!DeviceOrientationSource.supported()) return false
    const DOE = window.DeviceOrientationEvent as unknown as IOSPermission
    if (typeof DOE.requestPermission === 'function') {
      try {
        return (await DOE.requestPermission()) === 'granted'
      } catch {
        return false
      }
    }
    return true
  }

  start(): void {
    if (this.listening || !DeviceOrientationSource.supported()) return
    this.listening = true
    window.addEventListener('deviceorientation', this.onEvent)
  }

  stop(): void {
    this.listening = false
    window.removeEventListener('deviceorientation', this.onEvent)
  }

  private onEvent = (e: DeviceOrientationEvent): void => {
    if (e.alpha === null || e.beta === null || e.gamma === null) return
    const deg = Math.PI / 180
    const orient = (screen.orientation?.angle ?? (window as unknown as { orientation?: number }).orientation ?? 0) * deg
    this.euler.set(e.beta * deg, e.alpha * deg, -e.gamma * deg, 'YXZ')
    this.quaternion.setFromEuler(this.euler)
    this.quaternion.multiply(Q1)
    this.quaternion.multiply(this.q0.setFromAxisAngle(ZEE, -orient))
    this.valid = true
    this.lastAt = performance.now()
  }
}
