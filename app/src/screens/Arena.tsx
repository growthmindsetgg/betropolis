// The Arena on the Neon Strip, as a place you walk into: a balcony above an oval track and a sand ring where
// the live shows happen in front of you, a horse race every 10 minutes and a Rooster Rumble in between, each
// live for 2 minutes and the same for every player (see game/arena.ts). Bets go through Lucky's window, in
// BPOL only (never SOL). Your stake is taken when you bet and paid out when the event ends, even if you leave.
// Player safety (docs/GAME-DESIGN.md section 6): daily loss limit, cooldown, reality check, no buying BPOL here.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ALL_IN_MIN, ArenaGame, boutFor, HORSES, LIVE, nextEvent, OVAL, OVAL_LAP, parseEvent, pickName, programme, Programme, RACE_DIST, RACE_RUN, raceDistances, raceFor, resultFor, venueNow,
} from '../game/arena'
import { ARENA_CHECK_EVERY, ARENA_DAILY_LOSS, arenaLimit, ArenaBet, Dispatch, Player } from '../game/state'
import type { StageView } from './ArenaStage'
import './arena.css'

const ArenaStage = lazy(() => import('./ArenaStage').then((m) => ({ default: m.ArenaStage })))

const COOLDOWN_MS = 3000
const CHIPS = [10, 50, 100, 250, 500]
const LENGTH = 2.4 // metres in a horse's length
const PHOTO = 1.8 // closer than this at the post goes to the photo
const fmt = (n: number) => Math.round(n).toLocaleString()
const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
const ord = (n: number) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`
const hhmm = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const margin = (m: number) => (m < 0.6 ? 'a nose' : m < 1.2 ? 'a head' : m < LENGTH ? 'a neck' : `${(m / LENGTH).toFixed(1)} lengths`)

/** Order of the field and the gaps at a moment of a live race. */
function raceState(id: string, t: number) {
  const r = raceFor(id)
  const d = raceDistances(r, t)
  const order = d.map((x, i) => [x, i] as const).sort((a, b) => b[0] - a[0]).map(([, i]) => i)
  const atPost = raceDistances(r, RACE_RUN)
  const second = [...atPost.keys()].filter((i) => i !== r.winner).sort((a, b) => atPost[b] - atPost[a])[0]
  const finishGap = atPost[r.winner] - atPost[second]
  return { r, d, order, finishGap, lap: Math.min(OVAL.laps, Math.floor(d[order[0]] / OVAL_LAP) + 1) }
}
const decided = (game: ArenaGame, t: number) => (game === 'race' ? t >= RACE_RUN : t >= 0.92)

/** The race caller and the ring announcer: one line for this moment of the programme. */
function callFor(p: Programme, mine?: number): string {
  const e = p.event
  if (p.phase === 'pre') {
    const beat = Math.floor(p.toStart / 7000) % 3
    if (e.game === 'race') {
      const r = raceFor(e.id)
      const fav = r.odds.indexOf(Math.min(...r.odds))
      if (p.toStart < 45_000) return 'The runners are walking into the gate…'
      return [`The field parades for the ${hhmm(e.start)} Neon Cup.`, `${HORSES[fav].name} is the favourite at ${r.odds[fav].toFixed(2)}x.`, 'Bets close at the off. Lucky is at the window.'][beat]
    }
    const b = boutFor(e.id)
    if (p.toStart < 12_000) return `${b.names[0]} and ${b.names[1]} square up in the ring…`
    return [`${b.names[0]} (red) and ${b.names[1]} (blue) warm up in the sand.`, `Rooster Rumble at ${hhmm(e.start)}: ${b.names[0]} ${b.odds[0].toFixed(2)}x, ${b.names[1]} ${b.odds[1].toFixed(2)}x.`, 'Bets close at the bell. Lucky is at the window.'][beat]
  }
  if (e.game === 'race') {
    const { r, d, order, finishGap, lap } = raceState(e.id, p.t)
    const n = (i: number) => HORSES[i].name
    if (p.t < 0.035) return "And they're off! The Neon Cup is under way!"
    if (p.t >= RACE_RUN) {
      const photo = finishGap < PHOTO
      if (photo && (p.t - RACE_RUN) * (LIVE / 1000) < 3.5) return "They hit the line together! It's a photo finish…"
      return photo ? `The photo says ${n(r.winner)} by ${margin(finishGap)}!` : `${n(r.winner)} wins the Neon Cup by ${margin(finishGap)}!`
    }
    const [a, b] = order
    const gap = (d[a] - d[b]) / LENGTH
    if (d[a] > RACE_DIST - 140) return `Into the home straight! ${n(a)} from ${n(b)}, the crowd is on its feet!`
    const beat = Math.floor((p.t * LIVE) / 6500) % 4
    if (beat === 0) return `Lap ${lap} of ${OVAL.laps}: ${n(a)} leads ${gap < 1 ? "by a head" : `by ${Math.round(gap)} length${Math.round(gap) === 1 ? "" : "s"}`} from ${n(b)}.`
    if (beat === 1) return gap < 1 ? `${n(b)} is right on ${n(a)}'s shoulder!` : `${n(a)} is pulling clear!`
    if (beat === 2 && mine != null) return `Your horse ${n(mine)} is running ${ord(order.indexOf(mine) + 1)}.`
    return `${n(order[2])} sits third, ${n(order[5])} has work to do at the back.`
  }
  const bout = boutFor(e.id)
  if (p.t >= 0.92) return `Knockout! ${bout.names[bout.winner]} wins, ${bout.names[1 - bout.winner]} is out of feathers.`
  const past = bout.moves.filter((m) => m.at <= p.t)
  const last = past[past.length - 1]
  return last ? `${bout.names[1 - last.target]}: ${last.line}` : 'Ding ding! Round one!'
}

