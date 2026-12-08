// HD stylised humans for Betropolis: rounded body parts, a painted canvas face, sculpted hair,
// detailed outfits and hats, plus the walk cycle and a seated (driving) pose.
//
// Everything is built from a handful of cached primitive geometries (lathes, rounded boxes,
// spheres, parametric shells) that are merged per material per rigid segment, so a whole
// character costs ~25-35 draw calls and ~15k triangles, and identical looks share GPU buffers.
// Materials are cached by kind + colour and shared across every character and portrait.
//
// Rig (character faces +z, feet at y = 0, height ~2.3; "side" -1 = the -x limb, i.e. legL/armL):
//   root (Group; callers own its position/rotation)
//   ├─ body            pelvis + waistband; bobs with the walk
//   │   └─ chest       pivot at the waist (0, 1.08, 0): torso, neck, head, face, hair, hat, glasses
//   ├─ legL / legR     hip pivots at (∓0.14, 0.92, 0)
//   │   └─ kneeL/R     knee pivot 0.42 below the hip (world y 0.50 at rest); shin + shoe
//   ├─ armL / armR     shoulder pivots at (∓0.36, 1.46, 0)
//   │   └─ splay       inner group (rotation.z) so arms clear the hips; pivots stay identity at rest
//   │       └─ elbowL/R elbow pivot 0.33 below the shoulder; forearm + hand
// Rotation convention: negative rotation.x swings a limb forward (+z); positive knee bends the shin back.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { OUTFITS, type Face, type HatId, type Look, type Outfit } from '../game/state'

type V3 = [number, number, number]
const PI = Math.PI
const DEG = PI / 180
const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/** Key rig measurements (rig-local units, origin between the feet on the ground). */
export const RIG = {
  hipX: 0.14,
  hipY: 0.92,
  thigh: 0.42,
  shin: 0.36,
  shoulderX: 0.36,
  shoulderY: 1.46,
  upperArm: 0.33,
  forearm: 0.27,
  waistY: 1.08,
  headY: 1.93,
  headTop: 2.24,
  /** Underside of the pelvis/thighs when seated: place the rig origin at seatTopY - seatContactY. */
  seatContactY: 0.77,
}
const ELBOW_REST = 0.1
const TZ = 0.66 // torso/pelvis depth relative to width

function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}
const white = new THREE.Color(0xffffff)
function shade(c: THREE.ColorRepresentation, f: number) {
  return '#' + new THREE.Color(c).multiplyScalar(f).getHexString()
}
function mix(a: THREE.ColorRepresentation, b: THREE.ColorRepresentation, t: number) {
  return '#' + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()
}

// ---------------------------------------------------------------- materials (cached)
const matCache = new Map<string, THREE.Material>()
function cachedMat<T extends THREE.Material>(key: string, make: () => T): T {
  let m = matCache.get(key) as T | undefined
  if (!m) {
    m = make()
    matCache.set(key, m)
  }
  return m
}

interface FabOpts {
  rough?: number
  sheen?: number
  metal?: number
  coat?: number
  map?: THREE.Texture
}
/** Cloth / leather / rubber: Standard material, or Physical when sheen or clearcoat is wanted. */
function fabric(color: THREE.ColorRepresentation, o: FabOpts = {}) {
  const hex = new THREE.Color(color).getHexString()
  const rough = o.rough ?? 0.82
  const key = `fab|${hex}|${rough}|${o.sheen ?? 0}|${o.metal ?? 0}|${o.coat ?? 0}|${o.map?.uuid ?? ''}`
  return cachedMat(key, () => {
    const base = { color: o.map ? 0xffffff : color, roughness: rough, metalness: o.metal ?? 0, map: o.map ?? null }
    if (o.sheen || o.coat)
      return new THREE.MeshPhysicalMaterial({
        ...base,
        sheen: o.sheen ?? 0,
        sheenColor: new THREE.Color(color).lerp(white, 0.45),
        sheenRoughness: 0.5,
        clearcoat: o.coat ?? 0,
        clearcoatRoughness: 0.35,
      })
    return new THREE.MeshStandardMaterial(base)
  })
}
const leather = (c: THREE.ColorRepresentation, rough = 0.4) => fabric(c, { rough })
function metal(color: THREE.ColorRepresentation, metalness: number, rough: number) {
  return cachedMat(`metal|${new THREE.Color(color).getHexString()}|${metalness}|${rough}`, () => new THREE.MeshStandardMaterial({ color, metalness, roughness: rough }))
}
function hairMat(color: string, rough = 0.5, sheen = 0.7) {
  return cachedMat(`hair|${color}|${rough}|${sheen}`, () =>
    new THREE.MeshPhysicalMaterial({
      color,
      roughness: rough,
      sheen,
      sheenRoughness: 0.35,
      sheenColor: new THREE.Color(color).lerp(white, 0.55),
      side: THREE.DoubleSide, // shell edges read as thickness from any angle
    }),
  )
}
const lensMat = () =>
  cachedMat('lens', () => new THREE.MeshPhysicalMaterial({ color: 0x0b0b12, roughness: 0.06, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.03 }))
const gemMat = (c: number) => cachedMat(`gem|${c}`, () => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05 }))
/** Skin carries the painted face; every other skin part samples the plain skin border (uv ~0). */
function skinMat(look: Look) {
  const tex = faceTexture(look.skin, look.face, look.hairColor)
  return cachedMat(`skin|${tex.uuid}`, () =>
    new THREE.MeshPhysicalMaterial({
      map: tex,
      roughness: 0.58,
      sheen: 0.15,
      sheenRoughness: 0.6,
      sheenColor: new THREE.Color(look.skin).lerp(new THREE.Color('#ffd6c8'), 0.6),
    }),
  )
}

// ---------------------------------------------------------------- textures (cached)
function canvas(size: number) {
  const c = document.createElement('canvas')
  c.width = c.height = size
  return c
}
function finishTex(t: THREE.Texture) {
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8 // clamped to the GPU maximum by the renderer
  return t
}

const FACE_A = 70 // canvas spans ±70° of azimuth around the front of the head
const FACE_T0 = 30 // ...and polar angles 30°..150° (90° = eye line)
const texCache = new Map<string, THREE.Texture>()

/** 512² face: eyes, brows, blush and mouth in an angular (az, polar) layout matching headGeo() UVs. */
function faceTexture(skin: string, face: Face, hairColor: string) {
  const key = `${skin}|${face}|${hairColor}`
  let t = texCache.get(key)
  if (t) return t
  const S = 512
  const cv = canvas(S)
  const c = cv.getContext('2d')
  const X = (az: number) => (0.5 + az / (2 * FACE_A)) * S
  const Y = (th: number) => ((th - FACE_T0) / 120) * S
  if (c) {
    c.fillStyle = skin
    c.fillRect(0, 0, S, S)
    // cheeks
    for (const sd of [-1, 1]) {
      const g = c.createRadialGradient(X(sd * 34), Y(105), 2, X(sd * 34), Y(105), 40)
      g.addColorStop(0, 'rgba(255,105,105,0.34)')
      g.addColorStop(1, 'rgba(255,105,105,0)')
      c.fillStyle = g
      c.fillRect(X(sd * 34) - 42, Y(105) - 42, 84, 84)
    }
    // soft shade under the nose
    c.fillStyle = 'rgba(110,50,35,0.16)'
    c.beginPath()
    c.ellipse(S / 2, Y(107.5), 20, 7, 0, 0, PI * 2)
    c.fill()
    if (face !== 'shades') for (const sd of [-1, 1]) drawEye(c, X(sd * 19), Y(90), sd, face === 'calm', skin)
    // brows in a darker take on the hair colour
    c.strokeStyle = mix(hairColor, '#24160f', 0.55)
    c.lineCap = 'round'
    c.lineWidth = 16
    const by = Y(face === 'calm' ? 72 : face === 'grin' ? 68.5 : 70)
    for (const sd of [-1, 1]) {
      const bx = X(sd * 20)
      c.beginPath()
      c.moveTo(bx - sd * 30, by + 7)
      c.quadraticCurveTo(bx - sd * 2, by - (face === 'calm' ? 4 : 9), bx + sd * 32, by + 3)
      c.stroke()
    }
    drawMouth(c, S / 2, Y(118), face)
  }
  t = finishTex(new THREE.CanvasTexture(cv))
  texCache.set(key, t)
  return t
}

