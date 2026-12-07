import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { IsoView } from '../iso/engine'
import { box, group, mat, pixelTex, plankTex } from '../iso/kit'
import { character } from '../iso/models'
import { ALLOWANCE, Dispatch, HATS, OUTFITS, Player, rewardFor } from '../game/state'

type Spot = 'pc' | 'bed' | 'wardrobe' | 'door'
const LABELS: Record<Spot, string> = { pc: 'PC · markets', bed: 'Bed · sleep', wardrobe: 'Wardrobe', door: 'Door · city' }

const wallTex = () =>
  pixelTex(32, 32, (c) => {
    c.fillStyle = '#5f7f9c'
    c.fillRect(0, 0, 32, 32)
    c.fillStyle = '#56738f'
    for (let x = 0; x < 32; x += 4) c.fillRect(x, 0, 1, 32)
    c.fillStyle = '#4a6580'
    c.fillRect(0, 22, 32, 10)
    c.fillStyle = '#e8e4da'
    c.fillRect(0, 21, 32, 1)
  }, [4, 1])

function buildRoom() {
  const spots: Record<Spot, THREE.Object3D> = {} as any
  const g = new THREE.Group()
  // floor + slab edge
  const planks = mat(0xffffff, { map: plankTex('#c98a52') })
  g.add(box(10, 0.3, 8, 0xc98a52, 0, -0.3, 0, { material: [mat(0x6b3f22), mat(0x6b3f22), planks, planks, mat(0x6b3f22), mat(0x6b3f22)] }))
  // walls (far sides only: cut-away)
  const wt = mat(0xffffff, { map: wallTex() })
  const trim = mat(0xe8e4da)
  g.add(box(0.25, 3.2, 8.25, 0x5f7f9c, -5.12, 0, -0.12, { material: [wt, wt, trim, trim, trim, trim] }))
  g.add(box(10, 3.2, 0.25, 0x5f7f9c, 0, 0, -4.12, { material: [trim, trim, trim, trim, wt, wt] }))

  // window with ocean view
  const view = mat(0xffffff, {
    map: pixelTex(24, 14, (c) => {
      c.fillStyle = '#bfe6f2'; c.fillRect(0, 0, 24, 14)
      c.fillStyle = '#ffd166'; c.fillRect(17, 2, 3, 3)
      c.fillStyle = '#1c8aa6'; c.fillRect(0, 8, 24, 6)
      c.fillStyle = '#7fd0e3'; c.fillRect(3, 10, 4, 1); c.fillRect(13, 12, 5, 1)
    }),
  })
  g.add(box(2.6, 1.7, 0.08, 0xe8e4da, -1.6, 1.15, -3.97), box(2.3, 1.4, 0.08, 0xffffff, -1.6, 1.3, -3.92, { material: view, outline: false }), box(0.08, 1.4, 0.1, 0xe8e4da, -1.6, 1.3, -3.9))
  // picture above bed
  g.add(box(1.4, 0.9, 0.08, 0x7a4e2b, 3.3, 1.8, -3.96), box(1.2, 0.7, 0.06, 0x7ccf8a, 3.3, 1.9, -3.92))

  // door on left wall
  const door = group(box(0.1, 2.5, 1.3, 0x2c2a33, -4.97, 0, 1.6), box(0.06, 0.12, 0.12, 0xf2c230, -4.9, 1.2, 2.05), box(1.1, 0.04, 1.6, 0x8d8d99, -4.4, 0, 1.6))
  spots.door = door
  g.add(door)

  // PC desk against left wall
  const screen = mat(0xffffff, {
    emissive: 0x2a4a7a,
    map: pixelTex(16, 10, (c) => {
      c.fillStyle = '#10203a'; c.fillRect(0, 0, 16, 10)
      c.fillStyle = '#5ce1a0'
      ;[[1, 7], [3, 6], [5, 6], [7, 4], [9, 5], [11, 3], [13, 2]].forEach(([x, y]) => c.fillRect(x, y, 2, 1))
      c.fillStyle = '#ffd166'; c.fillRect(1, 1, 5, 1)
    }),
  })
  const ink = mat(0x1d1b3a)
  const pc = group(
    box(1.1, 0.1, 2.4, 0x7a4e2b, -4.4, 0.95, -1.4),
    box(0.12, 0.95, 0.12, 0x5a3a20, -4.85, 0, -2.5), box(0.12, 0.95, 0.12, 0x5a3a20, -3.95, 0, -2.5),
    box(0.12, 0.95, 0.12, 0x5a3a20, -4.85, 0, -0.3), box(0.12, 0.95, 0.12, 0x5a3a20, -3.95, 0, -0.3),
    box(0.12, 0.9, 1.5, 0x1d1b3a, -4.6, 1.2, -1.4, { material: [screen, ink, ink, ink, ink, ink] }),
    box(0.2, 0.2, 0.2, 0x1d1b3a, -4.6, 1.05, -1.4),
    box(0.5, 0.04, 0.9, 0x3a3a50, -4.1, 1.05, -1.3),
    // chair
    box(0.8, 0.12, 0.8, 0x3a3a50, -3.3, 0.6, -1.4), box(0.12, 0.6, 0.12, 0x3a3a50, -3.3, 0, -1.4), box(0.12, 0.9, 0.8, 0x3a3a50, -2.95, 0.7, -1.4),
  )
  spots.pc = pc
  g.add(pc)

  // wardrobe
  const wardrobe = group(box(1.8, 2.6, 0.8, 0x8b5a33, 1.0, 0, -3.55), box(0.04, 2.3, 0.02, 0x5a3a20, 1.0, 0.15, -3.14), box(0.08, 0.2, 0.06, 0xf2c230, 0.85, 1.3, -3.12), box(0.08, 0.2, 0.06, 0xf2c230, 1.15, 1.3, -3.12), box(1.9, 0.14, 0.9, 0x7a4e2b, 1.0, 2.6, -3.55))
  spots.wardrobe = wardrobe
  g.add(wardrobe)

  // bed in the back-right corner
  const bed = group(
    box(2.2, 0.45, 3.2, 0x7a4e2b, 3.6, 0, -2.3),
    box(2.3, 1.3, 0.2, 0x6b4128, 3.6, 0, -3.9),
    box(2.0, 0.3, 3.0, 0xf4f4f4, 3.6, 0.45, -2.3),
    box(2.04, 0.34, 2.0, 0x6c7ab8, 3.6, 0.45, -1.8),
    box(1.5, 0.25, 0.7, 0xffffff, 3.6, 0.75, -3.3),
    // sleeping cat
    box(0.5, 0.25, 0.35, 0x1d1b3a, 3.3, 0.8, -1.6), box(0.22, 0.22, 0.22, 0x1d1b3a, 3.05, 0.85, -1.5), box(0.12, 0.08, 0.12, 0xffffff, 3.3, 0.8, -1.4),
  )
  spots.bed = bed
  g.add(bed)

  // rug, coffee table, plant, storage box
  const rug = mat(0xffffff, {
    map: pixelTex(16, 12, (c) => {
      c.fillStyle = '#8d8d99'; c.fillRect(0, 0, 16, 12)
      c.fillStyle = '#b8b8c4'; c.fillRect(1, 1, 14, 10)
      c.fillStyle = '#e8e8f0'
      for (let i = 0; i < 14; i++) c.fillRect((i * 5) % 14 + 1, (i * 3) % 10 + 1, 1, 1)
    }),
  })
  g.add(box(3.2, 0.04, 2.4, 0xb8b8c4, 0.6, 0, 1.2, { material: rug, outline: false }))
  g.add(box(1.8, 0.1, 1.1, 0x6b4128, 0.6, 0.5, 1.0), box(0.12, 0.5, 0.12, 0x5a3a20, -0.2, 0, 0.55), box(0.12, 0.5, 0.12, 0x5a3a20, 1.4, 0, 0.55), box(0.12, 0.5, 0.12, 0x5a3a20, -0.2, 0, 1.45), box(0.12, 0.5, 0.12, 0x5a3a20, 1.4, 0, 1.45))
  g.add(box(0.7, 0.04, 0.5, 0xb8b8c4, 0.3, 0.6, 1.0), box(0.2, 0.16, 0.2, 0xffffff, 1.1, 0.6, 0.9))
  g.add(box(0.5, 0.5, 0.5, 0x8d6e5a, 4.2, 0, 3.2), box(0.2, 1.2, 0.2, 0x2f8f5b, 4.2, 0.5, 3.2), box(0.8, 0.12, 0.3, 0x3aa66a, 4.0, 1.1, 3.2), box(0.3, 0.12, 0.8, 0x3aa66a, 4.3, 1.4, 3.0), box(0.6, 0.12, 0.3, 0x3aa66a, 4.4, 1.6, 3.35))
  g.add(box(1, 0.6, 0.7, 0x4f9a8a, 2.8, 0, 3.4), box(1.04, 0.1, 0.74, 0x3f8070, 2.8, 0.6, 3.4))
  return { g, spots }
}

