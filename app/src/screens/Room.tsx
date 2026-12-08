import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { IsoView } from '../iso/engine'
import { buildHouse } from '../iso/house'
import type { HouseSpot, HouseWorld } from '../iso/houseTypes'
import { animateWalk, character, CharacterRig } from '../iso/models'
import { navGrid } from '../iso/nav'
import { ALLOWANCE, Dispatch, HATS, OUTFITS, Player, rewardFor } from '../game/state'
import { axes, CLICK_SLOP, MOVE_CODES, typing } from '../game/input'

// The house is expensive to build; make it once and reuse it between visits.
let house: HouseWorld | null = null
const getHouse = () => (house ??= buildHouse())

const CAM_YAW = Math.PI / 4 // camera sits on the +x/+z side looking toward -x/-z
const CAM_PITCH = 0.9
const WALK = 4.2
const R = 0.35 // player radius
const NEAR = 1.5 // how close you must stand to use something
const TUTORIAL_KEY = 'btp_home_tutorial_done'

/** UTC day number: only moves forward, the same everywhere, immune to timezone tricks. */
export const dayIndex = () => Math.floor(Date.now() / 86_400_000)

type Spot = HouseWorld['spots'][number]

export function Room({ player, dispatch, openPC, goOutside }: { player: Player; dispatch: Dispatch; openPC: () => void; goOutside: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const tagRef = useRef<HTMLDivElement>(null)
  const [note, setNote] = useState<string | null>(null)
  const [focusSpot, setFocusSpot] = useState<{ id: HouseSpot; label: string; near: boolean } | null>(null)
  const [wardrobe, setWardrobe] = useState(false)
  const [tutorial, setTutorial] = useState(() => !localStorage.getItem(TUTORIAL_KEY))
  const actionsRef = useRef<Record<HouseSpot, () => void>>({} as Record<HouseSpot, () => void>)
  const walkToRef = useRef<(id: HouseSpot) => void>(() => {})
  // build the apartment after the loading veil has painted
  const [built, setBuilt] = useState<HouseWorld | null>(house)
  const [shown, setShown] = useState(false)
  useEffect(() => {
    if (built) return
    const id = window.setTimeout(() => setBuilt(getHouse()), 50)
    return () => clearTimeout(id)
  }, [built])

  useEffect(() => {
    if (!note) return
    const id = window.setTimeout(() => setNote(null), 5000)
    return () => clearTimeout(id)
  }, [note])

  const sleep = () => {
    const today = dayIndex()
    const raw = player.lastAllowance
    // older saves stored a date string: that only blocks a claim if it was today
    const lastDay = raw == null ? -1 : /^\d+$/.test(raw) ? Number(raw) : raw === new Date().toDateString() ? today : -1
    if (lastDay > today) return setNote('Your clock looks off. The allowance comes back tomorrow.')
    if (lastDay === today) {
      const ms = (today + 1) * 86_400_000 - Date.now()
      return setNote(`You already slept today. Next allowance in ${Math.floor(ms / 3_600_000)} h ${Math.floor((ms % 3_600_000) / 60_000)} m.`)
    }
    const amt = rewardFor(player, ALLOWANCE)
    dispatch({ type: 'patch', patch: { lastAllowance: String(today), cash: player.cash + amt } })
    setNote(`You wake up rested. Daily allowance: +${amt} BPOL.`)
  }
  actionsRef.current = { pc: openPC, bed: sleep, wardrobe: () => setWardrobe((w) => !w), door: goOutside }

  useEffect(() => {
    if (!built) return
    const h = built
    const v = new IsoView(canvasRef.current!, { hd: true, perspective: 38, background: h.background, shadowSize: 11 })
    v.hemi.intensity = h.lighting.hemi
    v.sun.intensity = h.lighting.sun
    if (h.lighting.sunColor !== undefined) v.sun.color.set(h.lighting.sunColor)
    v.renderer.toneMappingExposure = h.lighting.exposure
    v.scene.environmentIntensity = 0.55 // studio reflections as an accent, not a floodlight
    if (v.bloom) {
      v.bloom.threshold = 1.05 // only bulbs, screens and LEDs glow, not the sunlit floor
      v.bloom.strength = 0.28
      v.bloom.radius = 0.45
    }
    v.scene.add(h.group)
    const cam = v.camera as THREE.PerspectiveCamera
    const centre = new THREE.Vector3((h.bounds.minX + h.bounds.maxX) / 2, 0, (h.bounds.minZ + h.bounds.maxZ) / 2)
    v.sunAt(centre)

    const me = character(player.look) as CharacterRig
    v.scene.add(me)
    // soft key light that follows the player so they read clearly against the glossy room
    const keyLight = new THREE.PointLight(0xfff2e0, 4, 6, 2)
    v.scene.add(keyLight)
    const pos = new THREE.Vector3(h.spawn.x, 0, h.spawn.z)
    const vel = new THREE.Vector3()
    let facing = h.spawn.rotY
    let camDist = 16 // opens wide so you can see the whole flat, then eases in
    let camGoal = 12
    const camPos = new THREE.Vector3()
    const look = new THREE.Vector3()
    let ready = false
    let walked = 0
    let tutorialOpen = !localStorage.getItem(TUTORIAL_KEY)

    const blocked = (x: number, z: number) => !h.isFloor(x, z) || h.blockers.some((b) => x > b.x0 - R && x < b.x1 + R && z > b.z0 - R && z < b.z1 + R)
    const nav = navGrid(h.bounds, (x, z) => !blocked(x, z), 0.2)

    // ---------- glowing floor rings: where you stand to use the PC, bed, wardrobe and door ----------
    const ringGeo = new THREE.RingGeometry(0.42, 0.55, 40)
    ringGeo.rotateX(-Math.PI / 2)
    const rings = new Map<HouseSpot, THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>>()
    for (const s of h.spots) {
      const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.2, toneMapped: false, depthWrite: false }))
      m.position.set(s.stand.x, 0.03, s.stand.z)
      v.scene.add(m)
      rings.set(s.id, m)
    }
    // where a floor click is heading
    const target = new THREE.Mesh(
      new THREE.RingGeometry(0.16, 0.26, 28).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, toneMapped: false, depthWrite: false }),
    )
    v.scene.add(target)
    let targetAge = 9

    // ---------- click to move ----------
    let path: { x: number; z: number }[] = []
    let pending: Spot | null = null
    const goTo = (x: number, z: number, spot: Spot | null) => {
      const p = nav.find(pos.x, pos.z, x, z)
      if (!p) return false
      path = p
      pending = spot
      target.position.set(x, 0.035, z)
      targetAge = spot ? 9 : 0
      return true
    }
    walkToRef.current = (id) => {
      const s = h.spots.find((x) => x.id === id)
      if (!s) return
      if (Math.hypot(s.stand.x - pos.x, s.stand.z - pos.z) < NEAR) return actionsRef.current[id]()
      goTo(s.stand.x, s.stand.z, s)
    }

    const ray = new THREE.Raycaster()
    const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
    const ndc = new THREE.Vector2()
    const pick = (e: PointerEvent) => {
      const r = v.canvas.getBoundingClientRect()
      const sx = e.clientX - r.left
      const sy = e.clientY - r.top
      ndc.set((sx / r.width) * 2 - 1, -(sy / r.height) * 2 + 1)
      ray.setFromCamera(ndc, cam)
      const hit = new THREE.Vector3()
      const onFloor = ray.ray.intersectPlane(floor, hit) ? hit : null
      // furniture: the closest thing on screen within 70 px of the pointer, or its footprint on the floor
      let spot: Spot | null = null
      let best = 70
      const tmp = new THREE.Vector3()
      for (const s of h.spots) {
        tmp.set(s.focus.x, s.focus.y * 0.6, s.focus.z).project(cam)
        const d = Math.hypot(((tmp.x + 1) / 2) * r.width - sx, ((1 - tmp.y) / 2) * r.height - sy)
        if (d < best) (best = d), (spot = s)
      }
      if (!spot && onFloor) for (const s of h.spots) if (Math.hypot(s.focus.x - onFloor.x, s.focus.z - onFloor.z) < 1.1) spot = s
      return { spot, onFloor }
    }

    let hover: HouseSpot | null = null
    let downAt: { x: number; y: number } | null = null
    const frame = frameRef.current!
    const onUi = (e: Event) => !!(e.target as HTMLElement).closest('button, .panel, .coach')
    const pdown = (e: PointerEvent) => {
      if (!onUi(e)) downAt = { x: e.clientX, y: e.clientY }
    }
    const pup = (e: PointerEvent) => {
      if (!downAt) return
      const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y)
      downAt = null
      if (moved > CLICK_SLOP) return
      const { spot, onFloor } = pick(e)
      if (spot) walkToRef.current(spot.id)
      else if (onFloor) goTo(onFloor.x, onFloor.z, null)
    }
    const pmove = (e: PointerEvent) => {
      if (onUi(e)) return
      hover = pick(e).spot?.id ?? null
      frame.style.cursor = hover ? 'pointer' : 'default'
    }
    frame.addEventListener('pointerdown', pdown)
    frame.addEventListener('pointerup', pup)
    frame.addEventListener('pointermove', pmove)

    const nearest = () => {
      let best: Spot | null = null
      let bd = NEAR
      for (const s of h.spots) {
        const d = Math.hypot(s.stand.x - pos.x, s.stand.z - pos.z)
        if (d < bd) (bd = d), (best = s)
      }
      return best
    }

    const keys = new Set<string>()
    const down = (e: KeyboardEvent) => {
      if (typing(e)) return
      if (MOVE_CODES.includes(e.code) || e.code === 'Space') e.preventDefault()
      if (e.repeat) return
      keys.add(e.code)
      if (MOVE_CODES.includes(e.code)) (path = []), (pending = null)
      if (e.code === 'KeyE') {
        const s = nearest()
        if (s) actionsRef.current[s.id]()
      }
    }
    const up = (e: KeyboardEvent) => keys.delete(e.code)
    const blur = () => keys.clear()
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      camGoal = THREE.MathUtils.clamp(camGoal + Math.sign(e.deltaY) * 1.2, 8, 20)
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    frame.addEventListener('wheel', wheel, { passive: false })

    let lastFocus = ''
    const fwd = new THREE.Vector3(-Math.sin(CAM_YAW), 0, -Math.cos(CAM_YAW))
    const right = new THREE.Vector3(Math.cos(CAM_YAW), 0, -Math.sin(CAM_YAW))
    const stop = v.addUpdater((dt, t) => {
      h.update(dt, t)
      const { x: ix, y: iy } = axes(keys)
      const want = fwd.clone().multiplyScalar(iy).add(right.clone().multiplyScalar(ix))
      if (want.lengthSq() > 0) want.normalize().multiplyScalar(WALK)
      else if (path.length) {
        // follow the click path, slowing into the last point
        const wp = path[0]
        const dx = wp.x - pos.x
        const dz = wp.z - pos.z
        const d = Math.hypot(dx, dz)
        if (d < 0.12) path.shift()
        else want.set(dx / d, 0, dz / d).multiplyScalar(WALK * (path.length > 1 ? 1 : Math.min(1, d / 0.35 + 0.35)))
        if (!path.length && pending) {
          const s = pending
          pending = null
          vel.set(0, 0, 0)
          facing = Math.atan2(s.focus.x - pos.x, s.focus.z - pos.z)
          window.setTimeout(() => actionsRef.current[s.id](), 120)
        }
      }
      vel.lerp(want, 1 - Math.exp(-dt * 12))
      const px = pos.x
      const pz = pos.z
      const nx = pos.x + vel.x * dt
      if (!blocked(nx, pos.z)) pos.x = nx
      else vel.x = 0
      const nz = pos.z + vel.z * dt
      if (!blocked(pos.x, nz)) pos.z = nz
      else vel.z = 0
      walked += Math.hypot(pos.x - px, pos.z - pz)
      if (walked > 3 && tutorialOpen) {
        tutorialOpen = false
        localStorage.setItem(TUTORIAL_KEY, '1')
        setTutorial(false)
      }
      const sp = Math.hypot(vel.x, vel.z)
      if (sp > 0.3) facing = lerpAngle(facing, Math.atan2(vel.x, vel.z), 1 - Math.exp(-dt * 14))
      animateWalk(me, sp > 0.3, dt * (sp / WALK) * 0.9)
      me.position.set(pos.x, Math.abs(Math.sin(t * 2)) * (sp > 0.3 ? 0 : 0.015), pos.z)
      me.rotation.y = facing
      keyLight.position.set(pos.x + 0.8, 3.6, pos.z + 0.8)

      // camera follows the player fully, held inside the flat so it never shows the void;
      // it opens wide (establishing shot) and eases in after a second
      if (t > 1.2) camDist += (camGoal - camDist) * (1 - Math.exp(-dt * 1.6))
      const focus = new THREE.Vector3(
        THREE.MathUtils.clamp(pos.x, h.bounds.minX + 2.2, h.bounds.maxX - 2.2),
        1,
        THREE.MathUtils.clamp(pos.z, h.bounds.minZ + 2, h.bounds.maxZ - 2),
      )
      const desired = new THREE.Vector3(
        focus.x + Math.sin(CAM_YAW) * Math.cos(CAM_PITCH) * camDist,
        focus.y + Math.sin(CAM_PITCH) * camDist,
        focus.z + Math.cos(CAM_YAW) * Math.cos(CAM_PITCH) * camDist,
      )
      const k = ready ? 1 - Math.exp(-dt * 5) : 1
      camPos.lerp(desired, k)
      look.lerp(focus, k)
      ready = true
      cam.position.copy(camPos)
      cam.lookAt(look)

      // highlights: the spot you're next to glows and pulses; the one under the mouse brightens
      const s = nearest()
      for (const [id, m] of rings) {
        const on = s?.id === id
        const goal = on ? 0.75 + 0.25 * Math.sin(t * 5) : hover === id ? 0.6 : 0.18
        m.material.opacity += (goal - m.material.opacity) * Math.min(1, dt * 10)
        m.scale.setScalar(on ? 1 + 0.06 * Math.sin(t * 5) : 1)
      }
      targetAge += dt
      target.material.opacity = Math.max(0, 0.9 - targetAge * 1.4)
      target.scale.setScalar(0.7 + Math.min(0.5, targetAge))

      // one floating label, only for what you're next to or pointing at
      const shownSpot = s ?? (hover ? h.spots.find((x) => x.id === hover)! : null)
      const key = shownSpot ? `${shownSpot.id}:${s ? 1 : 0}` : ''
      if (key !== lastFocus) {
        lastFocus = key
        setFocusSpot(shownSpot ? { id: shownSpot.id, label: shownSpot.label, near: !!s } : null)
      }
      const el = tagRef.current
      if (el && shownSpot) {
        const r = v.canvas.getBoundingClientRect()
        const p = new THREE.Vector3(shownSpot.focus.x, shownSpot.focus.y, shownSpot.focus.z).project(cam)
        const x = THREE.MathUtils.clamp(((p.x + 1) / 2) * r.width, 70, r.width - 70)
        const y = THREE.MathUtils.clamp(((1 - p.y) / 2) * r.height, 44, r.height - 20)
        el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`
      }
    })

    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__room = { pos, keys, house: h, goTo } // test hook, dev only
    v.start(30)
    let live = true
    // (synchronous compile on a timer: compileAsync keeps polling and throws if the view closes first)
    window.setTimeout(() => {
      if (!live) return
      v.renderer.compile(v.scene, cam)
      v.render()
      setShown(true)
    }, 0)
    return () => {
      live = false
      stop()
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
      frame.removeEventListener('wheel', wheel)
      frame.removeEventListener('pointerdown', pdown)
      frame.removeEventListener('pointerup', pup)
      frame.removeEventListener('pointermove', pmove)
      v.scene.remove(h.group)
      v.dispose()
    }
  }, [built, JSON.stringify(player.look)]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="room">
      <div className="iso-frame hd-frame" ref={frameRef}>
        <canvas ref={canvasRef} className="iso-canvas hd" aria-label="Your home" role="img" />
        <div className={`veil${shown ? ' gone' : ''}`} role="status" aria-hidden={shown}>
          <b>Your place</b>
          <i />
          <span>Turning on the lights…</span>
        </div>
        <div ref={tagRef} className={`spot-label${focusSpot ? ' on' : ''}${focusSpot?.near ? ' near' : ''}`} aria-hidden>
          {focusSpot?.near ? <><kbd>E</kbd> {focusSpot.label}</> : focusSpot?.label}
        </div>
        {/* keyboard and screen-reader route to the same actions (walks you there first) */}
        <nav className="sr-only" aria-label="Things in your home">
          {(built?.spots ?? []).map((s) => (
            <button key={s.id} onClick={() => walkToRef.current(s.id)}>{s.label}</button>
          ))}
        </nav>
        {tutorial && shown && (
          <div className="coach" role="status">
            <span className="keys"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></span>
            <span>to walk, or <b>click the floor</b>. Click the PC, bed or wardrobe to use them.</span>
          </div>
        )}
        {note && <p className="room-toast" role="status">{note}</p>}
        {wardrobe && (
          <div className="panel wardrobe">
            <h3>Wardrobe</h3>
            <div className="chips">
              {player.outfits.map((id) => {
                const o = OUTFITS.find((x) => x.id === id)!
                return (
                  <button key={id} className="chip" aria-pressed={player.look.outfit === id} onClick={() => dispatch({ type: 'patch', patch: { look: { ...player.look, outfit: id } } })}>
                    <i className="dot" style={{ background: o.top }} />{o.name}
                  </button>
                )
              })}
            </div>
            <div className="chips">
              <button className="chip" aria-pressed={player.look.hat === 'none'} onClick={() => dispatch({ type: 'patch', patch: { look: { ...player.look, hat: 'none' } } })}>No hat</button>
              {player.hats.map((id) => (
                <button key={id} className="chip" aria-pressed={player.look.hat === id} onClick={() => dispatch({ type: 'patch', patch: { look: { ...player.look, hat: id } } })}>
                  {HATS.find((x) => x.id === id)!.name}
                </button>
              ))}
            </div>
            <button className="btn small" onClick={() => setWardrobe(false)}>Close</button>
          </div>
        )}
      </div>
    </div>
  )
}

function lerpAngle(a: number, b: number, t: number) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI
  if (d < -Math.PI) d += Math.PI * 2
  return a + d * t
}
