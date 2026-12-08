// Real low-poly cars: CC0 Quaternius models (see public/models/LICENSE.md), one per car kind, tinted to the
// catalogue colour, scaled to the old box car's footprint (so collisions, parking and carHalf() still fit),
// with round wheels that spin from the actual speed, front wheels that steer, body roll and pitch, and brake
// lights. Each car is 5 meshes on 3 shared materials: body (one vertex-coloured merge), glass, three wheels
// (no shadow), plus a brake-light overlay that only draws while braking.
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { CARS, type Car } from '../game/state'

type Kind = Car['kind']
/** Same as CAR_SCALE in props.ts (kept here to avoid a circular import). */
const SCALE = 1.3
/** Cabins are stretched up a little so the (stylised, tall) player fits behind the wheel. */
const YS = 1.12
/** Measured from the GLBs (model space, metres, +z forward, left = +x): body extents, roof, glass. */
interface Fit { file: string; paint: string; hw: number; z0: number; z1: number; minY: number; roof: number; winY: number; winZ0: number; winZ1: number }
const FIT: Record<Kind, Fit> = {
  compact: { file: 'car_compact', paint: 'LightBlue', hw: 0.82, z0: -1.65, z1: 1.66, minY: 0.14, roof: 1.12, winY: 0.75, winZ0: -1.22, winZ1: 0.77 },
  coupe: { file: 'car_coupe', paint: 'Blue', hw: 0.9, z0: -2.11, z1: 2.11, minY: 0.17, roof: 1.18, winY: 0.77, winZ0: -1.35, winZ1: 0.86 },
  suv: { file: 'car_suv', paint: 'White', hw: 1.06, z0: -2.1, z1: 2.1, minY: 0.24, roof: 1.51, winY: 1.02, winZ0: -1.82, winZ1: 0.95 },
  super: { file: 'car_sports', paint: 'White', hw: 0.94, z0: -2.03, z1: 1.9, minY: 0.15, roof: 1.19, winY: 0.81, winZ0: -1.46, winZ1: 0.78 },
}
const spec = (carId: string) => CARS.find((x) => x.id === carId) ?? CARS[0]
/** The old box car's footprint in world units (mirrors car() in models.ts times CAR_SCALE). */
const boxOf = (k: Kind) => ({ L: (k === 'compact' ? 2.6 : k === 'suv' ? 3.6 : 3.4) * SCALE, W: (k === 'compact' ? 1.5 : 1.7) * SCALE })
const scaleOf = (k: Kind) => {
  const f = FIT[k]
  const b = boxOf(k)
  return Math.min(b.L / (f.z1 - f.z0), b.W / (f.hw * 2))
}

export interface GlbSeat { x: number; hipY: number; z: number; roof: number; bodyTop: number }
/** Where the driver sits (world-sized car space). Fixed per car, the same before and after the GLB loads. */
export function carSeat(carId: string): GlbSeat {
  const k = spec(carId).kind
  const f = FIT[k]
  const s = scaleOf(k)
  const zMid = (f.z0 + f.z1) / 2
  const roof = f.roof * s * YS
  const bodyTop = f.winY * s * YS
  // hips placed from the roof down so the seated rig (about 1.3 tall above the hip) lands near 0.62 scale
  const hipY = Math.max(f.minY * s * YS + 0.2, roof - 0.04 - 0.62 * 1.3)
  return { x: f.hw * s * 0.45, hipY, z: (f.winZ0 + (f.winZ1 - f.winZ0) * 0.5 - zMid) * s, roof, bodyTop }
}

// ---------- loading ----------
const BASE = import.meta.env.BASE_URL
const gltfs = new Map<Kind, THREE.Object3D>()
let ready: Promise<void> | null = null
/** Start downloading all car models (runs once, at module load). Resolves when every model is in (or failed). */
export function carsReady(): Promise<void> {
  ready ??= Promise.all(
    (Object.keys(FIT) as Kind[]).map((k) =>
      new GLTFLoader()
        .loadAsync(`${BASE}models/cars/${FIT[k].file}.glb`)
        .then((g) => void gltfs.set(k, g.scene))
        .catch((e) => console.warn('car model failed', k, e)),
    ),
  ).then(() => undefined)
  return ready
}
/** True once the model for this car is loaded, so glbCar() returns synchronously. */
export const carLoaded = (carId: string) => gltfs.has(spec(carId).kind)
if (typeof window !== 'undefined') carsReady()

// ---------- shared materials ----------
let mats: { body: THREE.MeshStandardMaterial; glass: THREE.MeshStandardMaterial; brake: THREE.MeshBasicMaterial } | null = null
const materials = () =>
  (mats ??= {
    // double-sided so the cabin's inside shows paint through the glass instead of the street
    body: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.15, side: THREE.DoubleSide }),
    glass: new THREE.MeshStandardMaterial({ color: 0x24384a, transparent: true, opacity: 0.5, roughness: 0.04, metalness: 0.4, depthWrite: false }),
    brake: new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.25, 0.18), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false }),
  })

