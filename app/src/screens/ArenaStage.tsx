// The Arena's live 3D show: animated CC0 horses on a floodlit track, or two roosters in a sand ring.
// Everything is driven by the event's seed and the clock (game/arena.ts), so every viewer sees the same
// race at the same moment. Models: Quaternius, CC0 (see public/models/LICENSE.md). Loaded on demand.
import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js'
import { boutFor, HORSES, LIVE, raceFor, racePositions, RACE_RUN } from '../game/arena'

const BASE = import.meta.env.BASE_URL
const cache = new Map<string, Promise<GLTF>>()
const load = (name: string) => {
  if (!cache.has(name)) cache.set(name, new GLTFLoader().loadAsync(`${BASE}models/${name}.glb`))
  return cache.get(name)!
}

const TRACK = 70 // metres from the gate to the post
const LANE = 2.2

export function ArenaStage({ game, id, start, mine }: { game: 'race' | 'rumble'; id: string; start: number; mine?: number }) {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = host.current!
    let disposed = false
    const renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.05
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    el.appendChild(renderer.domElement)
    const scene = new THREE.Scene()
    const pmrem = new THREE.PMREMGenerator(renderer)
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    pmrem.dispose()
    const camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 400)
    const sun = new THREE.DirectionalLight(0xfff1d6, 2.6)
    sun.castShadow = true
    sun.shadow.mapSize.set(1024, 1024)
    sun.shadow.bias = -0.0004
    scene.add(sun, sun.target, new THREE.HemisphereLight(0xbfe3ff, 0x5a7a3a, 0.9))
    const mixers: THREE.AnimationMixer[] = []
    if (import.meta.env.DEV) (window as unknown as { __arena: unknown }).__arena = { scene, camera, renderer }
    let update: (t: number, dt: number) => void = () => {}

    const resize = () => {
      const w = el.clientWidth
      const h = Math.round(w * 0.5)
      renderer.setSize(w, h)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(el)

    const clipOf = (g: GLTF, name: string) => g.animations.find((a) => a.name.endsWith(name))!
    const play = (mixer: THREE.AnimationMixer, clip: THREE.AnimationClip, once = false) => {
      const a = mixer.clipAction(clip)
      a.reset().setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity)
      a.clampWhenFinished = once
      return a.play()
    }
    const fade = (from: THREE.AnimationAction | null, to: THREE.AnimationAction, s = 0.2) => {
      if (from === to) return to
      to.reset().play()
      if (from) from.crossFadeTo(to, s, false)
      return to
    }
    const tint = (root: THREE.Object3D, colours: Record<string, string>) =>
      root.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | THREE.MeshStandardMaterial[] | undefined
        if (!m) return
        const list = Array.isArray(m) ? m : [m]
        const next = list.map((mat) => {
          const c = mat.clone()
          if (colours[mat.name]) c.color.set(colours[mat.name])
          c.roughness = Math.min(c.roughness, 0.55) // a groomed, glossy coat
          return c
        })
        ;(o as THREE.Mesh).material = Array.isArray(m) ? next : next[0]
        o.castShadow = true
        o.frustumCulled = false // skinned bounds from FBX2glTF are wrong, so culling hides the animals
      })

    if (game === 'race') {
      scene.background = new THREE.Color(0x87c6ee)
      scene.fog = new THREE.Fog(0x87c6ee, 80, 200)
      sun.position.set(30, 50, 25)
      sun.target.position.set(TRACK / 2, 0, 0)
      const sc = sun.shadow.camera
      sc.left = -50; sc.right = 50; sc.top = 20; sc.bottom = -20; sc.updateProjectionMatrix()
      // ground: infield grass, a dirt track with rails, the finish post and a packed grandstand
      const grass = new THREE.Mesh(new THREE.PlaneGeometry(400, 200), new THREE.MeshStandardMaterial({ color: 0x4f9a3c, roughness: 0.95 }))
      grass.rotation.x = -Math.PI / 2
      grass.receiveShadow = true
      const dirt = new THREE.Mesh(new THREE.PlaneGeometry(TRACK + 40, LANE * 6 + 2), new THREE.MeshStandardMaterial({ color: 0xa7774a, roughness: 1 }))
      dirt.rotation.x = -Math.PI / 2
      dirt.position.set(TRACK / 2, 0.01, 0)
      dirt.receiveShadow = true
      scene.add(grass, dirt)
      const railMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 })
      for (const z of [-(LANE * 3 + 1), LANE * 3 + 1]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(TRACK + 40, 0.12, 0.12), railMat)
        rail.position.set(TRACK / 2, 1.05, z)
        scene.add(rail)
        const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 1.05, 0.1), railMat, 45)
        for (let i = 0; i < 45; i++) posts.setMatrixAt(i, new THREE.Matrix4().makeTranslation(-20 + i * 2.5, 0.52, z))
        scene.add(posts)
      }
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 4), new THREE.MeshStandardMaterial({ color: 0xff4f7b, emissive: 0x551122 }))
      post.position.set(TRACK, 2, -(LANE * 3 + 1.4))
      const line = new THREE.Mesh(new THREE.PlaneGeometry(0.4, LANE * 6), new THREE.MeshStandardMaterial({ color: 0xffffff }))
      line.rotation.x = -Math.PI / 2
      line.position.set(TRACK, 0.02, 0)
      scene.add(post, line)
      const stand = new THREE.Mesh(new THREE.BoxGeometry(TRACK + 30, 6, 8), new THREE.MeshStandardMaterial({ color: 0x2a2f4a, roughness: 0.6 }))
      stand.position.set(TRACK / 2, 3, -(LANE * 3 + 9))
      const roof = new THREE.Mesh(new THREE.BoxGeometry(TRACK + 32, 0.4, 10), new THREE.MeshStandardMaterial({ color: 0x9945ff, metalness: 0.3, roughness: 0.35 }))
      roof.position.set(TRACK / 2, 9, -(LANE * 3 + 9))
      scene.add(stand, roof)
      const crowd = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.8, 0.5), new THREE.MeshStandardMaterial({ roughness: 0.7 }), 600)
      const col = new THREE.Color()
      const crowdBase: THREE.Vector3[] = []
      for (let i = 0; i < 600; i++) {
        const row = i % 6
        const x = -10 + Math.floor(i / 6) * (TRACK + 20) / 100
        const p = new THREE.Vector3(x, 6.4 + row * 0.1, -(LANE * 3 + 5.5) - row * 1.1)
        crowdBase.push(p)
        crowd.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z))
        crowd.setColorAt(i, col.setHSL(Math.random(), 0.6, 0.55))
      }
      scene.add(crowd)

      const race = raceFor(id)
      load(id.length % 2 ? 'horse_brown' : 'horse_white').then((g) => {
        if (disposed) return
        // measure the original once (a fresh clone has no world matrices yet, so its skinned bounds are wrong)
        g.scene.updateMatrixWorld(true)
        const tall = Math.max(0.01, new THREE.Box3().setFromObject(g.scene).max.y)
        const horses = HORSES.map((h, i) => {
          const obj = SkeletonUtils.clone(g.scene)
          tint(obj, { Main: h.coat, Main_Light: h.coat, Main_Dark: h.coat, Hair: i % 2 ? '#1b1410' : '#f2efe8' })
          // a saddle cloth in the runner's colours, and a glow ring for your pick
          const cloth = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.05, 1.1), new THREE.MeshStandardMaterial({ color: h.color, emissive: h.color, emissiveIntensity: 0.25 }))
          obj.add(cloth)
          obj.userData.cloth = cloth
          const s = 1.9 / tall // about 1.9 m to the top of the head
          obj.scale.setScalar(s)
          cloth.position.set(0, tall * 0.62, 0)
          cloth.scale.setScalar(1 / s)
          obj.rotation.y = Math.PI / 2 // face down the track (+x)
          obj.position.set(0, 0, (i - 2.5) * LANE)
          if (i === mine) {
            const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.15, 32), new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.85 }))
            ring.rotation.x = -Math.PI / 2
            ring.position.y = 0.03
            ring.scale.setScalar(1 / s)
            obj.add(ring)
          }
          scene.add(obj)
          const mixer = new THREE.AnimationMixer(obj)
          mixers.push(mixer)
          return { obj, mixer, idle: play(mixer, clipOf(g, 'Idle_2')), gallop: mixer.clipAction(clipOf(g, 'Gallop')), walk: mixer.clipAction(clipOf(g, 'Walk')), cur: null as THREE.AnimationAction | null, last: 0 }
        })
        horses.forEach((h) => (h.cur = h.idle))
        update = (t, dt) => {
          const pos = racePositions(race, t)
          let lead = 0
          horses.forEach((h, i) => {
            const x = pos[i] * TRACK
            const v = dt > 0 ? (x - h.obj.position.x) / dt : 0
            h.obj.position.x = x
            const want = t < 0.01 ? h.idle : t > RACE_RUN + 0.05 ? h.walk : h.gallop
            h.cur = fade(h.cur, want, 0.35)
            if (want === h.gallop) h.gallop.timeScale = THREE.MathUtils.clamp(v / 9, 0.6, 1.6)
            lead = Math.max(lead, x)
          })
          // broadcast camera: alongside the leaders, then a wide shot of the post
          const cx = Math.min(lead - 6, TRACK - 4)
          camera.position.lerp(new THREE.Vector3(cx + 2, 6.5, LANE * 3 + 15), Math.min(1, dt * 4))
          camera.lookAt(cx + 6, 0.8, 0)
          // the crowd jumps as they come home
          const hype = t > 0.6 && t < RACE_RUN + 0.08 ? 1 : 0.15
          const m = new THREE.Matrix4()
          for (let i = 0; i < 600; i += 1) {
            const p = crowdBase[i]
            m.makeTranslation(p.x, p.y + Math.max(0, Math.sin(performance.now() / 120 + i)) * 0.25 * hype, p.z)
            crowd.setMatrixAt(i, m)
          }
          crowd.instanceMatrix.needsUpdate = true
        }
      })
      camera.position.set(-4, 6.5, LANE * 3 + 15)
      camera.lookAt(4, 0.8, 0)
    } else {
      // Rooster Rumble: a sand ring under warm floodlights, crowd silhouettes around
      scene.background = new THREE.Color(0x1d1430)
      scene.fog = new THREE.Fog(0x1d1430, 14, 40)
      sun.position.set(4, 10, 6)
      sun.intensity = 3
      const spot = new THREE.PointLight(0xffb36b, 30, 20)
      spot.position.set(0, 6, 0)
      scene.add(spot)
      const sand = new THREE.Mesh(new THREE.CircleGeometry(4, 48), new THREE.MeshStandardMaterial({ color: 0xe0c08a, roughness: 1 }))
      sand.rotation.x = -Math.PI / 2
      sand.receiveShadow = true
      const wall = new THREE.Mesh(new THREE.TorusGeometry(4.1, 0.25, 8, 48), new THREE.MeshStandardMaterial({ color: 0x9945ff, metalness: 0.4, roughness: 0.3, emissive: 0x2a0d55 }))
      wall.rotation.x = Math.PI / 2
      wall.position.y = 0.25
      const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 32), new THREE.MeshStandardMaterial({ color: 0x2a2140 }))
      floor.rotation.x = -Math.PI / 2
      floor.position.y = -0.01
      scene.add(sand, wall, floor)
      const crowd = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.25, 0.6, 2, 6), new THREE.MeshStandardMaterial({ color: 0x3b2f5c, roughness: 0.8 }), 70)
      for (let i = 0; i < 70; i++) {
        const a = (i / 70) * Math.PI * 2
        const r = 6 + (i % 3) * 0.9
        crowd.setMatrixAt(i, new THREE.Matrix4().makeTranslation(Math.cos(a) * r, 0.6 + (i % 3) * 0.4, Math.sin(a) * r))
      }
      scene.add(crowd)
      const bout = boutFor(id)
      // feathers: a small pool of white flakes that burst on every hit
      const flakes = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.12, 0.05), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }), 40)
      const flake = Array.from({ length: 40 }, () => ({ p: new THREE.Vector3(0, -5, 0), v: new THREE.Vector3(), life: 0 }))
      scene.add(flakes)
      load('rooster').then((g) => {
        if (disposed) return
        g.scene.updateMatrixWorld(true)
        const tall = Math.max(0.01, new THREE.Box3().setFromObject(g.scene).max.y)
        const birds = [0, 1].map((i) => {
          const obj = SkeletonUtils.clone(g.scene)
          tint(obj, i === 1 ? { Chicken_Main: '#2b2b2b' } : { Chicken_Main: '#c4562b' })
          const s = 0.9 / tall
          obj.scale.setScalar(s)
          obj.position.set(i ? 1.2 : -1.2, 0, 0)
          obj.rotation.y = i ? -Math.PI / 2 : Math.PI / 2
          const ring = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.6, 32), new THREE.MeshBasicMaterial({ color: i ? 0x3e7bfa : 0xff4f7b, transparent: true, opacity: mine === i ? 1 : 0.55 }))
          ring.rotation.x = -Math.PI / 2
          ring.position.y = 0.02
          ring.scale.setScalar(1 / s)
          obj.add(ring)
          scene.add(obj)
          const mixer = new THREE.AnimationMixer(obj)
          mixers.push(mixer)
          return { obj, mixer, home: obj.position.x, idle: play(mixer, clipOf(g, 'Idle')), cur: null as THREE.AnimationAction | null }
        })
        birds.forEach((b) => (b.cur = b.idle))
        const act = (b: (typeof birds)[number], name: string, once: boolean) => {
          const a = b.mixer.clipAction(clipOf(g, name))
          a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity)
          a.clampWhenFinished = once
          b.cur = fade(b.cur, a, 0.12)
        }
        let seen = -1
        let finished = false
        update = (t, dt) => {
          const past = bout.moves.filter((m) => m.at <= t).length - 1
          if (past > seen && past >= 0) {
            seen = past
            const m = bout.moves[past]
            const atk = birds[1 - m.target]
            act(atk, 'Bite_Front', true)
            act(birds[m.target], 'HitRecieve', true)
            const at = birds[m.target].obj.position
            for (let k = 0; k < 10; k++) {
              const f = flake[(past * 10 + k) % 40]
              f.p.set(at.x, 0.6, at.z)
              f.v.set((Math.random() - 0.5) * 3, 1.5 + Math.random() * 2, (Math.random() - 0.5) * 3)
              f.life = 1.2
            }
          }
          if (t >= 0.92 && !finished) {
            finished = true
            act(birds[1 - bout.winner], 'Death', true)
            act(birds[bout.winner], 'Dance', false)
          }
          // between exchanges they circle and bob back to their marks
          birds.forEach((b, i) => {
            const a = b.cur?.getClip().name ?? ''
            if (!finished && !/Bite|Hit/.test(a) || (b.cur && !b.cur.isRunning() && !finished)) {
              if (b.cur && !b.cur.isRunning()) b.cur = fade(b.cur, b.idle, 0.15)
            }
            const lunge = /Bite/.test(a) && b.cur?.isRunning() ? (i ? -0.5 : 0.5) : 0
            const circle = finished ? 0 : Math.sin(performance.now() / 900 + i * Math.PI) * 0.25
            b.obj.position.x += ((b.home + lunge) - b.obj.position.x) * Math.min(1, dt * 8)
            b.obj.position.z += (circle - b.obj.position.z) * Math.min(1, dt * 3)
          })
          const m4 = new THREE.Matrix4()
          flake.forEach((f, k) => {
            if (f.life > 0) {
              f.life -= dt
              f.v.y -= 4 * dt
              f.p.addScaledVector(f.v, dt)
            } else f.p.y = -5
            m4.makeRotationFromEuler(new THREE.Euler(f.life * 6, f.life * 4, 0)).setPosition(f.p)
            flakes.setMatrixAt(k, m4)
          })
          flakes.instanceMatrix.needsUpdate = true
          const ang = performance.now() / 9000
          camera.position.set(Math.sin(ang) * 1.2, 2.6, 5.2)
          camera.lookAt(0, 0.45, 0)
        }
      })
      camera.position.set(0, 2.6, 5.2)
      camera.lookAt(0, 0.45, 0)
    }

    let raf = 0
    let last = performance.now()
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      const t = Math.max(0, (Date.now() - start) / LIVE)
      update(t, dt)
      for (const m of mixers) m.update(dt)
      renderer.render(scene, camera)
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => {
      disposed = true
      cancelAnimationFrame(raf)
      ro.disconnect()
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh
        mesh.geometry?.dispose()
      })
      scene.environment?.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    }
  }, [game, id, start, mine])
  return <div ref={host} className="arena-3d" aria-label={game === 'race' ? 'Live 3D horse race' : 'Live 3D Rooster Rumble'} />
}
