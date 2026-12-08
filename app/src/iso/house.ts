// Premium apartment interior shown as a cut-away dollhouse (implements houseTypes.ts).
// ~14 m x 11 m, centred on the origin. Far walls (-x, -z) are full height with windows; near
// walls (+x, +z) and partitions are cut to 1.1 m so the player is never hidden.
// Static parts are merged into one mesh per material (draw calls ~ number of materials);
// only things that move (plants, cat, curtains, fish, bubbles) are separate meshes.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { AABB } from './cityTypes'
import type { HouseSpot, HouseWorld } from './houseTypes'
import { rng } from './kit'
import { drawScreen, FLOOR_TILE, HouseMaterials, makeHouseMaterials, makeHouseTextures } from './houseProps'

// ---------- dimensions (metres) ----------
const X0 = -7
const X1 = 7
const Z0 = -5.5
const Z1 = 5.5
const H = 3.2 // far wall height
const CUT = 1.1 // cut-down wall height
const T = 0.2 // exterior wall thickness
const PT = 0.14 // partition thickness
const PAD = 0.15 // blocker padding

// ---------- small transform helpers ----------
const _q = new THREE.Quaternion()
const _e = new THREE.Euler()
function M(x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  _e.set(rx, ry, rz, 'YXZ')
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), _q.setFromEuler(_e).clone(), new THREE.Vector3(sx, sy, sz))
}

interface AddOpts {
  tint?: THREE.ColorRepresentation | THREE.Color
  uv?: number // world-projected UVs: texture repeats per metre (consistent texel density)
}

/** Collects geometry per material, then merges each bucket into a single mesh. */
class Baker {
  private buckets = new Map<THREE.Material, THREE.BufferGeometry[]>()
  private frames: THREE.Matrix4[] = []

  /** Build inside a local frame (e.g. a wall or a piece of furniture). Frames nest. */
  frame(f: THREE.Matrix4, fn: () => void) {
    const top = this.frames[this.frames.length - 1]
    this.frames.push(top ? top.clone().multiply(f) : f)
    fn()
    this.frames.pop()
  }

  add(geo: THREE.BufferGeometry, mat: THREE.Material, m: THREE.Matrix4, o: AddOpts = {}) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone()
    const top = this.frames[this.frames.length - 1]
    g.applyMatrix4(top ? top.clone().multiply(m) : m)
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k)
    g.morphAttributes = {}
    const n = g.attributes.position.count
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2))
    if (o.uv) worldUV(g, o.uv)
    if ((mat as THREE.MeshStandardMaterial).vertexColors) {
      const c = o.tint instanceof THREE.Color ? o.tint : new THREE.Color(o.tint ?? 0xffffff)
      const arr = new Float32Array(n * 3)
      for (let i = 0; i < n; i++) {
        arr[i * 3] = c.r
        arr[i * 3 + 1] = c.g
        arr[i * 3 + 2] = c.b
      }
      g.setAttribute('color', new THREE.Float32BufferAttribute(arr, 3))
    }
    const list = this.buckets.get(mat) ?? []
    list.push(g)
    this.buckets.set(mat, list)
  }

  /** One merged mesh per material. */
  build(name = 'baked') {
    const out = new THREE.Group()
    out.name = name
    this.buckets.forEach((list, mat) => {
      const merged = mergeGeometries(list, false)
      list.forEach((g) => g.dispose())
      if (!merged) return
      merged.computeBoundingSphere()
      const mesh = new THREE.Mesh(merged, mat)
      mesh.castShadow = !mat.userData.noShadow
      mesh.receiveShadow = !mat.userData.noReceive
      out.add(mesh)
    })
    this.buckets.clear()
    return out
  }

  /** Merge a single material bucket into one mesh (for animated parts). */
  single(mat: THREE.Material) {
    const g = this.build()
    const mesh = g.children.find((c) => (c as THREE.Mesh).material === mat) as THREE.Mesh
    return mesh
  }
}

/** Box-project UVs in world space so wood grain / plaster / marble keep one texel density everywhere. */
function worldUV(g: THREE.BufferGeometry, scale: number) {
  const p = g.attributes.position
  const n = g.attributes.normal
  const uv = g.attributes.uv
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i))
    const ay = Math.abs(n.getY(i))
    const az = Math.abs(n.getZ(i))
    let u: number
    let v: number
    if (ay >= ax && ay >= az) {
      u = p.getX(i)
      v = p.getZ(i)
    } else if (ax >= az) {
      u = p.getZ(i)
      v = p.getY(i)
    } else {
      u = p.getX(i)
      v = p.getY(i)
    }
    uv.setXY(i, u * scale, v * scale)
  }
  uv.needsUpdate = true
}

/** Bend a geometry around a vertical cylinder of radius R centred in front (+z): curved monitors. */
function bend(g: THREE.BufferGeometry, R: number) {
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const a = p.getX(i) / R
    const r = R - p.getZ(i)
    p.setXYZ(i, r * Math.sin(a), p.getY(i), R - r * Math.cos(a))
  }
  g.computeVertexNormals()
  return g
}

// ---------- validation (dev) ----------
/** Sanity checks for the contract: spots, stands, spawn and walkability. Returns a list of problems ([] = OK). */
export function validateHouse(h: HouseWorld): string[] {
  const errs: string[] = []
  const R = 0.35
  const clear = (x: number, z: number) => {
    if (!h.isFloor(x, z)) return false
    for (const b of h.blockers) {
      const dx = Math.max(b.x0 - x, 0, x - b.x1)
      const dz = Math.max(b.z0 - z, 0, z - b.z1)
      if (dx * dx + dz * dz < R * R) return false
    }
    return true
  }
  for (const b of h.blockers) if (!(b.x0 < b.x1 && b.z0 < b.z1)) errs.push(`degenerate blocker ${JSON.stringify(b)}`)
  const ids: HouseSpot[] = ['pc', 'bed', 'wardrobe', 'door']
  for (const id of ids) {
    const n = h.spots.filter((s) => s.id === id).length
    if (n !== 1) errs.push(`spot ${id} appears ${n} times`)
  }
  if (!clear(h.spawn.x, h.spawn.z)) errs.push('spawn is not on clear floor')
  // grid BFS from spawn
  const S = 0.25
  const { minX, maxX, minZ, maxZ } = h.bounds
  const nx = Math.floor((maxX - minX) / S) + 1
  const nz = Math.floor((maxZ - minZ) / S) + 1
  const ok = new Uint8Array(nx * nz)
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) ok[j * nx + i] = clear(minX + i * S, minZ + j * S) ? 1 : 0
  const seen = new Uint8Array(nx * nz)
  const cellOf = (x: number, z: number) => {
    // nearest clear cell within 0.3 m
    let best = -1
    let bd = 0.3
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < nz; j++) {
        if (!ok[j * nx + i]) continue
        const d = Math.hypot(minX + i * S - x, minZ + j * S - z)
        if (d <= bd) {
          bd = d
          best = j * nx + i
        }
      }
    return best
  }
  const start = cellOf(h.spawn.x, h.spawn.z)
  if (start < 0) errs.push('no walkable grid cell near spawn')
  else {
    const q = [start]
    seen[start] = 1
    while (q.length) {
      const c = q.pop()!
      const i = c % nx
      const j = (c - i) / nx
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di
        const b = j + dj
        if (a < 0 || b < 0 || a >= nx || b >= nz) continue
        const k = b * nx + a
        if (ok[k] && !seen[k]) {
          seen[k] = 1
          q.push(k)
        }
      }
    }
  }
  for (const s of h.spots) {
    if (!clear(s.stand.x, s.stand.z)) errs.push(`stand for ${s.id} is not on clear floor`)
    const c = cellOf(s.stand.x, s.stand.z)
    if (c < 0 || !seen[c]) errs.push(`stand for ${s.id} is not reachable from spawn`)
    if (Math.hypot(s.focus.x - s.stand.x, s.focus.z - s.stand.z) > 2.2) errs.push(`focus for ${s.id} is far from its stand`)
  }
  return errs
}