function drawEye(c: CanvasRenderingContext2D, x: number, y: number, sd: number, calm: boolean, skin: string) {
  const rx = 27
  const ry = 33
  c.save()
  c.beginPath()
  c.ellipse(x, y, rx, ry, 0, 0, PI * 2)
  c.fillStyle = '#fbfaf6'
  c.fill()
  c.clip()
  const ix = x - sd * 2
  const iy = y + 3
  const g = c.createRadialGradient(ix, iy - 5, 2, ix, iy, 23)
  g.addColorStop(0, '#a8763f')
  g.addColorStop(0.6, '#5c3a1e')
  g.addColorStop(1, '#2a170a')
  c.fillStyle = g
  c.beginPath()
  c.arc(ix, iy, 23, 0, PI * 2)
  c.fill()
  c.fillStyle = '#100805'
  c.beginPath()
  c.arc(ix, iy, 12, 0, PI * 2)
  c.fill()
  c.fillStyle = 'rgba(70,35,25,0.2)' // lid shadow on the eyeball
  c.fillRect(x - rx, y - ry, rx * 2, 10)
  if (calm) {
    c.fillStyle = skin // relaxed upper lid
    c.fillRect(x - rx - 2, y - ry - 2, rx * 2 + 4, ry * 0.95 + 2)
  }
  c.fillStyle = '#ffffff' // specular highlights
  c.beginPath()
  if (calm) c.arc(ix - 6, iy + 5, 4.5, 0, PI * 2)
  else {
    c.arc(ix - 7, iy - 9, 6.5, 0, PI * 2)
    c.moveTo(ix + 10, iy + 7)
    c.arc(ix + 7, iy + 7, 3, 0, PI * 2)
  }
  c.fill()
  c.restore()
  c.strokeStyle = '#1b120e'
  c.lineCap = 'round'
  c.lineWidth = 10 // bold so the eyes survive minification in small portraits
  c.beginPath()
  if (calm) {
    c.moveTo(x - rx - 1, y - ry * 0.02)
    c.quadraticCurveTo(x, y + ry * 0.16, x + rx + 1, y - ry * 0.02)
  } else {
    c.ellipse(x, y, rx + 1, ry + 1, 0, PI * 1.08, PI * 1.92)
    c.moveTo(x + sd * (rx - 3), y - ry * 0.58)
    c.lineTo(x + sd * (rx + 8), y - ry * 0.82) // outer lash flick
  }
  c.stroke()
  c.strokeStyle = 'rgba(80,40,30,0.35)'
  c.lineWidth = 3
  c.beginPath()
  c.ellipse(x, y, rx, ry, 0, PI * 0.2, PI * 0.8)
  c.stroke()
}

function drawMouth(c: CanvasRenderingContext2D, mx: number, my: number, face: Face) {
  c.lineCap = 'round'
  c.lineJoin = 'round'
  c.strokeStyle = '#6e2a28'
  if (face === 'grin') {
    c.beginPath()
    c.moveTo(mx - 44, my - 10)
    c.quadraticCurveTo(mx, my - 2, mx + 44, my - 10)
    c.quadraticCurveTo(mx, my + 48, mx - 44, my - 10)
    c.closePath()
    c.fillStyle = '#4b1a1f'
    c.fill()
    c.save()
    c.clip()
    c.fillStyle = '#fffdf6'
    c.fillRect(mx - 50, my - 16, 100, 17)
    c.fillStyle = '#d9606a'
    c.beginPath()
    c.ellipse(mx, my + 27, 22, 11, 0, 0, PI * 2)
    c.fill()
    c.restore()
    c.lineWidth = 4
    c.strokeStyle = '#7a2a2a'
    c.stroke()
    return
  }
  c.beginPath()
  if (face === 'smile') {
    c.lineWidth = 11
    c.moveTo(mx - 38, my - 8)
    c.quadraticCurveTo(mx, my + 26, mx + 38, my - 8)
    c.stroke()
    c.lineWidth = 4 // dimples
    c.beginPath()
    c.moveTo(mx - 43, my - 14)
    c.lineTo(mx - 37, my - 4)
    c.moveTo(mx + 43, my - 14)
    c.lineTo(mx + 37, my - 4)
  } else if (face === 'calm') {
    c.lineWidth = 10
    c.moveTo(mx - 22, my)
    c.quadraticCurveTo(mx, my + 9, mx + 22, my)
  } else {
    c.lineWidth = 11 // confident smirk under the shades
    c.moveTo(mx - 30, my - 2)
    c.quadraticCurveTo(mx + 2, my + 16, mx + 32, my - 12)
  }
  c.stroke()
}

/** Tileable hibiscus print for the floral shirt. */
function floralTex(base: string) {
  const key = 'floral|' + base
  let t = texCache.get(key)
  if (t) return t
  const S = 256
  const cv = canvas(S)
  const c = cv.getContext('2d')
  if (c) {
    c.fillStyle = base
    c.fillRect(0, 0, S, S)
    const r = rng(11)
    const petals = ['#E2483D', '#FFF3B0', '#FF6FA3', '#E2483D']
    for (let i = 0; i < 9; i++) {
      const fx = r() * S
      const fy = r() * S
      const fr = 16 + r() * 14
      const col = petals[i % petals.length]
      const rot = r() * PI
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++) {
          const x = fx + dx * S
          const y = fy + dy * S
          if (x < -40 || x > S + 40 || y < -40 || y > S + 40) continue
          c.fillStyle = '#2F8F5B'
          for (const a of [rot, rot + 2.4]) {
            c.beginPath()
            c.ellipse(x + Math.cos(a) * fr * 1.05, y + Math.sin(a) * fr * 1.05, fr * 0.75, fr * 0.32, a, 0, PI * 2)
            c.fill()
          }
          c.fillStyle = col
          for (let k = 0; k < 5; k++) {
            const a = rot + (k / 5) * PI * 2
            c.beginPath()
            c.arc(x + Math.cos(a) * fr * 0.5, y + Math.sin(a) * fr * 0.5, fr * 0.5, 0, PI * 2)
            c.fill()
          }
          c.fillStyle = '#F2C230'
          c.beginPath()
          c.arc(x, y, fr * 0.2, 0, PI * 2)
          c.fill()
        }
    }
  }
  t = finishTex(new THREE.CanvasTexture(cv))
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(3, 1.6)
  texCache.set(key, t)
  return t
}

// ---------------------------------------------------------------- geometry (cached)
const geoCache = new Map<string, THREE.BufferGeometry>()
function cg(key: string, make: () => THREE.BufferGeometry) {
  let g = geoCache.get(key)
  if (!g) {
    g = make()
    geoCache.set(key, g)
  }
  return g
}
const sph = (w = 16, h = 12) => cg(`sph${w}|${h}`, () => new THREE.SphereGeometry(1, w, h))
const hemi = (w = 20, h = 8) => cg(`hemi${w}|${h}`, () => new THREE.SphereGeometry(1, w, h, 0, PI * 2, 0, PI / 2))
const rbox = (w: number, h: number, d: number, r: number) => cg(`rb${w}|${h}|${d}|${r}`, () => new RoundedBoxGeometry(w, h, d, 2, r))
const cyl = (rt: number, rb: number, h: number, seg = 16, open = false) =>
  cg(`cy${rt}|${rb}|${h}|${seg}|${open}`, () => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open))
