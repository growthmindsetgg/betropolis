import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { IsoView } from '../iso/engine'
import { buildHouse } from '../iso/house'
import type { HouseSpot, HouseWorld } from '../iso/houseTypes'
import { animateWalk, character, CharacterRig } from '../iso/models'
import { ALLOWANCE, Dispatch, HATS, OUTFITS, Player, rewardFor } from '../game/state'

// The house is expensive to build; make it once and reuse it between visits.
let house: HouseWorld | null = null
const getHouse = () => (house ??= buildHouse())

const CAM_YAW = Math.PI / 4 // camera sits on the +x/+z side looking toward -x/-z
const CAM_PITCH = 0.9
const WALK = 4.2

export function Room({ player, dispatch, openPC, goOutside }: { player: Player; dispatch: Dispatch; openPC: () => void; goOutside: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const tagRefs = useRef<Partial<Record<HouseSpot, HTMLButtonElement | null>>>({})
  const [note, setNote] = useState('Walk with WASD. Press E next to the PC to open the markets, or use the front door to go outside.')
  const [near, setNear] = useState<{ id: HouseSpot; label: string } | null>(null)
  const [wardrobe, setWardrobe] = useState(false)
  const actionsRef = useRef<Record<HouseSpot, () => void>>({} as any)
  const today = new Date().toDateString()
  // build the apartment after the loading veil has painted
  const [built, setBuilt] = useState<HouseWorld | null>(house)
  const [shown, setShown] = useState(false)
  useEffect(() => {
    if (built) return
    const id = window.setTimeout(() => setBuilt(getHouse()), 50)
    return () => clearTimeout(id)
  }, [built])

  const sleep = () => {
    if (player.lastAllowance === today) return setNote('You already slept today. Come back tomorrow for your next allowance.')
    const amt = rewardFor(player, ALLOWANCE)
    dispatch({ type: 'patch', patch: { lastAllowance: today, cash: player.cash + amt } })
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
    let camDist = 12
    const camPos = new THREE.Vector3()
    const look = new THREE.Vector3()
    let ready = false

    const blocked = (x: number, z: number) => !h.isFloor(x, z) || h.blockers.some((b) => x > b.x0 - 0.35 && x < b.x1 + 0.35 && z > b.z0 - 0.35 && z < b.z1 + 0.35)
    const nearest = () => {
      let best: HouseWorld['spots'][number] | null = null
      let bd = 1.5
      for (const s of h.spots) {
        const d = Math.hypot(s.stand.x - pos.x, s.stand.z - pos.z)
        if (d < bd) (bd = d), (best = s)
      }
      return best
    }

    const keys = new Set<string>()
    const down = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return
      const k = e.key.toLowerCase()
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' ', 'w', 'a', 's', 'd'].includes(k)) e.preventDefault()
      if (e.repeat) return
      keys.add(k)
      if (k === 'e') {
        const s = nearest()
        if (s) actionsRef.current[s.id]()
      }
    }
    const up = (e: KeyboardEvent) => keys.delete(e.key.toLowerCase())
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      camDist = THREE.MathUtils.clamp(camDist + Math.sign(e.deltaY) * 1.2, 9, 24)
    }
    const frame = frameRef.current!
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    frame.addEventListener('wheel', wheel, { passive: false })

    let lastNear = ''
    const fwd = new THREE.Vector3(-Math.sin(CAM_YAW), 0, -Math.cos(CAM_YAW))
    const right = new THREE.Vector3(Math.cos(CAM_YAW), 0, -Math.sin(CAM_YAW))
    const stop = v.addUpdater((dt, t) => {
      h.update(dt, t)
      const ix = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0)
      const iy = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0)
      const want = fwd.clone().multiplyScalar(iy).add(right.clone().multiplyScalar(ix))
      if (want.lengthSq() > 0) want.normalize().multiplyScalar(WALK)
      vel.lerp(want, 1 - Math.exp(-dt * 12))
      const nx = pos.x + vel.x * dt
      if (!blocked(nx, pos.z)) pos.x = nx
      else vel.x = 0
      const nz = pos.z + vel.z * dt
      if (!blocked(pos.x, nz)) pos.z = nz
      else vel.z = 0
      const sp = Math.hypot(vel.x, vel.z)
      if (sp > 0.3) facing = lerpAngle(facing, Math.atan2(vel.x, vel.z), 1 - Math.exp(-dt * 14))
      animateWalk(me, sp > 0.3, dt * (sp / WALK) * 0.9)
      me.position.set(pos.x, Math.abs(Math.sin(t * 2)) * (sp > 0.3 ? 0 : 0.015), pos.z)
      me.rotation.y = facing
      keyLight.position.set(pos.x + 0.8, 3.6, pos.z + 0.8)

      // smooth follow camera, held inside the house so the framing stays tidy
      const fx = THREE.MathUtils.clamp(pos.x, h.bounds.minX + 2, h.bounds.maxX - 2)
      const fz = THREE.MathUtils.clamp(pos.z, h.bounds.minZ + 2, h.bounds.maxZ - 2)
      const focus = new THREE.Vector3(THREE.MathUtils.lerp(centre.x, fx, 0.65), 1, THREE.MathUtils.lerp(centre.z, fz, 0.65))
      const desired = new THREE.Vector3(
        focus.x + Math.sin(CAM_YAW) * Math.cos(CAM_PITCH) * camDist,
        focus.y + Math.sin(CAM_PITCH) * camDist,
        focus.z + Math.cos(CAM_YAW) * Math.cos(CAM_PITCH) * camDist,
      )
      const k = ready ? 1 - Math.exp(-dt * 4) : 1
      camPos.lerp(desired, k)
      look.lerp(focus, k)
      ready = true
      cam.position.copy(camPos)
      cam.lookAt(look)

      const s = nearest()
      const key = s ? s.id : ''
      if (key !== lastNear) {
        lastNear = key
        setNear(s ? { id: s.id, label: s.label } : null)
      }
      // floating tags over interactive things
      const r = v.canvas.getBoundingClientRect()
      const tmp = new THREE.Vector3()
      for (const sp2 of h.spots) {
        const el = tagRefs.current[sp2.id]
        if (!el) continue
        tmp.set(sp2.focus.x, sp2.focus.y, sp2.focus.z).project(cam)
        el.style.transform = `translate(${((tmp.x + 1) / 2) * r.width}px, ${((1 - tmp.y) / 2) * r.height}px) translate(-50%, -100%)`
        el.classList.toggle('active', sp2.id === key)
      }
    })

    if (import.meta.env.DEV) (window as any).__room = { pos, keys, house: h } // test hook, dev only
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
      frame.removeEventListener('wheel', wheel)
      v.scene.remove(h.group)
      v.dispose()
    }
  }, [built, JSON.stringify(player.look)]) // eslint-disable-line react-hooks/exhaustive-deps

  const spots = built?.spots ?? []

  return (
    <div className="room">
      <div className="iso-frame hd-frame" ref={frameRef}>
        <canvas ref={canvasRef} className="iso-canvas hd" aria-label="Your home" role="img" />
        <div className={`veil${shown ? ' gone' : ''}`} role="status" aria-hidden={shown}>
          <b>Your place</b>
          <i />
          <span>Turning on the lights…</span>
        </div>
        {spots.map((s) => (
          <button key={s.id} ref={(el) => (tagRefs.current[s.id] = el)} className="spot-tag" onClick={() => actionsRef.current[s.id]()} aria-label={`${s.label}`}>
            {s.label}
          </button>
        ))}
        {near && (
          <p className="prompt" role="status">
            Press <kbd>E</kbd> to {near.label[0].toLowerCase() + near.label.slice(1)}
          </p>
        )}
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
      <p className="room-note" role="status">{note}</p>
    </div>
  )
}

function lerpAngle(a: number, b: number, t: number) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI
  if (d < -Math.PI) d += Math.PI * 2
  return a + d * t
}