/** Where a bet stands right now, for the bet slip. */
function slip(b: ArenaBet, now: number): { text: string; tone: 'open' | 'live' | 'won' | 'lost' } {
  const e = parseEvent(b.id)
  const name = pickName(b.id, b.pick)
  const res = resultFor(b.id)
  const odds = res.odds[b.pick]
  if (now < e.start) return { text: `${name} · ${fmt(b.stake)} @ ${odds.toFixed(2)}x · off in ${clock(e.start - now)}`, tone: 'open' }
  const t = (now - e.start) / LIVE
  if (!decided(e.game, t)) {
    if (e.game === 'race') return { text: `${name} is running ${ord(raceState(b.id, t).order.indexOf(b.pick) + 1)}`, tone: 'live' }
    const past = boutFor(b.id).moves.filter((m) => m.at <= t)
    const hp = past.length ? past[past.length - 1].hp[b.pick] : 100
    return { text: `${name}: ${hp} feathers left`, tone: 'live' }
  }
  return b.pick === res.winner ? { text: `${name} won! ${fmt(Math.floor(b.stake * odds))} BPOL, paid at the bell`, tone: 'won' } : { text: `${name} lost · ${fmt(b.stake)} BPOL`, tone: 'lost' }
}

interface Paid { id: string; name: string; stake: number; payout: number; at: number }

