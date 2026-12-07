// Blocky characters, cars, palms and city props, all built from boxes in code.
import * as THREE from 'three'
import { CARS, HatId, Look, OUTFITS } from '../game/state'
import { box, facadeTex, group, hex, mat, pixelTex, rng, signTex } from './kit'

// ---------- characters ----------
const faceCache = new Map<string, THREE.Texture>()
function faceTex(skin: string, face: Look['face']) {
  const k = skin + face
  let t = faceCache.get(k)
  if (t) return t
  t = pixelTex(8, 8, (c) => {
    c.fillStyle = skin
    c.fillRect(0, 0, 8, 8)
    c.fillStyle = '#1d1b3a'
    if (face === 'shades') {
      c.fillRect(1, 3, 6, 1)
      c.fillRect(1, 3, 2, 2)
      c.fillRect(5, 3, 2, 2)
    } else if (face === 'calm') {
      c.fillRect(2, 3, 1, 1)
      c.fillRect(5, 3, 1, 1)
    } else {
      c.fillRect(2, 3, 1, 2)
      c.fillRect(5, 3, 1, 2)
    }
    if (face === 'grin') {
      c.fillRect(2, 6, 4, 1)
      c.fillStyle = '#ffffff'
      c.fillRect(3, 6, 2, 1)
    } else if (face === 'calm') {
      c.fillRect(3, 6, 2, 1)
    } else {
      c.fillRect(2, 5, 1, 1)
      c.fillRect(5, 5, 1, 1)
      c.fillRect(3, 6, 2, 1)
    }
    c.fillStyle = 'rgba(255,120,120,0.45)'
    c.fillRect(1, 5, 1, 1)
    c.fillRect(6, 5, 1, 1)
  })
  faceCache.set(k, t)
  return t
}

function hat(id: HatId) {
  const g = new THREE.Group()
  const top = 1.62 + 0.62 // head top
  switch (id) {
    case 'cap':
      g.add(box(0.66, 0.2, 0.66, 0xff6b57, 0, top - 0.04, 0), box(0.5, 0.06, 0.3, 0xff6b57, 0, top - 0.04, 0.45))
      break
    case 'beanie':
      g.add(box(0.68, 0.28, 0.68, 0x7b61ff, 0, top - 0.12, 0), box(0.72, 0.1, 0.72, 0x5a44d6, 0, top - 0.14, 0), box(0.14, 0.14, 0.14, 0xffffff, 0, top + 0.16, 0))
      break
    case 'bucket':
      g.add(box(0.9, 0.05, 0.9, 0xf3d9a4, 0, top - 0.06, 0), box(0.62, 0.24, 0.62, 0xf3d9a4, 0, top - 0.04, 0))
      break
    case 'cowboy':
      g.add(box(1.1, 0.05, 1.0, 0x9b5e2e, 0, top - 0.04, 0), box(0.56, 0.32, 0.5, 0x9b5e2e, 0, top, 0), box(0.58, 0.06, 0.52, 0x3a2414, 0, top + 0.02, 0))
      break
    case 'crown': {
      g.add(box(0.62, 0.12, 0.62, 0xf2c230, 0, top - 0.02, 0))
      for (const [x, z] of [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25], [0, 0.25]])
        g.add(box(0.12, 0.14, 0.12, 0xf2c230, x, top + 0.1, z))
      g.add(box(0.08, 0.08, 0.04, 0xe2483d, 0, top + 0.02, 0.32))
      break
    }
  }
  return g
}

