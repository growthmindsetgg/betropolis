// One shared offscreen renderer that turns characters, cars and hats into small pixel images,
// so HUD, shop grids and leaderboards don't each need a WebGL context.
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import type { HatId, Look } from '../game/state'
import { attachHuman } from './glbCharacter'
import { carLoaded } from './carGLB'
import { car, character, hatOnly } from './models'

let r: THREE.WebGLRenderer | null = null
const cache = new Map<string, string>()
const SS = 4 // render at 4x the nominal size so HD characters stay sharp in the HUD and shop grids
const scene = new THREE.Scene()
scene.add(new THREE.HemisphereLight(0xffffff, 0x8a6a4a, 2.2))
const key = new THREE.DirectionalLight(0xfff1d6, 1.6)
key.position.set(-3, 6, 5)
scene.add(key)

function shoot(obj: THREE.Object3D, w: number, h: number, viewH: number, centerY: number, yaw = 0.5, elev = 0.25) {
  if (!r) {
    r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
    r.setPixelRatio(1)
    r.toneMapping = THREE.ACESFilmicToneMapping
    r.toneMappingExposure = 1.1
    const pmrem = new THREE.PMREMGenerator(r)
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture // studio reflections for shades, chains, paint
    scene.environmentIntensity = 0.6
    pmrem.dispose()
  }
  r.setSize(w * SS, h * SS, false)
  const aspect = w / h
  const cam = new THREE.OrthographicCamera((-viewH * aspect) / 2, (viewH * aspect) / 2, viewH / 2, -viewH / 2, 0.1, 100)
  cam.position.set(Math.sin(yaw) * 20 * Math.cos(elev), centerY + Math.sin(elev) * 20, Math.cos(yaw) * 20 * Math.cos(elev))
  cam.lookAt(0, centerY, 0)
  scene.add(obj)
  r.render(scene, cam)
  scene.remove(obj)
  return r.domElement.toDataURL()
}

export function portraitOf(look: Look) {
  const k = 'c' + JSON.stringify(look)
  let u = cache.get(k)
  if (!u) {
    u = shoot(character(look), 40, 60, 2.9, 1.25)
    cache.set(k, u)
  }
  return u
}

// The realistic CC0 body (same attachHuman path as the room and city), snapshotted once per look in its idle
// pose. Async because the GLB has to load; callers show portraitOf() until it is ready.
const humans = new Map<string, Promise<string | null>>()
const humanDone = new Map<string, string>()
/** The realistic snapshot if it has already been made, else undefined. */
export const humanPortraitReady = (look: Look) => humanDone.get(JSON.stringify(look))
export function humanPortrait(look: Look): Promise<string | null> {
  const k = JSON.stringify(look)
  let p = humans.get(k)
  if (!p) {
    p = (async () => {
      const rig = new THREE.Group()
      rig.userData.keep = true
      const h = await attachHuman(rig, look)
      if (!h) return null
      h.mixer.update(0)
      const url = shoot(rig, 40, 60, 2.6, 1.12)
      h.mixer.stopAllAction()
      h.mixer.uncacheRoot(h.obj)
      h.obj.traverse((o) => {
        const m = o as THREE.SkinnedMesh
        if (!m.isSkinnedMesh) return // hats are shared cached meshes
        ;(Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x.dispose())
        m.skeleton.dispose()
      })
      humanDone.set(k, url)
      return url
    })().catch(() => null)
    humans.set(k, p)
  }
  return p
}

export function carImage(carId: string) {
  const k = 'car' + carId
  let u = cache.get(k)
  if (!u) {
    // the real GLB car once its model is in (car() falls back to the box car); only the real one is cached
    const real = carLoaded(carId)
    u = shoot(car(carId), 72, 44, 3.2, 0.7, 0.9, 0.45)
    if (real) cache.set(k, u)
  }
  return u
}

export function hatImage(id: HatId) {
  const k = 'hat' + id
  let u = cache.get(k)
  if (!u) {
    u = shoot(hatOnly(id), 36, 24, 1.3, 0.25, 0.5, 0.35)
    cache.set(k, u)
  }
  return u
}
