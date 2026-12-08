// 3D interiors for the walk-in shops (docs/WALK-IN-PLACES.md 5.2b), shown behind each shop's panel.
// Every room is one box (open at the front, where the camera stands) roughly 12 x 7.5 m, floor at y = 0,
// x from -6 to 6, z from -4.5 (back wall) to 3 (open front). The things on display are the real items
// for sale (OUTFITS, HATS, CARS, FOODS). Static parts are baked into a few merged meshes; shopkeepers,
// cars, hats and screens stay live.
import * as THREE from 'three'
import { CARS, FOODS, HATS, Look, OUTFITS } from '../game/state'
import { collapsePlain, plainMat } from './cityKit'
import { bakeStatic, rng } from './kit'
import { hatOnly } from './models'
import { bakedCar } from './props'

export type ShopRoomId = 'clothing' | 'dealership' | 'bar' | 'burger' | 'mart'
export const SHOP_ROOMS: ShopRoomId[] = ['clothing', 'burger', 'mart', 'dealership', 'bar']

type V3 = [number, number, number]
export interface Keeper {
  name: string
  look: Look
  /** Recolour the GLB body's materials by name (Suit, Red_Dark, LightBrown, Purple, LightBlue). */
  tint?: Record<string, string>
  x: number
  z: number
  ry?: number // default: face the camera
}
export interface Mood {
  bg: number
  hemi: number
  sky: number
  ground: number
  sun: number
  sunColor: number
  env: number
  exposure: number
  bloom: number
  threshold: number
  lamps?: { x: number; y: number; z: number; color: number; power: number; dist: number }[]
}
export interface ShopScene {
  root: THREE.Group
  keepers: Keeper[]
  cam: { pos: V3; look: V3; fov: number }
  /** Points that must stay on screen (keeper heads, displays): checked in dev. */
  focus: V3[]
  mood: Mood
  /** Live objects tagged with userData.pick = item id (outfit, hat or car), for click-to-select. */
  picks: THREE.Object3D[]
  textures: THREE.Texture[]
  update?: (dt: number, t: number) => void
}

const X0 = -6
const X1 = 6
const Z0 = -4.5
const Z1 = 3
const H = 4.2

// ---------- a tiny builder: static parts get baked, live parts stay as they are ----------
class Build {
  stat = new THREE.Group()
  shell = new THREE.Group()
  live = new THREE.Group()
  textures: THREE.Texture[] = []
  picks: THREE.Object3D[] = []
  private glows = new Map<string, THREE.MeshStandardMaterial>()

  mat = (c: THREE.ColorRepresentation, rough = 0.7, metal = 0) => plainMat(c, rough, metal)
  glow(c: THREE.ColorRepresentation, k = 1.6) {
    const key = new THREE.Color(c).getHexString() + k
    let m = this.glows.get(key)
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: k, roughness: 0.4 })
      this.glows.set(key, m)
    }
    return m
  }
  private put(mesh: THREE.Mesh, into: THREE.Object3D) {
    mesh.castShadow = true
    mesh.receiveShadow = true
    into.add(mesh)
    return mesh
  }
  /** Box with its bottom at y. */
  box(w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, ry = 0, into: THREE.Object3D = this.stat) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m)
    mesh.position.set(x, y + h / 2, z)
    mesh.rotation.y = ry
    return this.put(mesh, into)
  }
  /** Cylinder with its bottom at y. */
  cyl(r: number, h: number, m: THREE.Material, x: number, y: number, z: number, seg = 14, rTop = r, into: THREE.Object3D = this.stat) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, r, h, seg), m)
    mesh.position.set(x, y + h / 2, z)
    return this.put(mesh, into)
  }
  ball(r: number, m: THREE.Material, x: number, y: number, z: number, into: THREE.Object3D = this.stat) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), m)
    mesh.position.set(x, y, z)
    return this.put(mesh, into)
  }
  /** Smooth, mip-mapped canvas texture. */
  tex(w: number, h: number, draw: (x: CanvasRenderingContext2D, w: number, h: number) => void, repeat?: [number, number]) {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    draw(c.getContext('2d')!, w, h)
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 8
    if (repeat) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping
      t.repeat.set(repeat[0], repeat[1])
    }
    this.textures.push(t)
    return t
  }
  texMat(t: THREE.Texture, rough = 0.7, glow = 0, metal = 0) {
    return new THREE.MeshStandardMaterial({ map: t, roughness: rough, metalness: metal, ...(glow ? { emissive: 0xffffff, emissiveMap: t, emissiveIntensity: glow } : {}) })
  }
  /** A flat panel facing +z (or rotated by ry) showing a canvas texture: signs, menus, screens. */
  panel(t: THREE.Texture, w: number, h: number, x: number, y: number, z: number, glow = 0.9, ry = 0, into: THREE.Object3D = this.stat) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), this.texMat(t, 0.45, glow))
    mesh.position.set(x, y, z)
    mesh.rotation.y = ry
    mesh.receiveShadow = true
    into.add(mesh)
    return mesh
  }
  /** Painted sign board: bold text on a coloured board. */
  sign(text: string, bg: string, fg: string, w: number, h: number, x: number, y: number, z: number, glow = 0.5, ry = 0) {
    const t = this.tex(512, Math.round((512 * h) / w), (c, W, Hh) => {
      c.fillStyle = bg
      c.fillRect(0, 0, W, Hh)
      c.strokeStyle = 'rgba(255,255,255,0.4)'
      c.lineWidth = 6
      c.strokeRect(8, 8, W - 16, Hh - 16)
      c.font = `${Math.round(Hh * 0.52)}px Bungee, "Arial Black", sans-serif`
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.fillStyle = 'rgba(0,0,0,0.3)'
      c.fillText(text.toUpperCase(), W / 2 + 3, Hh / 2 + 5, W - 40)
      c.fillStyle = fg
      c.fillText(text.toUpperCase(), W / 2, Hh / 2 + 2, W - 40)
    })
    const back = this.box(w + 0.08, h + 0.08, 0.08, this.mat(bg, 0.6), x, y - h / 2 - 0.04, z - 0.05, ry)
    back.castShadow = false
    return this.panel(t, w, h, x + Math.sin(ry) * 0.001, y, z + Math.cos(ry) * 0.001, glow, ry)
  }
  /** Click target for the panel (invisible box in the live group). */
  pick(id: string, w: number, h: number, d: number, x: number, y: number, z: number, ry = 0) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ visible: false }))
    m.position.set(x, y + h / 2, z)
    m.rotation.y = ry
    m.userData.pick = id
    this.live.add(m)
    this.picks.push(m)
  }

  /** Bake the static parts. Walls and ceiling never cast shadows, so the sun reaches the floor. */
  finish() {
    const root = new THREE.Group()
    root.add(this.shell, this.stat, this.live)
    const shellBaked = bakeStatic(this.shell)
    shellBaked.traverse((o) => (o.castShadow = false))
    const baked = bakeStatic(this.stat)
    collapsePlain(baked)
    return root
  }
}

