// Procedural textures and the shared PBR material library for the premium house interior.
// Everything is drawn in code (no downloads) with a seeded RNG, so every load looks identical.
// Colour maps are tagged sRGB; data maps (roughness / height) stay NoColorSpace.
import * as THREE from 'three'
import { rng } from './kit'

// ---------- noise ----------
function hash(x: number, y: number, s: number) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}
/** Value noise that tiles with integer periods px, py (so repeating textures have no seams).
 *  Returns a sampler bound to a pre-hashed lattice, so each sample is four array reads. */
function tiled(px: number, py: number, s = 0) {
  px = Math.max(1, Math.round(px))
  py = Math.max(1, Math.round(py))
  const L = new Float32Array(px * py)
  for (let j = 0; j < py; j++) for (let i = 0; i < px; i++) L[j * px + i] = hash(i, j, s)
  return (x: number, y: number) => {
    const xi = Math.floor(x)
    const yi = Math.floor(y)
    const xf = x - xi
    const yf = y - yi
    const u = xf * xf * (3 - 2 * xf)
    const v = yf * yf * (3 - 2 * yf)
    let x0 = xi % px
    if (x0 < 0) x0 += px
    let y0 = yi % py
    if (y0 < 0) y0 += py
    const x1 = x0 + 1 === px ? 0 : x0 + 1
    const r0 = y0 * px
    const r1 = (y0 + 1 === py ? 0 : y0 + 1) * px
    const a = L[r0 + x0]
    const b = L[r0 + x1]
    const c = L[r1 + x0]
    const d = L[r1 + x1]
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
  }
}

// ---------- canvas helpers ----------
type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => void
function canvas(w: number, h: number, draw: Draw) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')!
  draw(ctx, w, h)
  return c
}
function toTex(c: HTMLCanvasElement, srgb: boolean, repeat = true) {
  const t = new THREE.CanvasTexture(c)
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = 8
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.magFilter = THREE.LinearFilter
  return t
}
/** Fill an ImageData pixel by pixel. */
function pixels(ctx: CanvasRenderingContext2D, w: number, h: number, f: (x: number, y: number, out: number[]) => void) {
  const img = ctx.createImageData(w, h)
  const d = img.data
  const out = [0, 0, 0, 255]
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      out[3] = 255
      f(x, y, out)
      const i = (y * w + x) * 4
      d[i] = out[0]
      d[i + 1] = out[1]
      d[i + 2] = out[2]
      d[i + 3] = out[3]
    }
  ctx.putImageData(img, 0, 0)
}
const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v)

