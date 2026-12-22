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
  // Zombie Table Defense
  | 'pistol'
  | 'shotgun'
  | 'rifle'
  | 'launch'
  | 'blast'
  | 'bigblast'
  | 'flame'
  | 'zap'
  | 'freeze'
  | 'mine'
  | 'groan'
  | 'screech'
  | 'splat'
  | 'infect'
  | 'pulse'
  | 'roar'
  | 'slam'
  | 'wave'
  | 'clear'
  | 'unlock'
  | 'pickup'
  | 'special'
  | 'combo'
  | 'grabbed'
  | 'defeat'
  | 'victory'
  | 'barricade'
  | 'deny'
  | 'mutate'
  | 'ricochet'
  | 'fuse'
  // Paintball
  | 'marker'
  | 'paint'
  | 'reload'
  // Wall Climbers
  | 'hop'
  | 'step'
  | 'boing'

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

  private lastPlayed = new Map<Sfx, { t: number; n: number }>()

  play(name: Sfx, pos?: Pos): void {
    if (!this.ctx) return
    // Tope de repeticiones del mismo sonido en una ventana corta (ráfagas, varios jugadores).
    const now = this.ctx.currentTime
    const lp = this.lastPlayed.get(name)
    if (lp && now - lp.t < 0.045) {
      if (lp.n >= 2) return
      lp.n++
    } else this.lastPlayed.set(name, { t: now, n: 1 })
    const d = this.out(pos)
    if (!d) return
    const vary = 0.92 + Math.random() * 0.16
    switch (name) {
      case 'hop':
        this.tone(d, 'triangle', 320 * vary, 620 * vary, 0.11, 0.16)
        break
      case 'step':
        this.noiseBurst(d, 0.08, 0.22, 900, 160)
        break
      case 'boing':
        this.tone(d, 'triangle', 180, 760, 0.16, 0.28)
        this.tone(d, 'sine', 760, 420, 0.22, 0.16, 0.12)
        break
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
      // ── Armas ──
      case 'pistol':
        this.noiseBurst(d, 0.09, 0.5, 7000 * vary, 900, 1.2)
        this.tone(d, 'square', 520 * vary, 120, 0.08, 0.18)
        break
      case 'shotgun':
        this.noiseBurst(d, 0.28, 0.75, 4200 * vary, 200, 0.7)
        this.tone(d, 'sine', 160, 45, 0.25, 0.55)
        this.noiseBurst(d, 0.05, 0.25, 3000, 800, 1, 0.22)
        break
      case 'rifle':
        this.noiseBurst(d, 0.06, 0.38, 9000 * vary, 1600, 1.4)
        this.tone(d, 'square', 900 * vary, 260, 0.05, 0.1)
        break
      case 'launch':
        this.tone(d, 'sine', 180, 90, 0.16, 0.4)
        this.noiseBurst(d, 0.12, 0.2, 1600, 300)
        break
      case 'blast':
        this.noiseBurst(d, 0.7, 0.85, 3200 * vary, 70, 0.6)
        this.tone(d, 'sine', 110 * vary, 30, 0.55, 0.75)
        break
      case 'bigblast':
        this.noiseBurst(d, 1.4, 0.95, 2200, 40, 0.5)
        this.tone(d, 'sine', 90, 22, 1.2, 0.9)
        this.tone(d, 'triangle', 60, 20, 1.4, 0.5, 0.05)
        this.noiseBurst(d, 0.5, 0.3, 6000, 600, 0.8, 0.12)
        break
      case 'flame':
        this.noiseBurst(d, 0.16, 0.22, 1800 * vary, 600, 0.4)
        break
      case 'zap':
        for (let i = 0; i < 5; i++) this.tone(d, 'sawtooth', 1800 + Math.random() * 1600, 300 + Math.random() * 400, 0.05, 0.12, i * 0.025)
        this.noiseBurst(d, 0.18, 0.25, 9000, 2000, 2)
        break
      case 'freeze':
        this.tone(d, 'sine', 2400 * vary, 900, 0.22, 0.14)
        this.tone(d, 'triangle', 3600, 1800, 0.18, 0.08, 0.04)
        this.noiseBurst(d, 0.12, 0.12, 10000, 4000, 3)
        break
      case 'mine':
        this.tone(d, 'square', 1200, 1200, 0.05, 0.1)
        this.tone(d, 'square', 1600, 1600, 0.05, 0.1, 0.09)
        break
      // ── Zombies ──
      case 'groan': {
        const f = 70 + Math.random() * 50
        this.tone(d, 'sawtooth', f, f * 0.75, 0.7, 0.14, 0, 0.15)
        this.tone(d, 'sawtooth', f * 1.5, f * 1.1, 0.6, 0.06, 0.05, 0.2)
        this.noiseBurst(d, 0.6, 0.08, 700, 200, 2)
        break
      }
      case 'screech':
        this.tone(d, 'sawtooth', 900 * vary, 400, 0.35, 0.1, 0, 0.03)
        this.noiseBurst(d, 0.3, 0.12, 4000, 1200, 3)
        break
      case 'splat':
        this.noiseBurst(d, 0.16, 0.45, 1400 * vary, 120, 1.2)
        this.tone(d, 'sine', 220 * vary, 60, 0.14, 0.3)
        break
      case 'infect':
        this.tone(d, 'sawtooth', 55, 110, 0.9, 0.3, 0, 0.1)
        this.tone(d, 'sine', 440, 110, 0.8, 0.2)
        this.noiseBurst(d, 0.8, 0.3, 900, 80, 3)
        break
      case 'fuse':
        // Silbido de gas antes de que estalle la garrafa.
        this.noiseBurst(d, 0.16, 0.35, 6000, 2500, 0.5)
        this.tone(d, 'square', 1400, 2400, 0.14, 0.05)
        break
      case 'marker':
        // Marcadora de aire comprimido: golpe seco y soplido.
        this.tone(d, 'square', 210 * vary, 70, 0.05, 0.3)
        this.noiseBurst(d, 0.11, 0.5, 5200 * vary, 1400, 0.9)
        this.noiseBurst(d, 0.05, 0.2, 9000, 5000, 0.6, 0.05)
        break
      case 'paint':
        // Impacto de pintura: chasquido mojado.
        this.noiseBurst(d, 0.13, 0.6, 2600 * vary, 260, 3)
        this.tone(d, 'sine', 420 * vary, 90, 0.1, 0.4)
        this.noiseBurst(d, 0.16, 0.18, 1200, 300, 5, 0.06)
        break
      case 'reload':
        this.noiseBurst(d, 0.05, 0.35, 3200, 900, 2)
        this.tone(d, 'square', 320, 180, 0.04, 0.12)
        this.noiseBurst(d, 0.06, 0.4, 4200, 1200, 2, 0.17)
        this.tone(d, 'square', 520, 340, 0.05, 0.15, 0.17)
        break
      case 'pulse':
        this.tone(d, 'sine', 80, 50, 0.5, 0.35)
        this.tone(d, 'sine', 160, 90, 0.4, 0.1, 0.05)
        break
      case 'roar':
        this.tone(d, 'sawtooth', 65, 40, 1.4, 0.4, 0, 0.12)
        this.tone(d, 'sawtooth', 98, 55, 1.3, 0.25, 0.05, 0.12)
        this.noiseBurst(d, 1.3, 0.45, 1200, 90, 2)
        break
      case 'slam':
        this.noiseBurst(d, 0.6, 0.9, 900, 40, 0.5)
        this.tone(d, 'sine', 70, 25, 0.6, 0.9)
        break
      // ── Partida ──
      case 'wave':
        this.tone(d, 'sawtooth', 110, 110, 0.9, 0.18, 0, 0.2)
        this.tone(d, 'sawtooth', 164, 164, 0.9, 0.12, 0.12, 0.2)
        this.tone(d, 'square', 220, 220, 0.5, 0.08, 0.3)
        break
      case 'clear':
        ;[392, 523, 659, 784].forEach((f, i) => this.tone(d, 'triangle', f, f, 0.22, 0.17, i * 0.09))
        break
      case 'unlock':
        ;[660, 880, 1320].forEach((f, i) => this.tone(d, 'square', f, f, 0.12, 0.1, i * 0.07))
        this.tone(d, 'sine', 1760, 2640, 0.3, 0.1, 0.2)
        break
      case 'pickup':
        this.tone(d, 'triangle', 700, 1400, 0.18, 0.22)
        this.tone(d, 'triangle', 1050, 2100, 0.18, 0.14, 0.08)
        break
      case 'special':
        this.tone(d, 'sawtooth', 200, 1600, 0.5, 0.18)
        this.noiseBurst(d, 0.9, 0.6, 3000, 60, 0.5, 0.45)
        this.tone(d, 'sine', 100, 25, 0.8, 0.8, 0.45)
        break
      case 'combo':
        ;[523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(d, 'square', f, f, 0.16, 0.1, i * 0.05))
        this.noiseBurst(d, 1.2, 0.5, 4000, 80, 0.5, 0.2)
        break
      case 'grabbed':
        this.tone(d, 'square', 200, 140, 0.25, 0.16)
        this.noiseBurst(d, 0.2, 0.3, 2000, 300, 1.5)
        break
      case 'defeat':
        ;[392, 370, 311, 233].forEach((f, i) => this.tone(d, 'sawtooth', f, f * 0.98, 0.5, 0.14, i * 0.32, 0.05))
        this.tone(d, 'sine', 60, 30, 2, 0.5, 0.9)
        break
      case 'victory':
        ;[523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => this.tone(d, 'triangle', f, f, 0.26, 0.18, i * 0.12))
        break
      case 'barricade':
        this.noiseBurst(d, 0.45, 0.6, 1600, 100, 0.8)
        for (let i = 0; i < 4; i++) this.tone(d, 'triangle', 300 + Math.random() * 300, 100, 0.1, 0.12, 0.05 + i * 0.06)
        break
      case 'deny':
        this.tone(d, 'square', 300, 300, 0.07, 0.1)
        this.tone(d, 'square', 220, 220, 0.1, 0.1, 0.08)
        break
      case 'mutate':
        this.tone(d, 'sawtooth', 120, 600, 0.6, 0.2, 0, 0.05)
        this.noiseBurst(d, 0.5, 0.3, 2500, 300, 4)
        break
      case 'ricochet':
        this.tone(d, 'sine', 3200 * vary, 1400, 0.12, 0.06)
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
