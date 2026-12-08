import { useCallback, useEffect, useRef, useState } from 'react'
import { Dispatch, FOODS, FoodId, Player, shiftStatus, withDefaults } from '../game/state'
import { Shell } from './Places'

// ---------------- Wagie Burger: the daily shift (check-in) and a fast-food counter ----------------

const STATIONS: { id: FoodId; key: string }[] = [
  { id: 'burger', key: '1' },
  { id: 'fries', key: '2' },
  { id: 'shake', key: '3' },
  { id: 'nuggets', key: '4' },
]
const SHIFT_SECONDS = 40
const MAX_TIPS = 80
const CUSTOMERS = ['Ser Pump', 'Anon', 'Dev Dave', 'Bagholder Bob', 'Mia Moon', 'Larry Long', 'Shorty', 'Whale Wen', 'NGMI Ned', 'Ape Annie', 'Fud Fiona', 'Gm Greg']
const BOSS_LINES = {
  daily: ['Clock in, wagie. Markets are closed in here.', 'Hat on, hands washed, no charts on the grill.', 'You again? Good. Fries don\'t flip themselves.'],
  extra: ['Rekt again? There\'s always a spot on the grill.', 'Welcome back to the grill. We never left.'],
}

type Order = { who: string; items: Partial<Record<FoodId, number>>; patience: number; left: number }
type Result = { served: number; missed: number; tips: number; perfect: boolean }

function newOrder(served: number): Order {
  const n = 1 + Math.min(2, Math.floor(Math.random() * (1 + served / 3)))
  const pool = [...STATIONS].sort(() => Math.random() - 0.5).slice(0, n)
  const items: Order['items'] = {}
  for (const s of pool) items[s.id] = served > 4 && Math.random() < 0.35 ? 2 : 1
  const patience = Math.max(4.5, 9 - served * 0.35)
  return { who: CUSTOMERS[Math.floor(Math.random() * CUSTOMERS.length)], items, patience, left: patience }
}
const same = (a: Partial<Record<FoodId, number>>, b: Partial<Record<FoodId, number>>) =>
  STATIONS.every((s) => (a[s.id] ?? 0) === (b[s.id] ?? 0))

export function WagieBurger({ player: raw, dispatch, onLeave }: { player: Player; dispatch: Dispatch; onLeave: () => void }) {
  const player = withDefaults(raw)
  const st = shiftStatus(player)
  const [mode, setMode] = useState<'counter' | 'shift' | 'done'>('counter')
  const [result, setResult] = useState<{ r: Result; pay: number; bonus: number; extra: boolean; streak: number } | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const line = useRef(BOSS_LINES[st.kind === 'extra' ? 'extra' : 'daily'][Math.floor(Math.random() * 3) % (st.kind === 'extra' ? 2 : 3)])

  const finish = useCallback(
    (r: Result) => {
      const s = shiftStatus(player)
      const extra = s.kind === 'extra'
      const base = s.kind === 'daily' ? s.pay : s.kind === 'extra' ? s.pay : 0
      const bonus = s.kind === 'daily' ? s.bonus : 0
      const pay = base + r.tips + (r.perfect ? Math.round(base * 0.25) : 0) + bonus
      dispatch({ type: 'shift', extra, pay, now: Date.now() })
      setResult({ r, pay, bonus, extra, streak: s.kind === 'daily' ? s.streak : player.shift!.streak })
      setMode('done')
    },
    [player, dispatch],
  )

  const buy = (id: FoodId) => {
    const f = FOODS[id]
    if (player.cash < f.price) return setMsg(`${f.name} is ${f.price} BPOL. Maybe take a shift first.`)
    dispatch({ type: 'buyFood', id, price: f.price })
    setMsg(`${f.icon} ${f.name} is in your bag. Open it with I and eat when you're hungry.`)
  }

  return (
    <Shell title="Wagie Burger" onLeave={mode === 'shift' ? () => {} : onLeave} room="burger">
      {mode === 'shift' ? (
        <ShiftGame onDone={finish} />
      ) : (
        <div className="wagie">
          <section className="wagie-job panel">
            <div className="boss">
              <span className="boss-face" aria-hidden>🧢</span>
              <div>
                <strong>Chad, shift manager</strong>
                <p>"{line.current}"</p>
              </div>
            </div>
            {mode === 'done' && result ? (
              <div className="shift-result">
                <h3>{result.r.perfect ? 'Perfect shift!' : 'Shift done'}</h3>
                <p>
                  Served <b>{result.r.served}</b> orders · missed <b>{result.r.missed}</b> · tips <b>{result.r.tips} BPOL</b>
                </p>
                {result.bonus > 0 && <p className="bag-good">Day {result.streak} streak bonus: +{result.bonus.toLocaleString()} BPOL</p>}
                <p className="pay">+{result.pay.toLocaleString()} BPOL</p>
                <p className="meta">Staff meal: a free Wagie Burger is in your bag.{!result.extra && ` Streak: ${result.streak} day${result.streak === 1 ? '' : 's'}.`}</p>
              </div>
            ) : st.kind === 'daily' ? (
              <>
                <h3>Today's shift pays {st.pay} BPOL</h3>
                <p className="meta">
                  {st.streak > 1 ? `Day ${st.streak} in a row: pay goes up 25 a day, up to 300.` : 'Work every day: pay goes up 25 a day, up to 300.'}
                  {st.freeze && ' You missed a day, so this week\'s free streak freeze saved your streak.'}
                  {st.lost && ' You missed too many days, so your streak starts again.'}
                  {st.bonus > 0 && ` Today is a streak milestone: +${st.bonus.toLocaleString()} BPOL bonus.`}
                </p>
                <p className="meta">Serve orders for {SHIFT_SECONDS} seconds. Fast and right earns tips; no mistakes is a Perfect shift (+25%).</p>
                <button className="btn primary big" onClick={() => setMode('shift')}>Clock in</button>
              </>
            ) : st.kind === 'extra' ? (
              <>
                <h3>Extra shift: {st.pay} BPOL</h3>
                <p className="meta">You're under 100 BPOL. Nobody in Betropolis is ever fully out: grab an extra shift and get back in the game.</p>
                <button className="btn primary big" onClick={() => setMode('shift')}>Back to the grill</button>
              </>
            ) : st.kind === 'done' ? (
              <>
                <h3>You already worked today</h3>
                <p className="meta">Next shift in {Math.floor(st.nextInMs / 3_600_000)} h {Math.floor((st.nextInMs % 3_600_000) / 60_000)} m. Keep the streak alive.</p>
              </>
            ) : (
              <p className="meta">Your clock looks off. Come back later.</p>
            )}
          </section>

          <section className="wagie-menu panel">
            <h3>Menu</h3>
            {msg && <p className="toast" role="status">{msg}</p>}
            <div className="slots">
              {STATIONS.map(({ id }) => {
                const f = FOODS[id]
                return (
                  <button key={id} className="slot" onClick={() => buy(id)}>
                    <span className="slot-icon">{f.icon}</span>
                    <strong>{f.name}</strong>
                    <span className="meta">{f.blurb}</span>
                    <span className="price">{f.price} BPOL · +{f.hunger}</span>
                  </button>
                )
              })}
            </div>
          </section>
        </div>
      )}
    </Shell>
  )
}

