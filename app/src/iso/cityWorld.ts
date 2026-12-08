// The island city: a tropical island (beaches, foam, rocks, hills with a rocky peak, islets),
// the street grid with its coastal ring road, districts, the gameplay lots and ambient traffic,
// pedestrians and boats. Implements the CityWorld contract in cityTypes.ts. Look: docs/STYLE-GUIDE.md.
//
// Conventions: y is up, cars and characters face +z, so heading rotY = atan2(dx, dz).
// Walkable heights: sand 0, roads 0.04, sidewalks / plazas / lawns 0.10, lots & piers 0.10–0.13.
import * as THREE from 'three'
import { FACES, HAIR_COLORS, HAIRS, type Look, OUTFITS, RIVALS, SKINS } from '../game/state'
import type { AABB, CityWorld, Lot, ParkedCar, Place } from './cityTypes'
import {
  applyNight, collapsePlain, facadeOf, FacadeKind, glowMat, glowsAtNight, hipRoof, lamps, palms, pbox, plainMat, rocks, roundTrees, signBoard, slab, Spot, wind,
} from './cityKit'
import { waterNormals } from './hdify'
import { EXCHANGE_DOOR, stockExchange } from './exchangeBuilding'
import { coast, groundHeight, hillHeight, isGround, isHill, ISLETS, seaMesh, terrainMesh } from './island'
import { bakeStatic, box, pixelTex, rng } from './kit'
import { animateWalk, car, CharacterRig } from './models'
import { attachHuman, driveHuman, type HumanGLB } from './glbCharacter'
import { laneLoop, makePath, Traffic, type Path, type Ped } from './traffic'
import { bakedCar, bench, carHalf, seatedDriver, boat, collapseBaked, fbox, flag, fuelPump, lifeguardTower, lounger, pedestrian, planter, trafficLight, umbrella } from './props'

// ---------- layout constants ----------
const AV = [-92, -46, 0, 46, 92] // avenue centre lines (x); ±92 is the coastal ring road
const ST = [-58, -20, 20, 58] // street centre lines (z); ±58 is the coastal ring road
const RH = 3.5 // road half width (two 3.5 lanes)
const KERB = RH + 1.1 // lamps / palms sit 1.1 back from the kerb
const Y_G = 0.1 // sidewalk / block ground top
const SHOP_DOOR_W = 1.4 // the door on small shops (shop()); their lots use the same size for the glowing frame
const SHOP_DOOR_H = 2.4
const Y_ROAD = 0.04
const BX: [number, number][] = [[-86, -52], [-40, -6], [6, 40], [52, 86]] // block x ranges (columns C0..C3)
const BZ: [number, number][] = [[-52, -26], [-14, 14], [26, 52]] // block z ranges (rows R0..R2)

const PIER_X = [50, 64, 78]
const DECKS: AABB[] = [{ x0: 44, x1: 86, z0: 72, z1: 78 }, ...PIER_X.map((x) => ({ x0: x - 1.5, x1: x + 1.5, z0: 78, z1: 96 }))]

// palette: see docs/STYLE-GUIDE.md
const WHITE = 0xf4f4f4
const YELLOW = 0xf2c230
const RED = 0xe2483d
const GREEN = 0x2fbf71
const GOLD = 0xd4a73a
const STONE = 0xc9c0ae
const DECK = 0xb07a4a
const PILE = 0x6b4a2e
const POOL = 0x4fc3e8
const TERRACOTTA = [0xc8553d, 0xd9703f, 0xb5483a, 0xe08a4f]
const ROOFS = [0x7a6f86, 0xc25b3f, 0x5d6b7a, 0x3a3a50, 0x2f8f5b]
const BRIGHT = [0xff6b57, 0x1aa0b8, 0xffd166, 0x7b61ff, 0x2f8f5b, 0xff9fb8]
const NEON_PINK = 0xff3fa4
const NEON_CYAN = 0x34e1ff

type Face = 'S' | 'N' | 'E' | 'W'
const FACE_ROT: Record<Face, number> = { S: 0, N: Math.PI, E: Math.PI / 2, W: -Math.PI / 2 }
const FACE_DIR: Record<Face, [number, number]> = { S: [0, 1], N: [0, -1], E: [1, 0], W: [-1, 0] }

// ---------- boats (traffic and pedestrian paths live in traffic.ts) ----------
interface Agent { obj: THREE.Object3D; path: Path; s: number; v: number; seg: number }

function stepAgent(a: Agent, dt: number) {
  const p = a.path
  a.s = (a.s + a.v * dt) % p.len
  if (a.s < p.cum[a.seg]) a.seg = 0
  while (a.s > p.cum[a.seg + 1]) a.seg++
  const i = a.seg
  const j = (i + 1) % p.x.length
  const t = (a.s - p.cum[i]) / Math.max(1e-6, p.cum[i + 1] - p.cum[i])
  a.obj.position.x = p.x[i] + (p.x[j] - p.x[i]) * t
  a.obj.position.z = p.z[i] + (p.z[j] - p.z[i]) * t
  const target = Math.atan2(p.x[j] - p.x[i], p.z[j] - p.z[i])
  let d = target - a.obj.rotation.y
  d = Math.atan2(Math.sin(d), Math.cos(d))
  a.obj.rotation.y += d * Math.min(1, dt * 9)
}

/** A loop out at sea, `off` metres off the coast (rays from the centre, smoothed). */
function seaLoop(off: number) {
  const pts: [number, number][] = []
  for (let k = 0; k < 96; k++) {
    const a = (k / 96) * Math.PI * 2
    let r = 60
    while (coast(Math.cos(a) * r, Math.sin(a) * r) < off && r < 400) r += 2
    pts.push([Math.cos(a) * r, Math.sin(a) * r])
  }
  const sm = pts.map((_, i) => {
    let sx = 0, sz = 0
    for (let d = -3; d <= 3; d++) {
      const q = pts[(i + d + pts.length) % pts.length]
      sx += q[0]
      sz += q[1]
    }
    return [sx / 7, sz / 7] as [number, number]
  })
  return makePath(sm.reverse()) // reverse = anticlockwise seen from above
}

// ---------- cached textures ----------
let ranksTex: THREE.Texture | null = null
function ranksBoard() {
  ranksTex ??= pixelTex(96, 40, (c) => {
    c.fillStyle = '#1d1b3a'
    c.fillRect(0, 0, 96, 40)
    c.fillStyle = '#ffd166'
    c.fillRect(0, 0, 96, 2)
    c.fillRect(0, 38, 96, 2)
    c.fillRect(0, 0, 2, 40)
    c.fillRect(94, 0, 2, 40)
    c.font = '15px Bungee, "Arial Black", sans-serif'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillStyle = 'rgba(0,0,0,0.5)'
    c.fillText('RANKS', 49, 12)
    c.fillStyle = '#ffd166'
    c.fillText('RANKS', 48, 11)
    // podium bars: 2nd, 1st, 3rd
    const bars: [number, number, string][] = [[30, 10, '#c9d2dc'], [44, 15, '#ffd166'], [58, 7, '#d08a4a']]
    for (const [x, h, col] of bars) {
      c.fillStyle = col
      c.fillRect(x, 35 - h, 9, h)
      c.fillStyle = 'rgba(255,255,255,0.4)'
      c.fillRect(x, 35 - h, 9, 1)
    }
    c.fillStyle = '#ff6b57'
    c.fillRect(8, 22, 14, 2)
    c.fillRect(74, 22, 14, 2)
    c.fillStyle = '#7fd6ea'
    c.fillRect(8, 27, 10, 2)
    c.fillRect(74, 27, 12, 2)
  })
  return ranksTex
}

// ======================================================================================
// ---------- pedestrians wearing the animated CC0 body ----------
const GLB_PEDS = 8 // at most this many animated bodies (the nearest pedestrians); the rest stay procedural
const GLB_RANGE = 45 // metres; further away nobody needs the detail
/** Ground speed (m/s) at which the CC0 walk clip's feet don't slide at timeScale 1. Tune by eye. */
const PED_WALK = 1.7

// ---------- shout bubbles (a pedestrian diving clear, a horn) ----------
const bubbleTex = new Map<string, THREE.CanvasTexture>()
function bubbleTexture(text: string) {
  let t = bubbleTex.get(text)
  if (t) return t
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 112
  const x = c.getContext('2d')!
  x.fillStyle = '#ffffff'
  x.strokeStyle = '#1d1b3a'
  x.lineWidth = 6
  x.beginPath()
  x.roundRect(6, 6, 244, 74, 26)
  x.moveTo(110, 80)
  x.lineTo(128, 106)
  x.lineTo(146, 80)
  x.fill()
  x.stroke()
  x.fillRect(108, 70, 40, 12) // hide the stroke where the tail joins
  x.fillStyle = '#1d1b3a'
  x.font = 'bold 40px Bungee, "Arial Black", sans-serif'
  x.textAlign = 'center'
  x.textBaseline = 'middle'
  x.fillText(text, 128, 44, 228)
  t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  bubbleTex.set(text, t)
  return t
}
function shoutBubbles(parent: THREE.Group) {
  const live: { s: THREE.Sprite; life: number }[] = []
  return {
    shout(x: number, y: number, z: number, text: string) {
      if (typeof document === 'undefined') return
      let b = live.find((q) => q.life <= 0)
      if (!b) {
        if (live.length >= 8) b = live.reduce((a, q) => (q.life < a.life ? q : a))
        else {
          const s = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, toneMapped: false, color: 0xe6e6e6 }))
          s.scale.set(2.2, 0.96, 1)
          s.renderOrder = 5
          s.userData.dynamic = true
          parent.add(s)
          live.push((b = { s, life: 0 }))
        }
      }
      b.s.material.map = bubbleTexture(text)
      b.s.material.needsUpdate = true
      b.s.position.set(x, y, z)
      b.s.visible = true
      b.life = 1.5
    },
    update(dt: number) {
      for (const b of live) {
        if (b.life <= 0) continue
        b.life -= dt
        b.s.position.y += dt * 0.7
        b.s.material.opacity = Math.min(1, b.life / 0.35)
        if (b.life <= 0) b.s.visible = false
      }
    },
  }
}