// ---------- floor: honey-oak planks (colour + packed height/roughness) ----------
export const FLOOR_TILE = 3.6 // metres covered by one texture tile
function floorMaps() {
  const W = 1024
  const rows = 20 // 0.18 m planks
  const pw = W / rows
  const r = rng(11)
  // per row: seam positions (tile fractions) and per-plank looks; rows wrap so the tile repeats
  const rowPlank: Int16Array[] = []
  const rowSeamD: Float32Array[] = []
  const rowWob: Float32Array[] = []
  const nWob = tiled(6, 1000, 7)
  const nKnot = tiled(10, rows * 2, 9)
  const nFine = tiled(48, 700, 3)
  const tone: number[][] = []
  const warm: number[][] = []
  const rough: number[][] = []
  for (let y = 0; y < rows; y++) {
    const seams: number[] = []
    let p = r()
    const start = p
    while (p < start + 1 - 0.3) {
      seams.push(p % 1)
      p += 0.33 + r() * 0.33
    }
    seams.sort((a, b) => a - b)
    const ids = new Int16Array(W)
    const dist = new Float32Array(W)
    for (let x = 0; x < W; x++) {
      const f = x / W
      let i = 0
      while (i < seams.length && seams[i] <= f) i++
      ids[x] = i % seams.length
      let dm = 1e9
      for (const s of seams) {
        const dd = Math.abs(f - s) * W
        dm = Math.min(dm, dd, W - dd)
      }
      dist[x] = dm
    }
    rowPlank.push(ids)
    rowSeamD.push(dist)
    // grain wobble varies slowly along a plank: precompute per row instead of per pixel
    const wob = new Float32Array(W)
    for (let x = 0; x < W; x++) wob[x] = nWob((x / W) * 6 + y * 17 + ids[x] * 5, y * 0.37) * 3.2 + (nKnot((x / W) * 10, y * 2) > 0.8 ? 1.5 : 0)
    rowWob.push(wob)
    tone.push(seams.map(() => 0.86 + r() * 0.24))
    warm.push(seams.map(() => (r() - 0.5) * 0.08))
    rough.push(seams.map(() => 0.34 + r() * 0.2))
  }
  const data = canvas(W, W, () => {})
  const dctx = data.getContext('2d')!
  const dimg = dctx.createImageData(W, W)
  const color = canvas(W, W, (ctx) => {
    pixels(ctx, W, W, (x, y, out) => {
      const row = Math.floor(y / pw)
      const yIn = y - row * pw
      const id = rowPlank[row][x]
      const f = x / W
      const k = row * 17 + id * 5
      const stripe = 0.5 + 0.5 * Math.sin((yIn / pw) * 9 + rowWob[row][x] * (1 + yIn / pw) + k)
      const fine = nFine(f * 48, (y / W) * 700)
      let m = tone[row][id] * (0.86 + 0.14 * stripe) * (0.92 + 0.16 * fine)
      // seams and a soft micro-bevel
      const ds = Math.min(yIn, pw - yIn, rowSeamD[row][x])
      const bevel = ds < 1.2 ? 0.42 : ds < 3.5 ? 0.82 + 0.05 * ds : 1
      m *= bevel
      const wm = warm[row][id]
      out[0] = clamp255(198 * m * (1 + wm))
      out[1] = clamp255(151 * m)
      out[2] = clamp255(104 * m * (1 - wm * 1.5))
      const i = (y * W + x) * 4
      dimg.data[i] = clamp255(ds < 1.2 ? 0 : ds < 3.5 ? 120 + ds * 38 : 255) // R: height (bump)
      dimg.data[i + 1] = clamp255((rough[row][id] + (fine - 0.5) * 0.14 + (ds < 2 ? 0.25 : 0)) * 255) // G: roughness
      dimg.data[i + 2] = 0
      dimg.data[i + 3] = 255
    })
  })
  dctx.putImageData(dimg, 0, 0)
  return { color: toTex(color, true), data: toTex(data, false) }
}

// ---------- furniture wood ----------
function woodTex(base: [number, number, number], seed: number, rings = 7) {
  const W = 512
  const nWob = tiled(3, 4, seed)
  const nFine = tiled(24, 380, seed + 2)
  return toTex(
    canvas(W, W, (ctx) =>
      pixels(ctx, W, W, (x, y, out) => {
        const u = x / W
        const v = y / W
        const wob = nWob(u * 3, v * 4) * 2.6
        const s = 0.5 + 0.5 * Math.sin((v * rings + wob) * Math.PI * 2)
        const fine = nFine(u * 24, v * 380)
        const m = (0.8 + 0.2 * Math.pow(s, 1.6)) * (0.9 + 0.2 * fine)
        out[0] = clamp255(base[0] * m)
        out[1] = clamp255(base[1] * m)
        out[2] = clamp255(base[2] * m)
      }),
    ),
    true,
  )
}

// ---------- plaster ----------
function plasterTex() {
  const W = 512
  const nA = tiled(6, 6, 21)
  const nB = tiled(48, 48, 22)
  return toTex(
    canvas(W, W, (ctx) =>
      pixels(ctx, W, W, (x, y, out) => {
        const u = x / W
        const v = y / W
        const n = 0.952 + 0.03 * nA(u * 6, v * 6) + 0.018 * nB(u * 48, v * 48)
        out[0] = out[1] = out[2] = clamp255(n * 255)
      }),
    ),
    true,
  )
}

