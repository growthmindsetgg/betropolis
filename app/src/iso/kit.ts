// Building blocks for the pixel-isometric world: flat-shaded boxes with darker pixel outlines,
// canvas-drawn pixel textures, and a seeded RNG so every load looks identical.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

export const INK = 0x1d1b3a

export function rng(seed = 1) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

const matCache = new Map<string, THREE.Material>()
export function mat(color: THREE.ColorRepresentation, opts: { emissive?: number; map?: THREE.Texture; transparent?: boolean; opacity?: number } = {}) {
  const key = `${new THREE.Color(color).getHexString()}|${opts.emissive ?? ''}|${opts.map?.uuid ?? ''}|${opts.opacity ?? ''}`
  let m = matCache.get(key)
  if (!m) {
    m = new THREE.MeshLambertMaterial({
      color,
      emissive: opts.emissive ?? 0x000000,
      ...(opts.map ? { map: opts.map } : {}),
      transparent: opts.transparent || opts.opacity !== undefined,
      opacity: opts.opacity ?? 1,
    })
    matCache.set(key, m)
  }
  return m
}

const lineCache = new Map<number, THREE.LineBasicMaterial>()
function lineMat(color: THREE.ColorRepresentation) {
  const c = new THREE.Color(color).multiplyScalar(0.42)
  const hex = c.getHex()
  let m = lineCache.get(hex)
  if (!m) {
    m = new THREE.LineBasicMaterial({ color: hex })
    lineCache.set(hex, m)
  }
  return m
}

const boxGeoCache = new Map<string, { geo: THREE.BoxGeometry; edges: THREE.EdgesGeometry }>()
function boxGeo(w: number, h: number, d: number) {
  const k = `${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}`
  let g = boxGeoCache.get(k)
  if (!g) {
    const geo = new THREE.BoxGeometry(w, h, d)
    g = { geo, edges: new THREE.EdgesGeometry(geo) }
    boxGeoCache.set(k, g)
  }
  return g
}

export interface BoxOpts {
  outline?: boolean
  shadow?: boolean
  material?: THREE.Material | THREE.Material[]
}

/** Box whose bottom sits at y (not centred), with a darker 1px outline like pixel art. */
export function box(w: number, h: number, d: number, color: THREE.ColorRepresentation, x = 0, y = 0, z = 0, o: BoxOpts = {}) {
  const { geo, edges } = boxGeo(w, h, d)
  const mesh = new THREE.Mesh(geo, o.material ?? mat(color))
  mesh.position.set(x, y + h / 2, z)
  mesh.castShadow = o.shadow ?? true
  mesh.receiveShadow = true
  if (o.outline ?? true) {
    const line = new THREE.LineSegments(edges, lineMat(color))
    line.raycast = () => {}
    mesh.add(line)
  }
  return mesh
}

export function group(...children: THREE.Object3D[]) {
  const g = new THREE.Group()
  children.forEach((c) => g.add(c))
  return g
}

/** Small canvas texture with nearest filtering, so it stays crisp pixels when upscaled. */
export function pixelTex(w: number, h: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, repeat?: [number, number]) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')!
  ctx.imageSmoothingEnabled = false
  draw(ctx, w, h)
  const t = new THREE.CanvasTexture(c)
  t.magFilter = THREE.NearestFilter
  t.minFilter = THREE.NearestFilter
  t.generateMipmaps = false
  t.colorSpace = THREE.SRGBColorSpace
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.repeat.set(repeat[0], repeat[1])
  }
  return t
}

export function hex(c: number | string) {
  return '#' + new THREE.Color(c).getHexString()
}

/** Sign texture: chunky text on a coloured board. */
export function signTex(text: string, bg: string, fg = '#ffffff') {
  const w = Math.max(64, text.length * 11 + 16)
  return pixelTex(w, 20, (ctx) => {
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, w, 20)
    ctx.fillStyle = 'rgba(0,0,0,0.25)'
    ctx.fillRect(0, 17, w, 3)
    ctx.font = '13px Bungee, "Arial Black", sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = 'rgba(0,0,0,0.35)'
    ctx.fillText(text.toUpperCase(), w / 2 + 1, 11, w - 8)
    ctx.fillStyle = fg
    ctx.fillText(text.toUpperCase(), w / 2, 10, w - 8) // squeeze long names instead of clipping them
  })
}

