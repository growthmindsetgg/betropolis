// Pixel-isometric view: blocky 3D under an orthographic camera at 45° yaw / 30° elevation
// (gives 2:1 pixel-art stair-step lines), rendered at a fraction of screen size and
// upscaled with nearest-neighbour by CSS (image-rendering: pixelated).
import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

export const ISO_YAW = Math.PI / 4
export const ISO_ELEV = Math.PI / 6

export interface IsoOptions {
  pixelScale?: number // screen pixels per render pixel
  viewHeight?: number // world units visible vertically
  background?: number | null
  shadowSize?: number // half-extent of the sun's shadow box
  perspective?: number // vertical FOV in degrees: use a perspective (third-person) camera instead of isometric
  hd?: boolean // full-resolution 'premium' mode: MSAA, soft shadows, ACES tone mapping, studio reflections, bloom
}

export class IsoView {
  renderer: THREE.WebGLRenderer
  scene = new THREE.Scene()
  camera: THREE.OrthographicCamera | THREE.PerspectiveCamera
  manualCamera = false
  hd: boolean
  composer: EffectComposer | null = null
  bloom: UnrealBloomPass | null = null
  sun: THREE.DirectionalLight
  hemi: THREE.HemisphereLight
  target = new THREE.Vector3()
  viewHeight: number
  private pixelScale: number
  private timer = 0
  private last = performance.now()
  private ro: ResizeObserver
  private updaters = new Set<(dt: number, t: number) => void>()
  private t = 0
  onResize?: () => void

  constructor(public canvas: HTMLCanvasElement, o: IsoOptions = {}) {
    this.hd = Boolean(o.hd)
    this.pixelScale = this.hd ? 1 / Math.min(window.devicePixelRatio || 1, 2) : (o.pixelScale ?? 3)
    this.viewHeight = o.viewHeight ?? 20
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: o.background === null, preserveDrawingBuffer: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(1)
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = this.hd ? THREE.PCFSoftShadowMap : THREE.BasicShadowMap // soft in HD, pixel-crisp otherwise
    if (this.hd) {
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping
      this.renderer.toneMappingExposure = 1.05
      const pmrem = new THREE.PMREMGenerator(this.renderer)
      this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
      pmrem.dispose()
    }
    if (o.background !== null) this.scene.background = new THREE.Color(o.background ?? 0x9fb4c0)

    this.camera = o.perspective ? new THREE.PerspectiveCamera(o.perspective, 1, 0.3, 900) : new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 500)
    this.manualCamera = Boolean(o.perspective)

    this.hemi = new THREE.HemisphereLight(0xdff3ff, 0x8a6a4a, 1.9)
    this.scene.add(this.hemi)
    this.sun = new THREE.DirectionalLight(0xfff1d6, 2.4)
    this.sun.castShadow = true
    const s = o.shadowSize ?? 20
    Object.assign(this.sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 200 })
    this.sun.shadow.mapSize.set(this.hd ? 2048 : 1024, this.hd ? 2048 : 1024)
    this.sun.shadow.bias = this.hd ? -0.0004 : -0.0015
    if (this.hd) {
      this.sun.shadow.normalBias = 0.02
      this.sun.shadow.radius = 4
    }
    this.scene.add(this.sun, this.sun.target)
    if (this.hd) {
      // MSAA happens in the composer's target: canvas antialiasing does nothing once post-processing is on
      const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 })
      this.composer = new EffectComposer(this.renderer, rt)
      this.composer.addPass(new RenderPass(this.scene, this.camera))
      this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.22, 0.5, 0.92)
      this.composer.addPass(this.bloom)
      this.composer.addPass(new OutputPass())
    }

    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(canvas)
    this.resize()
  }

  resize() {
    const r = this.canvas.getBoundingClientRect()
    const w = Math.max(32, Math.floor(r.width / this.pixelScale))
    const h = Math.max(32, Math.floor(r.height / this.pixelScale))
    this.renderer.setSize(w, h, false)
    this.composer?.setSize(w, h)
    const aspect = w / h
    const vh = this.viewHeight
    if (this.camera instanceof THREE.PerspectiveCamera) this.camera.aspect = aspect
    else Object.assign(this.camera, { left: (-vh * aspect) / 2, right: (vh * aspect) / 2, top: vh / 2, bottom: -vh / 2 })
    this.camera.updateProjectionMatrix()
    if (!this.manualCamera) this.placeCamera()
    this.render()
    this.onResize?.()
  }

  /** Keep the sun's shadow box centred on a point (for moving cameras). */
  sunAt(p: THREE.Vector3) {
    this.sun.position.set(p.x - 30, p.y + 60, p.z + 18)
    this.sun.target.position.copy(p)
  }

  placeCamera() {
    const d = 100
    const t = this.target
    this.camera.position.set(t.x + d * Math.cos(ISO_ELEV) * Math.sin(ISO_YAW), t.y + d * Math.sin(ISO_ELEV), t.z + d * Math.cos(ISO_ELEV) * Math.cos(ISO_YAW))
    this.camera.lookAt(t)
    this.sun.position.set(t.x - 30, t.y + 60, t.z + 18)
    this.sun.target.position.copy(t)
    this.camera.updateMatrixWorld()
  }

  /** Screen-space (CSS px, relative to canvas) bounding rect of an object. */
  screenRect(obj: THREE.Object3D) {
    const box = new THREE.Box3().setFromObject(obj)
    const r = this.canvas.getBoundingClientRect()
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    const v = new THREE.Vector3()
    for (let i = 0; i < 8; i++) {
      v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(this.camera)
      const sx = ((v.x + 1) / 2) * r.width
      const sy = ((1 - v.y) / 2) * r.height
      x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy)
    }
    return { left: x0, top: y0, width: x1 - x0, height: y1 - y0 }
  }

  addUpdater(fn: (dt: number, t: number) => void) {
    this.updaters.add(fn)
    return () => this.updaters.delete(fn)
  }

  /** Fixed-step loop on a timer (keeps running in background tabs where rAF pauses). */
  /** While true the world is frozen: no updates and no redraws (the last frame stays on the canvas). */
  paused = false

  start(fps = 30) {
    this.last = performance.now()
    this.timer = window.setInterval(() => {
      const now = performance.now()
      const dt = Math.min(0.1, (now - this.last) / 1000)
      this.last = now
      // an overlay (BetOS, the bag, a shop panel) covers the world: stop redrawing under it. A canvas that
      // repaints 30 times a second under translucent, scrolling UI made Chrome smear ghost copies of that UI.
      if (this.paused) return
      this.t += dt
      this.updaters.forEach((f) => f(dt, this.t))
      this.render()
    }, 1000 / fps)
  }

  render() {
    if (this.composer) this.composer.render()
    else this.renderer.render(this.scene, this.camera)
  }

  dispose() {
    clearInterval(this.timer)
    this.ro.disconnect()
    this.composer?.dispose()
    this.renderer.dispose()
  }
}
