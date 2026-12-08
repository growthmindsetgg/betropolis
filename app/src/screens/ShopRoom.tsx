// The 3D room behind a shop's panel: one fixed, slowly drifting camera looking into the interior built
// by iso/shopRooms.ts, with the shopkeeper idling where you walk in. It is a backdrop only: all buying
// stays in the panel. Clicking an item on display (an outfit, a hat, a car) scrolls the panel to it.
// If WebGL is not available it reports failure and the panel keeps its old flat look.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { createRoot, type Root } from 'react-dom/client'
import * as THREE from 'three'
import { IsoView } from '../iso/engine'
import { attachHuman, driveHuman } from '../iso/glbCharacter'
import { hdify } from '../iso/hdify'
import { character } from '../iso/models'
import { buildShopRoom, SHOP_ROOMS, type ShopRoomId } from '../iso/shopRooms'
import './shoprooms.css'

export type { ShopRoomId }

/** Flash the panel's card for a picked item (cards carry data-pick="<id>"). */
function pickInPanel(id: string) {
  const el = document.querySelector<HTMLElement>(`.place [data-pick="${CSS.escape(id)}"]`)
  if (!el) return
  el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  el.classList.remove('picked')
  void el.offsetWidth
  el.classList.add('picked')
  window.setTimeout(() => el.classList.remove('picked'), 1600)
  el.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus({ preventScroll: true })
}

