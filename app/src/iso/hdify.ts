// HD look for the outdoor city: swaps the pixel-art Lambert materials for physically based ones
// (so they pick up sky reflections, specular highlights and ACES tone mapping), gives facade
// windows a glossy, slightly metallic finish via a roughness/metalness map derived from the facade
// texture itself, makes textures mip-mapped + anisotropic (no shimmer at distance), and builds an
// outdoor sky that doubles as the reflection environment.
import * as THREE from 'three'

const converted = new WeakMap<THREE.Material, THREE.Material>()
const ormCache = new WeakMap<THREE.Texture, THREE.Texture>()
let anisotropy = 8

/** Roughness (G) + metalness (B) map: bright/blue window pixels become glossy glass, the rest matte. */
function ormFrom(map: THREE.Texture): THREE.Texture | null {
  const src = map.image as HTMLCanvasElement | undefined
  if (!src || !(src as HTMLCanvasElement).getContext) return null
  let t = ormCache.get(map)
  if (t) return t
  const c = document.createElement('canvas')
  c.width = src.width
  c.height = src.height
  const ctx = c.getContext('2d')!
  const px = src.getContext('2d')!.getImageData(0, 0, src.width, src.height)
  const out = ctx.createImageData(src.width, src.height)
  for (let i = 0; i < px.data.length; i += 4) {
    const r = px.data[i], g = px.data[i + 1], b = px.data[i + 2]
    const glass = b > 150 && b > r + 25 && g > 120 // light blue window glass
    const lit = r > 220 && g > 190 && b < 190 // warm lit window
    out.data[i] = 255
    out.data[i + 1] = glass ? 28 : lit ? 70 : 215 // roughness
    out.data[i + 2] = glass ? 150 : 0 // metalness: glass reads as a mirror-ish curtain wall
    out.data[i + 3] = 255
  }
  ctx.putImageData(out, 0, 0)
  t = new THREE.CanvasTexture(c)
  t.wrapS = map.wrapS
  t.wrapT = map.wrapT
  t.repeat.copy(map.repeat)
  t.offset.copy(map.offset)
  t.magFilter = THREE.NearestFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.anisotropy = anisotropy
  ormCache.set(map, t)
  return t
}

function sharpen(t: THREE.Texture) {
  // keep crisp pixel edges up close, but mip-map + anisotropic filtering so distant facades don't shimmer
  if (t.minFilter !== THREE.LinearMipmapLinearFilter) {
    t.minFilter = THREE.LinearMipmapLinearFilter
    t.generateMipmaps = true
    t.anisotropy = anisotropy
    t.needsUpdate = true
  }
}

function convert(m: THREE.Material): THREE.Material {
  const done = converted.get(m)
  if (done) return done
  let out: THREE.Material = m
  const lm = m as THREE.MeshLambertMaterial
  if (lm.isMeshLambertMaterial) {
    const emissive = lm.emissive.getHex() !== 0
    const sm = new THREE.MeshStandardMaterial({
      color: lm.color,
      map: lm.map,
      vertexColors: lm.vertexColors,
      transparent: lm.transparent,
      opacity: lm.opacity,
      emissive: lm.emissive,
      emissiveIntensity: emissive ? 2.2 : 1, // lamps, neon and signals push past the bloom threshold
      roughness: 0.72,
      metalness: 0,
      side: lm.side,
    })
    if (lm.map) {
      sharpen(lm.map)
      const orm = ormFrom(lm.map)
      if (orm) {
        sm.roughness = 1
        sm.metalness = 1
        sm.roughnessMap = orm
        sm.metalnessMap = orm
      }
    }
    if (lm.transparent && !lm.map) {
      // tinted glass
      sm.roughness = 0.05
      sm.metalness = 0.2
      sm.depthWrite = false
    }
    out = sm
  } else if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
    const map = (m as THREE.MeshStandardMaterial).map
    if (map) sharpen(map)
  }
  converted.set(m, out)
  return out
}

/** Convert every mesh under root (shared materials are converted once). Outlines are hidden. */
export function hdify(root: THREE.Object3D, renderer?: THREE.WebGLRenderer) {
  if (renderer) anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    if ((o as THREE.LineSegments).isLineSegments) o.visible = false // pixel outlines are for the low-res look
    else if (mesh.isMesh) {
      if (o.name === 'water') return
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(convert) : convert(mesh.material)
    }
  })
}

