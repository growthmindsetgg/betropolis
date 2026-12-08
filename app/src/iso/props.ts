// Street furniture, shared facade materials and a "solidify" merge for moving models.
// Everything here is built from boxes; textures are created lazily (first call), so importing
// this module never touches the DOM.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { CARS, type Look } from '../game/state'
import { box, group, mat, pixelTex, signTex } from './kit'
import { boxCar as toyCar, character, CharacterRig, setSeated } from './models'
import { carSeat, carsReady, glbCar } from './carGLB'

// ---------- shared facades (one material per style for the whole city) ----------
export interface Facade {
  mat: THREE.Material
  wall: string // used for the outline colour
  mw: number // world width covered by one texture tile
  mh: number // world height covered by one texture tile
}

type Style = 'win' | 'balcony' | 'curtain' | 'store' | 'villa'
const STYLES = {
  pink: ['balcony', '#ffb3c7', '#9fd8ec'],
  mint: ['balcony', '#a8e6cf', '#9fd8ec'],
  butter: ['win', '#ffe08a', '#9fd8ec'],
  peach: ['balcony', '#ffbe98', '#9fd8ec'],
  lav: ['balcony', '#c9b6ff', '#9fd8ec'],
  sky: ['win', '#9fd3ff', '#d9f3ff'],
  coral: ['win', '#ff8a7a', '#9fd8ec'],
  cream: ['win', '#f4efe6', '#8fd0ea'],
  concrete: ['win', '#cfd3d6', '#7fc3e0'],
  teal: ['balcony', '#6cc4c0', '#d9f3ff'],
  glassBlue: ['curtain', '#2f6ea8', '#1d3b5c'],
  glassTeal: ['curtain', '#2a9d8f', '#17524c'],
  glassGold: ['curtain', '#d4a73a', '#6b4f12'],
  glassDark: ['curtain', '#3a3f6b', '#1d1b3a'],
  store: ['store', '#e8e1d3', '#bfe9f7'],
  villa: ['villa', '#fbf7ef', '#a9e2f2'],
} as const
export type FacadeName = keyof typeof STYLES

const facadeCache = new Map<FacadeName, Facade>()

function drawFacade(style: Style, wall: string, glass: string, seed: number) {
  let s = seed >>> 0
  const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
  if (style === 'store') {
    // one storey of shop windows: frame band on top, big panes below (6 x 4.5 world units)
    return pixelTex(32, 24, (c) => {
      c.fillStyle = wall
      c.fillRect(0, 0, 32, 24)
      c.fillStyle = '#3a3a50'
      c.fillRect(0, 0, 32, 5)
      for (let i = 0; i < 2; i++) {
        c.fillStyle = 'rgba(0,0,0,0.25)'
        c.fillRect(i * 16 + 2, 7, 13, 16)
        c.fillStyle = glass
        c.fillRect(i * 16 + 2, 7, 12, 15)
        c.fillStyle = 'rgba(255,255,255,0.6)'
        c.fillRect(i * 16 + 3, 8, 1, 6)
        c.fillRect(i * 16 + 5, 8, 1, 3)
      }
    }, [1, 1])
  }
  return pixelTex(32, 40, (c) => {
    c.fillStyle = wall
    c.fillRect(0, 0, 32, 40)
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 4; x++) {
        const px = x * 8
        const py = y * 10
        if (style === 'curtain') {
          // glass panel with mullions; spandrel row (row 9) and mullion column (col 0) stay frame colour
          c.fillStyle = r() < 0.15 ? '#ffe39a' : r() < 0.5 ? wall : '#' + new THREE.Color(wall).offsetHSL(0, 0, 0.08).getHexString()
          c.fillRect(px + 1, py, 7, 9)
          c.fillStyle = 'rgba(255,255,255,0.35)'
          c.fillRect(px + 1, py, 1, 4)
          c.fillStyle = glass
          c.fillRect(px, py, 1, 10)
          c.fillRect(px, py + 9, 8, 1)
        } else if (style === 'villa') {
          c.fillStyle = 'rgba(0,0,0,0.15)'
          c.fillRect(px + 1, py + 2, 7, 7)
          c.fillStyle = glass
          c.fillRect(px + 1, py + 2, 6, 6)
          c.fillStyle = 'rgba(255,255,255,0.6)'
          c.fillRect(px + 1, py + 2, 1, 3)
        } else {
          c.fillStyle = 'rgba(0,0,0,0.18)'
          c.fillRect(px + 2, py + 2, 5, 6)
          c.fillStyle = r() < 0.16 ? '#ffe39a' : glass
          c.fillRect(px + 2, py + 2, 4, 5)
          c.fillStyle = 'rgba(255,255,255,0.55)'
          c.fillRect(px + 2, py + 2, 1, 2)
          if (style === 'balcony') {
            c.fillStyle = 'rgba(255,255,255,0.85)'
            c.fillRect(px + 1, py + 7, 7, 1)
            c.fillStyle = 'rgba(0,0,0,0.22)'
            c.fillRect(px + 1, py + 8, 7, 1)
          }
        }
      }
  }, [1, 1])
}

