// The city's building kit: smooth, mip-mapped canvas textures (facades with real window grids,
// asphalt, pavers, grass, plaza stone), PBR materials authored directly as MeshStandardMaterial
// (so hdify leaves them alone and night lighting can drive them), and instanced props
// (palms, round trees, rocks, street lamps with glow decals). See docs/STYLE-GUIDE.md.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Facade } from './props'
import { rng } from './kit'

// ---------- night registry: every material that glows after dark ----------
const night: { m: THREE.MeshStandardMaterial; day: number; night: number }[] = []
const nightOpacity: { m: THREE.Material; max: number }[] = []
/** Register a material whose emissiveIntensity goes from `day` to `nightK` as night falls. */
export function glowsAtNight<T extends THREE.MeshStandardMaterial>(m: T, nightK: number, day = 0): T {
  if (!night.some((e) => e.m === m)) night.push({ m, day, night: nightK })
  m.emissiveIntensity = day
  return m
}
/** 0 = noon, 1 = full night. */
export function applyNight(n: number) {
  for (const e of night) e.m.emissiveIntensity = e.day + (e.night - e.day) * n
  for (const e of nightOpacity) {
    e.m.opacity = e.max * n
    e.m.visible = n > 0.02
  }
}

// ---------- canvas textures ----------
let aniso = 8
export function setAnisotropy(a: number) {
  aniso = a
}
function canvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return { c, x: c.getContext('2d')! }
}
function tex(c: HTMLCanvasElement, colour = true, repeat = true) {
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.magFilter = THREE.LinearFilter
  t.generateMipmaps = true
  t.anisotropy = aniso
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}
const shade = (hex: string, l: number) => '#' + new THREE.Color(hex).offsetHSL(0, 0, l).getHexString()
function speckle(x: CanvasRenderingContext2D, w: number, h: number, n: number, r: () => number, cols: string[], size = 2) {
  for (let i = 0; i < n; i++) {
    x.fillStyle = cols[Math.floor(r() * cols.length)]
    x.fillRect(r() * w, r() * h, size * (0.5 + r()), size * (0.5 + r()))
  }
}

// ---------- ground materials ----------
const groundCache = new Map<string, { mat: THREE.MeshStandardMaterial; tile: number }>()
export type Ground = 'asphalt' | 'lot' | 'paver' | 'plaza' | 'grass' | 'promenade' | 'deck'
export function ground(kind: Ground) {
  let g = groundCache.get(kind)
  if (g) return g
  const r = rng(kind.length * 31 + 7)
  const S = 256
  const { c, x } = canvas(S, S)
  let tile = 4
  let rough = 0.9
  if (kind === 'asphalt' || kind === 'lot') {
    x.fillStyle = kind === 'lot' ? '#5d5f68' : '#4f525c'
    x.fillRect(0, 0, S, S)
    speckle(x, S, S, 2600, r, ['#5b5e68', '#464851', '#62656e', '#3f4149'], 1.6)
    x.globalAlpha = 0.18
    for (let i = 0; i < 6; i++) {
      x.fillStyle = r() < 0.5 ? '#3a3c44' : '#666a73'
      x.beginPath()
      x.ellipse(r() * S, r() * S, 20 + r() * 40, 10 + r() * 30, r() * 3, 0, Math.PI * 2)
      x.fill()
    }
    x.globalAlpha = 1
    tile = 8
    rough = 0.85
  } else if (kind === 'paver' || kind === 'promenade') {
    const base = kind === 'paver' ? '#d8d2c6' : '#e9c9a2'
    x.fillStyle = shade(base, -0.12)
    x.fillRect(0, 0, S, S)
    const n = kind === 'paver' ? 4 : 8
    const cs = S / n
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const off = kind === 'promenade' && j % 2 ? cs / 2 : 0
        x.fillStyle = shade(base, (r() - 0.5) * 0.06)
        x.fillRect(i * cs + off + 2, j * cs + 2, (kind === 'promenade' ? cs * 2 : cs) - 4, cs - 4)
      }
    speckle(x, S, S, 900, r, ['rgba(0,0,0,0.06)', 'rgba(255,255,255,0.08)'], 2)
    tile = kind === 'paver' ? 4 : 4
  } else if (kind === 'plaza') {
    x.fillStyle = '#e8dcc6'
    x.fillRect(0, 0, S, S)
    const cs = S / 8
    for (let j = 0; j < 8; j++)
      for (let i = 0; i < 8; i++) {
        x.fillStyle = (i + j) % 2 ? '#eee3cd' : '#e0d0b4'
        x.fillRect(i * cs + 1, j * cs + 1, cs - 2, cs - 2)
      }
    x.strokeStyle = 'rgba(160,120,80,0.35)'
    x.lineWidth = 3
    x.strokeRect(S * 0.25, S * 0.25, S * 0.5, S * 0.5)
    speckle(x, S, S, 700, r, ['rgba(0,0,0,0.05)', 'rgba(255,255,255,0.1)'], 2)
    tile = 8
    rough = 0.75
  } else if (kind === 'grass') {
    x.fillStyle = '#6cbf55'
    x.fillRect(0, 0, S, S)
    speckle(x, S, S, 5000, r, ['#7ccc62', '#5aae47', '#68b852', '#86d36c', '#4f9e3e'], 2.2)
    tile = 6
    rough = 0.95
  } else {
    // deck planks
    for (let j = 0; j < 16; j++) {
      x.fillStyle = shade('#b7855a', (r() - 0.5) * 0.08)
      x.fillRect(0, j * 16, S, 16)
      x.fillStyle = 'rgba(60,30,10,0.45)'
      x.fillRect(0, j * 16 + 15, S, 1)
      x.fillRect(Math.floor(r() * S), j * 16, 1, 15)
    }
    tile = 4
    rough = 0.8
  }
  const mat = new THREE.MeshStandardMaterial({ map: tex(c), roughness: rough })
  g = { mat, tile }
  groundCache.set(kind, g)
  return g
}