// ---------- water ----------
export function waterNormals() {
  const S = 256
  const c = document.createElement('canvas')
  c.width = c.height = S
  const ctx = c.getContext('2d')!
  const img = ctx.createImageData(S, S)
  // sum of tiling sine waves -> height field -> normals
  const h = (x: number, y: number) => {
    const u = (x / S) * Math.PI * 2
    const v = (y / S) * Math.PI * 2
    return Math.sin(u * 3 + v * 2) * 0.5 + Math.sin(u * 5 - v * 4 + 1.3) * 0.3 + Math.sin(u * 9 + v * 7 + 0.7) * 0.15 + Math.sin(-u * 13 + v * 11) * 0.08
  }
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const dx = h(x + 1, y) - h(x - 1, y)
      const dy = h(x, y + 1) - h(x, y - 1)
      const n = new THREE.Vector3(-dx * 2.2, -dy * 2.2, 1).normalize()
      const i = (y * S + x) * 4
      img.data[i] = (n.x * 0.5 + 0.5) * 255
      img.data[i + 1] = (n.y * 0.5 + 0.5) * 255
      img.data[i + 2] = (n.z * 0.5 + 0.5) * 255
      img.data[i + 3] = 255
    }
  ctx.putImageData(img, 0, 0)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(90, 90)
  t.anisotropy = anisotropy
  return t
}

/** Glossy animated sea. Returns an updater to call every frame. */
export function hdWater(root: THREE.Object3D) {
  const w = root.getObjectByName('water') as THREE.Mesh | undefined
  if (!w) return () => {}
  const normalMap = waterNormals()
  const m = new THREE.MeshStandardMaterial({
    color: 0x0f6f8c,
    roughness: 0.06,
    metalness: 0.1,
    normalMap,
    normalScale: new THREE.Vector2(0.35, 0.35),
    transparent: true,
    opacity: 0.92,
  })
  w.material = m
  return (t: number) => {
    normalMap.offset.set(t * 0.004, t * 0.0025)
  }
}

// ---------- sky ----------
/** Equirectangular sky (zenith blue -> pale horizon, warm sun glow) used as background + reflections. */
export function skyTexture(sunDir: THREE.Vector3, zenith = '#3f8fd8', horizon = '#cfe9f5', ground = '#8fb7c4') {
  const W = 1024
  const H = 512
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d')!
  const g = ctx.createLinearGradient(0, 0, 0, H)
  g.addColorStop(0, zenith)
  g.addColorStop(0.32, '#7db8e6')
  g.addColorStop(0.49, horizon)
  g.addColorStop(0.5, horizon)
  g.addColorStop(0.56, ground)
  g.addColorStop(1, '#4d7d8c')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
  // soft clouds near the horizon
  let s = 7
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  ctx.fillStyle = 'rgba(255,255,255,0.28)'
  for (let i = 0; i < 70; i++) {
    const x = r() * W
    const y = H * (0.3 + r() * 0.16)
    ctx.beginPath()
    ctx.ellipse(x, y, 30 + r() * 70, 6 + r() * 10, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  // sun: u = atan2(z, x)/2pi + .5, v = asin(y)/pi + .5 (three's equirect lookup), canvas y is flipped
  const d = sunDir.clone().normalize()
  const u = Math.atan2(d.z, d.x) / (Math.PI * 2) + 0.5
  const v = Math.asin(d.y) / Math.PI + 0.5
  const sx = u * W
  const sy = (1 - v) * H
  for (const off of [-W, 0, W]) {
    const glow = ctx.createRadialGradient(sx + off, sy, 0, sx + off, sy, 140)
    glow.addColorStop(0, 'rgba(255,250,235,1)')
    glow.addColorStop(0.06, 'rgba(255,244,214,0.95)')
    glow.addColorStop(0.25, 'rgba(255,226,170,0.35)')
    glow.addColorStop(1, 'rgba(255,226,170,0)')
    ctx.fillStyle = glow
    ctx.fillRect(sx + off - 140, sy - 140, 280, 280)
  }
  const t = new THREE.CanvasTexture(c)
  t.mapping = THREE.EquirectangularReflectionMapping
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

/** Replace a view's studio environment with an outdoor sky; returns the sky texture (also the background). */
export function applySky(renderer: THREE.WebGLRenderer, scene: THREE.Scene, sunDir: THREE.Vector3) {
  const sky = skyTexture(sunDir)
  const pmrem = new THREE.PMREMGenerator(renderer)
  const env = pmrem.fromEquirectangular(sky).texture
  pmrem.dispose()
  scene.environment?.dispose()
  scene.environment = env
  scene.background = sky
  return sky
}