export function buildCityWorld(centreUnlocked: boolean): CityWorld {
  const g = new THREE.Group()
  g.name = 'cityWorld'
  const blockers: AABB[] = []
  const clear: { x: number; z: number }[] = [] // keep street props away from these
  const lots: Lot[] = []
  const r = rng(20261207)
  const palmSpots: Spot[] = []
  const treeSpots: Spot[] = []
  const lampSpots: Spot[] = []

  const add = (...o: THREE.Object3D[]) => o.forEach((c) => g.add(c))
  const solid = (x0: number, x1: number, z0: number, z1: number) => blockers.push({ x0, x1, z0, z1 })
  const solidC = (x: number, z: number, w: number, d: number, pad = 0.2) => solid(x - w / 2 - pad, x + w / 2 + pad, z - d / 2 - pad, z + d / 2 + pad)
  const flat = (w: number, h: number, d: number, color: number, x: number, y: number, z: number) => add(box(w, h, d, color, x, y, z, { outline: false, shadow: false }))
  const keep = (x: number, z: number) => clear.push({ x, z })
  const carAABB = (x: number, z: number, rotY: number) => {
    const c = Math.abs(Math.cos(rotY))
    const s = Math.abs(Math.sin(rotY))
    return { hx: c * 0.85 + s * 1.8, hz: s * 0.85 + c * 1.8 }
  }
  const TRIM = plainMat(0xf6f2ea, 0.6)
  const ROOFTOP = plainMat(0xb9b4aa, 0.85)
  const DOORM = plainMat(0x2a2f3a, 0.35, 0.4)
  const RAIL = plainMat(0xbfe6f2, 0.08, 0.4)
  const METAL = plainMat(0xd9dde2, 0.35, 0.7)
  const cyl = (rt: number, rb: number, h: number, m: THREE.Material, x: number, y: number, z: number, seg = 12, shadow = true) => {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m)
    c.position.set(x, y + h / 2, z)
    c.castShadow = shadow
    c.receiveShadow = true
    return c
  }

  /** Put a local (+z facing) model at (x, z) facing `face`; adds a blocker; returns the door point. */
  const place = (obj: THREE.Object3D, x: number, z: number, face: Face, w: number, d: number, doorDist = 1.8) => {
    obj.position.set(x, Y_G, z)
    obj.rotation.y = FACE_ROT[face]
    add(obj)
    const ns = face === 'S' || face === 'N'
    solidC(x, z, ns ? w : d, ns ? d : w)
    const [dx, dz] = FACE_DIR[face]
    return { x: x + dx * (d / 2 + doorDist), z: z + dz * (d / 2 + doorDist) }
  }

  const tree = (x: number, z: number, y = Y_G) => {
    palmSpots.push({ x, z, y, rot: r() * Math.PI * 2, s: 0.78 + r() * 0.34 })
    solidC(x, z, 0.5, 0.5, 0.1)
  }
  const roundTree = (x: number, z: number, y = Y_G) => {
    treeSpots.push({ x, z, y, rot: r() * 6, s: 0.85 + r() * 0.35 })
    solidC(x, z, 0.5, 0.5, 0.1)
  }
  const lamp = (x: number, z: number, ax: number, az: number, y = Y_G) => {
    lampSpots.push({ x, z, y, rot: Math.atan2(ax, az) })
    solidC(x, z, 0.42, 0.42, 0.1)
  }

  const staticCar = (id: string, x: number, z: number, rotY: number, y = Y_G) => {
    const c = car(id)
    c.position.set(x, y, z)
    c.rotation.y = rotY
    add(c)
    const e = carAABB(x, z, rotY)
    solid(x - e.hx, x + e.hx, z - e.hz, z + e.hz)
  }

  const roofSign = (text: string, bg: string, fg: string, x: number, y: number, z: number, w: number, h: number, rotY: number) => {
    const s = new THREE.Group()
    const frame = plainMat(0x2a2f3a, 0.5, 0.5)
    s.add(pbox(0.3, 1.2, 0.3, frame, -w * 0.35, 0, 0), pbox(0.3, 1.2, 0.3, frame, w * 0.35, 0, 0), pbox(w + 0.3, h + 0.3, 0.3, frame, 0, 1.05, 0))
    s.add(signBoard(text, bg, w, h, 0, 1.2, 0.24, fg))
    s.position.set(x, y, z)
    s.rotation.y = rotY
    add(s)
  }

  // ---------- building kit ----------
  /** Colourful mid-rise: plaster facade with shutters, balconies on the street side, parapet roof with tank and AC. */
  const apt = (x: number, z: number, w: number, d: number, h: number, f: FacadeKind, roof: number, door: 1 | -1 = 1, balconies = true) => {
    add(fbox(w, h, d, facadeOf(f), x, Y_G, z))
    const top = Y_G + h
    const rm = plainMat(roof, 0.6)
    add(pbox(w + 0.4, 0.4, d + 0.4, TRIM, x, top, z))
    add(pbox(w - 0.2, 0.04, d - 0.2, ROOFTOP, x, top + 0.4, z, false))
    for (const s of [-1, 1]) {
      add(pbox(w + 0.4, 0.55, 0.2, TRIM, x, top + 0.4, z + s * (d / 2 + 0.1), false))
      add(pbox(0.2, 0.55, d + 0.4, TRIM, x + s * (w / 2 + 0.1), top + 0.4, z, false))
    }
    add(pbox(2.6, 1.9, 2.6, rm, x - w * 0.25, top + 0.4, z - d * 0.2)) // stair core
    add(cyl(0.85, 0.85, 1.5, plainMat(0xe8e2d6, 0.5), x + w * 0.22, top + 0.9, z + d * 0.15))
    for (const sx of [-1, 1]) add(pbox(0.15, 0.5, 0.15, METAL, x + w * 0.22 + sx * 0.5, top + 0.4, z + d * 0.15, false))
    add(pbox(1.2, 0.8, 1.6, METAL, x + w * 0.05, top + 0.44, z - d * 0.25, false)) // AC
    if (balconies && h > 7) {
      const fz = z + door * (d / 2)
      for (let fl = 1; fl * 3 < h - 1.5; fl++) {
        const y = Y_G + fl * 3 - 0.18
        add(pbox(w * 0.86, 0.18, 1.1, TRIM, x, y, fz + door * 0.55, false))
        add(pbox(w * 0.86, 0.9, 0.06, RAIL, x, y + 0.18, fz + door * 1.08, false))
      }
    }
    add(pbox(1.8, 2.6, 0.12, DOORM, x, Y_G, z + door * (d / 2 + 0.06), false))
    add(pbox(3, 0.18, 1.4, rm, x, Y_G + 2.8, z + door * (d / 2 + 0.7), false))
    solidC(x, z, w + 0.4, d + 0.4, 0)
    return top + 0.4
  }

  interface TowerOpts { set?: number; crown?: number; spire?: boolean; heli?: boolean; podium?: boolean; led?: number }
  /** Glass tower: curtain wall, corner fins, a band every four floors, an LED crown that glows at night. */
  const tower = (x: number, z: number, w: number, d: number, h: number, f: FacadeKind, o: TowerOpts = {}) => {
    let y = Y_G
    const top = Y_G + h
    const crownM = plainMat(o.crown ?? 0x2a2f3a, 0.4, 0.5)
    const F = facadeOf(f)
    if (o.podium) {
      add(fbox(w + 3, 4.5, d + 3, facadeOf('store'), x, y, z))
      add(pbox(w + 3.4, 0.35, d + 3.4, TRIM, x, y + 4.5, z))
      y += 4.85
      solidC(x, z, w + 3.4, d + 3.4, 0)
    } else solidC(x, z, w, d)
    const shaft = (sw: number, sd: number, y0: number, y1: number) => {
      add(fbox(sw, y1 - y0, sd, F, x, y0, z))
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(pbox(0.34, y1 - y0, 0.34, crownM, x + (sx * sw) / 2, y0, z + (sz * sd) / 2, false))
      for (let b = y0 + 13.2; b < y1 - 2; b += 13.2) add(pbox(sw + 0.24, 0.3, sd + 0.24, crownM, x, b - 0.3, z, false))
    }
    let cw = w
    let cd = d
    if (o.set) {
      const h1 = (top - y) * o.set
      shaft(w, d, y, y + h1)
      y += h1
      add(pbox(w + 0.5, 0.5, d + 0.5, crownM, x, y, z))
      add(pbox(w - 0.4, 0.04, d - 0.4, ROOFTOP, x, y + 0.5, z, false))
      y += 0.5
      cw = w * 0.72
      cd = d * 0.72
    }
    shaft(cw, cd, y, top)
    y = top
    add(pbox(cw + 0.5, 0.6, cd + 0.5, crownM, x, y, z))
    add(pbox(cw + 0.56, 0.12, cd + 0.56, glowMat(o.led ?? 0xcfeaff, 3.2, 0.1), x, y + 0.42, z, false))
    y += 0.6
    if (o.heli) {
      const s = Math.min(cw, cd) * 0.8
      add(pbox(s, 0.2, s, plainMat(0x4a4a5a, 0.6), x, y, z))
      const paint = plainMat(YELLOW, 0.5)
      add(pbox(s * 0.12, 0.05, s * 0.6, paint, x - s * 0.18, y + 0.2, z, false), pbox(s * 0.12, 0.05, s * 0.6, paint, x + s * 0.18, y + 0.2, z, false))
      add(pbox(s * 0.36, 0.05, s * 0.12, paint, x, y + 0.2, z, false))
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(pbox(0.25, 0.12, 0.25, glowMat(0x7fff9f, 4, 0.6), x + (sx * s) / 2, y + 0.2, z + (sz * s) / 2, false))
    } else {
      add(pbox(cw * 0.55, 1.6, cd * 0.55, crownM, x, y, z))
      add(pbox(1.4, 0.8, 1.4, METAL, x + cw * 0.32, y, z - cd * 0.3, false))
    }
    if (o.spire) {
      add(pbox(0.3, 7, 0.3, METAL, x, y + 1.6, z))
      add(pbox(0.5, 0.5, 0.5, glowMat(0xff3030, 5, 1.5), x, y + 8.6, z, false))
    }
    return y + 1.6
  }

  const shop = (x: number, z: number, face: Face, w: number, d: number, h: number, f: FacadeKind, roof: number, text: string, bg: string, awn: number) => {
    const s = new THREE.Group()
    s.add(fbox(w, h, d, facadeOf(f), 0, 0, 0))
    s.add(fbox(w - 0.6, 3, 0.12, facadeOf('store'), 0, 0, d / 2 + 0.06, false))
    s.add(pbox(w + 0.4, 0.35, d + 0.4, plainMat(roof, 0.6), 0, h, 0))
    s.add(pbox(SHOP_DOOR_W, SHOP_DOOR_H, 0.14, DOORM, 0, 0, d / 2 + 0.13, false))
    const am = plainMat(awn, 0.65)
    s.add(pbox(w - 0.4, 0.14, 1.4, am, 0, 2.85, d / 2 + 0.7), pbox(w - 0.4, 0.35, 0.08, am, 0, 2.55, d / 2 + 1.4, false))
    s.add(signBoard(text, bg, Math.min(w - 1, text.length * 0.8 + 1.4), 0.9, 0, 3.25, d / 2 + 0.12))
    return place(s, x, z, face, w + 0.4, d + 0.4)
  }

  const house = (x: number, z: number, face: Face, w: number, d: number, f: FacadeKind, roof: number) => {
    const s = new THREE.Group()
    s.add(fbox(w, 3.4, d, facadeOf(f), 0, 0, 0))
    s.add(pbox(w + 0.3, 0.25, d + 0.3, TRIM, 0, 3.4, 0))
    s.add(hipRoof(w + 1, d + 1, 2.1, plainMat(roof, 0.7), 0, 3.65, 0))
    s.add(pbox(1.1, 2.1, 0.12, plainMat(0x7a4a2e, 0.6), 0, 0, d / 2 + 0.04, false), pbox(1.8, 0.12, 0.9, plainMat(0xd8d2c6), 0, 0, d / 2 + 0.45, false))
    s.add(pbox(0.6, 1.6, 0.6, plainMat(0xb07a5a, 0.8), w * 0.28, 4.2, -d * 0.15))
    return place(s, x, z, face, w + 1, d + 1)
  }

  const villa = (x: number, z: number, face: Face) => {
    const s = new THREE.Group()
    const vf = facadeOf('villa')
    s.add(fbox(9, 3.4, 6, vf, 0, 0, 0), pbox(9.6, 0.35, 6.6, TRIM, 0, 3.4, 0))
    s.add(fbox(6, 3, 5, vf, -1.2, 3.75, -0.3), pbox(6.6, 0.35, 5.6, plainMat(0x3a3a50, 0.5), -1.2, 6.75, -0.3))
    s.add(pbox(2.4, 3, 0.2, plainMat(DECK, 0.7), 1.6, 3.75, 2.25, false))
    s.add(pbox(1.3, 2.2, 0.12, DOORM, 2.5, 0, 3.02, false))
    s.add(pbox(3, 0.9, 0.08, RAIL, 2.4, 3.9, 2.95, false)) // terrace glass rail
    return place(s, x, z, face, 9.6, 6.6)
  }

  /** A gameplay building with its door on +z: facade, optional shop front, awning, sign, flat or hipped roof. */
  const landmark = (o: { w: number; d: number; h: number; f: FacadeKind; roof: number; sign: string; signBg: string; shopfront?: boolean; hip?: boolean }) => {
    const s = new THREE.Group()
    s.add(fbox(o.w, o.h, o.d, facadeOf(o.f), 0, 0, 0))
    if (o.shopfront) s.add(fbox(o.w - 0.8, 3, 0.12, facadeOf('store'), 0, 0, o.d / 2 + 0.06, false))
    const rm = plainMat(o.roof, 0.6)
    if (o.hip) {
      s.add(pbox(o.w + 0.3, 0.25, o.d + 0.3, TRIM, 0, o.h, 0))
      s.add(hipRoof(o.w + 1, o.d + 1, 2.3, rm, 0, o.h + 0.25, 0))
    } else {
      s.add(pbox(o.w + 0.4, 0.4, o.d + 0.4, rm, 0, o.h, 0))
      s.add(pbox(o.w - 0.2, 0.04, o.d - 0.2, ROOFTOP, 0, o.h + 0.4, 0, false))
    }
    s.add(pbox(1.8, 2.6, 0.14, DOORM, 0, 0, o.d / 2 + 0.08, false))
    s.add(pbox(2.4, 0.2, 0.22, TRIM, 0, 2.6, o.d / 2 + 0.1, false))
    s.add(pbox(Math.min(o.w - 0.4, 3.6), 0.14, 1.1, rm, 0, 2.95, o.d / 2 + 0.55, false))
    s.add(signBoard(o.sign, o.signBg, Math.min(o.w - 0.6, o.sign.length * 0.75 + 1.6), 0.95, 0, Math.min(o.h - 1.05, 3.3), o.d / 2 + 0.14))
    return s
  }

  // ======================= terrain & sea =======================
  add(terrainMesh())

  // ======================= roads =======================
  for (const z of ST) {
    const half = Math.abs(z) === 58 ? 95.5 : 92
    add(slab('asphalt', half * 2, Y_ROAD, RH * 2, 0, 0, z))
  }
  for (const x of AV) {
    const len = Math.abs(x) === 92 ? 123 : 116
    add(slab('asphalt', RH * 2, Y_ROAD, len, x, 0, 0))
  }
  const mark = (w: number, d: number, x: number, z: number, c = WHITE) => flat(w, 0.03, d, c, x, Y_ROAD, z)
  for (const z of ST)
    for (let i = 0; i < AV.length - 1; i++) {
      const a = AV[i] + 7.5
      const b = AV[i + 1] - 7.5
      if (Math.abs(z) === 58) {
        mark(b - a, 0.16, (a + b) / 2, z - 0.22, YELLOW)
        mark(b - a, 0.16, (a + b) / 2, z + 0.22, YELLOW)
      } else for (let x = a; x + 2 <= b; x += 4.5) mark(2, 0.2, x + 1, z)
    }
  for (const x of AV)
    for (let j = 0; j < ST.length - 1; j++) {
      const a = ST[j] + 7.5
      const b = ST[j + 1] - 7.5
      if (Math.abs(x) === 92) {
        mark(0.16, b - a, x - 0.22, (a + b) / 2, YELLOW)
        mark(0.16, b - a, x + 0.22, (a + b) / 2, YELLOW)
      } else for (let z = a; z + 2 <= b; z += 4.5) mark(0.2, 2, x, z + 1)
    }
  // edge lines along every road
  for (const z of ST) mark(Math.abs(z) === 58 ? 189 : 182, 0.12, 0, z - RH + 0.3), mark(Math.abs(z) === 58 ? 189 : 182, 0.12, 0, z + RH - 0.3)
  // crosswalks on every arm of every junction
  for (const A of AV)
    for (const Z of ST) {
      const arms: [number, number][] = []
      if (A > -92) arms.push([-1, 0])
      if (A < 92) arms.push([1, 0])
      if (Z > -58) arms.push([0, -1])
      if (Z < 58) arms.push([0, 1])
      for (const [dx, dz] of arms)
        for (let k = -3; k <= 3; k++) {
          if (dx) mark(2.5, 0.45, A + dx * 5, Z + k * 0.95)
          else mark(0.45, 2.5, A + k * 0.95, Z + dz * 5)
        }
    }

  // ======================= sidewalks & block grounds =======================
  const GROUNDS: ('paver' | 'grass' | 'plaza')[][] = [
    ['paver', 'paver', 'paver', 'paver'],
    ['grass', 'plaza', 'plaza', 'paver'],
    ['grass', 'paver', 'paver', 'paver'],
  ]
  BX.forEach(([x0, x1], i) =>
    BZ.forEach(([z0, z1], j) => {
      const cx = (x0 + x1) / 2
      const cz = (z0 + z1) / 2
      add(slab(GROUNDS[j][i], x1 - x0, Y_G, z1 - z0, cx, 0, cz))
      add(slab('paver', x1 - x0 + 5, Y_G, 2.5, cx, 0, z0 - 1.25), slab('paver', x1 - x0 + 5, Y_G, 2.5, cx, 0, z1 + 1.25))
      add(slab('paver', 2.5, Y_G, z1 - z0, x0 - 1.25, 0, cz), slab('paver', 2.5, Y_G, z1 - z0, x1 + 1.25, 0, cz))
      // white kerb stones along the road edge
      for (const zz of [z0 - 2.55, z1 + 2.55]) flat(x1 - x0 + 5.1, Y_G + 0.02, 0.18, 0xe9e6df, cx, 0, zz)
      for (const xx of [x0 - 2.55, x1 + 2.55]) flat(0.18, Y_G + 0.02, z1 - z0, 0xe9e6df, xx, 0, cz)
    }),
  )
  // outer ring sidewalks; the south one is a wide waterfront promenade
  add(slab('paver', 196, Y_G, 2.5, 0, 0, -62.75), slab('promenade', 196, Y_G, 5, 0, 0, 64))
  add(slab('paver', 2.5, Y_G, 123, -96.75, 0, 0), slab('paver', 2.5, Y_G, 123, 96.75, 0, 0))

  // ======================= gameplay lots =======================
  const lot = (id: Place, label: string, door: { x: number; z: number }, lx: number, ly: number, lz: number, back = 1.8, w = 1.8, h = 2.6) => {
    // w and h are the real doorway, so the glowing frame hugs it (landmark doors are 1.8 x 2.6 m)
    // the doorway sits on the wall, `back` metres behind the spot where you stand to enter
    const len = Math.hypot(door.x - lx, door.z - lz) || 1
    const dx = (door.x - lx) / len
    const dz = (door.z - lz) / len
    const entrance = { x: door.x - dx * back, z: door.z - dz * back, rotY: Math.atan2(dx, dz), w, h }
    lots.push({ id, label, door, labelPos: { x: lx, y: ly, z: lz }, entrance })
    keep(door.x, door.z)
  }

  // ---- C0R1: home street (lawns) ----
  {
    const home = landmark({ w: 7, d: 6, h: 5.2, f: 'cream', roof: TERRACOTTA[0], sign: 'Home', signBg: '#e2483d', hip: true })
    const door = place(home, -75, 6, 'S', 7, 6) // door (-75, 10.8)
    lot('home', 'Home', door, -75, Y_G + 8.6, 6)
    add(slab('paver', 2, 0.13, 5, -75, 0, 11.5)) // front path
    add(slab('lot', 4, 0.13, 9, -67, 0, 9.5)) // driveway
    keep(-75, 15)
    keep(-67, 9.5)
    keep(-67, 15)
    house(-59, 6, 'S', 7, 6, 'sky', TERRACOTTA[1])
    house(-78, -7, 'N', 7, 6, 'orange', TERRACOTTA[2])
    house(-61, -7, 'N', 7, 6, 'mint', TERRACOTTA[3])
    // picket fences along the front lawns
    for (const [x0, x1] of [[-85.5, -78.5], [-71.5, -69.5], [-63, -55]] as const) {
      add(pbox(x1 - x0, 0.7, 0.1, TRIM, (x0 + x1) / 2, Y_G, 12.9, false))
      solid(x0, x1, 12.75, 13.05)
    }
    roundTree(-84, 1)
    roundTree(-53.5, 0)
    tree(-69.5, -1)
    tree(-84, 12)
    add(bench(-69.5, -4, true))
    solidC(-69.5, -4, 2.2, 0.7)
    for (const [x, z] of [[-83.5, -12], [-55, -12.5], [-55, 12]] as const) add(planter(x, z)), solidC(x, z, 1.8, 1.8, 0)
  }

  // ---- C1R1: leaderboard plaza with the fountain ----
  {
    const bx = -23
    const bz = -5
    const dark = plainMat(0x22253a, 0.5, 0.4)
    add(pbox(1, 4.2, 1, dark, bx - 7, Y_G, bz), pbox(1, 4.2, 1, dark, bx + 7, Y_G, bz))
    add(pbox(16, 6.4, 0.6, dark, bx, Y_G + 4.2, bz))
    const ranksMat = glowsAtNight(new THREE.MeshStandardMaterial({ map: ranksBoard(), emissiveMap: ranksBoard(), emissive: 0xffffff, roughness: 0.5 }), 0.9, 0.08)
    add(pbox(15.2, 5.6, 0.1, ranksMat, bx, Y_G + 4.6, bz + 0.36, false))
    add(pbox(16.6, 0.4, 0.9, plainMat(YELLOW, 0.5), bx, Y_G + 10.6, bz))
    for (const dx of [-5, 0, 5]) add(pbox(0.6, 0.4, 0.6, glowMat(0xfff3c4, 4, 0.5), bx + dx, Y_G + 11, bz + 0.2, false))
    solid(bx - 8.2, bx + 8.2, bz - 0.6, bz + 0.6)
    // winners' podium behind the board
    add(pbox(3, 1.6, 3, plainMat(GOLD, 0.3, 0.8), bx, Y_G, bz - 5), pbox(3, 1.1, 3, plainMat(0xc9d2dc, 0.3, 0.8), bx - 3.2, Y_G, bz - 5), pbox(3, 0.8, 3, plainMat(0xd08a4a, 0.3, 0.8), bx + 3.2, Y_G, bz - 5))
    solid(bx - 4.9, bx + 4.9, bz - 6.7, bz - 3.3)
    lot('leaderboard', 'Leaderboard', { x: bx, z: bz + 3.6 }, bx, Y_G + 12.4, bz, 3.2, 15.4, 6.6)
    keep(bx, 2)
    keep(bx, 10)
    // round fountain: stone basin, water, two tiers (the spray is animated below)
    const stone = plainMat(STONE, 0.8)
    const water = plainMat(0x4fd0e0, 0.04, 0.1)
    add(cyl(2.5, 2.6, 0.7, stone, -33, Y_G, 7, 28), cyl(2.2, 2.2, 0.08, water, -33, Y_G + 0.6, 7, 28, false))
    add(cyl(0.45, 0.6, 2.0, stone, -33, Y_G, 7, 12), cyl(1.3, 0.5, 0.35, stone, -33, Y_G + 2.0, 7, 16), cyl(1.1, 1.1, 0.06, water, -33, Y_G + 2.3, 7, 16, false))
    add(cyl(0.18, 0.28, 0.8, stone, -33, Y_G + 2.3, 7, 8))
    solidC(-33, 7, 5, 5)
    shop(-12, 7, 'S', 5, 4, 4.5, 'coral', ROOFS[3], 'Bets', '#1d1b3a', 0xffd166)
    for (const [x, z] of [[-38, -12], [-8, -12], [-38, 12], [-8, 12]] as const) add(planter(x, z)), solidC(x, z, 1.8, 1.8, 0)
    add(flag(-37, -3, 0xff6b57), flag(-9, -3, 0x1aa0b8), flag(-37, 2, 0xffd166), flag(-9, 2, 0x7b61ff))
    for (const [x, z] of [[-37, -3], [-9, -3], [-37, 2], [-9, 2]]) solidC(x, z, 0.2, 0.2, 0.1)
    for (const x of [-30, -16]) add(bench(x, 4, true)), solidC(x, 4, 2.2, 0.7)
    for (const x of [-27.5, -36.5]) add(bench(x, 10.5, true)), solidC(x, 10.5, 2.2, 0.7)
    roundTree(-38, -8)
    roundTree(-8, -8)
    roundTree(-37.5, 7)
    roundTree(-28.5, 12)
  }

  // ---- C2R1: the exclusive city centre (fenced, gated) ----
  {
    const stone = plainMat(STONE, 0.8)
    const gold = plainMat(GOLD, 0.3, 0.85)
    const iron = plainMat(0x1d1b2a, 0.4, 0.6)
    const fence = (x0: number, z0: number, x1: number, z1: number) => {
      const alongX = z0 === z1
      const len = Math.abs(x1 - x0) + Math.abs(z1 - z0)
      const cx = (x0 + x1) / 2
      const cz = (z0 + z1) / 2
      add(pbox(alongX ? len : 0.4, 0.7, alongX ? 0.4 : len, stone, cx, Y_G, cz))
      add(pbox(alongX ? len : 0.16, 0.16, alongX ? 0.16 : len, gold, cx, Y_G + 2.4, cz, false))
      const posts = Math.max(1, Math.round(len / 2.4))
      for (let k = 0; k <= posts; k++) add(pbox(0.32, 2.7, 0.32, iron, x0 + ((x1 - x0) * k) / posts, Y_G, z0 + ((z1 - z0) * k) / posts))
      const bars = Math.round(len / 0.6)
      for (let k = 1; k < bars; k++) add(pbox(0.08, 1.7, 0.08, iron, x0 + ((x1 - x0) * k) / bars, Y_G + 0.7, z0 + ((z1 - z0) * k) / bars, false))
      solid(Math.min(x0, x1) - 0.3, Math.max(x0, x1) + 0.3, Math.min(z0, z1) - 0.3, Math.max(z0, z1) + 0.3)
    }
    fence(6.5, -13.5, 39.5, -13.5)
    fence(6.5, -13.5, 6.5, 13.5)
    fence(39.5, -13.5, 39.5, 13.5)
    fence(6.5, 13.5, 19.5, 13.5)
    fence(26.5, 13.5, 39.5, 13.5)
    const lightMat = glowMat(centreUnlocked ? GREEN : RED, 4, 1.4)
    for (const x of [19.5, 26.5]) {
      add(pbox(1.3, 4.4, 1.3, stone, x, Y_G, 13.5), pbox(0.7, 0.7, 0.7, lightMat, x, Y_G + 4.4, 13.5, false))
      solidC(x, 13.5, 1.3, 1.3)
    }
    add(pbox(8.4, 0.9, 1.0, iron, 23, Y_G + 5.1, 13.5))
    add(signBoard('City Centre', '#1d1b3a', 6.8, 0.8, 23, Y_G + 5.15, 14.08, '#ffd166'))
    if (centreUnlocked) {
      // leaves swung inward, green
      add(pbox(0.2, 2.4, 2.8, plainMat(GREEN, 0.5), 20.4, Y_G + 0.1, 12.0), pbox(0.2, 2.4, 2.8, plainMat(GREEN, 0.5), 25.6, Y_G + 0.1, 12.0))
    } else {
      add(pbox(2.85, 2.4, 0.22, plainMat(RED, 0.5), 21.6, Y_G + 0.1, 13.5), pbox(2.85, 2.4, 0.22, plainMat(RED, 0.5), 24.4, Y_G + 0.1, 13.5))
      add(pbox(5.6, 0.25, 0.3, plainMat(WHITE, 0.5), 23, Y_G + 1.3, 13.5, false))
      solid(19.5, 26.5, 13.0, 14.0) // locked gate blocks the gap
    }
    lot('centre', 'City Centre', { x: 23, z: 15.3 }, 23, Y_G + 7.8, 13.5, 1.6, 5.8, 3.4)
    keep(23, 17)
    // the tallest towers on the island
    tower(13, -7, 8, 8, 40, 'glassDark', { set: 0.72, crown: GOLD, spire: true, led: 0xffd98a })
    tower(32, -6, 10, 10, 36, 'glassGold', { set: 0.6, crown: 0x2a2f3a, heli: true, led: 0xffd98a })
    tower(32, 7, 8, 6, 30, 'glassBlue', { crown: GOLD })
    tower(12, 6, 7, 7, 32, 'glassTeal', { set: 0.7, crown: GOLD, spire: true })
    // golden statue
    add(pbox(3, 1.2, 3, stone, 23, Y_G, 1), pbox(1, 1.6, 0.6, gold, 23, Y_G + 1.2, 1), pbox(0.7, 0.7, 0.7, gold, 23, Y_G + 2.8, 1))
    add(pbox(0.3, 1.3, 0.3, gold, 23.6, Y_G + 2.4, 1), pbox(0.9, 0.9, 0.2, gold, 23.6, Y_G + 3.7, 1))
    solidC(23, 1, 3, 3)
    for (const [x, z] of [[19, 10], [27, 10], [21, -8], [25, -8]] as const) add(planter(x, z)), solidC(x, z, 1.8, 1.8, 0)
  }

  // ---- C3R1: Neon Strip resort hotel + parking lot ----
  {
    add(fbox(11, 26, 22, facadeOf('glassSky'), 79, Y_G, 0))
    add(pbox(11.4, 0.5, 22.4, plainMat(0x2a2f3a, 0.4, 0.5), 79, Y_G + 26, 0), pbox(6, 2, 10, plainMat(0x2a2f3a, 0.4, 0.5), 79, Y_G + 26.5, 2))
    add(pbox(11.5, 0.12, 22.5, glowMat(NEON_PINK, 3.5, 0.6), 79, Y_G + 26.3, 0, false))
    add(pbox(5, 0.3, 4, plainMat(POOL, 0.05, 0.1), 79, Y_G + 26.5, -7, false))
    // vertical neon bars on the street face
    for (const z of [-10.6, 10.6]) add(pbox(0.25, 22, 0.25, glowMat(NEON_CYAN, 3.5, 0.6), 73.4, Y_G + 2, z, false))
    solidC(79, 0, 11.4, 22.4, 0)
    add(fbox(3, 4.5, 12, facadeOf('store'), 72, Y_G, 0), pbox(3.4, 0.35, 12.4, TRIM, 72, Y_G + 4.5, 0))
    solidC(72, 0, 3, 12)
    add(pbox(4, 0.35, 8, TRIM, 68.5, Y_G + 4.2, 0), pbox(4.05, 0.1, 8.05, glowMat(NEON_PINK, 3, 0.5), 68.5, Y_G + 4.3, 0, false))
    roofSign('Hotel', '#1aa0b8', '#ffffff', 79, Y_G + 28.5, 2, 8, 2.2, -Math.PI / 2)
    // lot
    add(slab('lot', 15, 0.13, 27, 60.5, 0, 0))
    for (const rx of [56.5, 64.8]) for (let zb = -12.25; zb <= 12.3; zb += 3.5) flat(3.6, 0.03, 0.12, WHITE, rx, 0.13, zb) // on top of the 0.13 lot patch
    keep(56.5, 3.5)
    keep(64.8, -10.5)
    keep(50.6, 0)
    staticCar('coupe', 56.5, -10.5, Math.PI / 2, 0.13)
    staticCar('suv', 56.5, -3.5, Math.PI / 2, 0.13)
    staticCar('scoot', 56.5, 7, Math.PI / 2, 0.13)
    staticCar('super', 64.8, -7, -Math.PI / 2, 0.13)
    staticCar('coupe', 64.8, 10.5, -Math.PI / 2, 0.13)
    tree(85, -12.5)
    tree(85, 12.5)
    // NEON STRIP gantry over the street into the east blocks
    const iron = plainMat(0x22253a, 0.4, 0.6)
    for (const z of [15.4, 24.6]) add(pbox(0.5, 6.4, 0.5, iron, 69, Y_G, z)), solidC(69, z, 0.5, 0.5, 0.1), keep(69, z)
    add(pbox(0.6, 0.6, 9.8, iron, 69, Y_G + 6.4, 20))
    const neon = signBoard('Neon Strip', '#140c2a', 7.4, 1.5, 0, 0, 0, '#ff5fc0')
    neon.position.set(69, Y_G + 7.0 + 0.75, 20)
    neon.rotation.y = -Math.PI / 2
    add(neon)
    const neon2 = neon.clone()
    neon2.rotation.y = Math.PI / 2
    add(neon2)
    add(pbox(0.1, 0.1, 7.8, glowMat(NEON_CYAN, 4, 1), 68.6, Y_G + 8.75, 20, false), pbox(0.1, 0.1, 7.8, glowMat(NEON_CYAN, 4, 1), 69.4, Y_G + 8.75, 20, false))
  }

  // ---- C0R0 / C1R0: apartments, the arena, mart and burger on the north side ----
  {
    const t1 = apt(-79, -39, 12, 18, 15, 'pink', ROOFS[0])
    roofSign('Yes or No?', '#ff6b57', '#ffffff', -79, t1, -33, 7, 2.4, 0)
    apt(-62, -45, 15, 10, 12, 'mint', ROOFS[2])
    const arena = shop(-62, -30, 'S', 12, 6, 4.5, 'pink', ROOFS[1], 'The Arena', '#9945ff', 0xff4fd8)
    lot('arena', 'The Arena', arena, -62, Y_G + 6, -30, 1.8, SHOP_DOOR_W, SHOP_DOOR_H)
    add(pbox(12.5, 0.12, 0.12, glowMat(0xc06bff, 3.5, 0.6), -62, Y_G + 4.75, -26.75, false))
    tree(-56, -37.5)
    tree(-67.5, -37.5)
    const t2 = apt(-32, -44, 12, 12, 18, 'cream', ROOFS[3])
    roofSign('BTC 100K?', '#1d1b3a', '#ffd166', -32, t2, -40, 8, 2.4, 0)
    apt(-15, -44, 12, 12, 14, 'orange', ROOFS[1])
    const mart = shop(-31, -30, 'S', 12, 6, 4.5, 'mint', ROOFS[2], 'Corner Mart', '#2f8f5b', 0xffd166)
    lot('mart', 'Corner Mart', mart, -31, Y_G + 6, -30, 1.8, SHOP_DOOR_W, SHOP_DOOR_H)
    const wagie = shop(-15, -30, 'S', 12, 6, 4.5, 'yellow', ROOFS[3], 'Wagie Burger', '#e2483d', 0xffc21a)
    lot('burger', 'Wagie Burger', wagie, -15, Y_G + 6, -30, 1.8, SHOP_DOOR_W, SHOP_DOOR_H)
  }

  // ---- C2R0 / C3R0: downtown ----
  {
    tower(14, -44, 10, 10, 28, 'glassBlue', { set: 0.7, spire: true })
    tower(31, -45, 12, 9, 22, 'glassTeal', { crown: 0x17524c })
    tower(14, -31, 9, 7, 14, 'glassSky', { crown: ROOFS[2] })
    tower(31, -32, 12, 8, 18, 'glassSky', { crown: GOLD, led: 0xffd98a })
    const t = tower(61, -42, 10, 14, 26, 'glassGold', { set: 0.65, crown: 0x6b4f12, led: 0xffd98a })
    roofSign('Betropolis', '#1d1b3a', '#ffd166', 61, t - 1.6, -37.6, 6.4, 1.6, 0) // front edge of the setback roof, clear of the crown block
    tower(78, -45, 12, 10, 20, 'glassBlue', { podium: true, crown: ROOFS[3] })
    tower(78, -30.5, 12, 6, 12, 'glassTeal', { crown: ROOFS[3] })
    // the Stock Exchange (stands where the sculpture plaza was): portico, LED ticker, bull on the steps
    const sx = stockExchange()
    const sxDoor = place(sx.group, 61, -30.5, 'S', sx.w, sx.d) // door (61, -25.2)
    solidC(61 + sx.bull.x, -30.5 + sx.bull.z, sx.bull.w, sx.bull.d, 0.1)
    solidC(61, -30.5 + 3.6, sx.w, 0.9, 0) // the columns stand a little proud of the footprint
    // the doorway is on the front wall behind the columns, so the glowing frame sits further back than the stand point
    lot('exchange', 'Stock Exchange', sxDoor, 61, Y_G + 13.2, -30.5, sx.d / 2 + 1.8 - 3.0, EXCHANGE_DOOR.w, EXCHANGE_DOOR.h + 0.4)
    for (const [x, z] of [[22.5, -38], [22.5, -48], [69, -32], [53.5, -27.5]] as const) add(planter(x, z)), solidC(x, z, 1.8, 1.8, 0)
  }

  // ---- C0R2: villas ----
  {
    villa(-77, 32, 'N')
    villa(-61, 32, 'N')
    villa(-77, 46, 'S')
    villa(-61, 46, 'S')
    for (const x of [-77, -61]) {
      add(slab('paver', 5.6, 0.13, 3.2, x, 0, 38.2))
      add(pbox(5, 0.16, 2.6, plainMat(POOL, 0.04, 0.1), x, 0, 38.2, false))
      solidC(x, 38.2, 5.6, 3.2, 0)
    }
    add(slab('lot', 3, 0.13, 26, -69, 0, 39)) // shared driveway
    keep(-69, 40)
    keep(-69, 25)
    tree(-84.5, 39)
    tree(-53.5, 39)
    roundTree(-84.5, 28)
    roundTree(-53.5, 50)
  }

  // ---- C1R2: shopping street (Threads) + apartments ----
  {
    const threads = landmark({ w: 11, d: 9, h: 6, f: 'pink', roof: 0xb5338a, sign: 'Threads', signBg: '#b5338a', shopfront: true })
    const door = place(threads, -32, 32, 'N', 11, 9) // door (-32, 25.7)
    lot('clothing', 'Threads', door, -32, Y_G + 8.4, 32)
    shop(-21, 31.5, 'N', 8, 8, 5, 'teal', ROOFS[3], 'Surf', '#1aa0b8', 0xffd166)
    shop(-11.5, 31.5, 'N', 7, 8, 6, 'sky', ROOFS[2], 'Tech', '#2d6cdf', 0xf4efe6)
    apt(-31, 45, 16, 9, 12, 'lav', ROOFS[0])
    apt(-14, 45, 12, 9, 15, 'coral', ROOFS[3])
  }

  // ---- C2R2: Motors dealership + petrol station ----
  {
    const s = new THREE.Group()
    const W = 14
    const D = 10
    const H = 6
    const frame = plainMat(0x22253a, 0.35, 0.6)
    s.add(pbox(W, 0.12, D, plainMat(0xf4f4f4, 0.2), 0, 0, 0, false))
    s.add(pbox(W, H, 0.3, plainMat(0xe3eef5, 0.6), 0, 0, -D / 2 + 0.15))
    s.add(box(W - 0.1, H, D - 0.1, 0xbfe9f7, 0, 0, 0, { material: new THREE.MeshStandardMaterial({ color: 0xbfe9f7, transparent: true, opacity: 0.28, roughness: 0.04, metalness: 0.2, depthWrite: false }), shadow: false, outline: false }))
    s.add(pbox(W + 0.8, 0.6, D + 0.8, plainMat(0x2d6cdf, 0.5), 0, H, 0))
    s.add(pbox(W + 0.86, 0.1, D + 0.86, glowMat(0x8fd0ff, 3, 0.2), 0, H + 0.25, 0, false))
    for (let k = 0; k <= 4; k++) s.add(pbox(0.24, H, 0.24, frame, -W / 2 + (k * W) / 4, 0, D / 2))
    for (const sx of [-1, 1]) s.add(pbox(0.24, H, 0.24, frame, (sx * W) / 2, 0, -D / 2 + 0.3))
    s.add(pbox(2.6, 0.24, 0.3, frame, 0, 2.6, D / 2), pbox(0.2, 2.6, 0.3, frame, -1.3, 0, D / 2), pbox(0.2, 2.6, 0.3, frame, 1.3, 0, D / 2))
    s.add(pbox(9, 1.8, 0.4, frame, 0, H + 0.6, D / 2 - 0.2))
    s.add(signBoard('Motors', '#2d6cdf', 8.4, 1.4, 0, H + 0.8, D / 2 + 0.06))
    const c1 = car('super')
    c1.position.set(-3, 0.12, 0)
    c1.rotation.y = 0.8
    const c2 = car('coupe')
    c2.position.set(3.2, 0.12, -1)
    c2.rotation.y = -0.7
    s.add(c1, c2, pbox(4, 0.1, 4, plainMat(0xdedede, 0.3, 0.5), -3, 0.12, 0, false))
    const door = place(s, 15, 40, 'N', W, D, 1.6) // door (15, 33.4)
    lot('dealership', 'Motors', door, 15, Y_G + 9.6, 40, 1.6, 2.4, 2.6) // the opening between the glass frame posts
    apt(15, 48.5, 13, 4.5, 8, 'white', ROOFS[2], -1, false)
    add(slab('lot', 16, 0.13, 8, 15, 0, 30.5))
    staticCar('suv', 19.5, 30, 0.5, 0.13)
    keep(10.5, 30)
    keep(12, 25)
    keep(15, 25)
    add(flag(7.5, 27, 0x2d6cdf), flag(22.5, 27, 0xffd166))
    solidC(7.5, 27, 0.2, 0.2, 0.1)
    solidC(22.5, 27, 0.2, 0.2, 0.1)
    // petrol station
    add(slab('lot', 14, 0.13, 13, 32.5, 0, 33))
    add(pbox(13, 0.8, 9, plainMat(RED, 0.5), 32.5, Y_G + 4.5, 33), pbox(12.6, 0.2, 8.6, glowMat(0xffffff, 2.2, 0.3), 32.5, Y_G + 4.3, 33, false))
    for (const [x, z] of [[27, 29.5], [38, 29.5], [27, 36.5], [38, 36.5]] as const) add(pbox(0.5, 4.5, 0.5, TRIM, x, Y_G, z)), solidC(x, z, 0.5, 0.5, 0.1)
    for (const x of [29.5, 35.5]) add(fuelPump(x, 33)), solidC(x, 33, 1.0, 3.4, 0.1)
    keep(32.5, 33)
    keep(29, 25)
    keep(36, 25)
    shop(32.5, 46, 'N', 10, 6, 4.5, 'cream', RED, 'Fuel', '#e2483d', RED)
    add(pbox(0.8, 6, 0.8, plainMat(0x22253a, 0.5, 0.5), 38.6, Y_G, 27.6), pbox(2.4, 1.8, 0.5, plainMat(RED, 0.5), 38.6, Y_G + 4.4, 27.6))
    add(signBoard('Fuel', '#e2483d', 2.2, 1.1, 38.6, Y_G + 4.7, 27.9))
    solidC(38.6, 27.6, 0.8, 0.8)
  }

  // ---- C3R2: The Dive + fish shop + apartments (Neon Strip) ----
  {
    const bar = landmark({ w: 10, d: 8, h: 4.5, f: 'plum', roof: 0xff9f43, sign: 'The Dive', signBg: '#ff9f43' })
    const door = place(bar, 62, 46, 'S', 10, 8) // door (62, 51.8)
    lot('bar', 'The Dive', door, 62, Y_G + 7, 46)
    add(pbox(10.4, 0.2, 0.2, glowMat(NEON_PINK, 4, 0.8), 62, Y_G + 4.95, 50.25, false))
    for (const x of [56.9, 67.1]) add(pbox(0.16, 4.4, 0.16, glowMat(NEON_CYAN, 4, 0.8), x, Y_G + 0.1, 50.1, false))
    for (const z of [44, 47.5]) {
      add(pbox(1, 0.8, 1, plainMat(DECK, 0.7), 54, Y_G, z), pbox(0.5, 0.5, 0.5, plainMat(0x3a3a50, 0.6), 54, Y_G, z + 0.9, false))
      solidC(54, z, 1, 1)
    }
    shop(78, 46, 'S', 9, 8, 5, 'yellow', ROOFS[2], 'Fish', '#2d6cdf', 0xf4efe6)
    apt(62, 32, 14, 9, 13, 'coral', ROOFS[3], -1)
    apt(79, 32, 10, 9, 10, 'teal', ROOFS[0], -1)
    keep(70.4, 40)
    keep(70.4, 53.4)
  }

  // ======================= beaches, promenade, marina, beach club =======================
  {
    // promenade benches + lamps (sea side of the wide south sidewalk) and a white sea rail with gaps to the beach
    for (let x = -88; x <= 88; x += 16) {
      if (Math.abs(x - 64) < 5) continue
      add(bench(x, 65.6, true))
      solidC(x, 65.6, 2.2, 0.7)
      if (x + 8 <= 88 && Math.abs(x + 8 - 64) > 4) lamp(x + 8, 65.8, 0, -1)
    }
    for (let x0 = -96; x0 < 96; x0 += 16) {
      const a = x0 + 2.2
      const b = Math.min(96, x0 + 13.8)
      if (b <= a || (a < 67 && b > 61)) continue
      add(pbox(b - a, 0.12, 0.14, TRIM, (a + b) / 2, Y_G + 0.95, 66.35, false))
      for (let px = a; px <= b + 0.01; px += (b - a) / Math.round((b - a) / 1.6)) add(pbox(0.14, 0.95, 0.14, TRIM, px, Y_G, 66.35, false))
      solid(a, b, 66.2, 66.5)
    }
    // marina: boardwalk, piers, pilings, arch
    add(slab('promenade', 4, 0.1, 5.5, 64, 0, 69.25))
    for (const D of DECKS) add(slab('deck', D.x1 - D.x0, 0.4, D.z1 - D.z0, (D.x0 + D.x1) / 2, Y_G - 0.4, (D.z0 + D.z1) / 2, true))
    const pile = plainMat(PILE, 0.85)
    for (const px of PIER_X) for (const z of [80, 84.5, 89, 93.5]) for (const sx of [-1, 1]) add(cyl(0.22, 0.22, 2.1, pile, px + sx * 1.75, -1.6, z, 7, false))
    for (const px of PIER_X) for (const z of [82, 91]) for (const sx of [-1, 1]) add(cyl(0.12, 0.14, 0.35, plainMat(0x30333d, 0.4, 0.6), px + sx * 1.3, Y_G, z, 8, false)) // bollards
    for (const px of PIER_X) lamp(px - 1.2, 95, 1, 0)
    for (const x of [61.4, 66.6]) add(pbox(0.5, 3.8, 0.5, plainMat(DECK, 0.7), x, Y_G, 72.6)), solidC(x, 72.6, 0.5, 0.5, 0.1)
    add(pbox(5.8, 0.8, 0.5, plainMat(DECK, 0.7), 64, Y_G + 3.8, 72.6))
    const ms = signBoard('Marina', '#1aa0b8', 4.4, 0.7, 0, 0, 0)
    ms.position.set(64, Y_G + 3.85 + 0.35, 72.3)
    ms.rotation.y = Math.PI
    add(ms)
    add(fbox(3, 2.6, 3, facadeOf('white'), 83.5, Y_G, 74.5), pbox(3.6, 0.4, 3.6, plainMat(0x1aa0b8, 0.5), 83.5, Y_G + 2.6, 74.5))
    solidC(83.5, 74.5, 3, 3)
    // beach club on the west beach
    add(slab('deck', 9, 0.12, 22, -103.5, 0, 29))
    add(pbox(6, 0.16, 5, plainMat(POOL, 0.04, 0.1), -103.5, 0, 23, false))
    solidC(-103.5, 23, 6, 5, 0)
    add(pbox(3.5, 2.6, 3, plainMat(DECK, 0.7), -105.5, 0.12, 35), hipRoof(4.6, 4.2, 1.4, plainMat(0xd9b45a, 0.9), -105.5, 2.72, 35))
    const cs = signBoard('Beach Club', '#ff6b57', 3.8, 0.7, 0, 0, 0)
    cs.position.set(-103.68, 1.9 + 0.35, 35)
    cs.rotation.y = Math.PI / 2
    add(cs)
    solidC(-105.5, 35, 3.5, 3)
    for (const [z, c] of [[28, 0xff6b57], [31.5, 0x1aa0b8], [35, 0xffd166]] as const) {
      add(umbrella(-100.8, z, c), lounger(-102.4, z, 0xffffff))
      solidC(-100.8, z, 0.2, 0.2, 0.1)
    }
    add(flag(-99.6, 19, 0xff6b57), flag(-99.6, 39, 0x1aa0b8))
    solidC(-99.6, 19, 0.2, 0.2, 0.1)
    solidC(-99.6, 39, 0.2, 0.2, 0.1)
    // lighthouse on the rocky east islet
    {
      const [lx, lz] = [ISLETS[2][0], ISLETS[2][1]]
      const ly = groundHeight(lx, lz) - 0.3
      const white = plainMat(WHITE, 0.5)
      const red = plainMat(RED, 0.5)
      add(cyl(2.4, 2.8, 1.2, plainMat(STONE, 0.9), lx, ly, lz, 10), cyl(1.5, 1.8, 4, white, lx, ly + 1.2, lz, 12), cyl(1.3, 1.5, 3, red, lx, ly + 5.2, lz, 12), cyl(1.15, 1.3, 3, white, lx, ly + 8.2, lz, 12))
      add(cyl(1.0, 1.0, 1.5, glowMat(0xfff3c4, 6, 0.8), lx, ly + 11.2, lz, 10, false), cyl(0.2, 1.5, 1.1, red, lx, ly + 12.7, lz, 10))
    }
    // lifeguards, volleyball
    for (const [x, z] of [[0, -69], [104, 20], [-30, 70.5]] as const) add(lifeguardTower(x, z)), solidC(x, z, 2.2, 2.2)
    add(box(0.2, 2.6, 0.2, WHITE, -44, 0, -69.5), box(0.2, 2.6, 0.2, WHITE, -36, 0, -69.5), box(8, 0.9, 0.06, WHITE, -40, 1.6, -69.5, { shadow: false }))
    solidC(-44, -69.5, 0.2, 0.2, 0.1)
    solidC(-36, -69.5, 0.2, 0.2, 0.1)
    // umbrellas + loungers scattered on the sand
    const spots: [number, number][] = []
    for (let x = -88; x <= 88; x += 9) spots.push([x + (r() - 0.5) * 3, -68.5 + (r() - 0.5) * 3])
    for (let x = -88; x <= 36; x += 9) spots.push([x + (r() - 0.5) * 3, 70 + (r() - 0.5) * 3])
    for (let z = -54; z <= 54; z += 9) spots.push([103.5 + (r() - 0.5) * 3, z + (r() - 0.5) * 3])
    for (let z = -54; z <= 54; z += 9) spots.push([-103.5 + (r() - 0.5) * 3, z + (r() - 0.5) * 3])
    for (const [x, z] of spots) {
      if (Math.abs(x + 40) < 6 && z < 0) continue // volleyball
      if (Math.abs(x) < 5 && z < -60) continue
      if (Math.abs(x + 30) < 5 && z > 60) continue
      if (x > 98 && Math.abs(z - 20) < 5) continue
      if (x < -98 && z > 14 && z < 44) continue // beach club
      if (coast(x, z) > -3.5 || isHill(x, z)) continue
      add(umbrella(x, z, BRIGHT[Math.floor(r() * BRIGHT.length)]))
      solidC(x, z, 0.2, 0.2, 0.1)
      const side = r() < 0.5 ? -1 : 1
      add(lounger(x + side * 1.3, z, r() < 0.5 ? 0xffffff : 0xffd166))
      if (r() < 0.5) flat(0.9, 0.04, 1.8, BRIGHT[Math.floor(r() * BRIGHT.length)], x - side * 1.4, 0, z)
    }
  }

  // ======================= street furniture =======================
  {
    const near = (x: number, z: number) => clear.some((p) => Math.hypot(p.x - x, p.z - z) < 3.2)
    const prop = (x: number, z: number, ax: number, az: number, kind: 'lamp' | 'palm') => {
      if (near(x, z)) return
      if (kind === 'lamp') lamp(x, z, ax, az)
      else tree(x, z)
    }
    for (const Z of ST)
      for (let i = 0; i < AV.length - 1; i++)
        for (const s of [-1, 1]) {
          if ((Z === -58 && s === -1) || (Z === 58 && s === 1)) continue
          let k = 0
          for (let x = AV[i] + 9.5; x <= AV[i + 1] - 9.5; x += 7) prop(x, Z + s * KERB, 0, -s, k++ % 2 ? 'palm' : 'lamp')
        }
    for (const X of AV)
      for (let j = 0; j < ST.length - 1; j++)
        for (const s of [-1, 1]) {
          if ((X === -92 && s === -1) || (X === 92 && s === 1)) continue
          let k = 0
          for (let z = ST[j] + 9.5; z <= ST[j + 1] - 9.5; z += 7) prop(X + s * KERB, z, -s, 0, k++ % 2 ? 'palm' : 'lamp')
        }
    // beach side of the coastal road: a continuous line of palms, lamps in between
    for (let x = -90; x <= 90; x += 9) {
      prop(x, -58 - KERB, 0, 1, 'palm')
      if (Math.abs(x - 64) > 4) prop(x, 58 + KERB, 0, -1, 'palm')
    }
    for (let z = -54; z <= 54; z += 9) {
      prop(-92 - KERB, z, 1, 0, 'palm')
      prop(92 + KERB, z, -1, 0, 'palm')
    }
    for (let x = -85.5; x <= 85.5; x += 18) prop(x, -58 - KERB, 0, 1, 'lamp')
    for (let z = -49.5; z <= 49.5; z += 18) prop(-92 - KERB, z, 1, 0, 'lamp'), prop(92 + KERB, z, -1, 0, 'lamp')
    // traffic lights at the cross junctions
    for (const A of [-46, 0, 46])
      for (const Z of [-20, 20]) {
        add(trafficLight(A + KERB, Z + KERB, -1, 0), trafficLight(A - KERB, Z - KERB, 1, 0))
        solidC(A + KERB, Z + KERB, 0.3, 0.3, 0.1)
        solidC(A - KERB, Z - KERB, 0.3, 0.3, 0.1)
      }
    // litter bins beside the promenade benches
    const bin = plainMat(0x2f6f5a, 0.5, 0.3)
    for (let x = -86.6; x <= 90; x += 16) if (Math.abs(x - 64) > 6) add(cyl(0.28, 0.24, 0.85, bin, x, Y_G, 65.6, 8)), solidC(x, 65.6, 0.6, 0.6, 0)
  }

  // ======================= nature beyond the streets =======================
  {
    // beach palms in loose clumps and palms on the islets
    const rr = rng(77)
    for (let k = 0; k < 260; k++) {
      const x = (rr() - 0.5) * 250
      const z = (rr() - 0.5) * 180
      const d = coast(x, z)
      if (d > -3 || d < -16 || isHill(x, z)) continue
      if (Math.abs(x) < 99 && Math.abs(z) < 67) continue // streets and sidewalks
      if (x < -98 && z > 14 && z < 44) continue // beach club
      if (x > 40 && x < 90 && z > 64) continue // marina
      if (blockers.some((b) => x > b.x0 - 1.5 && x < b.x1 + 1.5 && z > b.z0 - 1.5 && z < b.z1 + 1.5)) continue
      tree(x, z, 0)
    }
    for (const [ix, iz, ir] of ISLETS) {
      if (ix === ISLETS[2][0]) continue
      for (let k = 0; k < Math.round(ir / 2.5); k++) {
        const a = rr() * Math.PI * 2
        const rad = rr() * ir * 0.55
        const x = ix + Math.cos(a) * rad
        const z = iz + Math.sin(a) * rad
        palmSpots.push({ x, z, y: groundHeight(x, z) - 0.2, rot: rr() * 6, s: 0.7 + rr() * 0.4 })
      }
    }
    // forest on the hills (no shadows: they are far from the streets)
    const forest: Spot[] = []
    for (let x = -110; x <= 110; x += 4.2)
      for (let z = -152; z <= -78; z += 4.2) {
        const px = x + (rr() - 0.5) * 3.4
        const pz = z + (rr() - 0.5) * 3.4
        const h = hillHeight(px, pz)
        if (h < 1.2 || h > 27 || coast(px, pz) > -1) continue
        const slope = Math.abs(hillHeight(px + 1, pz) - h) + Math.abs(hillHeight(px, pz + 1) - h)
        if (slope > 1.3 || rr() < 0.18) continue
        forest.push({ x: px, z: pz, y: groundHeight(px, pz) - 0.6, rot: rr() * 6, s: 0.9 + rr() * 0.7 })
      }
    // coast rocks: around the hills' shore, the island corners, the islets and the marina breakwater
    const stones: Spot[] = []
    for (let k = 0; k < 2600 && stones.length < 170; k++) {
      const x = (rr() - 0.5) * 380
      const z = -175 + rr() * 320
      const d = coast(x, z)
      if (d < -0.8 || d > 2.2) continue
      const north = z < -72
      const corner = Math.abs(x) > 96 && Math.abs(z) > 54
      const islet = ISLETS.some(([ix, iz, ir]) => Math.hypot(x - ix, z - iz) < ir + 4)
      if (!(north || corner || islet) || rr() < 0.3) continue
      const s = 0.8 + rr() * 1.6
      stones.push({ x, z, y: -0.5, rot: rr() * 6, s })
      if (d < 1) solidC(x, z, s * 1.6, s * 1.6, 0)
    }
    for (let k = 0; k < 28; k++) {
      const t = k / 27
      stones.push({ x: 36 + t * 62, z: 99 + Math.sin(t * Math.PI) * 6, y: -0.7, rot: rr() * 6, s: 1.3 + rr() * 0.8 })
    }
    for (let k = 0; k < 40; k++) {
      const a = rr() * Math.PI * 2
      const rad = rr() * 7
      const x = 62 + Math.cos(a) * rad
      const z = -122 + Math.sin(a) * rad
      stones.push({ x, z, y: groundHeight(x, z) - 0.8, rot: rr() * 6, s: 1.5 + rr() * 2.2 })
    }
    add(roundTrees(forest, false, 0))
    add(rocks(stones))
  }

  // ======================= bake everything static =======================
  const baked = bakeStatic(g)
  collapseBaked(baked)
  collapsePlain(baked)
  add(palms(palmSpots), roundTrees(treeSpots), lamps(lampSpots))

  // ======================= dynamic: sea, traffic, pedestrians, boats, fountain =======================
  const { sea, uniforms: seaU } = seaMesh(waterNormals())
  g.add(sea)

  const agents: Agent[] = [] // boats cruising round the island
  const bubbles = shoutBubbles(g)
  const traffic = new Traffic(blockers, bubbles.shout)
  const ring: [number, number][] = [[-92, -58], [92, -58], [92, 58], [-92, 58]]
  const inner: [number, number][] = [[-46, -20], [46, -20], [46, 20], [-46, 20]]
  const loops = [
    { path: laneLoop(ring, 1.75, 6), n: 4, v: 9 },
    { path: laneLoop([...ring].reverse(), 1.75, 6), n: 4, v: 9 },
    { path: laneLoop(inner, 1.75, 5), n: 2, v: 7.5 },
    { path: laneLoop([...inner].reverse(), 1.75, 5), n: 2, v: 7.5 },
  ]
  // a handful of everyday looks for drivers and pedestrians (the rivals plus a few locals)
  const looks: Look[] = [...RIVALS.map((x) => x.look)]
  const lr = rng(77)
  const pick = <T,>(arr: readonly T[]) => arr[Math.floor(lr() * arr.length)]
  while (looks.length < 8) looks.push({ skin: pick(SKINS), hair: pick(HAIRS), hairColor: pick(HAIR_COLORS), face: pick(FACES), outfit: pick(OUTFITS).id, hat: 'none' })
  const ids = ['scoot', 'coupe', 'suv', 'super']
  let ci = 0
  loops.forEach((L, li) => {
    for (let k = 0; k < L.n; k++) {
      const id = ids[ci % ids.length]
      const c = bakedCar(id)
      c.userData.dynamic = true
      c.position.y = Y_ROAD
      const li2 = (ci * 3 + 1) % looks.length
      c.add(seatedDriver(looks[li2], `l${li2}`, id)) // every car has someone behind the wheel
      ci++
      const { hw, hl } = carHalf(id)
      traffic.addCar(c, L.path, li, ((k + r() * 0.3) / L.n) * L.path.len, L.v, hw, hl)
      g.add(c)
    }
  })

  // pedestrians: two per block going opposite ways round it, plus two loops that cross a street
  interface PedRec { p: Ped; rig: CharacterRig; procedural: THREE.Object3D[]; look: number; body: GlbBody | null }
  const peds: PedRec[] = []
  const blockRect = (i0: number, i1: number, j0: number, j1: number, e: number, dir: number) => {
    const [x0, x1] = [BX[i0][0], BX[i1][1]]
    const [z0, z1] = [BZ[j0][0], BZ[j1][1]]
    const rect: [number, number][] = [[x0 - e, z0 - e], [x1 + e, z0 - e], [x1 + e, z1 + e], [x0 - e, z1 + e]]
    return laneLoop(dir < 0 ? rect.reverse() : rect, 0, 0.8)
  }
  const pedLoops: Path[] = []
  for (const [i, j] of [[1, 1], [1, 2], [0, 1], [2, 2]]) pedLoops.push(blockRect(i, i, j, j, 0.6, 1), blockRect(i, i, j, j, 0.6, -1))
  pedLoops.push(blockRect(0, 1, 1, 1, 0.6, 1), blockRect(1, 1, 1, 2, 0.6, -1)) // these cross the inner ring road
  pedLoops.forEach((path, n) => {
    for (let k = 0; k < (n >= 8 ? 2 : 1); k++) {
      const li = (n * 2 + k) % looks.length
      const rig = pedestrian(looks[li])
      rig.position.y = Y_G
      const procedural = rig.children.slice()
      const p = traffic.addPed(rig, path, (r() + k * 0.5) * path.len, 1.45 + r() * 0.45)
      g.add(rig)
      peds.push({ p, rig, procedural, look: li, body: null })
    }
  })

  // the nearest few pedestrians wear the animated CC0 bodies (each clones its materials, so they're pooled)
  interface GlbBody { holder: THREE.Group; h: HumanGLB | null; look: number; ped: PedRec | null }
  const pool: GlbBody[] = []
  for (let k = 0; k < GLB_PEDS; k++) {
    const holder = new THREE.Group()
    holder.userData.keep = true // attachHuman bails out if the rig has no parent, unless kept
    const body: GlbBody = { holder, h: null, look: k % looks.length, ped: null }
    pool.push(body)
    attachHuman(holder, looks[body.look]).then((h) => {
      if (!h) return
      h.obj.traverse((o) => (o.castShadow = false)) // main pass only (frustum culling is off on these skinned meshes)
      body.h = h
    })
  }
  const unassign = (b: GlbBody) => {
    if (!b.ped) return
    b.ped.rig.remove(b.holder)
    b.ped.procedural.forEach((c) => (c.visible = true))
    b.ped.body = null
    b.ped = null
  }
  let assignIn = 0
  const assignBodies = (px: number, pz: number) => {
    const ranked = peds
      .map((q) => ({ q, d: Math.hypot(q.p.x - px, q.p.z - pz) }))
      .filter((e) => e.d < GLB_RANGE)
      .sort((a, b) => a.d - b.d)
      .slice(0, GLB_PEDS)
      .map((e) => e.q)
    for (const b of pool) if (b.ped && !ranked.includes(b.ped)) unassign(b)
    for (const q of ranked) {
      if (q.body) continue
      const free = pool.filter((b) => b.h && !b.ped)
      const b = free.find((f) => f.look === q.look) ?? free[0]
      if (!b) break
      b.ped = q
      q.body = b
      q.procedural.forEach((c) => (c.visible = false))
      q.rig.add(b.holder)
    }
  }

  const boats: { obj: THREE.Object3D; phase: number; y: number }[] = []
  const boatSpots: [number, number, number, number, boolean, number][] = [
    [56.5, 84, 0, 0xff6b57, true, 1], [57.5, 92, Math.PI, 0xffffff, false, 1], [70.5, 82, 0, 0x2d6cdf, true, 1],
    [71, 90.5, Math.PI, 0xffd166, true, 1], [43, 87, 0.1, 0x1aa0b8, true, 1], [85, 86, -0.1, 0xffffff, false, 1],
    [84.5, 93, 0.05, 0xffffff, true, 1.6], [92, 84, -0.2, 0x1d3b5c, true, 1.3],
  ]
  for (const [x, z, rot, col, cabin, s] of boatSpots) {
    const b = boat(col, cabin)
    b.scale.setScalar(s)
    b.position.set(x, -0.75, z)
    b.rotation.y = rot
    b.userData.dynamic = true
    g.add(b)
    boats.push({ obj: b, phase: x * 0.37 + z, y: -0.75 })
  }
  // two boats cruising around the island
  const cruise = seaLoop(34)
  for (let k = 0; k < 2; k++) {
    const b = boat(k ? 0xffffff : 0xff6b57, true)
    b.scale.setScalar(k ? 1.5 : 1.1)
    b.position.y = -0.75
    b.userData.dynamic = true
    const a: Agent = { obj: b, path: cruise, s: (k / 2) * cruise.len, v: 6 + k, seg: 0 }
    stepAgent(a, 0)
    agents.push(a)
    g.add(b)
  }

  // fountain spray: a soft water column and a ring of droplets that pulse
  const sprayMat = new THREE.MeshStandardMaterial({ color: 0xe8fbff, transparent: true, opacity: 0.55, roughness: 0.1, emissive: 0x9fdcff, emissiveIntensity: 0.15, depthWrite: false })
  const spray = new THREE.Group()
  const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.22, 1.8, 10, 1, true).translate(0, 0.9, 0), sprayMat)
  const fall = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 0.5, 0.9, 16, 1, true).translate(0, -0.45, 0), sprayMat)
  fall.position.y = 1.8
  spray.add(jet, fall)
  spray.position.set(-33, Y_G + 3.1, 7)
  spray.userData.dynamic = true
  g.add(spray)

  // ======================= contract =======================
  const onDeck = (x: number, z: number) => DECKS.some((b) => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1)
  const isLand = (x: number, z: number) => isGround(x, z) || onDeck(x, z)

  const parked: ParkedCar[] = [
    { carId: 'coupe', x: 2.6, z: -40, rotY: Math.PI }, // kerbside, central avenue (no traffic here)
    { carId: 'scoot', x: -2.6, z: 38, rotY: 0 },
    { carId: 'suv', x: 56.5, z: 3.5, rotY: Math.PI / 2 }, // hotel lot
    { carId: 'scoot', x: 64.8, z: -10.5, rotY: -Math.PI / 2 },
    { carId: 'coupe', x: 32.5, z: 33, rotY: 0 }, // at the pumps
    { carId: 'super', x: 10.5, z: 30, rotY: -0.5 }, // dealership forecourt
    { carId: 'suv', x: 70.4, z: 40, rotY: 0 }, // beside The Dive
    { carId: 'coupe', x: -69, z: 40, rotY: 0 }, // villa driveway
  ]

  let nightLevel = 0
  const setNight = (n: number) => {
    nightLevel = n
    applyNight(n)
    seaU.uNight.value = n
    sprayMat.emissiveIntensity = 0.15 + n * 0.5
  }
  setNight(0)

  return {
    group: g,
    lots,
    blockers,
    isLand,
    isHill,
    spawn: { x: -75, z: 12.2, rotY: 0 },
    homeParking: { carId: 'scoot', x: -67, z: 9.5, rotY: 0 },
    parked,
    roads: [
      [...ring, ring[0]],
      [[-92, -20], [92, -20]],
      [[-92, 20], [92, 20]],
      [[-46, -58], [-46, 58]],
      [[0, -58], [0, 58]],
      [[46, -58], [46, 58]],
    ],
    size: { minX: -124, maxX: 124, minZ: -152, maxZ: 97 },
    setNight,
    sim: traffic.sim,
    debug: () => ({ ...traffic.snapshot(), glbBodies: pool.filter((b) => b.ped).length, glbLoaded: pool.filter((b) => b.h).length }),
    get night() {
      return nightLevel
    },
    update(dt: number, t: number) {
      seaU.uTime.value = t
      wind.uTime.value = t
      for (const a of agents) stepAgent(a, dt)
      traffic.update(dt)
      if ((assignIn -= dt) <= 0) {
        assignIn = 0.5
        const pl = traffic.sim.player
        assignBodies(pl.x, pl.z)
      }
      for (const q of peds) {
        if (q.body) driveHuman(q.body.holder, q.p.v, Math.min(dt, 0.05), PED_WALK, 99) // walk clip matched to the ground speed, never the run
        else animateWalk(q.rig, q.p.v > 0.3, dt * (q.p.v / 1.6))
      }
      bubbles.update(dt)
      for (const b of boats) {
        b.obj.position.y = b.y + Math.sin(t * 1.3 + b.phase) * 0.06
        b.obj.rotation.z = Math.sin(t * 0.9 + b.phase) * 0.035
      }
      jet.scale.set(1, 0.9 + Math.sin(t * 5.3) * 0.12, 1)
      fall.scale.set(1 + Math.sin(t * 3.1) * 0.05, 1, 1 + Math.sin(t * 3.1) * 0.05)
    },
  }
}