// ---------- shared pieces ----------
function floorTex(b: Build, kind: 'planks' | 'checker' | 'tiles', a: string, c2: string, repeat: [number, number]) {
  return b.tex(256, 256, (x, w, h) => {
    const r = rng(7)
    if (kind === 'checker' || kind === 'tiles') {
      const n = kind === 'checker' ? 4 : 2
      const s = w / n
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          x.fillStyle = kind === 'checker' ? ((i + j) % 2 ? a : c2) : a
          x.fillRect(i * s, j * s, s, s)
          x.fillStyle = `rgba(255,255,255,${0.04 + r() * 0.05})`
          x.fillRect(i * s + 4, j * s + 4, s - 8, s - 8)
        }
      x.strokeStyle = kind === 'checker' ? 'rgba(0,0,0,0.12)' : c2
      x.lineWidth = kind === 'checker' ? 2 : 4
      for (let i = 0; i <= n; i++) {
        x.beginPath(), x.moveTo(i * s, 0), x.lineTo(i * s, h), x.stroke()
        x.beginPath(), x.moveTo(0, i * s), x.lineTo(w, i * s), x.stroke()
      }
    } else {
      const rows = 8
      for (let y = 0; y < rows; y++) {
        const col = new THREE.Color(a).offsetHSL(0, 0, (r() - 0.5) * 0.08)
        x.fillStyle = '#' + col.getHexString()
        x.fillRect(0, (y * h) / rows, w, h / rows)
        x.fillStyle = c2
        x.fillRect(0, ((y + 1) * h) / rows - 2, w, 2)
        const seam = 20 + r() * (w - 40)
        x.fillRect(seam, (y * h) / rows, 2, h / rows)
        x.fillStyle = 'rgba(255,255,255,0.06)'
        for (let k = 0; k < 6; k++) x.fillRect(r() * w, (y * h) / rows + 4 + r() * 20, 30 + r() * 60, 1)
      }
    }
  }, repeat)
}

/** Floor, back and side walls, ceiling with light panels, skirting. */
function room(b: Build, o: { floor: THREE.Material; wall: string; back?: string; trim?: string; ceil?: string; lights?: number }) {
  const W = X1 - X0
  const D = Z1 - Z0
  const zc = (Z0 + Z1) / 2
  const wall = b.mat(o.wall, 0.85)
  const back = b.mat(o.back ?? o.wall, 0.85)
  const trim = b.mat(o.trim ?? '#f6f2ea', 0.5)
  const FD = D + 3 // floor and side walls run 3 m past the open front, under the camera
  b.box(W + 0.4, 0.1, FD, o.floor, 0, -0.1, Z0 + FD / 2, 0, b.shell)
  b.box(W + 0.4, H, 0.2, back, 0, 0, Z0 - 0.1, 0, b.shell)
  b.box(0.2, H, FD, wall, X0 - 0.1, 0, Z0 + FD / 2, 0, b.shell)
  b.box(0.2, H, FD, wall, X1 + 0.1, 0, Z0 + FD / 2, 0, b.shell)
  b.box(W + 0.4, 0.16, D, b.mat(o.ceil ?? '#f4f1ea', 0.9), 0, H, zc, 0, b.shell)
  // skirting and a crown line
  b.box(W, 0.14, 0.04, trim, 0, 0, Z0 + 0.02, 0, b.shell)
  b.box(0.04, 0.14, D, trim, X0 + 0.02, 0, zc, 0, b.shell)
  b.box(0.04, 0.14, D, trim, X1 - 0.02, 0, zc, 0, b.shell)
  b.box(W, 0.1, 0.06, trim, 0, H - 0.12, Z0 + 0.03, 0, b.shell)
  // ceiling light panels
  const n = o.lights ?? 3
  for (let i = 0; i < n; i++) b.box(1.6, 0.05, 0.6, b.glow('#fff6e2', 1.4), X0 + (W / (n + 1)) * (i + 1), H - 0.06, -1.2, 0, b.shell)
}

function plant(b: Build, x: number, z: number, s = 1) {
  b.cyl(0.26 * s, 0.5 * s, b.mat('#c8553d', 0.8), x, 0, z, 12, 0.32 * s)
  const leaf = b.mat('#3f9e4a', 0.7)
  const leaf2 = b.mat('#2f7f3b', 0.7)
  b.ball(0.42 * s, leaf, x, 0.95 * s, z)
  b.ball(0.3 * s, leaf2, x + 0.2 * s, 1.3 * s, z - 0.1 * s)
  b.ball(0.28 * s, leaf, x - 0.18 * s, 1.25 * s, z + 0.12 * s)
}

/** Shop counter facing the camera (+z): body, worktop, a till with a glowing screen. */
function counter(b: Build, x: number, z: number, w: number, body: string, top: string, till = true) {
  b.box(w, 1.0, 0.7, b.mat(body, 0.6), x, 0, z)
  b.box(w + 0.1, 0.06, 0.8, b.mat(top, 0.35), x, 1.0, z)
  b.box(w, 0.08, 0.05, b.mat('#1d1b22', 0.5), x, 0.05, z + 0.36)
  if (till) {
    b.box(0.46, 0.16, 0.36, b.mat('#2a2a35', 0.4), x - w / 2 + 0.6, 1.06, z - 0.05)
    b.box(0.36, 0.26, 0.04, b.mat('#2a2a35', 0.4), x - w / 2 + 0.6, 1.22, z - 0.1)
    b.box(0.3, 0.2, 0.01, b.glow('#7fe0c8', 1.2), x - w / 2 + 0.6, 1.25, z - 0.075)
  }
}

const face = (cam: V3, x: number, z: number) => Math.atan2(cam[0] - x, cam[2] - z)

