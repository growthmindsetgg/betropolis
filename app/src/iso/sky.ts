// Day and night for the outdoor city: two painted equirectangular skies (each prefiltered once
// into a PMREM reflection map), a sky dome that cross-fades between them, and one blend function
// that moves sun, ambient, fog, exposure and bloom together. n = 0 is noon, n = 1 is night.
import * as THREE from 'three'
import type { IsoView } from './engine'

const W = 1024
const H = 512

function equirect(draw: (x: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas')
  c.width = W * 2 // painted in 1024 x 512 units at twice the resolution, so stars stay pin-sharp on the dome
  c.height = H * 2
  const x = c.getContext('2d')!
  x.scale(2, 2)
  draw(x)
  const t = new THREE.CanvasTexture(c)
  t.mapping = THREE.EquirectangularReflectionMapping
  t.colorSpace = THREE.SRGBColorSpace
  return t
}
/** Canvas position of a direction in three's equirect lookup (u = atan2(z, x)/2pi + .5, v = asin(y)/pi + .5). */
function at(d: THREE.Vector3) {
  const n = d.clone().normalize()
  return [(Math.atan2(n.z, n.x) / (Math.PI * 2) + 0.5) * W, (1 - (Math.asin(n.y) / Math.PI + 0.5)) * H]
}
function rand(seed: number) {
  let s = seed
  return () => ((s = (s * 16807) % 2147483647) / 2147483647)
}

export function daySky(sunDir: THREE.Vector3) {
  return equirect((x) => {
    const g = x.createLinearGradient(0, 0, 0, H)
    g.addColorStop(0, '#2f7fd0')
    g.addColorStop(0.3, '#6fb0e8')
    g.addColorStop(0.47, '#bfe2f5')
    g.addColorStop(0.5, '#dff1f8')
    g.addColorStop(0.53, '#9fd0e0')
    g.addColorStop(1, '#3f7f95')
    x.fillStyle = g
    x.fillRect(0, 0, W, H)
    // puffy cumulus near the horizon: clusters of soft circles, lit from above
    const r = rand(11)
    for (let i = 0; i < 26; i++) {
      const cx = r() * W
      const cy = H * (0.36 + r() * 0.1)
      const s = 14 + r() * 26
      for (let k = 0; k < 9; k++) {
        const px = cx + (r() - 0.5) * s * 4
        const py = cy - r() * s * 0.8
        const rr = s * (0.5 + r() * 0.7)
        const cg = x.createRadialGradient(px, py - rr * 0.3, 0, px, py, rr)
        cg.addColorStop(0, 'rgba(255,255,255,0.9)')
        cg.addColorStop(0.7, 'rgba(240,246,252,0.55)')
        cg.addColorStop(1, 'rgba(220,232,245,0)')
        x.fillStyle = cg
        x.fillRect(px - rr, py - rr, rr * 2, rr * 2)
      }
    }
    const [sx, sy] = at(sunDir)
    for (const off of [-W, 0, W]) {
      const glow = x.createRadialGradient(sx + off, sy, 0, sx + off, sy, 150)
      glow.addColorStop(0, 'rgba(255,252,240,1)')
      glow.addColorStop(0.06, 'rgba(255,246,220,0.95)')
      glow.addColorStop(0.3, 'rgba(255,230,180,0.3)')
      glow.addColorStop(1, 'rgba(255,230,180,0)')
      x.fillStyle = glow
      x.fillRect(sx + off - 150, sy - 150, 300, 300)
    }
  })
}

export const MOON_DIR = new THREE.Vector3(-0.55, 0.42, 0.72)
export function nightSky() {
  return equirect((x) => {
    const g = x.createLinearGradient(0, 0, 0, H)
    g.addColorStop(0, '#050a1f')
    g.addColorStop(0.3, '#0b1638')
    g.addColorStop(0.46, '#22305e')
    g.addColorStop(0.5, '#3b3f6e') // warm-violet city glow on the horizon
    g.addColorStop(0.53, '#141c3a')
    g.addColorStop(1, '#060a18')
    x.fillStyle = g
    x.fillRect(0, 0, W, H)
    const r = rand(5)
    for (let i = 0; i < 1400; i++) {
      const sx = r() * W
      const sy = r() * H * 0.47
      const b = r()
      x.fillStyle = `rgba(255,255,${220 + Math.round(r() * 35)},${0.25 + b * 0.75 * (1 - sy / (H * 0.5))})`
      x.fillRect(sx, sy, b > 0.94 ? 1 : 0.5, b > 0.94 ? 1 : 0.5)
    }
    const [mx, my] = at(MOON_DIR)
    const glow = x.createRadialGradient(mx, my, 0, mx, my, 120)
    glow.addColorStop(0, 'rgba(220,230,255,0.55)')
    glow.addColorStop(1, 'rgba(180,200,255,0)')
    x.fillStyle = glow
    x.fillRect(mx - 120, my - 120, 240, 240)
    x.fillStyle = '#f4f1e6'
    x.beginPath()
    x.arc(mx, my, 11, 0, Math.PI * 2)
    x.fill()
    x.fillStyle = 'rgba(180,180,170,0.35)'
    x.beginPath()
    x.arc(mx - 3, my - 2, 3, 0, Math.PI * 2)
    x.arc(mx + 4, my + 3, 2, 0, Math.PI * 2)
    x.fill()
  })
}

interface Preset {
  sun: number; sunC: THREE.Color; hemi: number; hemiS: THREE.Color; hemiG: THREE.Color
  env: number; fog: THREE.Color; fogNear: number; fogFar: number; exp: number; bloomT: number; bloomS: number; bloomR: number
}
const DAY: Preset = {
  sun: 2.9, sunC: new THREE.Color(0xfff1d6), hemi: 0.75, hemiS: new THREE.Color(0xdff3ff), hemiG: new THREE.Color(0x8a7a5a),
  env: 0.72, fog: new THREE.Color(0xcfe9f5), fogNear: 150, fogFar: 620, exp: 0.82, bloomT: 1.0, bloomS: 0.28, bloomR: 0.4,
}
const NIGHT: Preset = {
  sun: 0.45, sunC: new THREE.Color(0x9fb4ff), hemi: 0.32, hemiS: new THREE.Color(0x4a5a9a), hemiG: new THREE.Color(0x1a1a2a),
  env: 0.35, fog: new THREE.Color(0x141c3a), fogNear: 90, fogFar: 460, exp: 1.0, bloomT: 0.82, bloomS: 0.62, bloomR: 0.5,
}

/** Sky dome + presets for one view. Call set(n) whenever the time of day changes. */
export function cityDaylight(v: IsoView, sunDir: THREE.Vector3) {
  const day = daySky(sunDir)
  const nite = nightSky()
  const pmrem = new THREE.PMREMGenerator(v.renderer)
  const envDay = pmrem.fromEquirectangular(day).texture
  const envNight = pmrem.fromEquirectangular(nite).texture
  pmrem.dispose()
  v.scene.environment?.dispose()
  v.scene.environment = envDay
  v.scene.background = null
  const fog = new THREE.Fog(DAY.fog.getHex(), DAY.fogNear, DAY.fogFar)
  v.scene.fog = fog
  const uniforms = { tDay: { value: day }, tNight: { value: nite }, uNight: { value: 0 } }
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(800, 48, 24),
    new THREE.ShaderMaterial({
      uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize((modelMatrix * vec4(position, 1.0)).xyz - cameraPosition);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDay;
        uniform sampler2D tNight;
        uniform float uNight;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec2 uv = vec2(atan(d.z, d.x) * 0.15915494 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5);
          gl_FragColor = vec4(mix(texture2D(tDay, uv).rgb, texture2D(tNight, uv).rgb, uNight), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  )
  dome.name = 'skyDome'
  dome.renderOrder = -10
  dome.frustumCulled = false
  dome.onBeforeRender = (_r, _s, cam) => dome.position.copy(cam.position)
  v.scene.add(dome)

  const c = new THREE.Color()
  const set = (n: number) => {
    const k = n * n * (3 - 2 * n) // smoothstep
    const L = (a: number, b: number) => a + (b - a) * k
    v.sun.intensity = L(DAY.sun, NIGHT.sun)
    v.sun.color.copy(DAY.sunC).lerp(NIGHT.sunC, k)
    v.hemi.intensity = L(DAY.hemi, NIGHT.hemi)
    v.hemi.color.copy(DAY.hemiS).lerp(NIGHT.hemiS, k)
    v.hemi.groundColor.copy(DAY.hemiG).lerp(NIGHT.hemiG, k)
    v.scene.environment = k < 0.5 ? envDay : envNight
    v.scene.environmentIntensity = L(DAY.env, NIGHT.env)
    fog.color.copy(c.copy(DAY.fog).lerp(NIGHT.fog, k))
    fog.near = L(DAY.fogNear, NIGHT.fogNear)
    fog.far = L(DAY.fogFar, NIGHT.fogFar)
    v.renderer.toneMappingExposure = L(DAY.exp, NIGHT.exp)
    if (v.bloom) {
      v.bloom.threshold = L(DAY.bloomT, NIGHT.bloomT)
      v.bloom.strength = L(DAY.bloomS, NIGHT.bloomS)
      v.bloom.radius = L(DAY.bloomR, NIGHT.bloomR)
    }
    uniforms.uNight.value = k
    return k
  }
  const dispose = () => {
    v.scene.remove(dome)
    dome.geometry.dispose()
    ;(dome.material as THREE.Material).dispose()
    day.dispose()
    nite.dispose()
    envDay.dispose()
    envNight.dispose()
    if (v.scene.environment === envDay || v.scene.environment === envNight) v.scene.environment = null
  }
  return { set, fog, dispose }
}