/**
 * Axis-aligned slab (bottom at y) with world-anchored UVs, so paving and asphalt line up across
 * neighbouring slabs. Returned as a mesh at the origin with baked positions (bakeStatic merges it).
 */
export function slab(kind: Ground, w: number, h: number, d: number, x: number, y: number, z: number, shadow = false) {
  const { mat, tile } = ground(kind)
  const geo = new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z)
  const p = geo.attributes.position as THREE.BufferAttribute
  const n = geo.attributes.normal as THREE.BufferAttribute
  const uv = geo.attributes.uv as THREE.BufferAttribute
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i))
    if (ay > 0.5) uv.setXY(i, p.getX(i) / tile, -p.getZ(i) / tile)
    else if (ax > 0.5) uv.setXY(i, p.getZ(i) / tile, p.getY(i) / tile)
    else uv.setXY(i, p.getX(i) / tile, p.getY(i) / tile)
  }
  const m = new THREE.Mesh(geo, mat)
  m.receiveShadow = true
  m.castShadow = shadow
  return m
}

// ---------- facades ----------
export type FacadeKind =
  | 'glassBlue' | 'glassTeal' | 'glassDark' | 'glassGold' | 'glassSky'
  | 'orange' | 'teal' | 'pink' | 'yellow' | 'mint' | 'coral' | 'cream' | 'lav' | 'sky' | 'white' | 'plum'
  | 'store' | 'villa'

interface FSpec { style: 'curtain' | 'plaster' | 'store' | 'villa'; wall: string; glass: string; trim: string; accent?: string }
const FSPECS: Record<FacadeKind, FSpec> = {
  glassBlue: { style: 'curtain', wall: '#e9eef3', glass: '#3f8ad6', trim: '#dfe6ee' },
  glassSky: { style: 'curtain', wall: '#f4f6f8', glass: '#5aa6e0', trim: '#e8edf2' },
  glassTeal: { style: 'curtain', wall: '#d9e6e4', glass: '#1f8f8a', trim: '#cfe0dd' },
  glassDark: { style: 'curtain', wall: '#454b60', glass: '#2f4470', trim: '#566080' },
  glassGold: { style: 'curtain', wall: '#d2ab55', glass: '#a88a4e', trim: '#e0bd66' },
  orange: { style: 'plaster', wall: '#f39a4a', glass: '#7fb9d6', trim: '#fff6e8', accent: '#2c8c8c' },
  teal: { style: 'plaster', wall: '#38b2a4', glass: '#9ad4e6', trim: '#f4fbf8', accent: '#f2b84b' },
  pink: { style: 'plaster', wall: '#f59bb3', glass: '#8cc9de', trim: '#fff4f6', accent: '#3a8fb7' },
  yellow: { style: 'plaster', wall: '#f7cf5a', glass: '#87c3dc', trim: '#fffaf0', accent: '#d9603b' },
  mint: { style: 'plaster', wall: '#9fdcc0', glass: '#8cc9de', trim: '#f6fffb', accent: '#e86f5a' },
  coral: { style: 'plaster', wall: '#f2775f', glass: '#9ad4e6', trim: '#fff1ec', accent: '#2f7fa8' },
  cream: { style: 'plaster', wall: '#f1e6d2', glass: '#86c1db', trim: '#ffffff', accent: '#4c8f6a' },
  lav: { style: 'plaster', wall: '#b9a6ef', glass: '#9ad4e6', trim: '#faf7ff', accent: '#f2b84b' },
  sky: { style: 'plaster', wall: '#8fc8f0', glass: '#d8f0ff', trim: '#ffffff', accent: '#f08a5d' },
  white: { style: 'plaster', wall: '#f4f1ea', glass: '#7fb9d6', trim: '#ffffff', accent: '#3a9ad9' },
  plum: { style: 'plaster', wall: '#4a3b63', glass: '#6fa9c9', trim: '#2a2238', accent: '#ff4fa3' },
  store: { style: 'store', wall: '#ece6da', glass: '#9fd3e6', trim: '#3a3d4c' },
  villa: { style: 'villa', wall: '#fbf8f2', glass: '#8fcde6', trim: '#d9d2c4' },
}

