// Audio sintetizado con WebAudio: efectos por acción, audio espacial y música generativa.
// No hay archivos de sonido: todo se genera en el momento (carga instantánea).

export type Sfx =
  | 'tap'
  | 'confirm'
  | 'back'
  | 'join'
  | 'leave'
  | 'ready'
  | 'shoot'
  | 'hit'
  | 'explosion'
  | 'ping'
  | 'spawn'
  | 'gold'
  | 'grab'
  | 'release'
  | 'beep'
  | 'go'
  | 'end'
  | 'robot'
  | 'lock'
  | 'error'

type Pos = { x: number; y: number; z: number }

class AudioEngine {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private sfxBus: GainNode | null = null
  private musicBus: GainNode | null = null
  private noise: AudioBuffer | null = null
  private musicTimer: ReturnType<typeof setInterval> | null = null
  private musicStep = 0
  private nextNoteTime = 0
  private musicIntensity = 0.3
  sfxVolume = 0.8
  musicVolume = 0.4

  /** Debe llamarse desde un toque del usuario (requisito de los navegadores móviles). */
  unlock(): void {
    if (!this.ctx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      if (!Ctx) return
      this.ctx = new Ctx()
      this.master = this.ctx.createGain()
      this.master.connect(this.ctx.destination)
      this.sfxBus = this.ctx.createGain()
      this.sfxBus.gain.value = this.sfxVolume
      this.sfxBus.connect(this.master)
      this.musicBus = this.ctx.createGain()
      this.musicBus.gain.value = this.musicVolume * 0.5
      this.musicBus.connect(this.master)
      const len = this.ctx.sampleRate
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate)
      const d = this.noise.getChannelData(0)
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume()
  }

  setVolumes(sfx: number, music: number): void {
    this.sfxVolume = sfx
    this.musicVolume = music
    if (this.sfxBus) this.sfxBus.gain.value = sfx
    if (this.musicBus) this.musicBus.gain.value = music * 0.5
  }

  /** Posición y orientación del oyente (la cámara del teléfono) en metros. */
  setListener(p: Pos, forward: Pos, up: Pos): void {
    const l = this.ctx?.listener
    if (!l) return
    if (l.positionX) {
      const t = this.ctx!.currentTime
      l.positionX.setTargetAtTime(p.x, t, 0.02)
      l.positionY.setTargetAtTime(p.y, t, 0.02)
      l.positionZ.setTargetAtTime(p.z, t, 0.02)
      l.forwardX.setTargetAtTime(forward.x, t, 0.02)
      l.forwardY.setTargetAtTime(forward.y, t, 0.02)
      l.forwardZ.setTargetAtTime(forward.z, t, 0.02)
      l.upX.setTargetAtTime(up.x, t, 0.02)
      l.upY.setTargetAtTime(up.y, t, 0.02)
      l.upZ.setTargetAtTime(up.z, t, 0.02)
    } else {
      // Safari antiguo.
      const legacy = l as unknown as {
        setPosition: (x: number, y: number, z: number) => void
        setOrientation: (a: number, b: number, c: number, d: number, e: number, f: number) => void
      }
      legacy.setPosition(p.x, p.y, p.z)
      legacy.setOrientation(forward.x, forward.y, forward.z, up.x, up.y, up.z)
    }
  }

  private out(pos?: Pos): AudioNode | null {
    if (!this.ctx || !this.sfxBus) return null
    if (!pos) return this.sfxBus
    const p = this.ctx.createPanner()
    p.panningModel = 'HRTF'
    p.distanceModel = 'inverse'
    // La escena mide menos de un metro: distancias de referencia cortas.
    p.refDistance = 0.35
    p.rolloffFactor = 0.8
    if (p.positionX) {
      p.positionX.value = pos.x
      p.positionY.value = pos.y
      p.positionZ.value = pos.z
    } else {
      ;(p as unknown as { setPosition: (x: number, y: number, z: number) => void }).setPosition(pos.x, pos.y, pos.z)
    }
    p.connect(this.sfxBus)
    return p
  }