function hair(look: Look) {
  const g = new THREE.Group()
  const c = look.hairColor
  const top = 2.24
  switch (look.hair) {
    case 'short':
      g.add(box(0.66, 0.14, 0.66, c, 0, top - 0.06, 0), box(0.66, 0.28, 0.12, c, 0, top - 0.3, -0.28), box(0.66, 0.1, 0.1, c, 0, top - 0.14, 0.3))
      break
    case 'buzz':
      g.add(box(0.63, 0.06, 0.63, c, 0, top - 0.03, 0))
      break
    case 'long':
      g.add(box(0.68, 0.14, 0.68, c, 0, top - 0.06, 0), box(0.7, 0.8, 0.14, c, 0, top - 0.86, -0.3), box(0.12, 0.5, 0.6, c, -0.33, top - 0.56, -0.02), box(0.12, 0.5, 0.6, c, 0.33, top - 0.56, -0.02))
      break
    case 'curly':
      for (let i = 0; i < 9; i++) g.add(box(0.26, 0.24, 0.26, c, -0.22 + (i % 3) * 0.22, top - 0.08 + (i % 2) * 0.05, -0.22 + Math.floor(i / 3) * 0.22))
      break
    case 'bun':
      g.add(box(0.66, 0.12, 0.66, c, 0, top - 0.05, 0), box(0.3, 0.26, 0.3, c, 0, top + 0.04, -0.18), box(0.66, 0.3, 0.12, c, 0, top - 0.34, -0.28))
      break
  }
  return g
}

export interface CharacterRig extends THREE.Group {
  userData: { legL: THREE.Object3D; legR: THREE.Object3D; armL: THREE.Object3D; armR: THREE.Object3D; walk: number }
}

function limb(w: number, h: number, d: number, color: THREE.ColorRepresentation, x: number, y: number, skinEnd?: string) {
  // pivot at the top so limbs swing from the hip/shoulder
  const pivot = new THREE.Group()
  pivot.position.set(x, y, 0)
  const m = box(w, h, d, color, 0, -h, 0)
  pivot.add(m)
  if (skinEnd) pivot.add(box(w * 0.9, 0.14, d * 0.9, skinEnd, 0, -h - 0.12, 0))
  return pivot
}

/** Blocky character ~2.3 units tall, facing +z. */
export function character(look: Look): CharacterRig {
  const o = OUTFITS.find((x) => x.id === look.outfit) ?? OUTFITS[0]
  const g = new THREE.Group() as CharacterRig
  const legL = limb(0.32, 0.78, 0.34, o.bottom, -0.18, 0.86)
  const legR = limb(0.32, 0.78, 0.34, o.bottom, 0.18, 0.86)
  g.add(legL, legR, box(0.3, 0.1, 0.4, 0x2a2a38, -0.18, 0, 0.03), box(0.3, 0.1, 0.4, 0x2a2a38, 0.18, 0, 0.03))
  g.add(box(0.76, 0.78, 0.4, o.top, 0, 0.84, 0))
  if (o.id === 'suit') g.add(box(0.1, 0.5, 0.02, 0xe2483d, 0, 1.06, 0.21), box(0.24, 0.12, 0.02, 0xffffff, 0, 1.52, 0.21))
  if (o.id === 'gold') g.add(box(0.06, 0.7, 0.02, 0x14141f, 0, 0.88, 0.21))
  if (o.id === 'floral') for (const [x, y] of [[-0.2, 1.3], [0.15, 1.1], [-0.1, 0.95], [0.22, 1.42]]) g.add(box(0.1, 0.1, 0.02, 0xe2483d, x, y, 0.21, { outline: false }))
  const armL = limb(0.24, 0.62, 0.3, o.top, -0.51, 1.6, look.skin)
  const armR = limb(0.24, 0.62, 0.3, o.top, 0.51, 1.6, look.skin)
  g.add(armL, armR)
  const skin = mat(look.skin)
  const faceM = mat(0xffffff, { map: faceTex(look.skin, look.face) })
  g.add(box(0.6, 0.6, 0.6, look.skin, 0, 1.62, 0, { material: [skin, skin, skin, skin, faceM, skin] }))
  g.add(hair(look))
  if (look.hat !== 'none') g.add(hat(look.hat))
  g.userData = { legL, legR, armL, armR, walk: 0 }
  return g
}