// ---------- marble with veins ----------
function marbleTex() {
  const W = 1024
  const r = rng(31)
  const c = canvas(W, W, (ctx) => {
    ctx.fillStyle = '#ece9e4'
    ctx.fillRect(0, 0, W, W)
    for (let i = 0; i < 46; i++) {
      const x = r() * W
      const y = r() * W
      const rad = 60 + r() * 220
      const g = ctx.createRadialGradient(x, y, 0, x, y, rad)
      g.addColorStop(0, r() < 0.5 ? 'rgba(190,184,176,0.10)' : 'rgba(255,255,255,0.12)')
      g.addColorStop(1, 'rgba(190,184,176,0)')
      ctx.fillStyle = g
      ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2)
    }
    const vein = (width: number, color: string, blur: number) => {
      ctx.filter = blur > 0 ? `blur(${blur}px)` : 'none'
      ctx.strokeStyle = color
      ctx.lineWidth = width
      ctx.lineCap = 'round'
      ctx.beginPath()
      let x = r() * W
      let y = -20
      let a = 0.6 + r() * 0.8
      ctx.moveTo(x, y)
      while (y < W + 20 && x > -40 && x < W + 40) {
        a += (r() - 0.5) * 0.5
        x += Math.cos(a) * 18
        y += Math.abs(Math.sin(a)) * 18 + 6
        ctx.lineTo(x, y)
      }
      ctx.stroke()
    }
    for (let i = 0; i < 7; i++) vein(5 + r() * 6, 'rgba(150,144,138,0.22)', 4)
    for (let i = 0; i < 12; i++) vein(1 + r() * 2.2, 'rgba(105,100,96,0.5)', 0.6)
    for (let i = 0; i < 6; i++) vein(1.2 + r() * 1.5, 'rgba(176,146,98,0.45)', 0.8)
    for (let i = 0; i < 20; i++) vein(0.6, 'rgba(120,115,110,0.35)', 0)
    ctx.filter = 'none'
  })
  return toTex(c, true)
}

// ---------- brushed-metal roughness streaks (data) ----------
function brushedTex() {
  const W = 256
  const nA = tiled(2, 160, 41)
  const nB = tiled(8, 512, 42)
  return toTex(
    canvas(W, W, (ctx) =>
      pixels(ctx, W, W, (x, y, out) => {
        const u = x / W
        const v = y / W
        const s = 0.26 + 0.1 * nA(u * 2, v * 160) + 0.05 * nB(u * 8, v * 512)
        out[0] = out[1] = out[2] = clamp255(s * 255)
      }),
    ),
    false,
  )
}

// ---------- berber wool rug ----------
function rugTex() {
  const W = 512
  const nW = tiled(W / 6, W / 6, 51)
  const c = canvas(W, W, (ctx) => {
    pixels(ctx, W, W, (x, y, out) => {
      const n = 0.9 + 0.07 * nW(x / 6, y / 6) + 0.05 * hash(x, y, 52)
      out[0] = clamp255(236 * n)
      out[1] = clamp255(228 * n)
      out[2] = clamp255(214 * n)
    })
    ctx.strokeStyle = 'rgba(52,46,42,0.78)'
    ctx.lineWidth = 4
    const m = 46
    ctx.strokeRect(m - 18, m - 18, W - 2 * (m - 18), W - 2 * (m - 18))
    ctx.lineWidth = 2
    ctx.strokeRect(m - 8, m - 8, W - 2 * (m - 8), W - 2 * (m - 8))
    ctx.lineWidth = 3.2
    ctx.beginPath()
    const step = 70
    for (let k = -W; k < 2 * W; k += step) {
      ctx.moveTo(k, m)
      ctx.lineTo(k + (W - 2 * m), W - m)
      ctx.moveTo(k + (W - 2 * m), m)
      ctx.lineTo(k, W - m)
    }
    ctx.save()
    ctx.beginPath()
    ctx.rect(m, m, W - 2 * m, W - 2 * m)
    ctx.clip()
    ctx.beginPath()
    for (let k = -W; k < 2 * W; k += step) {
      ctx.moveTo(k, m)
      ctx.lineTo(k + (W - 2 * m), W - m)
      ctx.moveTo(k + (W - 2 * m), m)
      ctx.lineTo(k, W - m)
    }
    ctx.stroke()
    ctx.restore()
  })
  return toTex(c, true, false)
}