const facadeCache = new Map<FacadeKind, Facade & { mat: THREE.MeshStandardMaterial }>()

/**
 * Facade material: colour, lit-window emissive map and a roughness/metalness map drawn together.
 * One tile covers mw x mh metres; fbox() (props.ts) maps it so window size stays constant.
 */
export function facadeOf(kind: FacadeKind) {
  let f = facadeCache.get(kind)
  if (f) return f
  const s = FSPECS[kind]
  const r = rng(kind.split('').reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) >>> 0)
  // layout: bays x floors per tile
  const L = s.style === 'curtain' ? { bays: 4, floors: 4, mw: 6, mh: 13.2, W: 256, H: 512 }
    : s.style === 'plaster' ? { bays: 3, floors: 3, mw: 7.5, mh: 9, W: 256, H: 320 }
    : s.style === 'store' ? { bays: 2, floors: 1, mw: 6, mh: 4.5, W: 256, H: 192 }
    : { bays: 2, floors: 2, mw: 6, mh: 6.8, W: 256, H: 288 }
  const col = canvas(L.W, L.H)
  const emi = canvas(L.W, L.H)
  const orm = canvas(L.W, L.H)
  const C = col.x, E = emi.x, O = orm.x
  E.fillStyle = '#000'
  E.fillRect(0, 0, L.W, L.H)
  const rough = (v: number, metal = 0) => `rgb(255,${Math.round(v * 255)},${Math.round(metal * 255)})`
  O.fillStyle = rough(0.85)
  O.fillRect(0, 0, L.W, L.H)
  const bw = L.W / L.bays
  const fh = L.H / L.floors
  const litCols = ['#ffd59a', '#ffe7bf', '#ffc77a', '#fff3da', '#cfe6ff']
  const lit = (x: number, y: number, w: number, h: number, p: number) => {
    if (r() > p) return
    const g = E.createLinearGradient(0, y, 0, y + h)
    const lc = litCols[Math.floor(r() * litCols.length)]
    g.addColorStop(0, shade(lc, -0.25))
    g.addColorStop(0.35, lc)
    g.addColorStop(1, lc)
    E.fillStyle = g
    E.fillRect(x, y + h * (r() < 0.3 ? 0.35 : 0), w, h * (r() < 0.3 ? 0.65 : 1))
  }
  if (s.style === 'curtain') {
    C.fillStyle = s.wall
    C.fillRect(0, 0, L.W, L.H)
    for (let fl = 0; fl < L.floors; fl++)
      for (let b = 0; b < L.bays; b++) {
        const x = b * bw + 4, y = fl * fh + 4, w = bw - 8, h = fh * 0.78
        const g = C.createLinearGradient(0, y, 0, y + h)
        const t = (r() - 0.5) * 0.06
        g.addColorStop(0, shade(s.glass, 0.2 + t))
        g.addColorStop(0.5, shade(s.glass, 0.02 + t))
        g.addColorStop(1, shade(s.glass, -0.12 + t))
        C.fillStyle = g
        C.fillRect(x, y, w, h)
        C.fillStyle = 'rgba(255,255,255,0.18)' // diagonal sky glint
        C.beginPath()
        C.moveTo(x + w * 0.15, y)
        C.lineTo(x + w * 0.45, y)
        C.lineTo(x + w * 0.05, y + h * 0.6)
        C.lineTo(x, y + h * 0.6)
        C.lineTo(x, y + h * 0.2)
        C.fill()
        C.fillStyle = s.trim // mullion splitting each bay
        C.fillRect(x + w / 2 - 1.5, y, 3, h)
        O.fillStyle = rough(0.1, 0.3)
        O.fillRect(x, y, w, h)
        lit(x, y, w, h, 0.32)
        // spandrel shadow line under the slab
        C.fillStyle = 'rgba(0,0,0,0.12)'
        C.fillRect(b * bw, y + h, bw, 3)
      }
  } else if (s.style === 'plaster') {
    C.fillStyle = s.wall
    C.fillRect(0, 0, L.W, L.H)
    speckle(C, L.W, L.H, 1400, r, ['rgba(255,255,255,0.05)', 'rgba(0,0,0,0.04)'], 3)
    for (let fl = 0; fl < L.floors; fl++) {
      const y0 = fl * fh
      C.fillStyle = s.trim // floor ledge
      C.fillRect(0, y0 + fh - 7, L.W, 5)
      C.fillStyle = 'rgba(0,0,0,0.14)'
      C.fillRect(0, y0 + fh - 2, L.W, 2)
      for (let b = 0; b < L.bays; b++) {
        const w = bw * 0.42, h = fh * 0.56
        const x = b * bw + (bw - w) / 2, y = y0 + fh * 0.18
        C.fillStyle = s.trim
        C.fillRect(x - 5, y - 5, w + 10, h + 12)
        const g = C.createLinearGradient(0, y, 0, y + h)
        g.addColorStop(0, shade(s.glass, 0.12))
        g.addColorStop(1, shade(s.glass, -0.18))
        C.fillStyle = g
        C.fillRect(x, y, w, h)
        C.fillStyle = s.trim
        C.fillRect(x + w / 2 - 1.5, y, 3, h)
        C.fillRect(x, y + h * 0.42, w, 3)
        C.fillStyle = 'rgba(255,255,255,0.3)'
        C.fillRect(x + 3, y + 3, 4, h * 0.35)
        if (s.accent) {
          // louvred shutters either side
          C.fillStyle = s.accent
          C.fillRect(x - 5 - w * 0.34, y - 2, w * 0.3, h + 4)
          C.fillRect(x + w + 5 + w * 0.04, y - 2, w * 0.3, h + 4)
          C.fillStyle = 'rgba(0,0,0,0.18)'
          for (let k = y; k < y + h; k += 6) {
            C.fillRect(x - 5 - w * 0.34, k, w * 0.3, 1.5)
            C.fillRect(x + w + 5 + w * 0.04, k, w * 0.3, 1.5)
          }
        }
        C.fillStyle = s.trim // sill
        C.fillRect(x - 8, y + h + 4, w + 16, 5)
        O.fillStyle = rough(0.12, 0.25)
        O.fillRect(x, y, w, h)
        lit(x, y, w, h, 0.38)
      }
    }
  } else if (s.style === 'store') {
    C.fillStyle = s.wall
    C.fillRect(0, 0, L.W, L.H)
    C.fillStyle = s.trim
    C.fillRect(0, 0, L.W, L.H * 0.2)
    for (let b = 0; b < L.bays; b++) {
      const x = b * bw + 10, y = L.H * 0.27, w = bw - 20, h = L.H * 0.66
      C.fillStyle = s.trim
      C.fillRect(x - 4, y - 4, w + 8, h + 4)
      const g = C.createLinearGradient(0, y, 0, y + h)
      g.addColorStop(0, shade(s.glass, 0.15))
      g.addColorStop(1, shade(s.glass, -0.2))
      C.fillStyle = g
      C.fillRect(x, y, w, h)
      C.fillStyle = 'rgba(255,255,255,0.35)'
      C.fillRect(x + 6, y + 4, 6, h * 0.5)
      C.fillStyle = s.trim
      C.fillRect(x + w / 2 - 2, y, 4, h)
      O.fillStyle = rough(0.05, 0.3)
      O.fillRect(x, y, w, h)
      E.fillStyle = '#ffe2b0'
      E.fillRect(x, y, w, h)
    }
  } else {
    C.fillStyle = s.wall
    C.fillRect(0, 0, L.W, L.H)
    for (let fl = 0; fl < L.floors; fl++)
      for (let b = 0; b < L.bays; b++) {
        const x = b * bw + 14, y = fl * fh + fh * 0.16, w = bw - 28, h = fh * 0.62
        C.fillStyle = s.trim
        C.fillRect(x - 3, y - 3, w + 6, h + 6)
        const g = C.createLinearGradient(0, y, 0, y + h)
        g.addColorStop(0, shade(s.glass, 0.15))
        g.addColorStop(1, shade(s.glass, -0.15))
        C.fillStyle = g
        C.fillRect(x, y, w, h)
        O.fillStyle = rough(0.05, 0.35)
        O.fillRect(x, y, w, h)
        lit(x, y, w, h, 0.6)
      }
  }
  // keep the bottom-left corner plain wall (fbox samples it for roofs and floors)
  C.fillStyle = s.wall
  C.fillRect(0, L.H - 3, 3, 3)
  O.fillStyle = rough(0.85)
  O.fillRect(0, L.H - 3, 3, 3)
  E.fillStyle = '#000'
  E.fillRect(0, L.H - 3, 3, 3)
  const ormT = tex(orm.c, false)
  const mat = new THREE.MeshStandardMaterial({
    map: tex(col.c),
    emissiveMap: tex(emi.c),
    emissive: 0xffffff,
    roughness: 1,
    metalness: 1,
    roughnessMap: ormT,
    metalnessMap: ormT,
  })
  glowsAtNight(mat, s.style === 'store' ? 1.1 : 0.62)
  f = { mat, wall: s.wall, mw: L.mw, mh: L.mh }
  facadeCache.set(kind, f)
  return f
}