// ---------- templates (geometry shared by every copy of a car id) ----------
interface Template {
  body: THREE.BufferGeometry
  glass: THREE.BufferGeometry
  brake: THREE.BufferGeometry
  wheels: { geo: THREE.BufferGeometry; pos: THREE.Vector3; front: boolean }[]
  r: number
  wheelBase: number
  pivotY: number
  still?: THREE.BufferGeometry
}
const templates = new Map<string, Template>()
const WHEELS = ['BackWheels', 'FrontLeftWheel', 'FrontRightWheel']

function prep(src: THREE.BufferGeometry, m: THREE.Matrix4, color: THREE.Color) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', src.attributes.position.clone())
  g.setAttribute('normal', src.attributes.normal.clone())
  if (src.index) g.setIndex(src.index.clone())
  g.applyMatrix4(m)
  const n = g.attributes.position.count
  const c = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) c.set([color.r, color.g, color.b], i * 3)
  g.setAttribute('color', new THREE.BufferAttribute(c, 3))
  return g.index ? g.toNonIndexed() : g
}

function template(carId: string): Template | null {
  const t0 = templates.get(carId)
  if (t0) return t0
  const sp = spec(carId)
  const scene = gltfs.get(sp.kind)
  if (!scene) return null
  const f = FIT[sp.kind]
  const s = scaleOf(sp.kind)
  const zMid = (f.z0 + f.z1) / 2
  const paint = new THREE.Color(sp.color)
  scene.updateMatrixWorld(true)
  const body: THREE.BufferGeometry[] = []
  const glass: THREE.BufferGeometry[] = []
  const brake: THREE.BufferGeometry[] = []
  const wheelParts = new Map<string, { geo: THREE.BufferGeometry; box: THREE.Box3 }[]>()
  const bodyM = new THREE.Matrix4().makeScale(s, s * YS, s).multiply(new THREE.Matrix4().makeTranslation(0, 0, -zMid))
  scene.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    const mat = m.material as THREE.MeshStandardMaterial
    const tag = `${m.name} ${m.parent?.name ?? ''}`
    const wheel = WHEELS.find((w) => tag.includes(w))
    const color = mat.name === f.paint ? paint : mat.color
    if (wheel) {
      const geo = prep(m.geometry, m.matrixWorld, color)
      geo.computeBoundingBox()
      const list = wheelParts.get(wheel) ?? []
      list.push({ geo, box: geo.boundingBox!.clone() })
      wheelParts.set(wheel, list)
      return
    }
    const geo = prep(m.geometry, new THREE.Matrix4().multiplyMatrices(bodyM, m.matrixWorld), color)
    if (mat.name === 'Windows') glass.push(geo)
    else {
      body.push(geo)
      if (mat.name === 'TailLights') brake.push(geo.clone())
    }
  })
  // wheels: recentre each on its axle and scale uniformly (round), slightly bigger to fill the stretched arches
  const sw = s * 1.06
  let r = 0.3
  const wheels: Template['wheels'] = []
  for (const w of WHEELS) {
    const parts = wheelParts.get(w)
    if (!parts?.length) continue
    const box = new THREE.Box3()
    parts.forEach((p) => box.union(p.box))
    const c = box.getCenter(new THREE.Vector3())
    const geo = mergeGeometries(parts.map((p) => p.geo), false)!
    geo.translate(-c.x, -c.y, -c.z)
    geo.scale(sw, sw, sw)
    r = ((box.max.y - box.min.y) / 2) * sw
    wheels.push({ geo, pos: new THREE.Vector3(c.x * s, r, (c.z - zMid) * s), front: w !== 'BackWheels' })
    parts.forEach((p) => p.geo.dispose())
  }
  const zs = wheels.map((w) => w.pos.z)
  const merged = (list: THREE.BufferGeometry[]) => {
    const g = list.length ? mergeGeometries(list, false)! : new THREE.BufferGeometry()
    list.forEach((x) => x.dispose())
    g.computeBoundingSphere()
    return g
  }
  const t: Template = {
    body: merged(body),
    glass: merged(glass),
    brake: merged(brake),
    wheels,
    r,
    wheelBase: Math.max(1, Math.max(...zs) - Math.min(...zs)),
    pivotY: f.winY * s * YS * 0.6,
  }
  templates.set(carId, t)
  return t
}

// ---------- instances ----------
interface Rig {
  body: THREE.Object3D
  spinners: THREE.Object3D[]
  steerers: THREE.Object3D[]
  brake: THREE.Object3D
  r: number
  wheelBase: number
  spin: number
  steer: number
  roll: number
  pitch: number
  v: number
  acc: number
  yaw: number | null
}

/**
 * A world-sized GLB car facing +z with wheels on y = 0, or null if its model hasn't loaded yet.
 * animated: separate wheels plus the rig driveCar() uses (userData.carRig); false: a static car, wheels merged in.
 */
