// The Stock Exchange outside: a classical stone building (Downtown) with a portico of columns, a pediment,
// a bronze bull on the steps and a scrolling LED price ticker across the frieze (live BTC / SOL / ETH).
// Local model faces +z (cityWorld's place() turns it to the street). Static parts use the shared city
// materials so bakeStatic merges them into existing buckets; the ticker is the one extra mesh.
import * as THREE from 'three'
import { facadeOf, glowMat, pbox, plainMat, signBoard } from './cityKit'
import { fbox } from './props'
import { fmtPct, fmtUsd, SYMS, watchPulse, type Pulse } from '../game/marketPulse'

export const EXCHANGE_W = 13
export const EXCHANGE_D = 7
export const EXCHANGE_DOOR = { w: 2, h: 3 } // the doorway on the front wall, between the middle columns
const FRONT = 3.0 // local z of the front wall (the columns stand in front of it)

const STONE = 0xebe4d4
const BRONZE = 0x8a5a2b

const SLOT = 760 // px per price on the ticker canvas (96 px tall)

function tickerTexture() {
  const c = document.createElement('canvas')
  c.width = SLOT * 3
  c.height = 96
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.anisotropy = 4
  const ctx = c.getContext('2d')!
  const draw = (p: Pulse | null) => {
    ctx.fillStyle = '#05070a'
    ctx.fillRect(0, 0, c.width, c.height)
    // LED dot grid
    ctx.fillStyle = 'rgba(255,255,255,0.05)'
    for (let x = 2; x < c.width; x += 6) for (let y = 2; y < c.height; y += 6) ctx.fillRect(x, y, 2, 2)
    ctx.font = 'bold 60px "Courier New", monospace'
    ctx.textBaseline = 'middle'
    // one copy of the three prices in fixed slots; the texture wraps (RepeatWrapping) so it loops seamlessly
    SYMS.forEach((sym, i) => {
      const d = p?.day[sym] ?? null
      const chg = d == null ? '' : `${d >= 0 ? '▲' : '▼'} ${fmtPct(d)}`
      let x = i * SLOT + 30
      ctx.fillStyle = '#ffd166'
      ctx.fillText(sym.toUpperCase(), x, 50)
      x += ctx.measureText(sym.toUpperCase() + ' ').width
      const price = fmtUsd(p?.price[sym] ?? null)
      ctx.fillStyle = '#ffffff'
      ctx.fillText(price, x, 50)
      x += ctx.measureText(price + ' ').width
      ctx.fillStyle = d != null && d < 0 ? '#ff4d5e' : '#2dff8a'
      ctx.fillText(chg, x, 50)
      ctx.fillStyle = '#3a4150'
      ctx.fillRect((i + 1) * SLOT - 14, 30, 8, 36) // divider
    })
    tex.needsUpdate = true
  }
  draw(null)
  return { tex, draw }
}