function ShiftGame({ onDone }: { onDone: (r: Result) => void }) {
  const [time, setTime] = useState(SHIFT_SECONDS)
  const [order, setOrder] = useState<Order>(() => newOrder(0))
  const [tray, setTray] = useState<Partial<Record<FoodId, number>>>({})
  const [served, setServed] = useState(0)
  const [missed, setMissed] = useState(0)
  const [tips, setTips] = useState(0)
  const [flash, setFlash] = useState<{ text: string; good: boolean; k: number } | null>(null)
  const state = useRef({ served, missed, tips, done: false })
  state.current = { ...state.current, served, missed, tips }

  const next = (good: boolean, text: string) => {
    setFlash({ text, good, k: Math.random() })
    setTray({})
    setOrder(newOrder(state.current.served + (good ? 1 : 0)))
  }

  // clock and customer patience
  useEffect(() => {
    const id = setInterval(() => {
      setTime((t) => Math.max(0, t - 0.1))
      setOrder((o) => ({ ...o, left: o.left - 0.1 }))
    }, 100)
    return () => clearInterval(id)
  }, [])
  useEffect(() => {
    if (order.left <= 0) {
      setMissed((m) => m + 1)
      next(false, `${order.who} walked out`)
    }
  }, [order.left <= 0]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (time > 0 || state.current.done) return
    state.current.done = true
    const { served: s, missed: m, tips: t } = state.current
    onDone({ served: s, missed: m, tips: t, perfect: m === 0 && s >= 6 })
  }, [time, onDone])

  const add = (id: FoodId) => setTray((t) => ({ ...t, [id]: Math.min(3, (t[id] ?? 0) + 1) }))
  const serve = () => {
    if (!Object.values(tray).some(Boolean)) return
    if (same(tray, order.items)) {
      // tips: 2 to 6 per order depending on speed, capped so the shift can't outgrow the wage
      const tip = 2 + Math.round((order.left / order.patience) * 4)
      setServed((s) => s + 1)
      setTips((t) => Math.min(MAX_TIPS, t + tip))
      next(true, `Order up! +${tip} tip`)
    } else {
      setMissed((m) => m + 1)
      next(false, 'Wrong order. Customer is seething.')
    }
  }
  const serveRef = useRef(serve)
  serveRef.current = serve
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const s = STATIONS.find((x) => x.key === e.key)
      if (s) add(s.id)
      if (e.code === 'Space' || e.key === 'Enter') (e.preventDefault(), serveRef.current())
      if (e.key === 'Backspace' || e.key.toLowerCase() === 'x') setTray({})
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])

  const pct = Math.max(0, order.left / order.patience)
  return (
    <div className="shift-game">
      <header className="shift-hud">
        <span>⏱ <b>{Math.ceil(time)}</b>s</span>
        <span>Served <b>{served}</b></span>
        <span>Missed <b>{missed}</b></span>
        <span>Tips <b>{tips}</b> BPOL</span>
      </header>
      <div className="ticket" key={order.who + order.patience + served + missed}>
        <span className="ticket-who">{order.who} wants</span>
        <div className="ticket-items">
          {STATIONS.filter((s) => order.items[s.id]).map((s) => (
            <span key={s.id} className={(tray[s.id] ?? 0) === order.items[s.id] ? 'ok' : ''}>
              {FOODS[s.id].icon} x{order.items[s.id]}
            </span>
          ))}
        </div>
        <i className="patience"><b style={{ width: `${pct * 100}%` }} className={pct < 0.3 ? 'low' : ''} /></i>
      </div>
      {flash && <p key={flash.k} className={`shift-flash ${flash.good ? 'good' : 'bad'}`}>{flash.text}</p>}
      <div className="tray" aria-label="Your tray">
        {Object.values(tray).some(Boolean) ? (
          STATIONS.filter((s) => tray[s.id]).map((s) => <span key={s.id}>{FOODS[s.id].icon} x{tray[s.id]}</span>)
        ) : (
          <span className="meta">Tray is empty</span>
        )}
      </div>
      <div className="stations">
        {STATIONS.map((s) => (
          <button key={s.id} className="station" onClick={() => add(s.id)}>
            <span>{FOODS[s.id].icon}</span>
            <strong>{FOODS[s.id].name}</strong>
            <kbd>{s.key}</kbd>
          </button>
        ))}
      </div>
      <div className="shift-actions">
        <button className="btn" onClick={() => setTray({})}>Bin it <kbd>X</kbd></button>
        <button className="btn primary big" onClick={serve}>Serve <kbd>Space</kbd></button>
      </div>
    </div>
  )
}