// ======================= dev helpers =======================
/** Rough render cost of the world group (worst case: nothing culled, shadow pass not counted). */
export function cityStats(world: CityWorld) {
  let meshes = 0
  let lines = 0
  let drawCalls = 0
  let triangles = 0
  world.group.traverse((o) => {
    const m = o as THREE.Mesh
    if (!o.visible) return
    if (m.isMesh) {
      meshes++
      const groups = Array.isArray(m.material) ? Math.max(m.geometry.groups.length, 1) : 1
      drawCalls += groups
      const n = m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count
      const inst = (m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh).count : 1
      triangles += (n / 3) * inst
    } else if ((o as THREE.LineSegments).isLineSegments) {
      lines++
      drawCalls++
    }
  })
  return { meshes, lines, drawCalls, triangles: Math.round(triangles) }
}

const CAR_HX = 0.85
const CAR_HZ = 1.8

/** Returns a list of problems (empty = OK): lots, spawn and car spots vs land, blockers and reachability. */
export function validateWorld(world: CityWorld): string[] {
  const out: string[] = []
  const ids: Place[] = ['home', 'clothing', 'dealership', 'bar', 'centre', 'leaderboard', 'burger', 'mart', 'arena', 'exchange']
  for (const id of ids) if (!world.lots.some((l) => l.id === id)) out.push(`missing lot: ${id}`)
  const hit = (x0: number, x1: number, z0: number, z1: number) => world.blockers.find((b) => x1 > b.x0 && x0 < b.x1 && z1 > b.z0 && z0 < b.z1)
  const point = (name: string, x: number, z: number) => {
    if (!world.isLand(x, z)) out.push(`${name} (${x}, ${z}) is off land`)
    const b = hit(x - 0.35, x + 0.35, z - 0.35, z + 0.35)
    if (b) out.push(`${name} (${x}, ${z}) is inside blocker ${JSON.stringify(b)}`)
  }
  for (const l of world.lots) point(`door of ${l.id}`, l.door.x, l.door.z)
  point('spawn', world.spawn.x, world.spawn.z)
  const cars = [{ ...world.homeParking, name: 'homeParking' }, ...world.parked.map((p, i) => ({ ...p, name: `parked[${i}] ${p.carId}` }))]
  const rects = cars.map((c) => {
    const co = Math.abs(Math.cos(c.rotY))
    const si = Math.abs(Math.sin(c.rotY))
    const hx = co * CAR_HX + si * CAR_HZ
    const hz = si * CAR_HX + co * CAR_HZ
    return { name: c.name, x: c.x, z: c.z, x0: c.x - hx, x1: c.x + hx, z0: c.z - hz, z1: c.z + hz }
  })
  for (const c of rects) {
    const b = hit(c.x0, c.x1, c.z0, c.z1)
    if (b) out.push(`${c.name} overlaps blocker ${JSON.stringify(b)}`)
    for (const [x, z] of [[c.x0, c.z0], [c.x1, c.z0], [c.x0, c.z1], [c.x1, c.z1]]) if (!world.isLand(x, z)) out.push(`${c.name} corner off land`)
  }
  for (let i = 0; i < rects.length; i++)
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i]
      const b = rects[j]
      if (a.x1 > b.x0 && a.x0 < b.x1 && a.z1 > b.z0 && a.z0 < b.z1) out.push(`${a.name} overlaps ${b.name}`)
    }
  // flood fill on a 0.5 grid from spawn (player radius 0.35) to every door and car
  const S = 0.5
  const { minX, maxX, minZ, maxZ } = world.size
  const W = Math.ceil((maxX - minX) / S) + 1
  const H = Math.ceil((maxZ - minZ) / S) + 1
  const free = new Uint8Array(W * H)
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) free[j * W + i] = world.isLand(minX + i * S, minZ + j * S) ? 1 : 0
  for (const b of world.blockers) {
    const i0 = Math.max(0, Math.ceil((b.x0 - 0.35 - minX) / S))
    const i1 = Math.min(W - 1, Math.floor((b.x1 + 0.35 - minX) / S))
    const j0 = Math.max(0, Math.ceil((b.z0 - 0.35 - minZ) / S))
    const j1 = Math.min(H - 1, Math.floor((b.z1 + 0.35 - minZ) / S))
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) free[j * W + i] = 0
  }
  const cell = (x: number, z: number) => Math.round((z - minZ) / S) * W + Math.round((x - minX) / S)
  const seen = new Uint8Array(W * H)
  const start = cell(world.spawn.x, world.spawn.z)
  if (!free[start]) out.push('spawn cell is not walkable')
  else {
    const q = [start]
    seen[start] = 1
    while (q.length) {
      const c = q.pop()!
      const i = c % W
      for (const n of [c - 1, c + 1, c - W, c + W]) {
        if (n < 0 || n >= W * H || seen[n] || !free[n]) continue
        if ((n === c - 1 && i === 0) || (n === c + 1 && i === W - 1)) continue
        seen[n] = 1
        q.push(n)
      }
    }
    for (const l of world.lots) if (!seen[cell(l.door.x, l.door.z)]) out.push(`door of ${l.id} not reachable from spawn`)
    for (const c of rects) if (!seen[cell(c.x, c.z)]) out.push(`${c.name} not reachable from spawn`)
  }
  return out
}