export function animateWalk(c: CharacterRig, moving: boolean, dt: number) {
  const u = c.userData
  u.walk = moving ? u.walk + dt * 10 : u.walk * 0.8
  const a = moving ? Math.sin(u.walk) * 0.7 : 0
  u.legL.rotation.x = a
  u.legR.rotation.x = -a
  u.armL.rotation.x = -a * 0.8
  u.armR.rotation.x = a * 0.8
}

export function hatOnly(id: HatId) {
  const h = hat(id)
  h.position.y = -2.1
  return h
}

// ---------- cars ----------
export function car(carId: string) {
  const c = CARS.find((x) => x.id === carId) ?? CARS[0]
  const g = new THREE.Group()
  const L = c.kind === 'compact' ? 2.6 : c.kind === 'suv' ? 3.6 : 3.4
  const W = c.kind === 'compact' ? 1.5 : 1.7
  const bodyH = c.kind === 'super' ? 0.45 : c.kind === 'suv' ? 0.8 : 0.6
  const cabH = c.kind === 'super' ? 0.4 : c.kind === 'suv' ? 0.7 : 0.55
  const lift = 0.3
  g.add(box(W, bodyH, L, c.color, 0, lift, 0))
  const cabL = c.kind === 'super' ? L * 0.4 : L * 0.55
  g.add(box(W * 0.86, cabH, cabL, 0x9fd8ec, 0, lift + bodyH, c.kind === 'super' ? -0.1 : -0.15))
  g.add(box(W * 0.88, 0.06, cabL * 0.9, c.color, 0, lift + bodyH + cabH, c.kind === 'super' ? -0.1 : -0.15))
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(box(0.3, 0.5, 0.5, 0x1d1b3a, sx * (W / 2 - 0.05), 0, sz * (L / 2 - 0.55)))
  for (const sx of [-1, 1]) {
    g.add(box(0.3, 0.14, 0.06, 0xfff3b0, sx * (W / 2 - 0.3), lift + bodyH - 0.25, L / 2, { outline: false }))
    g.add(box(0.3, 0.12, 0.06, 0xe2483d, sx * (W / 2 - 0.3), lift + bodyH - 0.25, -L / 2, { outline: false }))
  }
  if (c.kind === 'super') g.add(box(W, 0.08, 0.3, 0x1d1b3a, 0, lift + bodyH + 0.25, -L / 2 + 0.2))
  return g
}

// ---------- nature & props ----------
export function palm(seed = 1, height = 4) {
  const r = rng(seed)
  const g = new THREE.Group()
  const lean = (r() - 0.5) * 0.25
  for (let i = 0; i < 6; i++) g.add(box(0.36, height / 6, 0.36, i % 2 ? 0x8b5a33 : 0x7a4e2b, lean * i, (i * height) / 6, 0))
  const top = new THREE.Group()
  top.position.set(lean * 6, height, 0)
  for (let k = 0; k < 6; k++) {
    const leaf = box(0.5, 0.12, 2.2, k % 2 ? 0x2f8f5b : 0x3aa66a, 0, 0, 1.1)
    const piv = new THREE.Group()
    piv.add(leaf)
    piv.rotation.y = (k / 6) * Math.PI * 2 + r()
    piv.rotation.x = 0.35
    top.add(piv)
  }
  top.add(box(0.5, 0.4, 0.5, 0x2f8f5b, 0, -0.1, 0), box(0.2, 0.2, 0.2, 0x6b4128, 0.25, -0.3, 0.1))
  g.add(top)
  return g
}

export function bush(x: number, z: number, s = 1) {
  return group(box(1 * s, 0.6 * s, 1 * s, 0x3aa66a, x, 0, z), box(0.6 * s, 0.4 * s, 0.6 * s, 0x2f8f5b, x + 0.2 * s, 0.5 * s, z - 0.1 * s))
}

export function lamp(x: number, z: number) {
  return group(box(0.14, 2.6, 0.14, 0x3a3a50, x, 0, z), box(0.4, 0.2, 0.4, 0xffe39a, x, 2.6, z))
}

// ---------- buildings ----------
export interface BuildingSpec {
  w: number
  d: number
  h: number
  wall: string
  roof: string
  sign: string
  signBg: string
  seed?: number
  glassFront?: boolean
  floors?: number
}