// ---------- signs (smooth text, glowing at night) ----------
// Every sign is painted into one shared atlas, so all sign faces bake into a single draw call.
const ATLAS = 2048
const ROW = 128
let atlas: { x: CanvasRenderingContext2D; tex: THREE.CanvasTexture; mat: THREE.MeshStandardMaterial; cx: number; cy: number } | null = null
const signCache = new Map<string, [number, number, number, number]>()
/** Paints a sign into the atlas (once per text and colours); returns its UV rectangle [u0, v0, u1, v1]. */
export function signUV(text: string, bg: string, fg = '#ffffff') {
  const k = text + bg + fg
  const hit = signCache.get(k)
  if (hit) return hit
  if (!atlas) {
    const { c, x } = canvas(ATLAS, ATLAS)
    const t = tex(c, true, false)
    const mat = new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, roughness: 0.5 })
    glowsAtNight(mat, 0.9, 0.05)
    atlas = { x, tex: t, mat, cx: 0, cy: 0 }
  }
  const A = atlas
  const W = Math.max(256, Math.min(1024, text.length * 56 + 96))
  const H = ROW - 8
  if (A.cx + W + 8 > ATLAS) (A.cx = 0), (A.cy += ROW)
  const ox = A.cx + 4
  const oy = A.cy + 4
  A.cx += W + 8
  const x = A.x
  x.save()
  x.translate(ox, oy)
  x.fillStyle = bg
  x.fillRect(-4, -4, W + 8, H + 8) // bleed the board colour into the padding (mip-maps)
  x.strokeStyle = 'rgba(255,255,255,0.35)'
  x.lineWidth = 6
  x.strokeRect(6, 6, W - 12, H - 12)
  x.font = '60px Bungee, "Arial Black", sans-serif'
  x.textAlign = 'center'
  x.textBaseline = 'middle'
  x.fillStyle = 'rgba(0,0,0,0.3)'
  x.fillText(text.toUpperCase(), W / 2 + 3, H / 2 + 7, W - 40)
  x.fillStyle = fg
  x.fillText(text.toUpperCase(), W / 2, H / 2 + 3, W - 40)
  x.restore()
  A.tex.needsUpdate = true
  const uv: [number, number, number, number] = [ox / ATLAS, 1 - (oy + H) / ATLAS, (ox + W) / ATLAS, 1 - oy / ATLAS]
  signCache.set(k, uv)
  return uv
}