const tor = (R: number, t: number, rs = 8, ts = 24, arc = PI * 2) => cg(`to${R}|${t}|${rs}|${ts}|${arc}`, () => new THREE.TorusGeometry(R, t, rs, ts, arc))
const cone = (r: number, h: number, seg = 10) => cg(`co${r}|${h}|${seg}`, () => new THREE.ConeGeometry(r, h, seg))
/** Lathe from [radius, y] points ordered bottom -> top (so normals face out). */
const lathe = (key: string, pts: [number, number][], seg = 20) => cg('la' + key, () => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg))

/** Radius of a tapered limb (top r0 at y=0 to r1 at y=-len, with a muscle bulge) at height y. */
const limbR = (r0: number, r1: number, len: number, bulge: number) => (y: number) => {
  const f = clamp01(-y / len)
  return lerp(r0, r1, f) + bulge * Math.sin(PI * f)
}
/** Tapered capsule hanging from its pivot: joint spheres at y=0 and y=-len, so bending never gaps. */
function limb(r0: number, r1: number, len: number, bulge = 0, seg = 14) {
  return cg(`limb${r0}|${r1}|${len}|${bulge}|${seg}`, () => {
    const R = limbR(r0, r1, len, bulge)
    const pts: [number, number][] = []
    for (let i = 0; i <= 4; i++) {
      const t = -PI / 2 + (i / 4) * (PI / 2)
      pts.push([r1 * Math.cos(t), -len + r1 * Math.sin(t)])
    }
    for (let k = 5; k >= 1; k--) pts.push([R(-len * (k / 6)), -len * (k / 6)])
    for (let i = 0; i <= 4; i++) {
      const t = (i / 4) * (PI / 2)
      pts.push([r0 * Math.cos(t), r0 * Math.sin(t)])
    }
    return new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(Math.max(r, 1e-5), y)), seg)
  })
}

/**
 * Parametric grid surface. Winding is fixed up from `out` (an outward direction per point) and
 * normals are smoothed, including across a wrapped seam and at poles.
 */
function grid(cols: number, rows: number, pos: (u: number, v: number) => V3, opt: { uv?: (u: number, v: number) => [number, number]; wrap?: boolean; out: (p: V3) => V3 }) {
  const P: number[] = []
  const UV: number[] = []
  const I: number[] = []
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      const u = i / cols
      const v = j / rows
      P.push(...pos(u, v))
      UV.push(...(opt.uv ? opt.uv(u, v) : [u, 1 - v]))
    }
  const id = (i: number, j: number) => j * (cols + 1) + i
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) I.push(id(i, j), id(i, j + 1), id(i + 1, j), id(i + 1, j), id(i, j + 1), id(i + 1, j + 1))
  // orientation: flip if the summed face normals point inward
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  let score = 0
  for (let k = 0; k < I.length; k += 3) {
    a.fromArray(P, I[k] * 3)
    b.fromArray(P, I[k + 1] * 3)
    c.fromArray(P, I[k + 2] * 3)
    const n = b.clone().sub(a).cross(c.clone().sub(a))
    const ctr = a.add(b).add(c).multiplyScalar(1 / 3)
    const o = opt.out([ctr.x, ctr.y, ctr.z])
    score += n.x * o[0] + n.y * o[1] + n.z * o[2]
  }
  if (score < 0) for (let k = 0; k < I.length; k += 3) [I[k + 1], I[k + 2]] = [I[k + 2], I[k + 1]]
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2))
  g.setIndex(I)
  g.computeVertexNormals()
  const N = g.attributes.normal as THREE.BufferAttribute
  const t = new THREE.Vector3()
  if (opt.wrap)
    for (let j = 0; j <= rows; j++) {
      const i0 = id(0, j)
      const i1 = id(cols, j)
      t.set(N.getX(i0) + N.getX(i1), N.getY(i0) + N.getY(i1), N.getZ(i0) + N.getZ(i1)).normalize()
      N.setXYZ(i0, t.x, t.y, t.z)
      N.setXYZ(i1, t.x, t.y, t.z)
    }
  for (const j of [0, rows]) {
    a.fromArray(P, id(0, j) * 3)
    b.fromArray(P, id(cols >> 1, j) * 3)
    if (a.distanceTo(b) > 1e-6) continue // not a pole row
    t.set(0, 0, 0)
    for (let i = 0; i <= cols; i++) t.x += N.getX(id(i, j)), (t.y += N.getY(id(i, j))), (t.z += N.getZ(id(i, j)))
    t.normalize()
    for (let i = 0; i <= cols; i++) N.setXYZ(id(i, j), t.x, t.y, t.z)
  }
  return g
}

// ---- head: an ellipsoid with a narrower jaw; az = 0 faces +z, polar angle th = 0 at the crown
const H = { cy: RIG.headY, rx: 0.285, ry: 0.31, rz: 0.28 }
function headPt(az: number, th: number, k = 1): V3 {
  const sx = Math.sin(th) * Math.sin(az)
  const y = Math.cos(th)
  const sz = Math.sin(th) * Math.cos(az)
  const jaw = y < 0 ? 1 - 0.17 * Math.pow(-y, 1.5) : 1 - 0.03 * y * y
  const zf = y < 0 ? 1 - 0.08 * y * y : 1
  return [sx * H.rx * jaw * k, H.cy + y * H.ry * k, sz * H.rz * zf * k]
}
const headOut = (p: V3): V3 => [p[0], p[1] - H.cy, p[2]]
const headGeo = () =>
  cg('head', () =>
    grid(32, 22, (u, v) => headPt((u - 0.5) * 2 * PI, v * PI), {
      wrap: true,
      out: headOut,
      // angular face layout; outside ±FACE_A the clamped border is plain skin
      uv: (u, v) => [0.5 + ((u - 0.5) * 180) / FACE_A, 1 - (v * 180 - FACE_T0) / 120],
    }),
  )

/** Hairline as a polar angle (deg) blended front -> side -> back. */
const hairline = (front: number, side: number, back: number) => (az: number) => {
  const t = (1 - Math.cos(az)) / 2
  return front * (1 - t) * (1 - t) + side * 2 * t * (1 - t) + back * t * t
}
/** Hair shell over the scalp: `hl` gives the hairline (deg) per azimuth, `k` the offset from the scalp. */
function shell(key: string, hl: (az: number) => number, k: (yUnit: number, v: number) => number, cols = 40, rows = 12) {
  return cg('shell' + key, () =>
    grid(
      cols,
      rows,
      (u, v) => {
        const az = (u - 0.5) * 2 * PI
        const th = v * hl(az) * DEG
        return headPt(az, th, k(Math.cos(th), v))
      },
      { wrap: true, out: headOut },
    ),
  )
}
const tuck = (base: number, edge: number, from = 0.8) => (v: number) => lerp(base, edge, smooth(from, 1, v))

// ---- torso + pelvis profiles ([radius, y], bottom -> top), squashed in z by TZ
const TORSO: [number, number][] = [
  [0, 1.03], [0.27, 1.035], [0.282, 1.05], [0.276, 1.08], [0.262, 1.16], [0.278, 1.27], [0.3, 1.37],
  [0.318, 1.45], [0.305, 1.51], [0.255, 1.56], [0.17, 1.595], [0.09, 1.61], [0, 1.615],
]
const PELVIS: [number, number][] = [[0, 0.79], [0.17, 0.805], [0.24, 0.845], [0.272, 0.9], [0.28, 0.97], [0.276, 1.04], [0.26, 1.08], [0, 1.1]]
const BAND: [number, number][] = [[0.279, 0.98], [0.2875, 0.99], [0.2875, 1.035], [0.279, 1.045]]
function profileR(prof: [number, number][], y: number) {
  if (y <= prof[0][1]) return prof[0][0]
  for (let i = 1; i < prof.length; i++)
    if (y <= prof[i][1]) {
      const [r0, y0] = prof[i - 1]
      const [r1, y1] = prof[i]
      return lerp(r0, r1, (y - y0) / (y1 - y0))
    }
  return prof[prof.length - 1][0]
}
const torsoR = (y: number) => profileR(TORSO, y)
const torsoZ = (y: number) => torsoR(y) * TZ
const ringOut = (p: V3): V3 => [p[0], 0, p[2]]

