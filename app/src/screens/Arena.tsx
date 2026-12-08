// The Arena on the Neon Strip: in-game betting in BPOL only (never SOL), with the player-safety limits
// from docs/GAME-DESIGN.md section 6: a daily loss limit, a cooldown between bets, a reality check,
// and no way to buy BPOL from in here. Two games: a horse race and Rooster Rumble (cartoon, bloodless).
import { useEffect, useRef, useState } from 'react'
import { ARENA_CHECK_EVERY, ARENA_DAILY_LOSS, arenaLimit, Dispatch, Player } from '../game/state'
import { Shell } from './Places'

const EDGE = 0.92 // the house keeps 8%
const COOLDOWN_MS = 3000
const CHIPS = [10, 50, 100, 250, 500]
const fmt = (n: number) => Math.round(n).toLocaleString()

type Game = 'race' | 'rumble'
type Result = { text: string; win: boolean } | null

export function Arena({ player, dispatch, onLeave }: { player: Player; dispatch: Dispatch; onLeave: () => void }) {
  const [game, setGame] = useState<Game>('race')
  const [stake, setStake] = useState(50)
  const [lastAt, setLastAt] = useState(0)
  const [result, setResult] = useState<Result>(null)
  const [check, setCheck] = useState(false)
  const [busy, setBusy] = useState(false)
  const [, tick] = useState(0)
  const startedAt = useRef(Date.now())
  const limit = arenaLimit(player)
  const cooling = Date.now() - lastAt < COOLDOWN_MS
  useEffect(() => {
    if (!cooling) return
    const id = setTimeout(() => tick((t) => t + 1), COOLDOWN_MS - (Date.now() - lastAt) + 20)
    return () => clearTimeout(id)
  }, [cooling, lastAt])

  const allIn = Math.floor(player.cash)
  const amount = stake === -1 ? allIn : stake
  const blocked = limit.left <= 0 ? `Daily Arena limit reached: you can lose at most ${fmt(ARENA_DAILY_LOSS)} BPOL a day here. Come back tomorrow.` : amount > limit.left ? `Max stake right now: ${fmt(limit.left)} BPOL (daily loss limit).` : null
  const canBet = !busy && !cooling && !check && amount > 0 && !blocked

  /** Settle a bet after its animation; returns nothing, the games call it when the show is over. */
  const settle = (payout: number, text: string) => {
    dispatch({ type: 'wager', stake: amount, payout, now: Date.now() })
    setResult({ text, win: payout > 0 })
    setBusy(false)
    setLastAt(Date.now())
    if ((limit.bets + 1) % ARENA_CHECK_EVERY === 0) setCheck(true)
  }

  return (
    <Shell title="The Arena" onLeave={onLeave}>
      <div className="arena">
        <p className="meta">
          Bet the BPOL you earned from markets, shifts and trophies. BPOL only, never SOL. You can't buy BPOL in here. Today: {limit.bets} bets, net{' '}
          <strong className={limit.net >= 0 ? 'up' : 'down'}>{limit.net >= 0 ? '+' : ''}{fmt(limit.net)} BPOL</strong> · loss limit left {fmt(Math.max(0, ARENA_DAILY_LOSS + Math.min(0, limit.net)))} BPOL
        </p>
        <nav className="arena-tabs" role="tablist">
          <button role="tab" aria-selected={game === 'race'} className={game === 'race' ? 'on' : ''} disabled={busy} onClick={() => (setGame('race'), setResult(null))}>🏇 Horse race</button>
          <button role="tab" aria-selected={game === 'rumble'} className={game === 'rumble' ? 'on' : ''} disabled={busy} onClick={() => (setGame('rumble'), setResult(null))}>🐓 Rooster Rumble</button>
        </nav>

        <div className="chips arena-chips" role="radiogroup" aria-label="Stake in BPOL">
          {CHIPS.map((c) => (
            <button key={c} role="radio" aria-checked={stake === c} className={`btn small${stake === c ? ' primary' : ''}`} disabled={busy || c > player.cash} onClick={() => setStake(c)}>
              {c} BPOL
            </button>
          ))}
          <button role="radio" aria-checked={stake === -1} className={`btn small${stake === -1 ? ' primary' : ''}`} disabled={busy || allIn < 1} onClick={() => setStake(-1)} title="Bet your whole balance">
            ALL IN ({fmt(allIn)})
          </button>
        </div>
        {blocked && <p className="toast bad" role="status">{blocked}</p>}
        {cooling && !busy && <p className="meta">Cooldown… next bet in a moment.</p>}

        {game === 'race' ? (
          <HorseRace key="race" canBet={canBet} amount={amount} onStart={() => (setBusy(true), setResult(null))} onDone={settle} />
        ) : (
          <RoosterRumble key="rumble" canBet={canBet} amount={amount} onStart={() => (setBusy(true), setResult(null))} onDone={settle} />
        )}

        {result && <p className={`arena-result ${result.win ? 'win' : 'lose'}`} role="status">{result.text}</p>}
      </div>

      {check && (
        <div className="pc-overlay" role="alertdialog" aria-label="Reality check">
          <div className="pc-monitor clinic">
            <h2>⏰ Reality check</h2>
            <p>
              You've placed {limit.bets} Arena bets today ({Math.max(1, Math.round((Date.now() - startedAt.current) / 60000))} min this visit). Net today:{' '}
              <strong>{limit.net >= 0 ? '+' : ''}{fmt(limit.net)} BPOL</strong>.
            </p>
            <p>The house keeps 8% of every bet. Real calls on markets are where skill pays.</p>
            <div className="bet-row" style={{ justifyContent: 'center' }}>
              <button className="btn" onClick={() => setCheck(false)}>Keep playing</button>
              <button className="btn primary" onClick={onLeave} autoFocus>Leave the Arena</button>
            </div>
          </div>
        </div>
      )}
    </Shell>
  )
}