export function Arena({ player, dispatch, onLeave }: { player: Player; dispatch: Dispatch; onLeave: () => void }) {
  const [now, setNow] = useState(venueNow())
  useEffect(() => {
    const id = setInterval(() => setNow(venueNow()), 125) // the HUD at 8 fps; the 3D show runs on its own loop
    return () => clearInterval(id)
  }, [])
  const prog = programme(now)
  const e = prog.event
  const live = prog.phase === 'live'
  const [view, setView] = useState<StageView>('show')
  const panel = view === 'window'

  // ---------- getting around: rail, Lucky's window (right), the door (left); leave by the door, the button or Esc ----------
  const viewNow = useRef(view)
  viewNow.current = view
  const toDoor = useCallback(() => {
    if (viewNow.current === 'door') onLeave() // clicking the door once you've walked to it
    else setView('door')
  }, [onLeave])
  const openWindow = useCallback(() => setView('window'), [])
  useEffect(() => {
    const key = (ev: KeyboardEvent) => {
      if ((ev.target as HTMLElement)?.tagName === 'INPUT') return
      const k = ev.key
      if (k === 'Escape') {
        if (viewNow.current === 'window') setView('show')
        else onLeave()
      } else if (k === 'b' || k === 'B') setView((v) => (v === 'window' ? 'show' : 'window'))
      else if (k === 'ArrowRight' || k === 'd' || k === 'D') setView((v) => (v === 'door' ? 'show' : 'window'))
      else if (k === 'ArrowLeft' || k === 'a' || k === 'A') setView((v) => (v === 'window' ? 'show' : 'door'))
      else if (k === 'Enter' && viewNow.current === 'door') onLeave()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onLeave])

  // ---------- your bets: the slip, and the payout when App settles one ----------
  const bets = player.arenaBets ?? []
  const stageBets = useMemo(() => bets.map((b) => ({ id: b.id, pick: b.pick })), [bets])
  const seen = useRef(new Map<string, ArenaBet>())
  const [paid, setPaid] = useState<Paid[]>([])
  useEffect(() => {
    const cur = player.arenaBets ?? []
    for (const b of cur) seen.current.set(b.id, b)
    const gone: Paid[] = []
    for (const [id, b] of seen.current) {
      if (cur.some((c) => c.id === id)) continue
      seen.current.delete(id)
      const r = resultFor(id)
      gone.push({ id, name: pickName(id, b.pick), stake: b.stake, payout: b.pick === r.winner ? Math.floor(b.stake * r.odds[b.pick]) : 0, at: Date.now() })
    }
    if (gone.length) setPaid((p) => [...p, ...gone].slice(-3))
  }, [player.arenaBets])
  const recentPaid = paid.filter((p) => Date.now() - p.at < 9000)

  // ---------- commentary ticker ----------
  const myLivePick = bets.find((b) => b.id === e.id)?.pick
  const line = callFor(prog, live ? myLivePick : undefined)
  const [ticker, setTicker] = useState<{ id: number; text: string }[]>([])
  const lineNo = useRef(0)
  useEffect(() => setTicker((t) => (t[t.length - 1]?.text === line ? t : [...t, { id: ++lineNo.current, text: line }].slice(-4))), [line])

  // ---------- Lucky's window (the bet itself: rules exactly as before) ----------
  const [game, setGame] = useState<ArenaGame>(() => (nextEvent('race').start < nextEvent('rumble').start ? 'race' : 'rumble'))
  const [stake, setStake] = useState(50)
  const [pick, setPick] = useState<number | null>(null)
  const [lastAt, setLastAt] = useState(0)
  const [check, setCheck] = useState(false)
  const enteredAt = useRef(Date.now())
  const next = nextEvent(game, now)
  useEffect(() => setPick(null), [next.id])
  const realNow = Date.now()
  const limit = arenaLimit(player, realNow)
  const myNext = bets.find((b) => b.id === next.id)
  const allIn = Math.floor(player.cash)
  const amount = stake === -1 ? allIn : stake
  const cooling = realNow - lastAt < COOLDOWN_MS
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
  const fav = odds.indexOf(Math.min(...odds))
  const luckySays = myNext
    ? `You're on ${names[myNext.pick]}. Good luck, friend. Watch it from the rail.`
    : limit.left <= 0
      ? "That's your limit for today. The window's closed for you till tomorrow."
      : game === 'race'
        ? `Neon Cup at ${hhmm(next.start)}. ${names[fav]} is the favourite. Who's your horse?`
        : `Rumble at ${hhmm(next.start)}: ${names[0]} in red, ${names[1]} in blue. Pick a bird.`

  // ---------- banner: photo finish, winner, knockout ----------
  let banner: { title: string; sub: string; tone: string } | null = null
  if (live && decided(e.game, prog.t)) {
    const res = resultFor(e.id)
    const name = pickName(e.id, res.winner)
    const mineWon = myLivePick == null ? '' : myLivePick === res.winner ? ' · YOU WIN!' : ''
    if (e.game === 'race') {
      const { finishGap } = raceState(e.id, prog.t)
      const after = (prog.t - RACE_RUN) * (LIVE / 1000)
      banner = finishGap < PHOTO && after < 3.5 ? { title: 'PHOTO FINISH', sub: 'The judges are looking at the picture…', tone: 'photo' } : { title: `${name.toUpperCase()} WINS`, sub: `#${res.winner + 1} by ${margin(finishGap)} · paid ${res.odds[res.winner].toFixed(2)}x${mineWon}`, tone: 'win' }
    } else banner = { title: 'KNOCKOUT!', sub: `${name} wins · paid ${res.odds[res.winner].toFixed(2)}x${mineWon}`, tone: 'win' }
  }

  return (
    <div className="arena-venue" role="dialog" aria-label="The Arena">
      <Suspense fallback={<div className="av-veil">Finding your seat…</div>}>
        <ArenaStage view={view} bets={stageBets} onWindow={openWindow} onDoor={toDoor} />
      </Suspense>

      {/* top: where you are, today's play, and the way out */}
      <header className="av-top">
        <div className="av-title">
          <h2>The Arena</h2>
          <p>
            Neon Strip · BPOL only · today {limit.bets} bets, net <b className={limit.net >= 0 ? 'up' : 'down'}>{limit.net >= 0 ? '+' : ''}{fmt(limit.net)}</b> · loss limit left {fmt(Math.max(0, ARENA_DAILY_LOSS + Math.min(0, limit.net)))}
          </p>
        </div>
        <div className="av-now" aria-live="off">
          {live ? (
            <>
              <span className="av-live">LIVE</span>
              <strong>{e.game === 'race' ? `Neon Cup · lap ${raceState(e.id, prog.t).lap} of ${OVAL.laps}` : `${boutFor(e.id).names[0]} vs ${boutFor(e.id).names[1]}`}</strong>
              <em>{clock(e.start + LIVE - now)}</em>
            </>
          ) : (
            <>
              <span className="av-next">NEXT</span>
              <strong>{e.game === 'race' ? 'Horse race · Neon Cup' : 'Rooster Rumble'}</strong>
              <em className="av-count">{clock(prog.toStart)}</em>
            </>
          )}
        </div>
        <div className="av-actions">
          <button className="btn primary" onClick={() => setView(panel ? 'show' : 'window')}>
            {panel ? 'Back to the rail' : "Lucky's window"} <kbd>B</kbd>
          </button>
          <button className="btn" onClick={onLeave} autoFocus>
            Leave <kbd>Esc</kbd>
          </button>
        </div>
      </header>

      {/* left: the field (live positions or the next card) */}
      {!panel && (
        <aside className="av-board" aria-label={live ? 'Positions' : 'Next up'}>
          {live && e.game === 'race' ? <Positions id={e.id} t={prog.t} mine={myLivePick} /> : live ? <Feathers id={e.id} t={prog.t} mine={myLivePick} /> : <Card p={prog} />}
        </aside>
      )}

      {banner && !panel && (
        <div className={`av-banner ${banner.tone}`} role="status">
          <strong>{banner.title}</strong>
          <span>{banner.sub}</span>
        </div>
      )}

      {/* right: your bet slip and payouts */}
      {(bets.length > 0 || recentPaid.length > 0) && !panel && (
        <aside className="av-slip" aria-label="Your bets">
          <h3>Your bets</h3>
          {bets.map((b) => {
            const s = slip(b, now)
            return (
              <p key={b.id} className={`av-bet ${s.tone}`}>
                <i>{s.tone === 'open' ? 'OPEN' : s.tone === 'live' ? 'LIVE' : s.tone === 'won' ? 'WON' : 'LOST'}</i> {s.text}
              </p>
            )
          })}
          {recentPaid.map((p) => (
            <p key={p.id} className={`av-paid ${p.payout > 0 ? 'won' : 'lost'}`}>
              {p.payout > 0 ? `Lucky pays out +${fmt(p.payout)} BPOL on ${p.name}!` : `No luck: ${p.name} lost your ${fmt(p.stake)} BPOL.`}
            </p>
          ))}
        </aside>
      )}

      {/* bottom: the caller */}
      {!panel && (
        <footer className="av-ticker" aria-live="polite">
          {ticker.map((l, i) => (
            <span key={l.id} className={i === ticker.length - 1 ? 'now' : ''}>
              {l.text}
            </span>
          ))}
          <small className="av-hint">
            {view === 'door' ? 'The door back to the city: click it or press Enter to leave · → back to the rail' : "← A the door · D → Lucky's window (B)"}
          </small>
        </footer>
      )}

      {/* Lucky's window */}
      {panel && (
        <section className="av-window" aria-label="Lucky's betting window">
          <div className="av-lucky">
            <b>Lucky</b>
            <p>“{luckySays}”</p>
          </div>
          <nav className="arena-tabs" role="tablist">
            {(['race', 'rumble'] as const).map((g) => (
              <button key={g} role="tab" aria-selected={game === g} className={game === g ? 'on' : ''} onClick={() => setGame(g)}>
                {g === 'race' ? '🏇 Horse race' : '🐓 Rooster Rumble'} <em>off in {clock(nextEvent(g, now).start - now)}</em>
              </button>
            ))}
          </nav>
          <h3>
            {game === 'race' ? `Neon Cup, ${hhmm(next.start)}` : `Rumble, ${hhmm(next.start)}`} · closes in <b>{clock(next.start - now)}</b>
          </h3>
          {myNext ? (
            <p className="arena-result win">
              You're in: {fmt(myNext.stake)} BPOL on {names[myNext.pick]} at {odds[myNext.pick].toFixed(2)}x. One bet per event; watch it from the rail.
            </p>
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
          <p className="av-small">The house keeps 8%. Payouts land when the event ends, even if you've left. You can't buy BPOL in here.</p>
        </section>
      )}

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
    </div>
  )
}

function Positions({ id, t, mine }: { id: string; t: number; mine?: number }) {
  const { d, order, r } = raceState(id, t)
  const done = t >= RACE_RUN
  return (
    <>
      <h3>{done ? 'Result' : 'Positions'}</h3>
      <ol className="av-pos">
        {order.map((i, n) => (
          <li key={i} className={mine === i ? 'mine' : ''} style={{ transform: `translateY(${n * 100}%)` }}>
            <b>{n + 1}</b>
            <i style={{ background: HORSES[i].color }}>{i + 1}</i>
            <span>{HORSES[i].name}</span>
            <em>{n === 0 ? (done ? `${r.odds[i].toFixed(2)}x` : 'leads') : `+${((d[order[0]] - d[i]) / LENGTH).toFixed(1)}L`}</em>
          </li>
        ))}
      </ol>
    </>
  )
}

function Feathers({ id, t, mine }: { id: string; t: number; mine?: number }) {
  const bout = boutFor(id)
  const past = bout.moves.filter((m) => m.at <= t)
  const last = past[past.length - 1]
  const hp = last ? last.hp : [100, 100]
  const fresh = last && t - last.at < 0.015
  return (
    <>
      <h3>Feathers</h3>
      {[0, 1].map((i) => (
        <div key={i} className={`av-hp c${i}${mine === i ? ' mine' : ''}${fresh && last.target === i ? ' hit' : ''}`}>
          <span>
            {i === 0 ? 'Red' : 'Blue'} · {bout.names[i]} <em>{bout.odds[i].toFixed(2)}x</em>
          </span>
          <div>
            <b style={{ width: `${hp[i]}%` }} />
          </div>
        </div>
      ))}
    </>
  )
}

function Card({ p }: { p: Programme }) {
  const e = p.event
  if (e.game === 'race') {
    const r = raceFor(e.id)
    return (
      <>
        <h3>Neon Cup · {hhmm(e.start)}</h3>
        <ol className="av-card">
          {HORSES.map((h, i) => (
            <li key={h.name}>
              <i style={{ background: h.color }}>{i + 1}</i>
              <span>{h.name}</span>
              <em>{r.odds[i].toFixed(2)}x</em>
            </li>
          ))}
        </ol>
      </>
    )
  }
  const b = boutFor(e.id)
  return (
    <>
      <h3>Rooster Rumble · {hhmm(e.start)}</h3>
      <ol className="av-card">
        {[0, 1].map((i) => (
          <li key={i}>
            <i style={{ background: i ? '#3e7bfa' : '#ff4f7b' }}>{i ? 'B' : 'R'}</i>
            <span>{b.names[i]}</span>
            <em>{b.odds[i].toFixed(2)}x</em>
          </li>
        ))}
      </ol>
    </>
  )
}
