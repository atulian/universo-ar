// Perfiles gráficos y ajuste automático según el rendimiento real del teléfono.

export type ProfileId = 'ultra' | 'high' | 'performance'
export type QualitySetting = 'auto' | ProfileId

export interface Profile {
  id: ProfileId
  label: string
  pixelRatioMax: number
  pixelRatioMin: number
  antialias: boolean
  shadowMapSize: number
  softShadows: boolean
  particleScale: number
  maxParticles: number
  detectLongSide: number
  glow: boolean
  envIntensity: number
}

export const PROFILES: Record<ProfileId, Profile> = {
  ultra: {
    id: 'ultra',
    label: 'Ultra',
    pixelRatioMax: 2.5,
    pixelRatioMin: 1.25,
    antialias: true,
    shadowMapSize: 2048,
    softShadows: true,
    particleScale: 1,
    maxParticles: 3000,
    detectLongSide: 960,
    glow: true,
    envIntensity: 1,
  },
  high: {
    id: 'high',
    label: 'Alto',
    pixelRatioMax: 1.75,
    pixelRatioMin: 1,
    antialias: true,
    shadowMapSize: 1024,
    softShadows: true,
    particleScale: 0.6,
    maxParticles: 1800,
    detectLongSide: 800,
    glow: true,
    envIntensity: 0.9,
  },
  performance: {
    id: 'performance',
    label: 'Rendimiento',
    pixelRatioMax: 1.25,
    pixelRatioMin: 0.8,
    antialias: false,
    shadowMapSize: 512,
    softShadows: false,
    particleScale: 0.3,
    maxParticles: 900,
    detectLongSide: 640,
    glow: false,
    envIntensity: 0.8,
  },
}

export const QUALITY_LABEL: Record<QualitySetting, string> = {
  auto: 'Automático',
  ultra: 'Ultra',
  high: 'Alto',
  performance: 'Rendimiento',
}

/** Perfil inicial a partir de la GPU, memoria y núcleos. Es una estimación: luego se mide. */
export function detectProfile(): ProfileId {
  const nav = navigator as Navigator & { deviceMemory?: number }
  const mem = nav.deviceMemory ?? 4
  const cores = nav.hardwareConcurrency ?? 4
  let gpu = ''
  try {
    const gl = document.createElement('canvas').getContext('webgl')
    const ext = gl?.getExtension('WEBGL_debug_renderer_info')
    if (gl && ext) gpu = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)).toLowerCase()
  } catch {
    /* sin información de GPU */
  }
  const mobile = /android|iphone|ipad|mobile/i.test(navigator.userAgent)
  if (!mobile) return /swiftshader|llvmpipe|software/.test(gpu) ? 'performance' : 'ultra'
  if (mem <= 3 || cores <= 4) return 'performance'
  const adreno = gpu.match(/adreno[^\d]*(\d{3})/)
  if (adreno) {
    const n = Number(adreno[1])
    if (n >= 730) return 'ultra'
    if (n >= 618) return 'high'
    return 'performance'
  }
  if (/mali-g(7\d|6[1-9]|7\d\d)|immortalis|xclipse/.test(gpu)) return 'high'
  if (/mali|powervr/.test(gpu)) return 'performance'
  // iPhone/iPad ("apple gpu"): A12 en adelante maneja bien el perfil alto.
  return 'high'
}

/**
 * Mide los cuadros por segundo y ajusta la resolución del lienzo. Si aun al mínimo no
 * sostiene el objetivo, pide bajar de perfil (sombras y partículas).
 */
export class FrameMonitor {
  fps = 60
  private frames = 0
  private windowStart = 0
  private lowWindows = 0
  private highWindows = 0

  constructor(
    private onAdjust: (direction: -1 | 1) => void,
    private target = 55,
  ) {}

  tick(now: number): void {
    if (!this.windowStart) this.windowStart = now
    this.frames++
    const elapsed = now - this.windowStart
    if (elapsed < 1500) return
    this.fps = (this.frames * 1000) / elapsed
    this.frames = 0
    this.windowStart = now
    if (this.fps < this.target - 5) {
      this.lowWindows++
      this.highWindows = 0
      if (this.lowWindows >= 2) {
        this.lowWindows = 0
        this.onAdjust(-1)
      }
    } else if (this.fps > this.target + 2) {
      this.highWindows++
      this.lowWindows = 0
      if (this.highWindows >= 6) {
        this.highWindows = 0
        this.onAdjust(1)
      }
    } else {
      this.lowWindows = 0
      this.highWindows = 0
    }
  }

  /** Al volver de segundo plano no hay que castigar al teléfono por la pausa. */
  reset(): void {
    this.frames = 0
    this.windowStart = 0
    this.lowWindows = 0
    this.highWindows = 0
  }
}