export function Room({ player, dispatch, openPC, goOutside }: { player: Player; dispatch: Dispatch; openPC: () => void; goOutside: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const viewRef = useRef<IsoView | null>(null)
  const spotsRef = useRef<Record<Spot, THREE.Object3D> | null>(null)
  const [rects, setRects] = useState<Partial<Record<Spot, { left: number; top: number; width: number; height: number }>>>({})
  const [note, setNote] = useState('Click the PC to open the markets, or the door to head into the city.')
  const [wardrobe, setWardrobe] = useState(false)
  const today = new Date().toDateString()

  useEffect(() => {
    const v = new IsoView(canvasRef.current!, { pixelScale: 3, viewHeight: 11.5, background: 0x9fb4c0, shadowSize: 9 })
    v.target.set(0, 0.6, 0)
    v.placeCamera()
    const { g, spots } = buildRoom()
    v.scene.add(g)
    spotsRef.current = spots
    const measure = () => setRects(Object.fromEntries((Object.keys(spots) as Spot[]).map((k) => [k, v.screenRect(spots[k])])))
    v.onResize = measure
    measure()
    viewRef.current = v
    v.start(20)
    return () => v.dispose()
  }, [])

  // the player, rebuilt whenever their look changes
  useEffect(() => {
    const v = viewRef.current!
    const c = character(player.look)
    c.position.set(0.6, 0, 2.6)
    c.rotation.y = Math.PI / 4
    v.scene.add(c)
    const stop = v.addUpdater((_, t) => (c.position.y = Math.abs(Math.sin(t * 2)) * 0.04))
    return () => {
      stop()
      v.scene.remove(c)
    }
  }, [JSON.stringify(player.look)]) // eslint-disable-line react-hooks/exhaustive-deps

  const sleep = () => {
    if (player.lastAllowance === today) return setNote('You already slept today. Come back tomorrow for your next allowance.')
    const amt = rewardFor(player, ALLOWANCE)
    dispatch({ type: 'patch', patch: { lastAllowance: today, cash: player.cash + amt } })
    setNote(`You wake up rested. Daily allowance: +$${amt}.`)
  }
  const actions: Record<Spot, () => void> = { pc: openPC, bed: sleep, wardrobe: () => setWardrobe((w) => !w), door: goOutside }
  const aria: Record<Spot, string> = { pc: 'PC: open prediction markets', bed: 'Bed: sleep and collect daily allowance', wardrobe: 'Wardrobe: change outfit', door: 'Door: go outside to the city' }

  return (
    <div className="room">
      <div className="iso-frame">
        <canvas ref={canvasRef} className="iso-canvas" aria-label="Your room" role="img" />
        {(Object.keys(rects) as Spot[]).map((k) => {
          const r = rects[k]!
          return (
            <button key={k} className="hotspot-btn" style={{ left: r.left, top: r.top, width: r.width, height: r.height }} aria-label={aria[k]} onClick={actions[k]}>
              <span className="tag">{LABELS[k]}</span>
            </button>
          )
        })}
        {wardrobe && (
          <div className="panel wardrobe">
            <h3>Wardrobe</h3>
            <div className="chips">
              {player.outfits.map((id) => {
                const o = OUTFITS.find((x) => x.id === id)!
                return (
                  <button key={id} className="chip" aria-pressed={player.look.outfit === id} onClick={() => dispatch({ type: 'patch', patch: { look: { ...player.look, outfit: id } } })}>
                    <i className="dot" style={{ background: o.top }} />{o.name}
                  </button>
                )
              })}
            </div>
            <div className="chips">
              <button className="chip" aria-pressed={player.look.hat === 'none'} onClick={() => dispatch({ type: 'patch', patch: { look: { ...player.look, hat: 'none' } } })}>No hat</button>
              {player.hats.map((id) => (
                <button key={id} className="chip" aria-pressed={player.look.hat === id} onClick={() => dispatch({ type: 'patch', patch: { look: { ...player.look, hat: id } } })}>
                  {HATS.find((h) => h.id === id)!.name}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      <p className="room-note" role="status">{note}</p>
    </div>
  )
}
