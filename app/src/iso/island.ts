// The island's shape: one signed distance field (negative on land) shared by the walkable
// test (isLand), the terrain mesh (beaches, hills, the rocky peak, islets) and the sea shader
// (turquoise shallows and animated foam along the shore). The GLSL copy below must match coast().
import * as THREE from 'three'

// ---------- shape constants (metres) ----------
const MAIN = { hx: 112, hz: 78, r: 22 } // rounded rectangle around the street grid
const HILL = { x: 48, z: -116, rx: 58, rz: 34 } // the green headland behind downtown
const WHILL = { x: -62, z: -104, rx: 40, rz: 24 } // a smaller hill behind the north-west beach
export const ISLETS: [number, number, number][] = [
  [-152, 38, 9], [-142, -34, 6], [152, -18, 10], [138, 98, 7], [-64, 116, 8], [18, 128, 5], [170, -96, 12], [-120, -128, 7],
]

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
function sdRoundBox(x: number, z: number, hx: number, hz: number, r: number) {
  const qx = Math.abs(x) - hx + r
  const qz = Math.abs(z) - hz + r
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r
}
function smin(a: number, b: number, k: number) {
  const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1)
  return b + (a - b) * h - k * h * (1 - h)
}
const ellipse = (x: number, z: number, e: { x: number; z: number; rx: number; rz: number }) =>
  (Math.hypot((x - e.x) / e.rx, (z - e.z) / e.rz) - 1) * Math.min(e.rx, e.rz)
const wobble = (x: number, z: number) =>
  1.6 * Math.sin(x * 0.061 + 0.7) * Math.cos(z * 0.047 - 0.3) + 1.1 * Math.sin((x + z) * 0.093 + 2.1) + 0.6 * Math.sin(x * 0.21 - z * 0.17)

/** Signed distance to the coastline in metres: negative on land, positive at sea. */
export function coast(x: number, z: number) {
  let d = sdRoundBox(x, z, MAIN.hx, MAIN.hz, MAIN.r) + wobble(x, z)
  d = smin(d, ellipse(x, z, HILL), 14)
  d = smin(d, ellipse(x, z, WHILL), 12)
  for (const [ix, iz, ir] of ISLETS) d = Math.min(d, Math.hypot(x - ix, z - iz) - ir)
  return d
}

/** Height of the hills above the flat ground (0 outside them). */
export function hillHeight(x: number, z: number) {
  let h = 0
  const u = Math.hypot((x - HILL.x) / (HILL.rx - 3), (z - HILL.z) / (HILL.rz - 4))
  if (u < 1) {
    const k = 1 - u
    h += Math.pow(k, 1.25) * 33 + 3.6 * Math.sin(x * 0.15 + 1) * Math.sin(z * 0.13) * k
    h += 24 * Math.exp(-((x - 62) ** 2 + (z + 122) ** 2) / 80) // the rocky peak
    h += 7 * Math.exp(-((x - 30) ** 2 + (z + 118) ** 2) / 160)
  }
  const w = Math.hypot((x - WHILL.x) / (WHILL.rx - 3), (z - WHILL.z) / (WHILL.rz - 4))
  if (w < 1) h += Math.pow(1 - w, 1.35) * 15 + 1.5 * Math.sin(x * 0.2) * (1 - w)
  for (const [ix, iz, ir] of ISLETS) {
    const v = Math.hypot(x - ix, z - iz) / (ir * 0.8)
    if (v < 1) h += Math.pow(1 - v, 1.2) * ir * 0.55
  }
  return h
}

/** Terrain surface height (sand is flat at 0 until the last metre, then slopes under the sea). */
export function groundHeight(x: number, z: number) {
  const d = coast(x, z)
  const base = d < -1 ? 0 : d < 0.4 ? -((d + 1) / 1.4) * 0.6 : -0.6 - Math.min(d - 0.4, 8) * 0.3
  return base + (d < 2 ? hillHeight(x, z) : 0)
}

export const isHill = (x: number, z: number) => hillHeight(x, z) > 0.25
/** Walkable sand or city ground: on the main island, not on a hill slope. */
export const isGround = (x: number, z: number) => coast(x, z) < -1.2 && !isHill(x, z)

