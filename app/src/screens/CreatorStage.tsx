// Live 3D preview of the realistic player for the character creator. It builds the body through the same
// attachHuman() path as the room and city, so what you pick here is exactly what walks around in game.
// One small WebGLRenderer, soft studio light, slow turntable, drag to spin, and a wave on big changes.
import * as THREE from 'three'
import { useEffect, useRef, useState } from 'react'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { Avatar } from '../game/Avatar'
import { Look } from '../game/state'
import { attachHuman, HumanGLB, HUMAN_HEIGHT, preloadHumans, waveHuman } from '../iso/glbCharacter'

interface Stage {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  turn: THREE.Group // turntable the current body sits on
  rig: THREE.Group | null
  human: HumanGLB | null
  dispose: () => void
}

/** Soft radial glow for the floor disc (drawn once). */
function glowTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')!
  const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128)
  grd.addColorStop(0, 'rgba(255,214,150,0.55)')
  grd.addColorStop(0.45, 'rgba(255,190,120,0.22)')
  grd.addColorStop(1, 'rgba(255,170,100,0)')
  g.fillStyle = grd
  g.fillRect(0, 0, 256, 256)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

/** The GLB bodies share geometry with the loader cache; only their cloned materials belong to this rig. */
function disposeHuman(h: HumanGLB) {
  h.mixer.stopAllAction()
  h.mixer.uncacheRoot(h.obj)
  h.obj.traverse((o) => {
    const m = o as THREE.SkinnedMesh
    if (!m.isSkinnedMesh) return // hats use the shared cached meshes from human.ts
    ;(Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x.dispose())
    m.skeleton.dispose() // the cloned skeleton's bone texture
  })
}

