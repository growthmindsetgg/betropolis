import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { CARS, Player } from '../game/state'
import type { CityWorld, Lot, OBB, Place } from '../iso/cityTypes'
import { buildCityWorld } from '../iso/cityWorld'
import { bakedCar, carHalf, type CarSeat } from '../iso/props'
import { carsReady, driveCar } from '../iso/carGLB'
import { boxBox, circleBox, circleCircle, WallGrid, type Push } from '../iso/collide'
import { IsoView } from '../iso/engine'
import { hdify } from '../iso/hdify'
import { cityDaylight } from '../iso/sky'
import { animateWalk, character, CharacterRig, setSeated } from '../iso/models'
import { attachHuman, driveHuman } from '../iso/glbCharacter'
import { navGrid } from '../iso/nav'
import { axes, CLICK_SLOP, MOVE_CODES, typing } from '../game/input'

export type { Place } from '../iso/cityTypes'

// Where to put the player when they come back out of a building (kept across screen changes).
let returnTo: { x: number; z: number; rotY: number } | null = null

interface Vehicle { carId: string; mesh: THREE.Group; speed: number; maxSpeed: number; hw: number; hl: number }
const boxOf = (c: Vehicle, x = c.mesh.position.x, z = c.mesh.position.z): OBB => ({ x, z, rot: c.mesh.rotation.y, hw: c.hw, hl: c.hl })
const BODY_R = 0.4 // the player's collision circle on foot
const DOWN_TIME = 1.5 // knocked over by a car: seconds until back on your feet
const GRACE = 1 // after getting up, cars can't knock you over again for this long

const HORIZON = 0xcfe9f5
const NIGHT_KEY = 'betropolis.cityNight'
const SUN_DIR = new THREE.Vector3(-30, 60, 18) // matches IsoView.sunAt
const WALK = 6
const SPRINT = 11
const GRAVITY = 24

