// The Arena as a place: you stand on the members' balcony above an oval dirt track with a sand ring on the
// apron below. The live show (game/arena.ts) always plays in this one scene in step with the clock: three laps
// of the Neon Cup, or a Rooster Rumble bout in the ring. Between events the next runners parade and warm up
// while the big screen counts down. Lucky works the betting window at the end of the balcony.
// One renderer for the whole visit; the scene is built once and only its data changes per event.
// Models: Quaternius, CC0 (see public/models/LICENSE.md). Loaded on demand.
import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js'
import { attachHuman, driveHuman, waveHuman } from '../iso/glbCharacter'
import { Look } from '../game/state'
import {
  boutFor, HORSES, LIVE, nextEvent, OVAL, OVAL_LAP, PERIOD, programme, Programme, RACE_DIST, RACE_RUN, raceDistances, raceFor, raceSpeeds, venueClock, venueNow,
} from '../game/arena'

const BASE = import.meta.env.BASE_URL
const cache = new Map<string, Promise<GLTF>>()
const load = (name: string) => {
  if (!cache.has(name)) cache.set(name, new GLTFLoader().loadAsync(`${BASE}models/${name}.glb`))
  return cache.get(name)!
}

export type StageView = 'show' | 'window' | 'door'
export interface StageBet { id: string; pick: number }

// layout (metres): the oval is centred on the origin, the home straight runs along z = +R in front of the
// balcony, the sand ring sits on the apron between the outer rail and the balcony
const { half: A, radius: R } = OVAL
const LANE = 1.6
const RING = new THREE.Vector3(0, 0, 33.5)
const RING_R = 4
const FLOOR = 5 // balcony floor height
const RAIL_Z = 40
const LUCKY = new THREE.Vector3(16.9, FLOOR, 46)
const DOOR = new THREE.Vector3(-17.8, FLOOR, 47)
const PAL = ['#f39a4a', '#38b2a4', '#f59bb3', '#f7cf5a', '#9fdcc0', '#f2775f', '#b9a6ef', '#8fc8f0', '#f1e6d2', '#3e7bfa', '#ff4f7b']

/** A point on the oval `s` metres past the post, `off` metres out from the centre line, and the heading. */
function oval(s: number, off: number, out = new THREE.Vector3()) {
  s = ((s % OVAL_LAP) + OVAL_LAP) % OVAL_LAP
  let x: number, z: number, dx: number, dz: number
  const bend = Math.PI * R
  if (s < A) (x = s), (z = R), (dx = 1), (dz = 0)
  else if (s < A + bend) {
    const th = (s - A) / R
    ;(x = A + R * Math.sin(th)), (z = R * Math.cos(th)), (dx = Math.cos(th)), (dz = -Math.sin(th))
  } else if (s < 3 * A + bend) (x = A - (s - A - bend)), (z = -R), (dx = -1), (dz = 0)
  else if (s < 3 * A + 2 * bend) {
    const th = (s - 3 * A - bend) / R
    ;(x = -A - R * Math.sin(th)), (z = -R * Math.cos(th)), (dx = -Math.cos(th)), (dz = Math.sin(th))
  } else (x = -A + (s - 3 * A - 2 * bend)), (z = R), (dx = 1), (dz = 0)
  out.set(x - dz * off, 0, z + dx * off)
  return { p: out, heading: Math.atan2(dx, dz) }
}

// ---------- tiny static-geometry kit: everything plain is merged into three meshes ----------
type Bucket = 'matte' | 'gloss' | 'glow'
function kit() {
  const parts: Record<Bucket, THREE.BufferGeometry[]> = { matte: [], gloss: [], glow: [] }
  const col = new THREE.Color()
  const add = (g: THREE.BufferGeometry, color: string | number, bucket: Bucket = 'matte', m?: THREE.Matrix4) => {
    let geo = g.index ? g.toNonIndexed() : g
    if (geo !== g) g.dispose()
    for (const k of Object.keys(geo.attributes)) if (k !== 'position' && k !== 'normal') geo.deleteAttribute(k)
    if (m) geo.applyMatrix4(m)
    col.set(color as THREE.ColorRepresentation)
    const n = geo.attributes.position.count
    const c = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) c.set([col.r, col.g, col.b], i * 3)
    geo.setAttribute('color', new THREE.BufferAttribute(c, 3))
    parts[bucket].push(geo)
    return geo
  }
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string | number, bucket: Bucket = 'matte', rotY = 0) =>
    add(new THREE.BoxGeometry(w, h, d), color, bucket, new THREE.Matrix4().makeRotationY(rotY).setPosition(x, y, z))
  const build = (mats: Record<Bucket, THREE.Material>) => {
    const out = new THREE.Group()
    for (const b of Object.keys(parts) as Bucket[]) {
      if (!parts[b].length) continue
      const merged = mergeGeometries(parts[b], false)
      parts[b].forEach((g) => g.dispose())
      if (merged) out.add(new THREE.Mesh(merged, mats[b]))
    }
    return out
  }
  return { add, box, build }
}

/** A flat band following the oval (the dirt track), between two offsets. */
function bandGeometry(inner: number, outer: number, y: number) {
  const N = 200
  const pos: number[] = []
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3()
  for (let i = 0; i < N; i++) {
    const s0 = (i / N) * OVAL_LAP, s1 = ((i + 1) / N) * OVAL_LAP
    oval(s0, inner, a); oval(s0, outer, b); oval(s1, inner, c); oval(s1, outer, d)
    pos.push(a.x, y, a.z, b.x, y, b.z, c.x, y, c.z, c.x, y, c.z, b.x, y, b.z, d.x, y, d.z)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.computeVertexNormals()
  // make sure the band faces up whatever the winding
  const n = g.attributes.normal
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0)
  return g
}

function canvasTex(w: number, h: number) {
  const cv = document.createElement('canvas')
  cv.width = w
  cv.height = h
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return { cv, ctx: cv.getContext('2d')!, tex }
}

