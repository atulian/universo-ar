// Portada: el diorama del Laboratorio sobre la hoja impresa, en 3D y en vivo.
// Tocar la escena dispara a un orbe (es un adelanto real de lo que pasa en la mesa).

import { useEffect, useRef, type ReactElement } from 'react'
import { CanvasTexture, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, Vector3, type ShadowMaterial } from 'three'
import { sheetSvg } from '../../shared/boardSvg'
import { SHEET_HEIGHT, SHEET_WIDTH } from '../../shared/board'
import { defaultCalibration } from '../../shared/area'
import { LAB_OBJECTS } from '../../shared/lab'
import { Engine } from '../engine/Engine'
import { detectProfile } from '../engine/quality'
import { fitHeight, robotModel } from '../engine/assets'
import { Animator } from '../engine/Animator'
import { audio } from '../engine/audio'
import { glowTexture } from '../engine/fx/textures'
import { setAdditive } from '../engine/fx/blending'
import { beacon, core, crate, orb, phoneGhost, platform, tower, type Animated } from '../games/lab/models'

function sheetMesh(): Mesh {
  const canvas = document.createElement('canvas')
  canvas.width = 1188
  canvas.height = 840
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const tex = new CanvasTexture(canvas)
  tex.colorSpace = SRGBColorSpace
  tex.anisotropy = 4
  const img = new Image()
  img.onload = () => {
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    tex.needsUpdate = true
  }
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sheetSvg())}`
  const m = new Mesh(new PlaneGeometry(SHEET_WIDTH, SHEET_HEIGHT), new MeshStandardMaterial({ map: tex, roughness: 0.9 }))
  m.position.z = 0.0004
  m.receiveShadow = true
  return m
}

export function HeroScene(): ReactElement {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let engine: Engine
    try {
      const p = detectProfile()
      engine = new Engine(canvas, p === 'ultra' ? 'high' : p)
    } catch {
      return // sin WebGL: la portada sigue funcionando sin la escena
    }
    engine.setMode('virtual')
    engine.renderer.setClearColor(0x000000, 0)
    engine.virtualFloor.visible = false
    ;(engine.shadowCatcher.material as ShadowMaterial).opacity = 0.45
    engine.setArea(defaultCalibration('table'))
    engine.world.add(sheetMesh())

    // Halo de luz plano bajo el diorama para "apoyarlo" sobre el fondo de la página.
    const poolMat = setAdditive(new MeshBasicMaterial({ map: glowTexture(), color: '#4a4fd8', opacity: 0.6, depthTest: false, depthWrite: false }))
    const pool = new Mesh(new PlaneGeometry(1.1, 1.1), poolMat)
    pool.renderOrder = -2
    engine.world.add(pool)

    const items: Animated[] = []
    const root = new Group()
    engine.content.add(root)
    const add = (a: Animated, x: number, z: number, delay: number) => {
      a.root.position.set(x, 0, z)
      a.root.userData.delay = delay
      a.root.scale.setScalar(reduced ? 1 : 0.0001)
      root.add(a.root)
      items.push(a)
      return a
    }
    add(platform(), 0, 0, 0.1)
    const coreA = add(core(), 0, 0, 0.35)
    const makers: Record<string, () => Animated> = { crate, tower, beacon }
    LAB_OBJECTS.forEach((d, i) => {
      if (makers[d.kind]) add(makers[d.kind](), d.start[0], d.start[1], 0.45 + i * 0.08)
    })
    const ghost = phoneGhost('Sofi', '#ff9ad0')
    ghost.root.position.set(-0.24, 0.17, -0.16)
    // El teléfono mira por su −Z (como una cámara): se orienta de espaldas al punto opuesto.
    ghost.root.lookAt(ghost.root.position.clone().multiplyScalar(2).sub(new Vector3(0, 0.04, 0)))
    ghost.root.userData.delay = 0.9
    ghost.root.scale.setScalar(reduced ? 1 : 0.0001)
    root.add(ghost.root)
    items.push(ghost)

    const orbs: { a: Animated; base: Vector3; phase: number; alive: boolean }[] = []
    const orbPos = [
      new Vector3(0.2, 0.09, -0.05),
      new Vector3(-0.2, 0.12, 0.02),
      new Vector3(0.06, 0.15, 0.16),
      new Vector3(-0.04, 0.1, -0.2),
    ]
    orbPos.forEach((p, i) => {
      const a = orb(i === 2)
      a.root.position.copy(p)
      root.add(a.root)
      orbs.push({ a, base: p.clone(), phase: i * 1.7, alive: true })
    })

    let robotAnim: Animator | null = null
    let disposed = false
    void robotModel('#ff7a1a', '#43f0ff')
      .then((inst) => {
        if (disposed) return
        fitHeight(inst.scene, 0.12)
        inst.scene.position.x = 0.17
        inst.scene.position.z = 0.06
        inst.scene.rotation.y = -0.6
        root.add(inst.scene)
        robotAnim = new Animator(inst.scene, inst.animations)
        robotAnim.play('Dance', { fade: 0 })
      })
      .catch(() => undefined)

    const start = performance.now()
    engine.setOrbit(0.55, reduced ? 0.62 : 0.95, reduced ? 0.78 : 1.25)
    engine.setAutoRotate(reduced ? 0 : 0.07)
    const off = engine.onFrame(({ dt, time }) => {
      const t = (performance.now() - start) / 1000
      if (!reduced && t < 2.2) {
        // Una única entrada: la cámara baja hacia la mesa mientras el diorama se arma.
        const k = Math.min(1, t / 1.8)
        const e = 1 - Math.pow(1 - k, 3)
        engine.setOrbit(0.55 + t * 0.07, 0.95 - 0.33 * e, 1.25 - 0.47 * e)
      }
      for (const it of items) {
        const d = it.root.userData.delay as number
        if (!reduced) {
          const k = Math.min(1, Math.max(0, (t - d) / 0.5))
          const s = k <= 0 ? 0.0001 : 1 + Math.sin(k * Math.PI) * 0.12 * (1 - k) - (1 - k) * (1 - k) * 0.9
          it.root.scale.setScalar(Math.max(0.0001, k >= 1 ? 1 : s))
        }
        it.update(time, dt)
      }
      for (const o of orbs) {
        o.a.update(time, dt)
        o.a.root.position.set(o.base.x, o.base.y + Math.sin(time * 1.4 + o.phase) * 0.012, o.base.z)
      }
      ghost.root.position.y = 0.17 + Math.sin(time * 0.9) * 0.01
      robotAnim?.update(dt)
    })

    // Tocar: rayo desde la cámara al orbe vivo más cercano a la línea de mira.
    const onTap = (e: PointerEvent) => {
      audio.unlock()
      const ray = engine.screenRay(e.clientX, e.clientY)
      let best: (typeof orbs)[number] | null = null
      let bestD = 0.12
      for (const o of orbs) {
        if (!o.alive) continue
        const d = ray.distanceToPoint(o.a.root.position)
        if (d < bestD) {
          bestD = d
          best = o
        }
      }
      const cam = engine.cameraInArea().p
      const from = cam.clone().lerp(new Vector3(0, 0.05, 0), 0.25)
      if (!best) {
        const p = engine.surfacePoint(e.clientX, e.clientY)
        if (p && Math.abs(p.x) < 0.45 && Math.abs(p.z) < 0.3) {
          engine.fx.beam(from, p, '#ff3d9a', () => engine.fx.impact(p, '#ff3d9a'))
          audio.play('shoot')
        } else {
          coreA.react?.()
        }
        return
      }
      const target = best
      const at = target.a.root.position.clone()
      engine.fx.beam(from, at, '#ff3d9a', () => {
        engine.fx.explosion(at, target === orbs[2] ? '#ffcf3d' : '#43f0ff', 0.8)
        engine.fx.floatText(at.clone().add(new Vector3(0, 0.03, 0)), target === orbs[2] ? '+3' : '+1', '#ffd23f', 0.03)
        audio.play('explosion')
        target.alive = false
        target.a.root.visible = false
        setTimeout(() => {
          if (disposed) return
          target.alive = true
          target.a.root.visible = true
          engine.fx.spawn(target.base, '#43f0ff')
        }, 1600)
      })
      audio.play('shoot')
    }
    canvas.addEventListener('pointerdown', onTap)

    // Ahorro de batería: no se dibuja si la portada no está a la vista.
    const io = new IntersectionObserver(([entry]) => (entry.isIntersecting ? engine.start() : engine.stop()))
    io.observe(canvas)
    const onVis = () => (document.hidden ? engine.stop() : engine.start())
    document.addEventListener('visibilitychange', onVis)

    return () => {
      disposed = true
      off()
      io.disconnect()
      document.removeEventListener('visibilitychange', onVis)
      canvas.removeEventListener('pointerdown', onTap)
      engine.dispose()
    }
  }, [])

  return <canvas ref={ref} aria-label="Diorama 3D del Laboratorio AR sobre la hoja de calibración. Tocá los orbes para dispararles." />
}
