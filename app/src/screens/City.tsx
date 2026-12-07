import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { IsoView, ISO_YAW } from '../iso/engine'
import { box, group, mat, pixelTex, rng } from '../iso/kit'
import { animateWalk, billboard, building, BuildingSpec, bush, car, character, CharacterRig, lamp, palm, tower } from '../iso/models'
import { Player, RIVALS } from '../game/state'

export type Place = 'home' | 'clothing' | 'dealership' | 'bar' | 'centre' | 'leaderboard'

interface Lot { id: Place; label: string; x: number; z: number; spec?: BuildingSpec }
const LOTS: Lot[] = [
  { id: 'home', label: 'Home', x: -24, z: -6, spec: { w: 5, d: 4, h: 3.2, wall: '#f7e3c3', roof: '#e2483d', sign: 'Home', signBg: '#e2483d', seed: 2 } },
  { id: 'clothing', label: 'Threads', x: -9, z: -8, spec: { w: 6, d: 5, h: 4.2, wall: '#ffd6e0', roof: '#b5338a', sign: 'Threads', signBg: '#b5338a', seed: 5 } },
  { id: 'dealership', label: 'Motors', x: 10, z: -8, spec: { w: 8, d: 5, h: 3.8, wall: '#e3eef5', roof: '#2d6cdf', sign: 'Motors', signBg: '#2d6cdf', seed: 9, glassFront: true } },
  { id: 'bar', label: 'The Dive', x: -12, z: 9, spec: { w: 6, d: 5, h: 3.4, wall: '#4a3b63', roof: '#ff9f43', sign: 'The Dive', signBg: '#ff9f43', seed: 13 } },
  { id: 'centre', label: 'City Centre', x: 20, z: 10 },
  { id: 'leaderboard', label: 'Leaderboard', x: 2, z: 7 },
]
const doorOf = (l: Lot) => (l.spec ? { x: l.x, z: l.z + l.spec.d / 2 + 1.2 } : l.id === 'centre' ? { x: l.x, z: 17.6 } : { x: l.x, z: l.z + 1.4 })

interface AABB { x0: number; x1: number; z0: number; z1: number }
const blockers: AABB[] = []
const block = (x: number, z: number, w: number, d: number, pad = 0.35) => blockers.push({ x0: x - w / 2 - pad, x1: x + w / 2 + pad, z0: z - d / 2 - pad, z1: z + d / 2 + pad })

function water() {
  const t = pixelTex(32, 32, (c) => {
    c.fillStyle = '#1689a8'; c.fillRect(0, 0, 32, 32)
    c.fillStyle = '#2aa3c2'
    for (let i = 0; i < 10; i++) c.fillRect((i * 13) % 30, (i * 7) % 30, 4, 1)
    c.fillStyle = '#7fd6ea'
    for (let i = 0; i < 4; i++) c.fillRect((i * 11 + 5) % 30, (i * 9 + 3) % 30, 2, 1)
  }, [40, 40])
  const m = new THREE.Mesh(new THREE.PlaneGeometry(320, 320), new THREE.MeshLambertMaterial({ map: t }))
  m.rotation.x = -Math.PI / 2
  m.position.y = -0.45
  m.receiveShadow = true
  return { mesh: m, tex: t }
}

function islandDisc(rx: number, rz: number, h: number, top: number, color: number) {
  const geo = new THREE.CylinderGeometry(1, 1, h, 28)
  const m = new THREE.Mesh(geo, mat(color))
  m.scale.set(rx, 1, rz)
  m.position.y = top - h / 2
  m.receiveShadow = true
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), new THREE.LineBasicMaterial({ color: new THREE.Color(color).multiplyScalar(0.5) }))
  m.add(edges)
  return m
}