// ---------- tropical ocean view (backlit window) ----------
function viewTex() {
  const W = 1024
  const H = 512
  const r = rng(61)
  const hz = H * 0.5 // horizon
  const c = canvas(W, H, (ctx) => {
    const sky = ctx.createLinearGradient(0, 0, 0, hz)
    sky.addColorStop(0, '#3f9fdc')
    sky.addColorStop(0.6, '#8fd0f0')
    sky.addColorStop(1, '#d6f1f8')
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, W, hz)
    // sun glow
    const sun = ctx.createRadialGradient(W * 0.68, H * 0.16, 0, W * 0.68, H * 0.16, 190)
    sun.addColorStop(0, 'rgba(255,253,240,0.95)')
    sun.addColorStop(0.12, 'rgba(255,248,220,0.7)')
    sun.addColorStop(1, 'rgba(255,248,220,0)')
    ctx.fillStyle = sun
    ctx.fillRect(0, 0, W, hz)
    // soft cumulus
    for (let i = 0; i < 9; i++) {
      const cx = r() * W
      const cy = H * (0.12 + r() * 0.26)
      for (let k = 0; k < 7; k++) {
        const x = cx + (r() - 0.5) * 120
        const y = cy + (r() - 0.5) * 22
        const rad = 22 + r() * 34
        const g = ctx.createRadialGradient(x, y, 0, x, y, rad)
        g.addColorStop(0, 'rgba(255,255,255,0.8)')
        g.addColorStop(1, 'rgba(255,255,255,0)')
        ctx.fillStyle = g
        ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2)
      }
    }
    // distant island
    ctx.fillStyle = '#5f8f8a'
    ctx.beginPath()
    ctx.moveTo(W * 0.12, hz)
    ctx.quadraticCurveTo(W * 0.2, hz - 26, W * 0.3, hz - 8)
    ctx.quadraticCurveTo(W * 0.34, hz - 4, W * 0.38, hz)
    ctx.fill()
    // ocean
    const sea = ctx.createLinearGradient(0, hz, 0, H * 0.84)
    sea.addColorStop(0, '#1d6fa8')
    sea.addColorStop(0.45, '#1f9fbf')
    sea.addColorStop(1, '#45d3cf')
    ctx.fillStyle = sea
    ctx.fillRect(0, hz, W, H * 0.84 - hz)
    // glints
    for (let i = 0; i < 260; i++) {
      const y = hz + Math.pow(r(), 1.6) * (H * 0.34)
      const x = r() * W
      const near = (x - W * 0.68) / W
      ctx.fillStyle = `rgba(255,255,255,${0.15 + 0.45 * Math.exp(-near * near * 30) * r()})`
      ctx.fillRect(x, y, 6 + r() * 26, 1.5)
    }
    // surf + sand
    ctx.fillStyle = 'rgba(255,255,255,0.75)'
    ctx.fillRect(0, H * 0.835, W, 5)
    const sand = ctx.createLinearGradient(0, H * 0.84, 0, H)
    sand.addColorStop(0, '#e8d6b0')
    sand.addColorStop(1, '#f4e6c6')
    ctx.fillStyle = sand
    ctx.fillRect(0, H * 0.845, W, H)
    // palm silhouettes
    const palm = (bx: number, h: number, lean: number) => {
      const tx = bx + lean
      const ty = H - h
      ctx.strokeStyle = '#3d3a2c'
      ctx.lineWidth = 9
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(bx, H + 4)
      ctx.quadraticCurveTo(bx + lean * 0.2, H - h * 0.5, tx, ty)
      ctx.stroke()
      ctx.fillStyle = '#1f4b37'
      for (let k = 0; k < 9; k++) {
        const a = (k / 9) * Math.PI * 2 + r() * 0.3
        const L = 80 + r() * 50
        const ex = tx + Math.cos(a) * L
        const ey = ty + Math.sin(a) * L * 0.45 + L * 0.25
        ctx.beginPath()
        ctx.moveTo(tx, ty)
        ctx.quadraticCurveTo((tx + ex) / 2 + Math.sin(a) * 14, (ty + ey) / 2 - 28, ex, ey)
        ctx.quadraticCurveTo((tx + ex) / 2 - Math.sin(a) * 10, (ty + ey) / 2 - 8, tx, ty)
        ctx.fill()
      }
      ctx.fillStyle = '#3b2f22'
      ctx.beginPath()
      ctx.arc(tx, ty + 4, 9, 0, Math.PI * 2)
      ctx.fill()
    }
    palm(W * 0.04, H * 0.82, 40)
    palm(W * 0.47, H * 0.62, -30)
    palm(W * 0.52, H * 0.7, 46)
    palm(W * 0.95, H * 0.86, -50)
  })
  const t = toTex(c, true, false)
  return t
}