/**
 * Cloth panel that hugs the torso: rows y0..y1, columns between the azimuths phi(t) returns
 * (t = 0 at y0, 1 at y1), raised `off` above the surface; edges roll down for a sewn-on look.
 */
function torsoPatch(key: string, y0: number, y1: number, phi: (t: number) => [number, number], off: number, roll: 'uv' | 'v' | 'none' = 'uv', cols = 8, rows = 8) {
  return cg('tp' + key, () =>
    grid(
      cols,
      rows,
      (u, v) => {
        const y = lerp(y1, y0, v)
        const [p0, p1] = phi((y - y0) / (y1 - y0))
        const ph = lerp(p0, p1, u)
        const e = roll === 'none' ? 1 : smooth(0, 0.14, roll === 'uv' ? Math.min(u, 1 - u, v, 1 - v) : Math.min(v, 1 - v))
        const r = torsoR(y) + off * (0.35 + 0.65 * e)
        return [r * Math.sin(ph), y, r * Math.cos(ph) * TZ]
      },
      { out: ringOut, wrap: roll === 'v' },
    ),
  )
}
/** Thin stripe along a limb's surface at azimuth phiC (limb-local, hanging from y=0). */
function limbPatch(r0: number, r1: number, len: number, bulge: number, phiC: number, half: number, off: number) {
  return cg(`lp${r0}|${r1}|${len}|${bulge}|${phiC}|${half}|${off}`, () => {
    const R = limbR(r0, r1, len, bulge)
    return grid(
      3,
      8,
      (u, v) => {
        const y = lerp(-0.01, -len + 0.01, v)
        const ph = phiC + (u - 0.5) * 2 * half
        const r = R(y) + off
        return [r * Math.sin(ph), y, r * Math.cos(ph)]
      },
      { out: ringOut },
    )
  })
}

// ---------------------------------------------------------------- part collection + baking
interface Part {
  geo: THREE.BufferGeometry
  mat: THREE.Material
  m: THREE.Matrix4
  flat: boolean
}
const _q = new THREE.Quaternion()
const _e = new THREE.Euler()
class Parts {
  list: Part[] = []
  constructor(public origin: V3 = [0, 0, 0]) {}
  /** p/r/s in rig space; `flat` pins UVs to the plain-skin border of the face texture. */
  add(geo: THREE.BufferGeometry, mat: THREE.Material, p: V3 = [0, 0, 0], r: V3 = [0, 0, 0], s: number | V3 = 1, flat = false) {
    const S = typeof s === 'number' ? [s, s, s] : s
    const m = new THREE.Matrix4().compose(new THREE.Vector3(p[0], p[1], p[2]), _q.setFromEuler(_e.set(r[0], r[1], r[2])), new THREE.Vector3(S[0], S[1], S[2]))
    return this.addM(geo, mat, m, flat)
  }
  addM(geo: THREE.BufferGeometry, mat: THREE.Material, m: THREE.Matrix4, flat = false) {
    const o = this.origin
    this.list.push({ geo, mat, m: new THREE.Matrix4().makeTranslation(-o[0], -o[1], -o[2]).multiply(m), flat })
    return this
  }
  rod(mat: THREE.Material, a: V3, b: V3, r: number) {
    const A = new THREE.Vector3(...a)
    const B = new THREE.Vector3(...b)
    const d = B.clone().sub(A)
    const len = d.length()
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())
    return this.addM(cyl(1, 1, 1, 8), mat, new THREE.Matrix4().compose(A.add(B).multiplyScalar(0.5), q, new THREE.Vector3(r, len, r)))
  }
}

interface Baked {
  geo: THREE.BufferGeometry
  mat: THREE.Material
}
/** Merge parts into one geometry per material (position/normal/uv, non-indexed). */
function bake(parts: Part[]): Baked[] {
  const by = new Map<THREE.Material, THREE.BufferGeometry[]>()
  for (const pt of parts) {
    const g = pt.geo.index ? pt.geo.toNonIndexed() : pt.geo.clone()
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k)
    if (!g.attributes.normal) g.computeVertexNormals()
    if (!g.attributes.uv || pt.flat) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2).fill(0.004), 2))
    g.applyMatrix4(pt.m)
    const list = by.get(pt.mat) ?? []
    list.push(g)
    by.set(pt.mat, list)
  }
  const out: Baked[] = []
  by.forEach((geos, mat) => {
    const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false)
    if (merged) {
      merged.computeBoundingSphere()
      out.push({ geo: merged, mat })
    }
    if (geos.length > 1) geos.forEach((g) => g.dispose())
  })
  return out
}
const bakedCache = new Map<string, Baked[]>()
/** Add the (cached) merged meshes for `key` to `parent`. */
function addBaked(parent: THREE.Object3D, key: string, build: () => Parts) {
  let b = bakedCache.get(key)
  if (!b) {
    b = bake(build().list)
    bakedCache.set(key, b)
  }
  for (const { geo, mat } of b) {
    const m = new THREE.Mesh(geo, mat)
    m.castShadow = true
    m.receiveShadow = true
    parent.add(m)
  }
}

// ---------------------------------------------------------------- outfits
type Mat = THREE.Material
interface Style {
  torso: Mat // torso + sleeves
  dark: Mat // ribbing, hood, cuffs, hem bands
  bottom: Mat
  band: Mat | null // waistband / belt
  cuff: Mat
  stripe: Mat | null
  shortSleeve: boolean
  shorts: boolean
  jeansCuff: boolean
  laces: boolean
  shoe: Mat
  sole: Mat
}
function styleOf(o: Outfit): Style {
  const T = o.top
  const B = o.bottom
  const base: Style = {
    torso: fabric(T, { rough: 0.85 }),
    dark: fabric(shade(T, 0.82), { rough: 0.85 }),
    bottom: fabric(B, { rough: 0.88 }),
    band: fabric(shade(B, 0.72), { rough: 0.85 }),
    cuff: fabric(shade(T, 0.82), { rough: 0.85 }),
    stripe: null,
    shortSleeve: false,
    shorts: false,
    jeansCuff: false,
    laces: true,
    shoe: fabric('#f4f4f0', { rough: 0.6 }),
    sole: fabric('#c49a6c', { rough: 0.85 }),
  }
  switch (o.id) {
    case 'tee':
      return { ...base, shortSleeve: true, jeansCuff: true, bottom: fabric(B, { rough: 0.92 }), band: leather('#5a3a22', 0.45) }
    case 'hoodie': {
      const knit = { rough: 0.92, sheen: 0.35 }
      const dark = fabric(shade(T, 0.82), knit)
      return { ...base, torso: fabric(T, knit), dark, cuff: dark, bottom: fabric(B, { rough: 0.85 }), shoe: fabric('#ece6d8', { rough: 0.65 }), sole: fabric('#ffffff', { rough: 0.8 }) }
    }
    case 'track': {
      const poly = { rough: 0.5, sheen: 0.3 }
      const dark = fabric(shade(T, 0.78), poly)
      return { ...base, torso: fabric(T, poly), bottom: fabric(B, poly), dark, cuff: dark, band: dark, stripe: fabric('#ffffff', { rough: 0.5 }), shoe: fabric('#ffffff', { rough: 0.55 }), sole: fabric('#1d1b3a', { rough: 0.8 }) }
    }
    case 'floral':
      return { ...base, torso: fabric(T, { rough: 0.8, map: floralTex(T) }), shortSleeve: true, shorts: true, bottom: fabric(B, { rough: 0.85 }), laces: false, shoe: leather('#8b5a33', 0.45), sole: fabric('#f3e2c0', { rough: 0.85 }) }
    case 'suit':
      return { ...base, torso: fabric(T, { rough: 0.72 }), bottom: fabric(B, { rough: 0.72 }), band: leather('#151518', 0.35), cuff: fabric('#ffffff', { rough: 0.7 }), laces: false, shoe: leather('#1a1a20', 0.3), sole: leather('#3a2414', 0.6) }
    case 'gold': {
      const dark = fabric('#14141F', { rough: 0.85 })
      return { ...base, torso: fabric(T, { rough: 0.38, metal: 0.3, sheen: 0.4 }), dark, cuff: dark, band: dark, bottom: fabric(B, { rough: 0.8 }), shoe: fabric('#ffffff', { rough: 0.55 }), sole: fabric(T, { rough: 0.45 }) }
    }
    case 'wetsuit': {
      const neo = fabric(B, { rough: 0.5, coat: 0.3 })
      return { ...base, torso: fabric(T, { rough: 0.48, coat: 0.3 }), dark: neo, cuff: neo, bottom: neo, band: null, laces: false, shoe: fabric('#22222c', { rough: 0.6, coat: 0.2 }), sole: fabric(T, { rough: 0.7 }) }
    }
  }
  return base
}