  private tone(
    dest: AudioNode,
    type: OscillatorType,
    f0: number,
    f1: number,
    dur: number,
    vol: number,
    delay = 0,
    attack = 0.004,
  ): void {
    const ctx = this.ctx!
    const t = ctx.currentTime + delay
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.type = type
    o.frequency.setValueAtTime(f0, t)
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur)
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(vol, t + attack)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    o.connect(g).connect(dest)
    o.start(t)
    o.stop(t + dur + 0.02)
  }

  private noiseBurst(dest: AudioNode, dur: number, vol: number, f0: number, f1: number, q = 0.8, delay = 0): void {
    const ctx = this.ctx!
    const t = ctx.currentTime + delay
    const src = ctx.createBufferSource()
    src.buffer = this.noise
    const filt = ctx.createBiquadFilter()
    filt.type = 'lowpass'
    filt.Q.value = q
    filt.frequency.setValueAtTime(f0, t)
    filt.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur)
    const g = ctx.createGain()
    g.gain.setValueAtTime(vol, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    src.connect(filt).connect(g).connect(dest)
    src.start(t, Math.random() * 0.5)
    src.stop(t + dur + 0.02)
  }

  play(name: Sfx, pos?: Pos): void {
    const d = this.out(pos)
    if (!d || !this.ctx) return
    switch (name) {
      case 'tap':
        this.tone(d, 'sine', 900, 600, 0.06, 0.18)
        break
      case 'confirm':
        this.tone(d, 'triangle', 660, 660, 0.09, 0.2)
        this.tone(d, 'triangle', 990, 990, 0.14, 0.2, 0.07)
        break
      case 'back':
        this.tone(d, 'sine', 600, 380, 0.1, 0.18)
        break
      case 'join':
        this.tone(d, 'sine', 520, 520, 0.1, 0.18)
        this.tone(d, 'sine', 780, 780, 0.1, 0.18, 0.08)
        this.tone(d, 'sine', 1040, 1040, 0.18, 0.18, 0.16)
        break
      case 'leave':
        this.tone(d, 'sine', 700, 350, 0.25, 0.16)
        break
      case 'ready':
        this.tone(d, 'square', 880, 880, 0.05, 0.08)
        this.tone(d, 'square', 1320, 1320, 0.08, 0.08, 0.06)
        break
      case 'shoot':
        this.tone(d, 'sawtooth', 1500, 180, 0.16, 0.22)
        this.tone(d, 'square', 2400, 400, 0.08, 0.08)
        this.noiseBurst(d, 0.06, 0.2, 6000, 1500)
        break
      case 'hit':
        this.noiseBurst(d, 0.12, 0.45, 5000, 300)
        this.tone(d, 'sine', 300, 70, 0.14, 0.4)
        break
      case 'explosion':
        this.noiseBurst(d, 0.9, 0.8, 2500, 60, 0.5)
        this.tone(d, 'sine', 120, 35, 0.7, 0.7)
        this.tone(d, 'triangle', 80, 30, 0.9, 0.4, 0.02)
        break
      case 'ping':
        this.tone(d, 'sine', 1320, 1320, 0.25, 0.22)
        this.tone(d, 'sine', 1320, 1320, 0.25, 0.1, 0.22)
        this.tone(d, 'sine', 1320, 1320, 0.25, 0.05, 0.44)
        break
      case 'spawn':
        this.tone(d, 'sine', 400, 1200, 0.3, 0.12)
        break
      case 'gold':
        ;[0, 0.06, 0.12, 0.18].forEach((dl, i) => this.tone(d, 'triangle', 880 * [1, 1.25, 1.5, 2][i], 880 * [1, 1.25, 1.5, 2][i], 0.12, 0.18, dl))
        break
      case 'grab':
        this.tone(d, 'square', 300, 600, 0.06, 0.1)
        break
      case 'release':
        this.tone(d, 'square', 600, 300, 0.06, 0.08)
        break
      case 'beep':
        this.tone(d, 'square', 660, 660, 0.12, 0.14)
        break
      case 'go':
        this.tone(d, 'square', 990, 990, 0.35, 0.16)
        this.tone(d, 'sawtooth', 495, 495, 0.35, 0.08)
        break
      case 'end':
        ;[523, 659, 784, 1047].forEach((f, i) => this.tone(d, 'triangle', f, f, 0.3, 0.18, i * 0.12))
        break
      case 'robot':
        for (let i = 0; i < 4; i++) {
          const f = 500 + Math.random() * 900
          this.tone(d, 'square', f, f * 1.1, 0.05, 0.08, i * 0.06)
        }
        break
      case 'lock':
        this.tone(d, 'sine', 1200, 1800, 0.08, 0.15)
        this.tone(d, 'sine', 1800, 2400, 0.1, 0.12, 0.08)
        break
      case 'error':
        this.tone(d, 'square', 220, 180, 0.2, 0.12)
        break
    }
  }

  // ───────────── Música generativa ─────────────

  /** 0 = calma (menú), 1 = acción. */
  setMusicIntensity(v: number): void {
    this.musicIntensity = Math.max(0, Math.min(1, v))
  }

  startMusic(): void {
    if (!this.ctx || this.musicTimer) return
    this.nextNoteTime = this.ctx.currentTime + 0.1
    this.musicStep = 0
    this.musicTimer = setInterval(() => this.scheduleMusic(), 50)
  }

  stopMusic(): void {
    if (this.musicTimer) clearInterval(this.musicTimer)
    this.musicTimer = null
  }

  private scheduleMusic(): void {
    if (!this.ctx || !this.musicBus) return
    const bpm = 96 + this.musicIntensity * 28
    const step = 60 / bpm / 4
    // Progresión menor (Am – F – C – G) en semicorcheas.
    const chords = [
      [57, 60, 64],
      [53, 57, 60],
      [48, 52, 55],
      [55, 59, 62],
    ]
    while (this.nextNoteTime < this.ctx.currentTime + 0.15) {
      const s = this.musicStep
      const chord = chords[Math.floor(s / 32) % 4]
      const t = this.nextNoteTime
      const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12)
      // Colchón armónico al inicio de cada acorde.
      if (s % 32 === 0) {
        for (const n of chord) this.pad(mtof(n - 12), t, step * 32, 0.035)
      }
      // Arpegio.
      if (s % 2 === 0 || this.musicIntensity > 0.6) {
        const n = chord[(s / 2) % 3 | 0] + (s % 8 >= 4 ? 12 : 0)
        this.pluck(mtof(n), t, 0.03 + this.musicIntensity * 0.025)
      }
      // Bajo y percusión con más intensidad.
      if (s % 8 === 0) this.pluck(mtof(chord[0] - 24), t, 0.09, 'triangle', 0.4)
      if (this.musicIntensity > 0.45 && s % 4 === 0) this.kick(t, 0.25 * this.musicIntensity)
      if (this.musicIntensity > 0.45 && s % 4 === 2) this.hat(t, 0.05 * this.musicIntensity)
      this.nextNoteTime += step
      this.musicStep++
    }
  }

  private pad(f: number, t: number, dur: number, vol: number): void {
    const ctx = this.ctx!
    const o = ctx.createOscillator()
    const o2 = ctx.createOscillator()
    const g = ctx.createGain()
    const filt = ctx.createBiquadFilter()
    filt.type = 'lowpass'
    filt.frequency.value = 900
    o.type = 'sawtooth'
    o2.type = 'sawtooth'
    o.frequency.value = f
    o2.frequency.value = f * 1.006
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(vol, t + 0.6)
    g.gain.linearRampToValueAtTime(0.0001, t + dur)
    o.connect(filt)
    o2.connect(filt)
    filt.connect(g).connect(this.musicBus!)
    o.start(t)
    o2.start(t)
    o.stop(t + dur + 0.05)
    o2.stop(t + dur + 0.05)
  }

  private pluck(f: number, t: number, vol: number, type: OscillatorType = 'square', dur = 0.18): void {
    const ctx = this.ctx!
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    const filt = ctx.createBiquadFilter()
    filt.type = 'lowpass'
    filt.frequency.setValueAtTime(3000, t)
    filt.frequency.exponentialRampToValueAtTime(400, t + dur)
    o.type = type
    o.frequency.value = f
    g.gain.setValueAtTime(vol, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    o.connect(filt).connect(g).connect(this.musicBus!)
    o.start(t)
    o.stop(t + dur + 0.02)
  }

  private kick(t: number, vol: number): void {
    const ctx = this.ctx!
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.frequency.setValueAtTime(140, t)
    o.frequency.exponentialRampToValueAtTime(40, t + 0.12)
    g.gain.setValueAtTime(vol, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15)
    o.connect(g).connect(this.musicBus!)
    o.start(t)
    o.stop(t + 0.16)
  }

  private hat(t: number, vol: number): void {
    const ctx = this.ctx!
    const src = ctx.createBufferSource()
    src.buffer = this.noise
    const f = ctx.createBiquadFilter()
    f.type = 'highpass'
    f.frequency.value = 7000
    const g = ctx.createGain()
    g.gain.setValueAtTime(vol, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05)
    src.connect(f).connect(g).connect(this.musicBus!)
    src.start(t, Math.random() * 0.5)
    src.stop(t + 0.06)
  }
}

export const audio = new AudioEngine()