// ---------- Threads: outfits on racks and mannequins, a long mirror, a fitting room, the till ----------
function threads(): ShopScene {
  const b = new Build()
  room(b, { floor: b.texMat(floorTex(b, 'planks', '#d9b083', 'rgba(90,50,20,0.35)', [4, 3]), 0.55), wall: '#f1e6d2', back: '#f6c2cf', trim: '#f6f2ea' })
  b.sign('Threads', '#f59bb3', '#ffffff', 3, 0.75, 0, 3.4, Z0 + 0.06)
  const forSale = OUTFITS.filter((o) => !o.starter)
  const chrome = b.mat('#d9dde2', 0.2, 1)

  // wall racks: each outfit three times, a shirt over trousers on a hanger
  const rack = (x0: number, list: typeof OUTFITS) => {
    const w = list.length * 3 * 0.42 + 0.3
    const cx = x0 + w / 2
    b.box(w, 0.04, 0.04, chrome, cx, 2.3, Z0 + 0.35)
    for (const sx of [-1, 1]) b.box(0.04, 0.04, 0.35, chrome, cx + (sx * w) / 2, 2.3, Z0 + 0.18)
    list.forEach((o, i) => {
      for (let k = 0; k < 3; k++) {
        const x = x0 + 0.36 + (i * 3 + k) * 0.42
        const z = Z0 + 0.35 + (k - 1) * 0.02
        b.box(0.02, 0.1, 0.02, chrome, x, 2.2, z)
        b.box(0.34, 0.03, 0.03, chrome, x, 2.17, z)
        b.box(0.36, 0.6, 0.09, b.mat(o.top, 0.8), x, 1.56, z)
        b.box(0.3, 0.75, 0.07, b.mat(o.bottom, 0.8), x, 0.82, z + 0.01)
      }
      b.pick(o.id, 1.26, 1.5, 0.4, x0 + 0.36 + (i * 3 + 1) * 0.42, 0.8, Z0 + 0.35)
    })
    // price rail under the rack
    b.box(w, 0.06, 0.06, b.mat('#b5838f', 0.6), cx, 0.55, Z0 + 0.3)
  }
  rack(-5.6, forSale.slice(0, 2))
  rack(0.3, forSale.slice(2))

  // long mirror between the racks
  b.box(1.2, 2.6, 0.08, b.mat('#c9a14a', 0.35, 1), -0.75, 0.15, Z0 + 0.06)
  b.box(1.04, 2.44, 0.02, new THREE.MeshStandardMaterial({ color: '#e8eef2', roughness: 0.04, metalness: 1 }), -0.75, 0.23, Z0 + 0.11)

  // fitting room in the back-right corner, curtain half drawn
  const fx = 4.6
  const wallM = b.mat('#f6f2ea', 0.8)
  b.box(0.08, 2.5, 1.9, wallM, fx - 1.0, 0, Z0 + 0.95)
  b.box(2.0, 0.08, 0.08, chrome, fx, 2.45, Z0 + 1.9)
  const curtain = b.mat('#1f8f8a', 0.9)
  for (let i = 0; i < 9; i++) b.box(0.16, 2.3, 0.05, curtain, fx - 0.95 + i * 0.13, 0.12, Z0 + 1.9 + (i % 2 ? 0.05 : -0.03), i % 2 ? 0.5 : -0.5)
  b.box(0.5, 0.45, 0.4, b.mat('#b9a6ef', 0.8), fx + 0.4, 0, Z0 + 0.5)
  b.sign('Fitting', '#1f8f8a', '#ffffff', 1.1, 0.3, fx, 2.85, Z0 + 1.9, 0.6)

  // mannequins on a plinth, dressed in the outfits for sale
  const skinM = new THREE.MeshStandardMaterial({ color: '#efe6da', roughness: 0.25 })
  b.box(4.4, 0.18, 1.2, b.mat('#ffffff', 0.4), -3.3, 0, -1.4)
  b.cyl(2.6, 0.02, b.mat('#f59bb3', 0.9), -3.3, 0, -1.2, 24)
  forSale.forEach((o, i) => {
    const x = -4.7 + i * 1.02
    const z = -1.4 + (i % 2) * 0.12
    const y = 0.18
    b.cyl(0.18, 0.04, chrome, x, y, z, 14)
    b.box(0.04, 0.2, 0.04, chrome, x, y + 0.04, z)
    for (const sx of [-1, 1]) b.box(0.15, 0.8, 0.17, b.mat(o.bottom, 0.8), x + sx * 0.09, y + 0.22, z)
    b.box(0.36, 0.14, 0.2, b.mat(o.bottom, 0.8), x, y + 0.98, z)
    b.box(0.46, 0.62, 0.24, b.mat(o.top, 0.8), x, y + 1.08, z)
    for (const sx of [-1, 1]) b.box(0.12, 0.58, 0.14, b.mat(o.top, 0.8), x + sx * 0.3, y + 1.1, z, 0)
    b.cyl(0.05, 0.1, skinM, x, y + 1.7, z, 10)
    b.ball(0.16, skinM, x, y + 1.95, z)
    b.pick(o.id, 0.8, 2.1, 0.6, x, y, z)
  })

  // hat table with every hat on a stand
  b.box(2.2, 0.8, 0.8, b.mat('#f6f2ea', 0.5), -1.7, 0, 0.9)
  b.box(2.3, 0.05, 0.9, b.mat('#c9a14a', 0.35, 1), -1.7, 0.8, 0.9)
  HATS.forEach((h, i) => {
    const x = -2.5 + (i % 3) * 0.8
    const z = 0.7 + Math.floor(i / 3) * 0.4
    b.cyl(0.04, 0.22, chrome, x, 0.85, z, 8)
    b.ball(0.11, skinM, x, 1.12, z)
    const hat = hatOnly(h.id)
    hat.scale.setScalar(0.46)
    hat.position.set(x, 1.13 - 2.1 * 0.46 + 0.05, z)
    hat.rotation.y = 0.3
    b.live.add(hat)
    b.pick(h.id, 0.5, 0.6, 0.4, x, 0.85, z)
  })

  // till with Coco
  counter(b, 0.95, 0.9, 2.2, '#ffffff', '#c9a14a')
  b.box(0.3, 0.36, 0.14, b.mat('#f59bb3', 0.8), 1.65, 1.06, 0.95)
  b.box(0.28, 0.3, 0.12, b.mat('#f7cf5a', 0.8), 1.85, 1.06, 0.8)
  plant(b, -5.4, 2.2)
  plant(b, 3.6, -1.6, 0.9)

  const cam: V3 = [-1.0, 2.8, 7.6]
  return {
    root: b.finish(),
    keepers: [
      {
        name: 'Coco',
        look: { skin: '#8d5524', hair: 'long', hairColor: '#2a1a12', face: 'smile', outfit: 'floral', hat: 'bucket' },
        tint: { Red_Dark: '#f59bb3', LightBrown: '#f3e2c0' },
        x: 1.0,
        z: 0.2,
        ry: face(cam, 1.0, 0.2),
      },
    ],
    cam: { pos: cam, look: [-1.15, 1.3, -1.3], fov: 42 },
    focus: [[1.0, 1.9, 0.2], [-3.3, 1.2, -1.4], [-0.75, 1.5, Z0]],
    mood: { bg: 0xf1e6d2, hemi: 0.85, sky: 0xfff4ea, ground: 0x9a7a5a, sun: 1.6, sunColor: 0xfff1d6, env: 0.5, exposure: 0.82, bloom: 0.12, threshold: 0.95 },
    picks: b.picks,
    textures: b.textures,
  }
}