export function City({ player, centreUnlocked, enter, active = true }: { player: Player; centreUnlocked: boolean; enter: (p: Place) => void; active?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const mapRef = useRef<HTMLCanvasElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const doorLabelRef = useRef<HTMLDivElement>(null)
  const [doorLabel, setDoorLabel] = useState<{ text: string; near: boolean; locked: boolean } | null>(null)
  const [wipe, setWipe] = useState<{ x: number; y: number; color: string } | null>(null)
  // while a shop panel is open the city keeps its last frame (blurred) and ignores input
  const activeRef = useRef(active)
  activeRef.current = active
  const viewRef = useRef<IsoView | null>(null)
  // freeze the city while a place's panel covers it; the last frame stays, blurred, behind the panel
  useEffect(() => {
    if (viewRef.current) viewRef.current.paused = !active
  }, [active])
  const [hint, setHint] = useState<{ text: string; key?: string } | null>(null)
  const [speed, setSpeed] = useState<number | null>(null)
  // day / night: the toggle sets a target, the loop eases the lighting toward it over ~2.5 s
  const [night, setNight] = useState(() => localStorage.getItem(NIGHT_KEY) === '1')
  const nightRef = useRef(night)
  nightRef.current = night
  const toggleNight = () =>
    setNight((n) => {
      localStorage.setItem(NIGHT_KEY, n ? '0' : '1')
      return !n
    })
  const toggleNightRef = useRef(toggleNight)
  toggleNightRef.current = toggleNight
  const enterRef = useRef(enter)
  enterRef.current = enter
  // the island is built after the loading veil has painted, so the click that opened the city stays responsive
  const [built, setBuilt] = useState<CityWorld | null>(() => worlds.get(centreUnlocked) ?? null)
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const cached = worlds.get(centreUnlocked)
    if (cached) return setBuilt(cached)
    setBuilt(null)
    // wait for the web fonts too: shop signs are painted into textures with them
    let id = 0
    let live = true
    Promise.race([Promise.all([document.fonts.ready, carsReady()]), new Promise((r) => setTimeout(r, 1500))]).then(() => {
      if (live) id = window.setTimeout(() => setBuilt(worldFor(centreUnlocked)), 50)
    })
    return () => {
      live = false
      clearTimeout(id)
    }
  }, [centreUnlocked])

  useEffect(() => {
    if (!built) return
    const world: CityWorld = built
    const v = new IsoView(canvasRef.current!, { hd: true, perspective: 55, background: HORIZON, shadowSize: 40 })
    viewRef.current = v
    v.paused = !activeRef.current
    // sky dome, reflections, sun, fog, exposure and bloom for day and night (bloom: lamps, neon and lit windows glow; sunlit walls don't)
    const daylight = cityDaylight(v, SUN_DIR)
    let nightLevel = nightRef.current ? 1 : 0
    daylight.set(nightLevel)
    world.setNight?.(nightLevel)

    hdify(world.group, v.renderer)
    v.scene.add(world.group)
    const cam = v.camera as THREE.PerspectiveCamera

    // ---------- collision helpers ----------
    // static only (the nav grid caches it); moving bodies are checked separately through world.sim
    const wallGrid = new WallGrid(world.blockers)
    const blocked = (x: number, z: number, r: number) => !world.isLand(x, z) || wallGrid.hit(x, z, r)
    const sim = world.sim
    if (sim) sim.knock = null
    /** Is a person-sized circle here overlapping a moving car, a pedestrian or a parked car? */
    const crowded = (x: number, z: number, r: number) => {
      let hit = false
      sim?.near(x, z, r + 1, (s) => {
        if (!hit) hit = s.kind === 'person' ? !!circleCircle(x, z, r, s.x, s.z, s.r) : !!circleBox(x, z, r, s.box)
      })
      return hit || vehicles.some((c) => c !== driving && !!circleBox(x, z, r, boxOf(c)))
    }
    // camera shake (trauma, squared for the offset) and knockdown state
    const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches
    let trauma = 0
    let downT = 0 // seconds since knocked over (0 = on your feet)
    let grace = 0
    let stall = 0 // seconds the click-to-walk path made no progress
    const stats = { bumps: 0, knockdowns: 0 }

    // camera collision only cares about big footprints (buildings), not poles and palms
    const walls = world.blockers.filter((b) => (b.x1 - b.x0) * (b.z1 - b.z0) > 6)
    const camHit = (x: number, z: number) => walls.some((b) => x > b.x0 - 0.4 && x < b.x1 + 0.4 && z > b.z0 - 0.4 && z < b.z1 + 0.4)

    // ---------- doors: a glowing frame, a welcome mat, and an invisible box to click ----------
    const SHOP_COLOUR: Record<Place, number> = { home: 0xff6b57, clothing: 0xe85d9a, dealership: 0x3e7bfa, bar: 0xff9f43, centre: 0xffd166, leaderboard: 0x2fbf71, burger: 0xffc21a, mart: 0x2f8f5b, arena: 0x9945ff, exchange: 0x14f195 }
    interface Door { lot: Lot; group: THREE.Group; glow: THREE.MeshBasicMaterial; mat: THREE.MeshBasicMaterial; hit: THREE.Mesh; level: number; locked: boolean }
    const doors: Door[] = world.lots.map((lot) => {
      const e = lot.entrance
      const locked = lot.id === 'centre' && !centreUnlocked
      const g = new THREE.Group()
      g.position.set(e.x, 0.1, e.z)
      g.rotation.y = e.rotY
      const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(locked ? 0xff4d4d : 0xffd166), transparent: true, opacity: 0, toneMapped: false, depthWrite: false })
      const t = 0.12
      const fz = 0.3 // just in front of the door slab and its trim, so the frame never sinks into the wall
      const post = new THREE.BoxGeometry(t, e.h, t)
      const l = new THREE.Mesh(post, glow)
      l.position.set(-e.w / 2 - t / 2, e.h / 2, fz)
      const r = l.clone()
      r.position.x = e.w / 2 + t / 2
      const top = new THREE.Mesh(new THREE.BoxGeometry(e.w + t * 2, t, t), glow)
      top.position.set(0, e.h + t / 2, fz)
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(SHOP_COLOUR[lot.id]).multiplyScalar(1.6), transparent: true, opacity: 0, toneMapped: false, depthWrite: false })
      const rug = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(e.w + 0.6, 6), 1.3).rotateX(-Math.PI / 2), mat)
      rug.position.set(0, 0.03, 0.9)
      const hit = new THREE.Mesh(new THREE.BoxGeometry(Math.max(e.w + 1, 2.4), e.h + 1, 2.4), new THREE.MeshBasicMaterial({ visible: false }))
      hit.position.set(0, (e.h + 1) / 2, 0.6)
      hit.userData.lot = lot
      g.add(l, r, top, rug, hit)
      v.scene.add(g)
      return { lot, group: g, glow, mat, hit, level: 0, locked }
    })
    const hits = doors.map((d) => d.hit)

    // ---------- vehicles the player can drive ----------
    const vehicles: Vehicle[] = []
    const addVehicle = (carId: string, x: number, z: number, rotY: number) => {
      const mesh = bakedCar(carId)
      mesh.position.set(x, 0.04, z)
      mesh.rotation.y = rotY
      hdify(mesh, v.renderer)
      v.scene.add(mesh)
      const spec = CARS.find((c) => c.id === carId)
      const maxSpeed = spec?.kind === 'super' ? 46 : spec?.kind === 'coupe' ? 38 : spec?.kind === 'suv' ? 30 : 26
      vehicles.push({ carId, mesh, speed: 0, maxSpeed, ...carHalf(carId) })
    }
    if (player.car) addVehicle(player.car, world.homeParking.x, world.homeParking.z, world.homeParking.rotY)
    world.parked.forEach((p) => addVehicle(p.carId, p.x, p.z, p.rotY))

    // ---------- player ----------
    const me = character(player.look) as CharacterRig
    me.rotation.order = 'YXZ' // heading first, then the fall-over tilt
    hdify(me, v.renderer)
    v.scene.add(me)
    attachHuman(me, player.look) // the animated CC0 human replaces the procedural meshes once loaded
    const start = returnTo ?? world.spawn // last door used (home's door once you come out of your room)
    const pos = new THREE.Vector3(start.x, 0, start.z)
    const vel = new THREE.Vector3()
    let velY = 0
    let facing = start.rotY
    let driving: Vehicle | null = null
    // click-to-walk toward a door
    const nav = navGrid({ minX: world.size.minX - 6, maxX: world.size.maxX + 6, minZ: world.size.minZ - 6, maxZ: world.size.maxZ + 6 }, (x, z) => !blocked(x, z, 0.45), 0.6)
    let path: { x: number; z: number }[] = []
    let pendingDoor: Door | null = null
    let entering = false
    let hoverDoor: Door | null = null

    // ---------- camera rig (GTA-style chase cam, mouse to orbit, wheel to zoom) ----------
    let camYaw = facing + Math.PI
    let camPitch = 0.32
    let camDist = 9
    let dragging = false
    let lastDrag = 0
    const camPos = new THREE.Vector3()
    const lookAt = new THREE.Vector3()
    let camReady = false

    // start with the camera on whichever side has a clear view (not inside the house behind us)
    {
      const free = (yaw: number) => {
        for (let d = 0.8; d <= camDist; d += 0.4) if (camHit(pos.x + Math.sin(yaw) * Math.cos(camPitch) * d, pos.z + Math.cos(yaw) * Math.cos(camPitch) * d)) return false
        return true
      }
      const options = [facing + Math.PI, facing + Math.PI * 0.75, facing + Math.PI * 1.25, facing + Math.PI / 2, facing - Math.PI / 2, facing]
      camYaw = options.find(free) ?? camYaw
    }

    const keys = new Set<string>()
    const down = (e: KeyboardEvent) => {
      if (typing(e) || !activeRef.current || entering) return
      if (MOVE_CODES.includes(e.code) || e.code === 'Space' || e.code.startsWith('Shift')) e.preventDefault()
      if (e.repeat) return
      keys.add(e.code)
      if (MOVE_CODES.includes(e.code)) (path = []), (pendingDoor = null)
      if (e.code === 'KeyN') toggleNightRef.current()
      if (downT) return // flat on your back: no car, doors or jumping until you're up
      if (e.code === 'KeyF') toggleCar()
      if (e.code === 'KeyE' && !driving) {
        const d = nearDoor()
        if (d) enterDoor(d)
      }
      if (e.code === 'Space' && !driving && pos.y <= 0.001) velY = 8
    }
    const up = (e: KeyboardEvent) => keys.delete(e.code)
    const blur = () => keys.clear()
    const frame = frameRef.current!
    const ray = new THREE.Raycaster()
    const ndc = new THREE.Vector2()
    const doorAt = (e: PointerEvent): Door | null => {
      const r = v.canvas.getBoundingClientRect()
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
      ray.setFromCamera(ndc, cam)
      const hit = ray.intersectObjects(hits, false)[0]
      return hit ? doors.find((d) => d.hit === hit.object) ?? null : null
    }
    let downAt: { x: number; y: number } | null = null
    const pdown = (e: PointerEvent) => {
      if ((e.target as HTMLElement).closest('button') || !activeRef.current) return
      dragging = true
      downAt = { x: e.clientX, y: e.clientY }
      frame.setPointerCapture(e.pointerId)
    }
    const pmove = (e: PointerEvent) => {
      if (!activeRef.current) return
      if (!dragging) {
        hoverDoor = driving ? null : doorAt(e)
        frame.style.cursor = hoverDoor ? 'pointer' : ''
        return
      }
      camYaw -= e.movementX * 0.006
      camPitch = THREE.MathUtils.clamp(camPitch + e.movementY * 0.004, 0.08, 1.1)
      lastDrag = performance.now()
    }
    const pup = (e: PointerEvent) => {
      dragging = false
      const click = downAt && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) <= CLICK_SLOP
      downAt = null
      if (!click || driving || entering || downT || !activeRef.current) return
      lastDrag = 0
      const d = doorAt(e)
      if (!d) return
      if (Math.hypot(d.lot.door.x - pos.x, d.lot.door.z - pos.z) < 3) return enterDoor(d)
      const p = nav.find(pos.x, pos.z, d.lot.door.x, d.lot.door.z)
      if (p) (path = p), (pendingDoor = d)
    }

    // walk through the door: the frame flares, the screen wipes closed in the shop's colour, then the place opens
    function enterDoor(d: Door) {
      if (entering) return
      path = []
      pendingDoor = null
      const lot = d.lot
      const out = lot.entrance.rotY
      returnTo = { x: lot.door.x, z: lot.door.z, rotY: out }
      entering = true
      d.level = 2
      facing = out + Math.PI
      const r = v.canvas.getBoundingClientRect()
      const p = new THREE.Vector3(lot.entrance.x, 1.4, lot.entrance.z).project(cam)
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
      setWipe({ x: ((p.x + 1) / 2) * r.width, y: ((1 - p.y) / 2) * r.height, color: '#' + new THREE.Color(SHOP_COLOUR[lot.id]).getHexString() })
      window.setTimeout(() => {
        entering = false
        keys.clear()
        // you come back out on the mat, facing the street
        pos.set(lot.door.x, 0, lot.door.z)
        facing = out
        camYaw = out + Math.PI
        enterRef.current(lot.id)
        window.setTimeout(() => setWipe(null), 60)
      }, reduce ? 150 : 520)
    }
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      camDist = THREE.MathUtils.clamp(camDist + Math.sign(e.deltaY) * 1.2, 5, 22)
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    frame.addEventListener('pointerdown', pdown)
    frame.addEventListener('pointermove', pmove)
    frame.addEventListener('pointerup', pup)
    frame.addEventListener('wheel', wheel, { passive: false })

    function nearDoor(): Door | null {
      let best: Door | null = null
      let bd = 3
      for (const d of doors) {
        const dist = Math.hypot(d.lot.door.x - pos.x, d.lot.door.z - pos.z)
        if (dist < bd) (bd = dist), (best = d)
      }
      return best
    }
    function nearCar(): Vehicle | null {
      let best: Vehicle | null = null
      let bd = 4.5
      for (const c of vehicles) {
        const d = Math.hypot(c.mesh.position.x - pos.x, c.mesh.position.z - pos.z)
        if (d < bd) (bd = d), (best = c)
      }
      return best
    }
    function toggleCar() {
      if (driving) {
        // step out on the driver's side, or wherever is free
        const m = driving.mesh
        const sides = [1, -1, 0].map((s) => {
          const a = m.rotation.y + (s === 0 ? Math.PI : (s * Math.PI) / 2)
          const r = s === 0 ? 3.8 : 2.4
          return new THREE.Vector3(m.position.x + Math.sin(a) * r, 0, m.position.z + Math.cos(a) * r)
        })
        const spot = sides.find((p) => !blocked(p.x, p.z, 0.3) && !crowded(p.x, p.z, BODY_R))
        if (!spot) return
        pos.copy(spot)
        driving.speed = 0
        driveCar(m, 0, 0.016, { brake: false }) // brake lights off once parked
        driving = null
        v.scene.add(me) // takes the driver out of the car's group
        setSeated(me, false)
        me.scale.setScalar(1)
        me.rotation.set(0, 0, 0)
        facing = m.rotation.y
        setSpeed(null)
      } else {
        const c = nearCar()
        if (!c) return
        driving = c
        seatDriver(c.mesh)
        camYaw = c.mesh.rotation.y + Math.PI
      }
    }

    // Sit the player behind the wheel: the hip pivot goes on the seat, scaled so the head clears the roof.
    function seatDriver(car: THREE.Group) {
      const seat = car.userData.seat as CarSeat
      setSeated(me, true)
      me.scale.setScalar(1)
      me.position.set(0, 0, 0)
      me.rotation.set(0, 0, 0)
      me.updateMatrixWorld(true)
      const hipY = (me.userData.legL as THREE.Object3D).position.y
      const top = new THREE.Box3().setFromObject(me).max.y
      const s = THREE.MathUtils.clamp((seat.roof - 0.04 - seat.hipY) / Math.max(0.1, top - hipY), 0.55, 0.95)
      me.scale.setScalar(s)
      me.position.set(seat.x, seat.hipY - hipY * s, seat.z)
      car.add(me)
    }

    // ---------- minimap (static land + roads, drawn rotated each frame) ----------
    const S = world.size
    const mapScale = 2 // map px per world unit
    const base = document.createElement('canvas')
    base.width = Math.ceil((S.maxX - S.minX + 40) * mapScale)
    base.height = Math.ceil((S.maxZ - S.minZ + 40) * mapScale)
    const bctx = base.getContext('2d')!
    const toMap = (x: number, z: number) => [(x - S.minX + 20) * mapScale, (z - S.minZ + 20) * mapScale] as const
    bctx.fillStyle = '#1f7fa0'
    bctx.fillRect(0, 0, base.width, base.height)
    for (let x = S.minX - 20; x < S.maxX + 20; x += 1.5)
      for (let z = S.minZ - 20; z < S.maxZ + 20; z += 1.5) {
        const fill = world.isLand(x, z) ? '#7cc47a' : world.isHill?.(x, z) ? '#3f8f4a' : ''
        if (!fill) continue
        const [mx, mz] = toMap(x, z)
        bctx.fillStyle = fill
        bctx.fillRect(mx, mz, 1.5 * mapScale + 0.5, 1.5 * mapScale + 0.5)
      }
    bctx.strokeStyle = '#e8e4da'
    bctx.lineWidth = 3 * mapScale
    bctx.lineCap = 'round'
    for (const r of world.roads) {
      bctx.beginPath()
      r.forEach(([x, z], i) => {
        const [mx, mz] = toMap(x, z)
        i ? bctx.lineTo(mx, mz) : bctx.moveTo(mx, mz)
      })
      bctx.stroke()
    }
    for (const b of world.blockers) {
      const w = b.x1 - b.x0
      const d = b.z1 - b.z0
      if (w * d < 6) continue
      const [mx, mz] = toMap(b.x0, b.z0)
      bctx.fillStyle = '#5b5a78'
      bctx.fillRect(mx, mz, w * mapScale, d * mapScale)
    }
    const lotColour: Record<Place, string> = { home: '#ff6b57', clothing: '#b5338a', dealership: '#2d6cdf', bar: '#ff9f43', centre: '#ffd166', leaderboard: '#2f8f5b', burger: '#ffc21a', mart: '#7cc47a', arena: '#9945ff', exchange: '#14f195' }
    const mctx = mapRef.current!.getContext('2d')!
    const drawMap = () => {
      const c = mapRef.current!
      const W = c.width
      mctx.save()
      mctx.fillStyle = '#1f7fa0'
      mctx.fillRect(0, 0, W, W)
      mctx.translate(W / 2, W / 2)
      mctx.rotate(camYaw) // map turns with the camera so 'up' is where you're looking
      const [px, pz] = toMap(pos.x, pos.z)
      mctx.drawImage(base, -px, -pz)
      for (const l of world.lots) {
        const [lx, lz] = toMap(l.door.x, l.door.z)
        mctx.fillStyle = lotColour[l.id]
        mctx.strokeStyle = '#1d1b3a'
        mctx.lineWidth = 2
        mctx.beginPath()
        mctx.arc(lx - px, lz - pz, 5, 0, Math.PI * 2)
        mctx.fill()
        mctx.stroke()
      }
      // player arrow at the centre, pointing where the player (or car) faces
      const heading = driving ? driving.mesh.rotation.y : facing
      mctx.rotate(Math.PI - heading)
      mctx.fillStyle = '#ffffff'
      mctx.strokeStyle = '#1d1b3a'
      mctx.lineWidth = 2
      mctx.beginPath()
      mctx.moveTo(0, -8)
      mctx.lineTo(6, 6)
      mctx.lineTo(0, 3)
      mctx.lineTo(-6, 6)
      mctx.closePath()
      mctx.fill()
      mctx.stroke()
      mctx.restore()
    }

    // ---------- main loop ----------
    let lastHint = ''
    let lastLabel = ''
    let lastSpeed = -1
    const stop = v.addUpdater((dt, t) => {
      // tell the traffic where the player and the standing cars are, then let it move
      if (sim) {
        const P = sim.player
        P.x = pos.x
        P.z = pos.z
        P.r = BODY_R
        P.onFoot = !driving
        P.down = downT > 0 || grace > 0
        P.car = driving ? { ...boxOf(driving), speed: driving.speed } : null
        sim.parked = vehicles.filter((c) => c !== driving).map((c) => boxOf(c))
      }
      world.update(dt, t)
      // a traffic car couldn't stop: thrown back, flat on your back for a moment, then up again
      if (sim?.knock) {
        const k = sim.knock
        sim.knock = null
        if (!driving && !downT && grace <= 0) {
          downT = 1e-4
          stats.knockdowns++
          vel.set(k.dx, 0, k.dz).multiplyScalar(Math.min(10, 3 + k.speed * 0.7))
          velY = 4.5
          facing = Math.atan2(-k.dx, -k.dz) // facing the car, so the fall is backwards
          path = []
          pendingDoor = null
          trauma = Math.max(trauma, 0.65)
          sim.shout(pos.x, 2.7, pos.z, 'Oof!')
        }
      }
      if (downT) {
        downT += dt
        if (downT >= DOWN_TIME) (downT = 0), (grace = GRACE)
      } else grace = Math.max(0, grace - dt)
      trauma = Math.max(0, trauma - dt * 1.6)
      const goal = nightRef.current ? 1 : 0
      if (nightLevel !== goal) {
        nightLevel = goal > nightLevel ? Math.min(goal, nightLevel + dt / 2.5) : Math.max(goal, nightLevel - dt / 2.5)
        world.setNight?.(daylight.set(nightLevel))
      }
      const { x: ix, y: iy } = activeRef.current && !entering && !downT ? axes(keys) : { x: 0, y: 0 }
      const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight')

      if (driving) {
        const c = driving
        const m = c.mesh
        const throttle = iy
        if (throttle > 0) c.speed += (c.speed < 0 ? 40 : 16) * dt
        else if (throttle < 0) c.speed -= (c.speed > 0 ? 34 : 10) * dt
        else c.speed -= Math.sign(c.speed) * Math.min(Math.abs(c.speed), 6 * dt)
        if (keys.has('Space')) c.speed -= Math.sign(c.speed) * Math.min(Math.abs(c.speed), 40 * dt)
        c.speed = THREE.MathUtils.clamp(c.speed, -10, c.maxSpeed)
        const grip = Math.min(1, Math.abs(c.speed) / 5)
        m.rotation.y -= ix * 1.9 * grip * dt * Math.sign(c.speed || 1)
        const fx = Math.sin(m.rotation.y)
        const fz = Math.cos(m.rotation.y)
        const nx = m.position.x + fx * c.speed * dt
        const nz = m.position.z + fz * c.speed * dt
        // probe the nose (or tail when reversing) as well as the centre
        const probe = c.speed >= 0 ? 2.1 : -2.1
        const wall = blocked(nx, nz, 1) || blocked(nx + fx * probe, nz + fz * probe, 0.45)
        // other cars (traffic and parked) as boxes: blocked if the move overlaps one and gets closer to it
        const cur = boxOf(c)
        const next = boxOf(c, nx, nz)
        const closer = (o: OBB) => boxBox(next, o) && Math.hypot(nx - o.x, nz - o.z) < Math.hypot(cur.x - o.x, cur.z - o.z) + 1e-4
        let carHit = vehicles.some((o) => o !== c && closer(boxOf(o)))
        let person = false // a pedestrian who couldn't get out of the way: just stop, never run them over
        sim?.near(nx, nz, c.hl + 1, (s) => {
          if (s.kind === 'car') carHit ||= closer(s.box)
          else person ||= !!circleBox(s.x, s.z, s.r, next) && Math.hypot(nx - s.x, nz - s.z) < Math.hypot(cur.x - s.x, cur.z - s.z)
        })
        if (wall || carHit) {
          // bump: bounce back a little, shake the camera in proportion to the speed
          if (Math.abs(c.speed) > 2) {
            trauma = Math.min(1, trauma + Math.min(0.8, Math.abs(c.speed) / 22))
            stats.bumps++
          }
          c.speed *= -0.25
        } else if (person) c.speed = 0
        else m.position.set(nx, 0.04, nz)
        // wheels spin and steer, body rolls and pitches, brake lights on when braking or pushing against the motion
        driveCar(m, c.speed, dt, { steer: -ix, brake: keys.has('Space') || (throttle !== 0 && Math.abs(c.speed) > 0.5 && Math.sign(throttle) !== Math.sign(c.speed)) })
        pos.set(m.position.x, 0, m.position.z)
        facing = m.rotation.y
        if (!dragging && performance.now() - lastDrag > 1200) camYaw = lerpAngle(camYaw, m.rotation.y + (c.speed < -1 ? 0 : Math.PI), 1 - Math.exp(-dt * 4))
        const kmh = Math.round(Math.abs(c.speed) * 3.6)
        if (kmh !== lastSpeed) {
          lastSpeed = kmh
          setSpeed(kmh)
        }
      } else {
        const fwd = new THREE.Vector3(-Math.sin(camYaw), 0, -Math.cos(camYaw))
        const right = new THREE.Vector3(Math.cos(camYaw), 0, -Math.sin(camYaw))
        const want = fwd.multiplyScalar(iy).add(right.multiplyScalar(ix))
        let moving = want.lengthSq() > 0
        if (moving) want.normalize().multiplyScalar(sprint ? SPRINT : WALK)
        else if (path.length && !entering) {
          // jog along the click path to the door
          const wp = path[0]
          const dx = wp.x - pos.x
          const dz = wp.z - pos.z
          const d = Math.hypot(dx, dz)
          if (d < 0.5) path.shift()
          else want.set(dx / d, 0, dz / d).multiplyScalar(WALK * 1.4)
          moving = true
          if (!path.length && pendingDoor) {
            const pd = pendingDoor
            pendingDoor = null
            if (Math.hypot(pd.lot.door.x - pos.x, pd.lot.door.z - pos.z) < 3.2) enterDoor(pd)
          }
          if (!dragging && performance.now() - lastDrag > 1500) camYaw = lerpAngle(camYaw, Math.atan2(want.x, want.z) + Math.PI, 1 - Math.exp(-dt * 1.2))
        }
        if (downT) vel.multiplyScalar(Math.exp(-dt * (pos.y > 0 ? 0.5 : 4))) // knocked back: slide, then stop
        else vel.lerp(want, 1 - Math.exp(-dt * 12))
        const ox = pos.x
        const oz = pos.z
        // slide along walls: resolve x and z separately
        const nx = pos.x + vel.x * dt
        if (!blocked(nx, pos.z, 0.35)) pos.x = nx
        else vel.x = 0
        const nz = pos.z + vel.z * dt
        if (!blocked(pos.x, nz, 0.35)) pos.z = nz
        else vel.z = 0
        // people and cars: push the body circle out along the contact normal, so you slide round them
        let px = pos.x
        let pz = pos.z
        const push = (p: Push | null) => {
          if (p) (px += p.x * p.depth), (pz += p.z * p.depth)
        }
        for (let pass = 0; pass < 2; pass++) {
          sim?.near(px, pz, BODY_R + 1, (s) => push(s.kind === 'person' ? circleCircle(px, pz, BODY_R, s.x, s.z, s.r) : circleBox(px, pz, BODY_R, s.box)))
          for (const c of vehicles) if (c !== driving) push(circleBox(px, pz, BODY_R, boxOf(c)))
        }
        if (px !== pos.x || pz !== pos.z) {
          if (!blocked(px, pz, 0.35)) (pos.x = px), (pos.z = pz)
          else (pos.x = ox), (pos.z = oz), vel.set(0, 0, 0) // pinned against a wall: stay where you were
        }
        // a click path that stopped making progress (someone in the way) gives up after a second
        if (path.length && !keys.size) {
          stall = Math.hypot(pos.x - ox, pos.z - oz) < WALK * 0.15 * dt ? stall + dt : 0
          if (stall > 1) (path = []), (pendingDoor = null), (stall = 0)
        }
        velY -= GRAVITY * dt
        pos.y = Math.max(0, pos.y + velY * dt)
        if (pos.y === 0) velY = Math.max(0, velY)
        const sp = downT ? 0 : Math.hypot(vel.x, vel.z)
        if (sp > 0.5) facing = lerpAngle(facing, Math.atan2(vel.x, vel.z), 1 - Math.exp(-dt * 14))
        animateWalk(me, sp > 0.5 && pos.y === 0, dt * (sp / WALK))
        driveHuman(me, pos.y === 0 ? sp : 0, dt, WALK, SPRINT)
        me.position.set(pos.x, 0.04 + pos.y, pos.z)
        me.rotation.y = facing
        // fall over backwards (pivoting at the feet), lie there, get back up
        const FALL = 0.25
        const UP = 0.45
        const tilt = !downT ? 0 : downT < FALL ? 1 - (1 - downT / FALL) ** 2 : downT < DOWN_TIME - UP ? 1 : Math.max(0, (DOWN_TIME - downT) / UP)
        me.rotation.x = -1.4 * tilt
        // camera drifts behind the player while they run forward
        if (moving && iy > 0 && !dragging && performance.now() - lastDrag > 1500) camYaw = lerpAngle(camYaw, facing + Math.PI, 1 - Math.exp(-dt * 1.5))
      }

      // chase camera with smoothing and a speed-based FOV kick
      let dist = driving ? Math.max(camDist, 11) : camDist
      const focusY = driving ? 1.6 : 1.7 + pos.y * 0.5
      // pull the camera in front of any wall between it and the player
      for (let d = 0.8; d <= dist; d += 0.4) {
        const hx = pos.x + Math.sin(camYaw) * Math.cos(camPitch) * d
        const hz = pos.z + Math.cos(camYaw) * Math.cos(camPitch) * d
        if (camHit(hx, hz)) {
          dist = Math.max(1.6, d - 0.6)
          break
        }
      }
      const desired = new THREE.Vector3(
        pos.x + Math.sin(camYaw) * Math.cos(camPitch) * dist,
        focusY + Math.sin(camPitch) * dist,
        pos.z + Math.cos(camYaw) * Math.cos(camPitch) * dist,
      )
      const k = camReady ? 1 - Math.exp(-dt * (driving ? 6 : 10)) : 1
      camPos.lerp(desired, k)
      lookAt.lerp(new THREE.Vector3(pos.x, focusY, pos.z), camReady ? 1 - Math.exp(-dt * 14) : 1)
      camReady = true
      cam.position.copy(camPos)
      cam.lookAt(lookAt)
      // shake after aiming, so the chase smoothing never sees it
      if (trauma > 0 && !reduceMotion) {
        const a = trauma * trauma * 0.35
        cam.position.x += a * Math.sin(t * 47.3)
        cam.position.y += a * Math.sin(t * 59.1 + 1.3)
        cam.position.z += a * Math.sin(t * 53.7 + 2.1)
      }
      if (freeCam) {
        cam.position.copy(freeCam.pos)
        cam.lookAt(freeCam.look)
      }
      const fov = 55 + (driving ? Math.min(14, Math.abs(driving.speed) * 0.35) : 0)
      if (Math.abs(cam.fov - fov) > 0.05) {
        cam.fov = THREE.MathUtils.lerp(cam.fov, fov, 0.1)
        cam.updateProjectionMatrix()
      }
      v.sunAt(new THREE.Vector3(pos.x, 0, pos.z))

      // prompts
      let h = ''
      let key: string | undefined
      const near = driving ? null : nearDoor()
      if (driving) (h = 'to get out'), (key = 'F')
      else if (!near) {
        const c = nearCar()
        if (c) (h = 'to get in the car'), (key = 'F')
      }
      if (h + key !== lastHint) {
        lastHint = h + key
        setHint(h ? { text: h, key } : null)
      }

      // doors: faint pulse when you're on the way, bright gold outline when you can enter, flare on entry
      for (const d of doors) {
        const dist = Math.hypot(d.lot.door.x - pos.x, d.lot.door.z - pos.z)
        const goal = d.level === 2 ? 2 : near === d ? 1 : hoverDoor === d || pendingDoor === d ? 0.75 : dist < 22 ? 0.25 + 0.15 * Math.sin(t * 3) : 0
        if (d.level !== 2 || !entering) d.level += (goal - d.level) * Math.min(1, dt * 8)
        const lv = Math.min(1, d.level)
        d.glow.opacity = lv * (0.85 + (near === d ? 0.15 * Math.sin(t * 6) : 0))
        d.mat.opacity = lv * 0.7
        d.glow.color.setHex(d.locked ? 0xff4d4d : 0xffd166).multiplyScalar(1 + lv * 1.5 + (d.level > 1 ? 2 : 0))
      }
      const shown = near ?? hoverDoor ?? pendingDoor
      const labelKey = shown ? `${shown.lot.id}:${near === shown ? 1 : 0}` : ''
      if (labelKey !== lastLabel) {
        lastLabel = labelKey
        setDoorLabel(
          shown
            ? {
                text: shown.locked ? `${shown.lot.label}: locked, reach the top 3` : near === shown ? `Enter ${shown.lot.label}` : `${shown.lot.label}: click to walk there`,
                near: near === shown,
                locked: shown.locked,
              }
            : null,
        )
      }
      const el = doorLabelRef.current
      if (el && shown) {
        const r = v.canvas.getBoundingClientRect()
        const e = shown.lot.entrance
        const p = new THREE.Vector3(e.x, 0.1 + e.h + 0.9, e.z).project(cam)
        const vis = p.z < 1
        el.style.opacity = vis ? '1' : '0'
        el.style.transform = `translate(${THREE.MathUtils.clamp(((p.x + 1) / 2) * r.width, 90, r.width - 90)}px, ${THREE.MathUtils.clamp(((1 - p.y) / 2) * r.height, 30, r.height - 60)}px) translate(-50%, -100%)`
      }
      drawMap()
    })

    let freeCam: { pos: THREE.Vector3; look: THREE.Vector3 } | null = null
    // dev helpers for the traffic: put the player `dist` metres in front of a traffic car, in its lane
    const standInFront = (dist = 1, car = -1) => {
      const cars = (world.debug?.() as { cars: { x: number; z: number; rot: number; v: number }[] } | undefined)?.cars ?? []
      if (!cars.length) return null
      const c = car >= 0 ? cars[car % cars.length] : cars.reduce((a, b) => (Math.hypot(b.x - pos.x, b.z - pos.z) < Math.hypot(a.x - pos.x, a.z - pos.z) ? b : a))
      if (driving) toggleCar()
      const d = dist + 2.3
      pos.set(c.x + Math.sin(c.rot) * d, 0, c.z + Math.cos(c.rot) * d)
      vel.set(0, 0, 0)
      camYaw = c.rot + Math.PI * 0.5
      return { x: pos.x, z: pos.z, car: c }
    }
    if (import.meta.env.DEV) (window as any).__city = { view: v, world, daylight, sim, stats, standInFront,
      get traffic() { return world.debug?.() },
      get knockdowns() { return stats.knockdowns },
      get down() { return downT },
      get trauma() { return trauma },
      teleport: (x: number, z: number) => (pos.set(x, 0, z), driving && driving.mesh.position.set(x, 0.04, z)), freeCam: (p?: number[], l?: number[]) => (freeCam = p && l ? { pos: new THREE.Vector3().fromArray(p), look: new THREE.Vector3().fromArray(l) } : null), pos, vehicles, keys, get driving() { return driving }, toggleCar, cam, me, setCam: (yaw: number, pitch: number, dist: number) => ((camYaw = yaw), (camPitch = pitch), (camDist = dist), (lastDrag = performance.now() + 60000)) } // test hook, dev only
    v.start(30)
    // compile every shader up front while the veil is still up, so the first seconds don't stutter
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
      frame.removeEventListener('pointerdown', pdown)
      frame.removeEventListener('pointermove', pmove)
      frame.removeEventListener('pointerup', pup)
      frame.removeEventListener('wheel', wheel)
      v.scene.remove(world.group)
      daylight.dispose()
      vehicles.forEach((c) => v.scene.remove(c.mesh))
      doors.forEach((d) => v.scene.remove(d.group))
      v.dispose()
    }
  }, [built, JSON.stringify(player.look), player.car]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="city">
      <div className={`iso-frame city-frame${active ? '' : ' paused'}`} ref={frameRef}>
        <canvas ref={canvasRef} className="iso-canvas hd" role="img" aria-label="Island city, third-person view" />
        <div className={`veil${shown ? ' gone' : ''}`} role="status" aria-hidden={shown}>
          <b>Island city</b>
          <i />
          <span>Building the streets…</span>
        </div>
        <div ref={doorLabelRef} className={`door-label${doorLabel ? ' on' : ''}${doorLabel?.near ? ' near' : ''}${doorLabel?.locked ? ' locked' : ''}`} aria-hidden>
          {doorLabel?.near && <kbd>E</kbd>}
          {doorLabel?.text}
        </div>
        {wipe && <div className="door-wipe" style={{ '--wx': `${wipe.x}px`, '--wy': `${wipe.y}px`, background: wipe.color } as React.CSSProperties} />}
        {/* keyboard and screen-reader route into every place */}
        <nav className="sr-only" aria-label="Places in the city">
          {worldFor(centreUnlocked).lots.map((l) => (
            <button key={l.id} onClick={() => enter(l.id)}>Enter {l.label}</button>
          ))}
        </nav>
        <canvas ref={mapRef} width={150} height={150} className="minimap" aria-hidden />
        <button type="button" className="daynight" onClick={toggleNight} aria-pressed={night} title="Day or night (N)">
          <span aria-hidden className={night ? 'moon' : 'sun'} />
          {night ? 'Night' : 'Day'}
        </button>
        {speed !== null && (
          <div className="speedo" aria-live="off">
            <strong>{speed}</strong>
            <span>km/h</span>
          </div>
        )}
        {hint && (
          <p className="prompt" role="status">
            Press <kbd>{hint.key}</kbd> {hint.text}
          </p>
        )}
      </div>
      <p className="city-hint">
        <kbd>WASD</kbd> move · <kbd>Shift</kbd> sprint · <kbd>Space</kbd> jump / handbrake · <kbd>F</kbd> car · <kbd>N</kbd> day / night · walk up to a glowing door and press <kbd>E</kbd>, or click a door · drag to look around
      </p>
    </div>
  )
}

// Building the island takes ~0.4 s, so build it once per gate state and reuse it.
const worlds = new Map<boolean, CityWorld>()
function worldFor(unlocked: boolean) {
  let w = worlds.get(unlocked)
  if (!w) {
    w = buildCityWorld(unlocked)
    worlds.set(unlocked, w)
  }
  return w
}

function lerpAngle(a: number, b: number, t: number) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI
  if (d < -Math.PI) d += Math.PI * 2
  return a + d * t
}