const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function ArenaStage({ view, bets, onWindow, onDoor }: { view: StageView; bets: StageBet[]; onWindow: () => void; onDoor: () => void }) {
  const host = useRef<HTMLDivElement>(null)
  const viewRef = useRef(view)
  viewRef.current = view
  const betsRef = useRef(bets)
  betsRef.current = bets
  const cb = useRef({ onWindow, onDoor })
  cb.current = { onWindow, onDoor }

  useEffect(() => {
    const el = host.current!
    let disposed = false
    const night = localStorage.getItem('betropolis.cityNight') === '1' // same time of day as outside
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = night ? 1.0 : 0.9
    el.appendChild(renderer.domElement)
    const scene = new THREE.Scene()
    const pmrem = new THREE.PMREMGenerator(renderer)
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environmentIntensity = night ? 0.35 : 0.7
    pmrem.dispose()
    const sky = night ? 0x141c3a : 0xcfe9f5
    scene.background = new THREE.Color(sky)
    scene.fog = new THREE.Fog(sky, night ? 110 : 150, night ? 380 : 520)
    const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 900)

    // lights: a fixed set (changing the count recompiles shaders); no shadow maps, animals get blob shadows
    const sun = new THREE.DirectionalLight(night ? 0xffe6c2 : 0xfff1d6, night ? 1.5 : 2.6) // at night the floodlights do this job
    sun.position.set(night ? -30 : 40, 60, night ? 30 : 25)
    const hemi = new THREE.HemisphereLight(night ? 0x4a5a9a : 0xdff3ff, night ? 0x1a1a2a : 0x8a7a5a, night ? 0.55 : 0.8)
    const ringLamp = new THREE.PointLight(0xffc27a, night ? 60 : 25, 16, 1.6)
    ringLamp.position.set(RING.x, 6, RING.z)
    scene.add(sun, hemi, ringLamp)

    const mats: Record<Bucket, THREE.Material> = {
      matte: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }),
      gloss: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.25 }),
      glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    }
    const disposables: { dispose: () => void }[] = [...Object.values(mats)]

    // ---------- the venue (static, merged) ----------
    const k = kit()
    const ground = new THREE.PlaneGeometry(300, 260).rotateX(-Math.PI / 2)
    k.add(ground, '#5fae47')
    k.add(new THREE.PlaneGeometry(2400, 2400).rotateX(-Math.PI / 2).translate(0, -0.3, 0), night ? '#0b3a5e' : '#129eb8', 'gloss')
    k.add(bandGeometry(-LANE * 3 - 1.2, LANE * 3 + 1.2, 0.03), '#b07a4a')
    k.box(0.35, 0.02, LANE * 6 + 2.4, 0, 0.05, R, '#ffffff', 'glow') // the post line
    // rails and posts
    for (const off of [-LANE * 3 - 1.4, LANE * 3 + 1.4]) {
      const pts: THREE.Vector3[] = []
      for (let i = 0; i < 160; i++) pts.push(oval((i / 160) * OVAL_LAP, off).p.clone().setY(1.05))
      k.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 220, 0.07, 5, true), '#f6f2ea', 'gloss')
      for (let s = 0; s < OVAL_LAP; s += 5) {
        const { p } = oval(s, off)
        k.box(0.1, 1.05, 0.1, p.x, 0.52, p.z, '#f6f2ea')
      }
    }
    k.add(new THREE.CylinderGeometry(0.16, 0.16, 4.2, 10), '#ff3fa4', 'glow', new THREE.Matrix4().makeTranslation(0, 2.1, R + LANE * 3 + 1.9)) // winning post
    k.add(new THREE.CylinderGeometry(0.16, 0.16, 4.2, 10), '#ff3fa4', 'glow', new THREE.Matrix4().makeTranslation(0, 2.1, R - LANE * 3 - 1.9))
    // apron (pavers) and the sand ring
    k.box(64, 0.12, 11.2, 0, 0.06, 34.4, '#d8d2c6')
    k.add(new THREE.CylinderGeometry(RING_R, RING_R, 0.2, 48), '#f2dcaa', 'matte', new THREE.Matrix4().makeTranslation(RING.x, 0.12, RING.z))
    k.add(new THREE.TorusGeometry(RING_R + 0.2, 0.28, 8, 48).rotateX(Math.PI / 2), '#9945ff', 'gloss', new THREE.Matrix4().makeTranslation(RING.x, 0.42, RING.z))
    k.add(new THREE.TorusGeometry(RING_R + 0.2, 0.05, 4, 48).rotateX(Math.PI / 2), '#34e1ff', 'glow', new THREE.Matrix4().makeTranslation(RING.x, 0.72, RING.z))
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2
      const x = RING.x + Math.cos(a) * (RING_R + 0.9), z = RING.z + Math.sin(a) * (RING_R + 0.9)
      k.box(0.2, 4.5, 0.2, x, 2.25, z, '#2f4470', 'gloss')
      k.box(0.7, 0.35, 0.7, x, 4.6, z, '#ffd28a', 'glow')
    }
    // the stand under the balcony, the balcony, seats, roof, booth and door
    k.box(40, FLOOR, 1, 0, FLOOR / 2, RAIL_Z + 0.4, '#f2775f')
    k.box(40, 0.25, 0.2, 0, FLOOR - 0.6, RAIL_Z - 0.15, '#ff3fa4', 'glow') // neon band under the balcony
    k.box(36.6, 0.4, 12, 0, FLOOR - 0.2, 45.4, '#f1e6d2')
    k.box(36.6, 0.55, 0.3, 0, FLOOR + 0.27, RAIL_Z - 0.2, '#f6f2ea') // parapet
    k.box(36.6, 0.08, 0.1, 0, FLOOR + 1.1, RAIL_Z - 0.2, '#f6f2ea', 'gloss') // rail
    for (let x = -18; x <= 18; x += 1.5) k.box(0.05, 0.55, 0.05, x, FLOOR + 0.82, RAIL_Z - 0.2, '#f6f2ea', 'gloss')
    const seatXs: number[] = []
    for (let x = -16.2; x <= -2.8; x += 1.05) seatXs.push(x)
    for (let x = 2.8; x <= 15; x += 1.05) seatXs.push(x)
    const seatRows = [41.5, 42.9]
    for (const z of seatRows) for (const x of seatXs) {
      k.box(0.8, 0.45, 0.7, x, FLOOR + 0.22, z, z === 41.5 ? '#38b2a4' : '#9945ff')
      k.box(0.8, 0.7, 0.12, x, FLOOR + 0.75, z + 0.36, z === 41.5 ? '#38b2a4' : '#9945ff')
    }
    k.box(0.4, 6.8, 12, -18.2, FLOOR + 3.4, 45.4, '#f59bb3') // side walls
    k.box(0.4, 6.8, 12, 18.6, FLOOR + 3.4, 45.4, '#f59bb3')
    k.box(37.2, 6.8, 0.4, 0, FLOOR + 3.4, 51.4, '#f59bb3')
    k.box(37.8, 0.35, 12.8, 0, FLOOR + 6.8, 45.2, '#b9b4aa') // roof
    k.box(37.8, 0.18, 0.12, 0, FLOOR + 6.55, 38.85, '#34e1ff', 'glow')
    for (const x of [-18, 18]) k.box(0.35, 6.6, 0.35, x, FLOOR + 3.3, 39.2, '#f6f2ea')
    // Lucky's betting window: a yellow booth, counter, header with the odds screen
    const bx = 15.4
    k.box(0.9, 1.15, 5, bx + 0.2, FLOOR + 0.57, 46, '#8a5a3a') // counter
    k.box(0.12, 0.08, 5.1, bx - 0.25, FLOOR + 1.18, 46, '#f6f2ea', 'gloss')
    k.box(0.3, 2.55, 5.2, bx + 0.1, FLOOR + 3.98, 46, '#f7cf5a') // header
    k.box(0.3, 1.55, 0.9, bx + 0.1, FLOOR + 1.93, 43.85, '#f7cf5a')
    k.box(0.3, 1.55, 0.9, bx + 0.1, FLOOR + 1.93, 48.15, '#f7cf5a')
    k.box(3.2, 0.25, 5.4, 17, FLOOR + 5.3, 46, '#c8553d')
    k.box(0.06, 0.12, 5.2, bx - 0.08, FLOOR + 2.72, 46, '#ffd28a', 'glow')
    // the door back to the street
    k.box(0.12, 2.6, 1.8, DOOR.x, FLOOR + 1.3, DOOR.z, '#2f4470', 'gloss')
    k.box(0.16, 0.14, 2.1, DOOR.x + 0.05, FLOOR + 2.68, DOOR.z, '#14f195', 'glow')
    k.box(0.16, 2.7, 0.14, DOOR.x + 0.05, FLOOR + 1.35, DOOR.z - 1.0, '#14f195', 'glow')
    k.box(0.16, 2.7, 0.14, DOOR.x + 0.05, FLOOR + 1.35, DOOR.z + 1.0, '#14f195', 'glow')
    // far grandstand beyond the back straight
    const gz = -R - LANE * 3 - 4
    for (let t = 0; t < 6; t++) k.box(112, 1.2 * (t + 1), 2.2, 0, 0.6 * (t + 1), gz - 1.1 - 2.2 * t, t % 2 ? '#f1e6d2' : '#b9a6ef')
    k.box(112, 9, 0.6, 0, 4.5, gz - 14, '#8fc8f0')
    k.box(114, 0.5, 16, 0, 12.5, gz - 7, '#9945ff', 'gloss')
    k.box(114, 0.25, 0.15, 0, 12.2, gz + 0.9, '#ff3fa4', 'glow')
    for (const x of [-54, -27, 0, 27, 54]) k.box(0.5, 12.5, 0.5, x, 6.25, gz - 13.5, '#f6f2ea')
    // the big screen in the infield, and floodlight towers
    // raised on thin posts at its edges so the race camera at the rail sees the far straight underneath it
    k.box(25, 10.8, 0.7, 0, 15.1, -3.4, '#1d1b3a', 'gloss')
    for (const x of [-12.2, 12.2]) k.box(0.35, 9.8, 0.35, x, 4.9, -3.6, '#2f4470', 'gloss')
    for (const [x, z] of [[-70, -42], [70, -42], [-70, 32], [70, 32]]) {
      k.add(new THREE.CylinderGeometry(0.35, 0.6, 26, 8), '#b9b4aa', 'gloss', new THREE.Matrix4().makeTranslation(x, 13, z))
      k.add(new THREE.BoxGeometry(6, 3, 0.6), night ? '#fff3da' : '#e9e6df', 'glow', new THREE.Matrix4().lookAt(new THREE.Vector3(x, 26, z), new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0)).setPosition(x, 26.5, z))
    }
    // a few palms on the skyline, low-poly
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + 0.3
      const x = Math.cos(a) * 118, z = Math.sin(a) * 100 - 10
      if (z > 30 && Math.abs(x) < 40) continue
      k.add(new THREE.CylinderGeometry(0.25, 0.4, 8, 6), '#8a6a4a', 'matte', new THREE.Matrix4().makeTranslation(x, 4, z))
      k.add(new THREE.IcosahedronGeometry(2.6, 0).scale(1.3, 0.5, 1.3), '#4f9e3e', 'matte', new THREE.Matrix4().makeTranslation(x, 8.3, z))
    }
    const statics = k.build(mats)
    scene.add(statics)
    statics.traverse((o) => (o as THREE.Mesh).geometry && disposables.push((o as THREE.Mesh).geometry))

    // the starting gate (its own mesh so it can drop into the ground once they're off)
    const gk = kit()
    gk.box(1.6, 0.25, LANE * 6 + 1.2, -0.6, 2.9, R, '#f6f2ea', 'gloss')
    for (let i = 0; i <= 6; i++) gk.box(1.6, 2.8, 0.12, -0.6, 1.5, R + (i - 3) * LANE, '#c8553d')
    gk.box(1.7, 0.6, LANE * 6 + 1.3, -0.6, 3.3, R, '#9945ff', 'gloss')
    const gate = gk.build(mats)
    scene.add(gate)
    gate.traverse((o) => (o as THREE.Mesh).geometry && disposables.push((o as THREE.Mesh).geometry))

    // ---------- crowds: one instanced body + one instanced head for everyone ----------
    const seats: { p: THREE.Vector3; ph: number; s: number }[] = []
    for (let t = 0; t < 6; t++) for (let i = 0; i < 80; i++) seats.push({ p: new THREE.Vector3(-52 + i * 1.32 + (t % 2) * 0.5, 1.2 * (t + 1), gz - 1.1 - 2.2 * t), ph: Math.random() * 6.28, s: 1.25 })
    for (const z of seatRows) for (const x of seatXs) if (Math.random() < 0.7) seats.push({ p: new THREE.Vector3(x, FLOOR + 0.45, z), ph: Math.random() * 6.28, s: 0.9 })
    for (let i = 0; i < 26; i++) seats.push({ p: new THREE.Vector3(-30 + i * 2.3 + Math.random(), 0.12, 38 + Math.random() * 1.2), ph: Math.random() * 6.28, s: 1 }) // standing on the apron
    const bodyGeo = new THREE.BoxGeometry(0.5, 0.75, 0.36).translate(0, 0.38, 0)
    const headGeo = new THREE.BoxGeometry(0.3, 0.3, 0.3).translate(0, 0.92, 0)
    const crowdMat = new THREE.MeshStandardMaterial({ roughness: 0.8 })
    const bodies = new THREE.InstancedMesh(bodyGeo, crowdMat, seats.length)
    const heads = new THREE.InstancedMesh(headGeo, crowdMat, seats.length)
    const col = new THREE.Color()
    const SKINS = ['#f1c9a5', '#d9a77c', '#a8714a', '#6b4329', '#e8b98f']
    seats.forEach((c, i) => {
      bodies.setColorAt(i, col.set(PAL[i % PAL.length]))
      heads.setColorAt(i, col.set(SKINS[i % SKINS.length]))
    })
    scene.add(bodies, heads)
    disposables.push(bodyGeo, headGeo, crowdMat)

    // ---------- screens ----------
    const big = canvasTex(640, 256)
    const bigScreen = new THREE.Mesh(new THREE.PlaneGeometry(24, 9.6), new THREE.MeshBasicMaterial({ map: big.tex, toneMapped: false }))
    bigScreen.position.set(0, 15.1, -3.0)
    const odds = canvasTex(320, 160)
    const oddsScreen = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 1.8), new THREE.MeshBasicMaterial({ map: odds.tex, toneMapped: false }))
    oddsScreen.position.set(bx - 0.08, FLOOR + 4.0, 46)
    oddsScreen.rotation.y = -Math.PI / 2
    const sign = canvasTex(256, 64)
    sign.ctx.fillStyle = '#14f195'
    sign.ctx.font = '900 44px system-ui, sans-serif'
    sign.ctx.textAlign = 'center'
    sign.ctx.fillText('EXIT ▸ CITY', 128, 48)
    sign.tex.needsUpdate = true
    const exitSign = new THREE.Mesh(new THREE.PlaneGeometry(2, 0.5), new THREE.MeshBasicMaterial({ map: sign.tex, transparent: true, toneMapped: false }))
    exitSign.position.set(DOOR.x + 0.15, FLOOR + 3.15, DOOR.z)
    exitSign.rotation.y = Math.PI / 2
    scene.add(bigScreen, oddsScreen, exitSign)
    disposables.push(big.tex, odds.tex, sign.tex, bigScreen.geometry, oddsScreen.geometry, exitSign.geometry, bigScreen.material as THREE.Material, oddsScreen.material as THREE.Material, exitSign.material as THREE.Material)

    // click targets (invisible boxes): the window with Lucky, and the door
    const hitMat = new THREE.MeshBasicMaterial({ visible: false })
    const windowHit = new THREE.Mesh(new THREE.BoxGeometry(3, 5, 6), hitMat)
    windowHit.position.set(16.6, FLOOR + 2.5, 46)
    const doorHit = new THREE.Mesh(new THREE.BoxGeometry(1.5, 3.4, 2.6), hitMat)
    doorHit.position.set(DOOR.x + 0.5, FLOOR + 1.6, DOOR.z)
    scene.add(windowHit, doorHit)
    disposables.push(hitMat, windowHit.geometry, doorHit.geometry)

    // ---------- shared fx: blob shadows, my-pick rings, confetti ----------
    const blobTex = canvasTex(64, 64)
    const grd = blobTex.ctx.createRadialGradient(32, 32, 2, 32, 32, 31)
    grd.addColorStop(0, 'rgba(0,0,0,0.55)')
    grd.addColorStop(1, 'rgba(0,0,0,0)')
    blobTex.ctx.fillStyle = grd
    blobTex.ctx.fillRect(0, 0, 64, 64)
    blobTex.tex.needsUpdate = true
    const blobGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
    const blobMat = new THREE.MeshBasicMaterial({ map: blobTex.tex, transparent: true, depthWrite: false })
    const blobs = new THREE.InstancedMesh(blobGeo, blobMat, 9)
    blobs.renderOrder = 1
    blobs.frustumCulled = false // its bounds are cached from the first frame, before the animals arrive
    scene.add(blobs)
    const ringGeo = new THREE.RingGeometry(0.85, 1.1, 32).rotateX(-Math.PI / 2)
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.9, toneMapped: false, depthWrite: false })
    const pickRing = new THREE.Mesh(ringGeo, ringMat)
    pickRing.visible = false
    scene.add(pickRing)
    const CONF = 160
    const confGeo = new THREE.PlaneGeometry(0.22, 0.12)
    const confMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false })
    const confetti = new THREE.InstancedMesh(confGeo, confMat, CONF)
    const conf = Array.from({ length: CONF }, (_, i) => {
      confetti.setColorAt(i, col.set(PAL[i % PAL.length]))
      return { p: new THREE.Vector3(0, -50, 0), v: new THREE.Vector3(), life: 0, spin: Math.random() * 6 }
    })
    confetti.frustumCulled = false
    scene.add(confetti)
    disposables.push(blobTex.tex, blobGeo, blobMat, ringGeo, ringMat, confGeo, confMat)
    const burst = (at: THREE.Vector3, n = 120) => {
      for (let i = 0; i < n; i++) {
        const c = conf[i % CONF]
        c.p.copy(at)
        c.v.set((Math.random() - 0.5) * 9, 5 + Math.random() * 7, (Math.random() - 0.5) * 9)
        c.life = 2.5 + Math.random() * 1.5
      }
    }
    let trauma = 0 // camera shake (squared falloff)

    // ---------- the cast ----------
    const blend = (actions: THREE.AnimationAction[], want: number, w: number[], dt: number) => {
      const kk = 1 - Math.exp(-dt * 8)
      actions.forEach((a, i) => {
        w[i] += ((i === want ? 1 : 0) - w[i]) * kk
        a.setEffectiveWeight(w[i])
      })
    }
    const tint = (root: THREE.Object3D, colours: Record<string, string>) =>
      root.traverse((o) => {
        const mesh = o as THREE.Mesh
        if (!mesh.isMesh) return
        const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        const next = list.map((mat) => {
          const c = (mat as THREE.MeshStandardMaterial).clone()
          if (colours[mat.name]) c.color.set(colours[mat.name])
          c.roughness = Math.min(c.roughness, 0.6)
          disposables.push(c)
          return c
        })
        mesh.material = Array.isArray(mesh.material) ? next : next[0]
        mesh.frustumCulled = false // skinned bounds from FBX2glTF are wrong
      })
    const clipOf = (g: GLTF, name: string) => g.animations.find((a) => a.name.replace(/^.*\|/, '') === name) ?? g.animations[0]

    interface Horse { obj: THREE.Object3D; mixer: THREE.AnimationMixer; acts: THREE.AnimationAction[]; w: number[]; gallop: THREE.AnimationAction; walk: THREE.AnimationAction; tag: THREE.Sprite; yaw: number }
    const horses: Horse[] = []
    load('horse_brown').then((g) => {
      if (disposed) return
      g.scene.updateMatrixWorld(true)
      const tall = Math.max(0.01, new THREE.Box3().setFromObject(g.scene).max.y)
      HORSES.forEach((h, i) => {
        const obj = SkeletonUtils.clone(g.scene)
        tint(obj, { Main: h.coat, Main_Light: h.coat, Main_Dark: h.coat, Hair: i % 2 ? '#1b1410' : '#f2efe8' })
        const s = 1.9 / tall
        obj.scale.setScalar(s)
        const cloth = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.06, 1.15), new THREE.MeshStandardMaterial({ color: h.color, emissive: h.color, emissiveIntensity: 0.35 }))
        cloth.position.set(0, tall * 0.62, 0)
        cloth.scale.setScalar(1 / s)
        obj.add(cloth)
        disposables.push(cloth.geometry, cloth.material as THREE.Material)
        const t = canvasTex(64, 64)
        t.ctx.fillStyle = h.color
        t.ctx.beginPath(); t.ctx.arc(32, 32, 29, 0, Math.PI * 2); t.ctx.fill()
        t.ctx.lineWidth = 5; t.ctx.strokeStyle = '#ffffff'; t.ctx.stroke()
        t.ctx.fillStyle = '#ffffff'; t.ctx.font = '900 38px system-ui, sans-serif'; t.ctx.textAlign = 'center'; t.ctx.textBaseline = 'middle'
        t.ctx.fillText(String(i + 1), 32, 34)
        t.tex.needsUpdate = true
        const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: t.tex, toneMapped: false }))
        tag.scale.setScalar(0.9)
        tag.renderOrder = 3
        scene.add(tag)
        disposables.push(t.tex, tag.material)
        const lane = (i - 2.5) * LANE
        obj.position.set(-14 + i * 5, 0, R + lane)
        scene.add(obj)
        const mixer = new THREE.AnimationMixer(obj)
        const idle = mixer.clipAction(clipOf(g, 'Idle'))
        const walk = mixer.clipAction(clipOf(g, 'Walk'))
        const gallop = mixer.clipAction(clipOf(g, 'Gallop'))
        const acts = [idle, walk, gallop]
        acts.forEach((a, j) => a.play().setEffectiveWeight(j === 1 ? 1 : 0))
        mixer.update(Math.random() * 2) // out of step with each other
        horses.push({ obj, mixer, acts, w: [0, 1, 0], gallop, walk, tag, yaw: Math.PI / 2 })
      })
    })

    interface Bird { obj: THREE.Object3D; mixer: THREE.AnimationMixer; idle: THREE.AnimationAction; walk: THREE.AnimationAction; act: (n: string) => THREE.AnimationAction; cur: THREE.AnimationAction; oneShot: boolean; yaw: number }
    const birds: Bird[] = []
    load('rooster').then((g) => {
      if (disposed) return
      g.scene.updateMatrixWorld(true)
      const tall = Math.max(0.01, new THREE.Box3().setFromObject(g.scene).max.y)
      for (const i of [0, 1]) {
        const obj = SkeletonUtils.clone(g.scene)
        tint(obj, i === 1 ? { Chicken_Main: '#2b2b2b' } : { Chicken_Main: '#c4562b' })
        obj.scale.setScalar(1.05 / tall)
        obj.position.set(RING.x + (i ? 1.5 : -1.5), 0.22, RING.z)
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.06, 6, 20).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: i ? 0x3e7bfa : 0xff4f7b, toneMapped: false }))
        band.position.y = 0.04
        band.scale.setScalar(tall / 1.05)
        obj.add(band)
        disposables.push(band.geometry, band.material as THREE.Material)
        scene.add(obj)
        const mixer = new THREE.AnimationMixer(obj)
        const act = (n: string) => mixer.clipAction(clipOf(g, n))
        const idle = act('Idle').play()
        birds.push({ obj, mixer, idle, walk: act('Walk'), act, cur: idle, oneShot: false, yaw: i ? -Math.PI / 2 : Math.PI / 2 })
      }
    })
    const switchTo = (b: Bird, to: THREE.AnimationAction, once: boolean, s = 0.12) => {
      to.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity)
      to.clampWhenFinished = once
      if (b.cur === to && !once) return
      to.reset().play()
      if (b.cur !== to) b.cur.crossFadeTo(to, s, false)
      b.cur = to
      b.oneShot = once
    }

    // Lucky behind the window
    const lucky = new THREE.Group()
    lucky.position.copy(LUCKY)
    lucky.rotation.y = -Math.PI / 2
    scene.add(lucky)
    attachHuman(lucky, { skin: '#a8714a', hair: 'short', hairColor: '#1b1410', face: 'smile', outfit: 'suit', hat: 'none' } as unknown as Look)

    // ---------- screens content ----------
    const drawBig = (prog: Programme, now: number) => {
      const c = big.ctx
      c.fillStyle = '#0d0b22'
      c.fillRect(0, 0, 640, 256)
      c.textBaseline = 'alphabetic'
      const head = (txt: string, colour: string) => {
        c.fillStyle = colour
        c.fillRect(0, 0, 640, 46)
        c.fillStyle = '#0d0b22'
        c.font = '900 30px system-ui, sans-serif'
        c.textAlign = 'left'
        c.fillText(txt, 16, 34)
      }
      const e = prog.event
      if (prog.phase === 'pre') {
        head(e.game === 'race' ? 'NEXT · THE NEON CUP · 3 LAPS' : 'NEXT · ROOSTER RUMBLE', e.game === 'race' ? '#f7cf5a' : '#ff9f43')
        c.fillStyle = '#ffffff'
        c.font = '900 120px system-ui, sans-serif'
        c.textAlign = 'left'
        c.fillText(mmss(prog.toStart), 18, 170)
        c.font = '700 20px system-ui, sans-serif'
        c.fillStyle = '#34e1ff'
        c.fillText(prog.toStart > 0 && prog.toStart < 15000 ? 'BETTING CLOSED SOON · SEE LUCKY' : 'BETS OPEN AT LUCKY\'S WINDOW', 20, 230)
        c.font = '800 20px system-ui, sans-serif'
        if (e.game === 'race') {
          const r = raceFor(e.id)
          HORSES.forEach((h, i) => {
            c.fillStyle = h.color
            c.fillRect(340, 62 + i * 31, 18, 18)
            c.fillStyle = '#ffffff'
            c.textAlign = 'left'
            c.fillText(`${i + 1} ${h.name}`, 366, 79 + i * 31)
            c.textAlign = 'right'
            c.fillText(`${r.odds[i].toFixed(2)}x`, 626, 79 + i * 31)
          })
        } else {
          const b = boutFor(e.id)
          ;[0, 1].forEach((i) => {
            c.fillStyle = i ? '#3e7bfa' : '#ff4f7b'
            c.fillRect(340, 80 + i * 70, 280, 54)
            c.fillStyle = '#ffffff'
            c.textAlign = 'left'
            c.fillText(b.names[i], 352, 105 + i * 70)
            c.fillText(`${b.odds[i].toFixed(2)}x`, 352, 128 + i * 70)
          })
        }
      } else if (e.game === 'race') {
        const r = raceFor(e.id)
        const d = raceDistances(r, prog.t)
        const order = d.map((x, i) => [x, i] as const).sort((a, b) => b[0] - a[0])
        const done = prog.t >= RACE_RUN
        const lap = Math.min(OVAL.laps, Math.floor(order[0][0] / OVAL_LAP) + 1)
        head(done ? `RESULT · ${HORSES[r.winner].name.toUpperCase()} WINS` : `LIVE · LAP ${lap} OF ${OVAL.laps}`, done ? '#14f195' : '#ff3fa4')
        order.forEach(([x, i], n) => {
          const y = 62 + n * 31
          c.fillStyle = n === 0 ? '#f7cf5a' : '#ffffff'
          c.font = '900 22px system-ui, sans-serif'
          c.textAlign = 'left'
          c.fillText(String(n + 1), 20, y + 18)
          c.fillStyle = HORSES[i].color
          c.fillRect(50, y + 2, 18, 18)
          c.fillStyle = '#ffffff'
          c.fillText(`${i + 1} ${HORSES[i].name}`, 78, y + 18)
          c.textAlign = 'right'
          c.fillText(n === 0 ? (done ? 'WINNER' : 'LEADS') : `+${((order[0][0] - x) / 2.4).toFixed(1)} L`, 420, y + 18)
        })
        c.textAlign = 'right'
        c.font = '900 64px system-ui, sans-serif'
        c.fillStyle = '#ffffff'
        c.fillText(mmss(e.start + LIVE - now), 626, 150)
      } else {
        const b = boutFor(e.id)
        const past = b.moves.filter((m) => m.at <= prog.t)
        const last = past[past.length - 1]
        const hp = last ? last.hp : [100, 100]
        const done = prog.t >= 0.92
        head(done ? `KO · ${b.names[b.winner].toUpperCase()} WINS` : 'LIVE · ROOSTER RUMBLE', done ? '#14f195' : '#ff3fa4')
        ;[0, 1].forEach((i) => {
          const x = i ? 330 : 20
          c.fillStyle = '#ffffff'
          c.font = '900 30px system-ui, sans-serif'
          c.textAlign = 'left'
          c.fillText(b.names[i], x, 100)
          c.fillStyle = '#2a2650'
          c.fillRect(x, 120, 290, 30)
          c.fillStyle = i ? '#3e7bfa' : '#ff4f7b'
          c.fillRect(x, 120, 2.9 * hp[i], 30)
        })
        c.fillStyle = '#f7cf5a'
        c.font = '800 26px system-ui, sans-serif'
        c.textAlign = 'center'
        c.fillText(done ? 'Out of feathers!' : last ? `${b.names[1 - last.target]}: ${last.line}` : 'Ding ding! Round one!', 320, 210)
      }
      big.tex.needsUpdate = true
    }
    const drawOdds = (now: number) => {
      const c = odds.ctx
      c.fillStyle = '#0d0b22'
      c.fillRect(0, 0, 320, 160)
      const r = nextEvent('race', now), b = nextEvent('rumble', now)
      const race = raceFor(r.id), bout = boutFor(b.id)
      c.font = '900 17px system-ui, sans-serif'
      c.textAlign = 'left'
      c.fillStyle = '#f7cf5a'
      c.fillText('LUCKY\'S BETS · ODDS', 10, 22)
      c.font = '700 14px system-ui, sans-serif'
      HORSES.forEach((h, i) => {
        c.fillStyle = h.color
        c.fillRect(10, 34 + i * 17, 10, 10)
        c.fillStyle = '#ffffff'
        c.fillText(`${h.name}`, 26, 44 + i * 17)
        c.fillText(`${race.odds[i].toFixed(2)}`, 128, 44 + i * 17)
      })
      ;[0, 1].forEach((i) => {
        c.fillStyle = i ? '#3e7bfa' : '#ff4f7b'
        c.fillRect(180, 40 + i * 52, 130, 44)
        c.fillStyle = '#ffffff'
        c.fillText(bout.names[i], 186, 58 + i * 52)
        c.fillText(`${bout.odds[i].toFixed(2)}x`, 186, 76 + i * 52)
      })
      odds.tex.needsUpdate = true
    }

    // ---------- per-event state ----------
    let shownId = ''
    let seenMove = -1
    let finished = false
    let cheered = false
    let screenKey = ''
    let oddsKey = ''
    let lastScreenAt = 0
    let hitAt = -10
    let lastView: StageView = viewRef.current

    // camera rig: position, target and lens ease between framings
    const camPos = new THREE.Vector3(0, 9, 46)
    const camLook = new THREE.Vector3(0, 2, 15)
    let fov = 42
    const wantPos = new THREE.Vector3(), wantLook = new THREE.Vector3()
    const tmp = new THREE.Vector3(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e3 = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1)
    camera.position.copy(camPos)
    camera.lookAt(camLook)

    const resize = () => {
      const w = Math.max(1, el.clientWidth), h = Math.max(1, el.clientHeight)
      renderer.setSize(w, h)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(el)

    // clicks on the window or the door
    const ray = new THREE.Raycaster()
    const ndc = new THREE.Vector2()
    const pickAt = (ev: PointerEvent) => {
      const r = renderer.domElement.getBoundingClientRect()
      ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1)
      ray.setFromCamera(ndc, camera)
      const hit = ray.intersectObjects([windowHit, doorHit], false)[0]
      return hit?.object === windowHit ? 'window' : hit?.object === doorHit ? 'door' : null
    }
    const onDown = (ev: PointerEvent) => {
      const what = pickAt(ev)
      if (what === 'window') cb.current.onWindow()
      else if (what === 'door') cb.current.onDoor()
    }
    const onMove = (ev: PointerEvent) => (renderer.domElement.style.cursor = pickAt(ev) ? 'pointer' : 'default')
    renderer.domElement.addEventListener('pointerdown', onDown)
    renderer.domElement.addEventListener('pointermove', onMove)

    // dev hook: jump the venue clock to a moment of the programme (forward only, so a bet you just placed is the one shown)
    const jumpTo = (target: number) => {
      venueClock.offset = Math.max(venueClock.offset, target - Date.now())
    }
    const hook = {
      scene, camera, renderer,
      stats: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures }),
      race: (sec = 5) => jumpTo(nextEvent('race', venueNow()).start + sec * 1000),
      rumble: (sec = 5) => jumpTo(nextEvent('rumble', venueNow()).start + sec * 1000),
      between: () => {
        let t = nextEvent('race', venueNow()).start - 150_000 // 30 s after a bout ends, 2.5 min before a race
        if (t < venueNow()) t += PERIOD
        jumpTo(t)
      },
      reset: () => (venueClock.offset = 0),
      programme: () => programme(),
    }
    if (import.meta.env.DEV) (window as unknown as { __arena: unknown }).__arena = hook

    const pickFor = (id: string) => betsRef.current.find((b) => b.id === id)?.pick

    let raf = 0
    let last = performance.now()
    const loop = (nowMs: number) => {
      raf = requestAnimationFrame(loop)
      const dt = Math.min(0.1, (nowMs - last) / 1000)
      last = nowMs
      const now = venueNow()
      const prog = programme(now)
      const e = prog.event
      const live = prog.phase === 'live'
      const secs = nowMs / 1000
      if (e.id !== shownId) {
        shownId = e.id
        seenMove = -1
        finished = false
        cheered = false
      }
      const raceLive = live && e.game === 'race'
      const rumbleLive = live && e.game === 'rumble'
      const raceId = raceLive ? e.id : nextEvent('race', now).id
      const boutId = rumbleLive ? e.id : nextEvent('rumble', now).id
      const toRace = raceLive ? 0 : (nextEvent('race', now).start - now) / 1000
      let hype = 0.06

      // ----- horses -----
      const race = raceFor(raceId)
      const dist = raceLive ? raceDistances(race, prog.t) : null
      const speed = raceLive ? raceSpeeds(race, prog.t) : null
      let lead = 0
      horses.forEach((h, i) => {
        const lane = (i - 2.5) * LANE
        let want: number
        if (dist && speed) {
          const { p, heading } = oval(dist[i], lane, tmp)
          h.obj.position.copy(p)
          h.yaw = heading
          const v = speed[i]
          want = v > 3 ? 2 : v > 0.3 ? 1 : 0
          h.gallop.timeScale = THREE.MathUtils.clamp(v / 10, 0.6, 1.5)
          h.walk.timeScale = THREE.MathUtils.clamp(v / 1.6, 0.6, 1.8)
          if (dist[i] > dist[lead]) lead = i
        } else {
          // parade on the home straight, then walk into the gate for the start (a pure function of time to start)
          const tri = (u: number) => 1 - Math.abs(2 * (u - Math.floor(u)) - 1)
          const paradeX = (T: number) => -16 + 32 * tri(T / 46 + i * 0.13)
          const T = toRace
          const x = T > 45 ? paradeX(T) : THREE.MathUtils.lerp(0, paradeX(45), THREE.MathUtils.smoothstep(T, 8, 45))
          tmp.set(x, 0, R + lane)
          const d = tmp.clone().sub(h.obj.position).setY(0)
          const len = d.length()
          const max = (len > 20 ? 4.5 : 2.2) * dt
          if (len > 0.02) h.obj.position.addScaledVector(d, Math.min(1, max / len))
          const v = Math.min(len, max) / Math.max(dt, 1e-3)
          if (v > 0.25 && len > 0.05) h.yaw = Math.atan2(d.x, d.z)
          else if (T < 10) h.yaw = Math.PI / 2
          want = v > 0.25 ? 1 : 0
          h.walk.timeScale = THREE.MathUtils.clamp(v / 1.6, 0.6, 2)
        }
        // turn smoothly
        let dy = h.yaw - h.obj.rotation.y
        dy = Math.atan2(Math.sin(dy), Math.cos(dy))
        h.obj.rotation.y += dy * Math.min(1, dt * (raceLive ? 12 : 5))
        blend(h.acts, want, h.w, dt)
        h.mixer.update(dt)
        h.tag.position.set(h.obj.position.x, 2.75, h.obj.position.z)
      })

      // ----- roosters -----
      const bout = boutFor(boutId)
      const toBout = rumbleLive ? 0 : (nextEvent('rumble', now).start - now) / 1000
      if (birds.length === 2) {
        if (rumbleLive) {
          const past = bout.moves.filter((m) => m.at <= prog.t).length - 1
          if (past > seenMove && past >= 0) {
            // only react to the newest exchange (joining halfway doesn't replay the whole bout)
            seenMove = past
            const mv = bout.moves[past]
            switchTo(birds[1 - mv.target], birds[1 - mv.target].act('Bite_Front'), true)
            switchTo(birds[mv.target], birds[mv.target].act('HitRecieve'), true)
            const at = birds[mv.target].obj.position
            for (let n = 0; n < 14; n++) {
              const c = conf[(past * 14 + n) % CONF]
              c.p.set(at.x, 0.8, at.z)
              c.v.set((Math.random() - 0.5) * 3, 1.5 + Math.random() * 2.5, (Math.random() - 0.5) * 3)
              c.life = 1.1
            }
            hitAt = secs
            trauma = Math.min(1, trauma + 0.18)
          }
          if (prog.t >= 0.92 && !finished) {
            finished = true
            switchTo(birds[1 - bout.winner], birds[1 - bout.winner].act('Death'), true, 0.2)
            switchTo(birds[bout.winner], birds[bout.winner].act('Dance'), false, 0.2)
            birds[bout.winner].oneShot = false
            burst(tmp.copy(RING).setY(1.5))
            trauma = 0.7
          }
          if (finished) hype = 1
          else if (secs - hitAt < 0.8) hype = 0.7
          else hype = 0.3
        } else if (finished) {
          finished = false
        }
        birds.forEach((b, i) => {
          const side = i ? 1 : -1
          let tx: number, tz: number, face: number
          if (rumbleLive || toBout < 12) {
            const lunge = rumbleLive && b.oneShot && /Bite/.test(b.cur.getClip().name) && b.cur.isRunning() ? -side * 0.6 : 0
            tx = RING.x + side * 1.4 + lunge
            tz = RING.z
            face = i ? -Math.PI / 2 : Math.PI / 2
          } else {
            // warming up: strutting round the ring, opposite each other
            const a = secs * 0.35 + i * Math.PI
            tx = RING.x + Math.cos(a) * 2.3
            tz = RING.z + Math.sin(a) * 2.3
            face = Math.atan2(-Math.sin(a), Math.cos(a)) // tangent
          }
          const before = b.obj.position.clone()
          b.obj.position.x += (tx - b.obj.position.x) * Math.min(1, dt * 6)
          b.obj.position.z += (tz - b.obj.position.z) * Math.min(1, dt * 6)
          const moving = before.distanceTo(b.obj.position) / Math.max(dt, 1e-3) > 0.25
          let dy = face - b.obj.rotation.y
          dy = Math.atan2(Math.sin(dy), Math.cos(dy))
          b.obj.rotation.y += dy * Math.min(1, dt * 6)
          const dead = finished && i !== bout.winner
          const dancing = finished && i === bout.winner
          if (b.oneShot && !b.cur.isRunning() && !dead) b.oneShot = false
          if (!b.oneShot && !dead && !dancing) switchTo(b, moving ? b.walk : b.idle, false, 0.2)
          b.mixer.update(dt)
        })
      }

      // ----- race moments: start, home straight, the post -----
      if (raceLive && dist) {
        const d0 = dist[lead]
        if (prog.t < 0.04) hype = 0.8
        else if (prog.t >= RACE_RUN) {
          hype = prog.t < RACE_RUN + 0.08 ? 1 : 0.4
          if (!cheered) {
            cheered = true
            if (prog.t < RACE_RUN + 0.05) {
              burst(tmp.set(0, 5, R))
              trauma = 0.6
            }
          }
        } else if (d0 > RACE_DIST - 140) hype = 0.95
        else hype = 0.25
      }
      gate.position.y += ((toRace < 100 && !(raceLive && prog.t > 0.03) ? 0 : -4) - gate.position.y) * Math.min(1, dt * 3)

      // ----- my pick -----
      const myHorse = pickFor(raceId)
      const myBird = pickFor(boutId)
      const focusRumble = e.game === 'rumble'
      if (focusRumble && myBird != null && birds[myBird]) {
        pickRing.visible = true
        pickRing.position.set(birds[myBird].obj.position.x, 0.25, birds[myBird].obj.position.z)
        pickRing.scale.setScalar(0.62)
      } else if (myHorse != null && horses[myHorse]) {
        pickRing.visible = true
        pickRing.position.set(horses[myHorse].obj.position.x, 0.06, horses[myHorse].obj.position.z)
        pickRing.scale.setScalar(1.25)
      } else pickRing.visible = false
      ringMat.opacity = 0.65 + 0.3 * Math.sin(secs * 5)

      // ----- blob shadows -----
      let bi = 0
      const blob = (x: number, y: number, z: number, sx: number, sz: number) => {
        m4.compose(tmp.set(x, y, z), q.identity(), new THREE.Vector3(sx, 1, sz))
        blobs.setMatrixAt(bi++, m4)
      }
      horses.forEach((h) => blob(h.obj.position.x, 0.05, h.obj.position.z, 2.4, 2.4))
      birds.forEach((b) => blob(b.obj.position.x, 0.24, b.obj.position.z, 1.1, 1.1))
      blob(LUCKY.x, FLOOR + 0.02, LUCKY.z, 1.2, 1.2)
      blobs.count = bi
      blobs.instanceMatrix.needsUpdate = true

      // ----- crowd: sway, jump when it matters -----
      seats.forEach((c, i) => {
        const jump = Math.max(0, Math.sin(secs * (hype > 0.5 ? 11 : 2) + c.ph)) * (0.06 + 0.4 * hype)
        m4.compose(tmp.set(c.p.x, c.p.y + jump, c.p.z), q.identity(), one.set(c.s, c.s, c.s))
        bodies.setMatrixAt(i, m4)
        heads.setMatrixAt(i, m4)
      })
      bodies.instanceMatrix.needsUpdate = true
      heads.instanceMatrix.needsUpdate = true

      // ----- confetti and feathers -----
      conf.forEach((c, i) => {
        if (c.life > 0) {
          c.life -= dt
          c.v.y -= 6 * dt
          c.v.multiplyScalar(1 - dt * 0.8)
          c.p.addScaledVector(c.v, dt)
          if (c.p.y < 0.1) c.p.y = 0.1
        } else c.p.y = -50
        c.spin += dt * 7
        m4.compose(c.p, q.setFromEuler(e3.set(c.spin, c.spin * 0.7, 0)), one.set(1, 1, 1))
        confetti.setMatrixAt(i, m4)
      })
      confetti.instanceMatrix.needsUpdate = true

      // ----- Lucky (waves when you walk up) -----
      if (viewRef.current === 'window' && lastView !== 'window') waveHuman(lucky)
      lastView = viewRef.current
      driveHuman(lucky, 0, dt, 1.5, 4)

      // ----- screens (at most 4 redraws a second, only when something changed) -----
      if (nowMs - lastScreenAt > 250) {
        const key = `${e.id}|${prog.phase}|${Math.ceil((live ? e.start + LIVE - now : prog.toStart) / 1000)}|${live ? Math.floor(prog.t * 240) : ''}`
        if (key !== screenKey) {
          screenKey = key
          drawBig(prog, now)
          lastScreenAt = nowMs
        }
        const ok = `${nextEvent('race', now).id}|${nextEvent('rumble', now).id}`
        if (ok !== oddsKey) {
          oddsKey = ok
          drawOdds(now)
        }
      }

      // ----- camera -----
      const v = viewRef.current
      let wantFov = 42
      if (v === 'window') {
        wantPos.set(10.4, FLOOR + 2.55, 47.9)
        wantLook.set(LUCKY.x, FLOOR + 2.5, LUCKY.z + 1.7) // Lucky left of centre, clear of the bet panel
        wantFov = 48
      } else if (v === 'door') {
        wantPos.set(-11, FLOOR + 2.4, 46.5)
        wantLook.set(DOOR.x, FLOOR + 1.4, DOOR.z)
        wantFov = 45
      } else if (focusRumble) {
        // lean over the rail and look down into the ring
        wantPos.set(0, FLOOR + 3.6, RAIL_Z + 1.0)
        wantLook.set(RING.x, 0.8, RING.z)
        wantFov = live ? 34 : 40
      } else if (raceLive && dist && horses.length) {
        // follow the pack like a racegoer with binoculars: turn to the leader, zoom with distance
        const pack = horses[lead].obj.position
        wantPos.set(0, FLOOR + 3.7, RAIL_Z + 4.5)
        wantLook.set(pack.x, 1.2, pack.z)
        const d = wantPos.distanceTo(wantLook)
        wantFov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(9 / d)), 13, 46)
        if (prog.t >= RACE_RUN && prog.t < RACE_RUN + 0.05) wantLook.set(0, 1.2, R) // hold on the post for the photo
      } else {
        // the parade and the big screen
        wantPos.set(0, FLOOR + 3.7, RAIL_Z + 4.5)
        wantLook.set(0, 5.5, 14) // tilted up a little so the raised big screen stays in frame
        wantFov = 44
      }
      const kc = 1 - Math.exp(-dt * (v === 'show' ? 2.2 : 3.5))
      camPos.lerp(wantPos, kc)
      camLook.lerp(wantLook, 1 - Math.exp(-dt * (raceLive ? 4 : 2.5)))
      fov += (wantFov - fov) * kc
      trauma = Math.max(0, trauma - dt * 0.9)
      const sh = trauma * trauma
      camera.position.set(camPos.x + Math.sin(secs * 37) * sh * 0.25, camPos.y + Math.sin(secs * 41 + 1) * sh * 0.2, camPos.z)
      camera.lookAt(camLook)
      if (Math.abs(camera.fov - fov) > 0.01) {
        camera.fov = fov
        camera.updateProjectionMatrix()
      }
      renderer.render(scene, camera)
    }
    raf = requestAnimationFrame(loop)

    return () => {
      disposed = true
      cancelAnimationFrame(raf)
      ro.disconnect()
      renderer.domElement.removeEventListener('pointerdown', onDown)
      renderer.domElement.removeEventListener('pointermove', onMove)
      lucky.traverse((o) => {
        const mesh = o as THREE.Mesh
        // materials are Lucky's own clones; the skinned geometry is shared with the city's cached models, so keep it
        if (mesh.isMesh) {
          ;(Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach((mm) => mm.dispose())
        }
      })
      disposables.forEach((d) => d.dispose())
      bodies.dispose()
      heads.dispose()
      blobs.dispose()
      confetti.dispose()
      scene.environment?.dispose()
      renderer.dispose()
      renderer.domElement.remove()
      const w = window as unknown as { __arena?: unknown }
      if (w.__arena === hook) delete w.__arena
    }
  }, [])

  // wave when you walk up to the window
  return <div ref={host} className="av-stage" aria-label="The Arena: the track and the sand ring seen from the balcony" />
}
