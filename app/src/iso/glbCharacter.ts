// The player as a properly animated human: a CC0 rigged man (Quaternius, see public/models/LICENSE.md)
// with idle, walk, run and wave clips, dressed by the player's outfit and tinted to their skin and hair.
// It is attached on top of the procedural rig from models.ts, which stays as the instant first frame and
// for the seated driving pose (the CC0 rig has no sitting clip).
import * as THREE from 'three'
import { GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js'
import { HatId, Look, OUTFITS } from '../game/state'
import { buildHatOnly } from './human'

type Model = 'suit' | 'casual' | 'hoodie'
const FILE: Record<Model, string> = { suit: 'man_suit', casual: 'man_casual', hoodie: 'man_hoodie' }
/** Which body each outfit uses, and which of its materials take the outfit's top and bottom colours. */
const MODEL_FOR: Record<string, Model> = { suit: 'suit', gold: 'suit', hoodie: 'hoodie', track: 'hoodie', wetsuit: 'hoodie' }
const TOP: Record<Model, string[]> = { suit: ['Suit'], casual: ['Red_Dark'], hoodie: ['Purple'] }
const BOTTOM: Record<Model, string[]> = { suit: [], casual: ['LightBrown'], hoodie: ['LightBlue'] }
export const HUMAN_HEIGHT = 2.05 // world units, close to the procedural rig so doors and cars still fit

const BASE = import.meta.env.BASE_URL
const cache = new Map<Model, Promise<GLTF>>()
const load = (m: Model) => {
  if (!cache.has(m)) cache.set(m, new GLTFLoader().loadAsync(`${BASE}models/${FILE[m]}.glb`))
  return cache.get(m)!
}
/** Start downloading the bodies early (call once when the game boots). */
export const preloadHumans = () => (['suit', 'casual', 'hoodie'] as Model[]).forEach((m) => load(m).catch(() => {}))

export interface HumanGLB {
  obj: THREE.Object3D
  mixer: THREE.AnimationMixer
  idle: THREE.AnimationAction
  walk: THREE.AnimationAction
  run: THREE.AnimationAction
  wave: THREE.AnimationAction
  cur: THREE.AnimationAction
  procedural: THREE.Object3D[]
  hat: THREE.Object3D | null
}

/**
 * Put the store hat (same meshes as the procedural rig, from human.ts) on the head bone so it follows every
 * animation. The hat is placed in model space (the GLB's own y-up units, face towards +z) on top of the head
 * mesh, then moved into the bone's frame: skinned world = boneWorld * boneInverse * geometry.
 */
function attachHat(obj: THREE.Object3D, id: HatId): THREE.Object3D | null {
  if (id === 'none') return null
  let head: THREE.SkinnedMesh | null = null
  obj.traverse((o) => {
    const m = o as THREE.SkinnedMesh
    if (!head && m.isSkinnedMesh && (Array.isArray(m.material) ? m.material : [m.material]).some((x) => x.name === 'Hair')) head = m
  })
  const mesh = head as THREE.SkinnedMesh | null
  if (!mesh) return null
  const idx = mesh.skeleton.bones.findIndex((b) => b.name === 'Head')
  if (idx < 0) return null
  const bone = mesh.skeleton.bones[idx]
  // GLTFLoader binds with an identity matrix, so skinning maps raw geometry space (z-up, cm-ish units) straight
  // through the bone inverses. Measure the head in the model's own y-up space (the mesh node's transform).
  obj.updateMatrixWorld(true)
  const rel = new THREE.Matrix4().copy(obj.matrixWorld).invert().multiply(mesh.matrixWorld)
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
  const box = mesh.geometry.boundingBox!.clone().applyMatrix4(rel) // head + hair, model space, y-up, face +z
  const width = box.max.x - box.min.x
  // procedural hats are built for a head about 0.6 wide with its top at y 2.24; scale up a touch to clear the hair
  const s = (width / 2) * 1.17 / 0.3
  const inner = buildHatOnly(id)
  inner.position.set(0, -2.24, 0)
  const place = new THREE.Group()
  place.position.set((box.min.x + box.max.x) / 2, box.max.y - width * 0.03, box.max.z - width * 0.57) // skull centre sits behind the nose
  place.scale.setScalar(s)
  place.add(inner)
  place.updateMatrix()
  const hat = new THREE.Group()
  const toGeo = rel.clone().invert().multiply(place.matrix)
  new THREE.Matrix4().multiplyMatrices(mesh.skeleton.boneInverses[idx], toGeo).decompose(hat.position, hat.quaternion, hat.scale)
  hat.add(place)
  place.position.set(0, 0, 0)
  place.scale.setScalar(1)
  hat.userData.hat = id
  hat.traverse((o) => {
    const m = o as THREE.Mesh
    if (m.isMesh) {
      m.castShadow = true
      m.frustumCulled = false
    }
  })
  bone.add(hat)
  return hat
}

/** Load the body for this look and swap it in for the procedural rig's meshes. Safe to call and forget. */
export async function attachHuman(rig: THREE.Group, look: Look): Promise<HumanGLB | null> {
  const model: Model = MODEL_FOR[look.outfit] ?? 'casual'
  let g: GLTF
  try {
    g = await load(model)
  } catch {
    return null // keep the procedural character if the file can't load
  }
  if (!rig.parent && !rig.userData.keep) return null // the view was torn down while loading
  g.scene.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(g.scene)
  const obj = SkeletonUtils.clone(g.scene)
  obj.scale.setScalar(HUMAN_HEIGHT / Math.max(0.01, box.max.y - box.min.y))
  const outfit = OUTFITS.find((o) => o.id === look.outfit)
  const skin = new THREE.Color(look.skin)
  const colours: Record<string, THREE.Color> = {
    Skin: skin,
    Skin_Darker: skin.clone().multiplyScalar(0.82),
    Hair: new THREE.Color(look.hairColor),
    Eyebrows: new THREE.Color(look.hairColor).multiplyScalar(0.8),
  }
  if (outfit) {
    for (const n of TOP[model]) colours[n] = new THREE.Color(outfit.top)
    for (const n of BOTTOM[model]) colours[n] = new THREE.Color(outfit.bottom)
  }
  obj.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.castShadow = true
    mesh.frustumCulled = false // the converted skinned bounds are wrong
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    const next = list.map((m) => {
      const c = (m as THREE.MeshStandardMaterial).clone()
      const want = colours[m.name]
      if (want) c.color.copy(want)
      // cloth stays matte, skin gets a soft sheen, hair a little gloss
      c.roughness = m.name.startsWith('Skin') ? 0.55 : m.name === 'Hair' ? 0.45 : 0.75
      c.metalness = 0
      return c
    })
    mesh.material = Array.isArray(mesh.material) ? next : next[0]
  })
  const hat = attachHat(obj, look.hat)
  const clip = (name: string) => g.animations.find((a) => a.name.replace(/^.*\|/, '') === name)!
  const mixer = new THREE.AnimationMixer(obj)
  const idle = mixer.clipAction(clip('Idle'))
  const walk = mixer.clipAction(clip('Walk'))
  const run = mixer.clipAction(clip('Run'))
  const wave = mixer.clipAction(clip('Wave'))
  wave.setLoop(THREE.LoopOnce, 1)
  wave.clampWhenFinished = false
  for (const a of [idle, walk, run]) a.play().setEffectiveWeight(a === idle ? 1 : 0)
  const procedural = rig.children.slice()
  procedural.forEach((c) => (c.visible = false))
  rig.add(obj)
  const h: HumanGLB = { obj, mixer, idle, walk, run, wave, cur: idle, procedural, hat }
  rig.userData.human = h
  return h
}

