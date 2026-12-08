// The Arena on the Neon Strip: live in-game betting in BPOL only (never SOL). A horse race every 10 minutes
// and a Rooster Rumble bout in between, each live for 2 minutes, the same show for every player (see
// game/arena.ts). Your stake is taken when you bet and paid out when the event ends, even if you leave.
// Player safety (docs/GAME-DESIGN.md section 6): daily loss limit, cooldown, reality check, no buying BPOL here.
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { ALL_IN_MIN, ArenaGame, boutFor, HORSES, LIVE, PERIOD, liveEvent, nextEvent, parseEvent, pickName, raceFor, racePositions, resultFor } from '../game/arena'
import { ARENA_CHECK_EVERY, ARENA_DAILY_LOSS, arenaLimit, Dispatch, Player } from '../game/state'
import { Shell } from './Places'

const ArenaStage = lazy(() => import('./ArenaStage').then((m) => ({ default: m.ArenaStage })))

const COOLDOWN_MS = 3000
const CHIPS = [10, 50, 100, 250, 500]
const fmt = (n: number) => Math.round(n).toLocaleString()
const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function Arena({ player, dispatch, onLeave }: { player: Player; dispatch: Dispatch; onLeave: () => void }) {
  const [game, setGame] = useState<ArenaGame>('race')
  const [stake, setStake] = useState(50)
  const [pick, setPick] = useState<number | null>(null)
  const [lastAt, setLastAt] = useState(0)
  const [check, setCheck] = useState(false)
  const [now, setNow] = useState(Date.now())
  const enteredAt = useRef(Date.now())
  useEffect(() => {
    let raf = 0
    let last = 0
    const loop = (t: number) => {
      if (t - last > 66) (last = t), setNow(Date.now()) // ~15 fps is plenty for the show and the clocks
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [])

  const live = liveEvent(game, now)
  const next = nextEvent(game, now)
  useEffect(() => setPick(null), [next.id])
  const limit = arenaLimit(player, now)
  const myNext = player.arenaBets?.find((b) => b.id === next.id)
  const myLive = live && player.arenaBets?.find((b) => b.id === live.id)
  const allIn = Math.floor(player.cash)
  const amount = stake === -1 ? allIn : stake
  const cooling = now - lastAt < COOLDOWN_MS
  const blocked =
    limit.left <= 0 ? `Daily Arena limit reached: you can lose at most ${fmt(ARENA_DAILY_LOSS)} BPOL a day here. Come back tomorrow.` : amount > limit.left ? `Max stake right now: ${fmt(limit.left)} BPOL (daily loss limit).` : null
  const odds = game === 'race' ? raceFor(next.id).odds : boutFor(next.id).odds
  const names = game === 'race' ? HORSES.map((h) => h.name) : boutFor(next.id).names
  const canBet = pick != null && !myNext && !cooling && !check && amount > 0 && !blocked

  const bet = () => {
    if (!canBet || pick == null) return
    dispatch({ type: 'arenaBet', id: next.id, start: next.start, pick, stake: amount, now: Date.now() })
    setLastAt(Date.now())
    if ((limit.bets + 1) % ARENA_CHECK_EVERY === 0) setCheck(true)
  }

  return (
    <Shell title="The Arena" onLeave={onLeave}>
      <div className="arena">
        <p className="meta">
          Live shows all day: a horse race every 10 minutes and a Rooster Rumble in between, each live for 2 minutes. BPOL only, never SOL, and you can't buy BPOL in here.
          Today: {limit.bets} bets, net <strong className={limit.net >= 0 ? 'up' : 'down'}>{limit.net >= 0 ? '+' : ''}{fmt(limit.net)} BPOL</strong> · loss limit left {fmt(Math.max(0, ARENA_DAILY_LOSS + Math.min(0, limit.net)))} BPOL
        </p>
        <nav className="arena-tabs" role="tablist">
          {(['race', 'rumble'] as const).map((g) => {
            const l = liveEvent(g, now)
            return (
              <button key={g} role="tab" aria-selected={game === g} className={game === g ? 'on' : ''} onClick={() => setGame(g)}>
                {g === 'race' ? '🏇 Horse race' : '🐓 Rooster Rumble'} <em>{l ? <span className="live-dot">LIVE</span> : `in ${clock(nextEvent(g, now).start - now)}`}</em>
              </button>
            )
          })}
        </nav>

        <div className="stage-arena">
          {live ? (
            <>
              <div className="stage-head">
                <span className="live-dot">LIVE</span> {game === 'race' ? 'The 6 furlong Neon Cup' : `${boutFor(live.id).names[0]} vs ${boutFor(live.id).names[1]}`}
                <span className="grow" /> {clock(live.start + LIVE - now)} left
              </div>
              <Suspense fallback={<div className="arena-3d loading">Loading the live feed…</div>}>
                <ArenaStage game={game} id={live.id} start={live.start} mine={myLive?.pick} />
              </Suspense>
              {game === 'race' ? <RaceShow id={live.id} t={(now - live.start) / LIVE} mine={myLive?.pick} /> : <RumbleShow id={live.id} t={(now - live.start) / LIVE} mine={myLive?.pick} />}
              {myLive && <p className="meta mine">Your bet: {fmt(myLive.stake)} BPOL on {pickName(live.id, myLive.pick)}. Paid when the show ends.</p>}
            </>
          ) : (
            <LastResult game={game} now={now} />
          )}
        </div>

        <section className="bet-card">
          <h3>
            Next {game === 'race' ? 'race' : 'bout'} starts in <b>{clock(next.start - now)}</b>
          </h3>
          {myNext ? (
            <p className="arena-result win">You're in: {fmt(myNext.stake)} BPOL on {names[myNext.pick]} at {odds[myNext.pick].toFixed(2)}x. Come back when it goes live.</p>
          ) : (
            <>
              <div className="runners">
                {names.map((n, i) => (
                  <button key={n} className={`runner${pick === i ? ' on' : ''}`} onClick={() => setPick(i)} aria-pressed={pick === i}>
                    <i style={{ background: game === 'race' ? HORSES[i].color : i === 0 ? '#ff4f7b' : '#3e7bfa' }} /> {game === 'race' ? `${i + 1}. ` : i === 0 ? 'Red: ' : 'Blue: '}
                    {n} <b>{odds[i].toFixed(2)}x</b>
                  </button>
                ))}
              </div>
              <div className="chips arena-chips" role="radiogroup" aria-label="Stake in BPOL">
                {CHIPS.map((c) => (
                  <button key={c} role="radio" aria-checked={stake === c} className={`btn small${stake === c ? ' primary' : ''}`} disabled={c > player.cash} onClick={() => setStake(c)}>
                    {c} BPOL
                  </button>
                ))}
                <button role="radio" aria-checked={stake === -1} className={`btn small${stake === -1 ? ' primary' : ''}`} disabled={allIn < 1} onClick={() => setStake(-1)} title={`Bet your whole balance (All In counts from ${ALL_IN_MIN} BPOL)`}>
                  ALL IN ({fmt(allIn)})
                </button>
              </div>
              {blocked && <p className="toast bad" role="status">{blocked}</p>}
              <button className="btn primary big" disabled={!canBet} onClick={bet}>
                {pick == null ? `Pick a ${game === 'race' ? 'horse' : 'rooster'}` : cooling ? 'Cooldown…' : `Bet ${fmt(amount)} BPOL on ${names[pick]} · pays ${fmt(Math.floor(amount * odds[pick]))}`}
              </button>
            </>
          )}
        </section>
      </div>

      {check && (
        <div className="pc-overlay" role="alertdialog" aria-label="Reality check">
          <div className="pc-monitor clinic">
            <h2>⏰ Reality check</h2>
            <p>
              You've placed {limit.bets} Arena bets today ({Math.max(1, Math.round((Date.now() - enteredAt.current) / 60000))} min this visit). Net today:{' '}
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

function LastResult({ game, now }: { game: ArenaGame; now: number }) {
  const prev = parseEvent(`${game}:${nextEvent(game, now).start - PERIOD}`) // the one that just ended
  const r = resultFor(prev.id)
  return (
    <div className="stage-idle">
      <span className="podium">🏆</span>
      <p>
        Last {game === 'race' ? 'race' : 'bout'}: <strong>{pickName(prev.id, r.winner)}</strong> won at {r.odds[r.winner].toFixed(2)}x.
      </p>
      <p className="meta">The track is being raked. Place your bet for the next one below.</p>
    </div>
  )
}

function RaceShow({ id, t, mine }: { id: string; t: number; mine?: number }) {
  const race = raceFor(id)
  const pos = racePositions(race, t)
  const order = pos.map((p, i) => [p, i] as const).sort((a, b) => b[0] - a[0])
  const done = t >= 0.85
  const lead = order[0][1]
  return (
    <div className="race">
      <div className="track" aria-label="Race track">
        {HORSES.map((h, i) => (
          <div key={h.name} className={`lane${mine === i ? ' mine' : ''}`}>
            <span className="lane-no">{i + 1}</span>
            <span className="horse" style={{ left: `calc(${pos[i] * 100}% * 0.86)`, filter: `drop-shadow(0 0 4px ${h.color})` }}>
              <span className={done ? '' : 'gallop'}>🏇</span>
            </span>
            <span className="finish" />
          </div>
        ))}
      </div>
      <p className="ref-call-line" aria-live="polite">
        {done ? `🏆 ${HORSES[race.winner].name} wins the Neon Cup!` : t < 0.04 ? 'And they are off!' : `${HORSES[lead].name} leads, ${HORSES[order[1][1]].name} on the rail…`}
      </p>
    </div>
  )
}

function RumbleShow({ id, t, mine }: { id: string; t: number; mine?: number }) {
  const bout = boutFor(id)
  const past = bout.moves.filter((m) => m.at <= t)
  const lastMove = past[past.length - 1]
  const hp = lastMove ? lastMove.hp : [100, 100]
  const fresh = lastMove && t - lastMove.at < 0.02
  const done = t >= 0.92
  return (
    <div className="ring" aria-label="Rooster ring">
      {[0, 1].map((i) => (
        <div key={i} className={`corner c${i}${fresh && lastMove.target === i ? ' hit' : ''}${mine === i ? ' mine' : ''}${done && bout.winner !== i ? ' out' : ''}`}>
          <div className="feathers" aria-label={`${bout.names[i]} feathers ${hp[i]}`}>
            <b style={{ width: `${hp[i]}%` }} />
          </div>
          <span className="rooster" style={{ transform: i === 1 ? 'scaleX(-1)' : undefined }}>🐓</span>
          {fresh && lastMove.target === i && <span className="poof">💨</span>}
          <strong>{bout.names[i]}</strong>
        </div>
      ))}
      <p className="ref-call" aria-live="polite">
        {done ? `🏆 ${bout.names[bout.winner]} wins! ${bout.names[1 - bout.winner]} is out of feathers and takes a seat.` : lastMove ? `${bout.names[1 - lastMove.target]}: ${lastMove.line}` : 'Ding ding! Round one!'}
      </p>
    </div>
  )
}
