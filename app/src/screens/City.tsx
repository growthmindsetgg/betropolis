import { useEffect, useRef, useState } from 'react'
import { Avatar, CarSprite } from '../game/Avatar'
import { Player, RIVALS } from '../game/state'

export type Place = 'home' | 'clothing' | 'dealership' | 'bar' | 'centre' | 'leaderboard'
const INK = '#1D1B3A'

interface B { id: Place; label: string; x: number; y: number; w: number; h: number; wall: string; roof: string }
const BUILDINGS: B[] = [
  { id: 'home', label: 'Home', x: 150, y: 190, w: 120, h: 90, wall: '#F7E3C3', roof: '#E2483D' },
  { id: 'clothing', label: 'Threads', x: 380, y: 120, w: 130, h: 90, wall: '#FFD6E0', roof: '#B5338A' },
  { id: 'dealership', label: 'Motors', x: 600, y: 150, w: 160, h: 90, wall: '#E3EEF5', roof: '#2D6CDF' },
  { id: 'bar', label: 'The Dive', x: 230, y: 400, w: 140, h: 90, wall: '#3A2E4F', roof: '#FF9F43' },
  { id: 'centre', label: 'City Centre', x: 640, y: 360, w: 170, h: 130, wall: '#F2F2F7', roof: '#1D1B3A' },
]
const BOARD = { x: 460, y: 330 }
const SPAWN = { x: 210, y: 320 }
const doorOf = (b: B) => ({ x: b.x + b.w / 2, y: b.y + b.h + 12 })