export function facade(name: FacadeName): Facade {
  let f = facadeCache.get(name)
  if (!f) {
    const [style, wall, glass] = STYLES[name]
    const tex = drawFacade(style, wall, glass, name.length * 97 + name.charCodeAt(0))
    f = { mat: mat(0xffffff, { map: tex }), wall, mw: 6, mh: style === 'store' ? 4.5 : 12 }
    facadeCache.set(name, f)
  }
  return f
}

/** Box with a repeating facade on its four walls, window size constant whatever the box size. */
export function fbox(w: number, h: number, d: number, f: Facade, x = 0, y = 0, z = 0, shadow = true) {
  const m = box(w, h, d, f.wall, x, y, z, { material: f.mat, shadow })
  const geo = new THREE.BoxGeometry(w, h, d)
  const uv = geo.attributes.uv as THREE.BufferAttribute
  // face order: +x, -x, +y, -y, +z, -z (4 verts each)
  for (let face = 0; face < 6; face++)
    for (let k = 0; k < 4; k++) {
      const i = face * 4 + k
      if (face === 2 || face === 3) uv.setXY(i, 0.01, 0.01) // roofs sample the plain wall pixel
      else {
        const span = face < 2 ? d : w
        uv.setXY(i, (uv.getX(i) * span) / f.mw, (uv.getY(i) * h + y) / f.mh)
      }
    }
  m.geometry = geo
  return m
}

// ---------- signs ----------
const signCache = new Map<string, THREE.Material>()
export function signMat(text: string, bg: string, fg = '#ffffff') {
  const k = text + bg + fg
  let m = signCache.get(k)
  if (!m) {
    m = mat(0xffffff, { map: signTex(text, bg, fg) })
    signCache.set(k, m)
  }
  return m
}

/** Thin sign panel facing +z, bottom at y. */
export function sign(text: string, bg: string, w: number, h: number, x = 0, y = 0, z = 0, fg = '#ffffff') {
  return box(w, h, 0.14, bg, x, y, z, { material: signMat(text, bg, fg), shadow: false })
}

// ---------- merge a model into one vertex-coloured mesh + one outline (2 draw calls) ----------
let vcMeshMat: THREE.MeshLambertMaterial | null = null
let vcLineMat: THREE.LineBasicMaterial | null = null
function vcMats() {
  vcMeshMat ??= new THREE.MeshLambertMaterial({ vertexColors: true })
  vcLineMat ??= new THREE.LineBasicMaterial({ vertexColors: true })
  return { mesh: vcMeshMat, line: vcLineMat }
}

function keepOnly(g: THREE.BufferGeometry, keep: string[]) {
  for (const k of Object.keys(g.attributes)) if (!keep.includes(k)) g.deleteAttribute(k)
  g.clearGroups()
  return g
}

function paint(g: THREE.BufferGeometry, c: THREE.Color) {
  const n = g.attributes.position.count
  const a = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    a[i * 3] = c.r
    a[i * 3 + 1] = c.g
    a[i * 3 + 2] = c.b
  }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3))
  return g
}

const colorOf = (m: THREE.Material) => (m as THREE.MeshLambertMaterial).color ?? new THREE.Color(0xffffff)

