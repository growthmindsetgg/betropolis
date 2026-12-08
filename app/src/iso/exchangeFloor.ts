// The Stock Exchange trading floor: one renderer, a slowly drifting camera, a big board on the back wall,
// ticker tape round the walls, three trading pits (Crypto, Macro, Tech) and a crowd of traders that
// follows the market (cheer + green confetti when BTC/SOL rip, heads in hands + red board when they dump).
// Crowd: cheap procedural people (props.ts pedestrian) cloned from a few looks, plus up to 4 animated
// GLB humans (glbCharacter.ts). Speech bubbles are DOM elements projected from the traders' heads.
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { FACES, HAIR_COLORS, HAIRS, type Look, SKINS } from '../game/state'
import { change5m, fmtPct, fmtUsd, type Mood, type Pulse, SYMS } from '../game/marketPulse'
import { attachHuman, driveHuman, waveHuman } from './glbCharacter'
import type { CharacterRig } from './models'
import { pedestrian } from './props'

export type PitId = 'crypto' | 'macro' | 'tech'
export const PITS: { id: PitId; name: string; colour: string; x: number; z: number }[] = [
  { id: 'crypto', name: 'Crypto', colour: '#14f195', x: -9.5, z: -2 },
  { id: 'macro', name: 'Macro', colour: '#ffd166', x: 0, z: -5 },
  { id: 'tech', name: 'Tech', colour: '#7aa8ff', x: 9.5, z: -2 },
]
export interface BoardRow { pit: PitId; q: string; yes: number | null }

export interface Floor {
  setPulse(p: Pulse): void
  setRows(rows: BoardRow[], loaded?: boolean): void
  setMood(m: Mood): void
  bell(): void
  say(text: string): void
  pick(clientX: number, clientY: number): PitId | null
  setHover(p: PitId | null): void
  setPaused(p: boolean): void
  readonly mood: Mood
  dispose(): void
}

const W = 40 // floor width (x)
const D = 30 // floor depth (z), back wall at z = -D/2
const H = 14 // ceiling
const BACK = -D / 2

function canvasTex(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return { c, ctx: c.getContext('2d')!, tex }
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s)