// ---------- art prints atlas (left: abstract, top-right: sunset, bottom-right: chart poster) ----------
function artTex() {
  const W = 1024
  const H = 512
  const c = canvas(W, H, (ctx) => {
    // A: abstract arches 512x512
    ctx.fillStyle = '#efe7da'
    ctx.fillRect(0, 0, 512, 512)
    ctx.fillStyle = '#c8714c'
    ctx.beginPath()
    ctx.arc(190, 330, 130, Math.PI, 0)
    ctx.lineTo(320, 470)
    ctx.lineTo(60, 470)
    ctx.fill()
    ctx.fillStyle = '#6f8f7a'
    ctx.beginPath()
    ctx.arc(330, 250, 95, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#e3b65a'
    ctx.fillRect(250, 360, 190, 110)
    ctx.strokeStyle = '#2b2a28'
    ctx.lineWidth = 5
    ctx.beginPath()
    ctx.arc(150, 150, 60, 0.2, Math.PI * 1.3)
    ctx.stroke()
    // B: minimal sunset 512x256
    const g = ctx.createLinearGradient(0, 0, 0, 256)
    g.addColorStop(0, '#f6c28b')
    g.addColorStop(0.55, '#f08a5d')
    g.addColorStop(0.56, '#2f6f8f')
    g.addColorStop(1, '#1d3f5a')
    ctx.fillStyle = g
    ctx.fillRect(512, 0, 512, 256)
    ctx.fillStyle = '#fff1c9'
    ctx.beginPath()
    ctx.arc(768, 140, 46, Math.PI, 0)
    ctx.fill()
    // C: chart poster 512x256
    ctx.fillStyle = '#14202c'
    ctx.fillRect(512, 256, 512, 256)
    ctx.strokeStyle = '#3fe08f'
    ctx.lineWidth = 6
    ctx.beginPath()
    const pts = [470, 440, 452, 400, 412, 380, 330, 350, 300, 290]
    pts.forEach((y, i) => (i ? ctx.lineTo(560 + i * 44, y) : ctx.moveTo(560, y)))
    ctx.stroke()
    ctx.fillStyle = '#f2c230'
    ctx.font = 'bold 34px "Arial Black", sans-serif'
    ctx.fillText('HODL', 560, 316)
  })
  return toTex(c, true, false)
}

// ---------- the PC monitor: live price chart ----------
export const SCREEN_W = 600
export const SCREEN_H = 250
export function drawScreen(ctx: CanvasRenderingContext2D, series: number[], t: number) {
  const W = SCREEN_W
  const H = SCREEN_H
  const bg = ctx.createLinearGradient(0, 0, 0, H)
  bg.addColorStop(0, '#0b1424')
  bg.addColorStop(1, '#0a1a2c')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = '#12223a'
  ctx.fillRect(0, 0, W, 36)
  ctx.fillStyle = '#b8cce0'
  ctx.font = 'bold 18px "Arial", sans-serif'
  ctx.textBaseline = 'middle'
  ctx.fillText('BTC / USD  ·  BETROPOLIS MARKETS', 14, 18)
  const last = series[series.length - 1]
  const first = series[0]
  ctx.fillStyle = last >= first ? '#46f29a' : '#ff6b7a'
  ctx.textAlign = 'right'
  ctx.fillText('$' + Math.round(last).toLocaleString('en-US'), W - 14, 18)
  ctx.textAlign = 'left'
  // live dot
  ctx.fillStyle = `rgba(255,90,110,${0.5 + 0.5 * Math.sin(t * 5)})`
  ctx.beginPath()
  ctx.arc(W - 150, 18, 5, 0, Math.PI * 2)
  ctx.fill()
  // grid
  const top = 50
  const bot = H - 46
  const left = 12
  const right = W - 12
  ctx.strokeStyle = 'rgba(120,160,200,0.12)'
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let y = top; y <= bot; y += 34) {
    ctx.moveTo(left, y)
    ctx.lineTo(right, y)
  }
  for (let x = left; x <= right; x += 48) {
    ctx.moveTo(x, top)
    ctx.lineTo(x, bot)
  }
  ctx.stroke()
  // series
  let lo = Infinity
  let hi = -Infinity
  for (const v of series) {
    lo = Math.min(lo, v)
    hi = Math.max(hi, v)
  }
  const span = Math.max(1, hi - lo)
  const px = (i: number) => left + (i / (series.length - 1)) * (right - left)
  const py = (v: number) => bot - ((v - lo) / span) * (bot - top - 8) - 4
  const area = ctx.createLinearGradient(0, top, 0, bot)
  area.addColorStop(0, 'rgba(70,242,154,0.32)')
  area.addColorStop(1, 'rgba(70,242,154,0)')
  ctx.fillStyle = area
  ctx.beginPath()
  ctx.moveTo(px(0), bot)
  series.forEach((v, i) => ctx.lineTo(px(i), py(v)))
  ctx.lineTo(px(series.length - 1), bot)
  ctx.fill()
  ctx.strokeStyle = '#46f29a'
  ctx.lineWidth = 3
  ctx.lineJoin = 'round'
  ctx.beginPath()
  series.forEach((v, i) => (i ? ctx.lineTo(px(i), py(v)) : ctx.moveTo(px(i), py(v))))
  ctx.stroke()
  ctx.fillStyle = '#d8ffe9'
  ctx.beginPath()
  ctx.arc(px(series.length - 1), py(last), 5, 0, Math.PI * 2)
  ctx.fill()
  // yes / no buttons
  ctx.fillStyle = '#17734d'
  ctx.fillRect(left, H - 36, 170, 26)
  ctx.fillStyle = '#7a2636'
  ctx.fillRect(left + 180, H - 36, 170, 26)
  ctx.fillStyle = '#e6fff2'
  ctx.font = 'bold 15px "Arial", sans-serif'
  ctx.fillText('YES  62¢', left + 14, H - 23)
  ctx.fillText('NO  38¢', left + 194, H - 23)
  ctx.fillStyle = '#7d93ab'
  ctx.fillText('BTC > $100k by Friday?', left + 370, H - 23)
}