// ---------- Wagie Burger: counter at the front, a kitchen behind it ----------
function burger(): ShopScene {
  const b = new Build()
  room(b, { floor: b.texMat(floorTex(b, 'checker', '#e2483d', '#f6f2ea', [6, 4]), 0.4), wall: '#f7cf5a', back: '#f6f2ea', trim: '#e2483d' })
  // white kitchen tiles on the back wall
  const tiles = b.tex(128, 128, (x, w, h) => {
    x.fillStyle = '#f4f6f8'
    x.fillRect(0, 0, w, h)
    x.strokeStyle = '#c9d0d6'
    x.lineWidth = 3
    for (let i = 0; i <= 4; i++) {
      x.beginPath(), x.moveTo((i * w) / 4, 0), x.lineTo((i * w) / 4, h), x.stroke()
      x.beginPath(), x.moveTo(0, (i * h) / 4), x.lineTo(w, (i * h) / 4), x.stroke()
    }
  }, [12, 3])
  b.box(12, 2.4, 0.04, b.texMat(tiles, 0.3), 0, 0, Z0 + 0.02)
  b.sign('Wagie Burger', '#e2483d', '#f7cf5a', 3.6, 0.7, -0.4, 3.55, Z0 + 0.06, 0.7)
  const steel = b.mat('#c3c8ce', 0.3, 1)
  const dark = b.mat('#2a2a30', 0.5, 0.6)

  // grill with patties under a hood
  const gx = -4.2
  const gz = Z0 + 0.6
  b.box(1.8, 0.9, 0.9, steel, gx, 0, gz)
  b.box(1.7, 0.05, 0.8, dark, gx, 0.9, gz)
  for (let i = 0; i < 5; i++) b.box(1.6, 0.012, 0.03, b.glow('#ff7a2a', 2.2), gx, 0.955, gz - 0.32 + i * 0.16)
  const patty = b.mat('#5a3420', 0.8)
  for (let i = 0; i < 6; i++) b.cyl(0.12, 0.05, patty, gx - 0.55 + (i % 3) * 0.5, 0.96, gz - 0.18 + Math.floor(i / 3) * 0.34, 12)
  b.box(2.0, 0.6, 1.0, steel, gx, 2.6, gz + 0.05)
  b.box(0.5, 0.9, 0.5, steel, gx, 3.2, gz - 0.1)

  // fryer: two wells of golden oil and wire baskets
  const fx = -2.0
  b.box(1.2, 0.9, 0.9, steel, fx, 0, gz)
  for (const sx of [-1, 1]) {
    b.box(0.46, 0.02, 0.6, b.glow('#e8a42a', 0.5), fx + sx * 0.28, 0.9, gz)
    b.box(0.36, 0.2, 0.34, b.mat('#8a8f96', 0.4, 1), fx + sx * 0.28, 0.95, gz + 0.1)
    b.box(0.04, 0.04, 0.4, dark, fx + sx * 0.28, 1.12, gz + 0.45)
  }
  // fries waiting under a heat lamp
  b.box(0.8, 0.2, 0.5, steel, fx, 0.9, gz + 0.55)
  for (let i = 0; i < 12; i++) b.box(0.03, 0.14, 0.03, b.mat('#f2c230', 0.7), fx - 0.3 + (i % 6) * 0.11, 1.08, gz + 0.48 + Math.floor(i / 6) * 0.12)

  // burger station: buns, lettuce, tomato, cheese
  const bx = 0.4
  b.box(2.0, 0.92, 0.9, steel, bx, 0, gz)
  const bun = b.mat('#d9953f', 0.6)
  for (let i = 0; i < 4; i++) b.cyl(0.13, 0.08, bun, bx - 0.75 + i * 0.32, 0.92, gz + 0.1, 12, 0.11)
  for (const [c, i] of [['#5fbf4a', 0], ['#e2483d', 1], ['#f7cf5a', 2]] as const) b.box(0.36, 0.06, 0.3, b.mat(c, 0.7), bx + 0.25 + i * 0.36, 0.92, gz - 0.2)
  // a finished burger on the station
  b.cyl(0.14, 0.06, bun, bx + 0.6, 0.98, gz + 0.22, 12)
  b.cyl(0.15, 0.05, patty, bx + 0.6, 1.04, gz + 0.22, 12)
  b.cyl(0.15, 0.02, b.mat('#5fbf4a', 0.7), bx + 0.6, 1.09, gz + 0.22, 12)
  b.cyl(0.14, 0.09, bun, bx + 0.6, 1.11, gz + 0.22, 12, 0.08)

  // shake machine
  const sx = 2.4
  b.box(1.0, 1.5, 0.7, b.mat('#f59bb3', 0.5), sx, 0, gz)
  for (let i = 0; i < 3; i++) b.box(0.12, 0.2, 0.1, steel, sx - 0.3 + i * 0.3, 1.1, gz + 0.38)
  b.box(0.9, 0.3, 0.05, b.mat('#ffffff', 0.4), sx, 1.25, gz + 0.36)

  // the pass: a shelf with heat lamps between kitchen and counter, and the order screen above it
  b.box(5.6, 0.05, 0.4, steel, -1.2, 1.55, -1.3)
  for (const lx of [-3, -1.2, 0.6]) b.box(0.5, 0.08, 0.2, b.glow('#ff5a3a', 1.6), lx, 2.05, -1.3)
  const orders = b.tex(512, 160, (x, w, h) => {
    x.fillStyle = '#10142a'
    x.fillRect(0, 0, w, h)
    x.font = 'bold 26px "Arial Black", sans-serif'
    x.fillStyle = '#f7cf5a'
    x.fillText('ORDERS', 16, 34)
    const ids = ['burger', 'fries', 'shake', 'nuggets'] as const
    ids.forEach((id, i) => {
      x.fillStyle = i === 0 ? '#5fe07a' : '#ffffff'
      x.font = 'bold 22px sans-serif'
      x.fillText(`#${41 + i}  ${FOODS[id].name}`, 16 + (i % 2) * 250, 80 + Math.floor(i / 2) * 44)
    })
  })
  b.box(2.4, 0.66, 0.08, dark, -1.2, 2.45, -1.32)
  b.panel(orders, 2.3, 0.58, -1.2, 2.78, -1.27, 1.1)

  // menu board on the back wall: the real menu and prices
  const menu = b.tex(768, 256, (x, w, h) => {
    x.fillStyle = '#1d1b3a'
    x.fillRect(0, 0, w, h)
    const ids = ['burger', 'fries', 'shake', 'nuggets'] as const
    ids.forEach((id, i) => {
      const f = FOODS[id]
      const cx = 20 + i * 187
      x.fillStyle = '#e2483d'
      x.fillRect(cx, 20, 170, 150)
      x.font = '72px sans-serif'
      x.textAlign = 'center'
      x.fillText(f.icon, cx + 85, 120)
      x.fillStyle = '#ffffff'
      x.font = 'bold 22px "Arial Black", sans-serif'
      x.fillText(f.name.toUpperCase(), cx + 85, 200, 170)
      x.fillStyle = '#f7cf5a'
      x.fillText(`${f.price} BPOL`, cx + 85, 236)
    })
  })
  b.box(4.6, 1.6, 0.06, dark, 2.6, 2.4, Z0 + 0.05)
  b.panel(menu, 4.5, 1.5, 2.6, 3.2, Z0 + 0.1, 0.9)

  // front counter with two tills and a tray
  counter(b, -1.0, 0.5, 6.4, '#e2483d', '#d9dde2')
  b.box(0.5, 0.03, 0.36, b.mat('#f2c230', 0.6), 0.6, 1.06, 0.55)
  b.box(0.46, 0.16, 0.36, b.mat('#2a2a35', 0.4), 0.9, 1.06, 0.45)
  b.box(0.3, 0.2, 0.01, b.glow('#7fe0c8', 1.2), 0.9, 1.25, 0.4)
  // stripe and logo dots on the counter front
  b.box(6.4, 0.12, 0.02, b.mat('#f7cf5a', 0.6), -1.0, 0.7, 0.86)
  // dining stools in front
  for (const x of [-4.4, -3.2]) {
    b.cyl(0.04, 0.7, steel, x, 0, 2.0, 8)
    b.cyl(0.22, 0.08, b.mat('#e2483d', 0.5), x, 0.7, 2.0, 14)
  }
  b.cyl(0.5, 0.05, b.mat('#ffffff', 0.4), -3.8, 1.0, 2.0, 18)
  b.cyl(0.05, 1.0, steel, -3.8, 0, 2.0, 8)
  plant(b, 4.8, 1.8)

  const cam: V3 = [-0.8, 3.0, 7.4]
  return {
    root: b.finish(),
    keepers: [
      { name: 'Kim', look: { skin: '#e0ac69', hair: 'bun', hairColor: '#1a1a1a', face: 'smile', outfit: 'hoodie', hat: 'cap' }, tint: { Purple: '#f2b632', LightBlue: '#2a2a38' }, x: -1.0, z: -0.25 },
      { name: 'Chad', look: { skin: '#c68642', hair: 'short', hairColor: '#6b4423', face: 'grin', outfit: 'track', hat: 'cap' }, tint: { Purple: '#e2483d', LightBlue: '#2a2a38' }, x: -3.5, z: -2.3, ry: 0.9 },
    ].map((k) => ({ ...k, look: k.look as Look, ry: k.ry ?? face(cam, k.x, k.z) })),
    cam: { pos: cam, look: [-0.9, 1.3, -1.4], fov: 42 },
    focus: [[-1.0, 1.9, -0.25], [-3.5, 1.9, -2.3], [-4.2, 1.0, gz]],
    mood: { bg: 0xf6f2ea, hemi: 0.85, sky: 0xfff4ea, ground: 0x8a6a4a, sun: 1.5, sunColor: 0xfff1d6, env: 0.5, exposure: 0.82, bloom: 0.12, threshold: 0.9 },
    picks: b.picks,
    textures: b.textures,
  }
}

