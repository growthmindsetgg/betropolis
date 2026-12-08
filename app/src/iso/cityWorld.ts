// The island city: ocean, beaches, road grid + ring road, districts, the six gameplay lots and
// ambient traffic / pedestrians / boats. Implements the CityWorld contract in cityTypes.ts.
//
// Conventions: y is up, cars and characters face +z, so heading rotY = atan2(dx, dz).
// Walkable heights: sand 0, roads 0.04, sidewalks / plazas / lawns 0.10, lots & piers 0.10–0.13.
import * as THREE from 'three'
import { RIVALS } from '../game/state'
import type { AABB, CityWorld, Lot, ParkedCar, Place } from './cityTypes'
import { bakeStatic, box, INK, mat, pixelTex, rng } from './kit'
import { animateWalk, building, car, CharacterRig, palm } from './models'
import {
  bakedCar, bench, boat, collapseBaked, facade, FacadeName, fbox, flag, fuelPump, lifeguardTower, lounger, pedestrian, planter, sign,
  streetLamp, trafficLight, umbrella,
} from './props'

// ---------- layout constants ----------
const AV = [-92, -46, 0, 46, 92] // avenue centre lines (x); ±92 is the ring road
const ST = [-58, -20, 20, 58] // street centre lines (z); ±58 is the ring road
const RH = 3.5 // road half width (two 3.5 lanes)
const KERB = RH + 1.1 // lamps / palms sit 1.1 back from the kerb
const Y_G = 0.1 // sidewalk / block ground top
const Y_ROAD = 0.04
const BX: [number, number][] = [[-86, -52], [-40, -6], [6, 40], [52, 86]] // block x ranges (columns C0..C3)
const BZ: [number, number][] = [[-52, -26], [-14, 14], [26, 52]] // block z ranges (rows R0..R2)

// land = union of rectangles (stepped corners); isLand uses exactly these
const LAND: AABB[] = [
  { x0: -110, x1: 110, z0: -65, z1: 65 },
  { x0: -106, x1: 106, z0: -71, z1: 71 },
  { x0: -100, x1: 100, z0: -75, z1: 75 },
]
const PIER_X = [50, 64, 78]
const DECKS: AABB[] = [{ x0: 44, x1: 86, z0: 72, z1: 78 }, ...PIER_X.map((x) => ({ x0: x - 1.5, x1: x + 1.5, z0: 78, z1: 96 }))]

// palette (kept small: every colour is one baked draw call + one outline draw call)
const SAND = 0xf3d9a4
const WET = 0xd9b77e
const DEEP = 0x1c6f8c
const FOAM = 0xf4fbff
const ROAD = 0x55576a
const WALK = 0xcfc7b6
const PROM = 0xe8b48a
const GRASS = 0x7cc46a
const PAVE = 0xe2d6c0
const PLAZA = 0xefe3cc
const LOTC = 0x62646f
const WHITE = 0xf4f4f4
const YELLOW = 0xf2c230
const RED = 0xe2483d
const GREEN = 0x2fbf71
const GOLD = 0xd4a73a
const STONE = 0xb8b0a0
const DECK = 0xb07a4a
const PILE = 0x6b4a2e
const POOL = 0x4fc3e8
const ROOFS = [0x7a6f86, 0xc25b3f, 0x5d6b7a, 0x3a3a50, 0x2f8f5b]
const BRIGHT = [0xff6b57, 0x1aa0b8, 0xffd166, 0x7b61ff, 0x2f8f5b, 0xff9fb8]

type Face = 'S' | 'N' | 'E' | 'W'
const FACE_ROT: Record<Face, number> = { S: 0, N: Math.PI, E: Math.PI / 2, W: -Math.PI / 2 }
const FACE_DIR: Record<Face, [number, number]> = { S: [0, 1], N: [0, -1], E: [1, 0], W: [-1, 0] }

// ---------- paths for traffic / pedestrians ----------
interface Path { x: number[]; z: number[]; cum: number[]; len: number }

function makePath(pts: [number, number][]): Path {
  const x = pts.map((p) => p[0])
  const z = pts.map((p) => p[1])
  const cum = [0]
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length
    cum.push(cum[i] + Math.hypot(x[j] - x[i], z[j] - z[i]))
  }
  return { x, z, cum, len: cum[pts.length] }
}

/** Closed loop through axis-aligned corners, shifted `off` to the right of travel, corners rounded. */
function laneLoop(c: [number, number][], off: number, rad: number) {
  const n = c.length
  const unit = (a: [number, number], b: [number, number]): [number, number] => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]
  }
  // right of heading (dx, dz) is (-dz, dx)
  const o = c.map((p, i): [number, number] => {
    const d1 = unit(c[(i - 1 + n) % n], p)
    const d2 = unit(p, c[(i + 1) % n])
    return [p[0] + off * (-d1[1] - d2[1]), p[1] + off * (d1[0] + d2[0])]
  })
  const out: [number, number][] = []
  for (let i = 0; i < n; i++) {
    const P = o[i]
    const A = o[(i - 1 + n) % n]
    const B = o[(i + 1) % n]
    const a = unit(A, P)
    const b = unit(P, B)
    const r = Math.min(rad, Math.hypot(P[0] - A[0], P[1] - A[1]) / 2, Math.hypot(B[0] - P[0], B[1] - P[1]) / 2)
    const S: [number, number] = [P[0] - a[0] * r, P[1] - a[1] * r]
    const E: [number, number] = [P[0] + b[0] * r, P[1] + b[1] * r]
    for (let k = 0; k <= 6; k++) {
      const t = k / 6
      const u = 1 - t
      out.push([u * u * S[0] + 2 * u * t * P[0] + t * t * E[0], u * u * S[1] + 2 * u * t * P[1] + t * t * E[1]])
    }
  }
  return makePath(out.filter((p, i) => i === 0 || Math.hypot(p[0] - out[i - 1][0], p[1] - out[i - 1][1]) > 1e-4))
}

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