type GameProps = { canBet: boolean; amount: number; onStart: () => void; onDone: (payout: number, text: string) => void }

// ---------------- Horse race ----------------
const HORSES = [
  { name: 'Moon Mission', color: '#9945ff' },
  { name: 'Diamond Hooves', color: '#14f195' },
  { name: 'Rug Puller', color: '#ff4f7b' },
  { name: 'Paper Hands', color: '#f2c230' },
  { name: 'Gas Fee', color: '#3e7bfa' },
  { name: 'Wen Lambo', color: '#ff9f43' },
]
const RACE_MS = 6000

function newField() {
  const w = HORSES.map(() => 0.4 + Math.random() * 1.6)
  const sum = w.reduce((a, b) => a + b, 0)
  return w.map((x) => x / sum) // win probability per horse
}

function HorseRace({ canBet, amount, onStart, onDone }: GameProps) {
  const [probs, setProbs] = useState(newField)
  const [pick, setPick] = useState<number | null>(null)
  const [pos, setPos] = useState<number[]>(() => HORSES.map(() => 0))
  const [running, setRunning] = useState(false)
  const raf = useRef(0)
  useEffect(() => () => cancelAnimationFrame(raf.current), [])
  const odds = probs.map((p) => Math.max(1.05, (1 / p) * EDGE))

  const go = () => {
    if (pick == null || !canBet) return
    onStart()
    setRunning(true)
    // decide the winner by the real probabilities, then give each horse a finish time that matches
    let r = Math.random()
    let winner = 0
    for (let i = 0; i < probs.length; i++) if ((r -= probs[i]) <= 0) { winner = i; break }
    const finish = HORSES.map((_, i) => (i === winner ? 1 : 1.04 + Math.random() * 0.22))
    const wobble = HORSES.map(() => Math.random() * Math.PI * 2)
    const t0 = performance.now()
    const step = (now: number) => {
      const t = (now - t0) / RACE_MS
      setPos(finish.map((f, i) => Math.min(1, (t / f) * (1 + 0.05 * Math.sin(t * 9 + wobble[i])))))
      if (t < 1.3) raf.current = requestAnimationFrame(step)
      else {
        setRunning(false)
        const won = winner === pick
        const payout = won ? Math.floor(amount * odds[pick]) : 0
        onDone(payout, won ? `🏆 ${HORSES[winner].name} wins! You collect ${fmt(payout)} BPOL.` : `${HORSES[winner].name} wins. ${HORSES[pick].name} let you down: -${fmt(amount)} BPOL.`)
        setProbs(newField())
        setPick(null)
        setTimeout(() => setPos(HORSES.map(() => 0)), 1800)
      }
    }
    raf.current = requestAnimationFrame(step)
  }

  return (
    <div className="race">
      <div className="track" aria-label="Race track">
        {HORSES.map((h, i) => (
          <div key={h.name} className={`lane${pick === i ? ' mine' : ''}`}>
            <span className="lane-no">{i + 1}</span>
            <span className="horse" style={{ left: `calc(${pos[i] * 100}% * 0.86)`, filter: `drop-shadow(0 0 4px ${h.color})` }}>
              <span className={running ? 'gallop' : ''}>🏇</span>
            </span>
            <span className="finish" />
          </div>
        ))}
      </div>
      <div className="runners">
        {HORSES.map((h, i) => (
          <button key={h.name} className={`runner${pick === i ? ' on' : ''}`} disabled={running} onClick={() => setPick(i)} aria-pressed={pick === i}>
            <i style={{ background: h.color }} /> {i + 1}. {h.name} <b>{odds[i].toFixed(2)}x</b>
          </button>
        ))}
      </div>
      <button className="btn primary big" disabled={pick == null || !canBet} onClick={go}>
        {running ? 'And they’re off…' : pick == null ? 'Pick a horse' : `Bet ${fmt(amount)} BPOL on ${HORSES[pick].name}`}
      </button>
    </div>
  )
}