function pelvisParts(o: Outfit, st: Style) {
  const P = new Parts()
  P.add(lathe('pelvis', PELVIS, 22), st.bottom, [0, 0, 0], [0, 0, 0], [1, 1, TZ])
  if (st.band) {
    P.add(lathe('band', BAND, 22), st.band, [0, 0, 0], [0, 0, 0], [1, 1, TZ])
    if (o.id === 'tee' || o.id === 'suit') P.add(rbox(0.05, 0.036, 0.012, 0.004), metal('#cfcfd6', 0.8, 0.3), [0, 1.012, 0.2875 * TZ + 0.004])
  }
  return P
}

function chestParts(look: Look, o: Outfit, st: Style) {
  const P = new Parts([0, RIG.waistY, 0])
  const skin = skinMat(look)
  P.add(lathe('torso', TORSO, 24), st.torso, [0, 0, 0], [0, 0, 0], [1, 1, TZ])
  P.add(cyl(0.085, 0.09, 0.2, 14, true), skin, [0, 1.63, 0], [0, 0, 0], 1, true)
  P.add(headGeo(), skin)
  for (const sd of [-1, 1]) P.add(sph(12, 9), skin, [sd * 0.292, 1.9, -0.015], [0, sd * 0.35, 0], [0.035, 0.07, 0.052], true)
  P.add(sph(12, 9), skin, [0, 1.875, 0.272], [-0.25, 0, 0], [0.036, 0.046, 0.034], true)
  outfitDetails(P, o, st, skin)
  hairParts(P, look)
  if (look.hat !== 'none') hatParts(P, look.hat)
  if (look.face === 'shades') glasses(P)
  return P
}

function hemBand(P: Parts, m: Mat) {
  P.add(torsoPatch('hem', 1.036, 1.088, () => [-PI, PI], 0.007, 'v', 24, 3), m)
}

function outfitDetails(P: Parts, o: Outfit, st: Style, skin: Mat) {
  const white = fabric('#ffffff', { rough: 0.75 })
  switch (o.id) {
    case 'tee':
      P.add(tor(0.112, 0.022, 8, 28), st.dark, [0, 1.6, 0], [PI / 2, 0, 0], [1, 1, 0.85])
      break
    case 'hoodie': {
      // hood folded behind the neck, drawstrings, kangaroo pocket, ribbed hem
      P.add(tor(0.155, 0.06, 8, 16, PI), st.dark, [0, 1.6, -0.02], [-PI / 2, 0, 0], [1, 0.8, 1])
      for (const sd of [-1, 1]) P.add(sph(10, 8), st.dark, [sd * 0.155, 1.6, -0.02], [0, 0, 0], 0.06)
      P.add(sph(14, 10), st.dark, [0, 1.6, -0.17], [0, 0, 0], [0.19, 0.12, 0.09])
      for (const sd of [-1, 1]) {
        P.rod(white, [sd * 0.055, 1.6, 0.1], [sd * 0.058, 1.54, 0.205], 0.011)
        P.rod(white, [sd * 0.058, 1.54, 0.205], [sd * 0.062, 1.41, 0.232], 0.011)
        P.add(sph(8, 6), white, [sd * 0.062, 1.405, 0.233], [0, 0, 0], 0.016)
      }
      P.add(torsoPatch('pocket', 1.13, 1.29, () => [-0.62, 0.62], 0.012), st.dark)
      hemBand(P, st.dark)
      break
    }
    case 'track':
      P.add(cyl(0.108, 0.122, 0.08, 20), st.torso, [0, 1.615, 0])
      P.add(torsoPatch('zip', 1.07, 1.585, () => [-0.014, 0.014], 0.006, 'none', 2, 8), st.stripe!)
      P.add(rbox(0.018, 0.075, 0.01, 0.004), st.stripe!, [0, 1.615, 0.118])
      for (const sd of [-1, 1]) P.add(torsoPatch('side' + sd, 1.07, 1.47, () => [sd * PI / 2 - 0.05, sd * PI / 2 + 0.05], 0.006, 'uv', 3, 8), st.stripe!)
      hemBand(P, st.dark)
      break
    case 'floral': {
      const V = (t: number) => 0.03 + 0.32 * Math.pow(t, 1.3)
      P.add(torsoPatch('fV', 1.4, 1.6, (t) => [-V(t), V(t)], 0.003, 'none', 8, 6), skin, [0, 0, 0], [0, 0, 0], 1, true)
      const collar = fabric(shade(o.top, 0.95), { rough: 0.8 }) // plain camp collar (the print smears on thin panels)
      for (const sd of [-1, 1]) P.add(torsoPatch('fcol' + sd, 1.43, 1.605, (t) => [sd * V(t), sd * (V(t) + 0.24)], 0.014), collar)
      for (const y of [1.36, 1.25, 1.14]) P.add(sph(8, 6), white, [0, y, torsoZ(y) + 0.008], [0, 0, 0], 0.013)
      break
    }
    case 'suit': {
      const V = (t: number) => 0.035 + 0.4 * Math.pow(t, 1.6)
      P.add(torsoPatch('sV', 1.26, 1.605, (t) => [-V(t), V(t)], 0.005, 'none', 8, 8), white)
      const lapel = fabric(shade(o.top, 1.5), { rough: 0.6 })
      for (const sd of [-1, 1]) P.add(torsoPatch('lap' + sd, 1.22, 1.6, (t) => [sd * V(t), sd * (V(t) + 0.2)], 0.013), lapel)
      const silk = fabric('#e2483d', { rough: 0.4, sheen: 0.5 })
      const tieW = (t: number) => (t < 0.12 ? lerp(0.004, 0.055, t / 0.12) : lerp(0.055, 0.035, (t - 0.12) / 0.88))
      P.add(torsoPatch('tie', 1.2, 1.55, (t) => [-tieW(t), tieW(t)], 0.011, 'uv', 4, 10), silk)
      P.add(rbox(0.05, 0.045, 0.03, 0.012), silk, [0, 1.565, torsoZ(1.565) + 0.01])
      P.add(sph(8, 6), fabric('#101018', { rough: 0.4 }), [0, 1.17, torsoZ(1.17) + 0.006], [0, 0, 0], 0.016)
      const r = torsoR(1.42) + 0.012
      P.add(rbox(0.06, 0.025, 0.012, 0.004), white, [r * Math.sin(-0.55), 1.42, r * Math.cos(-0.55) * TZ], [0, -0.4, 0])
      break
    }
    case 'gold': {
      P.add(cyl(0.11, 0.125, 0.065, 20), st.dark, [0, 1.61, 0])
      hemBand(P, st.dark)
      P.add(torsoPatch('gzip', 1.07, 1.58, () => [-0.012, 0.012], 0.006, 'none', 2, 8), st.dark)
      P.add(rbox(0.022, 0.045, 0.01, 0.004), metal('#d8d8e0', 0.7, 0.3), [0, 1.46, torsoZ(1.46) + 0.014])
      const chain = cg('chain', () => {
        const half: V3[] = [[0, 1.632, -0.14], [0.11, 1.622, -0.095], [0.152, 1.598, 0.03], [0.11, 1.535, 0.185], [0, 1.475, 0.222]]
        const pts = [...half, ...half.slice(1, -1).reverse().map(([x, y, z]) => [-x, y, z] as V3)].map((p) => new THREE.Vector3(...p))
        return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 64, 0.009, 6, true)
      })
      P.add(chain, metal('#f2c230', 0.75, 0.25))
      break
    }
    case 'wetsuit': {
      P.add(cyl(0.098, 0.112, 0.06, 18), st.dark, [0, 1.61, 0])
      for (const sd of [-1, 1]) P.add(torsoPatch('panel' + sd, 1.07, 1.44, () => [sd * (PI / 2 - 0.42), sd * (PI / 2 + 0.42)], 0.005, 'uv', 6, 8), st.dark)
      P.add(torsoPatch('seam', 1.395, 1.41, () => [-1.3, 1.3], 0.0055, 'none', 16, 1), st.dark)
      P.add(torsoPatch('bzip', 1.08, 1.585, () => [PI - 0.022, PI + 0.022], 0.006, 'none', 2, 8), st.dark)
      const cord: V3[] = [[0, 1.6, -0.12], [0, 1.56, -0.2], [0, 1.47, -0.235], [0, 1.0, -0.235]]
      for (let i = 0; i < cord.length - 1; i++) P.rod(st.dark, cord[i], cord[i + 1], 0.008)
      for (const p of cord.slice(1, -1)) P.add(sph(6, 4), st.dark, p, [0, 0, 0], 0.008)
      P.add(rbox(0.03, 0.05, 0.012, 0.005), st.dark, [0, 0.98, -0.236])
      break
    }
  }
}