/** Sign board facing +z, bottom at y: a plain edge box plus a face plane (so bakeStatic can merge both). */
export function signBoard(text: string, bg: string, w: number, h: number, x = 0, y = 0, z = 0, fg = '#ffffff') {
  const g = new THREE.Group()
  const edge = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.16), plainMat(bg, 0.6))
  const [u0, v0, u1, v1] = signUV(text, bg, fg)
  const plane = new THREE.PlaneGeometry(w * 0.985, h * 0.96)
  const uv = plane.attributes.uv as THREE.BufferAttribute
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0))
  const face = new THREE.Mesh(plane, atlas!.mat)
  face.position.z = 0.085
  g.add(edge, face)
  g.position.set(x, y + h / 2, z)
  return g
}

const plainCache = new Map<string, THREE.MeshStandardMaterial>()
/** Shared plain PBR material. */
export function plainMat(color: THREE.ColorRepresentation, roughness = 0.7, metalness = 0) {
  const k = `${new THREE.Color(color).getHexString()}|${roughness}|${metalness}`
  let m = plainCache.get(k)
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness, metalness })
    plainCache.set(k, m)
  }
  return m
}
const glowCache = new Map<string, THREE.MeshStandardMaterial>()
const glowInfo = new WeakMap<THREE.Material, { nightK: number; dayK: number }>()
/** Emissive material (neon, bulbs, crown LEDs): `dayK` by day, `nightK` at night. */
export function glowMat(color: THREE.ColorRepresentation, nightK = 3, dayK = 0.4) {
  const k = `${new THREE.Color(color).getHexString()}|${nightK}|${dayK}`
  let m = glowCache.get(k)
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, emissive: color, roughness: 0.4 })
    glowsAtNight(m, nightK, dayK)
    glowInfo.set(m, { nightK, dayK })
    glowCache.set(k, m)
  }
  return m
}
const glowVC = new Map<string, THREE.MeshStandardMaterial>()
/** One vertex-coloured emissive material per night/day strength pair (the colour comes from the vertices). */
function glowVertexMat(nightK: number, dayK: number) {
  const k = `${nightK}|${dayK}`
  let m = glowVC.get(k)
  if (!m) {
    m = new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0xffffff, roughness: 0.4 })
    m.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vColor.rgb;')
    }
    m.customProgramCacheKey = () => 'glow-vertex-colour'
    glowsAtNight(m, nightK, dayK)
    glowVC.set(k, m)
  }
  return m
}

/** Plain box mesh (bottom at y) with a PBR material, no outline. */
export function pbox(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0, shadow = true) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m)
  mesh.position.set(x, y + h / 2, z)
  mesh.castShadow = shadow
  mesh.receiveShadow = true
  return mesh
}