/** Build the building. Returns the model (local, door on +z) and its footprint for place(). */
export function stockExchange() {
  const s = new THREE.Group()
  const stone = plainMat(STONE, 0.75)
  const dark = plainMat(0x2a2f3a, 0.35, 0.4)
  // body (plaster with windows on the sides and back) and a stone plinth
  s.add(fbox(EXCHANGE_W, 10, FRONT + 3.5, facadeOf('white'), 0, 0, (FRONT - 3.5) / 2))
  s.add(pbox(EXCHANGE_W + 0.6, 0.4, EXCHANGE_D + 0.4, stone, 0, 0, 0.1))
  // three low steps up to the portico (walkable: shallow and visual only)
  for (let i = 0; i < 3; i++) s.add(pbox(EXCHANGE_W - 1 - i * 0.4, 0.13, 0.4, stone, 0, i * 0.13, FRONT + 1.55 - i * 0.4, false))
  // doorway and its frame on the front wall
  s.add(pbox(EXCHANGE_DOOR.w, EXCHANGE_DOOR.h, 0.14, dark, 0, 0.4, FRONT + 0.06, false))
  s.add(pbox(EXCHANGE_DOOR.w + 0.6, 0.3, 0.24, stone, 0, 0.4 + EXCHANGE_DOOR.h, FRONT + 0.1, false))
  // six columns (base, shaft, capital), a wider gap in the middle for the door
  const colX = [-5.6, -3.6, -1.6, 1.6, 3.6, 5.6]
  const shaftGeo = new THREE.CylinderGeometry(0.3, 0.34, 7.1, 14)
  for (const x of colX) {
    s.add(pbox(0.8, 0.3, 0.8, stone, x, 0.4, FRONT + 0.6))
    const shaft = new THREE.Mesh(shaftGeo, stone)
    shaft.position.set(x, 0.7 + 3.55, FRONT + 0.6)
    shaft.castShadow = shaft.receiveShadow = true
    s.add(shaft)
    s.add(pbox(0.85, 0.3, 0.85, stone, x, 7.8, FRONT + 0.6))
  }
  // entablature: architrave, the LED frieze, cornice
  s.add(pbox(EXCHANGE_W + 0.4, 0.5, EXCHANGE_D + 0.6, stone, 0, 8.1, 0.15))
  s.add(pbox(EXCHANGE_W + 0.4, 1.3, EXCHANGE_D + 0.4, dark, 0, 8.6, 0.1))
  s.add(pbox(EXCHANGE_W + 0.9, 0.35, EXCHANGE_D + 0.9, stone, 0, 9.9, 0.15))
  // thin glowing rails above and below the ticker
  s.add(pbox(EXCHANGE_W + 0.42, 0.06, 0.06, glowMat(0x2dff8a, 3, 0.8), 0, 8.6, FRONT + 0.88, false))
  s.add(pbox(EXCHANGE_W + 0.42, 0.06, 0.06, glowMat(0x2dff8a, 3, 0.8), 0, 9.84, FRONT + 0.88, false))
  // pediment: a triangular prism over the portico
  const tri = new THREE.Shape()
  tri.moveTo(-(EXCHANGE_W + 0.9) / 2, 0)
  tri.lineTo((EXCHANGE_W + 0.9) / 2, 0)
  tri.lineTo(0, 2.1)
  tri.closePath()
  const ped = new THREE.Mesh(new THREE.ExtrudeGeometry(tri, { depth: EXCHANGE_D + 0.9, bevelEnabled: false }), stone)
  ped.position.set(0, 10.25, 0.15 - (EXCHANGE_D + 0.9) / 2)
  ped.castShadow = ped.receiveShadow = true
  s.add(ped)
  // gold disc in the pediment
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.12, 20), plainMat(0xd4a73a, 0.3, 0.8))
  disc.rotation.x = Math.PI / 2
  disc.position.set(0, 10.95, 0.15 + (EXCHANGE_D + 0.9) / 2 + 0.03)
  s.add(disc)
  // name over the door, under the frieze
  s.add(signBoard('Stock Exchange', '#1d1b3a', 6.4, 0.85, 0, 6.6, FRONT + 0.2, '#ffd166'))
  // bronze bull on the steps, left of the door (has its own blocker in cityWorld)
  const bronze = plainMat(BRONZE, 0.35, 0.85)
  const bull = new THREE.Group()
  bull.add(pbox(1.8, 0.8, 0.8, bronze, 0, 0.55, 0)) // body
  bull.add(pbox(0.6, 0.6, 0.6, bronze, 1.05, 0.65, 0)) // head, lowered to charge
  for (const z of [-0.3, 0.3]) bull.add(pbox(0.1, 0.1, 0.45, plainMat(0xe9e0c8, 0.4), 1.2, 1.2, z * 1.4)) // horns
  for (const x of [-0.7, 0.7]) for (const z of [-0.28, 0.28]) bull.add(pbox(0.2, 0.55, 0.2, bronze, x, 0, z)) // legs
  bull.add(pbox(0.9, 0.12, 0.95, stone, 0, -0.12, 0, false)) // plinth slab
  bull.position.set(-4.6, 0.12, FRONT + 1.55)
  s.add(bull)

  // the LED ticker (emissive canvas, scrolls on its own whenever it is drawn)
  const { tex, draw } = tickerTexture()
  tex.repeat.set(((EXCHANGE_W + 0.2) / 1.1) * 96 / (SLOT * 3), 1) // undistorted letters: plane aspect x canvas height
  const tm = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 1.5, roughness: 0.5 })
  const ticker = new THREE.Mesh(new THREE.PlaneGeometry(EXCHANGE_W + 0.2, 1.1), tm)
  ticker.position.set(0, 8.6 + 0.65, FRONT + 0.92)
  ticker.userData.dynamic = true // keep it out of bakeStatic, it animates
  ticker.castShadow = false
  ticker.onBeforeRender = () => {
    tex.offset.x = ((performance.now() / 1000) * 0.045) % 1
  }
  s.add(ticker)
  watchPulse(draw) // the city world is cached for the session, so this stays subscribed (one fetch a minute)

  return { group: s, w: EXCHANGE_W, d: EXCHANGE_D, bull: { x: -4.6, z: FRONT + 1.55, w: 2.2, d: 0.9 } }
}