// ---------------------------------------------------------------- hair
function hairParts(P: Parts, look: Look) {
  const hatOn = look.hat !== 'none'
  const m = hairMat(look.hairColor)
  switch (look.hair) {
    case 'short': {
      // side-swept fringe with separated locks, volume on top
      const fringe = (az: number) => {
        const fw = Math.max(0, Math.cos(az)) ** 2
        return fw * (5 + 5 * Math.cos(az * 9 + 0.6) + 4 * Math.sin(az))
      }
      const hl0 = hairline(54, 86, 110)
      const e = tuck(0, 1, 0.78)
      P.add(shell('short', (az) => hl0(az) + fringe(az), (y, v) => lerp(1.075 + 0.06 * Math.max(0, y) ** 2, 1.02, e(v))), m)
      break
    }
    case 'buzz': {
      const e = tuck(0, 1, 0.85)
      P.add(shell('buzz', hairline(50, 84, 106), (_y, v) => lerp(1.022, 1.008, e(v)), 36, 10), hairMat(mix(look.hairColor, look.skin, 0.35), 0.95, 0))
      break
    }
    case 'long': {
      const e = tuck(0, 1, 0.8)
      const hl0 = hairline(50, 98, 114)
      P.add(shell('long', (az) => hl0(az) - 3 * Math.sin(az) * Math.max(0, Math.cos(az)) ** 2, (y, v) => lerp(1.08 + 0.04 * Math.max(0, y) ** 2, 1.03, e(v))), m)
      P.add(curtainGeo(), m)
      break
    }
    case 'curly': {
      const hl = hairline(52, 86, 106)
      const e = tuck(0, 1, 0.8)
      P.add(shell('curly', hl, (_y, v) => lerp(1.05, 1.02, e(v)), 36, 10), m)
      const r = rng(7)
      const curl = sph(8, 6)
      for (let th = 6; th < 112; th += 12.5) {
        const n = Math.max(1, Math.round(21 * Math.sin(th * DEG)))
        const off = r() * PI * 2
        for (let i = 0; i < n; i++) {
          const az = off + (i / n) * PI * 2
          const size = 0.066 + r() * 0.022
          const rx = r() * 3
          const ry = r() * 3
          if (th > hl(az) - 3) continue
          const p = headPt(az, th * DEG, 1.09)
          if (hatOn && p[1] > 2.0) continue
          P.add(curl, m, p, [rx, ry, 0], size)
        }
      }
      break
    }
    case 'bun': {
      const e = tuck(0, 1, 0.85)
      P.add(shell('bun', hairline(46, 82, 106), (y, v) => lerp(1.035 + 0.01 * y * y, 1.012, e(v)), 36, 10), m)
      // top knot, or a low bun at the nape when a hat is on
      if (hatOn) {
        P.add(sph(16, 12), m, [0, 1.79, -0.3], [0, 0, 0], 0.11)
        P.add(tor(0.07, 0.02, 6, 16), m, [0, 1.835, -0.205], [2.72, 0, 0])
      } else {
        P.add(sph(16, 12), m, [0, 2.26, -0.19], [0, 0, 0], 0.13)
        P.add(tor(0.085, 0.022, 6, 16), m, [0, 2.173, -0.14], [-2.09, 0, 0])
      }
      break
    }
  }
}

/** Long hair falling down the back past the shoulders, shorter towards the face, wavy hem. */
function curtainGeo() {
  return cg('curtain', () => {
    const W = 118 * DEG
    const headR = (r: number, y: number) => r * Math.sqrt(Math.max(0, 1 - ((y - H.cy) / H.ry) ** 2))
    return grid(
      28,
      10,
      (u, v) => {
        const az = PI + (u - 0.5) * 2 * W
        const d = Math.abs(az - PI) / DEG // degrees away from the back
        const yTop = lerp(1.95, 2.06, smooth(60, 118, d))
        const yBot = 1.3 + 0.34 * smooth(40, 95, d) + 0.02 * Math.sin(az * 9)
        const y = lerp(yTop, yBot, v)
        const rx = y > H.cy ? headR(H.rx, y) * 1.06 : lerp(H.rx * 1.06, 0.285, smooth(1.75, 1.3, y))
        const rz = y > H.cy ? headR(H.rz, y) * 1.06 : lerp(H.rz * 1.06, 0.235, smooth(1.85, 1.45, y))
        return [rx * Math.sin(az), y, rz * Math.cos(az)]
      },
      { out: ringOut },
    )
  })
}

// ---------------------------------------------------------------- glasses + hats
function glasses(P: Parts) {
  const lens = lensMat()
  const frame = metal('#d0d0d8', 1, 0.28) // full metal: needs the scene environment to shine
  for (const sd of [-1, 1]) {
    const p: V3 = [sd * 0.098, 1.935, 0.29]
    P.add(sph(16, 12), lens, p, [0, sd * 0.33, 0], [0.074, 0.056, 0.022])
    P.add(tor(0.075, 0.0085, 6, 24), frame, [p[0], p[1], p[2] + 0.002], [0, sd * 0.33, 0], [1, 0.76, 1])
    P.rod(frame, [sd * 0.168, 1.945, 0.266], [sd * 0.27, 1.945, 0.2], 0.008)
    P.rod(frame, [sd * 0.27, 1.945, 0.2], [sd * 0.3, 1.94, 0.0], 0.008)
  }
  P.rod(frame, [-0.035, 1.95, 0.298], [0.035, 1.95, 0.298], 0.008)
}

const brimGeo = () =>
  cg('cowboyBrim', () => {
    // lathe faces lie to the right of travel: underside runs outward, then the top runs back inward
    const pts: [number, number][] = [[0.28, 2.035], [0.4, 2.04], [0.5, 2.06], [0.57, 2.115], [0.575, 2.123], [0.57, 2.13], [0.5, 2.075], [0.4, 2.055], [0.28, 2.05]]
    const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 28)
    const p = g.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i)
      const z = p.getZ(i)
      p.setY(i, p.getY(i) + 0.08 * (x / 0.575) ** 2 - 0.025 * (z / 0.575) ** 2) // sides curl up, front dips
    }
    g.computeVertexNormals()
    return g
  })