/** Hipped roof (bottom at y): a ridge along the longer side, all four faces sloped. Has UVs (for bakeStatic). */
export function hipRoof(w: number, d: number, h: number, m: THREE.Material, x = 0, y = 0, z = 0) {
  const a = w >= d
  const hw = w / 2, hd = d / 2
  const ridge = (a ? w - d : d - w) / 2
  const r0 = a ? [-ridge, h, 0] : [0, h, -ridge]
  const r1 = a ? [ridge, h, 0] : [0, h, ridge]
  const c = [[-hw, 0, -hd], [hw, 0, -hd], [hw, 0, hd], [-hw, 0, hd]]
  const tris = a
    ? [[c[3], c[2], r1], [c[3], r1, r0], [c[1], c[0], r0], [c[1], r0, r1], [c[2], c[1], r1], [c[0], c[3], r0]]
    : [[c[0], c[3], r1], [c[0], r1, r0], [c[2], c[1], r0], [c[2], r0, r1], [c[3], c[2], r1], [c[1], c[0], r0]]
  const pos: number[] = []
  const uv: number[] = []
  for (const t of tris)
    for (const p of t) {
      pos.push(p[0], p[1], p[2])
      uv.push(0.5, 0.5)
    }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.computeVertexNormals()
  const mesh = new THREE.Mesh(geo, m)
  mesh.position.set(x, y, z)
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

// ---------- instanced props ----------
export interface Spot { x: number; z: number; y?: number; rot?: number; s?: number }
const dummy = new THREE.Object3D()
function instanced(geo: THREE.BufferGeometry, m: THREE.Material, spots: Spot[], colour?: (i: number) => THREE.Color, shadow = true, extra?: (o: THREE.Object3D, s: Spot) => void) {
  const im = new THREE.InstancedMesh(geo, m, Math.max(1, spots.length))
  spots.forEach((s, i) => {
    dummy.position.set(s.x, s.y ?? 0, s.z)
    dummy.rotation.set(0, s.rot ?? 0, 0)
    dummy.scale.setScalar(s.s ?? 1)
    extra?.(dummy, s)
    dummy.updateMatrix()
    im.setMatrixAt(i, dummy.matrix)
    if (colour) im.setColorAt(i, colour(i))
  })
  im.count = spots.length
  im.castShadow = shadow
  im.receiveShadow = true
  im.userData.dynamic = true // bakeStatic would flatten an InstancedMesh to one copy
  im.matrixAutoUpdate = false
  im.computeBoundingSphere()
  return im
}

/** Shared wind clock for foliage sway (advance from world.update). */
export const wind = { uTime: { value: 0 } }
function sway(m: THREE.Material, amount: number, key: string) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = wind.uTime
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      {
        #ifdef USE_INSTANCING
        vec2 ip = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
        #else
        vec2 ip = vec2(0.0);
        #endif
        float ph = dot(ip, vec2(0.13, 0.17));
        float k = ${amount.toFixed(3)} * max(0.0, length(position.xz) - 0.3);
        transformed.x += sin(uTime * 1.6 + ph) * k;
        transformed.z += cos(uTime * 1.3 + ph * 1.3) * k * 0.8;
        transformed.y += sin(uTime * 2.1 + ph) * k * 0.5;
      }`,
    )
  }
  m.customProgramCacheKey = () => key
}

let palmGeo: { trunk: THREE.BufferGeometry; crown: THREE.BufferGeometry; trunkMat: THREE.MeshStandardMaterial; crownMat: THREE.MeshStandardMaterial; depth: THREE.MeshDepthMaterial } | null = null
const PALM_H = 7
function palmParts() {
  if (palmGeo) return palmGeo
  // trunk: tapered, gently curved, ring texture
  const trunk = new THREE.CylinderGeometry(0.17, 0.3, PALM_H, 7, 8, true).translate(0, PALM_H / 2, 0)
  const p = trunk.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) / PALM_H
    p.setX(i, p.getX(i) + t * t * 1.1)
  }
  trunk.computeVertexNormals()
  const ring = canvas(64, 256)
  ring.x.fillStyle = '#8a6440'
  ring.x.fillRect(0, 0, 64, 256)
  for (let y = 0; y < 256; y += 10) {
    ring.x.fillStyle = 'rgba(60,38,20,0.55)'
    ring.x.fillRect(0, y, 64, 3)
    ring.x.fillStyle = 'rgba(255,230,190,0.15)'
    ring.x.fillRect(0, y + 3, 64, 2)
  }
  const ringT = tex(ring.c)
  ringT.repeat.set(1, 3)
  const trunkMat = new THREE.MeshStandardMaterial({ map: ringT, roughness: 0.9 })
  // crown: 8 drooping, folded fronds + a coconut cluster
  const parts: THREE.BufferGeometry[] = []
  const fronds = 8
  for (let f = 0; f < fronds; f++) {
    const pos: number[] = []
    const colr: number[] = []
    const seg = 5
    const L = 3.3 + (f % 3) * 0.35
    const st: number[][] = []
    for (let k = 0; k <= seg; k++) {
      const t = k / seg
      const along = t * L
      const y = 0.9 * Math.sin(t * Math.PI * 0.55) - 1.9 * t * t
      const w = 0.62 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.05)), 0.6) + 0.04
      st.push([along, y, w])
    }
    const cA = new THREE.Color(0x2f7f3a), cB = new THREE.Color(0x7cc95a)
    for (let k = 0; k < seg; k++) {
      const [a0, y0, w0] = st[k]
      const [a1, y1, w1] = st[k + 1]
      const fold = 0.28
      const q = (a: number, y: number, side: number, w: number) => [a, y - Math.abs(side) * w * fold, side * w]
      const quads = [
        [q(a0, y0, 0, w0), q(a0, y0, -1, w0), q(a1, y1, -1, w1), q(a1, y1, 0, w1)],
        [q(a0, y0, 1, w0), q(a0, y0, 0, w0), q(a1, y1, 0, w1), q(a1, y1, 1, w1)],
      ]
      for (const [v0, v1, v2, v3] of quads)
        for (const v of [v0, v1, v2, v0, v2, v3]) {
          pos.push(v[0], v[1], v[2])
          const c = cA.clone().lerp(cB, v[0] / L)
          colr.push(c.r, c.g, c.b)
        }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3))
    g.rotateX(0) // fronds lie along +x
    g.rotateZ(0.12 + (f % 2) * 0.22)
    g.rotateY((f / fronds) * Math.PI * 2 + (f % 2) * 0.3)
    g.computeVertexNormals()
    parts.push(g)
  }
  const nut = new THREE.IcosahedronGeometry(0.2, 0)
  for (let k = 0; k < 3; k++) {
    const g = nut.clone().translate(Math.cos(k * 2.1) * 0.22, -0.25, Math.sin(k * 2.1) * 0.22)
    const n = g.attributes.position.count
    const cc = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) cc.set([0.36, 0.25, 0.12], i * 3)
    g.setAttribute('color', new THREE.BufferAttribute(cc, 3))
    g.deleteAttribute('uv')
    parts.push(g)
  }
  const crown = mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)), false)!
  const crownMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide })
  sway(crownMat, 0.045, 'palm-crown')
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide })
  sway(depth, 0.045, 'palm-crown-depth')
  palmGeo = { trunk, crown, trunkMat, crownMat, depth }
  return palmGeo
}

/** All palms in two draw calls (trunks, crowns). Spot.s scales height, Spot.rot spins the lean. */
export function palms(spots: Spot[]) {
  const P = palmParts()
  const r = rng(99)
  const tint = new THREE.Color()
  const trunks = instanced(P.trunk, P.trunkMat, spots)
  const crowns = instanced(P.crown, P.crownMat, spots, () => tint.setHSL(0.27 + (r() - 0.5) * 0.06, 0.55 + r() * 0.2, 0.42 + r() * 0.12).clone(), true, (o, s) => {
    const k = s.s ?? 1
    const rot = s.rot ?? 0
    // top of the curved trunk: bend of 1.1 at the top, rotated with the palm
    o.position.set(s.x + Math.cos(rot) * 1.1 * k, (s.y ?? 0) + PALM_H * k, s.z - Math.sin(rot) * 1.1 * k)
  })
  crowns.customDepthMaterial = P.depth
  const g = new THREE.Group()
  g.add(trunks, crowns)
  return g
}

/** Round broadleaf trees (plazas, lawns, hills). */
export function roundTrees(spots: Spot[], shadow = true, detail = 1) {
  const r = rng(detail * 17 + spots.length)
  const canopy = new THREE.IcosahedronGeometry(1.6, detail)
  const cp = canopy.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < cp.count; i++) {
    const s = 1 + Math.sin(cp.getX(i) * 3.1 + cp.getZ(i) * 2.3) * 0.08
    cp.setXYZ(i, cp.getX(i) * s, cp.getY(i) * 0.85 * s + 3.4, cp.getZ(i) * s)
  }
  canopy.computeVertexNormals()
  const trunk = new THREE.CylinderGeometry(0.14, 0.22, 2.4, 6).translate(0, 1.2, 0)
  const leaf = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, flatShading: true })
  const bark = plainMat(0x6b4a2e, 0.9)
  const c = new THREE.Color()
  const g = new THREE.Group()
  g.add(instanced(trunk, bark, spots, undefined, shadow))
  g.add(instanced(canopy, leaf, spots, () => c.setHSL(0.26 + (r() - 0.5) * 0.08, 0.5 + r() * 0.15, 0.32 + r() * 0.12).clone(), shadow))
  return g
}

/** Coast rocks (faceted, sand to slate grey). Spot.s is the size. */
export function rocks(spots: Spot[]) {
  const r = rng(5)
  const geo = new THREE.DodecahedronGeometry(1, 0)
  const p = geo.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * (1 + Math.sin(i * 1.7) * 0.18), p.getY(i) * 0.7, p.getZ(i) * (1 + Math.cos(i * 2.3) * 0.18))
  geo.computeVertexNormals()
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true })
  const c = new THREE.Color()
  return instanced(geo, m, spots, () => c.setHSL(0.07 + r() * 0.04, 0.1 + r() * 0.08, 0.26 + r() * 0.12).clone(), true, (o) => {
    o.rotation.set((r() - 0.5) * 0.5, o.rotation.y, (r() - 0.5) * 0.5)
  })
}

let glowTex: THREE.Texture | null = null
/**
 * Modern street lamps: pole + curved arm (1 call), warm bulbs (1 call), soft glow pools on the
 * ground at night (1 call). Spot.rot points the arm (atan2(ax, az) of the direction to the road).
 */
export function lamps(spots: Spot[]) {
  const pole = mergeGeometries([
    new THREE.CylinderGeometry(0.22, 0.26, 0.4, 8).translate(0, 0.2, 0),
    new THREE.CylinderGeometry(0.08, 0.12, 6, 8).translate(0, 3, 0),
    new THREE.BoxGeometry(0.1, 0.1, 1.5).translate(0, 5.95, 0.7),
    new THREE.BoxGeometry(0.36, 0.14, 0.7).translate(0, 5.9, 1.45),
  ].map((g) => g.toNonIndexed()), false)!
  const bulb = new THREE.BoxGeometry(0.28, 0.05, 0.56).translate(0, 5.81, 1.45)
  const metal = plainMat(0x2e3240, 0.45, 0.6)
  const light = glowMat(0xffd28a, 6, 0.25)
  glowTex ??= (() => {
    const { c, x } = canvas(128, 128)
    const g = x.createRadialGradient(64, 64, 0, 64, 64, 64)
    g.addColorStop(0, 'rgba(255,210,140,1)')
    g.addColorStop(0.4, 'rgba(255,190,110,0.45)')
    g.addColorStop(1, 'rgba(255,170,90,0)')
    x.fillStyle = g
    x.fillRect(0, 0, 128, 128)
    return tex(c, true, false)
  })()
  const pool = new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2 })
  pool.visible = false
  nightOpacity.push({ m: pool, max: 0.55 })
  const poolGeo = new THREE.PlaneGeometry(7, 7).rotateX(-Math.PI / 2)
  const g = new THREE.Group()
  g.add(instanced(pole, metal, spots), instanced(bulb, light, spots, undefined, false))
  const pools = instanced(poolGeo, pool, spots, undefined, false, (o, s) => {
    const rot = s.rot ?? 0
    o.position.set(s.x + Math.sin(rot) * 1.6, 0.13, s.z + Math.cos(rot) * 1.6)
    o.rotation.set(0, 0, 0)
  })
  pools.receiveShadow = false
  pools.renderOrder = 1
  g.add(pools)
  return g
}

/**
 * After bakeStatic: fold every plain PBR bucket (no maps, opaque, not glowing) into one
 * vertex-coloured mesh per roughness/metalness pair, so dozens of trim and prop colours cost
 * a handful of draw calls.
 */
export function collapsePlain(baked: THREE.Object3D) {
  const groups = new Map<string, { geos: THREE.BufferGeometry[]; rough: number; metal: number; glow?: { nightK: number; dayK: number } }>()
  const drop: THREE.Object3D[] = []
  for (const o of baked.children) {
    const m = o as THREE.Mesh
    if (!m.isMesh || Array.isArray(m.material)) continue
    const sm = m.material as THREE.MeshStandardMaterial
    const glow = glowInfo.get(sm)
    if (!sm.isMeshStandardMaterial || sm.map || sm.emissiveMap || sm.transparent || sm.vertexColors || (!glow && sm.emissive.getHex() !== 0)) continue
    const k = glow ? `glow|${glow.nightK}|${glow.dayK}` : `${sm.roughness.toFixed(2)}|${sm.metalness.toFixed(2)}`
    const e = groups.get(k) ?? { geos: [], rough: sm.roughness, metal: sm.metalness, glow }
    const geo = m.geometry
    const n = geo.attributes.position.count
    const a = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) a.set([sm.color.r, sm.color.g, sm.color.b], i * 3)
    geo.setAttribute('color', new THREE.BufferAttribute(a, 3))
    e.geos.push(geo)
    groups.set(k, e)
    drop.push(m)
  }
  drop.forEach((o) => baked.remove(o))
  groups.forEach((e) => {
    const merged = mergeGeometries(e.geos, false)
    if (!merged) return
    const mat = e.glow ? glowVertexMat(e.glow.nightK, e.glow.dayK) : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: e.rough, metalness: e.metal })
    const mesh = new THREE.Mesh(merged, mat)
    mesh.castShadow = !e.glow
    mesh.receiveShadow = true
    baked.add(mesh)
    e.geos.forEach((g) => g.dispose())
  })
}