function buildStage(canvas: HTMLCanvasElement): Stage {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.setClearColor(0x000000, 0)

  const scene = new THREE.Scene()
  const pmrem = new THREE.PMREMGenerator(renderer)
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  pmrem.dispose()
  scene.environment = env
  scene.environmentIntensity = 0.55

  // soft studio: warm key with a blurred shadow, cool rim from behind, gentle sky/ground fill
  scene.add(new THREE.HemisphereLight(0xfff4e6, 0x6b5a4a, 0.7))
  const key = new THREE.DirectionalLight(0xfff0dc, 2.4)
  key.position.set(-2.2, 4.2, 3.4)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  key.shadow.radius = 6
  key.shadow.bias = -0.0005
  key.shadow.normalBias = 0.02
  const sc = key.shadow.camera
  sc.left = sc.bottom = -1.6
  sc.right = sc.top = 1.6
  sc.near = 0.5
  sc.far = 12
  scene.add(key)
  const rim = new THREE.DirectionalLight(0x9fd0ff, 1.8)
  rim.position.set(2.6, 3, -3.2)
  scene.add(rim)
  const fill = new THREE.DirectionalLight(0xffd9b8, 0.5)
  fill.position.set(3, 1.5, 2.5)
  scene.add(fill)

  // floor: a warm glow disc plus a shadow catcher, so the character stands on something without a hard plinth
  const glowTex = glowTexture()
  const glowGeo = new THREE.CircleGeometry(1.25, 48)
  const glowMat = new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false })
  const glow = new THREE.Mesh(glowGeo, glowMat)
  glow.rotation.x = -Math.PI / 2
  glow.position.y = 0.001
  const shadowGeo = new THREE.CircleGeometry(1.4, 48)
  const shadowMat = new THREE.ShadowMaterial({ opacity: 0.32, depthWrite: false })
  const catcher = new THREE.Mesh(shadowGeo, shadowMat)
  catcher.rotation.x = -Math.PI / 2
  catcher.position.y = 0.002
  catcher.receiveShadow = true
  scene.add(glow, catcher)

  const camera = new THREE.PerspectiveCamera(26, 3 / 4, 0.1, 50)
  const turn = new THREE.Group()
  scene.add(turn)

  const stage: Stage = {
    renderer,
    scene,
    camera,
    turn,
    rig: null,
    human: null,
    dispose: () => {
      if (stage.human) disposeHuman(stage.human)
      env.dispose()
      glowTex.dispose()
      glowGeo.dispose()
      glowMat.dispose()
      shadowGeo.dispose()
      shadowMat.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
  return stage
}

/** Frame the whole body (plus a hat) whatever the box's aspect ratio. */
function frame(cam: THREE.PerspectiveCamera, w: number, h: number) {
  cam.aspect = w / Math.max(1, h)
  const tall = HUMAN_HEIGHT + 0.45
  const wide = 1.5
  const vfov = THREE.MathUtils.degToRad(cam.fov)
  const hfov = 2 * Math.atan(Math.tan(vfov / 2) * cam.aspect)
  const d = Math.max(tall / 2 / Math.tan(vfov / 2), wide / 2 / Math.tan(hfov / 2))
  const cy = HUMAN_HEIGHT * 0.5 + 0.08
  cam.position.set(0, cy + d * 0.09, d)
  cam.lookAt(0, cy, 0)
  cam.updateProjectionMatrix()
}

/**
 * The creator mirror. `wave` is a counter: bump it (Surprise me, a new outfit) and the character waves once the
 * new body is in. Falls back to the old portrait if WebGL or the model files are unavailable.
 */
export function CreatorStage({ look, wave = 0 }: { look: Look; wave?: number }) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<Stage | null>(null)
  const tokenRef = useRef(0)
  const loadingRef = useRef(false)
  const waveRef = useRef(false)
  const [failed, setFailed] = useState(false)
  const [ready, setReady] = useState(false)

  // renderer, lights, input and the render loop live for the whole mount
  useEffect(() => {
    if (failed) return
    // the canvas is made here (not in JSX) so a StrictMode remount never reuses a context we forced to lose
    const wrap = wrapRef.current!
    const canvas = document.createElement('canvas')
    canvas.className = 'cs-canvas'
    canvas.tabIndex = 0
    canvas.setAttribute('role', 'img')
    canvas.setAttribute('aria-label', 'Character preview. Drag or use the arrow keys to turn.')
    let stage: Stage
    try {
      stage = buildStage(canvas)
    } catch {
      setFailed(true)
      return
    }
    wrap.prepend(canvas)
    stageRef.current = stage
    preloadHumans() // all three bodies, so switching outfits is instant

    const resize = () => {
      const w = Math.max(1, wrap.clientWidth)
      const h = Math.max(1, wrap.clientHeight)
      stage.renderer.setSize(w, h, false)
      frame(stage.camera, w, h)
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(wrap)

    // drag to spin with a little inertia; the slow auto-turn comes back after a moment
    let yaw = 0.35
    let spin = 0
    let dragging = false
    let lastX = 0
    let idleFor = 10
    const down = (e: PointerEvent) => {
      dragging = true
      lastX = e.clientX
      spin = 0
      canvas.setPointerCapture(e.pointerId)
    }
    const move = (e: PointerEvent) => {
      if (!dragging) return
      const dx = e.clientX - lastX
      lastX = e.clientX
      yaw += dx * 0.012
      spin = dx * 0.012 * 60
    }
    const up = (e: PointerEvent) => {
      dragging = false
      idleFor = 0
      if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') yaw -= 0.3
      else if (e.key === 'ArrowRight') yaw += 0.3
      else return
      idleFor = 0
      e.preventDefault()
    }
    canvas.addEventListener('pointerdown', down)
    canvas.addEventListener('pointermove', move)
    canvas.addEventListener('pointerup', up)
    canvas.addEventListener('pointercancel', up)
    canvas.addEventListener('keydown', key)

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    let raf = 0
    let last = performance.now()
    let idleW = 1
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const h = stage.human
      const waving = !!h && h.wave.isRunning()
      if (!dragging) {
        idleFor += dt
        if (waving) {
          // turn to face the camera to say hi
          const front = Math.round(yaw / (Math.PI * 2)) * Math.PI * 2
          yaw += (front - yaw) * (1 - Math.exp(-dt * 6))
          spin = 0
        } else {
          spin *= Math.exp(-dt * 3)
          const auto = reduced || idleFor < 2 ? 0 : 0.32
          yaw += (spin + auto) * dt
        }
      }
      stage.turn.rotation.y = yaw
      if (h) {
        // let the wave own the pose while it plays, then hand back to idle before the clip ends
        const end = h.wave.getClip().duration - 0.35
        if (waving && h.wave.time > end && h.wave.getEffectiveWeight() > 0.99) h.wave.fadeOut(0.3)
        const target = waving && h.wave.time < end ? 0.08 : 1
        idleW += (target - idleW) * (1 - Math.exp(-dt * 8))
        h.idle.setEffectiveWeight(idleW)
        h.walk.setEffectiveWeight(0)
        h.run.setEffectiveWeight(0)
        h.mixer.update(dt)
      }
      stage.renderer.render(stage.scene, stage.camera)
    }
    raf = requestAnimationFrame(tick)

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointercancel', up)
      canvas.removeEventListener('keydown', key)
      tokenRef.current++ // drop any body still loading
      stage.dispose()
      canvas.remove()
      stageRef.current = null
    }
  }, [failed])

  // swap the body whenever skin, hair colour, outfit or hat changes
  const lookKey = JSON.stringify(look)
  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const token = ++tokenRef.current
    loadingRef.current = true
    const rig = new THREE.Group()
    rig.userData.keep = true // attachHuman bails on rigs without a parent unless told to keep them
    attachHuman(rig, look).then((h) => {
      if (token !== tokenRef.current || stageRef.current !== stage) {
        if (h) disposeHuman(h)
        return
      }
      loadingRef.current = false
      if (!h) {
        if (!stage.human) setFailed(true)
        return
      }
      if (stage.human) h.idle.time = stage.human.idle.time // keep breathing in step so swatch clicks don't pop
      h.mixer.update(0)
      if (stage.rig) stage.turn.remove(stage.rig)
      if (stage.human) disposeHuman(stage.human)
      stage.rig = rig
      stage.human = h
      stage.turn.add(rig)
      setReady(true)
      if (waveRef.current) {
        waveRef.current = false
        waveHuman(rig)
      }
    })
  }, [lookKey, failed]) // eslint-disable-line react-hooks/exhaustive-deps

  // wave on request; if a new body is on its way, wave once it lands
  useEffect(() => {
    if (!wave) return
    const stage = stageRef.current
    if (loadingRef.current || !stage?.rig) waveRef.current = true
    else waveHuman(stage.rig)
  }, [wave])

  if (failed) {
    return (
      <div className="cs-stage cs-fallback">
        <Avatar look={look} size={380} />
      </div>
    )
  }
  return (
    <div ref={wrapRef} className={`cs-stage${ready ? ' is-ready' : ''}`}>
      {!ready && <span className="cs-loading" aria-hidden>Getting dressed…</span>}
      <span className="cs-hint" aria-hidden>Drag to turn</span>
    </div>
  )
}