function hatParts(P: Parts, id: HatId) {
  switch (id) {
    case 'cap': {
      const m = fabric('#ff6b57', { rough: 0.8 })
      P.add(hemi(), m, [0, 2.05, -0.01], [-0.08, 0, 0], [0.3, 0.245, 0.31])
      P.add(cg('halfDisc', () => new THREE.CylinderGeometry(1, 1, 1, 18, 1, false, -PI / 2, PI)), m, [0, 2.065, 0.2], [0.12, 0, 0], [0.25, 0.022, 0.22])
      P.add(sph(8, 6), m, [0, 2.292, -0.02], [0, 0, 0], 0.028)
      break
    }
    case 'beanie':
      P.add(hemi(), fabric('#7b61ff', { rough: 0.95, sheen: 0.3 }), [0, 2.02, 0], [0, 0, 0], [0.305, 0.28, 0.31])
      P.add(cyl(0.31, 0.31, 0.1, 24), fabric('#5a44d6', { rough: 0.95, sheen: 0.3 }), [0, 2.05, 0], [0, 0, 0], [1, 1, 1.01])
      P.add(sph(12, 9), fabric('#ffffff', { rough: 1, sheen: 0.6 }), [0, 2.36, 0], [0, 0, 0], 0.085)
      break
    case 'bucket': {
      const m = fabric('#f3d9a4', { rough: 0.9 })
      P.add(cyl(0.25, 0.295, 0.2, 24), m, [0, 2.14, 0])
      P.add(hemi(), m, [0, 2.238, 0], [0, 0, 0], [0.25, 0.05, 0.25])
      P.add(cyl(0.295, 0.45, 0.05, 28), m, [0, 2.02, 0])
      break
    }
    case 'cowboy': {
      const felt = fabric('#9b5e2e', { rough: 0.85 })
      const crown: [number, number][] = [[0.27, 2.04], [0.265, 2.12], [0.25, 2.24], [0.21, 2.3], [0.1, 2.285], [0.05, 2.27], [0, 2.27]]
      P.add(lathe('cowboyCrown', crown, 24), felt, [0, 0, 0], [0, 0, 0], [1, 1, 0.9])
      P.add(brimGeo(), felt, [0, 0, 0], [0, 0, 0], [1, 1, 0.88])
      P.add(cyl(0.268, 0.27, 0.05, 24), fabric('#3a2414', { rough: 0.6 }), [0, 2.075, 0], [0, 0, 0], [1, 1, 0.9])
      break
    }
    case 'crown': {
      const gold = metal('#f2c230', 0.45, 0.3) // partly metallic so it still reads in env-less portraits
      P.add(cyl(0.272, 0.282, 0.1, 24, true), cachedMat('crownBand', () => new THREE.MeshStandardMaterial({ color: '#f2c230', metalness: 0.45, roughness: 0.3, side: THREE.DoubleSide })), [0, 2.1, 0])
      for (const y of [2.05, 2.15]) P.add(tor(0.278, 0.012, 6, 32), gold, [0, y, 0], [PI / 2, 0, 0])
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * PI * 2
        P.add(cone(0.04, 0.13), gold, [Math.sin(a) * 0.272, 2.215, Math.cos(a) * 0.272])
        P.add(sph(8, 6), gold, [Math.sin(a) * 0.272, 2.285, Math.cos(a) * 0.272], [0, 0, 0], 0.022)
      }
      P.add(sph(10, 8), gemMat(0xe2483d), [0, 2.1, 0.285], [0, 0, 0], [0.032, 0.032, 0.016])
      for (const sd of [-1, 1]) P.add(sph(10, 8), gemMat(0x3e7bfa), [sd * 0.2, 2.1, 0.205], [0, sd * 0.78, 0], [0.024, 0.024, 0.012])
      break
    }
  }
}

// ---------------------------------------------------------------- limbs
function buildArm(look: Look, st: Style, side: number, key: string) {
  const skin = skinMat(look)
  const pivot = new THREE.Group()
  pivot.position.set(side * RIG.shoulderX, RIG.shoulderY, 0)
  const splay = new THREE.Group()
  splay.rotation.z = side * 0.07
  pivot.add(splay)
  pivot.userData.splay = splay
  pivot.userData.side = side
  const outer = side * (PI / 2)
  addBaked(splay, key + '|upper' + side, () => {
    const P = new Parts()
    P.add(sph(16, 12), st.torso, [0, 0, 0], [0, 0, 0], 0.118)
    if (st.shortSleeve) {
      P.add(limb(0.088, 0.078, RIG.upperArm, 0.006), skin, [0, 0, 0], [0, 0, 0], 1, true)
      P.add(cyl(0.112, 0.106, 0.16, 16), st.torso, [0, -0.08, 0])
    } else P.add(limb(0.098, 0.084, RIG.upperArm, 0.008), st.torso)
    if (st.stripe) P.add(limbPatch(0.098, 0.084, RIG.upperArm, 0.008, outer, 0.16, 0.004), st.stripe)
    return P
  })
  const elbow = new THREE.Group()
  elbow.position.set(0, -RIG.upperArm, 0)
  elbow.rotation.x = -ELBOW_REST
  splay.add(elbow)
  addBaked(elbow, key + '|fore' + side, () => {
    const P = new Parts()
    const F = RIG.forearm
    if (st.shortSleeve) P.add(limb(0.078, 0.062, F, 0.008), skin, [0, 0, 0], [0, 0, 0], 1, true)
    else {
      P.add(limb(0.084, 0.07, F, 0.006), st.torso)
      P.add(cyl(0.077, 0.074, 0.05, 16), st.cuff, [0, -F + 0.02, 0])
      if (st.stripe) P.add(limbPatch(0.084, 0.07, F - 0.04, 0.006, outer, 0.18, 0.004), st.stripe)
    }
    P.add(rbox(0.072, 0.13, 0.112, 0.034), skin, [0, -F - 0.066, 0.006], [0, 0, 0], 1, true)
    P.add(limb(0.026, 0.022, 0.05), skin, [-side * 0.018, -F - 0.015, 0.05], [-0.5, 0, side * 0.25], 1, true)
    return P
  })
  return { pivot, elbow }
}

function buildLeg(look: Look, st: Style, side: number, key: string) {
  const skin = skinMat(look)
  const pivot = new THREE.Group()
  pivot.position.set(side * RIG.hipX, RIG.hipY, 0)
  const outer = side * (PI / 2)
  addBaked(pivot, key + '|thigh' + side, () => {
    const P = new Parts()
    if (st.shorts) {
      P.add(limb(0.125, 0.1, RIG.thigh, 0.01), skin, [0, 0, 0], [0, 0, 0], 1, true)
      P.add(cyl(0.142, 0.15, 0.3, 18), st.bottom, [0, -0.13, 0])
    } else P.add(limb(0.135, 0.105, RIG.thigh, 0.012), st.bottom)
    if (st.stripe) P.add(limbPatch(0.135, 0.105, RIG.thigh, 0.012, outer, 0.13, 0.004), st.stripe)
    return P
  })
  const knee = new THREE.Group()
  knee.position.set(0, -RIG.thigh, 0)
  pivot.add(knee)
  addBaked(knee, key + '|shin' + side, () => {
    const P = new Parts()
    const L = RIG.shin
    if (st.shorts) P.add(limb(0.103, 0.072, L, 0.014), skin, [0, 0, 0], [0, 0, 0], 1, true)
    else P.add(limb(0.107, 0.08, L, 0.01), st.bottom)
    if (st.stripe) P.add(limbPatch(0.107, 0.08, L - 0.04, 0.01, outer, 0.16, 0.004), st.stripe)
    if (st.jeansCuff) P.add(tor(0.084, 0.016, 6, 18), st.band ?? st.bottom, [0, -0.31, 0], [PI / 2, 0, 0])
    // shoe: soft upper on a contrasting sole (soles touch y = 0 at rest)
    const footY = -RIG.hipY + RIG.thigh // knee-local ground height (-0.50)
    P.add(rbox(0.165, 0.12, 0.29, 0.05), st.shoe, [0, footY + 0.095, 0.045])
    P.add(rbox(0.178, 0.045, 0.305, 0.018), st.sole, [0, footY + 0.0225, 0.045])
    if (st.laces) P.add(rbox(0.085, 0.024, 0.11, 0.01), st.sole, [0, footY + 0.152, 0.085], [0.28, 0, 0])
    return P
  })
  return { pivot, knee }
}

