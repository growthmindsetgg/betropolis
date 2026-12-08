// Ambient traffic and pedestrians that react to the player and to each other: cars brake for whatever
// is in their lane (the player, pedestrians, parked cars, the car ahead) and drive on; a car that can't
// stop in time knocks the player over; pedestrians step around each other and dive out of the way of a
// fast car. Collision shapes and grids come from collide.ts. No DOM here (bubbles are drawn by the
// caller through sim.shout), so the sim can be stepped outside the browser.
import type * as THREE from 'three'
import type { AABB, CitySim, OBB, Solid } from './cityTypes'
import { boxBox, boxCircles, circleBox, circleCircle, Grid, local, WallGrid } from './collide'
import { driveCar } from './carGLB'

// ---------- paths ----------
export interface Path { x: number[]; z: number[]; cum: number[]; len: number }

export function makePath(pts: [number, number][]): Path {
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
export function laneLoop(c: [number, number][], off: number, rad: number) {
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

/** Something that moves along a closed path. */
export interface Mover { path: Path; s: number; seg: number }
const tmp = { x: 0, z: 0, dx: 0, dz: 1 }
/** Move along the path by ds (>= 0) and write the point and unit direction into `tmp`. */
export function along(a: Mover, ds: number) {
  const p = a.path
  a.s = (a.s + ds) % p.len
  if (a.s < 0) a.s += p.len
  if (a.s < p.cum[a.seg]) a.seg = 0
  while (a.s > p.cum[a.seg + 1]) a.seg++
  const i = a.seg
  const j = (i + 1) % p.x.length
  const L = Math.max(1e-6, p.cum[i + 1] - p.cum[i])
  const t = (a.s - p.cum[i]) / L
  tmp.x = p.x[i] + (p.x[j] - p.x[i]) * t
  tmp.z = p.z[i] + (p.z[j] - p.z[i]) * t
  tmp.dx = (p.x[j] - p.x[i]) / L
  tmp.dz = (p.z[j] - p.z[i]) / L
  return tmp
}
const turn = (obj: THREE.Object3D, target: number, k: number) => {
  let d = target - obj.rotation.y
  d = Math.atan2(Math.sin(d), Math.cos(d))
  obj.rotation.y += d * Math.min(1, k)
}

// ---------- traffic cars ----------
export interface Car extends Mover {
  obj: THREE.Object3D
  loop: number // cars on the same loop share a lane
  cruise: number
  v: number
  box: OBB
  braking: boolean
  stopped: number // seconds stood still because of the player
  honk: number // cooldown
}

// ---------- pedestrians ----------
export interface Ped extends Mover {
  obj: THREE.Object3D
  cruise: number
  v: number // speed this frame (for the walk animation)
  off: number // sideways offset from the path, + = right of travel
  avoid: number // seconds left stepping aside
  side: number // which way it is stepping (+1 right, -1 left)
  dive: { t: number; from: number; to: number; roll: number } | null
  x: number
  z: number
  baseY: number
}

export const PED_R = 0.32
const CAR_DECEL = 7 // comfortable braking used to plan stops (m/s^2)
const CAR_BRAKE = 15 // hardest braking (m/s^2): closer than this can't be stopped in time
const CAR_ACCEL = 3.2
const LOOK = 20 // how far ahead a car watches its lane

export class Traffic {
  cars: Car[] = []
  peds: Ped[] = []
  readonly sim: CitySim
  private grid = new Grid<Solid>(8, 2.6)
  private solids: Solid[] = []
  private walls: WallGrid
  private obst: { x: number; z: number; r: number; who: 'player' | 'parked' | 'ped' }[] = []

  constructor(blockers: AABB[], shout: CitySim['shout']) {
    this.walls = new WallGrid(blockers)
    this.sim = {
      player: { x: 1e6, z: 1e6, r: 0.4, onFoot: true, down: false, car: null },
      parked: [],
      near: (x, z, r, cb) => this.grid.query(x, z, r, cb),
      knock: null,
      shout,
      stats: { knockdowns: 0, dives: 0, brakes: 0, honks: 0 },
    }
  }

  addCar(obj: THREE.Object3D, path: Path, loop: number, s: number, cruise: number, hw: number, hl: number) {
    const c: Car = { obj, path, s, seg: 0, loop, cruise, v: cruise, box: { x: 0, z: 0, rot: 0, hw, hl }, braking: false, stopped: 0, honk: 0 }
    const p = along(c, 0)
    obj.position.x = p.x
    obj.position.z = p.z
    obj.rotation.y = Math.atan2(p.dx, p.dz)
    this.cars.push(c)
    return c
  }

  addPed(obj: THREE.Object3D, path: Path, s: number, cruise: number) {
    const p: Ped = { obj, path, s, seg: 0, cruise, v: cruise, off: 0, avoid: 0, side: 1, dive: null, x: 0, z: 0, baseY: obj.position.y }
    const q = along(p, 0)
    p.x = obj.position.x = q.x
    p.z = obj.position.z = q.z
    obj.rotation.y = Math.atan2(q.dx, q.dz)
    this.peds.push(p)
    return p
  }

  update(rawDt: number) {
    const dt = Math.min(rawDt, 0.05)
    if (dt <= 0) return
    const sim = this.sim
    const pl = sim.player

    // file every moving body in the grid (cars as boxes, people as circles)
    this.grid.clear()
    let n = 0
    for (const c of this.cars) {
      c.box.x = c.obj.position.x
      c.box.z = c.obj.position.z
      c.box.rot = c.obj.rotation.y
      const s = (this.solids[n++] ??= { kind: 'car', box: c.box, speed: 0 }) as Extract<Solid, { kind: 'car' }>
      s.box = c.box
      s.speed = c.v
      this.grid.add(c.box.x, c.box.z, s)
    }
    for (const p of this.peds) {
      if (this.solids[n]?.kind !== 'person') this.solids[n] = { kind: 'person', x: 0, z: 0, r: PED_R }
      const s = this.solids[n++] as Extract<Solid, { kind: 'person' }>
      s.x = p.x
      s.z = p.z
      this.grid.add(p.x, p.z, s)
    }

    // what cars must not drive into: the player (as one circle on foot, three along their car) and parked cars
    const ob = this.obst
    ob.length = 0
    if (pl.onFoot) ob.push({ x: pl.x, z: pl.z, r: pl.r, who: 'player' })
    else if (pl.car) for (const c of boxCircles(pl.car, [])) ob.push({ ...c, who: 'player' })
    for (const b of sim.parked) for (const c of boxCircles(b, [])) ob.push({ ...c, who: 'parked' })
    for (const p of this.peds) ob.push({ x: p.x, z: p.z, r: PED_R, who: 'ped' })

    this.updateCars(dt)
    this.updatePeds(dt)
  }

  private updateCars(dt: number) {
    const sim = this.sim
    const pl = sim.player
    for (const c of this.cars) {
      // the car ahead in the same lane: gap measured along the path, so corners don't fool it
      let allowed = c.cruise
      for (const o of this.cars) {
        if (o === c || o.loop !== c.loop) continue
        let gap = o.s - c.s
        if (gap <= 0) gap += c.path.len
        gap -= c.box.hl + o.box.hl
        if (gap < LOOK) allowed = Math.min(allowed, Math.sqrt(o.v * o.v + 2 * CAR_DECEL * Math.max(0, gap - 2.5)))
      }
      // anything standing in the lane ahead: a corridor as wide as the car, not a radius (the other lane
      // and the sidewalk stay out of it)
      let forPlayer = false
      for (const o of this.obst) {
        const dx = o.x - c.box.x
        const dz = o.z - c.box.z
        if (dx * dx + dz * dz > (LOOK + 3) * (LOOK + 3)) continue
        const q = local(c.box, o.x, o.z)
        if (q.along <= 0 || Math.abs(q.side) > c.box.hw + o.r + 0.35) continue
        const d = q.along - c.box.hl - o.r
        const v = Math.sqrt(2 * CAR_DECEL * Math.max(0, d - 1.2))
        if (v < allowed) (allowed = v), (forPlayer = o.who === 'player')
      }
      const wasBraking = c.braking
      if (allowed < c.v) c.v = Math.max(allowed, c.v - CAR_BRAKE * dt)
      else c.v = Math.min(allowed, c.v + CAR_ACCEL * dt)
      c.braking = allowed < c.cruise * 0.5
      if (c.braking && !wasBraking) sim.stats.brakes++
      // stuck behind the player: honk now and then
      c.honk -= dt
      c.stopped = forPlayer && c.v < 0.5 ? c.stopped + dt : 0
      if (c.stopped > 2.2 && c.honk <= 0) {
        c.honk = 5
        sim.stats.honks++
        sim.shout(c.box.x, 2.6, c.box.z, 'BEEP!')
      }

      const s0 = c.s
      const seg0 = c.seg
      const p = along(c, c.v * dt)
      // never drive into the player's car or a parked car (if one cut in too close to brake for)
      const nb: OBB = { x: p.x, z: p.z, rot: c.box.rot, hw: c.box.hw, hl: c.box.hl }
      const into = (o: OBB) => Math.abs(o.x - p.x) < 7 && Math.abs(o.z - p.z) < 7 && boxBox(nb, o) && Math.hypot(o.x - p.x, o.z - p.z) < Math.hypot(o.x - c.box.x, o.z - c.box.z)
      if ((pl.car && into(pl.car)) || sim.parked.some(into)) {
        c.s = s0
        c.seg = seg0
        c.v = 0
        driveCar(c.obj, 0, dt, { brake: true })
        continue
      }
      c.obj.position.x = c.box.x = p.x
      c.obj.position.z = c.box.z = p.z
      turn(c.obj, Math.atan2(p.dx, p.dz), dt * 9)
      c.box.rot = c.obj.rotation.y
      driveCar(c.obj, c.v, dt, { brake: c.braking || undefined }) // wheels, steering, roll, brake lights

      // too late to stop: the car touches the player on foot, knocks them over and stops dead
      if (pl.onFoot) {
        const hit = circleBox(pl.x, pl.z, pl.r, c.box)
        if (hit) {
          if (!pl.down && !sim.knock && c.v > 1.5) {
            // thrown away from the car, mostly the way it was going
            const fx = Math.sin(c.box.rot)
            const fz = Math.cos(c.box.rot)
            let kx = hit.x + fx * 0.8
            let kz = hit.z + fz * 0.8
            const l = Math.hypot(kx, kz) || 1
            kx /= l
            kz /= l
            sim.knock = { dx: kx, dz: kz, speed: c.v }
            sim.stats.knockdowns++
          }
          c.v = 0
        }
      }
      // a pedestrian it couldn't avoid jumps clear
      if (c.v > 1) {
        this.grid.query(c.box.x, c.box.z, c.box.hl + 1, (s) => {
          if (s.kind !== 'person') return
          if (!circleBox(s.x, s.z, PED_R, c.box)) return
          const ped = this.peds.find((q) => q.x === s.x && q.z === s.z)
          if (ped) this.diveFrom(ped, c.box)
        })
      }
    }
  }

  /** Throw a pedestrian sideways, away from a car's centre line, with a shout. */
  diveFrom(p: Ped, b: OBB) {
    if (p.dive) return
    const q = local(b, p.x, p.z)
    const away = q.side >= 0 ? 1 : -1 // in the car's side frame
    // convert "away from the car's line" into the pedestrian's own right/left
    const sx = Math.cos(b.rot) * away
    const sz = -Math.sin(b.rot) * away
    const d = along(p, 0)
    const rx = -d.dz
    const rz = d.dx
    let side = sx * rx + sz * rz >= 0 ? 1 : -1
    // don't dive into a wall: try the other side, else a short hop
    const at = (o: number) => this.walls.hit(d.x + rx * o, d.z + rz * o, PED_R)
    let dist = 2.4
    if (at(p.off + side * dist)) {
      if (!at(p.off - side * dist)) side = -side
      else dist = 1.2
    }
    p.dive = { t: 0, from: p.off, to: p.off + side * dist, roll: side }
    this.sim.stats.dives++
    const words = ['Whoa!', 'Hey!', 'Watch it!', 'Yikes!']
    this.sim.shout(p.x, 2.7, p.z, words[this.sim.stats.dives % words.length])
  }

  private updatePeds(dt: number) {
    const sim = this.sim
    const pl = sim.player
    for (const p of this.peds) {
      if (p.dive) {
        // dive: quick hop sideways with a roll, a moment on the ground, then up again
        const D = p.dive
        D.t += dt
        const k = Math.min(1, D.t / 0.35)
        p.off = D.from + (D.to - D.from) * (1 - (1 - k) * (1 - k))
        const roll = D.t < 0.35 ? k : D.t < 0.8 ? 1 : Math.max(0, 1 - (D.t - 0.8) / 0.4)
        p.obj.rotation.z = D.roll * roll * 1.1
        p.obj.position.y = p.baseY + Math.sin(Math.min(1, D.t / 0.35) * Math.PI) * 0.45
        p.v = 0
        const q = along(p, 0)
        p.x = p.obj.position.x = q.x - q.dz * p.off
        p.z = p.obj.position.z = q.z + q.dx * p.off
        if (D.t > 1.2) {
          p.dive = null
          p.obj.rotation.z = 0
          p.obj.position.y = p.baseY
        }
        continue
      }

      // a fast car (the player's) coming at me: dive out of its way
      const car = pl.car
      if (car && Math.abs(car.speed) > 5) {
        const q = local({ ...car, rot: car.speed < 0 ? car.rot + Math.PI : car.rot }, p.x, p.z)
        const reach = car.hl + Math.abs(car.speed) * 0.45 + 1
        if (q.along > 0 && q.along < reach && Math.abs(q.side) < car.hw + 1) {
          this.diveFrom(p, car)
          continue
        }
      }

      // look ahead for people and cars in my way
      const d0 = along(p, 0)
      const hx = d0.dx
      const hz = d0.dz
      let block = Infinity // distance to the closest thing right in front
      const check = (x: number, z: number, r: number) => {
        const dx = x - p.x
        const dz = z - p.z
        const a = dx * hx + dz * hz
        if (a <= 0 || a > 2.6) return
        const s = Math.abs(dx * -hz + dz * hx)
        if (s < PED_R + r + 0.25) block = Math.min(block, a - PED_R - r)
      }
      if (pl.onFoot) check(pl.x, pl.z, pl.r)
      else if (car) for (const c of boxCircles(car, [])) check(c.x, c.z, c.r)
      for (const b of sim.parked) for (const c of boxCircles(b, [])) check(c.x, c.z, c.r)
      this.grid.query(p.x, p.z, 3, (s) => {
        if (s.kind === 'person') {
          if (s.x !== p.x || s.z !== p.z) check(s.x, s.z, s.r)
        } else for (const c of boxCircles(s.box, [])) check(c.x, c.z, c.r)
      })

      // step aside (to the right, or left if a wall is there) and slow down; wait if it's right in my face
      if (block < 1.8 && p.avoid <= 0) {
        const wallAt = (o: number) => this.walls.hit(d0.x - hz * o, d0.z + hx * o, PED_R)
        p.side = !wallAt(0.9) ? 1 : !wallAt(-0.9) ? -1 : 0
        p.avoid = 1.1
      }
      p.avoid -= dt
      const goal = p.avoid > 0 ? p.side * 0.9 : 0
      p.off += Math.sign(goal - p.off) * Math.min(Math.abs(goal - p.off), 1.6 * dt)
      const want = block < 0.25 ? 0 : block < 1.8 ? p.cruise * 0.45 : p.cruise
      p.v += (want - p.v) * Math.min(1, dt * 6)

      const q = along(p, p.v * dt)
      let nx = q.x - q.dz * p.off
      let nz = q.z + q.dx * p.off
      // hard stop: never overlap the player on foot (the player is pushed out on their side)
      if (pl.onFoot && circleCircle(nx, nz, PED_R, pl.x, pl.z, pl.r)) {
        along(p, -p.v * dt) // stay put this frame
        nx = p.x
        nz = p.z
        p.v = 0
      }
      p.x = p.obj.position.x = nx
      p.z = p.obj.position.z = nz
      turn(p.obj, Math.atan2(q.dx, q.dz), dt * 8)
    }
  }

  /** Dev snapshot for window.__city.traffic */
  snapshot() {
    return {
      cars: this.cars.map((c) => ({ x: +c.box.x.toFixed(1), z: +c.box.z.toFixed(1), rot: +c.box.rot.toFixed(3), v: +c.v.toFixed(2), cruise: c.cruise, braking: c.braking, loop: c.loop })),
      peds: this.peds.map((p) => ({ x: +p.x.toFixed(1), z: +p.z.toFixed(1), v: +p.v.toFixed(2), off: +p.off.toFixed(2), diving: !!p.dive })),
      stats: { ...this.sim.stats },
    }
  }
}