/** Generic shop/house block: windowed facades, door and sign on the +z face, overhanging roof. */
export function building(s: BuildingSpec) {
  const g = new THREE.Group()
  const floors = s.floors ?? Math.max(1, Math.round(s.h / 2.6))
  const side = mat(0xffffff, { map: facadeTex(s.wall, Math.max(2, Math.round(s.d / 1.4)), floors, s.seed) })
  const front = mat(0xffffff, { map: facadeTex(s.wall, Math.max(2, Math.round(s.w / 1.4)), floors, (s.seed ?? 1) + 7, s.glassFront ? '#bfe9f7' : undefined) })
  const plain = mat(s.wall)
  const roof = mat(s.roof)
  // faces: +x, -x, +y, -y, +z, -z
  g.add(box(s.w, s.h, s.d, s.wall, 0, 0, 0, { material: [side, side, roof, plain, front, plain] }))
  g.add(box(s.w + 0.4, 0.3, s.d + 0.4, s.roof, 0, s.h, 0))
  g.add(box(s.w + 0.1, 0.22, s.d + 0.1, s.wall, 0, s.h + 0.3, 0))
  // door + step + awning
  g.add(box(1.1, 1.8, 0.12, 0x2a2238, 0, 0, s.d / 2 + 0.02), box(1.6, 0.12, 0.8, 0xb8b4a8, 0, 0, s.d / 2 + 0.4))
  g.add(box(Math.min(s.w - 0.4, 3), 0.12, 0.9, s.roof, 0, 2.15, s.d / 2 + 0.45))
  // sign board above the door
  const t = signTex(s.sign, s.signBg)
  const sw = Math.min(s.w - 0.3, (t.image as HTMLCanvasElement).width / 18)
  const signM = mat(0xffffff, { map: t })
  g.add(box(sw, 0.62, 0.12, s.signBg, 0, Math.min(s.h - 0.8, 2.5), s.d / 2 + 0.08, { material: [mat(s.signBg), mat(s.signBg), mat(s.signBg), mat(s.signBg), signM, mat(s.signBg)] }))
  return g
}

export function tower(w: number, d: number, h: number, wall: string, seed: number, crown = 0x1d1b3a) {
  const floors = Math.round(h / 1.6)
  const f = mat(0xffffff, { map: facadeTex(wall, Math.round(w / 0.9), floors, seed, '#8fd0ea') })
  const f2 = mat(0xffffff, { map: facadeTex(wall, Math.round(d / 0.9), floors, seed + 3, '#8fd0ea') })
  const top = mat(hex(crown))
  return group(
    box(w, h, d, wall, 0, 0, 0, { material: [f2, f2, top, top, f, f] }),
    box(w * 0.7, 0.8, d * 0.7, crown, 0, h, 0),
    box(0.12, 1.6, 0.12, 0xdddddd, w * 0.2, h + 0.8, 0),
  )
}

export function billboard(text: string) {
  const t = pixelTex(48, 24, (c) => {
    c.fillStyle = '#ffd166'
    c.fillRect(0, 0, 48, 24)
    c.fillStyle = '#1d1b3a'
    c.font = '9px Bungee, "Arial Black", sans-serif'
    c.textAlign = 'center'
    c.fillText(text, 24, 10)
    c.fillRect(8, 14, 6, 6)
    c.fillStyle = '#2f8f5b'
    c.fillRect(18, 12, 6, 8)
    c.fillStyle = '#ff6b57'
    c.fillRect(28, 16, 6, 4)
  })
  const m = mat(0xffffff, { map: t })
  const y = mat(0xffd166)
  return group(box(0.25, 2.2, 0.25, 0x3a3a50, -1, 0, 0), box(0.25, 2.2, 0.25, 0x3a3a50, 1, 0, 0), box(3.2, 1.6, 0.2, 0xffd166, 0, 2.2, 0, { material: [y, y, y, y, m, y] }))
}
