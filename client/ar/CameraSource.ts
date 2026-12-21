// Cámara trasera del teléfono con getUserMedia y mensajes claros ante cada error.

export class CameraError extends Error {
  constructor(
    public code: 'insecure' | 'unsupported' | 'denied' | 'notfound' | 'busy' | 'unknown',
    message: string,
  ) {
    super(message)
  }
}

export function cameraSupport(): CameraError | null {
  if (!window.isSecureContext) {
    return new CameraError(
      'insecure',
      'La cámara solo funciona en sitios seguros (https). Abrí la plataforma desde su dirección https.',
    )
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    return new CameraError('unsupported', 'Este navegador no permite usar la cámara. Probá con Chrome o Safari actualizados.')
  }
  return null
}

export class CameraSource {
  readonly video: HTMLVideoElement
  private stream: MediaStream | null = null
  facing: 'environment' | 'user' = 'environment'

  constructor(video?: HTMLVideoElement) {
    this.video = video ?? document.createElement('video')
    this.video.setAttribute('playsinline', '')
    this.video.setAttribute('autoplay', '')
    this.video.muted = true
  }

  get width(): number {
    return this.video.videoWidth
  }

  get height(): number {
    return this.video.videoHeight
  }

  get active(): boolean {
    return !!this.stream && this.stream.getVideoTracks().some((t) => t.readyState === 'live')
  }

  /** `facing`: cámara trasera (jugar) o delantera (verse a uno mismo). */
  async start(facing: 'environment' | 'user' = 'environment'): Promise<void> {
    const unsupported = cameraSupport()
    if (unsupported) throw unsupported
    const attempts: MediaStreamConstraints[] = [
      {
        audio: false,
        video: {
          facingMode: { ideal: facing },
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30, max: 60 },
        },
      },
      { audio: false, video: { facingMode: facing } },
      { audio: false, video: true },
    ]
    // Los teléfonos no abren dos cámaras a la vez: se suelta la anterior.
    this.stream?.getTracks().forEach((t) => t.stop())
    this.stream = null
    let lastErr: unknown = null
    for (const c of attempts) {
      try {
        this.stream = await navigator.mediaDevices.getUserMedia(c)
        break
      } catch (err) {
        lastErr = err
        const name = (err as DOMException)?.name
        if (name === 'NotAllowedError' || name === 'SecurityError') break
      }
    }
    if (!this.stream) throw this.translate(lastErr)
    this.video.srcObject = this.stream
    await this.video.play().catch(() => undefined)
    this.facing = facing
    if (!this.video.videoWidth) {
      await new Promise<void>((resolve) => {
        const done = () => resolve()
        this.video.addEventListener('loadedmetadata', done, { once: true })
        setTimeout(done, 3000)
      })
    }
  }

  stop(): void {
    this.stream?.getTracks().forEach((t) => t.stop())
    this.stream = null
    this.video.srcObject = null
  }

  private translate(err: unknown): CameraError {
    const name = (err as DOMException)?.name
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      return new CameraError(
        'denied',
        'No diste permiso para usar la cámara. Habilitalo en la configuración del navegador para este sitio y volvé a intentar.',
      )
    }
    if (name === 'NotFoundError' || name === 'OverconstrainedError') {
      return new CameraError('notfound', 'No se encontró una cámara en este dispositivo.')
    }
    if (name === 'NotReadableError' || name === 'AbortError') {
      return new CameraError('busy', 'Otra aplicación está usando la cámara. Cerrala y volvé a intentar.')
    }
    return new CameraError('unknown', 'No se pudo abrir la cámara.')
  }
}