// ---------- Corner Mart: shelves, a veg stand, drinks fridges, the till ----------
function mart(): ShopScene {
  const b = new Build()
  room(b, { floor: b.texMat(floorTex(b, 'tiles', '#eef0ee', '#cfd4d2', [6, 4]), 0.35), wall: '#9fdcc0', back: '#f1e6d2', trim: '#38b2a4' })
  b.sign('Corner Mart', '#38b2a4', '#ffffff', 3.2, 0.7, -2.4, 3.55, Z0 + 0.06)
  const r = rng(11)
  const shelfM = b.mat('#f6f2ea', 0.6)
  const products = ['#e2483d', '#f7cf5a', '#38b2a4', '#3f8ad6', '#ff9f43', '#9b59b6', '#ffffff', '#5fbf4a', '#f59bb3']
  const stock = (x0: number, x1: number, z: number, y: number, depth: number) => {
    for (let x = x0; x < x1 - 0.18; ) {
      const w = 0.14 + r() * 0.14
      const h = 0.18 + r() * 0.2
      b.box(w, h, depth, b.mat(products[Math.floor(r() * products.length)], 0.6), x + w / 2, y, z)
      x += w + 0.03
    }
  }
  // wall shelving on the back wall (left half)
  const sx0 = -5.8
  const sx1 = 0.2
  b.box(sx1 - sx0, 2.4, 0.5, b.mat('#38b2a4', 0.7), (sx0 + sx1) / 2, 0, Z0 + 0.25)
  for (let i = 0; i < 5; i++) {
    const y = 0.15 + i * 0.47
    b.box(sx1 - sx0, 0.04, 0.55, shelfM, (sx0 + sx1) / 2, y, Z0 + 0.5)
    stock(sx0 + 0.1, sx1 - 0.1, Z0 + 0.5, y + 0.04, 0.28)
  }
  // a freestanding gondola: rice sacks, noodle cups, egg boxes (the real groceries)
  const gz = -1.8
  b.box(4.2, 1.3, 0.8, b.mat('#38b2a4', 0.7), -3.4, 0, gz)
  for (let i = 0; i < 3; i++) b.box(4.3, 0.04, 1.0, shelfM, -3.4, 0.12 + i * 0.42, gz)
  for (let i = 0; i < 7; i++) {
    b.box(0.4, 0.34, 0.26, b.mat('#f4efe6', 0.9), -5.2 + i * 0.6, 1.32, gz + 0.25)
    b.box(0.4, 0.07, 0.27, b.mat('#e2483d', 0.8), -5.2 + i * 0.6, 1.45, gz + 0.25)
  }
  for (let i = 0; i < 14; i++) b.cyl(0.08, 0.16, b.mat(i % 2 ? '#f7cf5a' : '#ff9f43', 0.6), -5.3 + i * 0.3, 0.98, gz + 0.32, 10, 0.1)
  for (let i = 0; i < 9; i++) b.box(0.38, 0.12, 0.2, b.mat('#d9c7a0', 0.9), -5.2 + i * 0.45, 0.56, gz + 0.35)
  b.sign('Rice · Noodles · Eggs', '#ffffff', '#1d1b3a', 2.0, 0.28, -3.4, 2.05, gz)

  // veg stand: tilted crates of carrots, tomatoes and greens
  const crate = b.mat('#b07a45', 0.85)
  const vz = 1.0
  b.box(3.0, 0.6, 1.1, crate, -3.6, 0, vz)
  const veg = [
    ['#ff8c2a', 'carrot'],
    ['#e2483d', 'tomato'],
    ['#3f9e4a', 'greens'],
  ] as const
  veg.forEach(([c, kind], i) => {
    const cx = -4.6 + i * 1.0
    b.box(0.92, 0.18, 0.9, crate, cx, 0.6, vz)
    const m = b.mat(c, kind === 'tomato' ? 0.3 : 0.7)
    for (let k = 0; k < 12; k++) {
      const x = cx - 0.32 + (k % 4) * 0.21
      const z = vz - 0.3 + Math.floor(k / 4) * 0.28
      if (kind === 'carrot') {
        const m2 = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.3, 8), m)
        m2.position.set(x, 0.86, z)
        m2.rotation.z = Math.PI / 2
        m2.rotation.y = r() * 0.6
        b.stat.add(m2)
      } else b.ball(kind === 'tomato' ? 0.09 : 0.12, m, x, 0.86, z)
    }
  })
  b.sign('Fresh veg', '#3f9e4a', '#ffffff', 1.4, 0.3, -3.6, 1.35, vz + 0.56)

  // drinks fridges on the back wall (right half)
  const glass = new THREE.MeshStandardMaterial({ color: '#cfefff', transparent: true, opacity: 0.18, roughness: 0.05, metalness: 0.2, depthWrite: false })
  const drinks = ['#e2483d', '#3f8ad6', '#f7cf5a', '#5fbf4a', '#ff9f43', '#9b59b6']
  for (let f = 0; f < 3; f++) {
    const x = 1.4 + f * 1.4
    const z = Z0 + 0.45
    b.box(1.3, 2.4, 0.85, b.mat('#ffffff', 0.4), x, 0, z)
    b.box(1.1, 2.0, 0.02, b.glow('#eaf8ff', 0.9), x, 0.2, z - 0.36)
    for (let s = 0; s < 4; s++) {
      const y = 0.25 + s * 0.5
      b.box(1.1, 0.03, 0.6, b.mat('#d9dde2', 0.3, 1), x, y, z)
      for (let k = 0; k < 6; k++) b.cyl(0.055, 0.3, b.mat(drinks[(k + s + f) % drinks.length], 0.3), x - 0.42 + k * 0.17, y + 0.03, z + 0.05, 10, 0.04)
    }
    b.box(1.2, 2.2, 0.03, glass, x, 0.1, z + 0.44)
    b.box(0.04, 0.6, 0.06, b.mat('#c3c8ce', 0.3, 1), x + 0.5, 1.0, z + 0.48)
  }
  b.sign('Cold drinks', '#3f8ad6', '#ffffff', 2.0, 0.4, 2.8, 2.85, Z0 + 0.9, 0.6)

  // till with Auntie Pam, a sweets rack beside it
  counter(b, 0.7, 1.0, 2.4, '#38b2a4', '#f6f2ea')
  stock(1.4, 1.85, 1.0, 1.06, 0.2)
  b.box(0.7, 1.2, 0.4, b.mat('#f59bb3', 0.6), -1.0, 0, 1.6)
  for (let i = 0; i < 3; i++) stock(-1.32, -0.68, 1.82, 0.3 + i * 0.32, 0.06)
  // baskets by the door
  for (let i = 0; i < 3; i++) b.box(0.5, 0.3, 0.35, b.mat('#e2483d', 0.6), -5.3, i * 0.12, 2.3)

  const cam: V3 = [-1.3, 3.0, 7.6]
  return {
    root: b.finish(),
    keepers: [
      {
        name: 'Auntie Pam',
        look: { skin: '#a0663e', hair: 'bun', hairColor: '#cfcfcf', face: 'calm', outfit: 'tee', hat: 'none' },
        tint: { Red_Dark: '#b06ab3', LightBrown: '#4a3a5a' },
        x: 0.5,
        z: 0.3,
        ry: face(cam, 0.5, 0.3),
      },
    ],
    cam: { pos: cam, look: [-1.45, 1.2, -1.2], fov: 42 },
    focus: [[0.5, 1.9, 0.3], [-3.6, 0.9, vz], [-3.4, 1.3, gz]],
    mood: { bg: 0xf1e6d2, hemi: 0.85, sky: 0xf4fff8, ground: 0x8a8a7a, sun: 1.4, sunColor: 0xfff1d6, env: 0.5, exposure: 0.82, bloom: 0.12, threshold: 0.92 },
    picks: b.picks,
    textures: b.textures,
  }
}