export function glbCar(carId: string, animated = true): THREE.Group | null {
  const t = template(carId)
  if (!t) return null
  const M = materials()
  const root = new THREE.Group()
  root.name = `car:${carId}`
  if (!animated) {
    // parked / showroom cars: wheels merged into the body, two draw calls
    t.still ??= mergeGeometries([t.body, ...t.wheels.map((w) => w.geo.clone().translate(w.pos.x, w.pos.y, w.pos.z))], false)!
    const paint = new THREE.Mesh(t.still, M.body)
    paint.castShadow = paint.receiveShadow = true
    const glass = new THREE.Mesh(t.glass, M.glass)
    glass.renderOrder = 1
    root.add(paint, glass)
    root.traverse((o) => (o.userData.dynamic = true))
    return root
  }
  const body = new THREE.Group()
  body.position.y = t.pivotY
  const inner = new THREE.Group()
  inner.position.y = -t.pivotY
  body.add(inner)
  const paint = new THREE.Mesh(t.body, M.body)
  paint.castShadow = paint.receiveShadow = true
  const glass = new THREE.Mesh(t.glass, M.glass)
  glass.renderOrder = 1
  const brake = new THREE.Mesh(t.brake, M.brake)
  brake.visible = false
  inner.add(paint, glass, brake)
  root.add(body)
  const spinners: THREE.Object3D[] = []
  const steerers: THREE.Object3D[] = []
  for (const w of t.wheels) {
    const wheel = new THREE.Mesh(w.geo, M.body)
    wheel.receiveShadow = true
    const holder = new THREE.Group()
    holder.position.copy(w.pos)
    holder.add(wheel)
    root.add(holder)
    spinners.push(wheel)
    if (w.front) steerers.push(holder)
  }
  root.traverse((o) => (o.userData.dynamic = true)) // never merged into the static city bake
  const rig: Rig = { body, spinners, steerers, brake, r: t.r, wheelBase: t.wheelBase, spin: 0, steer: 0, roll: 0, pitch: 0, v: 0, acc: 0, yaw: null }
  root.userData.carRig = rig
  return root
}

const ease = (dt: number, rate: number) => 1 - Math.exp(-dt * rate)
/**
 * Animate a car like a real one; call every frame for moving cars. `speed` is m/s along the car's +z.
 * steer: -1..1 (+1 = full left); leave it out to derive it from how fast the car is turning (traffic).
 * brake: brake lights on; leave it out to light them when the car decelerates hard.
 * Works on bakedCar() groups (and is a no-op until their GLB has swapped in).
 */
export function driveCar(obj: THREE.Object3D, speed: number, dt: number, opts: { steer?: number; brake?: boolean } = {}) {
  const rig = obj.userData.carRig as Rig | undefined
  if (!rig || dt <= 0) return
  const yaw = obj.rotation.y
  let dy = rig.yaw === null ? 0 : yaw - rig.yaw
  dy = Math.atan2(Math.sin(dy), Math.cos(dy))
  rig.yaw = yaw
  const yawRate = dy / dt
  // wheels roll without slipping: angle = distance / radius
  rig.spin = (rig.spin + (speed * dt) / rig.r) % (Math.PI * 2)
  for (const w of rig.spinners) w.rotation.x = rig.spin
  const target =
    opts.steer !== undefined ? opts.steer * 0.5 : Math.abs(speed) > 0.5 ? THREE.MathUtils.clamp(Math.atan((rig.wheelBase * yawRate) / speed), -0.55, 0.55) : rig.steer
  rig.steer += (target - rig.steer) * ease(dt, 12)
  for (const s of rig.steerers) s.rotation.y = rig.steer
  // weight transfer: nose dips under braking, squats on acceleration, body leans out of turns
  const acc = (speed - rig.v) / dt
  rig.v = speed
  rig.acc += (THREE.MathUtils.clamp(acc, -40, 40) - rig.acc) * ease(dt, 6)
  rig.pitch += (THREE.MathUtils.clamp(-rig.acc * 0.0035, -0.045, 0.045) - rig.pitch) * ease(dt, 8)
  rig.roll += (THREE.MathUtils.clamp(speed * yawRate * 0.004, -0.06, 0.06) - rig.roll) * ease(dt, 8)
  rig.body.rotation.set(rig.pitch, 0, rig.roll)
  rig.brake.visible = opts.brake ?? (rig.acc < -2.5 && Math.abs(speed) > 0.3)
}

// dev hook: which car models are loaded and which wheel nodes were found
if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as { __cars: unknown }).__cars = {
    ready: () => carsReady(),
    list: () =>
      CARS.map((c) => {
        const scene = gltfs.get(c.kind)
        const wheels: string[] = []
        scene?.traverse((o) => WHEELS.some((w) => o.name.includes(w)) && wheels.push(o.name))
        const t = template(c.id)
        return { id: c.id, kind: c.kind, file: FIT[c.kind].file, loaded: !!scene, wheels, radius: t?.r, wheelBase: t?.wheelBase, seat: carSeat(c.id) }
      }),
    glbCar,
    driveCar,
  }
}