const weights = new Map<THREE.AnimationAction, number>()
/** Blend idle, walk and run from the real ground speed (world units per second). Call every frame. */
export function driveHuman(rig: THREE.Object3D, speed: number, dt: number, walkSpeed: number, runSpeed: number) {
  const h = rig.userData.human as HumanGLB | undefined
  if (!h || !h.obj.visible) return
  const k = 1 - Math.exp(-dt * 10)
  const w = { idle: speed < 0.3 ? 1 : 0, walk: 0, run: 0 }
  if (speed >= 0.3) {
    const t = THREE.MathUtils.clamp((speed - walkSpeed) / Math.max(0.1, runSpeed - walkSpeed), 0, 1)
    w.walk = 1 - t
    w.run = t
  }
  for (const [a, target] of [[h.idle, w.idle], [h.walk, w.walk], [h.run, w.run]] as const) {
    const cur = weights.get(a) ?? (a === h.idle ? 1 : 0)
    const next = cur + (target - cur) * k
    weights.set(a, next)
    a.setEffectiveWeight(next)
  }
  // match the stride to the ground speed so feet don't slide
  h.walk.timeScale = THREE.MathUtils.clamp(speed / walkSpeed, 0.5, 1.6)
  h.run.timeScale = THREE.MathUtils.clamp(speed / runSpeed, 0.6, 1.4)
  h.mixer.update(dt)
}

/** A friendly wave (for example when walking into a place). */
export function waveHuman(rig: THREE.Object3D) {
  const h = rig.userData.human as HumanGLB | undefined
  if (!h) return
  h.wave.reset().setEffectiveWeight(1).fadeIn(0.15).play()
}

/** While driving the procedural rig shows in its seated pose; on foot the animated human shows. */
export function seatHuman(rig: THREE.Object3D, seated: boolean) {
  const h = rig.userData.human as HumanGLB | undefined
  if (!h) return
  h.obj.visible = !seated
  h.procedural.forEach((c) => (c.visible = seated))
}