/** Facade texture: wall colour with a grid of windows; some lit. */
export function facadeTex(wall: string, cols: number, rows: number, seed = 1, glass = '#9fd8ec') {
  const r = rng(seed)
  const cw = 8
  const ch = 10
  return pixelTex(cols * cw, rows * ch, (ctx, w, h) => {
    ctx.fillStyle = wall
    ctx.fillRect(0, 0, w, h)
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        ctx.fillStyle = 'rgba(0,0,0,0.18)'
        ctx.fillRect(x * cw + 2, y * ch + 2, 5, 7)
        ctx.fillStyle = r() < 0.18 ? '#ffe39a' : glass
        ctx.fillRect(x * cw + 2, y * ch + 2, 4, 6)
        ctx.fillStyle = 'rgba(255,255,255,0.55)'
        ctx.fillRect(x * cw + 2, y * ch + 2, 1, 3)
      }
  })
}

export function plankTex(base = '#c98a52', seed = 3) {
  const r = rng(seed)
  return pixelTex(64, 64, (ctx) => {
    for (let y = 0; y < 8; y++) {
      const shade = 0.88 + r() * 0.2
      const c = new THREE.Color(base).multiplyScalar(shade)
      ctx.fillStyle = '#' + c.getHexString()
      ctx.fillRect(0, y * 8, 64, 8)
      ctx.fillStyle = 'rgba(70,35,10,0.55)'
      ctx.fillRect(0, y * 8 + 7, 64, 1)
      const seam = Math.floor(r() * 56) + 4
      ctx.fillRect(seam, y * 8, 1, 7)
      ctx.fillStyle = 'rgba(255,255,255,0.12)'
      ctx.fillRect(0, y * 8, 64, 1)
    }
  }, [3, 3])
}

/**
 * Merge every static, single-material mesh (and its outline) inside `root` into one mesh per
 * material, so a big city costs a few dozen draw calls instead of thousands.
 * Meshes with multi-material arrays (facades with signs) are left as they are.
 */
export function bakeStatic(root: THREE.Object3D) {
  root.updateMatrixWorld(true)
  const meshBuckets = new Map<THREE.Material, THREE.BufferGeometry[]>()
  const lineBuckets = new Map<THREE.Material, THREE.BufferGeometry[]>()
  const remove: THREE.Object3D[] = []
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && !Array.isArray((o as THREE.Mesh).material) && !o.userData.dynamic) {
      const m = o as THREE.Mesh
      const g = m.geometry.clone().applyMatrix4(m.matrixWorld)
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k)
      if (!g.attributes.uv) return
      const list = meshBuckets.get(m.material as THREE.Material) ?? []
      list.push(g.index ? g.toNonIndexed() : g)
      meshBuckets.set(m.material as THREE.Material, list)
      remove.push(m)
      m.children.forEach((c) => {
        if ((c as THREE.LineSegments).isLineSegments) {
          const l = c as THREE.LineSegments
          const lg = l.geometry.clone().applyMatrix4(l.matrixWorld)
          const ll = lineBuckets.get(l.material as THREE.Material) ?? []
          ll.push(lg)
          lineBuckets.set(l.material as THREE.Material, ll)
        }
      })
    }
  })
  remove.forEach((m) => {
    // keep any non-line children (e.g. nested groups) attached to the parent
    m.children.filter((c) => !(c as THREE.LineSegments).isLineSegments).forEach((c) => m.parent?.attach(c))
    m.parent?.remove(m)
  })
  const baked = new THREE.Group()
  meshBuckets.forEach((geos, material) => {
    const merged = mergeGeometries(geos, false)
    if (!merged) return
    const mesh = new THREE.Mesh(merged, material)
    mesh.castShadow = mesh.receiveShadow = true
    baked.add(mesh)
  })
  lineBuckets.forEach((geos, material) => {
    const merged = mergeGeometries(geos, false)
    if (merged) baked.add(new THREE.LineSegments(merged, material))
  })
  root.add(baked)
  return baked
}
