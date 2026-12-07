// Pixel-isometric view: blocky 3D under an orthographic camera at 45° yaw / 30° elevation
// (gives 2:1 pixel-art stair-step lines), rendered at a fraction of screen size and
// upscaled with nearest-neighbour by CSS (image-rendering: pixelated).
import * as THREE from 'three'

export const ISO_YAW = Math.PI / 4
export const ISO_ELEV = Math.PI / 6

export interface IsoOptions {
  pixelScale?: number // screen pixels per render pixel
  viewHeight?: number // world units visible vertically
  background?: number | null
  shadowSize?: number // half-extent of the sun's shadow box
  perspective?: number // vertical FOV in degrees: use a perspective (third-person) camera instead of isometric
}

export class IsoView {
  renderer: THREE.WebGLRenderer
  scene = new THREE.Scene()
  camera: THREE.OrthographicCamera | THREE.PerspectiveCamera
  manualCamera = false
  sun: THREE.DirectionalLight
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
    this.pixelScale = o.pixelScale ?? 3
    this.viewHeight = o.viewHeight ?? 20
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: o.background === null, preserveDrawingBuffer: true })
    this.renderer.setPixelRatio(1)
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.BasicShadowMap // hard, pixel-crisp shadows
    if (o.background !== null) this.scene.background = new THREE.Color(o.background ?? 0x9fb4c0)

    this.camera = o.perspective ? new THREE.PerspectiveCamera(o.perspective, 1, 0.3, 900) : new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 500)
    this.manualCamera = Boolean(o.perspective)

    this.scene.add(new THREE.HemisphereLight(0xdff3ff, 0x8a6a4a, 1.9))
    this.sun = new THREE.DirectionalLight(0xfff1d6, 2.4)
    this.sun.castShadow = true
    const s = o.shadowSize ?? 20
    Object.assign(this.sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 200 })
    this.sun.shadow.mapSize.set(1024, 1024)
    this.sun.shadow.bias = -0.0015
    this.scene.add(this.sun, this.sun.target)

    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(canvas)
    this.resize()
  }

  resize() {
    const r = this.canvas.getBoundingClientRect()
    const w = Math.max(32, Math.floor(r.width / this.pixelScale))
    const h = Math.max(32, Math.floor(r.height / this.pixelScale))
    this.renderer.setSize(w, h, false)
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
  start(fps = 30) {
    this.last = performance.now()
    this.timer = window.setInterval(() => {
      const now = performance.now()
      const dt = Math.min(0.1, (now - this.last) / 1000)
      this.last = now
      this.t += dt
      this.updaters.forEach((f) => f(dt, this.t))
      this.render()
    }, 1000 / fps)
  }

  render() {
    this.renderer.render(this.scene, this.camera)
  }

  dispose() {
    clearInterval(this.timer)
    this.ro.disconnect()
    this.renderer.dispose()
  }
}