// ---------- terrain mesh ----------
const SAND = new THREE.Color(0xf2dcaa)
const WET = new THREE.Color(0xd9bb86)
const GRASS = new THREE.Color(0x6cbf4f)
const GRASS2 = new THREE.Color(0x4f9e3e)
const ROCK = new THREE.Color(0x8b8780)
const ROCK2 = new THREE.Color(0x6e6a66)

/** Faceted, vertex-coloured island terrain (beaches + hills + islets). Skips the area under the streets. */
export function terrainMesh() {
  const S = 2
  const X0 = -190, X1 = 190, Z0 = -175, Z1 = 142
  const nx = Math.round((X1 - X0) / S) + 1
  const nz = Math.round((Z1 - Z0) / S) + 1
  const H = new Float32Array(nx * nz)
  const D = new Float32Array(nx * nz)
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const x = X0 + i * S, z = Z0 + j * S
      D[j * nx + i] = coast(x, z)
      H[j * nx + i] = groundHeight(x, z)
    }
  const pos: number[] = []
  const col: number[] = []
  const c = new THREE.Color()
  const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), n = new THREE.Vector3()
  const colour = (x: number, y: number, z: number, d: number, slope: number) => {
    const hh = y
    if (hh > 0.35) {
      const g = 0.5 + 0.5 * Math.sin(x * 0.31 + z * 0.17) * Math.cos(z * 0.23)
      c.copy(GRASS).lerp(GRASS2, g)
      if (hh < 1.4) c.lerp(SAND, (1.4 - hh) / 1.05)
      const rock = clamp((slope - 0.45) * 4, 0, 1) + clamp((hh - 30) / 6, 0, 1)
      if (rock > 0) c.lerp(Math.sin(x * 0.7 + z) > 0 ? ROCK : ROCK2, clamp(rock, 0, 1))
    } else {
      c.copy(SAND)
      // grassy patches on the inland side of the beach, next to the coastal road
      const n = Math.sin(x * 0.09 + 1) * Math.sin(z * 0.11) + 0.5 * Math.sin(x * 0.23 + z * 0.19)
      const grass = clamp((n - 0.2) * 2.5, 0, 1) * clamp((-d - 7) / 3, 0, 1)
      if (grass > 0) c.lerp(GRASS, grass * 0.85)
      if (d > -4) c.lerp(WET, clamp((d + 4) / 4, 0, 1))
      c.offsetHSL(0, 0, 0.02 * Math.sin(x * 1.3 + z * 0.7))
    }
    return c
  }
  const tri = (a: number[], b: number[], cc: number[]) => {
    tmpA.set(b[0] - a[0], b[1] - a[1], b[2] - a[2])
    tmpB.set(cc[0] - a[0], cc[1] - a[1], cc[2] - a[2])
    n.crossVectors(tmpB, tmpA).normalize()
    const slope = 1 - Math.abs(n.y)
    const cx = (a[0] + b[0] + cc[0]) / 3, cy = (a[1] + b[1] + cc[1]) / 3, cz = (a[2] + b[2] + cc[2]) / 3
    colour(cx, cy, cz, coast(cx, cz), slope)
    for (const p of [a, b, cc]) {
      pos.push(p[0], p[1], p[2])
      col.push(c.r, c.g, c.b)
    }
  }
  for (let j = 0; j < nz - 1; j++)
    for (let i = 0; i < nx - 1; i++) {
      const k = j * nx + i
      const ds = [D[k], D[k + 1], D[k + nx], D[k + nx + 1]]
      if (Math.min(...ds) > 2.5) continue // open sea: the water plane covers it
      const x = X0 + i * S, z = Z0 + j * S
      if (Math.abs(x) < 94 && Math.abs(x + S) < 94 && Math.abs(z) < 59 && Math.abs(z + S) < 59) continue // under the streets
      const p00 = [x, H[k], z], p10 = [x + S, H[k + 1], z], p01 = [x, H[k + nx], z + S], p11 = [x + S, H[k + nx + 1], z + S]
      if ((i + j) % 2) {
        tri(p00, p01, p10)
        tri(p10, p01, p11)
      } else {
        tri(p00, p01, p11)
        tri(p00, p11, p10)
      }
    }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  geo.computeVertexNormals()
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, flatShading: true })
  const mesh = new THREE.Mesh(geo, m)
  mesh.receiveShadow = true
  mesh.userData.dynamic = true // keep it out of bakeStatic (it would drop the vertex colours)
  mesh.name = 'terrain'
  // the flat city floor under the street grid (sand colour, hidden by roads and blocks)
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(192, 122).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: SAND, roughness: 0.95 }))
  floor.position.y = -0.005
  floor.receiveShadow = true
  floor.userData.dynamic = true
  const g = new THREE.Group()
  g.add(mesh, floor)
  return g
}