// ---------------- Corner Mart: groceries, cheaper than eating out if you cook ----------------

export function CornerMart({ player: raw, dispatch, onLeave }: { player: Player; dispatch: Dispatch; onLeave: () => void }) {
  const player = withDefaults(raw)
  const [msg, setMsg] = useState<string | null>(null)
  const items = (Object.keys(FOODS) as FoodId[]).filter((id) => FOODS[id].where === 'mart')
  const buy = (id: FoodId, qty: number) => {
    const f = FOODS[id]
    const price = f.price * qty
    if (player.cash < price) return setMsg(`That's ${price} BPOL. You have ${player.cash.toLocaleString()}.`)
    dispatch({ type: 'buyFood', id, qty, price })
    setMsg(`${f.icon} ${qty} x ${f.name} in your bag. Cook at home for a proper meal.`)
  }
  const box = () => {
    const kit: [FoodId, number][] = [['rice', 1], ['carrot', 1], ['greens', 2], ['eggs', 2], ['tomato', 1], ['noodles', 1]]
    const price = 70
    if (player.cash < price) return setMsg(`The veg box is ${price} BPOL.`)
    kit.forEach(([id, qty], i) => dispatch({ type: 'buyFood', id, qty, price: i === 0 ? price : 0 }))
    setMsg('Veg box packed: enough for three home-cooked meals.')
  }
  return (
    <Shell title="Corner Mart" onLeave={onLeave} room="mart">
      <p className="meta">Groceries are cheap, but you have to cook them at home (open your bag with <kbd>I</kbd>). Three recipes: stir-fry, omelette, loaded ramen.</p>
      {msg && <p className="toast" role="status">{msg}</p>}
      <div className="slots">
        <button className="slot featured" onClick={box}>
          <span className="slot-icon">🧺</span>
          <strong>Veg box</strong>
          <span className="meta">Everything for 3 meals, 25% off</span>
          <span className="price">70 BPOL</span>
        </button>
        {items.map((id) => {
          const f = FOODS[id]
          return (
            <div key={id} className="slot">
              <span className="slot-icon">{f.icon}</span>
              <strong>{f.name}</strong>
              <span className="meta">{f.blurb}</span>
              <span className="buy-row">
                <button className="btn small primary" onClick={() => buy(id, 1)}>{f.price}</button>
                <button className="btn small" onClick={() => buy(id, 3)}>x3 · {f.price * 3}</button>
              </span>
            </div>
          )
        })}
      </div>
    </Shell>
  )
}
