// Characters (via human.ts), cars, palms and city props, built in code.
import { seatHuman } from './glbCharacter'
import * as THREE from 'three'
import { CARS, HatId, Look } from '../game/state'
import { buildCharacter, buildHatOnly, seatPose, walkCycle, type CharacterRig } from './human'
import { box, facadeTex, group, hex, mat, pixelTex, rng, signTex } from './kit'
import { carLoaded, glbCar } from './carGLB'

// ---------- characters (HD stylised humans, built in human.ts) ----------
export type { CharacterRig }

/** Rounded, HD-shaded character ~2.3 units tall, feet at y=0, facing +z. See human.ts for the rig. */
export function character(look: Look): CharacterRig {
  return buildCharacter(look)
}

/** Walk cycle; call every frame. Eases back to rest when `moving` is false. Ignored while seated. */
export function animateWalk(c: CharacterRig, moving: boolean, dt: number) {
  walkCycle(c, moving, dt)
}

/** Driving pose on/off. Seated: place the rig origin under the hips at seatTopY - RIG.seatContactY (0.77). */
export function setSeated(c: CharacterRig, seated: boolean) {
  seatPose(c, seated)
  seatHuman(c, seated)
}

/** Just the hat, offset so portrait.ts frames it (head top ~2.24 -> y offset -2.1). */
export function hatOnly(id: HatId) {
  return buildHatOnly(id)
}

// ---------- cars ----------
/**
 * A static car at the original toy size (world size / 1.3), facing +z: the real GLB car (carGLB.ts) when its
 * model has loaded (it starts loading at boot), else the procedural box car.
 */
export function car(carId: string) {
  if (carLoaded(carId)) {
    const m = glbCar(carId, false)
    if (m) {
      m.scale.setScalar(1 / 1.3)
      const g = new THREE.Group()
      g.add(m)
      return g
    }
  }
  return boxCar(carId)
}

/** The original box car (also what bakedCar() collapses as its placeholder). */
export function boxCar(carId: string) {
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