// ---------- sea ----------
const GLSL_COAST = /* glsl */ `
float sdRoundBox(vec2 p, vec2 h, float r) { vec2 q = abs(p) - h + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
float smin(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
float ell(vec2 p, vec2 c, vec2 r) { return (length((p - c) / r) - 1.0) * min(r.x, r.y); }
float coast(vec2 p) {
  float w = 1.6 * sin(p.x * 0.061 + 0.7) * cos(p.y * 0.047 - 0.3) + 1.1 * sin((p.x + p.y) * 0.093 + 2.1) + 0.6 * sin(p.x * 0.21 - p.y * 0.17);
  float d = sdRoundBox(p, vec2(${MAIN.hx.toFixed(1)}, ${MAIN.hz.toFixed(1)}), ${MAIN.r.toFixed(1)}) + w;
  d = smin(d, ell(p, vec2(${HILL.x.toFixed(1)}, ${HILL.z.toFixed(1)}), vec2(${HILL.rx.toFixed(1)}, ${HILL.rz.toFixed(1)})), 14.0);
  d = smin(d, ell(p, vec2(${WHILL.x.toFixed(1)}, ${WHILL.z.toFixed(1)}), vec2(${WHILL.rx.toFixed(1)}, ${WHILL.rz.toFixed(1)})), 12.0);
  ${ISLETS.map(([x, z, r]) => `d = min(d, length(p - vec2(${x.toFixed(1)}, ${z.toFixed(1)})) - ${r.toFixed(1)});`).join('\n  ')}
  return d;
}`

/** Glossy sea: turquoise shallows fading to deep blue, animated foam bands on the shore. */
export function seaMesh(normalMap: THREE.Texture) {
  const uniforms = { uTime: { value: 0 }, uNight: { value: 0 } }
  normalMap.repeat.set(110, 110)
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.08, metalness: 0.05, normalMap, normalScale: new THREE.Vector2(0.3, 0.3) })
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms)
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWXZ = (modelMatrix * vec4(transformed, 1.0)).xz;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vWXZ;\nuniform float uTime;\nuniform float uNight;\nfloat vFoam;\n${GLSL_COAST}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          float d = coast(vWXZ);
          vec3 shallow = vec3(0.32, 0.86, 0.80);
          vec3 mid = vec3(0.07, 0.62, 0.72);
          vec3 deep = vec3(0.03, 0.30, 0.50);
          vec3 c = mix(shallow, mid, smoothstep(0.0, 9.0, d));
          c = mix(c, deep, smoothstep(8.0, 70.0, d));
          float n = sin(vWXZ.x * 0.37 + uTime * 0.6) * sin(vWXZ.y * 0.41 - uTime * 0.5);
          float edge = 1.0 - smoothstep(0.0, 1.6 + 0.5 * n, d);
          float band = smoothstep(0.55, 0.9, sin(d * 1.9 - uTime * 1.4 + n * 1.5)) * (1.0 - smoothstep(1.0, 6.5, d));
          vFoam = clamp(edge + band * 0.75, 0.0, 1.0);
          c = mix(c, vec3(0.96, 0.99, 1.0), vFoam);
          diffuseColor.rgb = c * mix(1.0, 0.55, uNight);
        }`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.9, vFoam);')
  }
  m.customProgramCacheKey = () => 'betropolis-sea'
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(1800, 1800).rotateX(-Math.PI / 2), m)
  sea.position.y = -0.45
  sea.receiveShadow = true
  sea.userData.dynamic = true
  sea.name = 'sea'
  return { sea, uniforms }
}