// ---------------------------------------------------------------- public API
export interface CharacterRig extends THREE.Group {
  userData: {
    legL: THREE.Object3D
    legR: THREE.Object3D
    armL: THREE.Object3D
    armR: THREE.Object3D
    walk: number
    // optional so collapsed rigs (props.ts pedestrian()) still type-check; character() always sets them
    kneeL?: THREE.Object3D
    kneeR?: THREE.Object3D
    elbowL?: THREE.Object3D
    elbowR?: THREE.Object3D
    seated?: boolean
    amp?: number // 0..1 walk blend
    body?: THREE.Object3D
    chest?: THREE.Object3D
  }
}

export function buildCharacter(look: Look): CharacterRig {
  const o = OUTFITS.find((x) => x.id === look.outfit) ?? OUTFITS[0]
  const st = styleOf(o)
  const key = [look.skin, look.hair, look.hairColor, look.face, o.id, look.hat].join('|')
  const g = new THREE.Group() as CharacterRig
  const body = new THREE.Group()
  addBaked(body, 'pelvis|' + o.id, () => pelvisParts(o, st))
  const chest = new THREE.Group()
  chest.position.set(0, RIG.waistY, 0)
  addBaked(chest, key + '|chest', () => chestParts(look, o, st))
  body.add(chest)
  const legL = buildLeg(look, st, -1, key)
  const legR = buildLeg(look, st, 1, key)
  const armL = buildArm(look, st, -1, key)
  const armR = buildArm(look, st, 1, key)
  g.add(body, legL.pivot, legR.pivot, armL.pivot, armR.pivot)
  for (const ch of g.children) ch.userData.rest = ch.position.clone()
  g.userData = {
    legL: legL.pivot,
    legR: legR.pivot,
    armL: armL.pivot,
    armR: armR.pivot,
    walk: 0,
    kneeL: legL.knee,
    kneeR: legR.knee,
    elbowL: armL.elbow,
    elbowR: armR.elbow,
    seated: false,
    amp: 0,
    body,
    chest,
  }
  return g
}

export function buildHatOnly(id: HatId) {
  const g = new THREE.Group()
  addBaked(g, 'hatOnly|' + id, () => {
    const P = new Parts()
    hatParts(P, id)
    return P
  })
  g.position.y = -2.1 // portrait.ts frames hats around y≈0.25 assuming the head top at ~2.24
  return g
}

const _v = new THREE.Vector3()
const _w = new THREE.Vector3()
const restOf = (o: THREE.Object3D): THREE.Vector3 => (o.userData.rest ??= o.position.clone())

/** Bob every root child by dy and keep the shoulders attached to a rotated chest. */
function applyPose(c: CharacterRig, dy: number) {
  for (const ch of c.children) {
    ch.position.copy(restOf(ch))
    ch.position.y += dy
  }
  const { chest, body, armL, armR } = c.userData
  if (!chest || !body) return
  _w.copy(chest.position).add(body.position) // waist pivot in rig space
  for (const arm of [armL, armR]) {
    const r = restOf(arm)
    _v.set(r.x, r.y + dy, r.z).sub(_w).applyEuler(chest.rotation).add(_w)
    arm.position.copy(_v)
  }
}

/**
 * Walk cycle: hips swing, knees fold on the forward swing, arms counter-swing with elbow bend,
 * the body dips at double support and the chest twists/rolls a little. Eases to rest when
 * `moving` is false, even if callers pass dt≈0 (they scale dt by speed).
 */
export function walkCycle(c: CharacterRig, moving: boolean, dt: number) {
  const u = c.userData
  if (u.seated) return
  const step = Math.min(Math.max(dt, 1 / 60), 0.1)
  const a0 = u.amp ?? 0
  let a = moving ? a0 + (1 - a0) * (1 - Math.exp(-step * 7)) : a0 * Math.exp(-step * 10)
  if (!moving && a < 1e-3) a = 0
  u.amp = a
  if (moving) u.walk += dt * 9.5
  const s = Math.sin(u.walk)
  const co = Math.cos(u.walk)
  const hip = 0.55 * a * s
  u.legL.rotation.x = hip
  u.legR.rotation.x = -hip
  if (u.kneeL) u.kneeL.rotation.x = a * (0.06 + 0.9 * Math.max(0, -co) ** 1.5)
  if (u.kneeR) u.kneeR.rotation.x = a * (0.06 + 0.9 * Math.max(0, co) ** 1.5)
  const arm = 0.5 * a * s
  u.armL.rotation.x = -arm
  u.armR.rotation.x = arm
  if (u.elbowL) u.elbowL.rotation.x = -(ELBOW_REST + 0.4 * a * Math.max(0, s))
  if (u.elbowR) u.elbowR.rotation.x = -(ELBOW_REST + 0.4 * a * Math.max(0, -s))
  if (u.chest) u.chest.rotation.set(0.05 * a, 0.08 * a * s, 0.025 * a * s)
  // planted leg is straight, so the hips drop as the stride opens (partial, so tilted toes/heels
  // of the rigid feet don't sink below the ground)
  applyPose(c, -(RIG.hipY - 0.02) * (1 - Math.cos(hip)) * 0.4)
}

/**
 * Driving pose. Only joints rotate; nothing is translated, so with the rig origin at O:
 *   hip pivots      (O.x ± 0.14, O.y + 0.92, O.z)    (same as standing)
 *   seat contact    O.y + 0.77 (pelvis underside 0.79, thighs 0.76)  ->  place O.y = seatTopY - 0.77
 *   knees           (O.x ± 0.14, O.y + 0.87, O.z + 0.42)
 *   feet            lowest point O.y + 0.36, toes up to O.z + 0.66
 *   hands (wheel)   ≈ (O.x ± 0.24, O.y + 1.25, O.z + 0.56); arms span y 1.2..1.4
 *   whole body      y 0.36..2.28, z -0.39..0.66 (head leans back slightly)
 * i.e. put O directly under the hip point at seat height - 0.77; steering wheel rim ~0.55 ahead of O.
 */
export function seatPose(c: CharacterRig, seated: boolean) {
  const u = c.userData
  u.seated = seated
  u.amp = 0
  u.legL.rotation.set(seated ? -1.45 : 0, 0, 0)
  u.legR.rotation.set(seated ? -1.45 : 0, 0, 0)
  if (u.kneeL) u.kneeL.rotation.x = seated ? 1.35 : 0
  if (u.kneeR) u.kneeR.rotation.x = seated ? 1.35 : 0
  for (const arm of [u.armL, u.armR]) {
    arm.rotation.set(seated ? -1.0 : 0, 0, 0)
    const sp = arm.userData.splay as THREE.Object3D | undefined
    if (sp) sp.rotation.z = (seated ? -0.3 : 0.07) * (arm.userData.side as number)
  }
  if (u.elbowL) u.elbowL.rotation.x = seated ? -0.6 : -ELBOW_REST
  if (u.elbowR) u.elbowR.rotation.x = seated ? -0.6 : -ELBOW_REST
  if (u.chest) u.chest.rotation.set(seated ? -0.1 : 0, 0, 0)
  applyPose(c, 0)
}