export function City({ player, centreUnlocked, enter }: { player: Player; centreUnlocked: boolean; enter: (p: Place) => void }) {
  const [pos, setPos] = useState(SPAWN)
  const [moving, setMoving] = useState(false)
  const keys = useRef(new Set<string>())

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase()
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd'].includes(k)) {
        keys.current.add(k)
        e.preventDefault()
      }
    }
    const up = (e: KeyboardEvent) => keys.current.delete(e.key.toLowerCase())
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    let raf = 0
    const tick = () => {
      const k = keys.current
      const dx = (k.has('arrowright') || k.has('d') ? 1 : 0) - (k.has('arrowleft') || k.has('a') ? 1 : 0)
      const dy = (k.has('arrowdown') || k.has('s') ? 1 : 0) - (k.has('arrowup') || k.has('w') ? 1 : 0)
      setMoving(dx !== 0 || dy !== 0)
      if (dx || dy) {
        setPos((p) => {
          const n = { x: p.x + dx * 4, y: p.y + dy * 4 }
          // stay on the island (ellipse)
          const ex = (n.x - 500) / 400
          const ey = (n.y - 350) / 260
          return ex * ex + ey * ey <= 1 ? n : p
        })
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [])

  const near = [...BUILDINGS.map((b) => ({ id: b.id, label: b.label, ...doorOf(b) })), { id: 'leaderboard' as Place, label: 'Leaderboard', x: BOARD.x + 50, y: BOARD.y + 80 }].find(
    (d) => Math.hypot(d.x - pos.x, d.y - pos.y) < 55,
  )

  useEffect(() => {
    const onE = (e: KeyboardEvent) => {
      if ((e.key === 'e' || e.key === 'Enter') && near) enter(near.id)
    }
    window.addEventListener('keydown', onE)
    return () => window.removeEventListener('keydown', onE)
  }, [near, enter])

  return (
    <div className="city">
      <svg viewBox="0 0 1000 700" className="city-svg" role="img" aria-label="Island city map">
        <defs>
          <pattern id="waves" width="60" height="30" patternUnits="userSpaceOnUse">
            <path d="M0 15 Q15 5 30 15 T60 15" fill="none" stroke="#3FA7C4" strokeWidth={2} />
          </pattern>
        </defs>
        <rect width={1000} height={700} fill="#0F6E8C" />
        <rect width={1000} height={700} fill="url(#waves)" className="waves" />
        <ellipse cx={500} cy={355} rx={460} ry={315} fill="#F3D9A4" stroke={INK} strokeWidth={4} />
        <ellipse cx={500} cy={350} rx={410} ry={270} fill="#7CC27A" />
        {/* roads */}
        <path d="M120 330 H880 M500 110 V600 M210 300 V330 M445 230 V330 M680 260 V330 M300 500 V330 M725 500 V330" stroke="#B8B4A8" strokeWidth={26} strokeLinecap="round" fill="none" />
        <path d="M120 330 H880 M500 110 V600" stroke="#fff" strokeWidth={2} strokeDasharray="12 12" fill="none" />
        {/* palms */}
        {[[110, 250], [870, 260], [160, 520], [860, 470], [520, 620], [420, 80]].map(([x, y]) => (
          <g key={`${x}-${y}`}>
            <rect x={x - 3} y={y} width={6} height={24} fill="#8B5A33" />
            <circle cx={x} cy={y} r={16} fill="#2F8F5B" stroke={INK} strokeWidth={2.5} />
          </g>
        ))}

        {BUILDINGS.map((b) => {
          const locked = b.id === 'centre' && !centreUnlocked
          return (
            <g key={b.id} className="building" role="button" tabIndex={0} aria-label={`Enter ${b.label}`} onClick={() => enter(b.id)} onKeyDown={(e) => e.key === 'Enter' && enter(b.id)}>
              <rect x={b.x} y={b.y} width={b.w} height={b.h} fill={b.wall} stroke={INK} strokeWidth={4} />
              <rect x={b.x - 8} y={b.y - 22} width={b.w + 16} height={26} fill={b.roof} stroke={INK} strokeWidth={4} />
              <text x={b.x + b.w / 2} y={b.y - 3} textAnchor="middle" className="svg-sign light">{b.label}</text>
              <rect x={b.x + b.w / 2 - 14} y={b.y + b.h - 36} width={28} height={36} fill={INK} />
              {b.id === 'centre' && (
                <g>
                  <rect x={b.x + 20} y={b.y - 70} width={40} height={50} fill="#C9D6E8" stroke={INK} strokeWidth={4} />
                  <rect x={b.x + 100} y={b.y - 90} width={50} height={70} fill="#C9D6E8" stroke={INK} strokeWidth={4} />
                  <path d={`M${b.x - 20} ${b.y + b.h + 24} H${b.x + b.w + 20}`} stroke={locked ? '#E2483D' : '#2F8F5B'} strokeWidth={8} strokeDasharray="4 8" />
                  <text x={b.x + b.w / 2} y={b.y + b.h / 2} textAnchor="middle" className="svg-sign">{locked ? 'Top 3 only' : 'Welcome'}</text>
                </g>
              )}
            </g>
          )
        })}

        {/* your car parks outside your house */}
        {player.car && (
          <g transform="translate(40 270)">
            <CarSprite carId={player.car} width={90} />
          </g>
        )}

        {/* leaderboard billboard */}
        <g className="building" role="button" tabIndex={0} aria-label="Open leaderboard" onClick={() => enter('leaderboard')} onKeyDown={(e) => e.key === 'Enter' && enter('leaderboard')}>
          <rect x={BOARD.x + 45} y={BOARD.y + 40} width={10} height={40} fill={INK} />
          <rect x={BOARD.x} y={BOARD.y - 10} width={100} height={56} fill="#FFD166" stroke={INK} strokeWidth={4} />
          <text x={BOARD.x + 50} y={BOARD.y + 24} textAnchor="middle" className="svg-sign">Ranks</text>
        </g>

        {/* other islanders (NPC stand-ins until live multiplayer) */}
        {RIVALS.slice(0, 3).map((r, i) => (
          <g key={r.name} transform={`translate(${[560, 380, 820][i]} ${[255, 530, 300][i]})`} className="npc">
            <Avatar look={r.look} size={56} />
          </g>
        ))}

        <g transform={`translate(${pos.x - 25} ${pos.y - 70})`}>
          <Avatar look={player.look} size={72} walking={moving} />
        </g>
      </svg>

      <p className="city-hint" role="status">
        {near ? <>Press <kbd>E</kbd> to enter {near.label}</> : <>Walk with <kbd>WASD</kbd> or arrow keys · click any building to go in</>}
      </p>
    </div>
  )
}