function buildCity(centreUnlocked: boolean) {
  blockers.length = 0
  const g = new THREE.Group()
  g.add(islandDisc(46, 31, 1.2, 0, 0xf3d9a4), islandDisc(40, 26, 1.2, 0.04, 0x6fbf6a))

  // roads with lane markings
  const road = 0x8d8d99
  g.add(box(70, 0.06, 3.2, road, 0, 0.04, 2.5, { outline: false }), box(3.2, 0.06, 44, road, 0, 0.04, 0, { outline: false }))
  for (let x = -33; x < 34; x += 3) if (Math.abs(x) > 2) g.add(box(1.4, 0.02, 0.18, 0xffffff, x, 0.1, 2.5, { outline: false, shadow: false }))
  for (let z = -21; z < 22; z += 3) if (Math.abs(z - 2.5) > 2) g.add(box(0.18, 0.02, 1.4, 0xffffff, 0, 0.1, z, { outline: false, shadow: false }))
  // driveways to each door
  for (const l of LOTS) if (l.spec) g.add(box(1.8, 0.05, Math.abs(2.5 - (l.z + l.spec.d / 2)) + 0.2, 0xb8b4a8, l.x, 0.04, (2.5 + l.z + l.spec.d / 2) / 2, { outline: false }))

  // shops and home
  for (const l of LOTS) {
    if (!l.spec) continue
    const b = building(l.spec)
    b.position.set(l.x, 0.04, l.z)
    g.add(b)
    block(l.x, l.z, l.spec.w, l.spec.d)
  }
  // dealership forecourt cars
  ;['super', 'suv'].forEach((id, i) => {
    const c = car(id)
    c.position.set(7 + i * 6, 0.04, -3.6)
    c.rotation.y = 0.6
    g.add(c)
    block(7 + i * 6, -3.6, 2.4, 3.2, 0)
  })

  // city centre: towers behind a gate
  const towers: [number, number, number, number, number, string][] = [
    [16, 7, 4, 4, 15, '#d9e2ef'], [22, 5.5, 4.5, 5, 22, '#c4d3e6'], [26.5, 10, 3.5, 3.5, 11, '#e8eef6'], [20.5, 11.5, 4, 3, 9, '#b7c8de'],
  ]
  towers.forEach(([x, z, w, d, h, wall], i) => {
    const t = tower(w, d, h, wall, 30 + i)
    t.position.set(x, 0.04, z)
    g.add(t)
    block(x, z, w, d)
  })
  const fence = centreUnlocked ? 0x2f8f5b : 0xe2483d
  for (let x = 12.5; x <= 28; x += 1.1) if (Math.abs(x - 20) > 1.6) g.add(box(0.14, 1.3, 0.14, 0x3a3a50, x, 0.04, 16))
  g.add(box(6.8, 0.12, 0.1, 0x3a3a50, 15.6, 1.2, 16), box(6.8, 0.12, 0.1, 0x3a3a50, 24.5, 1.2, 16))
  g.add(box(0.5, 2.6, 0.5, 0xe8e4da, 18.3, 0.04, 16), box(0.5, 2.6, 0.5, 0xe8e4da, 21.7, 0.04, 16), box(3.9, 0.5, 0.5, 0xe8e4da, 20, 2.6, 16))
  if (!centreUnlocked) g.add(box(2.9, 1.6, 0.12, fence, 20, 0.04, 16))
  else g.add(box(2.9, 0.08, 0.12, fence, 20, 2.5, 16))
  block(15.6, 16, 6.8, 0.4, 0.2)
  block(24.5, 16, 7, 0.4, 0.2)
  if (!centreUnlocked) block(20, 16, 3.4, 0.4, 0.2)
  g.add(box(16, 0.05, 11, 0xd8d4c8, 20.5, 0.04, 9.5, { outline: false }))

  // hotel (Phase 2 property, scenery for now)
  const hotel = tower(5, 5, 12, '#7ec8e3', 51, 0xff6b57)
  hotel.position.set(-29, 0.04, 8)
  g.add(hotel)
  block(-29, 8, 5, 5)

  // leaderboard billboard
  const bb = billboard('RANKS')
  bb.position.set(2, 0.04, 7)
  g.add(bb)
  block(2, 7, 3.2, 0.4, 0.1)

  // marina: pier + boat at the south shore
  for (let z = 25; z < 36; z += 1) g.add(box(2.4, 0.2, 0.9, z % 2 ? 0x9b6a3e : 0x8b5a33, 4, -0.15, z))
  for (const z of [27, 31, 35]) g.add(box(0.25, 0.9, 0.25, 0x6b4128, 2.7, -0.5, z), box(0.25, 0.9, 0.25, 0x6b4128, 5.3, -0.5, z))
  g.add(group(box(2, 0.6, 4.4, 0xffffff, 7.6, -0.45, 31), box(1.4, 0.7, 1.6, 0x9fd8ec, 7.6, 0.15, 30.4), box(2.04, 0.12, 4.44, 0x2d6cdf, 7.6, -0.1, 31)))
  // beach umbrellas & loungers
  ;[[-14, 27], [-8, 28.5], [12, 27.5], [18, 26]].forEach(([x, z], i) => {
    const col = [0xff6b57, 0xffd166, 0x2d6cdf, 0xb5338a][i]
    g.add(box(0.12, 2, 0.12, 0xffffff, x, 0, z), box(2.2, 0.25, 2.2, col, x, 2, z), box(0.9, 0.15, 1.9, 0xffffff, x + 1.3, 0.25, z + 0.2))
  })

  // palms, bushes, lamps (seeded so the island looks the same every load)
  const r = rng(7)
  const palms: [number, number][] = [[-34, -4], [-30, -14], [-18, -16], [-2, -18], [4, -20], [24, -16], [32, -6], [35, 4], [-36, 6], [-22, 20], [-4, 22], [10, 21], [28, 20], [-4, -4], [6, 12], [-26, 14]]
  palms.forEach(([x, z], i) => {
    const p = palm(i + 3, 3.5 + r() * 2)
    p.position.set(x, 0.04, z)
    g.add(p)
    block(x, z, 0.5, 0.5, 0.1)
  })
  for (let i = 0; i < 16; i++) {
    const a = r() * Math.PI * 2
    const x = Math.cos(a) * (28 + r() * 8)
    const z = Math.sin(a) * (17 + r() * 6)
    if (Math.abs(z - 2.5) > 3 && Math.abs(x) > 3) g.add(bush(x, z, 0.8 + r() * 0.6))
  }
  for (const x of [-28, -16, -4, 8, 20, 30]) g.add(lamp(x, 4.6))
  return g
}