/**
 * Collapse every box under `root` (relative to root) into one vertex-coloured mesh and one
 * vertex-coloured outline. Textured faces (e.g. a character's face) stay as their own mesh.
 */
export function solidify(root: THREE.Object3D) {
  root.updateMatrixWorld(true)
  const inv = root.matrixWorld.clone().invert()
  const rel = (o: THREE.Object3D) => new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)
  const solids: THREE.BufferGeometry[] = []
  const lines: THREE.BufferGeometry[] = []
  const out = new THREE.Group()
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      const m = o as THREE.Mesh
      const M = rel(m)
      const src = m.geometry
      const mats = Array.isArray(m.material) ? m.material : [m.material]
      const parts: { g: THREE.BufferGeometry; mat: THREE.Material }[] = []
      if (Array.isArray(m.material) && src.index && src.groups.length) {
        for (const gr of src.groups) {
          const g = src.clone()
          g.setIndex(Array.from(src.index.array.slice(gr.start, gr.start + gr.count)))
          parts.push({ g, mat: mats[gr.materialIndex ?? 0] })
        }
      } else parts.push({ g: src.clone(), mat: mats[0] })
      for (const p of parts) {
        const g = (p.g.index ? p.g.toNonIndexed() : p.g).applyMatrix4(M)
        const own = (p.mat as THREE.MeshLambertMaterial).map || p.mat.transparent
        if (own) {
          const tm = new THREE.Mesh(keepOnly(g, ['position', 'normal', 'uv']), p.mat)
          tm.castShadow = false
          if (p.mat.transparent) tm.renderOrder = 2 // glass draws after whatever sits inside it
          out.add(tm)
        } else solids.push(paint(keepOnly(g, ['position', 'normal']), colorOf(p.mat)))
      }
    } else if ((o as THREE.LineSegments).isLineSegments) {
      const l = o as THREE.LineSegments
      const g = l.geometry.clone().applyMatrix4(rel(l))
      lines.push(paint(keepOnly(g.index ? g.toNonIndexed() : g, ['position']), colorOf(l.material as THREE.Material)))
    }
  })
  const vm = vcMats()
  if (solids.length) {
    const mesh = new THREE.Mesh(mergeGeometries(solids, false)!, vm.mesh)
    mesh.castShadow = mesh.receiveShadow = true
    out.add(mesh)
  }
  if (lines.length) {
    const ls = new THREE.LineSegments(mergeGeometries(lines, false)!, vm.line)
    ls.raycast = () => {}
    out.add(ls)
  }
  return out
}

/**
 * After bakeStatic: fold every plain-colour baked mesh (opaque, untextured, non-emissive) into one
 * vertex-coloured mesh, and every outline bucket into one vertex-coloured LineSegments.
 * Textured, transparent and glowing buckets are left alone.
 */
export function collapseBaked(baked: THREE.Object3D) {
  const solids: THREE.BufferGeometry[] = []
  const lines: THREE.BufferGeometry[] = []
  const drop: THREE.Object3D[] = []
  for (const o of baked.children) {
    const m = o as THREE.Mesh
    if (m.isMesh && !Array.isArray(m.material)) {
      const lm = m.material as THREE.MeshLambertMaterial
      if (!lm.isMeshLambertMaterial || lm.map || lm.transparent || lm.emissive.getHex() !== 0) continue
      solids.push(paint(keepOnly(m.geometry, ['position', 'normal']), lm.color))
      drop.push(m)
    } else if ((o as THREE.LineSegments).isLineSegments) {
      const l = o as THREE.LineSegments
      lines.push(paint(keepOnly(l.geometry, ['position']), colorOf(l.material as THREE.Material)))
      drop.push(l)
    }
  }
  drop.forEach((o) => baked.remove(o))
  const vm = vcMats()
  if (solids.length) {
    const mesh = new THREE.Mesh(mergeGeometries(solids, false)!, vm.mesh)
    mesh.castShadow = mesh.receiveShadow = true
    baked.add(mesh)
  }
  if (lines.length) {
    const ls = new THREE.LineSegments(mergeGeometries(lines, false)!, vm.line)
    ls.raycast = () => {}
    baked.add(ls)
  }
  solids.concat(lines).forEach((geo) => geo.dispose())
}