/** Throws if WebGL is unavailable (the screen then shows its flat version). */
export function createFloor(host: HTMLElement, onPick?: (p: PitId) => void): Floor {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.0
  renderer.domElement.className = 'sx-canvas'
  host.appendChild(renderer.domElement)
  const disposables: { dispose(): void }[] = []
  const track = <T extends { dispose(): void }>(d: T) => (disposables.push(d), d)

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x1a1d2b)
  scene.fog = new THREE.Fog(0x1a1d2b, 30, 70)
  const pmrem = new THREE.PMREMGenerator(renderer)
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  pmrem.dispose()
  scene.environment = env
  track(env)
  const camera = new THREE.PerspectiveCamera(46, 16 / 9, 0.1, 120)
  scene.add(new THREE.HemisphereLight(0xfff1dc, 0x3a3044, 1.1))
  const key = new THREE.DirectionalLight(0xfff1d6, 1.6)
  key.position.set(6, 18, 10)
  scene.add(key)

  // ---------- room ----------
  const std = (color: number, roughness = 0.7, metalness = 0) => track(new THREE.MeshStandardMaterial({ color, roughness, metalness }))
  const boxAt = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => {
    const g = track(new THREE.BoxGeometry(w, h, d))
    const mesh = new THREE.Mesh(g, m)
    mesh.position.set(x, y + h / 2, z)
    scene.add(mesh)
    return mesh
  }
  // floor: polished dark parquet with a gold inlay grid
  {
    const { c, ctx, tex } = canvasTex(512, 512)
    ctx.fillStyle = '#3a2a22'
    ctx.fillRect(0, 0, 512, 512)
    for (let i = 0; i < 16; i++) {
      ctx.fillStyle = i % 2 ? '#43312a' : '#35261f'
      ctx.fillRect(0, i * 32, 512, 30)
    }
    ctx.fillStyle = '#b8903c'
    ctx.fillRect(0, 0, 512, 6)
    ctx.fillRect(0, 0, 6, 512)
    void c
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping
    tex.repeat.set(W / 5, D / 5)
    track(tex)
    const m = track(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.32, metalness: 0.05 }))
    const f = new THREE.Mesh(track(new THREE.PlaneGeometry(W, D)), m)
    f.rotation.x = -Math.PI / 2
    scene.add(f)
  }
  const wall = std(0xd8ccb4, 0.85)
  const wood = std(0x4a2f22, 0.45)
  const gold = std(0xd4a73a, 0.3, 0.85)
  boxAt(W, H, 0.4, wall, 0, 0, BACK - 0.2)
  boxAt(0.4, H, D, wall, -W / 2 - 0.2, 0, 0)
  boxAt(0.4, H, D, wall, W / 2 + 0.2, 0, 0)
  boxAt(W, 0.4, D, std(0x2a2c3a, 0.9), 0, H, 0)
  // wainscot and pilasters
  boxAt(W, 1.4, 0.1, wood, 0, 0, BACK + 0.05)
  boxAt(0.1, 1.4, D, wood, -W / 2 + 0.05, 0, 0)
  boxAt(0.1, 1.4, D, wood, W / 2 - 0.05, 0, 0)
  for (const z of [-10, -2, 6]) for (const s of [-1, 1]) boxAt(1, H, 1, wall, s * (W / 2 - 0.5), 0, z)
  for (const x of [-16, 16]) boxAt(1, H, 1, wall, x, 0, BACK + 0.5)
  // ceiling light panels
  const panel = track(new THREE.MeshBasicMaterial({ color: 0xfff4dc }))
  for (const x of [-12, 0, 12]) for (const z of [-8, 2]) boxAt(6, 0.08, 3, panel, x, H - 0.1, z)

  // ---------- the big board ----------
  const BW = 22
  const BH = 8.4
  const board = canvasTex(2048, 782)
  track(board.tex)
  const boardMat = track(new THREE.MeshBasicMaterial({ map: board.tex, toneMapped: false }))
  const boardMesh = new THREE.Mesh(track(new THREE.PlaneGeometry(BW, BH)), boardMat)
  boardMesh.position.set(0, 2.6 + BH / 2, BACK + 0.12)
  scene.add(boardMesh)
  boxAt(BW + 0.6, BH + 0.6, 0.2, std(0x101218, 0.4, 0.6), 0, 2.3, BACK + 0.02)
  boxAt(BW + 0.8, 0.12, 0.3, gold, 0, 2.3 + BH + 0.6, BACK + 0.1)
  let pulse: Pulse | null = null
  let rows: BoardRow[] = []
  let rowsLoaded = false
  let mood: Mood = 'flat'
  let bellUntil = 0
  const drawBoard = () => {
    const { ctx } = board
    const bw = 2048
    ctx.fillStyle = '#06080d'
    ctx.fillRect(0, 0, bw, 782)
    ctx.fillStyle = '#0d1220'
    ctx.fillRect(0, 0, bw, 96)
    ctx.font = 'bold 54px "Courier New", monospace'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#ffd166'
    ctx.fillText('BETROPOLIS STOCK EXCHANGE', 36, 50)
    ctx.textAlign = 'right'
    const bell = performance.now() < bellUntil
    ctx.fillStyle = bell ? '#ffd166' : mood === 'up' ? '#2dff8a' : mood === 'down' ? '#ff4d5e' : '#9fb4d8'
    ctx.fillText(bell ? '\u{1F514} OPENING BELL' : mood === 'up' ? 'BULL RUN' : mood === 'down' ? 'SELL-OFF' : 'MARKET OPEN', bw - 36, 50)
    ctx.textAlign = 'left'
    // prices (left)
    SYMS.forEach((s, i) => {
      const y = 175 + i * 150
      const d5 = change5m(s)
      const d = pulse?.day[s] ?? null
      ctx.font = 'bold 64px "Courier New", monospace'
      ctx.fillStyle = '#ffd166'
      ctx.fillText(s.toUpperCase(), 40, y)
      ctx.font = 'bold 84px "Courier New", monospace'
      ctx.fillStyle = '#ffffff'
      ctx.fillText(fmtUsd(pulse?.price[s] ?? null), 190, y)
      ctx.font = 'bold 40px "Courier New", monospace'
      ctx.fillStyle = d != null && d < 0 ? '#ff4d5e' : '#2dff8a'
      ctx.fillText(d == null ? '24h —' : `24h ${fmtPct(d)}`, 190, y + 62)
      ctx.fillStyle = d5 != null && d5 < 0 ? '#ff4d5e' : '#2dff8a'
      ctx.fillText(d5 == null ? '' : `5m ${fmtPct(d5)}`, 560, y + 62)
    })
    // odds (right)
    const x0 = 900
    ctx.fillStyle = '#1b2236'
    ctx.fillRect(x0 - 30, 110, 4, 640)
    ctx.font = 'bold 40px "Courier New", monospace'
    ctx.fillStyle = '#9fb4d8'
    ctx.fillText('OPEN MARKETS', x0, 140)
    ctx.textAlign = 'right'
    ctx.fillText('YES', bw - 40, 140)
    ctx.textAlign = 'left'
    const list = rows.slice(0, 7)
    if (!list.length) {
      ctx.fillStyle = '#5d6a88'
      ctx.fillText(rowsLoaded ? 'No open markets right now' : 'Loading odds…', x0, 230)
    }
    list.forEach((r, i) => {
      const y = 225 + i * 78
      const pit = PITS.find((p) => p.id === r.pit)!
      ctx.fillStyle = pit.colour
      ctx.fillRect(x0, y - 22, 14, 44)
      ctx.font = 'bold 34px "Courier New", monospace'
      ctx.fillStyle = '#e8ecf6'
      ctx.fillText(clip(r.q, 42), x0 + 30, y)
      ctx.textAlign = 'right'
      ctx.font = 'bold 44px "Courier New", monospace'
      ctx.fillStyle = r.yes == null ? '#5d6a88' : r.yes >= 0.5 ? '#2dff8a' : '#ff9f43'
      ctx.fillText(r.yes == null ? '—' : `${Math.round(r.yes * 100)}%`, bw - 40, y)
      ctx.textAlign = 'left'
    })
    board.tex.needsUpdate = true
  }
  drawBoard()

  // ---------- ticker tape round the walls ----------
  const tape = canvasTex(2400, 64)
  track(tape.tex)
  tape.tex.wrapS = THREE.RepeatWrapping
  const tapes: THREE.Texture[] = [] // one clone per wall (own repeat); each needs its own upload flag
  const drawTape = () => {
    const { ctx } = tape
    ctx.fillStyle = '#05070a'
    ctx.fillRect(0, 0, 2400, 64)
    ctx.font = 'bold 40px "Courier New", monospace'
    ctx.textBaseline = 'middle'
    let x = 20
    const items: [string, string][] = SYMS.map((s) => {
      const d = pulse?.day[s] ?? null
      return [`${s.toUpperCase()} ${fmtUsd(pulse?.price[s] ?? null)} ${d == null ? '' : (d >= 0 ? '▲' : '▼') + fmtPct(d)}`, d != null && d < 0 ? '#ff4d5e' : '#2dff8a']
    })
    for (const r of rows.slice(0, 3)) items.push([`${clip(r.q, 34)} ${r.yes == null ? '' : Math.round(r.yes * 100) + '% YES'}`, '#ffd166'])
    for (const [t, col] of items) {
      ctx.fillStyle = col
      ctx.fillText(t, x, 34)
      x += ctx.measureText(t).width + 60
      if (x > 2350) break
    }
    tape.tex.needsUpdate = true
    tapes.forEach((t) => (t.needsUpdate = true))
  }
  drawTape()
  const tapeMat = track(new THREE.MeshBasicMaterial({ map: tape.tex, toneMapped: false }))
  const tapeAt = (len: number, x: number, z: number, rotY: number) => {
    const t = tape.tex.clone()
    t.repeat.set((len / 0.8) * 64 / 2400, 1)
    track(t)
    const m = tapeMat.clone()
    m.map = t
    track(m)
    const mesh = new THREE.Mesh(track(new THREE.PlaneGeometry(len, 0.8)), m)
    mesh.position.set(x, 11.9, z)
    mesh.rotation.y = rotY
    scene.add(mesh)
    tapes.push(t)
  }
  tapeAt(W - 1, 0, BACK + 0.15, 0)
  tapeAt(D - 1, -W / 2 + 0.15, 0, Math.PI / 2)
  tapeAt(D - 1, W / 2 - 0.15, 0, -Math.PI / 2)
  boxAt(W, 0.1, 0.3, gold, 0, 11.45, BACK + 0.15)

  // ---------- the opening bell (top left of the board) ----------
  const bellPivot = new THREE.Group()
  bellPivot.position.set(-BW / 2 - 2.2, 10.6, BACK + 0.8)
  const bellMesh = new THREE.Mesh(track(new THREE.CylinderGeometry(0.35, 0.8, 1.1, 16, 1, true)), gold)
  bellMesh.position.y = -0.7
  bellPivot.add(bellMesh)
  scene.add(bellPivot)
  boxAt(1.2, 0.15, 0.6, wood, -BW / 2 - 2.2, 10.6, BACK + 0.6)

  // ---------- pits ----------
  const pitHits: THREE.Mesh[] = []
  const pitRings: Map<PitId, THREE.MeshStandardMaterial> = new Map()
  for (const p of PITS) {
    const g = new THREE.Group()
    g.position.set(p.x, 0, p.z)
    const base = new THREE.Mesh(track(new THREE.CylinderGeometry(3.4, 3.6, 0.35, 8)), wood)
    base.position.y = 0.175
    const inner = new THREE.Mesh(track(new THREE.CylinderGeometry(2.5, 2.5, 0.4, 8)), std(0x22283a, 0.5))
    inner.position.y = 0.2
    const ringMat = track(new THREE.MeshStandardMaterial({ color: p.colour, emissive: p.colour, emissiveIntensity: 0.35, roughness: 0.4, metalness: 0.3 }))
    pitRings.set(p.id, ringMat)
    const ring = new THREE.Mesh(track(new THREE.TorusGeometry(3.25, 0.07, 8, 40)), ringMat)
    ring.rotation.x = Math.PI / 2
    ring.position.y = 1.35
    g.add(base, inner, ring)
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2
      const post = new THREE.Mesh(track(new THREE.BoxGeometry(0.1, 1.0, 0.1)), gold)
      post.position.set(Math.cos(a) * 3.25, 0.85, Math.sin(a) * 3.25)
      g.add(post)
    }
    // hanging sign
    const s = canvasTex(512, 160)
    s.ctx.fillStyle = '#0d1220'
    s.ctx.fillRect(0, 0, 512, 160)
    s.ctx.fillStyle = p.colour
    s.ctx.fillRect(0, 0, 512, 12)
    s.ctx.fillRect(0, 148, 512, 12)
    s.ctx.font = 'bold 76px "Courier New", monospace'
    s.ctx.textAlign = 'center'
    s.ctx.textBaseline = 'middle'
    s.ctx.fillText(p.name.toUpperCase(), 256, 82)
    track(s.tex)
    const sign = new THREE.Mesh(track(new THREE.PlaneGeometry(3.6, 1.12)), track(new THREE.MeshBasicMaterial({ map: s.tex, toneMapped: false, side: THREE.DoubleSide })))
    sign.position.set(0, 10.3, 0) // high enough to clear the big board from the camera
    g.add(sign)
    for (const sx of [-1.4, 1.4]) {
      const wire = new THREE.Mesh(track(new THREE.BoxGeometry(0.03, H - 10.86, 0.03)), gold)
      wire.position.set(sx, 10.86 + (H - 10.86) / 2, 0)
      g.add(wire)
    }
    // invisible pick volume
    const hit = new THREE.Mesh(track(new THREE.CylinderGeometry(3.8, 3.8, 3, 8)), track(new THREE.MeshBasicMaterial({ visible: false })))
    hit.position.y = 1.5
    hit.userData.pit = p.id
    g.add(hit)
    pitHits.push(hit)
    g.userData.sign = sign
    scene.add(g)
  }

  // ---------- the crowd ----------
  interface Trader { rig: THREE.Object3D; arms: [THREE.Object3D, THREE.Object3D] | null; glb: boolean; phase: number; facing: number; home: THREE.Vector3; job: 'point' | 'wave' | 'talk' }
  const traders: Trader[] = []
  const rnd = (() => {
    let s = 20261208
    return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
  })()
  const pickOf = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)]
  const outfits = ['suit', 'suit', 'suit', 'gold', 'tee', 'track']
  const templates: CharacterRig[] = []
  for (let i = 0; i < 6; i++) {
    const look: Look = { skin: pickOf(SKINS), hair: pickOf(HAIRS), hairColor: pickOf(HAIR_COLORS), face: pickOf(FACES), outfit: outfits[i], hat: 'none' }
    templates.push(pedestrian(look))
  }
  const cloneRig = (t: CharacterRig) => {
    const src = t as THREE.Object3D
    const ud = src.userData
    src.userData = {} // Object3D.clone deep-copies userData through JSON, and this one holds the limb objects
    const c = src.clone()
    src.userData = ud
    // children order from pedestrian(): body, legL, legR, armL, armR
    c.userData = { legL: c.children[1], legR: c.children[2], armL: c.children[3], armR: c.children[4], walk: 0 }
    return c
  }
  const spots: { x: number; z: number; face: number }[] = []
  for (const p of PITS) {
    const n = 8
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rnd() * 0.3
      const r = 4.1 + rnd() * 0.7
      const x = p.x + Math.cos(a) * r
      const z = p.z + Math.sin(a) * r
      spots.push({ x, z, face: Math.atan2(p.x - x, p.z - z) })
    }
  }
  // a few on the front of the floor looking up at the board
  for (const [x, z] of [[-4, 6], [4.5, 7], [-14, 7], [14, 6.5]] as const) spots.push({ x, z, face: Math.atan2(-x * 0.2, BACK - z) })
  const blobGeo = track(new THREE.CircleGeometry(0.55, 16))
  const blobMat = track(new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false }))
  const blobs = new THREE.InstancedMesh(blobGeo, blobMat, spots.length)
  const m4 = new THREE.Matrix4()
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0))
  spots.forEach((s, i) => {
    blobs.setMatrixAt(i, m4.compose(new THREE.Vector3(s.x, 0.02, s.z), q, new THREE.Vector3(1, 1, 1)))
  })
  scene.add(blobs)
  const GLB_SLOTS = new Set([1, 10, 19, 25]) // at most 4 animated humans
  let disposed = false
  spots.forEach((s, i) => {
    const t = cloneRig(templates[i % templates.length])
    t.position.set(s.x, 0, s.z)
    t.rotation.y = s.face
    scene.add(t)
    const tr: Trader = { rig: t, arms: [t.userData.armL, t.userData.armR], glb: false, phase: rnd() * Math.PI * 2, facing: s.face, home: new THREE.Vector3(s.x, 0, s.z), job: pickOf(['point', 'wave', 'talk'] as const) }
    traders.push(tr)
    if (GLB_SLOTS.has(i)) {
      const look: Look = { skin: pickOf(SKINS), hair: pickOf(HAIRS), hairColor: pickOf(HAIR_COLORS), face: pickOf(FACES), outfit: 'suit', hat: 'none' }
      attachHuman(t as THREE.Group, look)
        .then((h) => {
          if (disposed || !h) return
          tr.glb = true
          tr.arms = null
        })
        .catch(() => {})
    }
  })

  // ---------- confetti ----------
  const CONF = 260
  const confMat = track(new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, toneMapped: false }))
  const confetti = new THREE.InstancedMesh(track(new THREE.PlaneGeometry(0.16, 0.24)), confMat, CONF)
  confetti.frustumCulled = false
  const conf = Array.from({ length: CONF }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), s: rnd() * 6, live: false }))
  const greens = [0x14f195, 0x2dff8a, 0x7cff6b, 0xffd166, 0xffffff].map((c) => new THREE.Color(c))
  for (let i = 0; i < CONF; i++) confetti.setColorAt(i, greens[i % greens.length])
  confetti.count = 0
  scene.add(confetti)
  let confOn = false
  const respawn = (c: (typeof conf)[number]) => {
    c.p.set((rnd() - 0.5) * W * 0.9, H - 1 - rnd() * 3, -10 + rnd() * 18)
    c.v.set((rnd() - 0.5) * 0.8, -1.2 - rnd() * 1.2, (rnd() - 0.5) * 0.8)
    c.live = true
  }

  // ---------- speech bubbles (DOM) ----------
  const bubbleLayer = document.createElement('div')
  bubbleLayer.className = 'sx-bubbles'
  host.appendChild(bubbleLayer)
  const bubbles = Array.from({ length: 3 }, () => {
    const el = document.createElement('div')
    el.className = 'sx-bubble'
    bubbleLayer.appendChild(el)
    return { el, who: -1, until: 0 }
  })
  let nextBubble = 0
  const v3 = new THREE.Vector3()

  // ---------- sizing, picking ----------
  const resize = () => {
    const w = host.clientWidth || 800
    const h = host.clientHeight || 450
    renderer.setSize(w, h)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  resize()
  const ro = new ResizeObserver(resize)
  ro.observe(host)
  const ray = new THREE.Raycaster()
  const ndc = new THREE.Vector2()
  const pick = (cx: number, cy: number): PitId | null => {
    const r = renderer.domElement.getBoundingClientRect()
    ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1)
    ray.setFromCamera(ndc, camera)
    const hit = ray.intersectObjects(pitHits, false)[0]
    return hit ? (hit.object.userData.pit as PitId) : null
  }
  let hover: PitId | null = null
  const onMove = (e: PointerEvent) => {
    const p = pick(e.clientX, e.clientY)
    if (p !== hover) floor.setHover(p)
  }
  const onClick = (e: MouseEvent) => {
    const p = pick(e.clientX, e.clientY)
    if (p && onPick) onPick(p)
  }
  renderer.domElement.addEventListener('pointermove', onMove)
  renderer.domElement.addEventListener('click', onClick)

  // ---------- loop ----------
  let paused = false
  let raf = 0
  let last = performance.now()
  let boardTick = 0
  const red = new THREE.Color(1, 0.35, 0.35)
  const white = new THREE.Color(1, 1, 1)
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame)
    const dt = Math.min(0.05, (now - last) / 1000)
    last = now
    if (paused) return
    const t = now / 1000
    const belling = now < bellUntil
    const cheer = mood === 'up' || belling
    // camera: a slow drift across the floor, always looking at the board
    camera.position.set(Math.sin(t * 0.06) * 7, 7.6 + Math.sin(t * 0.09) * 0.6, 12.8 + Math.cos(t * 0.05) * 1.4)
    camera.lookAt(Math.sin(t * 0.06) * 2, 4.2, -5)
    // board: red flash when the market dumps, a green pulse on a rip
    if (mood === 'down') boardMat.color.copy(Math.sin(t * 10) > 0 ? red : white)
    else boardMat.color.copy(white)
    if ((boardTick -= dt) <= 0) {
      boardTick = 1 // header clock / bell state
      drawBoard()
    }
    for (const tx of tapes) tx.offset.x = (t * 0.03) % 1
    // bell swing
    bellPivot.rotation.z = belling ? Math.sin(t * 9) * 0.5 * Math.min(1, (bellUntil - now) / 1500) : 0
    for (const [id, m] of pitRings) m.emissiveIntensity = id === hover ? 1.4 + Math.sin(t * 6) * 0.3 : cheer ? 0.8 : 0.35
    // crowd
    traders.forEach((tr) => {
      const ph = tr.phase
      const r = tr.rig
      let y = 0
      let lean = 0
      if (cheer) y = Math.abs(Math.sin(t * 7 + ph)) * (belling ? 0.6 : 0.45)
      else if (mood === 'down') lean = 0.2 + Math.sin(t * 2 + ph) * 0.04
      else y = Math.max(0, Math.sin(t * 3 + ph)) * 0.04
      r.position.y = y
      r.rotation.x = lean
      r.rotation.y = tr.facing + (mood === 'down' ? Math.sin(t * 1.5 + ph) * 0.25 : Math.sin(t * 0.7 + ph) * 0.12)
      if (tr.glb) {
        if (cheer && Math.sin(t * 0.8 + ph) > 0.97) waveHuman(r)
        driveHuman(r, 0, dt, 1.6, 4)
      } else if (tr.arms) {
        const [L, R] = tr.arms
        if (cheer) {
          L.rotation.set(-2.8 + Math.sin(t * 9 + ph) * 0.25, 0, 0.25)
          R.rotation.set(-2.8 + Math.sin(t * 9 + ph + 1) * 0.25, 0, -0.25)
        } else if (mood === 'down') {
          L.rotation.set(-2.25, 0, -0.55)
          R.rotation.set(-2.25, 0, 0.55)
        } else {
          L.rotation.set(Math.sin(t * 1.3 + ph) * 0.08, 0, 0.05)
          if (tr.job === 'point') R.rotation.set(Math.sin(t * 0.5 + ph) > 0.2 ? -2.3 : -0.1, 0, 0)
          else if (tr.job === 'wave') R.rotation.set(-2.6 + Math.sin(t * 6 + ph) * 0.35, 0, -0.2)
          else R.rotation.set(-0.9 + Math.sin(t * 3 + ph) * 0.4, 0, 0)
        }
      }
    })
    // confetti
    if (cheer && !confOn) {
      confOn = true
      conf.forEach((c) => respawn(c))
      conf.forEach((c) => (c.p.y += rnd() * 6))
    }
    if (!cheer) confOn = false
    let n = 0
    for (const c of conf) {
      if (!c.live) continue
      c.p.addScaledVector(c.v, dt)
      c.p.x += Math.sin(t * 2 + c.s) * dt * 0.6
      c.r.set(c.r.x + dt * 4, c.r.y + dt * 3, c.r.z + dt * 2)
      if (c.p.y < 0.05) {
        if (cheer) respawn(c)
        else (c.live = false)
      }
      if (!c.live) continue
      confetti.setMatrixAt(n, m4.compose(c.p, new THREE.Quaternion().setFromEuler(c.r), new THREE.Vector3(1, 1, 1)))
      confetti.setColorAt(n, greens[(c.s * 10) % greens.length | 0])
      n++
    }
    confetti.count = n
    confetti.instanceMatrix.needsUpdate = true
    if (confetti.instanceColor) confetti.instanceColor.needsUpdate = true
    // bubbles follow their speaker's head
    const w = renderer.domElement.clientWidth
    const h = renderer.domElement.clientHeight
    for (const b of bubbles) {
      if (b.who < 0 || now > b.until) {
        b.el.classList.remove('on')
        continue
      }
      const tr = traders[b.who]
      v3.copy(tr.rig.position).setY(tr.rig.position.y + 2.7).project(camera)
      if (v3.z > 1) continue
      b.el.style.transform = `translate(${((v3.x + 1) / 2) * w}px, ${((1 - v3.y) / 2) * h}px) translate(-50%, -100%)`
      b.el.classList.add('on')
    }
    renderer.render(scene, camera)
  }
  raf = requestAnimationFrame(frame)

  const floor: Floor = {
    get mood() {
      return mood
    },
    setPulse(p) {
      pulse = p
      drawBoard()
      drawTape()
    },
    setRows(r, loaded = true) {
      rows = r
      rowsLoaded = loaded
      drawBoard()
      drawTape()
    },
    setMood(m) {
      if (m === mood) return
      mood = m
      drawBoard()
    },
    bell() {
      bellUntil = performance.now() + 5000
      drawBoard()
    },
    say(text) {
      const b = bubbles[nextBubble++ % bubbles.length]
      // a trader in front of the camera, not already talking
      const busy = new Set(bubbles.map((x) => x.who))
      let who = Math.floor(rnd() * traders.length)
      for (let k = 0; k < traders.length && busy.has(who); k++) who = (who + 1) % traders.length
      b.who = who
      b.until = performance.now() + 3600
      b.el.textContent = text
    },
    pick,
    setHover(p) {
      hover = p
      renderer.domElement.style.cursor = p ? 'pointer' : ''
    },
    setPaused(p) {
      paused = p
      last = performance.now()
    },
    dispose() {
      disposed = true
      cancelAnimationFrame(raf)
      ro.disconnect()
      renderer.domElement.removeEventListener('pointermove', onMove)
      renderer.domElement.removeEventListener('click', onClick)
      // the clones share the templates' merged geometry (materials may be shared caches with the city: keep them)
      for (const t of templates) t.traverse((o) => (o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.dispose())
      disposables.forEach((d) => d.dispose())
      confetti.dispose()
      blobs.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      renderer.domElement.remove()
      bubbleLayer.remove()
    },
  }
  return floor
}