// ---------- Island Motors: the cars for sale on a glossy floor, big windows, Vince's desk ----------
function motors(): ShopScene {
  const b = new Build()
  room(b, { floor: b.texMat(floorTex(b, 'tiles', '#e9edf0', '#d0d6db', [4, 3]), 0.12), wall: '#f6f2ea', back: '#2f4470', trim: '#2f4470', lights: 4 })
  // big windows on the back wall: a painted view of the bay
  const view = b.tex(1024, 320, (x, w, h) => {
    const g = x.createLinearGradient(0, 0, 0, h)
    g.addColorStop(0, '#5aa6e0')
    g.addColorStop(0.6, '#cfe9f5')
    x.fillStyle = g
    x.fillRect(0, 0, w, h)
    x.fillStyle = '#129eb8'
    x.fillRect(0, h * 0.62, w, h * 0.16)
    x.fillStyle = '#f2dcaa'
    x.fillRect(0, h * 0.78, w, h * 0.22)
    x.fillStyle = 'rgba(255,255,255,0.8)'
    for (let i = 0; i < 6; i++) x.fillRect(80 + i * 170, 50 + (i % 3) * 18, 70, 10)
    x.strokeStyle = '#3d6b3a'
    x.fillStyle = '#3d6b3a'
    for (const px of [120, 470, 820]) {
      x.lineWidth = 9
      x.beginPath(), x.moveTo(px, h), x.quadraticCurveTo(px + 20, h * 0.6, px + 10, h * 0.35), x.stroke()
      for (let k = 0; k < 6; k++) {
        x.beginPath()
        x.ellipse(px + 10 + Math.cos(k) * 40, h * 0.35 + Math.sin(k * 2) * 8, 52, 9, k * 1.05, 0, Math.PI * 2)
        x.fill()
      }
    }
  })
  b.panel(view, 11.6, 3.2, 0, 2.0, Z0 + 0.02, 1.0)
  const frame = b.mat('#1d2433', 0.4, 0.6)
  for (let i = 0; i <= 6; i++) b.box(0.1, 3.3, 0.1, frame, -5.8 + i * (11.6 / 6), 0.35, Z0 + 0.08)
  b.box(11.8, 0.12, 0.12, frame, 0, 0.3, Z0 + 0.08)
  b.box(11.8, 0.12, 0.12, frame, 0, 3.6, Z0 + 0.08)
  b.sign('Island Motors', '#2f4470', '#f7cf5a', 3.4, 0.46, -1.5, 3.88, Z0 + 0.15, 0.7)

  // cars for sale, each with a price stand; the top car turns on a turntable
  const spots = [
    { x: -4.3, z: -2.6, ry: 0.75 },
    { x: -0.8, z: -2.9, ry: -0.6 },
    { x: 2.9, z: -2.5, ry: -0.9 },
    { x: -2.6, z: 0.4, ry: 0.4 },
  ]
  let turn: THREE.Object3D | null = null
  CARS.forEach((c, i) => {
    const s = spots[i % spots.length]
    const car = bakedCar(c.id)
    car.position.set(s.x, i === 3 ? 0.12 : 0.02, s.z)
    car.rotation.y = s.ry
    b.live.add(car)
    if (i === 3) {
      b.cyl(2.6, 0.12, b.mat('#d9dde2', 0.2, 1), s.x, 0, s.z, 40)
      b.cyl(2.7, 0.02, b.glow('#34e1ff', 1.4), s.x, 0, s.z, 40)
      turn = car
    }
    const px = s.x + Math.cos(s.ry) * 2.0
    const pz = s.z + 1.6
    b.box(0.05, 0.9, 0.05, frame, px, 0, pz)
    b.sign(`${c.name} · ${c.price.toLocaleString()}`, '#ffffff', '#1d1b3a', 1.3, 0.34, px, 1.05, pz + 0.04, 0.5)
    b.pick(c.id, 2.4, 1.8, 4.6, s.x, 0, s.z, s.ry)
  })

  // Vince's desk
  const dx = 1.3
  const dz = 0.9
  b.box(2.2, 0.76, 0.9, b.mat('#2f4470', 0.5), dx, 0, dz)
  b.box(2.3, 0.05, 1.0, b.mat('#ffffff', 0.25), dx, 0.76, dz)
  b.box(0.6, 0.38, 0.04, b.mat('#1d1b22', 0.4), dx - 0.4, 0.95, dz - 0.25)
  b.box(0.54, 0.32, 0.01, b.glow('#8fc8f0', 1.1), dx - 0.4, 0.98, dz - 0.225)
  b.box(0.3, 0.02, 0.2, b.mat('#f6f2ea', 0.8), dx + 0.5, 0.81, dz + 0.1)
  b.box(0.2, 0.06, 0.08, b.mat('#f7cf5a', 0.3, 1), dx + 0.6, 0.81, dz - 0.2)
  b.box(0.6, 0.08, 0.6, b.mat('#1d1b22', 0.6), dx + 0.7, 0.5, dz - 1.3)
  b.box(0.6, 0.7, 0.08, b.mat('#1d1b22', 0.6), dx + 0.7, 0.58, dz - 1.6)
  plant(b, 5.2, 1.6, 1.1)
  plant(b, -5.3, 1.8, 1.1)

  const cam: V3 = [-1.0, 3.4, 8.4]
  return {
    root: b.finish(),
    keepers: [
      {
        name: 'Vince',
        look: { skin: '#e0ac69', hair: 'short', hairColor: '#1a1a1a', face: 'grin', outfit: 'suit', hat: 'none' },
        tint: { Suit: '#2f5fa8' },
        x: dx,
        z: dz - 0.75,
        ry: face(cam, dx, dz - 0.75),
      },
    ],
    cam: { pos: cam, look: [-1.1, 1.0, -1.4], fov: 42 },
    focus: [[dx, 1.9, dz - 0.75], [-2.6, 0.8, 0.4], [-4.3, 0.8, -2.6], [-0.8, 0.8, -2.9]],
    mood: { bg: 0xf6f2ea, hemi: 0.85, sky: 0xe8f4ff, ground: 0x8a8a8a, sun: 1.8, sunColor: 0xfff1d6, env: 0.5, exposure: 0.82, bloom: 0.12, threshold: 0.92 },
    picks: b.picks,
    textures: b.textures,
    update: (dt) => {
      if (turn) turn.rotation.y += dt * 0.25
    },
  }
}

