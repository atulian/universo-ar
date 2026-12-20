// Control de animaciones con transiciones suaves entre clips.

import { AnimationMixer, LoopOnce, LoopRepeat, type AnimationAction, type AnimationClip, type Object3D } from 'three'

export class Animator {
  readonly mixer: AnimationMixer
  private actions = new Map<string, AnimationAction>()
  private current: AnimationAction | null = null
  currentName = ''

  constructor(root: Object3D, clips: AnimationClip[]) {
    this.mixer = new AnimationMixer(root)
    for (const c of clips) this.actions.set(c.name, this.mixer.clipAction(c))
  }

  has(name: string): boolean {
    return this.actions.has(name)
  }

  /** Cambia de clip con fundido. `once` reproduce una vez y vuelve a `then`. */
  play(name: string, opts: { fade?: number; once?: boolean; then?: string; speed?: number } = {}): void {
    const next = this.actions.get(name)
    if (!next) return
    if (this.current === next && !opts.once) {
      if (opts.speed) next.timeScale = opts.speed
      return
    }
    const fade = opts.fade ?? 0.25
    next.reset()
    next.timeScale = opts.speed ?? 1
    next.setLoop(opts.once ? LoopOnce : LoopRepeat, opts.once ? 1 : Infinity)
    next.clampWhenFinished = !!opts.once
    next.enabled = true
    next.setEffectiveWeight(1)
    if (this.current && this.current !== next) next.crossFadeFrom(this.current, fade, true)
    next.play()
    this.current = next
    this.currentName = name
    if (opts.once && opts.then) {
      const back = opts.then
      const onFinish = (e: { action: AnimationAction }) => {
        if (e.action !== next) return
        this.mixer.removeEventListener('finished', onFinish)
        if (this.current === next) this.play(back, { fade: 0.3 })
      }
      this.mixer.addEventListener('finished', onFinish)
    }
  }

  setSpeed(speed: number): void {
    if (this.current) this.current.timeScale = speed
  }

  update(dt: number): void {
    this.mixer.update(dt)
  }
}