// Cars are drawn 30% bigger than the original toy proportions so a person fits behind the wheel.
export const CAR_SCALE = 1.3
let carGlass: THREE.MeshStandardMaterial | null = null
let wheelMat: THREE.MeshStandardMaterial | null = null
const carCache = new Map<string, THREE.Group>()

/** Where the driver sits, in the car group's (unscaled, world-sized) space. */
export interface CarSeat { x: number; hipY: number; z: number; roof: number; bodyTop: number }

/**
 * A drivable car, world-sized, facing +z: the real GLB car (carGLB.ts) with spinning, steering wheels; until
 * its model has loaded, the old box car stands in and is swapped out in place. `userData.seat` says where to
 * sit a driver (fixed, the same for both); `userData.carRig` (once the GLB is in) is what driveCar() animates.
 * Anything added to the returned group (drivers, the player) survives the swap.
 */
export function bakedCar(carId: string) {
  const out = new THREE.Group()
  const holder = new THREE.Group()
  holder.name = 'carVisual'
  out.add(holder)
  out.userData.seat = carSeat(carId)
  const put = (g: THREE.Group) => {
    holder.clear()
    holder.add(g)
    out.userData.carRig = g.userData.carRig
  }
  const glb = glbCar(carId)
  if (glb) put(glb)
  else {
    holder.add(boxCar(carId))
    carsReady().then(() => {
      const g = glbCar(carId)
      if (g) put(g)
    })
  }
  return out
}

/** The old procedural car (car() collapsed, see-through glass, steering wheel): the placeholder while the GLB loads. */
function boxCar(carId: string) {
  let c = carCache.get(carId)
  if (!c) {
    const spec = CARS.find((x) => x.id === carId) ?? CARS[0]
    const src = toyCar(carId)
    carGlass ??= new THREE.MeshStandardMaterial({ color: 0x9fd8ec, transparent: true, opacity: 0.2, roughness: 0.03, metalness: 0.25, depthWrite: false })
    wheelMat ??= new THREE.MeshStandardMaterial({ color: 0x1d1b22, roughness: 0.45 })
    src.traverse((o) => {
      const m = o as THREE.Mesh
      if (m.isMesh && (m.material as THREE.MeshLambertMaterial).color?.getHex() === 0x9fd8ec) m.material = carGlass!
    })
    // dimensions mirror car() in models.ts
    const k = spec.kind
    const L = k === 'compact' ? 2.6 : k === 'suv' ? 3.6 : 3.4
    const W = k === 'compact' ? 1.5 : 1.7
    const bodyH = k === 'super' ? 0.45 : k === 'suv' ? 0.8 : 0.6
    const cabH = k === 'super' ? 0.4 : k === 'suv' ? 0.7 : 0.55
    const cabL = k === 'super' ? L * 0.4 : L * 0.55
    const cabZ = k === 'super' ? -0.1 : -0.15
    const lift = 0.3
    const seatX = W * 0.23
    const seatZ = cabZ - 0.1
    // hips sit a little under the window line so shoulders and head show through the glass
    const hipLocal = lift + bodyH - 0.38 / CAR_SCALE
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.028, 8, 20), wheelMat)
    wheel.position.set(seatX, lift + bodyH + 0.02, seatZ + 0.42 / CAR_SCALE)
    wheel.rotation.x = -0.5
    src.add(wheel)
    const body = solidify(src)
    body.scale.setScalar(CAR_SCALE)
    c = new THREE.Group()
    c.add(body)
    const seat: CarSeat = {
      x: seatX * CAR_SCALE,
      hipY: hipLocal * CAR_SCALE,
      z: seatZ * CAR_SCALE,
      roof: (lift + bodyH + cabH) * CAR_SCALE,
      bodyTop: (lift + bodyH) * CAR_SCALE,
    }
    c.userData.seat = seat
    carCache.set(carId, c)
  }
  return c.clone()
}