function waterTexture() {
  return pixelTex(32, 32, (c) => {
    c.fillStyle = '#1689a8'
    c.fillRect(0, 0, 32, 32)
    c.fillStyle = '#2aa3c2'
    for (let i = 0; i < 12; i++) c.fillRect((i * 13) % 30, (i * 7) % 30, 4, 1)
    c.fillStyle = '#7fd6ea'
    for (let i = 0; i < 5; i++) c.fillRect((i * 11 + 5) % 30, (i * 9 + 3) % 30, 2, 1)
  }, [175, 175])
}

// ======================================================================================
export function buildCityWorld(centreUnlocked: boolean): CityWorld {
  const g = new THREE.Group()
  g.name = 'cityWorld'
  const blockers: AABB[] = []
  const clear: { x: number; z: number }[] = [] // keep street props away from these
  const lots: Lot[] = []
  const r = rng(20261207)
  let seed = 1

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

  const tree = (x: number, z: number, h = 5.5) => {
    const p = palm(seed++, h + r() * 1.8)
    p.position.set(x, Y_G, z)
    add(p)
    solidC(x, z, 0.5, 0.5, 0.1)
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
    s.add(box(0.3, 1.2, 0.3, INK, -w * 0.35, 0, 0), box(0.3, 1.2, 0.3, INK, w * 0.35, 0, 0), box(w + 0.3, h + 0.3, 0.3, INK, 0, 1.05, 0))
    s.add(sign(text, bg, w, h, 0, 1.2, 0.22, fg))
    s.position.set(x, y, z)
    s.rotation.y = rotY
    add(s)
  }

  // ---------- building kinds ----------
  const apt = (x: number, z: number, w: number, d: number, h: number, f: FacadeName, roof: number, door: 1 | -1 = 1) => {
    add(fbox(w, h, d, facade(f), x, Y_G, z))
    const top = Y_G + h
    add(box(w + 0.4, 0.4, d + 0.4, roof, x, top, z))
    add(box(2.6, 1.8, 2.6, roof, x - w * 0.25, top + 0.4, z - d * 0.2)) // stair core
    add(box(1.8, 1.6, 1.8, 0xc9c2b5, x + w * 0.22, top + 0.4, z + d * 0.15)) // water tank
    add(box(1.2, 0.8, 1.6, 0xdedede, x + w * 0.05, top + 0.4, z - d * 0.25, { shadow: false })) // AC
    add(box(1.6, 2.4, 0.2, 0x2a2238, x, Y_G, z + door * (d / 2 + 0.05), { shadow: false }))
    add(box(2.8, 0.18, 1.3, roof, x, Y_G + 2.6, z + door * (d / 2 + 0.65), { shadow: false }))
    solidC(x, z, w + 0.4, d + 0.4, 0)
    return top + 0.4
  }

  interface TowerOpts { set?: number; crown?: number; spire?: boolean; heli?: boolean; podium?: boolean }
  const tower = (x: number, z: number, w: number, d: number, h: number, f: FacadeName, o: TowerOpts = {}) => {
    let y = Y_G
    const top = Y_G + h
    const crown = o.crown ?? INK
    if (o.podium) {
      add(fbox(w + 3, 4.5, d + 3, facade('store'), x, y, z))
      add(box(w + 3.4, 0.35, d + 3.4, 0xd8d2c6, x, y + 4.5, z))
      y += 4.85
      solidC(x, z, w + 3.4, d + 3.4, 0)
    } else solidC(x, z, w, d)
    let cw = w
    let cd = d
    if (o.set) {
      const h1 = (top - y) * o.set
      add(fbox(w, h1, d, facade(f), x, y, z))
      y += h1
      add(box(w + 0.4, 0.45, d + 0.4, crown, x, y, z))
      y += 0.45
      cw = w * 0.72
      cd = d * 0.72
    }
    add(fbox(cw, top - y, cd, facade(f), x, y, z))
    y = top
    add(box(cw + 0.4, 0.5, cd + 0.4, crown, x, y, z))
    y += 0.5
    if (o.heli) {
      const s = Math.min(cw, cd) * 0.8
      add(box(s, 0.2, s, 0x4a4a5a, x, y, z))
      add(box(s * 0.12, 0.05, s * 0.6, YELLOW, x - s * 0.18, y + 0.2, z, { outline: false, shadow: false }))
      add(box(s * 0.12, 0.05, s * 0.6, YELLOW, x + s * 0.18, y + 0.2, z, { outline: false, shadow: false }))
      add(box(s * 0.36, 0.05, s * 0.12, YELLOW, x, y + 0.2, z, { outline: false, shadow: false }))
    } else {
      add(box(cw * 0.55, 1.6, cd * 0.55, crown, x, y, z))
      add(box(1.4, 0.8, 1.4, 0xdedede, x + cw * 0.32, y, z - cd * 0.3, { shadow: false }))
    }
    if (o.spire) {
      add(box(0.3, 7, 0.3, 0xdddddd, x, y + 1.6, z))
      add(box(0.5, 0.5, 0.5, RED, x, y + 8.6, z, { material: mat(RED, { emissive: 0x9a1010 }), shadow: false }))
    }
    return y + 1.6
  }

  const shop = (x: number, z: number, face: Face, w: number, d: number, h: number, f: FacadeName, roof: number, text: string, bg: string, awn: number) => {
    const s = new THREE.Group()
    s.add(fbox(w, h, d, facade(f), 0, 0, 0))
    s.add(fbox(w - 0.6, 3, 0.12, facade('store'), 0, 0, d / 2 + 0.06, false))
    s.add(box(w + 0.4, 0.35, d + 0.4, roof, 0, h, 0))
    s.add(box(1.2, 2.2, 0.14, 0x2a2238, 0, 0, d / 2 + 0.13, { shadow: false }))
    s.add(box(w - 0.4, 0.14, 1.4, awn, 0, 2.85, d / 2 + 0.7), box(w - 0.4, 0.35, 0.1, awn, 0, 2.55, d / 2 + 1.4, { shadow: false }))
    s.add(sign(text, bg, Math.min(w - 1, text.length * 0.8 + 1.4), 0.9, 0, 3.25, d / 2 + 0.1))
    return place(s, x, z, face, w + 0.4, d + 0.4)
  }

  const house = (x: number, z: number, face: Face, w: number, d: number, f: FacadeName, roof: number) => {
    const s = new THREE.Group()
    s.add(fbox(w, 3.4, d, facade(f), 0, 0, 0))
    s.add(box(w + 0.6, 0.45, d + 0.6, roof, 0, 3.4, 0), box(w - 1.2, 0.45, d + 0.6, roof, 0, 3.85, 0), box(w - 3, 0.45, d + 0.6, roof, 0, 4.3, 0))
    s.add(box(1.1, 2.0, 0.12, 0x6b4128, 0, 0, d / 2 + 0.02, { shadow: false }), box(1.6, 0.12, 0.8, 0xb8b4a8, 0, 0, d / 2 + 0.4, { shadow: false }))
    s.add(box(0.6, 1.4, 0.6, 0x9b5e2e, w * 0.28, 3.8, -d * 0.15))
    return place(s, x, z, face, w + 0.6, d + 0.6)
  }

  const villa = (x: number, z: number, face: Face) => {
    const s = new THREE.Group()
    const vf = facade('villa')
    s.add(fbox(9, 3.4, 6, vf, 0, 0, 0), box(9.6, 0.35, 6.6, 0xf4efe6, 0, 3.4, 0))
    s.add(fbox(6, 3, 5, vf, -1.2, 3.75, -0.3), box(6.6, 0.35, 5.6, 0x3a3a50, -1.2, 6.75, -0.3))
    s.add(box(2.4, 3, 0.2, DECK, 1.6, 3.75, 2.25, { shadow: false }))
    s.add(box(1.3, 2.2, 0.12, 0x3a3a50, 2.5, 0, 3.02, { shadow: false }))
    s.add(box(3, 0.9, 0.12, 0x9fd8ec, 2.4, 3.9, 2.0, { shadow: false })) // terrace glass rail
    return place(s, x, z, face, 9.6, 6.6)
  }

  // ======================= terrain =======================
  for (const L of LAND) {
    const w = L.x1 - L.x0
    const d = L.z1 - L.z0
    const cx = (L.x0 + L.x1) / 2
    const cz = (L.z0 + L.z1) / 2
    flat(w, 2.2, d, SAND, cx, -2.2, cz) // top at 0
    flat(w + 12, 1, d + 12, WET, cx, -1.95, cz) // shallow shelf, top -0.95
    flat(w + 34, 1, d + 34, 0x3f9fb3, cx, -3.1, cz) // reef step, top -2.1
    // foam: hidden inside the sand wherever another rect covers it, visible only on the coast
    flat(w + 1.4, 0.12, 1.4, FOAM, cx, -0.5, L.z0)
    flat(w + 1.4, 0.12, 1.4, FOAM, cx, -0.5, L.z1)
    flat(1.4, 0.12, d + 1.4, FOAM, L.x0, -0.5, cz)
    flat(1.4, 0.12, d + 1.4, FOAM, L.x1, -0.5, cz)
  }
  {
    const bed = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), mat(DEEP))
    bed.rotation.x = -Math.PI / 2
    bed.position.y = -4
    add(bed)
  }

  // ======================= roads =======================
  for (const z of ST) {
    const half = Math.abs(z) === 58 ? 95.5 : 92
    flat(half * 2, Y_ROAD, RH * 2, ROAD, 0, 0, z)
  }
  for (const x of AV) {
    const len = Math.abs(x) === 92 ? 123 : 116
    flat(RH * 2, Y_ROAD, len, ROAD, x, 0, 0)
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
  const GROUNDS = [
    [PAVE, PAVE, PAVE, PAVE],
    [GRASS, PLAZA, PLAZA, PAVE],
    [GRASS, PAVE, PAVE, PAVE],
  ]
  BX.forEach(([x0, x1], i) =>
    BZ.forEach(([z0, z1], j) => {
      const cx = (x0 + x1) / 2
      const cz = (z0 + z1) / 2
      flat(x1 - x0, Y_G, z1 - z0, GROUNDS[j][i], cx, 0, cz)
      const o = { shadow: false }
      add(box(x1 - x0 + 5, Y_G, 2.5, WALK, cx, 0, z0 - 1.25, o), box(x1 - x0 + 5, Y_G, 2.5, WALK, cx, 0, z1 + 1.25, o))
      add(box(2.5, Y_G, z1 - z0, WALK, x0 - 1.25, 0, cz, o), box(2.5, Y_G, z1 - z0, WALK, x1 + 1.25, 0, cz, o))
    }),
  )
  // outer ring sidewalks; the south one is a wide waterfront promenade
  add(box(196, Y_G, 2.5, WALK, 0, 0, -62.75, { shadow: false }), box(196, Y_G, 5, PROM, 0, 0, 64, { shadow: false }))
  add(box(2.5, Y_G, 123, WALK, -96.75, 0, 0, { shadow: false }), box(2.5, Y_G, 123, WALK, 96.75, 0, 0, { shadow: false }))

  // ======================= gameplay lots =======================
  const lot = (id: Place, label: string, door: { x: number; z: number }, lx: number, ly: number, lz: number, back = 1.8, w = 2, h = 2.8) => {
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
    const home = building({ w: 7, d: 6, h: 5.2, wall: '#f7e3c3', roof: '#e2483d', sign: 'Home', signBg: '#e2483d', seed: 2 })
    const door = place(home, -75, 6, 'S', 7, 6) // door (-75, 10.8)
    lot('home', 'Home', door, -75, Y_G + 7.6, 6)
    flat(2, 0.13, 5, 0xd9cfbd, -75, 0, 11.5) // front path
    flat(4, 0.13, 9, 0xb8b4a8, -67, 0, 9.5) // driveway
    keep(-75, 15)
    keep(-67, 9.5)
    keep(-67, 15)
    house(-59, 6, 'S', 7, 6, 'sky', ROOFS[2])
    house(-78, -7, 'N', 7, 6, 'peach', ROOFS[1])
    house(-61, -7, 'N', 7, 6, 'mint', ROOFS[2])
    tree(-84, 1)
    tree(-53.5, 0)
    tree(-69.5, -1)
    tree(-84, 12)
    add(bench(-69.5, -4, true))
    solidC(-69.5, -4, 2.2, 0.7)
    for (const [x, z] of [[-83.5, -12], [-55, -12.5], [-55, 12]] as const) add(planter(x, z)), solidC(x, z, 1.8, 1.8, 0)
  }

  // ---- C1R1: leaderboard plaza ----
  {
    const bx = -23
    const bz = -5
    add(box(1, 4.2, 1, INK, bx - 7, Y_G, bz), box(1, 4.2, 1, INK, bx + 7, Y_G, bz))
    add(box(16, 6.4, 0.6, INK, bx, Y_G + 4.2, bz))
    add(box(15.2, 5.6, 0.1, WHITE, bx, Y_G + 4.6, bz + 0.36, { material: mat(0xffffff, { map: ranksBoard() }), shadow: false }))
    add(box(16.6, 0.4, 0.9, YELLOW, bx, Y_G + 10.6, bz))
    for (const dx of [-5, 0, 5]) add(box(0.6, 0.4, 0.6, 0xfff3c4, bx + dx, Y_G + 11, bz + 0.2, { material: mat(0xfff3c4, { emissive: 0x6b5a2a }), shadow: false }))
    solid(bx - 8.2, bx + 8.2, bz - 0.6, bz + 0.6)
    // winners' podium behind the board
    add(box(3, 1.6, 3, GOLD, bx, Y_G, bz - 5), box(3, 1.1, 3, 0xc9d2dc, bx - 3.2, Y_G, bz - 5), box(3, 0.8, 3, 0xd08a4a, bx + 3.2, Y_G, bz - 5))
    solid(bx - 4.9, bx + 4.9, bz - 6.7, bz - 3.3)
    lot('leaderboard', 'Leaderboard', { x: bx, z: bz + 3.6 }, bx, Y_G + 12.4, bz, 3.2, 15.4, 6.6)
    keep(bx, 2)
    keep(bx, 10)
    // fountain
    add(box(5, 0.7, 5, STONE, -33, Y_G, 7), box(4.2, 0.1, 4.2, POOL, -33, Y_G + 0.62, 7, { outline: false, shadow: false }))
    add(box(0.8, 2.2, 0.8, STONE, -33, Y_G, 7), box(2, 0.3, 2, STONE, -33, Y_G + 2.2, 7), box(0.4, 0.8, 0.4, POOL, -33, Y_G + 2.5, 7, { shadow: false }))
    solidC(-33, 7, 5, 5)
    shop(-12, 7, 'S', 5, 4, 4.5, 'coral', ROOFS[3], 'Bets', '#1d1b3a', 0xffd166)
    for (const [x, z] of [[-38, -12], [-8, -12], [-38, 12], [-8, 12]] as const) add(planter(x, z)), solidC(x, z, 1.8, 1.8, 0)
    add(flag(-37, -3, 0xff6b57), flag(-9, -3, 0x1aa0b8), flag(-37, 2, 0xffd166), flag(-9, 2, 0x7b61ff))
    for (const [x, z] of [[-37, -3], [-9, -3], [-37, 2], [-9, 2]]) solidC(x, z, 0.2, 0.2, 0.1)
    for (const x of [-30, -16]) add(bench(x, 4, true)), solidC(x, 4, 2.2, 0.7)
    tree(-38, -8)
    tree(-8, -8)
  }

  // ---- C2R1: the exclusive city centre (fenced, gated) ----
  {
    const fence = (x0: number, z0: number, x1: number, z1: number) => {
      const alongX = z0 === z1
      const len = Math.abs(x1 - x0) + Math.abs(z1 - z0)
      const cx = (x0 + x1) / 2
      const cz = (z0 + z1) / 2
      add(box(alongX ? len : 0.4, 0.7, alongX ? 0.4 : len, STONE, cx, Y_G, cz))
      add(box(alongX ? len : 0.16, 0.16, alongX ? 0.16 : len, GOLD, cx, Y_G + 2.4, cz, { shadow: false }))
      const posts = Math.max(1, Math.round(len / 2.4))
      for (let k = 0; k <= posts; k++) add(box(0.32, 2.7, 0.32, INK, x0 + ((x1 - x0) * k) / posts, Y_G, z0 + ((z1 - z0) * k) / posts))
      const bars = Math.round(len / 0.6)
      for (let k = 1; k < bars; k++)
        add(box(0.08, 1.7, 0.08, INK, x0 + ((x1 - x0) * k) / bars, Y_G + 0.7, z0 + ((z1 - z0) * k) / bars, { outline: false, shadow: false }))
      solid(Math.min(x0, x1) - 0.3, Math.max(x0, x1) + 0.3, Math.min(z0, z1) - 0.3, Math.max(z0, z1) + 0.3)
    }
    fence(6.5, -13.5, 39.5, -13.5)
    fence(6.5, -13.5, 6.5, 13.5)
    fence(39.5, -13.5, 39.5, 13.5)
    fence(6.5, 13.5, 19.5, 13.5)
    fence(26.5, 13.5, 39.5, 13.5)
    const lightCol = centreUnlocked ? GREEN : RED
    const lightMat = mat(lightCol, { emissive: centreUnlocked ? 0x0f6a34 : 0x8a1010 })
    for (const x of [19.5, 26.5]) {
      add(box(1.3, 4.4, 1.3, STONE, x, Y_G, 13.5), box(0.7, 0.7, 0.7, lightCol, x, Y_G + 4.4, 13.5, { material: lightMat, shadow: false }))
      solidC(x, 13.5, 1.3, 1.3)
    }
    add(box(8.4, 0.9, 1.0, INK, 23, Y_G + 5.1, 13.5))
    add(sign('City Centre', '#1d1b3a', 6.8, 0.8, 23, Y_G + 5.15, 14.08, '#ffd166'))
    if (centreUnlocked) {
      // leaves swung inward, green
      add(box(0.2, 2.4, 2.8, GREEN, 20.4, Y_G + 0.1, 12.0), box(0.2, 2.4, 2.8, GREEN, 25.6, Y_G + 0.1, 12.0))
    } else {
      add(box(2.85, 2.4, 0.22, RED, 21.6, Y_G + 0.1, 13.5), box(2.85, 2.4, 0.22, RED, 24.4, Y_G + 0.1, 13.5))
      add(box(5.6, 0.25, 0.3, WHITE, 23, Y_G + 1.3, 13.5, { shadow: false }))
      solid(19.5, 26.5, 13.0, 14.0) // locked gate blocks the gap
    }
    lot('centre', 'City Centre', { x: 23, z: 15.3 }, 23, Y_G + 7.8, 13.5, 1.6, 5.8, 3.4)
    keep(23, 17)
    // the tallest towers on the island
    tower(13, -7, 8, 8, 40, 'glassDark', { set: 0.72, crown: GOLD, spire: true })
    tower(32, -6, 10, 10, 36, 'glassGold', { set: 0.6, crown: INK, heli: true })
    tower(32, 7, 8, 6, 30, 'glassBlue', { crown: GOLD })
    tower(12, 6, 7, 7, 32, 'glassTeal', { set: 0.7, crown: GOLD, spire: true })
    // golden statue
    add(box(3, 1.2, 3, STONE, 23, Y_G, 1), box(1, 1.6, 0.6, GOLD, 23, Y_G + 1.2, 1), box(0.7, 0.7, 0.7, GOLD, 23, Y_G + 2.8, 1))
    add(box(0.3, 1.3, 0.3, GOLD, 23.6, Y_G + 2.4, 1), box(0.9, 0.9, 0.2, YELLOW, 23.6, Y_G + 3.7, 1))
    solidC(23, 1, 3, 3)
    for (const [x, z] of [[19, 10], [27, 10], [21, -8], [25, -8]] as const) add(planter(x, z)), solidC(x, z, 1.8, 1.8, 0)
  }

  // ---- C3R1: hotel + parking lot ----
  {
    add(fbox(11, 26, 22, facade('teal'), 79, Y_G, 0))
    add(box(11.4, 0.5, 22.4, ROOFS[3], 79, Y_G + 26, 0), box(6, 2, 10, ROOFS[3], 79, Y_G + 26.5, 2))
    add(box(5, 0.3, 4, POOL, 79, Y_G + 26.5, -7, { shadow: false }))
    solidC(79, 0, 11.4, 22.4, 0)
    add(fbox(3, 4.5, 12, facade('store'), 72, Y_G, 0), box(3.4, 0.35, 12.4, WHITE, 72, Y_G + 4.5, 0))
    solidC(72, 0, 3, 12)
    add(box(4, 0.35, 8, WHITE, 68.5, Y_G + 4.2, 0))
    roofSign('Hotel', '#1aa0b8', '#ffffff', 79, Y_G + 28.5, 2, 8, 2.2, -Math.PI / 2)
    // lot
    flat(15, 0.13, 27, LOTC, 60.5, 0, 0)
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
  }

  // ---- C0R0 / C1R0: apartments, cafe and pizza on the south side ----
  {
    const t1 = apt(-79, -39, 12, 18, 15, 'pink', ROOFS[0])
    roofSign('Yes or No?', '#ff6b57', '#ffffff', -79, t1, -33, 7, 2.4, 0)
    apt(-62, -45, 15, 10, 12, 'mint', ROOFS[2])
    const arena = shop(-62, -30, 'S', 12, 6, 4.5, 'pink', ROOFS[1], 'The Arena', '#9945ff', 0xff4fd8)
    lot('arena', 'The Arena', arena, -62, Y_G + 6, -30)
    tree(-56, -37.5)
    tree(-67.5, -37.5)
    const t2 = apt(-32, -44, 12, 12, 18, 'cream', ROOFS[3])
    roofSign('BTC 100K?', '#1d1b3a', '#ffd166', -32, t2, -40, 8, 2.4, 0)
    apt(-15, -44, 12, 12, 14, 'peach', ROOFS[1])
    const mart = shop(-31, -30, 'S', 12, 6, 4.5, 'mint', ROOFS[2], 'Corner Mart', '#2f8f5b', 0xffd166)
    lot('mart', 'Corner Mart', mart, -31, Y_G + 6, -30)
    const wagie = shop(-15, -30, 'S', 12, 6, 4.5, 'butter', ROOFS[3], 'Wagie Burger', '#e2483d', 0xffc21a)
    lot('burger', 'Wagie Burger', wagie, -15, Y_G + 6, -30)
  }

  // ---- C2R0 / C3R0: downtown ----
  {
    tower(14, -44, 10, 10, 28, 'glassBlue', { set: 0.7, spire: true })
    tower(31, -45, 12, 9, 22, 'glassTeal', { crown: 0x17524c })
    tower(14, -31, 9, 7, 14, 'concrete', { crown: ROOFS[2] })
    tower(31, -32, 12, 8, 18, 'glassDark', { crown: GOLD })
    const t = tower(61, -42, 10, 14, 26, 'glassGold', { set: 0.65, crown: 0x6b4f12 })
    roofSign('Betropolis', '#1d1b3a', '#ffd166', 61, t - 1.6, -37.6, 6.4, 1.6, 0) // front edge of the setback roof, clear of the crown block
    tower(78, -45, 12, 10, 20, 'concrete', { podium: true, crown: ROOFS[3] })
    tower(78, -30.5, 12, 6, 12, 'glassTeal', { crown: ROOFS[3] })
    // sculpture plaza
    add(box(2.4, 0.6, 2.4, STONE, 61, Y_G, -30), box(1.4, 1.4, 1.4, RED, 61, Y_G + 0.6, -30), box(1, 1, 1, YELLOW, 61.3, Y_G + 2, -30.2))
    solidC(61, -30, 2.4, 2.4)
    for (const [x, z] of [[22.5, -38], [22.5, -48], [69, -32], [53.5, -27.5]] as const) add(planter(x, z)), solidC(x, z, 1.8, 1.8, 0)
  }

  // ---- C0R2: villas ----
  {
    villa(-77, 32, 'N')
    villa(-61, 32, 'N')
    villa(-77, 46, 'S')
    villa(-61, 46, 'S')
    for (const x of [-77, -61]) {
      flat(5.6, 0.13, 3.2, 0xf4efe6, x, 0, 38.2)
      add(box(5, 0.16, 2.6, POOL, x, 0, 38.2, { outline: false, shadow: false }))
      solidC(x, 38.2, 5.6, 3.2, 0)
    }
    flat(3, 0.13, 26, 0xb8b4a8, -69, 0, 39) // shared driveway
    keep(-69, 40)
    keep(-69, 25)
    tree(-84.5, 39)
    tree(-53.5, 39)
    tree(-84.5, 28)
    tree(-53.5, 50)
  }

  // ---- C1R2: shopping street (Threads) + apartments ----
  {
    const threads = building({ w: 11, d: 9, h: 6, wall: '#ffd6e0', roof: '#b5338a', sign: 'Threads', signBg: '#b5338a', seed: 5 })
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
    s.add(box(W, 0.12, D, 0xf4f4f4, 0, 0, 0, { outline: false, shadow: false }))
    s.add(box(W, H, 0.3, 0xe3eef5, 0, 0, -D / 2 + 0.15))
    s.add(box(W - 0.1, H, D - 0.1, 0xbfe9f7, 0, 0, 0, { material: mat(0xbfe9f7, { opacity: 0.32 }), shadow: false }))
    s.add(box(W + 0.8, 0.6, D + 0.8, 0x2d6cdf, 0, H, 0))
    for (let k = 0; k <= 4; k++) s.add(box(0.24, H, 0.24, INK, -W / 2 + (k * W) / 4, 0, D / 2))
    for (const sx of [-1, 1]) s.add(box(0.24, H, 0.24, INK, (sx * W) / 2, 0, -D / 2 + 0.3))
    s.add(box(2.6, 0.24, 0.3, INK, 0, 2.6, D / 2), box(0.2, 2.6, 0.3, INK, -1.3, 0, D / 2), box(0.2, 2.6, 0.3, INK, 1.3, 0, D / 2))
    s.add(box(9, 1.8, 0.4, INK, 0, H + 0.6, D / 2 - 0.2))
    s.add(sign('Motors', '#2d6cdf', 8.4, 1.4, 0, H + 0.8, D / 2 + 0.06))
    const c1 = car('super')
    c1.position.set(-3, 0.12, 0)
    c1.rotation.y = 0.8
    const c2 = car('coupe')
    c2.position.set(3.2, 0.12, -1)
    c2.rotation.y = -0.7
    s.add(c1, c2, box(4, 0.1, 4, 0xdedede, -3, 0.12, 0, { outline: false, shadow: false }))
    const door = place(s, 15, 40, 'N', W, D, 1.6) // door (15, 33.4)
    lot('dealership', 'Motors', door, 15, Y_G + 9.6, 40, 1.6)
    apt(15, 48.5, 13, 4.5, 8, 'concrete', ROOFS[2], -1)
    flat(16, 0.13, 8, LOTC, 15, 0, 30.5)
    staticCar('suv', 19.5, 30, 0.5, 0.13)
    keep(10.5, 30)
    keep(12, 25)
    keep(15, 25)
    add(flag(7.5, 27, 0x2d6cdf), flag(22.5, 27, 0xffd166))
    solidC(7.5, 27, 0.2, 0.2, 0.1)
    solidC(22.5, 27, 0.2, 0.2, 0.1)
    // petrol station
    flat(14, 0.13, 13, LOTC, 32.5, 0, 33)
    add(box(13, 0.8, 9, RED, 32.5, Y_G + 4.5, 33), box(12.6, 0.2, 8.6, WHITE, 32.5, Y_G + 5.3, 33))
    for (const [x, z] of [[27, 29.5], [38, 29.5], [27, 36.5], [38, 36.5]] as const) add(box(0.5, 4.5, 0.5, WHITE, x, Y_G, z)), solidC(x, z, 0.5, 0.5, 0.1)
    for (const x of [29.5, 35.5]) add(fuelPump(x, 33)), solidC(x, 33, 1.0, 3.4, 0.1)
    keep(32.5, 33)
    keep(29, 25)
    keep(36, 25)
    shop(32.5, 46, 'N', 10, 6, 4.5, 'cream', RED, 'Fuel', '#e2483d', RED)
    add(box(0.8, 6, 0.8, INK, 38.6, Y_G, 27.6), box(2.4, 1.8, 0.5, RED, 38.6, Y_G + 4.4, 27.6))
    add(sign('Fuel', '#e2483d', 2.2, 1.1, 38.6, Y_G + 4.7, 27.9))
    solidC(38.6, 27.6, 0.8, 0.8)
  }

  // ---- C3R2: The Dive + fish shop + apartments ----
  {
    const bar = building({ w: 10, d: 8, h: 4.5, wall: '#4a3b63', roof: '#ff9f43', sign: 'The Dive', signBg: '#ff9f43', seed: 13 })
    const door = place(bar, 62, 46, 'S', 10, 8) // door (62, 51.8)
    lot('bar', 'The Dive', door, 62, Y_G + 7, 46)
    add(box(10.4, 0.25, 0.25, 0xff4fa3, 62, Y_G + 4.9, 50.2, { material: mat(0xff4fa3, { emissive: 0x99205f }), outline: false, shadow: false }))
    for (const z of [44, 47.5]) {
      add(box(1, 0.8, 1, DECK, 54, Y_G, z), box(0.5, 0.5, 0.5, 0x3a3a50, 54, Y_G, z + 0.9, { shadow: false }))
      solidC(54, z, 1, 1)
    }
    shop(78, 46, 'S', 9, 8, 5, 'butter', ROOFS[2], 'Fish', '#2d6cdf', 0xf4efe6)
    apt(62, 32, 14, 9, 13, 'coral', ROOFS[3], -1)
    apt(79, 32, 10, 9, 10, 'butter', ROOFS[0], -1)
    keep(70.4, 40)
    keep(70.4, 53.4)
  }

  // ======================= beaches, promenade, marina, beach club =======================
  {
    // promenade benches + lamps (sea side of the wide south sidewalk)
    for (let x = -88; x <= 88; x += 16) {
      if (Math.abs(x - 64) < 5) continue
      add(bench(x, 65.6, true))
      solidC(x, 65.6, 2.2, 0.7)
      if (x + 8 <= 88 && Math.abs(x + 8 - 64) > 4) {
        add(streetLamp(x + 8, 65.8, 0, -1))
        solidC(x + 8, 65.8, 0.42, 0.42, 0.1)
      }
    }
    // marina: boardwalk, piers, pilings, arch
    flat(4, 0.1, 5.5, PROM, 64, 0, 69.25)
    for (const D of DECKS) add(box(D.x1 - D.x0, 0.4, D.z1 - D.z0, DECK, (D.x0 + D.x1) / 2, Y_G - 0.4, (D.z0 + D.z1) / 2))
    for (const px of PIER_X) for (const z of [80, 84.5, 89, 93.5]) for (const sx of [-1, 1]) add(box(0.45, 1.9, 0.45, PILE, px + sx * 1.75, -1.5, z, { shadow: false }))
    for (const x of [61.4, 66.6]) add(box(0.5, 3.8, 0.5, DECK, x, Y_G, 72.6)), solidC(x, 72.6, 0.5, 0.5, 0.1)
    add(box(5.8, 0.8, 0.5, DECK, 64, Y_G + 3.8, 72.6))
    const ms = sign('Marina', '#1aa0b8', 4.4, 0.7, 0, 0, 0)
    ms.position.set(64, Y_G + 3.85, 72.3)
    ms.rotation.y = Math.PI
    add(ms)
    add(box(3, 2.6, 3, 0xf4efe6, 83.5, Y_G, 74.5), box(3.6, 0.4, 3.6, 0x1aa0b8, 83.5, Y_G + 2.6, 74.5))
    solidC(83.5, 74.5, 3, 3)
    // beach club on the west beach
    add(box(9, 0.12, 22, DECK, -103.5, 0, 29))
    add(box(6, 0.16, 5, POOL, -103.5, 0, 23, { shadow: false }))
    solidC(-103.5, 23, 6, 5, 0)
    add(box(3.5, 2.6, 3, DECK, -105.5, 0.12, 35), box(4.6, 0.5, 4.2, 0xd9b45a, -105.5, 2.72, 35), box(3.2, 0.5, 2.8, 0xd9b45a, -105.5, 3.22, 35))
    const cs = sign('Beach Club', '#ff6b57', 3.8, 0.7, 0, 0, 0)
    cs.position.set(-103.68, 1.9, 35)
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
    // lighthouse on the north-east point
    add(box(4, 1, 4, STONE, 104, 0, -68), box(3, 4, 3, WHITE, 104, 1, -68), box(2.8, 3, 2.8, RED, 104, 5, -68), box(2.6, 3, 2.6, WHITE, 104, 8, -68))
    add(box(2.2, 1.6, 2.2, 0xfff3c4, 104, 11, -68, { material: mat(0xfff3c4, { emissive: 0x8a7a3a }) }), box(3, 0.6, 3, RED, 104, 12.6, -68))
    solidC(104, -68, 4, 4)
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
      if (x > 98 && z < -58) continue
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
      if (kind === 'lamp') {
        add(streetLamp(x, z, ax, az))
        solidC(x, z, 0.42, 0.42, 0.1)
      } else tree(x, z)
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
    // beach side of the ring road: a continuous line of palms
    for (let x = -90; x <= 90; x += 9) {
      prop(x, -58 - KERB, 0, 1, 'palm')
      if (Math.abs(x - 64) > 4) prop(x, 58 + KERB, 0, -1, 'palm')
    }
    for (let z = -54; z <= 54; z += 9) {
      prop(-92 - KERB, z, 1, 0, 'palm')
      prop(92 + KERB, z, -1, 0, 'palm')
    }
    // traffic lights at the cross junctions
    for (const A of [-46, 0, 46])
      for (const Z of [-20, 20]) {
        add(trafficLight(A + KERB, Z + KERB, -1, 0), trafficLight(A - KERB, Z - KERB, 1, 0))
        solidC(A + KERB, Z + KERB, 0.3, 0.3, 0.1)
        solidC(A - KERB, Z - KERB, 0.3, 0.3, 0.1)
      }
  }

  // ======================= bake everything static =======================
  collapseBaked(bakeStatic(g))

  // ======================= dynamic: water, traffic, pedestrians, boats =======================
  const waterTex = waterTexture()
  const water = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), new THREE.MeshLambertMaterial({ map: waterTex, transparent: true, opacity: 0.8 }))
  water.rotation.x = -Math.PI / 2
  water.position.y = -0.45
  water.receiveShadow = true
  water.userData.dynamic = true
  water.name = 'water'
  g.add(water)

  const agents: Agent[] = []
  const ring: [number, number][] = [[-92, -58], [92, -58], [92, 58], [-92, 58]]
  const inner: [number, number][] = [[-46, -20], [46, -20], [46, 20], [-46, 20]]
  const loops = [
    { path: laneLoop(ring, 1.75, 6), n: 4, v: 9 },
    { path: laneLoop([...ring].reverse(), 1.75, 6), n: 4, v: 9 },
    { path: laneLoop(inner, 1.75, 5), n: 2, v: 7.5 },
    { path: laneLoop([...inner].reverse(), 1.75, 5), n: 2, v: 7.5 },
  ]
  const ids = ['scoot', 'coupe', 'suv', 'super']
  let ci = 0
  for (const L of loops)
    for (let k = 0; k < L.n; k++) {
      const c = bakedCar(ids[ci++ % ids.length])
      c.userData.dynamic = true
      c.position.y = Y_ROAD
      const a: Agent = { obj: c, path: L.path, s: ((k + r() * 0.3) / L.n) * L.path.len, v: L.v, seg: 0 } // one speed per loop: cars on a lane never catch up
      stepAgent(a, 0)
      c.rotation.y = Math.atan2(a.path.x[(a.seg + 1) % a.path.x.length] - a.path.x[a.seg], a.path.z[(a.seg + 1) % a.path.x.length] - a.path.z[a.seg])
      agents.push(a)
      g.add(c)
    }

  const peds: { a: Agent; rig: CharacterRig }[] = []
  const pedBlocks: [number, number, number][] = [[1, 1, 1], [1, 2, -1], [0, 1, 1], [2, 2, -1]] // column, row, direction
  pedBlocks.forEach(([i, j, dir], n) => {
    const [x0, x1] = BX[i]
    const [z0, z1] = BZ[j]
    const e = 0.4
    let rect: [number, number][] = [[x0 - e, z0 - e], [x1 + e, z0 - e], [x1 + e, z1 + e], [x0 - e, z1 + e]]
    if (dir < 0) rect = rect.reverse()
    const rig = pedestrian(RIVALS[n % RIVALS.length].look)
    rig.position.y = Y_G
    const a: Agent = { obj: rig, path: laneLoop(rect, 0, 0.8), s: r() * 100, v: 1.4 + r() * 0.5, seg: 0 }
    a.s %= a.path.len
    stepAgent(a, 0)
    g.add(rig)
    peds.push({ a, rig })
  })

  const boats: { obj: THREE.Object3D; phase: number; y: number }[] = []
  const boatSpots: [number, number, number, number, boolean][] = [
    [56.5, 84, 0, 0xff6b57, true], [57.5, 92, Math.PI, 0xffffff, false], [70.5, 82, 0, 0x2d6cdf, true],
    [71, 90.5, Math.PI, 0xffd166, true], [43, 87, 0.1, 0x1aa0b8, true], [85, 86, -0.1, 0xffffff, false],
  ]
  for (const [x, z, rot, col, cabin] of boatSpots) {
    const b = boat(col, cabin)
    b.position.set(x, -0.75, z)
    b.rotation.y = rot
    b.userData.dynamic = true
    g.add(b)
    boats.push({ obj: b, phase: x * 0.37 + z, y: -0.75 })
  }

  // ======================= contract =======================
  const isLand = (x: number, z: number) =>
    LAND.some((b) => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1) || DECKS.some((b) => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1)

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

  return {
    group: g,
    lots,
    blockers,
    isLand,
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
    size: { minX: -110, maxX: 110, minZ: -75, maxZ: 96 },
    update(dt: number, t: number) {
      waterTex.offset.set((t * 0.012) % 1, (t * 0.03) % 1)
      for (const a of agents) stepAgent(a, dt)
      for (const p of peds) {
        stepAgent(p.a, dt)
        animateWalk(p.rig, true, dt)
      }
      for (const b of boats) {
        b.obj.position.y = b.y + Math.sin(t * 1.3 + b.phase) * 0.06
        b.obj.rotation.z = Math.sin(t * 0.9 + b.phase) * 0.035
      }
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
    if (m.isMesh) {
      meshes++
      const groups = Array.isArray(m.material) ? Math.max(m.geometry.groups.length, 1) : 1
      drawCalls += groups
      const n = m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count
      triangles += n / 3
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
  const ids: Place[] = ['home', 'clothing', 'dealership', 'bar', 'centre', 'leaderboard', 'burger', 'mart', 'arena']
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