// ---------- the house ----------
export function buildHouse(): HouseWorld {
  const tex = makeHouseTextures()
  const mt: HouseMaterials = makeHouseMaterials(tex)
  const root = new THREE.Group()
  root.name = 'house'
  const bk = new Baker()
  const blockers: AABB[] = []
  const r = rng(2026)

  // geometry caches (sources only; Baker clones them)
  const cache = new Map<string, THREE.BufferGeometry>()
  const cached = <G extends THREE.BufferGeometry>(k: string, make: () => G) => {
    let g = cache.get(k)
    if (!g) cache.set(k, (g = make()))
    return g as G
  }
  const rbox = (w: number, h: number, d: number, rad = 0.03) => {
    const rr = Math.min(rad, 0.45 * Math.min(w, h, d))
    return cached(`r${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}|${rr.toFixed(3)}`, () => (rr < 0.004 ? new THREE.BoxGeometry(w, h, d) : new RoundedBoxGeometry(w, h, d, 2, rr)))
  }
  const box = (w: number, h: number, d: number) => cached(`b${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}`, () => new THREE.BoxGeometry(w, h, d))
  const cyl = (rt: number, rb: number, h: number, seg = 20, open = false) => cached(`c${rt}|${rb}|${h}|${seg}|${open}`, () => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open))
  const sph = (rad: number, ws = 16, hs = 12) => cached(`s${rad}|${ws}|${hs}`, () => new THREE.SphereGeometry(rad, ws, hs))

  /** Rounded box with its bottom at y. */
  const B = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, o: AddOpts & { r?: number; ry?: number; rx?: number; rz?: number } = {}) =>
    bk.add(o.r === 0 ? box(w, h, d) : rbox(w, h, d, o.r ?? 0.03), mat, M(x, y + h / 2, z, o.ry ?? 0, o.rx ?? 0, o.rz ?? 0), o)
  /** Cylinder with its bottom at y. */
  const C = (rt: number, rb: number, h: number, mat: THREE.Material, x: number, y: number, z: number, o: AddOpts & { seg?: number; open?: boolean; rx?: number; rz?: number } = {}) =>
    bk.add(cyl(rt, rb, h, o.seg ?? 20, o.open ?? false), mat, M(x, y + h / 2, z, 0, o.rx ?? 0, o.rz ?? 0), o)
  const S = (rad: number, mat: THREE.Material, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, o: AddOpts = {}) => bk.add(sph(rad), mat, M(x, y, z, 0, 0, 0, sx, sy, sz), o)
  const block = (x0: number, x1: number, z0: number, z1: number) => blockers.push({ x0: x0 - PAD, x1: x1 + PAD, z0: z0 - PAD, z1: z1 + PAD })
  const blockC = (x: number, z: number, w: number, d: number) => block(x - w / 2, x + w / 2, z - d / 2, z + d / 2)

  const WHITE = 0xf2efe9
  const BLACK = 0x1d1e22
  const SAGE = 0x7e9585
  const glowWarm = new THREE.Color().setRGB(3.2, 2.3, 1.3)
  const glowLed = new THREE.Color().setRGB(1.5, 1.1, 0.68)

  // =====================================================================
  // shell: slab, floor, walls
  // =====================================================================
  B(X1 - X0 + 0.5, 0.3, Z1 - Z0 + 0.5, mt.satin, 0, -0.3, 0, { r: 0.02, tint: 0x3a3631 })
  {
    const fg = new THREE.PlaneGeometry(X1 - X0, Z1 - Z0)
    fg.rotateX(-Math.PI / 2)
    bk.add(fg, mt.floor, M(0, 0.002, 0), { uv: 1 / FLOOR_TILE })
  }

  interface Opening { u0: number; u1: number; sill: number; top: number }
  /** A wall in a local frame: u along the wall, y up, n into the room (wall body is n in [-thick, 0]). */
  const wallRun = (u0: number, u1: number, h: number, ops: Opening[], mat: THREE.Material, thick = T) => {
    const seg = (a: number, b: number, y0: number, y1: number) => {
      if (b - a < 0.001 || y1 - y0 < 0.001) return
      bk.add(box(b - a, y1 - y0, thick), mat, M((a + b) / 2, (y0 + y1) / 2, -thick / 2), { uv: 1 / 2.5 })
    }
    let cur = u0
    for (const o of [...ops].sort((a, b) => a.u0 - b.u0)) {
      seg(cur, o.u0, 0, h)
      seg(o.u0, o.u1, 0, o.sill)
      seg(o.u0, o.u1, o.top, h)
      cur = o.u1
    }
    seg(cur, u1, 0, h)
    // top cap + skirting (skirting skips door openings)
    B(u1 - u0, 0.03, thick + 0.02, mt.satin, (u0 + u1) / 2, h, -thick / 2, { r: 0.008, tint: WHITE })
    let s = u0
    for (const o of [...ops].filter((q) => q.sill === 0).sort((a, b) => a.u0 - b.u0)) {
      if (o.u0 - s > 0.01) B(o.u0 - s, 0.1, 0.018, mt.satin, (s + o.u0) / 2, 0, 0.009, { r: 0.004, tint: WHITE })
      s = o.u1
    }
    if (u1 - s > 0.01) B(u1 - s, 0.1, 0.018, mt.satin, (s + u1) / 2, 0, 0.009, { r: 0.004, tint: WHITE })
  }

  /** Window furniture in a wall's local frame: black frame + mullions, glass, backlit view, oak sill. */
  const windowIn = (o: Opening, view: [number, number, number, number]) => {
    const w = o.u1 - o.u0
    const h = o.top - o.sill
    const cu = (o.u0 + o.u1) / 2
    const n = -T / 2
    const fw = 0.05
    B(w, fw, 0.07, mt.satin, cu, o.sill, n, { r: 0.006, tint: BLACK })
    B(w, fw, 0.07, mt.satin, cu, o.top - fw, n, { r: 0.006, tint: BLACK })
    B(fw, h, 0.07, mt.satin, o.u0 + fw / 2, o.sill, n, { r: 0.006, tint: BLACK })
    B(fw, h, 0.07, mt.satin, o.u1 - fw / 2, o.sill, n, { r: 0.006, tint: BLACK })
    const panes = Math.max(1, Math.round(w / 1.0))
    for (let i = 1; i < panes; i++) B(0.04, h, 0.06, mt.satin, o.u0 + (w * i) / panes, o.sill, n, { r: 0.006, tint: BLACK })
    if (h > 1.6) B(w, 0.04, 0.06, mt.satin, cu, o.top - 0.5, n, { r: 0.006, tint: BLACK })
    const glass = new THREE.PlaneGeometry(w, h)
    bk.add(glass, mt.glass, M(cu, o.sill + h / 2, n + 0.005))
    // view plane sits inside the wall thickness so it never pokes above the wall; UV crop per window
    const vg = new THREE.PlaneGeometry(w + 0.02, h + 0.02)
    const uv = vg.attributes.uv
    for (let i = 0; i < uv.count; i++) uv.setXY(i, view[0] + uv.getX(i) * (view[2] - view[0]), view[1] + uv.getY(i) * (view[3] - view[1]))
    bk.add(vg, mt.view, M(cu, o.sill + h / 2, -T + 0.012))
    if (o.sill > 0) B(w + 0.12, 0.035, T * 0.6 + 0.06, mt.oak, cu, o.sill - 0.035, -T * 0.3 + 0.03, { r: 0.008, uv: 1 / 1.2 })
  }

  // -z wall (A): u = x, n = +z
  const FA = M(0, 0, Z0)
  const kitchenWin: Opening = { u0: 4.9, u1: 6.3, sill: 1.4, top: 2.6 }
  bk.frame(FA, () => {
    wallRun(X0, X1 + T, H, [kitchenWin], mt.plasterWarm)
    windowIn(kitchenWin, [0.62, 0.4, 0.62 + 1.4 / 8, 0.4 + 1.2 / 4])
  })
  // -x wall (B): u = -z, n = +x
  const FB = M(X0, 0, 0, Math.PI / 2)
  const doorOp: Opening = { u0: -5.2, u1: -3.9, sill: 0, top: 2.4 } // z in [3.9, 5.2]
  const livingWin: Opening = { u0: -1.2, u1: 1.6, sill: 0.45, top: 2.75 } // z in [-1.6, 1.2]
  const officeWin: Opening = { u0: 2.7, u1: 4.9, sill: 0.85, top: 2.75 } // z in [-4.9, -2.7]
  bk.frame(FB, () => {
    wallRun(-(Z1 + T), -(Z0 - T), H, [doorOp, livingWin, officeWin], mt.plasterSage)
    windowIn(livingWin, [0.02, 0.27, 0.02 + 2.8 / 8, 0.27 + 2.3 / 4])
    windowIn(officeWin, [0.42, 0.33, 0.42 + 2.2 / 8, 0.33 + 1.9 / 4])
    // front door: walnut slab, brass lever, white architrave
    const dw = doorOp.u1 - doorOp.u0
    const du = (doorOp.u0 + doorOp.u1) / 2
    B(dw - 0.04, doorOp.top - 0.02, 0.05, mt.walnut, du, 0, -T / 2, { r: 0.01, uv: 1 / 1.2 })
    for (let i = 0; i < 3; i++) B(dw - 0.3, 0.012, 0.012, mt.satin, du, 0.6 + i * 0.6, -T / 2 + 0.03, { r: 0, tint: 0x3a2618 })
    C(0.03, 0.03, 0.03, mt.brass, doorOp.u1 - 0.12, 1.02, -T / 2 + 0.04, { rx: Math.PI / 2 })
    B(0.16, 0.022, 0.022, mt.brass, doorOp.u1 - 0.18, 1.0, -T / 2 + 0.07, { r: 0.008 })
    B(0.08, doorOp.top + 0.08, 0.02, mt.satin, doorOp.u0 - 0.04, 0, 0.01, { r: 0.005, tint: WHITE })
    B(0.08, doorOp.top + 0.08, 0.02, mt.satin, doorOp.u1 + 0.04, 0, 0.01, { r: 0.005, tint: WHITE })
    B(dw + 0.16, 0.08, 0.02, mt.satin, du, doorOp.top, 0.01, { r: 0.005, tint: WHITE })
    // curtain rod over the living window
    C(0.015, 0.015, 3.9, mt.brass, 0.2, 2.92, 0.09, { rz: Math.PI / 2, seg: 10 })
    S(0.03, mt.brass, -1.75, 2.935, 0.09)
    S(0.03, mt.brass, 2.15, 2.935, 0.09)
  })
  block(X0 - T, X0, Z0 - T, Z1 + T)
  block(X0, X1 + T, Z0 - T, Z0)

  // near walls (+x, +z) and partitions, cut to 1.1 m with a clean cap and skirting both sides
  const cutWall = (x0: number, x1: number, z0: number, z1: number, mat: THREE.Material) => {
    bk.add(box(x1 - x0, CUT, z1 - z0), mat, M((x0 + x1) / 2, CUT / 2, (z0 + z1) / 2), { uv: 1 / 2.5 })
    B(x1 - x0 + 0.02, 0.035, z1 - z0 + 0.03, mt.oak, (x0 + x1) / 2, CUT, (z0 + z1) / 2, { r: 0.01, uv: 1 / 1.2 })
    const alongX = x1 - x0 > z1 - z0
    for (const s of [-1, 1]) {
      if (alongX) B(x1 - x0, 0.1, 0.016, mt.satin, (x0 + x1) / 2, 0, (s < 0 ? z0 : z1) + s * 0.008, { r: 0.004, tint: WHITE })
      else B(0.016, 0.1, z1 - z0, mt.satin, (s < 0 ? x0 : x1) + s * 0.008, 0, (z0 + z1) / 2, { r: 0.004, tint: WHITE })
    }
    block(x0, x1, z0, z1)
  }
  cutWall(X1, X1 + T, Z0, Z1 + T, mt.plasterWarm) // +x
  cutWall(X0, X1, Z1, Z1 + T, mt.plasterWarm) // +z
  cutWall(1.8, X1, 0.6 - PT / 2, 0.6 + PT / 2, mt.plasterWarm) // P1: kitchen | bedroom
  cutWall(1.8 - PT / 2, 1.8 + PT / 2, 2.6, Z1, mt.plasterWarm) // P2: dining | bedroom

  // =====================================================================
  // OFFICE (back-left): gaming desk, curved monitor, RGB, chair, neon
  // =====================================================================
  const deskX = -5.5
  const deskZ = -5.08
  B(2.5, 0.05, 0.8, mt.walnut, deskX, 0.73, deskZ, { r: 0.015, uv: 1 / 1.2 })
  for (const sx of [-1.15, 1.15]) {
    B(0.05, 0.7, 0.05, mt.satin, deskX + sx, 0.03, deskZ - 0.3, { r: 0.01, tint: BLACK })
    B(0.05, 0.7, 0.05, mt.satin, deskX + sx, 0.03, deskZ + 0.3, { r: 0.01, tint: BLACK })
    B(0.06, 0.03, 0.72, mt.satin, deskX + sx, 0, deskZ, { r: 0.01, tint: BLACK })
    B(0.05, 0.04, 0.7, mt.satin, deskX + sx, 0.69, deskZ, { r: 0.01, tint: BLACK })
  }
  B(2.3, 0.04, 0.05, mt.satin, deskX, 0.66, deskZ - 0.33, { r: 0.01, tint: BLACK })
  block(deskX - 1.25, deskX + 1.25, Z0, deskZ + 0.4)
  // monitor: bent screen + shell + steel stand
  const monY = 0.98
  const monZ = -5.24
  {
    const R = 1.5
    const scr = bend(new THREE.PlaneGeometry(1.25, 0.52, 24, 1), R)
    bk.add(scr, mt.screen, M(deskX, monY + 0.29, monZ))
    const shell = bend(new THREE.BoxGeometry(1.3, 0.57, 0.035, 24, 1, 1), R)
    bk.add(shell, mt.satin, M(deskX, monY + 0.29, monZ - 0.022), { tint: 0x15161a })
    B(0.06, 0.32, 0.04, mt.steel, deskX, 0.78, monZ - 0.06, { r: 0.01 })
    B(0.34, 0.012, 0.22, mt.steel, deskX, 0.78, monZ - 0.02, { r: 0.006 })
    // speakers
    for (const sx of [-0.78, 0.78]) {
      B(0.13, 0.22, 0.14, mt.satin, deskX + sx, 0.78, monZ + 0.02, { r: 0.02, tint: 0x24252b })
      C(0.04, 0.04, 0.005, mt.satin, deskX + sx, 0.9, monZ + 0.09, { rx: Math.PI / 2, tint: 0x0d0d10 })
    }
  }
  // keyboard + RGB underglow strip + mouse
  B(0.9, 0.004, 0.4, mt.matte, deskX, 0.78, -4.88, { r: 0, tint: 0x24262c })
  B(0.52, 0.004, 0.18, mt.rgb, deskX, 0.784, -4.86, { r: 0 })
  B(0.5, 0.025, 0.16, mt.satin, deskX, 0.788, -4.86, { r: 0.008, tint: 0x18191d })
  B(0.06, 0.03, 0.1, mt.satin, deskX + 0.42, 0.784, -4.86, { r: 0.015, tint: 0x18191d })
  // PC tower with glass side + RGB fans, facing the camera (+x)
  {
    const tx = -4.48
    const tz = -5.12
    B(0.22, 0.48, 0.45, mt.satin, tx, 0.78, tz, { r: 0.012, tint: 0x141518 })
    B(0.004, 0.42, 0.39, mt.glass, tx + 0.112, 0.81, tz, { r: 0 })
    for (const fy of [0.92, 1.1]) {
      const ring = cached('fanRing', () => new THREE.TorusGeometry(0.055, 0.007, 6, 24))
      bk.add(ring, mt.rgb, M(tx + 0.1, fy, tz + 0.08, Math.PI / 2))
    }
    B(0.004, 0.3, 0.01, mt.rgb, tx + 0.105, 0.86, tz - 0.17, { r: 0 })
  }
  // gaming chair (back toward +z)
  const chairX = -5.85
  const chairZ = -4.05
  bk.frame(M(chairX, 0, chairZ, 0.25), () => {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2
      bk.add(rbox(0.3, 0.035, 0.05, 0.012), mt.satin, M(Math.sin(a) * 0.15, 0.06, Math.cos(a) * 0.15, a + Math.PI / 2), { tint: BLACK })
      S(0.025, mt.satin, Math.sin(a) * 0.29, 0.025, Math.cos(a) * 0.29, 1, 1, 1, { tint: 0x101012 })
    }
    C(0.025, 0.025, 0.36, mt.chrome, 0, 0.08, 0)
    B(0.54, 0.1, 0.52, mt.leather, 0, 0.44, 0, { r: 0.04, tint: 0x1a1b1f })
    B(0.3, 0.012, 0.44, mt.leather, 0, 0.54, 0, { r: 0.004, tint: 0x2bbf7e })
    bk.add(rbox(0.52, 0.84, 0.1, 0.045), mt.leather, M(0, 0.98, 0.27, 0, -0.14), { tint: 0x1a1b1f })
    bk.add(rbox(0.16, 0.7, 0.012, 0.004), mt.leather, M(0, 0.95, 0.215, 0, -0.14), { tint: 0x2bbf7e })
    bk.add(rbox(0.3, 0.12, 0.08, 0.04), mt.leather, M(0, 1.33, 0.33, 0, -0.14), { tint: 0x1a1b1f })
    for (const sx of [-0.3, 0.3]) {
      B(0.04, 0.22, 0.04, mt.satin, sx, 0.5, 0.05, { r: 0.01, tint: BLACK })
      B(0.08, 0.035, 0.26, mt.leather, sx, 0.72, 0.03, { r: 0.015, tint: 0x1a1b1f })
    }
  })
  blockC(chairX, chairZ, 0.6, 0.6)
  // wall decor: framed print + neon "up-trend" sign
  bk.frame(FA, () => {
    const fx = -6.25
    B(0.84, 0.64, 0.035, mt.satin, fx, 1.72, 0.018, { r: 0.006, tint: 0x1a1a1c })
    const ag = new THREE.PlaneGeometry(0.72, 0.52)
    const auv = ag.attributes.uv
    for (let i = 0; i < auv.count; i++) auv.setXY(i, auv.getX(i) * 0.5, 0.12 + auv.getY(i) * 0.76)
    bk.add(ag, mt.art, M(fx, 2.04, 0.037))
    // neon zig-zag arrow
    const pts = [
      [-4.95, 1.75],
      [-4.65, 2.05],
      [-4.45, 1.9],
      [-4.05, 2.35],
    ]
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i]
      const [bx, by] = pts[i + 1]
      const len = Math.hypot(bx - ax, by - ay)
      bk.add(cyl(0.012, 0.012, len, 8), mt.glow, M((ax + bx) / 2, (ay + by) / 2, 0.06, 0, 0, Math.atan2(bx - ax, by - ay) * -1), { tint: new THREE.Color().setRGB(0.25, 2.4, 0.9) })
    }
    bk.add(cyl(0.012, 0.012, 0.16, 8), mt.glow, M(-4.11, 2.32, 0.06, 0, 0, Math.PI / 2), { tint: new THREE.Color().setRGB(0.25, 2.4, 0.9) })
    bk.add(cyl(0.012, 0.012, 0.16, 8), mt.glow, M(-4.04, 2.27, 0.06, 0, 0, 0), { tint: new THREE.Color().setRGB(0.25, 2.4, 0.9) })
    B(1.05, 0.75, 0.012, mt.glass, -4.5, 1.68, 0.03, { r: 0 })
  })

  // =====================================================================
  // LIVING (back-centre): walnut slat media wall, TV, shelving, velvet sofa, rug, lamp, armchair
  // =====================================================================
  bk.frame(FA, () => {
    B(3.3, 3.04, 0.01, mt.matte, -0.5, 0.1, 0.006, { r: 0, tint: 0x2a2421 })
    for (let u = -2.13; u <= 1.13; u += 0.09) B(0.048, 3.04, 0.03, mt.walnut, u, 0.1, 0.02, { r: 0.008, uv: 1 / 1.2 })
    B(1.5, 0.86, 0.04, mt.tv, -0.5, 1.13, 0.065, { r: 0.008 })
    B(1.44, 0.8, 0.002, mt.tv, -0.5, 1.16, 0.086, { r: 0 })
  })
  // console
  B(2.7, 0.44, 0.45, mt.walnut, -0.5, 0.18, -5.24, { r: 0.02, uv: 1 / 1.2 })
  for (const dx of [-0.45, 0.45]) B(0.006, 0.38, 0.004, mt.matte, -0.5 + dx, 0.21, -5.013, { r: 0, tint: 0x2a1a10 })
  for (const [dx, dz] of [[-1.25, -0.16], [1.25, -0.16], [-1.25, 0.16], [1.25, 0.16]]) C(0.018, 0.012, 0.18, mt.brass, -0.5 + dx, 0, -5.24 + dz)
  B(1.0, 0.07, 0.1, mt.satin, -0.5, 0.62, -5.3, { r: 0.02, tint: 0x1e1f23 })
  block(-1.85, 0.85, Z0, -5.015)
  // vase + books on console
  const vaseGeo = cached('vase', () => new THREE.LatheGeometry([[0.001, 0], [0.07, 0.01], [0.1, 0.1], [0.08, 0.22], [0.035, 0.3], [0.045, 0.34]].map(([x, y]) => new THREE.Vector2(x, y)), 20))
  bk.add(vaseGeo, mt.gloss, M(0.55, 0.62, -5.27), { tint: 0xd9cfc0 })
  const books = [0x2f4858, 0x8b3a3a, 0xd4a24c, 0x3c6e71, 0xe8dcc4, 0x5b4b8a, 0x1f2a38, 0xb5651d, 0x6d8b74]
  B(0.32, 0.04, 0.24, mt.matte, -1.55, 0.62, -5.25, { r: 0.004, tint: books[0] })
  B(0.3, 0.035, 0.22, mt.matte, -1.55, 0.66, -5.25, { r: 0.004, tint: books[4], ry: 0.12 })
  // shelving units flanking the media wall
  const shelfUnit = (cx: number, seed: number) => {
    const rr = rng(seed)
    const z = -5.31
    for (const [dx, dz] of [[-0.43, -0.17], [0.43, -0.17], [-0.43, 0.17], [0.43, 0.17]]) B(0.025, 2.3, 0.025, mt.satin, cx + dx, 0, z + dz, { r: 0.005, tint: BLACK })
    for (const y of [0.04, 0.5, 0.98, 1.46, 1.94, 2.28]) {
      B(0.9, 0.032, 0.38, mt.oak, cx, y, z, { r: 0.008, uv: 1 / 1.2 })
      if (y > 2.2) continue
      // decor on each shelf
      let x = cx - 0.38
      const top = y + 0.032
      while (x < cx + 0.36) {
        const k = rr()
        if (k < 0.55) {
          const n = 3 + Math.floor(rr() * 6)
          for (let i = 0; i < n && x < cx + 0.38; i++) {
            const bw = 0.025 + rr() * 0.025
            const bh = 0.2 + rr() * 0.12
            B(bw, bh, 0.2 + rr() * 0.06, mt.matte, x + bw / 2, top, z + 0.02, { r: 0.003, tint: books[Math.floor(rr() * books.length)] })
            x += bw + 0.003
          }
          x += 0.04
        } else if (k < 0.75) {
          bk.add(vaseGeo, mt.gloss, M(x + 0.08, top, z, 0, 0, 0, 0.6, 0.6 + rr() * 0.4, 0.6), { tint: [0xe9e4dc, 0x2e3b36, 0xc8714c][Math.floor(rr() * 3)] })
          x += 0.2
        } else if (k < 0.9) {
          S(0.05, mt.brass, x + 0.06, top + 0.05, z)
          x += 0.16
        } else {
          C(0.05, 0.04, 0.09, mt.gloss, x + 0.07, top, z, { tint: 0xf0ece4 })
          for (let i = 0; i < 6; i++) S(0.035, mt.leaves, x + 0.07 + (rr() - 0.5) * 0.06, top + 0.12 + rr() * 0.06, z + (rr() - 0.5) * 0.06, 1, 0.7, 1, { tint: [0x3f7d4f, 0x55945c, 0x2f6a43][i % 3] })
          x += 0.18
        }
      }
    }
    block(cx - 0.45, cx + 0.45, Z0, z + 0.19)
  }
  shelfUnit(-2.7, 91)
  shelfUnit(1.7, 92)
  // rug
  B(4.2, 0.012, 4.1, mt.rug, -0.5, 0.004, -2.55, { r: 0, tint: 0xffffff })
  // velvet sofa (front faces -z toward the TV)
  const sofaX = -0.5
  const sofaZ = -1.45
  const VELVET = 0x2f5a4c
  bk.frame(M(sofaX, 0, sofaZ, Math.PI), () => {
    B(2.6, 0.08, 0.8, mt.walnut, 0, 0.0, -0.02, { r: 0.01, uv: 1 / 1.2 })
    B(2.8, 0.3, 1.0, mt.fabric, 0, 0.08, 0, { r: 0.06, tint: VELVET })
    for (const x of [-0.88, 0, 0.88]) {
      B(0.86, 0.16, 0.74, mt.fabric, x, 0.37, 0.1, { r: 0.07, tint: VELVET })
      bk.add(rbox(0.86, 0.5, 0.24, 0.1), mt.fabric, M(x, 0.7, -0.27, 0, -0.12), { tint: VELVET })
    }
    B(2.8, 0.5, 0.18, mt.fabric, 0, 0.36, -0.41, { r: 0.06, tint: VELVET })
    for (const x of [-1.32, 1.32]) B(0.18, 0.34, 1.0, mt.fabric, x, 0.36, 0, { r: 0.08, tint: VELVET })
    bk.add(rbox(0.42, 0.42, 0.14, 0.07), mt.fabric, M(-0.95, 0.74, -0.08, 0.15, -0.2, 0.1), { tint: 0xc9a24b })
    bk.add(rbox(0.4, 0.4, 0.14, 0.07), mt.fabric, M(0.95, 0.74, -0.08, -0.2, -0.2, -0.12), { tint: 0xb8613f })
    bk.add(rbox(0.6, 0.03, 0.9, 0.015), mt.fabric, M(0.6, 0.545, 0.12, 0.1), { tint: 0xe6dccb })
  })
  blockC(sofaX, sofaZ, 2.8, 1.0)
  // coffee table: marble top on walnut plinth + decor
  const ctX = -0.5
  const ctZ = -3.2
  B(1.0, 0.34, 0.48, mt.walnut, ctX, 0.02, ctZ, { r: 0.04, uv: 1 / 1.2 })
  B(1.3, 0.06, 0.76, mt.marble, ctX, 0.36, ctZ, { r: 0.03, uv: 1 / 2.4 })
  B(0.34, 0.04, 0.26, mt.matte, ctX - 0.3, 0.42, ctZ + 0.05, { r: 0.004, tint: books[2], ry: 0.2 })
  B(0.3, 0.035, 0.22, mt.matte, ctX - 0.3, 0.46, ctZ + 0.05, { r: 0.004, tint: books[6], ry: 0.05 })
  C(0.18, 0.18, 0.015, mt.brass, ctX + 0.25, 0.42, ctZ - 0.05)
  C(0.04, 0.04, 0.09, mt.gloss, ctX + 0.2, 0.435, ctZ - 0.05, { tint: 0xf3efe6 })
  C(0.006, 0.006, 0.02, mt.glow, ctX + 0.2, 0.525, ctZ - 0.05, { tint: glowWarm, seg: 6 })
  S(0.05, mt.gloss, ctX + 0.34, 0.47, ctZ - 0.02, 1, 1, 1, { tint: 0xc8714c })
  blockC(ctX, ctZ, 1.3, 0.76)
  // arc floor lamp beside the sofa
  const flX = -2.35
  const flZ = -1.25
  C(0.17, 0.17, 0.03, mt.marble, flX, 0, flZ, { uv: 1 / 2.4 })
  C(0.012, 0.012, 1.55, mt.brass, flX, 0.03, flZ, { seg: 10 })
  C(0.2, 0.25, 0.26, mt.shade, flX, 1.5, flZ, { open: true, seg: 28 })
  S(0.04, mt.glow, flX, 1.58, flZ, 1, 1, 1, { tint: glowWarm })
  block(flX - 0.2, flX + 0.2, flZ - 0.2, flZ + 0.2)
  // boucle armchair by the living window + side table
  const acX = -5.6
  const acZ = -0.2
  const BOUCLE = 0xe6dfd2
  bk.frame(M(acX, 0, acZ, Math.PI / 2 - 0.35), () => {
    for (const [lx, lz] of [[-0.32, -0.32], [0.32, -0.32], [-0.32, 0.32], [0.32, 0.32]]) C(0.02, 0.015, 0.14, mt.walnut, lx, 0, lz, { uv: 1 / 1.2 })
    B(0.86, 0.28, 0.86, mt.fabric, 0, 0.14, 0, { r: 0.1, tint: BOUCLE })
    B(0.66, 0.13, 0.66, mt.fabric, 0, 0.4, 0.06, { r: 0.06, tint: BOUCLE })
    bk.add(rbox(0.86, 0.5, 0.2, 0.09), mt.fabric, M(0, 0.62, -0.34, 0, -0.1), { tint: BOUCLE })
    for (const x of [-0.37, 0.37]) B(0.14, 0.26, 0.82, mt.fabric, x, 0.4, 0, { r: 0.06, tint: BOUCLE })
    bk.add(rbox(0.36, 0.34, 0.12, 0.06), mt.fabric, M(0.1, 0.66, -0.18, 0.2, -0.25), { tint: 0x6f8f7a })
  })
  blockC(acX, acZ, 0.95, 0.95)
  C(0.22, 0.22, 0.03, mt.oak, -6.35, 0.52, 0.75, { uv: 1 / 1.2 })
  C(0.03, 0.03, 0.52, mt.satin, -6.35, 0, 0.75, { tint: BLACK, seg: 10 })
  C(0.14, 0.14, 0.015, mt.satin, -6.35, 0, 0.75, { tint: BLACK })
  C(0.045, 0.04, 0.1, mt.gloss, -6.3, 0.55, 0.72, { tint: 0x2e3b36 })
  block(-6.57, -6.13, 0.53, 0.97)

  // =====================================================================
  // KITCHEN (back-right): fridge, pantry, sage lacquer runs, marble, island + stools, pendants
  // =====================================================================
  // fridge (brushed steel French doors) + oak housing
  B(0.95, 2.02, 0.66, mt.satin, 2.95, 0, -5.17, { r: 0.01, tint: 0x2a2b2e })
  for (const dx of [-0.225, 0.225]) {
    B(0.44, 1.96, 0.06, mt.steel, 2.95 + dx, 0.04, -4.82, { r: 0.015 })
    C(0.012, 0.012, 0.7, mt.chrome, 2.95 + dx * 0.25, 0.9, -4.76, { seg: 10 })
  }
  B(1.0, 0.36, 0.66, mt.oak, 2.95, 2.04, -5.17, { r: 0.012, uv: 1 / 1.2 })
  B(0.66, 2.4, 0.66, mt.oak, 3.78, 0, -5.17, { r: 0.012, uv: 1 / 1.2 })
  B(0.006, 2.3, 0.004, mt.matte, 3.78, 0.05, -4.838, { r: 0, tint: 0x5a4028 })
  C(0.01, 0.01, 0.5, mt.brass, 3.74, 0.95, -4.82, { seg: 8 })
  C(0.01, 0.01, 0.5, mt.brass, 3.82, 0.95, -4.82, { seg: 8 })
  block(2.45, 4.11, Z0, -4.79)
  // counter run along -z and L-run along the +x cut wall
  const baseRun = (cx: number, cz: number, w: number, d: number, frontAxis: 'z' | 'x') => {
    // frontAxis 'z': front faces +z (run along the -z wall); 'x': front faces -x (run along the +x wall)
    const fz = frontAxis === 'z'
    B(w - (fz ? 0.06 : 0.08), 0.08, d - (fz ? 0.08 : 0.06), mt.satin, cx + (fz ? 0 : 0.04), 0, cz - (fz ? 0.04 : 0), { r: 0, tint: 0x24252a })
    B(w, 0.8, d, mt.gloss, cx, 0.08, cz, { r: 0.012, tint: SAGE })
    const len = fz ? w : d
    const doors = Math.round(len / 0.6)
    for (let i = 0; i < doors; i++) {
      const t = -len / 2 + (len * (i + 0.5)) / doors
      const seam = -len / 2 + (len * i) / doors
      if (fz) {
        if (i > 0) B(0.006, 0.78, 0.004, mt.matte, cx + seam, 0.09, cz + d / 2 + 0.002, { r: 0, tint: 0x3e4a42 })
        B(0.16, 0.014, 0.02, mt.brass, cx + t, 0.78, cz + d / 2 + 0.012, { r: 0.006 })
      } else {
        if (i > 0) B(0.004, 0.78, 0.006, mt.matte, cx - w / 2 - 0.002, 0.09, cz + seam, { r: 0, tint: 0x3e4a42 })
        B(0.02, 0.014, 0.16, mt.brass, cx - w / 2 - 0.012, 0.78, cz + t, { r: 0.006 })
      }
    }
    B(w + (fz ? 0.02 : 0.03), 0.04, d + (fz ? 0.03 : 0.02), mt.marble, cx - (fz ? 0 : 0.015), 0.88, cz + (fz ? 0.015 : 0), { r: 0.006, uv: 1 / 2.4 })
  }
  baseRun(5.555, -5.2, 2.89, 0.6, 'z')
  baseRun(6.7, -3.925, 0.6, 1.85, 'x')
  block(4.11, X1, Z0, -4.84)
  block(6.38, X1, -4.85, -3.0)
  // backsplash, uppers, LED strips
  bk.frame(FA, () => {
    B(2.89, 0.48, 0.015, mt.marble, 5.555, 0.92, 0.008, { r: 0, uv: 1 / 2.4 })
    for (const [cx, w] of [[4.475, 0.75], [6.65, 0.7]]) {
      B(w, 0.8, 0.35, mt.gloss, cx, 1.5, 0.175, { r: 0.012, tint: SAGE })
      B(0.16, 0.014, 0.02, mt.brass, cx, 1.53, 0.36, { r: 0.006 })
      B(w - 0.06, 0.01, 0.02, mt.glow, cx, 1.49, 0.3, { r: 0, tint: glowLed })
    }
    // open oak shelf with jars across the window head
    B(1.4, 0.035, 0.24, mt.oak, 5.6, 2.62, 0.12, { r: 0.008, uv: 1 / 1.2 })
    for (let i = 0; i < 5; i++) C(0.045, 0.045, 0.12 + (i % 2) * 0.05, mt.gloss, 5.05 + i * 0.27, 2.655, 0.12, { tint: [0xf0ece4, 0x2e3b36, 0xc8714c, 0xf0ece4, 0xd9cfc0][i] })
  })
  // sink + tap under the window
  B(0.62, 0.004, 0.44, mt.steel, 5.6, 0.92, -5.17, { r: 0 })
  B(0.54, 0.003, 0.36, mt.satin, 5.6, 0.922, -5.17, { r: 0, tint: 0x55585e })
  C(0.016, 0.02, 0.32, mt.chrome, 5.6, 0.92, -5.4, { seg: 12 })
  bk.add(cached('tapNeck', () => new THREE.TorusGeometry(0.09, 0.014, 8, 18, Math.PI)), mt.chrome, M(5.6, 1.24, -5.31, Math.PI / 2))
  C(0.012, 0.012, 0.012, mt.chrome, 5.66, 0.92, -5.4)
  // cooktop on the L-run + kettle + herbs + board
  B(0.5, 0.006, 0.6, mt.tv, 6.69, 0.92, -3.9, { r: 0 })
  for (const [dx, dz] of [[-0.11, -0.14], [0.11, 0.14], [-0.11, 0.14], [0.11, -0.14]]) bk.add(cached('hob', () => new THREE.TorusGeometry(0.08, 0.003, 4, 28)), mt.satin, M(6.69 + dx, 0.927, -3.9 + dz, 0, Math.PI / 2), { tint: 0x5a5d63 })
  bk.add(cached('kettle', () => new THREE.LatheGeometry([[0.001, 0], [0.09, 0], [0.1, 0.08], [0.08, 0.17], [0.03, 0.2], [0.001, 0.21]].map(([x, y]) => new THREE.Vector2(x, y)), 24)), mt.chrome, M(4.4, 0.92, -5.2))
  B(0.4, 0.02, 0.26, mt.walnut, 6.6, 0.92, -4.5, { r: 0.008, ry: 0.15, uv: 1 / 1.2 })
  for (let i = 0; i < 3; i++) {
    const hx = 4.95 + i * 0.16
    C(0.05, 0.04, 0.09, mt.matte, hx, 0.92, -5.38, { tint: 0xb8673f })
    for (let k = 0; k < 7; k++) S(0.028, mt.leaves, hx + (r() - 0.5) * 0.06, 1.04 + r() * 0.06, -5.38 + (r() - 0.5) * 0.06, 1, 0.8, 1, { tint: [0x4f8a3e, 0x6aa04a, 0x3c7a3a][k % 3] })
  }
  // island: waterfall marble + sage base
  const isX = 4.6
  const isZ = -2.6
  B(2.6, 0.06, 1.15, mt.marble, isX, 0.88, isZ + 0.025, { r: 0.012, uv: 1 / 2.4 })
  for (const sx of [-1, 1]) B(0.06, 0.88, 1.15, mt.marble, isX + sx * 1.27, 0, isZ + 0.025, { r: 0.008, uv: 1 / 2.4 })
  B(2.42, 0.78, 0.8, mt.gloss, isX, 0.08, isZ - 0.1, { r: 0.012, tint: SAGE })
  B(2.38, 0.08, 0.74, mt.satin, isX, 0, isZ - 0.12, { r: 0, tint: 0x24252a })
  block(isX - 1.3, isX + 1.3, isZ - 0.55, isZ + 0.6)
  // fruit bowl + vase on the island
  bk.add(cached('bowl', () => new THREE.LatheGeometry([[0.001, 0], [0.08, 0], [0.16, 0.06], [0.19, 0.1], [0.185, 0.105], [0.15, 0.065], [0.001, 0.02]].map(([x, y]) => new THREE.Vector2(x, y)), 28)), mt.gloss, M(4.1, 0.94, -2.6), { tint: 0xf3efe6 })
  for (const [fx, fz, c] of [[4.05, -2.62, 0xf2a03d], [4.15, -2.55, 0xf4d03f], [4.12, -2.68, 0xf2a03d], [4.02, -2.52, 0x8dbf4a]] as const) S(0.045, mt.gloss, fx, 1.0, fz, 1, 1, 1, { tint: c })
  bk.add(vaseGeo, mt.gloss, M(5.2, 0.94, -2.65, 0, 0, 0, 0.7, 0.8, 0.7), { tint: 0x2e3b36 })
  for (let i = 0; i < 9; i++) S(0.03, mt.leaves, 5.2 + (r() - 0.5) * 0.18, 1.25 + r() * 0.25, -2.65 + (r() - 0.5) * 0.18, 1, 0.5, 1, { tint: 0x8aa58f })
  // stools
  for (const sx of [3.9, 4.6, 5.3]) {
    const sz = -1.6
    for (const [lx, lz] of [[-0.13, -0.13], [0.13, -0.13], [-0.13, 0.13], [0.13, 0.13]]) C(0.012, 0.012, 0.68, mt.brass, sx + lx, 0, sz + lz, { seg: 8, rx: -lz * 0.35, rz: lx * 0.35 })
    bk.add(cached('footring', () => new THREE.TorusGeometry(0.155, 0.009, 6, 24)), mt.brass, M(sx, 0.28, sz, 0, Math.PI / 2))
    C(0.21, 0.19, 0.07, mt.leather, sx, 0.66, sz, { seg: 24, tint: 0x8a4f2a })
  }
  block(3.9 - 0.24, 5.3 + 0.24, -1.84, -1.36)
  // pendants over the island
  for (const px of [3.9, 4.6, 5.3]) {
    C(0.004, 0.004, 1.0, mt.satin, px, 2.2, isZ, { seg: 6, tint: BLACK })
    C(0.05, 0.05, 0.015, mt.satin, px, 3.185, isZ, { tint: BLACK })
    bk.add(cached('dome', () => new THREE.SphereGeometry(0.17, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2)), mt.brass, M(px, 2.06, isZ))
    S(0.05, mt.glow, px, 2.08, isZ, 1, 1, 1, { tint: glowWarm })
  }

  // =====================================================================
  // BEDROOM (front-right): bed against the +x cut wall, nightstands + lamps, wardrobe on P2
  // =====================================================================
  const bedZ = 3.0
  B(3.6, 0.012, 3.4, mt.rug, 5.15, 0.004, bedZ, { r: 0, tint: 0xd9cfc4 })
  B(0.15, 1.15, 2.3, mt.fabric, X1 - 0.075, 0, bedZ, { r: 0.06, tint: 0xd8cbb5 }) // headboard
  B(2.4, 0.24, 2.1, mt.walnut, 5.65, 0.12, bedZ, { r: 0.03, uv: 1 / 1.2 })
  for (const [lx, lz] of [[4.55, bedZ - 0.95], [4.55, bedZ + 0.95], [6.75, bedZ - 0.95], [6.75, bedZ + 0.95]]) B(0.06, 0.12, 0.06, mt.walnut, lx, 0, lz, { r: 0.01, uv: 1 / 1.2 })
  B(2.3, 0.24, 2.02, mt.fabric, 5.67, 0.36, bedZ, { r: 0.06, tint: 0xf1eee8 }) // mattress
  B(1.8, 0.12, 2.12, mt.fabric, 5.35, 0.56, bedZ, { r: 0.06, tint: 0xc9734f }) // duvet
  B(0.3, 0.13, 2.14, mt.fabric, 6.16, 0.56, bedZ, { r: 0.06, tint: 0xf1eee8 }) // folded sheet
  B(0.5, 0.05, 2.16, mt.fabric, 4.75, 0.66, bedZ, { r: 0.025, tint: 0x6f8f7a }) // throw
  for (const dz of [-0.48, 0.48]) bk.add(rbox(0.36, 0.2, 0.78, 0.09), mt.fabric, M(6.55, 0.74, bedZ + dz, 0, 0, -0.35), { tint: 0xf6f3ee })
  bk.add(rbox(0.16, 0.34, 0.5, 0.08), mt.fabric, M(6.25, 0.78, bedZ, 0, 0, -0.3), { tint: 0xc9a24b })
  block(4.45, X1, bedZ - 1.15, bedZ + 1.15)
  for (const nz of [bedZ - 1.5, bedZ + 1.5]) {
    B(0.55, 0.5, 0.5, mt.walnut, 6.68, 0.05, nz, { r: 0.02, uv: 1 / 1.2 })
    B(0.5, 0.05, 0.45, mt.satin, 6.68, 0, nz, { r: 0, tint: BLACK })
    B(0.004, 0.012, 0.12, mt.brass, 6.405, 0.38, nz, { r: 0 })
    S(0.09, mt.gloss, 6.7, 0.64, nz, 1, 1.15, 1, { tint: 0xe9e1d3 })
    C(0.008, 0.008, 0.1, mt.brass, 6.7, 0.72, nz, { seg: 6 })
    C(0.11, 0.14, 0.2, mt.shade, 6.7, 0.79, nz, { open: true, seg: 24 })
    S(0.03, mt.glow, 6.7, 0.86, nz, 1, 1, 1, { tint: glowWarm })
    block(6.4, X1, nz - 0.25, nz + 0.25)
  }
  // wardrobe against P2, doors facing +x
  const wdX = 1.87 + 0.33
  const wdZ = 4.2
  B(0.64, 0.06, 1.86, mt.satin, wdX, 0, wdZ, { r: 0, tint: BLACK })
  B(0.66, 2.0, 1.9, mt.oak, wdX, 0.06, wdZ, { r: 0.015, uv: 1 / 1.2 })
  B(0.004, 1.92, 0.006, mt.matte, wdX + 0.332, 0.1, wdZ, { r: 0, tint: 0x5a4028 })
  for (const dz of [-0.07, 0.07]) {
    C(0.011, 0.011, 0.55, mt.brass, wdX + 0.36, 0.9, wdZ + dz, { seg: 8 })
    for (const yy of [0.92, 1.43]) B(0.03, 0.012, 0.012, mt.brass, wdX + 0.345, yy, wdZ + dz, { r: 0 })
  }
  B(0.5, 0.22, 0.6, mt.matte, wdX, 2.06, wdZ - 0.45, { r: 0.02, tint: 0xd8cbb5 })
  B(0.46, 0.18, 0.5, mt.matte, wdX, 2.06, wdZ + 0.25, { r: 0.02, tint: 0x6f8f7a })
  block(1.87, wdX + 0.33, wdZ - 0.95, wdZ + 0.95)

  // =====================================================================
  // ENTRY + DINING (front-left): door mat, aquarium, art, round dining table
  // =====================================================================
  B(0.9, 0.015, 1.15, mt.matte, -6.5, 0.003, 4.55, { r: 0.006, tint: 0x6b5d4f })
  // aquarium on a walnut cabinet
  const aqX = -6.75
  const aqZ = 2.55
  B(0.5, 0.75, 1.6, mt.walnut, aqX, 0, aqZ, { r: 0.015, uv: 1 / 1.2 })
  B(0.004, 0.6, 0.006, mt.matte, aqX + 0.252, 0.08, aqZ, { r: 0, tint: 0x2a1a10 })
  B(0.42, 0.04, 1.5, mt.matte, aqX, 0.75, aqZ, { r: 0, tint: 0xd8c7a0 }) // gravel
  B(0.44, 0.02, 1.52, mt.satin, aqX, 0.75, aqZ, { r: 0, tint: BLACK })
  B(0.44, 0.03, 1.52, mt.satin, aqX, 1.31, aqZ, { r: 0.004, tint: BLACK })
  B(0.3, 0.006, 1.3, mt.glow, aqX, 1.305, aqZ, { r: 0, tint: new THREE.Color().setRGB(1.1, 1.6, 1.8) })
  B(0.43, 0.54, 1.5, mt.glass, aqX, 0.77, aqZ, { r: 0 })
  B(0.41, 0.46, 1.48, mt.water, aqX, 0.79, aqZ, { r: 0 })
  for (let i = 0; i < 6; i++) {
    const zz = aqZ - 0.6 + i * 0.24
    for (let k = 0; k < 4; k++) bk.add(rbox(0.012, 0.2 + r() * 0.18, 0.04, 0.005), mt.leaves, M(aqX - 0.1 + r() * 0.15, 0.88, zz + (r() - 0.5) * 0.08, r() * 3, (r() - 0.5) * 0.3), { tint: [0x3f9d58, 0x5cbf6a, 0x2f7d47][k % 3] })
  }
  S(0.07, mt.matte, aqX - 0.05, 0.8, aqZ + 0.35, 1.3, 0.6, 1, { tint: 0x8a8a84 })
  block(X0, aqX + 0.25, aqZ - 0.8, aqZ + 0.8)
  bk.frame(FB, () => {
    const au = -aqZ
    B(1.14, 0.8, 0.035, mt.oak, au, 1.82, 0.018, { r: 0.006, uv: 1 / 1.2 })
    const ag = new THREE.PlaneGeometry(1.0, 0.66)
    const auv = ag.attributes.uv
    for (let i = 0; i < auv.count; i++) auv.setXY(i, 0.5 + auv.getX(i) * 0.5, 0.5 + auv.getY(i) * 0.5)
    bk.add(ag, mt.art, M(au, 2.22, 0.037))
  })
  // round dining table + 3 chairs + opal pendant
  const dtX = -1.8
  const dtZ = 2.6
  C(0.62, 0.62, 0.04, mt.oak, dtX, 0.72, dtZ, { seg: 40, uv: 1 / 1.2 })
  C(0.08, 0.2, 0.7, mt.walnut, dtX, 0.02, dtZ, { seg: 20, uv: 1 / 1.2 })
  C(0.3, 0.32, 0.03, mt.walnut, dtX, 0, dtZ, { seg: 28, uv: 1 / 1.2 })
  bk.add(vaseGeo, mt.gloss, M(dtX + 0.1, 0.76, dtZ - 0.05, 0, 0, 0, 0.8, 0.9, 0.8), { tint: 0xe9e4dc })
  for (let i = 0; i < 8; i++) S(0.035, mt.gloss, dtX + 0.1 + (r() - 0.5) * 0.16, 1.1 + r() * 0.16, dtZ - 0.05 + (r() - 0.5) * 0.16, 1, 1, 1, { tint: [0xf2a7a0, 0xf6e7c8, 0xe86f5a][i % 3] })
  for (const phi of [0.3, 2.4, 4.3]) {
    const cx = dtX + Math.sin(phi) * 0.78
    const cz = dtZ + Math.cos(phi) * 0.78
    bk.frame(M(cx, 0, cz, phi + Math.PI), () => {
      for (const [lx, lz] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) C(0.016, 0.014, 0.44, mt.oak, lx, 0, lz, { seg: 8, uv: 1 / 1.2 })
      B(0.46, 0.06, 0.46, mt.fabric, 0, 0.44, 0, { r: 0.025, tint: 0xc9b79c })
      bk.add(rbox(0.44, 0.3, 0.035, 0.015), mt.oak, M(0, 0.78, -0.21, 0, -0.1), { uv: 1 / 1.2 })
      for (const lx of [-0.18, 0.18]) C(0.012, 0.012, 0.32, mt.oak, lx, 0.48, -0.2, { seg: 6, uv: 1 / 1.2 })
    })
  }
  block(dtX - 1.05, dtX + 1.05, dtZ - 1.05, dtZ + 1.05)
  C(0.004, 0.004, 1.0, mt.satin, dtX, 2.2, dtZ, { seg: 6, tint: BLACK })
  C(0.05, 0.05, 0.015, mt.satin, dtX, 3.185, dtZ, { tint: BLACK })
  S(0.2, mt.shade, dtX, 2.05, dtZ)

  // =====================================================================
  // plants (animated leaves) — pots are static, leaves sway
  // =====================================================================
  const plants: { mesh: THREE.Mesh; amp: number; f: number; ph: number }[] = []
  const leafGeo = cached('leaf', () => {
    const s = new THREE.Shape()
    s.moveTo(0, 0)
    s.quadraticCurveTo(0.5, 0.35, 0, 1)
    s.quadraticCurveTo(-0.5, 0.35, 0, 0)
    return new THREE.ShapeGeometry(s, 6)
  })
  const plant = (x: number, z: number, potR: number, potH: number, height: number, kind: 'monstera' | 'palm' | 'snake', potTint: number, seed: number) => {
    const pr = rng(seed)
    C(potR, potR * 0.78, potH, mt.gloss, x, 0, z, { seg: 24, tint: potTint })
    C(potR * 0.94, potR * 0.94, 0.01, mt.matte, x, potH - 0.03, z, { seg: 20, tint: 0x3a2a1e })
    block(x - potR, x + potR, z - potR, z + potR)
    const lb = new Baker()
    const greens = [0x2f6b3f, 0x3f7d4f, 0x4f9a5a, 0x5aa866, 0x2a5a38]
    const n = kind === 'monstera' ? 11 : kind === 'palm' ? 14 : 9
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + pr() * 0.6
      const tint = greens[Math.floor(pr() * greens.length)]
      if (kind === 'snake') {
        const hh = height * (0.55 + pr() * 0.45)
        lb.add(leafGeo, mt.leaves, M(Math.cos(a) * potR * 0.4, 0, Math.sin(a) * potR * 0.4, a, 0, (pr() - 0.5) * 0.25, 0.16, hh, 1), { tint })
      } else {
        const stemH = height * (kind === 'palm' ? 0.25 + pr() * 0.35 : 0.35 + pr() * 0.5)
        const lean = 0.25 + pr() * 0.45
        const sx = Math.sin(lean) * stemH * 0.6
        lb.add(cyl(0.008, 0.01, stemH, 5), mt.leaves, M(Math.cos(a) * sx * 0.5, stemH / 2, Math.sin(a) * sx * 0.5, -a + Math.PI / 2, lean * 0.6, 0), { tint: 0x4a6b3a })
        const L = kind === 'palm' ? 0.5 + pr() * 0.3 : 0.3 + pr() * 0.16
        const W = kind === 'palm' ? 0.18 : 0.95
        const tilt = kind === 'palm' ? 0.9 + pr() * 0.5 : 0.6 + pr() * 0.6
        lb.add(leafGeo, mt.leaves, M(Math.cos(a) * sx, stemH, Math.sin(a) * sx, -a + Math.PI / 2, tilt, 0, W * L, L, 1), { tint })
      }
    }
    const mesh = lb.single(mt.leaves)
    mesh.position.set(x, potH - 0.02, z)
    mesh.castShadow = true
    mesh.receiveShadow = true
    root.add(mesh)
    plants.push({ mesh, amp: 0.025 + pr() * 0.02, f: 0.6 + pr() * 0.5, ph: pr() * 6 })
  }
  plant(-3.7, -5.0, 0.26, 0.42, 1.6, 'monstera', 0xe9e4dc, 101)
  plant(-6.45, -2.3, 0.22, 0.36, 1.2, 'palm', 0x2e3b36, 102)
  plant(-6.55, 3.62, 0.18, 0.34, 0.9, 'snake', 0xc8714c, 103)
  plant(6.55, 5.05, 0.2, 0.36, 1.1, 'monstera', 0xe9e4dc, 104)
  plant(1.2, 5.05, 0.18, 0.32, 1.0, 'palm', 0x2e3b36, 105)

  // =====================================================================
  // the cat, asleep on the bed (breathes)
  // =====================================================================
  let cat: THREE.Mesh
  {
    const cb = new Baker()
    const GINGER = 0xd98a3d
    const CREAM = 0xf4efe6
    cb.add(sph(0.2, 18, 12), mt.matte, M(0, 0.1, 0, 0, 0, 0, 1.25, 0.6, 0.9), { tint: GINGER })
    for (let i = 0; i < 4; i++) cb.add(rbox(0.03, 0.005, 0.2, 0.002), mt.matte, M(-0.12 + i * 0.08, 0.205, 0, 0, 0, 0), { tint: 0xa85f22 })
    cb.add(sph(0.11, 16, 12), mt.matte, M(0.24, 0.1, 0.08), { tint: GINGER })
    cb.add(sph(0.06, 12, 8), mt.matte, M(0.31, 0.07, 0.11, 0, 0, 0, 1, 0.8, 1), { tint: CREAM })
    for (const dz of [-0.05, 0.05]) cb.add(cyl(0.0, 0.035, 0.07, 6), mt.matte, M(0.22, 0.2, 0.08 + dz, 0, dz * 2, -0.2), { tint: GINGER })
    for (const dz of [-0.04, 0.04]) cb.add(rbox(0.006, 0.006, 0.03, 0.002), mt.matte, M(0.335, 0.12, 0.08 + dz), { tint: 0x2a2018 })
    cb.add(sph(0.012, 8, 6), mt.matte, M(0.35, 0.09, 0.08), { tint: 0xe48a8a })
    cb.add(cached('tail', () => new THREE.TorusGeometry(0.2, 0.035, 8, 20, Math.PI * 1.1)), mt.matte, M(0, 0.04, 0, 0.9, Math.PI / 2), { tint: GINGER })
    cb.add(sph(0.045, 10, 8), mt.matte, M(0.18, 0.03, 0.17), { tint: CREAM })
    cat = cb.single(mt.matte)
    cat.position.set(5.2, 0.68, bedZ + 0.35)
    cat.rotation.y = 0.5
    cat.castShadow = true
    cat.receiveShadow = true
    root.add(cat)
  }

  // =====================================================================
  // sheer curtains (CPU-animated breeze; no shader patch so nothing can fail to compile)
  // =====================================================================
  const curtGeo = (() => {
    const parts: THREE.BufferGeometry[] = []
    for (const zc of [-1.68, 1.28]) {
      const g = new THREE.PlaneGeometry(0.65, 2.84, 14, 8)
      g.rotateY(Math.PI / 2) // face +x
      g.translate(X0 + 0.11, 0.08 + 1.42, zc)
      parts.push(g)
    }
    return mergeGeometries(parts, false)!
  })()
  const curtBase = Float32Array.from(curtGeo.attributes.position.array as Float32Array)
  const curtains = new THREE.Mesh(curtGeo, mt.curtain)
  curtains.castShadow = false
  curtains.receiveShadow = true
  root.add(curtains)

  // =====================================================================
  // aquarium life: fish + bubbles (instanced)
  // =====================================================================
  const fishGeo = (() => {
    const b = new Baker()
    b.add(sph(0.03, 10, 8), mt.satin, M(0, 0, 0, 0, 0, 0, 1.4, 0.8, 0.5))
    b.add(cyl(0, 0.022, 0.03, 4), mt.satin, M(-0.05, 0, 0, 0, 0, Math.PI / 2, 1, 1, 0.3))
    return b.single(mt.satin).geometry
  })()
  const FISH = 5
  const fish = new THREE.InstancedMesh(fishGeo, mt.satin, FISH)
  const fishCols = [0xff7a3d, 0x3db8ff, 0xffd23d, 0xff4f7a, 0x7dff9a]
  for (let i = 0; i < FISH; i++) fish.setColorAt(i, new THREE.Color(fishCols[i]))
  fish.frustumCulled = false
  root.add(fish)
  const BUB = 10
  const bubbles = new THREE.InstancedMesh(new THREE.SphereGeometry(0.008, 6, 4), mt.bubble, BUB)
  bubbles.frustumCulled = false
  root.add(bubbles)
  const bubSeed = Array.from({ length: BUB }, () => [r(), r(), r()])

  // =====================================================================
  // bake static, add interior lights
  // =====================================================================
  root.add(bk.build('static'))
  cache.forEach((g) => g.dispose())

  const pl = (color: number, cd: number, dist: number, x: number, y: number, z: number) => {
    const l = new THREE.PointLight(color, cd, dist, 2)
    l.position.set(x, y, z)
    l.castShadow = false
    root.add(l)
    return l
  }
  pl(0xffc98a, 6, 7, 4.15, 1.95, isZ) // island pendants (two lights for three shades)
  pl(0xffc98a, 6, 7, 5.05, 1.95, isZ)
  pl(0xffd29a, 5, 6, flX + 0.05, 1.45, flZ) // floor lamp
  pl(0xffc58a, 2.5, 4, 6.6, 0.95, bedZ - 1.5) // bedside lamps
  pl(0xffc58a, 2.5, 4, 6.6, 0.95, bedZ + 1.5)
  const pcGlow = pl(0x6fe8c0, 2.5, 4, deskX, 1.25, -4.65) // monitor spill

  // =====================================================================
  // animation
  // =====================================================================
  const series: number[] = []
  const pr = rng(777)
  let price = 97200
  for (let i = 0; i < 70; i++) {
    price += (pr() - 0.45) * 260
    series.push(price)
  }
  drawScreen(tex.screenCtx, series, 0)
  tex.screen.needsUpdate = true
  let screenT = 0
  const m4 = new THREE.Matrix4()
  const rgbCol = new THREE.Color()
  const cpos = curtGeo.attributes.position as THREE.BufferAttribute

  const update = (dt: number, t: number) => {
    // live chart
    screenT += dt
    if (screenT > 0.18) {
      screenT = 0
      price += (pr() - 0.44) * 240
      series.push(price)
      series.shift()
      drawScreen(tex.screenCtx, series, t)
      tex.screen.needsUpdate = true
    }
    mt.screen.emissiveIntensity = 1.45 + 0.05 * Math.sin(t * 31) * Math.sin(t * 7)
    pcGlow.intensity = 2.5 + 0.25 * Math.sin(t * 2.3) + 0.1 * Math.sin(t * 17)
    // RGB keyboard + fans
    rgbCol.setHSL((t * 0.07) % 1, 0.9, 0.55)
    mt.rgb.color.copy(rgbCol).multiplyScalar(2.2)
    // plants sway
    for (const p of plants) {
      p.mesh.rotation.z = Math.sin(t * p.f + p.ph) * p.amp
      p.mesh.rotation.x = Math.sin(t * p.f * 0.8 + p.ph * 1.7) * p.amp * 0.7
    }
    // cat breathing
    const br = Math.sin(t * 1.7)
    cat.scale.set(1 + 0.012 * br, 1 + 0.045 * br, 1 + 0.02 * br)
    // curtain breeze: displace along +x, more at the hem
    for (let i = 0; i < cpos.count; i++) {
      const bx = curtBase[i * 3]
      const by = curtBase[i * 3 + 1]
      const bz = curtBase[i * 3 + 2]
      const hem = Math.pow(1 - (by - 0.08) / 2.84, 2)
      const pleat = 0.035 * Math.sin(bz * 30)
      const breeze = hem * (0.05 + 0.05 * Math.sin(t * 1.1 + bz * 3.5) + 0.02 * Math.sin(t * 2.7 + bz * 9))
      cpos.setX(i, bx + pleat + breeze + 0.04)
    }
    cpos.needsUpdate = true
    curtGeo.computeVertexNormals()
    // fish
    for (let i = 0; i < FISH; i++) {
      const sp = 0.35 + i * 0.07
      const a = t * sp + i * 1.3
      const dir = i % 2 ? 1 : -1
      const z = aqZ + Math.sin(a) * 0.6 * dir
      const x = aqX + Math.cos(a * 1.7) * 0.1
      const y = 0.92 + 0.15 * Math.sin(a * 0.7 + i) + i * 0.025
      const vz = Math.cos(a) * dir
      m4.compose(new THREE.Vector3(x, y, z), _q.setFromEuler(_e.set(0, vz > 0 ? -Math.PI / 2 : Math.PI / 2, Math.sin(t * 8 + i) * 0.08, 'YXZ')), new THREE.Vector3(1, 1, 1))
      fish.setMatrixAt(i, m4)
    }
    fish.instanceMatrix.needsUpdate = true
    for (let i = 0; i < BUB; i++) {
      const [s0, s1, s2] = bubSeed[i]
      const yy = ((t * (0.12 + s1 * 0.08) + s0) % 1) * 0.42
      m4.makeTranslation(aqX + 0.12 + Math.sin(t * 3 + i) * 0.006, 0.82 + yy, aqZ + 0.5 + (s2 - 0.5) * 0.06)
      bubbles.setMatrixAt(i, m4)
    }
    bubbles.instanceMatrix.needsUpdate = true
  }
  update(0, 0)

  const isFloor = (x: number, z: number) => x >= X0 && x <= X1 && z >= Z0 && z <= Z1

  return {
    group: root,
    blockers,
    isFloor,
    bounds: { minX: X0, maxX: X1, minZ: Z0, maxZ: Z1 },
    spawn: { x: -3.6, z: 0.2, rotY: Math.PI + 0.23 }, // open living room, facing the PC
    spots: [
      { id: 'pc', label: 'Use PC', stand: { x: -4.85, z: -3.95 }, focus: { x: deskX, y: 1.95, z: -5.15 } },
      { id: 'bed', label: 'Sleep', stand: { x: 3.85, z: 2.55 }, focus: { x: 5.5, y: 1.45, z: bedZ } },
      { id: 'wardrobe', label: 'Change outfit', stand: { x: 3.15, z: wdZ }, focus: { x: wdX, y: 2.55, z: wdZ } },
      { id: 'door', label: 'Go outside', stand: { x: -6.15, z: 4.55 }, focus: { x: X0 + 0.05, y: 2.75, z: 4.55 } },
    ],
    lighting: { hemi: 0.3, sun: 2.2, exposure: 0.78, sunColor: 0xfff0dc },
    background: 0x1f2a36,
    update,
  }
}