/** character() with body and each limb collapsed (about 11 draw calls instead of ~35); works with animateWalk. */
/** Collision half extents of bakedCar(carId) on the ground: hw across, hl along (forward = +z). */
export function carHalf(carId: string) {
  const k = (CARS.find((x) => x.id === carId) ?? CARS[0]).kind
  const L = k === 'compact' ? 2.6 : k === 'suv' ? 3.6 : 3.4
  const W = k === 'compact' ? 1.5 : 1.7
  return { hw: (W / 2) * CAR_SCALE + 0.05, hl: (L / 2) * CAR_SCALE + 0.05 }
}

const driverCache = new Map<string, THREE.Group>()
/**
 * A driver already sitting behind the wheel of bakedCar(carId): the seated rig merged into one
 * static model (no shadow), cached per look and car so every copy shares geometry. Add it to the car group.
 */
export function seatedDriver(look: Look, lookKey: string, carId: string) {
  const key = `${lookKey}|${carId}`
  let d = driverCache.get(key)
  if (!d) {
    const seat = carSeat(carId)
    const rig = character(look)
    setSeated(rig, true)
    rig.updateMatrixWorld(true)
    const hipY = (rig.userData.legL as THREE.Object3D).position.y
    const top = new THREE.Box3().setFromObject(rig).max.y
    // same fit as the player's seat in City.tsx: scaled so the head clears the roof
    const s = THREE.MathUtils.clamp((seat.roof - 0.04 - seat.hipY) / Math.max(0.1, top - hipY), 0.55, 0.95)
    const body = solidify(rig)
    body.scale.setScalar(s)
    body.position.set(seat.x, seat.hipY - hipY * s, seat.z)
    body.traverse((o) => (o.castShadow = false))
    d = new THREE.Group()
    d.add(body)
    driverCache.set(key, d)
  }
  return d.clone()
}

export function pedestrian(look: Look): CharacterRig {
  const src = character(look)
  const { legL, legR, armL, armR } = src.userData
  const rig = new THREE.Group() as CharacterRig
  const limbs = [legL, legR, armL, armR].map((p) => {
    const piv = new THREE.Group()
    piv.position.copy(p.position)
    piv.add(solidify(p))
    return piv
  })
  src.remove(legL, legR, armL, armR)
  rig.add(solidify(src), ...limbs)
  rig.userData = { legL: limbs[0], legR: limbs[1], armL: limbs[2], armR: limbs[3], walk: 0 }
  return rig
}

// ---------- props (all return objects positioned in world space) ----------
const POLE = 0x3a3a50

/** Tall street lamp; the arm reaches toward (ax, az) (unit direction to the road). */
export function streetLamp(x: number, z: number, ax: number, az: number) {
  return group(
    box(0.42, 0.3, 0.42, POLE, x, 0, z, { shadow: false }),
    box(0.22, 5.2, 0.22, POLE, x, 0, z),
    box(ax ? 1.5 : 0.16, 0.16, az ? 1.5 : 0.16, POLE, x + ax * 0.7, 5.0, z + az * 0.7, { shadow: false }),
    box(ax ? 0.8 : 0.5, 0.22, az ? 0.8 : 0.5, 0xfff3c4, x + ax * 1.4, 4.82, z + az * 1.4, { material: mat(0xfff3c4, { emissive: 0x6b5a2a }), shadow: false }),
  )
}

/** Traffic light pole with an arm reaching over the road in (ax, az). */
export function trafficLight(x: number, z: number, ax: number, az: number) {
  const hx = x + ax * 3.2
  const hz = z + az * 3.2
  return group(
    box(0.26, 5.6, 0.26, POLE, x, 0, z),
    box(ax ? 3.6 : 0.18, 0.18, az ? 3.6 : 0.18, POLE, x + ax * 1.8, 5.3, z + az * 1.8, { shadow: false }),
    box(0.5, 1.3, 0.5, 0x23233a, hx, 3.95, hz, { shadow: false }),
    box(0.3, 0.26, 0.56, 0xe2483d, hx, 4.85, hz, { material: mat(0xe2483d, { emissive: 0x7a1010 }), outline: false, shadow: false }),
    box(0.3, 0.26, 0.56, 0xf2c230, hx, 4.45, hz, { outline: false, shadow: false }),
    box(0.3, 0.26, 0.56, 0x2fbf71, hx, 4.05, hz, { material: mat(0x2fbf71, { emissive: 0x0f5a2c }), outline: false, shadow: false }),
  )
}