export function ShopRoom({ id, onReady, onFail, host }: { id: ShopRoomId; onReady?: () => void; onFail?: () => void; host?: HTMLElement }) {
  const [target, setTarget] = useState<HTMLElement | null>(host ?? null)
  const [on, setOn] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  const cbs = useRef({ onReady, onFail })
  cbs.current = { onReady, onFail }

  useLayoutEffect(() => {
    if (!host) setTarget(document.querySelector<HTMLElement>('main.stage') ?? document.body)
  }, [host])

  useEffect(() => {
    const el = wrap.current
    if (!el) return
    let view: IsoView | null = null
    let dead = false
    const canvas = document.createElement('canvas')
    canvas.className = 'shoproom-canvas'
    el.appendChild(canvas)
    const fail = () => {
      if (dead) return
      dead = true
      cbs.current.onFail?.()
    }
    const lost = (e: Event) => (e.preventDefault(), fail())
    canvas.addEventListener('webglcontextlost', lost)
    const rigs: THREE.Object3D[] = []
    let offPick = () => {}
    try {
      const v = new IsoView(canvas, { hd: true, perspective: 42, shadowSize: 10 })
      view = v
      // cap the pixel ratio a little below the city's: this is a backdrop under a panel
      ;(v as unknown as { pixelScale: number }).pixelScale = 1 / Math.min(window.devicePixelRatio || 1, 1.5)
      const s = buildShopRoom(id)
      const m = s.mood
      v.scene.background = new THREE.Color(m.bg)
      v.scene.environmentIntensity = m.env
      v.hemi.intensity = m.hemi
      v.hemi.color.setHex(m.sky)
      v.hemi.groundColor.setHex(m.ground)
      v.sun.intensity = m.sun
      v.sun.color.setHex(m.sunColor)
      v.sunAt(new THREE.Vector3(0, 0, -0.8))
      v.renderer.toneMappingExposure = m.exposure
      if (v.bloom) {
        v.bloom.strength = m.bloom
        v.bloom.threshold = m.threshold
      }
      for (const l of m.lamps ?? []) {
        const p = new THREE.PointLight(l.color, l.power, l.dist, 1.6)
        p.position.set(l.x, l.y, l.z)
        v.scene.add(p)
      }
      hdify(s.root, v.renderer) // cars and hats are built from Lambert parts; the room is already PBR
      v.scene.add(s.root)

      // shopkeepers: the procedural rig shows at once, the animated human replaces it when loaded
      for (const k of s.keepers) {
        const rig = character(k.look)
        hdify(rig, v.renderer)
        rig.position.set(k.x, 0, k.z)
        rig.rotation.y = k.ry ?? 0
        v.scene.add(rig)
        rigs.push(rig)
        attachHuman(rig, k.look).then((h) => {
          if (!h || dead || !k.tint) return
          h.obj.traverse((o) => {
            const mesh = o as THREE.Mesh
            if (!mesh.isMesh) return
            for (const mt of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
              const want = k.tint![mt.name]
              if (want) (mt as THREE.MeshStandardMaterial).color.set(want)
            }
          })
        })
      }

      // camera: fixed shot with a slow drift; the subject sits in the left part of the frame (panel on the right)
      const cam = v.camera as THREE.PerspectiveCamera
      cam.fov = s.cam.fov
      const base = new THREE.Vector3(...s.cam.pos)
      const look = new THREE.Vector3(...s.cam.look)
      const fit = () => {
        const r = canvas.getBoundingClientRect()
        const w = Math.max(1, r.width)
        const h = Math.max(1, r.height)
        if (w / h > 1.15 && w > 760) {
          const F = w * 1.4
          cam.aspect = F / h
          cam.setViewOffset(F, h, F - w, 0, w, h)
        } else {
          cam.aspect = w / h
          cam.clearViewOffset()
        }
        cam.updateProjectionMatrix()
      }
      v.onResize = fit
      v.resize() // applies the pixel-ratio cap, then fit()
      const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      const place = (t: number) => {
        const k = still ? 0 : 1
        cam.position.set(base.x + Math.sin(t * 0.09) * 0.7 * k, base.y + Math.sin(t * 0.06) * 0.12 * k, base.z + Math.cos(t * 0.07) * 0.35 * k)
        cam.lookAt(look.x + Math.sin(t * 0.05) * 0.25 * k, look.y, look.z)
        cam.updateMatrixWorld()
      }
      place(0)
      v.addUpdater((dt, t) => {
        place(t)
        for (const rig of rigs) driveHuman(rig, 0, dt, 1.6, 4)
        s.update?.(dt, t)
      })

      if (import.meta.env.DEV) {
        // framing check: every focus point should land on screen, in the part the panel does not cover
        const off = s.focus.filter((p) => {
          const q = new THREE.Vector3(...p).project(cam)
          return Math.abs(q.x) > 1 || Math.abs(q.y) > 1 || q.z > 1
        })
        if (off.length) console.warn(`[shop room ${id}] focus points off screen:`, off)
        const w = window as unknown as { __shop?: Record<string, unknown> }
        if (w.__shop) w.__shop.view = v
      }

      // click an item on display to find it in the panel
      const ray = new THREE.Raycaster()
      const ndc = new THREE.Vector2()
      const hit = (e: PointerEvent) => {
        const r = canvas.getBoundingClientRect()
        ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
        ray.setFromCamera(ndc, cam)
        return ray.intersectObjects(s.picks, false)[0]?.object.userData.pick as string | undefined
      }
      const move = (e: PointerEvent) => (canvas.style.cursor = hit(e) ? 'pointer' : '')
      const click = (e: PointerEvent) => {
        const p = hit(e)
        if (p) pickInPanel(p)
      }
      canvas.addEventListener('pointermove', move)
      canvas.addEventListener('pointerup', click)
      offPick = () => {
        canvas.removeEventListener('pointermove', move)
        canvas.removeEventListener('pointerup', click)
      }

      v.render()
      v.start(30)
      // show it once the shaders have compiled and a frame is up
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (dead) return
          setOn(true)
          cbs.current.onReady?.()
        }),
      )
    } catch (e) {
      console.warn('[shop room] WebGL unavailable, keeping the flat panel', e)
      fail()
    }
    return () => {
      dead = true
      offPick()
      canvas.removeEventListener('webglcontextlost', lost)
      rigs.forEach((r) => r.removeFromParent())
      if (view) {
        view.dispose()
        view.renderer.forceContextLoss() // free the GPU now, so repeat visits never pile up contexts
      }
      canvas.remove()
    }
  }, [id, target])

  if (!target) return null
  return createPortal(<div ref={wrap} className={`shoproom${on ? ' on' : ''}${host ? ' solo' : ''}`} aria-hidden />, target)
}

// ---------- dev hook: open any room on its own, e.g. __shop.open('bar') ----------
if (import.meta.env.DEV && typeof window !== 'undefined') {
  let root: Root | null = null
  let div: HTMLDivElement | null = null
  const close = () => {
    root?.unmount()
    div?.remove()
    root = null
    div = null
  }
  const open = (id: ShopRoomId) => {
    close()
    div = document.createElement('div')
    div.className = 'shoproom-solo'
    document.body.appendChild(div)
    root = createRoot(div)
    const host = div
    root.render(
      <>
        <ShopRoom id={id} host={host} />
        <button className="btn shoproom-close" onClick={close}>Close {id}</button>
      </>,
    )
  }
  ;(window as unknown as { __shop: Record<string, unknown> }).__shop = { open, close, rooms: SHOP_ROOMS, view: null }
}