// ---------- The Dive: bar counter and stools, a TV with market odds, the duel table ----------
function dive(): ShopScene {
  const b = new Build()
  room(b, { floor: b.texMat(floorTex(b, 'planks', '#5a3a28', 'rgba(0,0,0,0.45)', [4, 3]), 0.5), wall: '#3a2a3f', back: '#2d2340', trim: '#6b4128', ceil: '#241c30', lights: 0 })
  const wood = b.mat('#6b4128', 0.45)
  const brass = b.mat('#c9a14a', 0.3, 1)

  // neon signs
  const neon = (text: string, colour: string, w: number, h: number, x: number, y: number, z: number) => {
    const t = b.tex(512, Math.round((512 * h) / w), (c, W, Hh) => {
      c.fillStyle = '#120c1c'
      c.fillRect(0, 0, W, Hh)
      c.font = `${Math.round(Hh * 0.6)}px Bungee, "Arial Black", sans-serif`
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.shadowColor = colour
      c.shadowBlur = 24
      c.fillStyle = colour
      c.fillText(text, W / 2, Hh / 2 + 4, W - 30)
      c.shadowBlur = 0
      c.fillStyle = '#ffffff'
      c.globalAlpha = 0.6
      c.fillText(text, W / 2, Hh / 2 + 4, W - 30)
    })
    b.panel(t, w, h, x, y, z, 2.2)
  }
  neon('THE DIVE', '#ff3fa4', 3.0, 0.8, -2.6, 3.4, Z0 + 0.04)
  neon('BETS', '#34e1ff', 1.3, 0.5, 4.4, 3.3, Z0 + 0.04)

  // back bar: shelves of bottles with a mirror strip
  b.box(6.0, 0.9, 0.5, wood, -2.6, 0, Z0 + 0.25)
  b.box(5.8, 1.3, 0.02, new THREE.MeshStandardMaterial({ color: '#9aa6b8', roughness: 0.08, metalness: 1 }), -2.6, 1.3, Z0 + 0.02)
  const bottles = ['#3f9e4a', '#c9a14a', '#8a3a2a', '#e8e2d8', '#3f8ad6', '#b5483a']
  const r = rng(5)
  const bottleM = bottles.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.1, metalness: 0.1, emissive: c, emissiveIntensity: 0.25 }))
  for (let s = 0; s < 2; s++) {
    const y = 1.3 + s * 0.65
    b.box(5.8, 0.04, 0.3, wood, -2.6, y, Z0 + 0.17)
    for (let i = 0; i < 18; i++) {
      b.cyl(0.06, 0.3 + r() * 0.12, bottleM[Math.floor(r() * bottleM.length)], -5.3 + i * 0.32, y + 0.04, Z0 + 0.17, 8, 0.03)
    }
  }
  b.box(5.8, 0.06, 0.1, b.glow('#ffb347', 1.8), -2.6, 1.22, Z0 + 0.1)

  // the bar counter with taps and a brass foot rail
  const bz = -2.5
  b.box(6.2, 1.1, 0.7, wood, -2.6, 0, bz)
  b.box(6.4, 0.07, 0.85, b.mat('#3a2418', 0.25), -2.6, 1.1, bz)
  b.box(6.2, 0.05, 0.05, brass, -2.6, 0.25, bz + 0.45)
  for (let i = 0; i < 4; i++) {
    b.cyl(0.03, 0.4, brass, -3.8 + i * 0.25, 1.17, bz - 0.15, 8)
    b.box(0.05, 0.14, 0.05, b.mat(['#e2483d', '#f7cf5a', '#3f8ad6', '#5fbf4a'][i], 0.4), -3.8 + i * 0.25, 1.5, bz - 0.12)
  }
  const beer = new THREE.MeshStandardMaterial({ color: '#f2c230', roughness: 0.1, transparent: true, opacity: 0.85 })
  for (let i = 0; i < 3; i++) b.cyl(0.05, 0.16, beer, -1.4 + i * 0.6, 1.17, bz + 0.15, 10)
  // stools
  for (let i = 0; i < 5; i++) {
    const x = -5.0 + i * 1.15
    b.cyl(0.04, 0.78, b.mat('#2a2a30', 0.4, 0.8), x, 0, bz + 0.85, 8)
    b.cyl(0.2, 0.03, b.mat('#2a2a30', 0.4, 0.8), x, 0, bz + 0.85, 12)
    b.cyl(0.24, 0.1, b.mat('#b5483a', 0.6), x, 0.78, bz + 0.85, 14)
  }

  // TV with live market odds (redrawn every few seconds)
  const tvC = document.createElement('canvas')
  tvC.width = 640
  tvC.height = 360
  const tv = new THREE.CanvasTexture(tvC)
  tv.colorSpace = THREE.SRGBColorSpace
  b.textures.push(tv)
  const odds = [
    { q: 'BTC above $100k by Friday', p: 0.62 },
    { q: 'SOL above $300 this month', p: 0.34 },
    { q: 'ETH flips $5k this week', p: 0.21 },
  ]
  const drawTv = (t: number) => {
    const x = tvC.getContext('2d')!
    x.fillStyle = '#0d1226'
    x.fillRect(0, 0, 640, 360)
    x.fillStyle = '#ff3fa4'
    x.fillRect(0, 0, 640, 52)
    x.fillStyle = '#ffffff'
    x.font = 'bold 30px "Arial Black", sans-serif'
    x.fillText('LIVE ODDS', 20, 38)
    x.fillStyle = Math.floor(t) % 2 ? '#ff5a5a' : '#ffffff'
    x.beginPath(), x.arc(600, 26, 9, 0, Math.PI * 2), x.fill()
    odds.forEach((o, i) => {
      const y = 92 + i * 92
      const p = Math.min(0.95, Math.max(0.05, o.p + Math.sin(t * 0.7 + i * 2) * 0.03))
      x.fillStyle = '#ffffff'
      x.font = 'bold 22px sans-serif'
      x.fillText(o.q, 20, y)
      x.fillStyle = '#1f3a2a'
      x.fillRect(20, y + 14, 600, 30)
      x.fillStyle = '#2ecc71'
      x.fillRect(20, y + 14, 600 * p, 30)
      x.fillStyle = '#e74c3c'
      x.fillRect(20 + 600 * p, y + 14, 600 * (1 - p), 30)
      x.fillStyle = '#ffffff'
      x.font = 'bold 20px sans-serif'
      x.fillText(`YES ${Math.round(p * 100)}%`, 30, y + 36)
      x.textAlign = 'right'
      x.fillText(`NO ${Math.round((1 - p) * 100)}%`, 610, y + 36)
      x.textAlign = 'left'
    })
    tv.needsUpdate = true
  }
  drawTv(0)
  b.box(2.5, 1.5, 0.1, b.mat('#111118', 0.3), 2.6, 1.85, Z0 + 0.06)
  b.panel(tv, 2.36, 1.33, 2.6, 2.6, Z0 + 0.12, 1.2, 0, b.live)

  // duel table: green felt, two chairs, two stakes facing off, a lamp above
  const tx = -0.9
  const tz = 0.4
  b.cyl(0.08, 0.75, b.mat('#2a2a30', 0.4, 0.8), tx, 0, tz, 10)
  b.cyl(0.35, 0.04, b.mat('#2a2a30', 0.4, 0.8), tx, 0, tz, 14)
  b.cyl(0.85, 0.06, wood, tx, 0.75, tz, 28)
  b.cyl(0.75, 0.01, b.mat('#1f6b45', 0.9), tx, 0.81, tz, 28)
  for (const [cx, col] of [[-0.35, '#9945ff'], [0.35, '#14f195']] as const) {
    for (let k = 0; k < 5; k++) b.cyl(0.08, 0.025, b.mat(col, 0.3, 0.6), tx + cx, 0.82 + k * 0.027, tz, 14)
  }
  b.box(0.3, 0.01, 0.2, b.mat('#f6f2ea', 0.8), tx, 0.82, tz + 0.3)
  for (const sx of [-1, 1]) {
    const cx = tx + sx * 1.2
    b.box(0.5, 0.06, 0.5, wood, cx, 0.46, tz)
    for (const lx of [-0.2, 0.2]) for (const lz of [-0.2, 0.2]) b.box(0.05, 0.46, 0.05, wood, cx + lx, 0, tz + lz)
    b.box(0.06, 0.6, 0.5, wood, cx + sx * 0.25, 0.5, tz)
  }
  b.cyl(0.01, 1.6, b.mat('#111', 0.5), tx, 2.6, tz, 4)
  b.cyl(0.32, 0.25, b.mat('#1f6b45', 0.5, 0.3), tx, 2.4, tz, 16, 0.12)
  b.cyl(0.26, 0.02, b.glow('#fff1c8', 2.5), tx, 2.39, tz, 16)
  b.sign('Duels', '#1f6b45', '#f7cf5a', 1.0, 0.3, tx, 1.25, tz - 0.9, 0.5)
  // booth along the left wall
  b.box(0.6, 0.5, 2.4, b.mat('#b5483a', 0.7), X0 + 0.4, 0, 0.9)
  b.box(0.2, 1.1, 2.4, b.mat('#b5483a', 0.7), X0 + 0.1, 0, 0.9)
  b.box(0.8, 0.75, 1.2, wood, X0 + 1.2, 0, 0.9)

  let acc = 0
  const cam: V3 = [-0.7, 2.7, 7.2]
  return {
    root: b.finish(),
    keepers: [
      {
        name: 'Mo',
        look: { skin: '#6b4423', hair: 'buzz', hairColor: '#111111', face: 'calm', outfit: 'hoodie', hat: 'beanie' },
        tint: { Purple: '#1d1d24', LightBlue: '#2a2a38' },
        x: -2.6,
        z: -3.35,
        ry: face(cam, -2.6, -3.35),
      },
    ],
    cam: { pos: cam, look: [-0.9, 1.3, -1.2], fov: 42 },
    focus: [[-2.6, 1.9, -3.35], [tx, 0.8, tz], [-2.6, 3.4, Z0]],
    mood: {
      bg: 0x1a1424,
      hemi: 0.55,
      sky: 0x8a7ab8,
      ground: 0x2a1a1a,
      sun: 0.35,
      sunColor: 0xffc890,
      env: 0.35,
      exposure: 1.1,
      bloom: 0.55,
      threshold: 0.75,
      lamps: [
        { x: -2.6, y: 3.2, z: -2.2, color: 0xffb066, power: 22, dist: 9 },
        { x: tx, y: 2.2, z: tz, color: 0xfff1c8, power: 14, dist: 6 },
        { x: 2.6, y: 2.6, z: -2.8, color: 0x7aa8ff, power: 8, dist: 6 },
        { x: -0.5, y: 3.2, z: 2.2, color: 0xff7ac0, power: 10, dist: 9 },
      ],
    },
    picks: b.picks,
    textures: b.textures,
    update: (dt, t) => {
      acc += dt
      if (acc > 1) (acc = 0), drawTv(t)
    },
  }
}

const BUILDERS: Record<ShopRoomId, () => ShopScene> = { clothing: threads, burger, mart, dealership: motors, bar: dive }
export const buildShopRoom = (id: ShopRoomId) => BUILDERS[id]()