export function bench(x: number, z: number, alongX: boolean) {
  const w = alongX ? 2.2 : 0.7
  const d = alongX ? 0.7 : 2.2
  return group(
    box(w, 0.14, d, 0xb07a4a, x, 0.42, z),
    box(alongX ? 0.2 : 0.5, 0.42, alongX ? 0.5 : 0.2, POLE, x - (alongX ? 0.9 : 0), 0, z - (alongX ? 0 : 0.9), { shadow: false }),
    box(alongX ? 0.2 : 0.5, 0.42, alongX ? 0.5 : 0.2, POLE, x + (alongX ? 0.9 : 0), 0, z + (alongX ? 0 : 0.9), { shadow: false }),
  )
}

export function umbrella(x: number, z: number, color: number) {
  return group(
    box(0.12, 2.4, 0.12, 0xf4efe6, x, 0, z, { shadow: false }),
    box(2.8, 0.22, 2.8, color, x, 2.25, z),
    box(1.6, 0.22, 1.6, 0xffffff, x, 2.47, z, { shadow: false }),
  )
}

export function lounger(x: number, z: number, color: number) {
  return group(box(0.8, 0.28, 1.6, color, x, 0, z, { shadow: false }), box(0.8, 0.5, 0.3, color, x, 0.1, z - 0.8, { shadow: false }))
}

export function planter(x: number, z: number) {
  return group(box(1.8, 0.7, 1.8, 0xb8b0a0, x, 0, z), box(1.4, 0.5, 1.4, 0x3aa66a, x, 0.7, z), box(0.8, 0.4, 0.8, 0x2f8f5b, x + 0.2, 1.1, z - 0.1, { shadow: false }))
}

export function flag(x: number, z: number, color: number) {
  return group(box(0.14, 6, 0.14, 0xdddddd, x, 0, z), box(0.08, 1.1, 1.8, color, x, 4.7, z + 0.95, { shadow: false }))
}

export function lifeguardTower(x: number, z: number) {
  const g = group()
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(box(0.22, 2.4, 0.22, 0xf4efe6, x + sx * 0.9, 0, z + sz * 0.9, { shadow: false }))
  g.add(box(2.4, 0.2, 2.4, 0xf4efe6, x, 2.4, z), box(1.8, 1.4, 1.8, 0xe2483d, x, 2.6, z), box(2.6, 0.24, 2.6, 0xffffff, x, 4.0, z))
  g.add(box(0.3, 0.1, 2.0, 0xf4efe6, x, 1.2, z + 1.6, { shadow: false }))
  return g
}

export function fuelPump(x: number, z: number) {
  return group(
    box(1.0, 0.25, 3.4, 0xb8b4a8, x, 0, z),
    box(0.7, 1.7, 0.9, 0xe2483d, x, 0.25, z - 0.8),
    box(0.7, 1.7, 0.9, 0xe2483d, x, 0.25, z + 0.8),
    box(0.74, 0.3, 0.94, 0xffffff, x, 1.95, z - 0.8, { shadow: false }),
    box(0.74, 0.3, 0.94, 0xffffff, x, 1.95, z + 0.8, { shadow: false }),
  )
}

/** Small motor boat (2 draw calls), hull bottom at local y=0, bow toward +z. */
export function boat(color: number, cabin = true) {
  const g = group(
    box(2.4, 0.9, 5.4, color, 0, 0, 0),
    box(1.6, 0.9, 1.2, color, 0, 0, 3.2),
    box(2.2, 0.1, 5.2, 0xd8b98a, 0, 0.9, -0.1, { shadow: false }),
  )
  if (cabin) g.add(box(1.7, 1.0, 2.0, 0xffffff, 0, 1.0, -0.4), box(1.6, 0.45, 0.12, 0x9fd8ec, 0, 1.45, 0.65, { shadow: false }), box(1.9, 0.12, 2.3, 0x1d1b3a, 0, 2.0, -0.4))
  else g.add(box(0.14, 5, 0.14, 0xeeeeee, 0, 1, 0), box(0.06, 3.6, 2.2, 0xffffff, 0, 1.6, -1.2, { shadow: false }))
  return solidify(g)
}
