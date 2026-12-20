// Vista 3D del personaje elegido (giratoria, saluda al cambiar).

import { useEffect, useRef, type ReactElement } from 'react'
import {
  AmbientLight,
  Clock,
  DirectionalLight,
  Group,
  NeutralToneMapping,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { getCharacter } from '../../shared/characters'
import { Animator } from '../engine/Animator'
import { fitHeight, robotModel } from '../engine/assets'

export function CharacterPreview({ characterId }: { characterId: string }): ReactElement {
  const ref = useRef<HTMLCanvasElement>(null)
  const api = useRef<{ show: (id: string) => void } | null>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    let renderer: WebGLRenderer
    try {
      renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true })
    } catch {
      return
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    renderer.outputColorSpace = SRGBColorSpace
    renderer.toneMapping = NeutralToneMapping
    const scene = new Scene()
    const pmrem = new PMREMGenerator(renderer)
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    pmrem.dispose()
    scene.add(new AmbientLight('#8890ff', 0.4))
    const key = new DirectionalLight('#fff4e2', 2.2)
    key.position.set(1, 2, 2)
    scene.add(key)
    const camera = new PerspectiveCamera(30, 1, 0.1, 20)
    camera.position.set(0, 1.1, 4.2)
    camera.lookAt(0, 0.85, 0)
    const holder = new Group()
    scene.add(holder)
    let animator: Animator | null = null
    let token = 0
    let disposed = false

    const show = (id: string) => {
      const ch = getCharacter(id)
      const my = ++token
      void robotModel(ch.color, ch.accent).then((inst) => {
        if (disposed || my !== token) return
        holder.clear()
        fitHeight(inst.scene, 1.7)
        holder.add(inst.scene)
        animator = new Animator(inst.scene, inst.animations)
        animator.play('Wave', { fade: 0, once: true, then: 'Idle' })
      })
    }
    api.current = { show }

    const resize = () => {
      const w = canvas.clientWidth
      const h = canvas.clientHeight
      if (!w || !h) return
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    }
    const ro = new ResizeObserver(resize)
    ro.observe(canvas)
    resize()
    const clock = new Clock()
    let raf = 0
    const loop = () => {
      raf = requestAnimationFrame(loop)
      const dt = Math.min(0.1, clock.getDelta())
      holder.rotation.y = Math.sin(clock.elapsedTime * 0.5) * 0.45
      animator?.update(dt)
      renderer.render(scene, camera)
    }
    loop()
    return () => {
      disposed = true
      cancelAnimationFrame(raf)
      ro.disconnect()
      scene.environment?.dispose()
      renderer.dispose()
      api.current = null
    }
  }, [])

  useEffect(() => {
    api.current?.show(characterId)
  }, [characterId])

  return <canvas ref={ref} aria-hidden="true" />
}