export interface HouseTextures {
  floor: THREE.Texture
  floorData: THREE.Texture
  plaster: THREE.Texture
  walnut: THREE.Texture
  oak: THREE.Texture
  marble: THREE.Texture
  brushed: THREE.Texture
  rug: THREE.Texture
  view: THREE.Texture
  art: THREE.Texture
  screen: THREE.CanvasTexture
  screenCtx: CanvasRenderingContext2D
}

export function makeHouseTextures(): HouseTextures {
  const f = floorMaps()
  const sc = canvas(SCREEN_W, SCREEN_H, () => {})
  const screen = new THREE.CanvasTexture(sc)
  screen.colorSpace = THREE.SRGBColorSpace
  screen.anisotropy = 8
  return {
    floor: f.color,
    floorData: f.data,
    plaster: plasterTex(),
    walnut: woodTex([112, 72, 46], 71, 6),
    oak: woodTex([206, 168, 122], 81, 8),
    marble: marbleTex(),
    brushed: brushedTex(),
    rug: rugTex(),
    view: viewTex(),
    art: artTex(),
    screen,
    screenCtx: sc.getContext('2d')!,
  }
}

const lin = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace)

/** Shared material library. userData.noShadow = don't cast; userData.noReceive = don't receive. */
export function makeHouseMaterials(t: HouseTextures) {
  const flag = <M extends THREE.Material>(m: M, noShadow = false, noReceive = false) => {
    m.userData.noShadow = noShadow
    m.userData.noReceive = noReceive
    return m
  }
  return {
    floor: flag(
      new THREE.MeshPhysicalMaterial({ map: t.floor, roughnessMap: t.floorData, bumpMap: t.floorData, bumpScale: 0.8, roughness: 1, clearcoat: 0.55, clearcoatRoughness: 0.12 }),
      true,
    ),
    plasterWarm: new THREE.MeshStandardMaterial({ map: t.plaster, color: 0xe2d9cd, roughness: 0.93 }),
    plasterSage: new THREE.MeshStandardMaterial({ map: t.plaster, color: 0xc2cdbd, roughness: 0.93 }),
    walnut: new THREE.MeshStandardMaterial({ map: t.walnut, roughness: 0.4 }),
    oak: new THREE.MeshStandardMaterial({ map: t.oak, roughness: 0.48 }),
    marble: new THREE.MeshPhysicalMaterial({ map: t.marble, roughness: 0.16, clearcoat: 0.35, clearcoatRoughness: 0.08 }),
    // conductors: metalness 1, colour = measured F0 (linear), finish lives in roughness variation
    steel: new THREE.MeshPhysicalMaterial({ color: lin(0.56, 0.57, 0.58), metalness: 1, roughness: 1, roughnessMap: t.brushed, anisotropy: 0.7 }),
    chrome: new THREE.MeshStandardMaterial({ color: lin(0.55, 0.556, 0.554), metalness: 1, roughness: 0.07 }),
    brass: new THREE.MeshPhysicalMaterial({ color: lin(0.89, 0.72, 0.36), metalness: 1, roughness: 0.75, roughnessMap: t.brushed, anisotropy: 0.4 }),
    fabric: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.9, sheen: 0.7, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xd8d2c6) }),
    leather: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.35 }),
    matte: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 }),
    satin: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42 }),
    gloss: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.24, clearcoat: 0.6, clearcoatRoughness: 0.08 }),
    leaves: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide }),
    glass: flag(new THREE.MeshPhysicalMaterial({ color: 0xdff3f7, transparent: true, opacity: 0.14, roughness: 0.03, depthWrite: false }), true, true),
    view: flag(new THREE.MeshBasicMaterial({ map: t.view, color: lin(0.95, 0.95, 0.95) }), true, true),
    glow: flag(new THREE.MeshBasicMaterial({ vertexColors: true }), true, true), // HDR vertex colours: bulbs, LEDs, neon
    shade: new THREE.MeshStandardMaterial({ color: 0xf1e4cc, emissive: 0xffc98a, emissiveIntensity: 0.6, roughness: 0.9, side: THREE.DoubleSide }),
    tv: new THREE.MeshPhysicalMaterial({ color: 0x050608, roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.03 }),
    screen: flag(new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: t.screen, emissiveIntensity: 1.5, roughness: 0.25 }), true),
    rgb: flag(new THREE.MeshBasicMaterial({ color: 0xff00ff }), true, true),
    water: flag(new THREE.MeshStandardMaterial({ color: 0x8fe3ee, transparent: true, opacity: 0.32, emissive: 0x2bb3d0, emissiveIntensity: 0.35, roughness: 0.05, depthWrite: false }), true, true),
    art: new THREE.MeshStandardMaterial({ map: t.art, roughness: 0.6 }),
    rug: flag(new THREE.MeshStandardMaterial({ map: t.rug, vertexColors: true, roughness: 1 }), true),
    curtain: flag(
      new THREE.MeshStandardMaterial({ color: 0xf6f1e8, transparent: true, opacity: 0.62, side: THREE.DoubleSide, emissive: 0xfff3e0, emissiveIntensity: 0.12, roughness: 0.95, depthWrite: false }),
      true,
      true,
    ),
    bubble: flag(new THREE.MeshBasicMaterial({ color: 0xe8fbff, transparent: true, opacity: 0.5, depthWrite: false }), true, true),
  }
}
export type HouseMaterials = ReturnType<typeof makeHouseMaterials>
