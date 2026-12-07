import { useState } from 'react'
import { Avatar } from '../game/Avatar'
import { ALLOWANCE, Dispatch, HATS, OUTFITS, Player, rewardFor } from '../game/state'

const INK = '#1D1B3A'

function Hotspot({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <g className="hotspot" role="button" tabIndex={0} aria-label={label} onClick={onClick} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onClick()}>
      <title>{label}</title>
      {children}
    </g>
  )
}

export function Room({ player, dispatch, openPC, goOutside }: { player: Player; dispatch: Dispatch; openPC: () => void; goOutside: () => void }) {
  const [note, setNote] = useState('Click the PC to open the markets, or the door to head into the city.')
  const [wardrobe, setWardrobe] = useState(false)
  const today = new Date().toDateString()

  const sleep = () => {
    if (player.lastAllowance === today) return setNote('You already slept today. Come back tomorrow for your next allowance.')
    const amt = rewardFor(player, ALLOWANCE)
    dispatch({ type: 'patch', patch: { lastAllowance: today, cash: player.cash + amt } })
    setNote(`You wake up rested. Daily allowance: +$${amt}.`)
  }

  return (
    <div className="room">
      <svg viewBox="0 0 800 500" className="room-svg" role="img" aria-label="Your room">
        {/* walls & floor */}
        <rect x={0} y={0} width={800} height={320} fill="#7FB7C9" />
        <rect x={0} y={320} width={800} height={180} fill="#C9935F" />
        {Array.from({ length: 9 }).map((_, i) => <line key={i} x1={0} x2={800} y1={340 + i * 20} y2={340 + i * 20} stroke="#B07D4D" strokeWidth={2} />)}
        <rect x={0} y={312} width={800} height={10} fill="#5E8FA0" />
        {/* window with ocean */}
        <rect x={330} y={60} width={160} height={120} fill="#BFE6F2" stroke={INK} strokeWidth={4} />
        <rect x={334} y={130} width={152} height={46} fill="#1C8AA6" />
        <circle cx={450} cy={100} r={16} fill="#FFD166" />
        <line x1={410} y1={60} x2={410} y2={180} stroke={INK} strokeWidth={4} />

        <Hotspot label="Bed: sleep and collect daily allowance" onClick={sleep}>
          <rect x={40} y={300} width={240} height={90} rx={10} fill="#F4F4F4" stroke={INK} strokeWidth={4} />
          <rect x={40} y={260} width={30} height={140} rx={6} fill="#8B5A33" stroke={INK} strokeWidth={4} />
          <rect x={80} y={282} width={70} height={34} rx={14} fill="#fff" stroke={INK} strokeWidth={4} />
          <rect x={150} y={300} width={130} height={90} rx={8} fill="#FF6B57" stroke={INK} strokeWidth={4} />
        </Hotspot>

        <Hotspot label="PC: open prediction markets" onClick={openPC}>
          <rect x={540} y={250} width={200} height={20} fill="#8B5A33" stroke={INK} strokeWidth={4} />
          <rect x={555} y={270} width={14} height={90} fill="#8B5A33" stroke={INK} strokeWidth={4} />
          <rect x={711} y={270} width={14} height={90} fill="#8B5A33" stroke={INK} strokeWidth={4} />
          <rect x={575} y={160} width={130} height={86} rx={6} fill={INK} />
          <rect x={583} y={168} width={114} height={66} rx={3} fill="#1E3A5F" className="pc-glow" />
          <polyline points="590,220 610,210 625,215 645,190 665,198 690,178" fill="none" stroke="#5CE1A0" strokeWidth={4} />
          <rect x={630} y={246} width={20} height={6} fill={INK} />
        </Hotspot>

        <Hotspot label="Wardrobe: change outfit" onClick={() => setWardrobe((w) => !w)}>
          <rect x={300} y={200} width={90} height={140} rx={6} fill="#A9744A" stroke={INK} strokeWidth={4} />
          <line x1={345} y1={204} x2={345} y2={336} stroke={INK} strokeWidth={3} />
          <circle cx={337} cy={270} r={4} fill={INK} />
          <circle cx={353} cy={270} r={4} fill={INK} />
        </Hotspot>

        <Hotspot label="Door: go outside to the city" onClick={goOutside}>
          <rect x={150} y={110} width={100} height={170} fill="#5B3A22" stroke={INK} strokeWidth={4} />
          <circle cx={232} cy={200} r={6} fill="#F2C230" stroke={INK} strokeWidth={2} />
          <text x={200} y={100} textAnchor="middle" className="svg-sign">EXIT</text>
        </Hotspot>
      </svg>

      <div className="room-avatar">
        <Avatar look={player.look} size={200} />
      </div>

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

      <p className="room-note" role="status">{note}</p>
    </div>
  )
}
