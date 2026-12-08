// Cheap 2D collisions for the city (x/z ground plane): circles for people, oriented boxes for cars,
// and grids so each body is only tested against things nearby. See "Collisions in the city" in
// docs/GAME-DESIGN.md. Pure maths, no three.js, so it can be tested outside the browser.
import type { AABB, OBB } from './cityTypes'

export interface Push { x: number; z: number; depth: number } // unit normal pointing away from the obstacle

/** Circle against circle: the push for circle a, or null if apart. */
export function circleCircle(ax: number, az: number, ar: number, bx: number, bz: number, br: number): Push | null {
  const dx = ax - bx
  const dz = az - bz
  const d2 = dx * dx + dz * dz
  const r = ar + br
  if (d2 >= r * r) return null
  const d = Math.sqrt(d2)
  if (d < 1e-5) return { x: 1, z: 0, depth: r }
  return { x: dx / d, z: dz / d, depth: r - d }
}

/** Circle against an oriented box: the push for the circle, or null if apart. Box forward is +z local. */
export function circleBox(cx: number, cz: number, r: number, b: OBB): Push | null {
  const s = Math.sin(b.rot)
  const c = Math.cos(b.rot)
  const dx = cx - b.x
  const dz = cz - b.z
  // local frame: lz along the heading (sin, cos), lx to the side (cos, -sin)
  const lx = dx * c - dz * s
  const lz = dx * s + dz * c
  const qx = Math.max(-b.hw, Math.min(b.hw, lx))
  const qz = Math.max(-b.hl, Math.min(b.hl, lz))
  let nx = lx - qx
  let nz = lz - qz
  const d2 = nx * nx + nz * nz
  if (d2 >= r * r) return null
  let depth: number
  if (d2 > 1e-8) {
    const d = Math.sqrt(d2)
    nx /= d
    nz /= d
    depth = r - d
  } else {
    // centre inside the box: leave by the nearest face
    const ex = b.hw - Math.abs(lx)
    const ez = b.hl - Math.abs(lz)
    if (ex < ez) (nx = Math.sign(lx) || 1), (nz = 0), (depth = ex + r)
    else (nx = 0), (nz = Math.sign(lz) || 1), (depth = ez + r)
  }
  // back to world
  return { x: nx * c + nz * s, z: -nx * s + nz * c, depth }
}

/** Do two oriented boxes overlap? (separating axis test, 4 axes) */
export function boxBox(a: OBB, b: OBB, pad = 0): boolean {
  const ax = [Math.cos(a.rot), -Math.sin(a.rot)] // a's side axis
  const az = [Math.sin(a.rot), Math.cos(a.rot)] // a's forward axis
  const bx = [Math.cos(b.rot), -Math.sin(b.rot)]
  const bz = [Math.sin(b.rot), Math.cos(b.rot)]
  const dx = b.x - a.x
  const dz = b.z - a.z
  for (const n of [ax, az, bx, bz]) {
    const ra = a.hw * Math.abs(ax[0] * n[0] + ax[1] * n[1]) + a.hl * Math.abs(az[0] * n[0] + az[1] * n[1])
    const rb = b.hw * Math.abs(bx[0] * n[0] + bx[1] * n[1]) + b.hl * Math.abs(bz[0] * n[0] + bz[1] * n[1])
    if (Math.abs(dx * n[0] + dz * n[1]) > ra + rb + pad) return false
  }
  return true
}

/** Where an obstacle circle sits relative to a box moving forward: distance along the heading and to the side. */
export function local(b: OBB, x: number, z: number) {
  const s = Math.sin(b.rot)
  const c = Math.cos(b.rot)
  const dx = x - b.x
  const dz = z - b.z
  return { along: dx * s + dz * c, side: dx * c - dz * s }
}

/** Three circles along a box's length, for cheap "is something in my lane" checks. */
export function boxCircles(b: OBB, out: { x: number; z: number; r: number }[]) {
  const s = Math.sin(b.rot)
  const c = Math.cos(b.rot)
  const off = Math.max(0, b.hl - b.hw)
  for (const k of [-1, 0, 1]) out.push({ x: b.x + s * off * k, z: b.z + c * off * k, r: b.hw })
  return out
}

// ---------- moving bodies: hash grid rebuilt every frame ----------
const KEY = (i: number, j: number) => (i + 4096) * 8192 + (j + 4096)

/** Items are filed by their centre only; queries widen by `maxR`, so nothing is listed twice. */
export class Grid<T> {
  private cells = new Map<number, T[]>()
  private used: T[][] = []
  constructor(readonly cell: number, readonly maxR: number) {}
  clear() {
    for (const a of this.used) a.length = 0
    this.used.length = 0
  }
  add(x: number, z: number, item: T) {
    const k = KEY(Math.floor(x / this.cell), Math.floor(z / this.cell))
    let a = this.cells.get(k)
    if (!a) this.cells.set(k, (a = []))
    if (!a.length) this.used.push(a)
    a.push(item)
  }
  query(x: number, z: number, r: number, cb: (item: T) => void) {
    const R = r + this.maxR
    const i0 = Math.floor((x - R) / this.cell)
    const i1 = Math.floor((x + R) / this.cell)
    const j0 = Math.floor((z - R) / this.cell)
    const j1 = Math.floor((z + R) / this.cell)
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const a = this.cells.get(KEY(i, j))
        if (a) for (let n = 0; n < a.length; n++) cb(a[n])
      }
  }
}

// ---------- static walls: AABBs filed into every cell they cover, built once ----------
export class WallGrid {
  private cells = new Map<number, number[]>()
  private stamp: Uint32Array
  private tick = 0
  constructor(readonly boxes: AABB[], readonly cell = 6) {
    this.stamp = new Uint32Array(boxes.length)
    boxes.forEach((b, n) => {
      for (let i = Math.floor(b.x0 / cell); i <= Math.floor(b.x1 / cell); i++)
        for (let j = Math.floor(b.z0 / cell); j <= Math.floor(b.z1 / cell); j++) {
          const k = KEY(i, j)
          let a = this.cells.get(k)
          if (!a) this.cells.set(k, (a = []))
          a.push(n)
        }
    })
  }
  /** Is a circle of radius r at (x, z) inside (or within r of) any box? */
  hit(x: number, z: number, r: number) {
    this.tick++
    const i0 = Math.floor((x - r) / this.cell)
    const i1 = Math.floor((x + r) / this.cell)
    const j0 = Math.floor((z - r) / this.cell)
    const j1 = Math.floor((z + r) / this.cell)
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const a = this.cells.get(KEY(i, j))
        if (!a) continue
        for (const n of a) {
          if (this.stamp[n] === this.tick) continue
          this.stamp[n] = this.tick
          const b = this.boxes[n]
          if (x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r) return true
        }
      }
    return false
  }
}