export function City({ player, centreUnlocked, enter }: { player: Player; centreUnlocked: boolean; enter: (p: Place) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const btnRefs = useRef<Partial<Record<Place, HTMLButtonElement | null>>>({})
  const viewRef = useRef<IsoView | null>(null)
  const posRef = useRef(new THREE.Vector3(-24, 0, -1.6))
  const keys = useRef(new Set<string>())
  const [near, setNear] = useState<Lot | null>(null)
  const nearRef = useRef<Lot | null>(null)

  useEffect(() => {
    const v = new IsoView(canvasRef.current!, { pixelScale: 2.5, viewHeight: 17, background: 0x1689a8, shadowSize: 22 })
    viewRef.current = v
    const world = buildCity(centreUnlocked)
    const w = water()
    v.scene.add(world, w.mesh)

    // rival islanders strolling between two points
    const npcs = RIVALS.slice(0, 4).map((rv, i) => {
      const c = character(rv.look)
      const path = [[-4, 12], [6, -2], [-18, 4], [14, 4]][i]
      const path2 = [[-4, 18], [6, -14], [-18, -2], [26, 3.5]][i]
      v.scene.add(c)
      return { c, a: new THREE.Vector3(path[0], 0.04, path[1]), b: new THREE.Vector3(path2[0], 0.04, path2[1]), phase: i * 1.7 }
    })
    v.addUpdater((dt, t) => {
      w.tex.offset.x = (w.tex.offset.x + dt * 0.01) % 1
      for (const n of npcs) {
        const k = (Math.sin(t * 0.25 + n.phase) + 1) / 2
        const prev = n.c.position.clone()
        n.c.position.lerpVectors(n.a, n.b, k)
        const d = n.c.position.clone().sub(prev)
        if (d.lengthSq() > 1e-6) n.c.rotation.y = Math.atan2(d.x, d.z)
        animateWalk(n.c, true, dt * 0.6)
      }
    })

    const down = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase()
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd'].includes(k)) {
        keys.current.add(k)
        e.preventDefault()
      } else if ((k === 'e' || k === 'enter') && nearRef.current && document.activeElement?.tagName !== 'BUTTON') enter(nearRef.current.id)
    }
    const up = (e: KeyboardEvent) => keys.current.delete(e.key.toLowerCase())
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    v.start(30)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      v.dispose()
    }
  }, [centreUnlocked, enter])

  // the player (rebuilt when the look changes) + movement and camera follow
  useEffect(() => {
    const v = viewRef.current!
    const me = character(player.look) as CharacterRig
    v.scene.add(me)
    const fwd = new THREE.Vector3(-Math.sin(ISO_YAW), 0, -Math.cos(ISO_YAW))
    const right = new THREE.Vector3(Math.cos(ISO_YAW), 0, -Math.sin(ISO_YAW))
    const stop = v.addUpdater((dt) => {
      const k = keys.current
      const ix = (k.has('arrowright') || k.has('d') ? 1 : 0) - (k.has('arrowleft') || k.has('a') ? 1 : 0)
      const iy = (k.has('arrowup') || k.has('w') ? 1 : 0) - (k.has('arrowdown') || k.has('s') ? 1 : 0)
      const p = posRef.current
      const moving = ix !== 0 || iy !== 0
      if (moving) {
        const dir = fwd.clone().multiplyScalar(iy).add(right.clone().multiplyScalar(ix)).normalize()
        const n = p.clone().addScaledVector(dir, 8 * dt)
        const inIsland = (n.x / 40) ** 2 + (n.z / 26.5) ** 2 <= 1
        const hit = blockers.some((b) => n.x > b.x0 && n.x < b.x1 && n.z > b.z0 && n.z < b.z1)
        if (inIsland && !hit) p.copy(n)
        me.rotation.y = Math.atan2(dir.x, dir.z)
      }
      animateWalk(me, moving, dt)
      me.position.set(p.x, 0.04, p.z)
      v.target.set(p.x, 1, p.z)
      v.placeCamera()

      // which door are we standing at?
      const found = LOTS.find((l) => {
        const d = doorOf(l)
        return Math.hypot(d.x - p.x, d.z - p.z) < 2.6
      }) ?? null
      if (found !== nearRef.current) {
        nearRef.current = found
        setNear(found)
      }
      // keep click targets glued to buildings
      const cr = v.canvas.getBoundingClientRect()
      for (const l of LOTS) {
        const el = btnRefs.current[l.id]
        if (!el) continue
        const s = new THREE.Vector3(l.x, l.id === 'centre' ? 6 : 2, l.id === 'centre' ? 12 : l.z).project(v.camera)
        const sx = ((s.x + 1) / 2) * cr.width
        const sy = ((1 - s.y) / 2) * cr.height
        el.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -50%)`
      }
    })
    return () => {
      stop()
      v.scene.remove(me)
    }
  }, [JSON.stringify(player.look), centreUnlocked]) // eslint-disable-line react-hooks/exhaustive-deps

  // parked car outside home
  useEffect(() => {
    const v = viewRef.current!
    if (!player.car) return
    const c = car(player.car)
    c.position.set(-20, 0.04, -4.2)
    c.rotation.y = Math.PI / 2
    v.scene.add(c)
    return () => {
      v.scene.remove(c)
    }
  }, [player.car, centreUnlocked])

  return (
    <div className="city">
      <div className="iso-frame city-frame">
        <canvas ref={canvasRef} className="iso-canvas" role="img" aria-label="Island city" />
        {LOTS.map((l) => (
          <button key={l.id} ref={(el) => (btnRefs.current[l.id] = el)} className="place-btn" onClick={() => enter(l.id)} aria-label={`Enter ${l.label}`}>
            {l.label}
            {l.id === 'centre' && !centreUnlocked && ' · locked'}
          </button>
        ))}
      </div>
      <p className="city-hint" role="status">
        {near ? <>Press <kbd>E</kbd> to enter {near.label}</> : <>Walk with <kbd>WASD</kbd> or arrow keys · click a building name to go in</>}
      </p>
    </div>
  )
}