// ---------------- Rooster Rumble (cartoon, bloodless: first to lose all their feathers sits down) ----------------
const ROOSTERS = ['Sir Clucks', 'Bok Lee', 'Captain Comb', 'El Pollo Loco', 'Nugget Norris', 'Feather Fury']

function newBout() {
  const a = Math.floor(Math.random() * ROOSTERS.length)
  let b = Math.floor(Math.random() * (ROOSTERS.length - 1))
  if (b >= a) b++
  const p = 0.3 + Math.random() * 0.4 // chance the red corner wins
  return { names: [ROOSTERS[a], ROOSTERS[b]] as const, p: [p, 1 - p] as const }
}

function RoosterRumble({ canBet, amount, onStart, onDone }: GameProps) {
  const [bout, setBout] = useState(newBout)
  const [pick, setPick] = useState<0 | 1 | null>(null)
  const [hp, setHp] = useState([100, 100])
  const [hit, setHit] = useState<0 | 1 | null>(null)
  const [call, setCall] = useState('Pick a corner')
  const [running, setRunning] = useState(false)
  const timers = useRef<number[]>([])
  useEffect(() => () => timers.current.forEach(clearTimeout), [])
  const odds = bout.p.map((p) => Math.max(1.05, (1 / p) * EDGE))

  const go = () => {
    if (pick == null || !canBet) return
    onStart()
    setRunning(true)
    const winner: 0 | 1 = Math.random() < bout.p[0] ? 0 : 1
    const loser = (1 - winner) as 0 | 1
    // script the bout: the winner lands the last peck; a few exchanges before that
    const h = [100, 100]
    const moves: { target: 0 | 1; snap: number[] }[] = []
    while (h[loser] > 0 && moves.length < 14) {
      const target: 0 | 1 = Math.random() < 0.68 ? loser : winner
      const dmg = 14 + Math.floor(Math.random() * 16)
      if (target === winner && h[winner] - dmg <= 12) continue // the winner always ends on their feet
      h[target] = Math.max(0, h[target] - dmg)
      moves.push({ target, snap: [...h] })
    }
    const lines = ['Peck!', 'Wing slap!', 'Flying kick!', 'Feather storm!', 'Big flap!']
    let t = 600
    setCall('Ding ding! Round one!')
    for (const { target, snap } of moves) {
      timers.current.push(
        window.setTimeout(() => {
          setHp(snap)
          setHit(target)
          setCall(`${bout.names[1 - target]}: ${lines[Math.floor(Math.random() * lines.length)]}`)
        }, t),
      )
      t += 650
    }
    // make sure the loser is at zero even if the replay damage rolled low
    timers.current.push(
      window.setTimeout(() => {
        setHp(winner === 0 ? [Math.max(h[0], 12), 0] : [0, Math.max(h[1], 12)])
        setHit(null)
        setCall(`🏆 ${bout.names[winner]} wins! ${bout.names[loser]} is out of feathers and takes a seat.`)
        setRunning(false)
        const won = winner === pick
        const payout = won ? Math.floor(amount * odds[pick]) : 0
        onDone(payout, won ? `Your rooster ${bout.names[pick]} wins. You collect ${fmt(payout)} BPOL.` : `${bout.names[winner]} takes it. -${fmt(amount)} BPOL.`)
        timers.current.push(
          window.setTimeout(() => {
            setBout(newBout())
            setPick(null)
            setHp([100, 100])
            setCall('Pick a corner')
          }, 2200),
        )
      }, t + 300),
    )
  }

  return (
    <div className="rumble">
      <div className="ring" aria-label="Rooster ring">
        {[0, 1].map((i) => (
          <div key={i} className={`corner c${i}${hit === i ? ' hit' : ''}${pick === i ? ' mine' : ''}`}>
            <div className="feathers" aria-label={`${bout.names[i]} feathers ${hp[i]}`}>
              <b style={{ width: `${hp[i]}%` }} />
            </div>
            <span className="rooster" style={{ transform: i === 1 ? 'scaleX(-1)' : undefined }}>🐓</span>
            {hit === i && <span className="poof">💨</span>}
            <strong>{bout.names[i]}</strong>
          </div>
        ))}
        <p className="ref-call" aria-live="polite">{call}</p>
      </div>
      <div className="runners">
        {[0, 1].map((i) => (
          <button key={i} className={`runner${pick === i ? ' on' : ''}`} disabled={running} onClick={() => setPick(i as 0 | 1)} aria-pressed={pick === i}>
            <i style={{ background: i === 0 ? '#ff4f7b' : '#3e7bfa' }} /> {i === 0 ? 'Red' : 'Blue'} corner: {bout.names[i]} <b>{odds[i].toFixed(2)}x</b>
          </button>
        ))}
      </div>
      <button className="btn primary big" disabled={pick == null || !canBet} onClick={go}>
        {running ? 'Fight on…' : pick == null ? 'Pick a rooster' : `Bet ${fmt(amount)} BPOL on ${bout.names[pick]}`}
      </button>
    </div>
  )
}
