// The Stock Exchange, inside: a 3D trading floor (iso/exchangeFloor.ts) whose crowd follows the live
// BTC / SOL move, plus a DOM strip with the three pits. Each pit opens BetOS (the same Markets UI as the
// PC at home). If WebGL is unavailable the screen shows a flat board instead.
import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react'
import type { ChainClient } from '../chain/types'
import { listWorldMarkets } from '../chain/polymarket'
import { typing } from '../game/input'
import { change5m, currentPulse, fmtPct, fmtUsd, marketMood, type Mood, type Pulse, SYMS, watchPulse } from '../game/marketPulse'
import { type BoardRow, createFloor, type Floor, type PitId, PITS } from '../iso/exchangeFloor'
import './exchange.css'

const KEYWORDS: [PitId, RegExp][] = [
  ['crypto', /\b(btc|bitcoin|sol|solana|eth|ethereum|crypto|xrp|doge|memecoin|coinbase|binance|microstrategy|stablecoin)\b/i],
  ['macro', /\b(fed|fomc|rate|rates|cpi|inflation|recession|gdp|jobs|unemployment|treasury|tariff|s&p|dow|nasdaq|oil|gold|powell)\b/i],
  ['tech', /\b(ai|openai|gpt|nvidia|apple|tesla|google|meta|microsoft|amazon|spacex|musk|chip|launch|ipo|tiktok|anthropic|stock)\b/i],
]
const pitOf = (q: string): PitId | null => KEYWORDS.find(([, re]) => re.test(q))?.[0] ?? null

function useBoardRows(client: ChainClient) {
  const [rows, setRows] = useState<BoardRow[]>([])
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    let alive = true
    const load = async () => {
      const out: BoardRow[] = []
      try {
        const mine = await client.listMarkets()
        for (const m of mine) {
          if (m.resolved) continue
          const pit = pitOf(m.question)
          if (!pit) continue
          const total = m.yesPool + m.noPool
          out.push({ pit, q: m.question, yes: total > 0 ? m.yesPool / total : null })
        }
      } catch {
        /* no city markets */
      }
      try {
        const world = await listWorldMarkets()
        for (const m of world) {
          const pit = pitOf(m.question)
          if (pit) out.push({ pit, q: m.question, yes: m.yes })
        }
      } catch {
        /* Polymarket unreachable */
      }
      // interleave the pits so the board shows all three
      const by = PITS.map((p) => out.filter((r) => r.pit === p.id))
      const mixed: BoardRow[] = []
      for (let i = 0; mixed.length < out.length; i++) by.forEach((list) => list[i] && mixed.push(list[i]))
      if (alive) (setRows(mixed), setLoaded(true))
    }
    load()
    const id = setInterval(load, 30_000)
    return () => {
      alive = false
      clearInterval(id)
    }
  }, [client])
  return { rows, loaded }
}

function linesFor(p: Pulse, mood: Mood, rows: BoardRow[]): string[] {
  const out: string[] = []
  for (const s of SYMS) {
    const name = s.toUpperCase()
    const d5 = change5m(s)
    const d = p.day[s]
    const price = p.price[s]
    if (d5 != null && Math.abs(d5) >= 0.3) out.push(d5 > 0 ? `${name} just ripped ${fmtPct(d5)}!` : `${name} dumping ${fmtPct(d5)}, sell, sell!`)
    if (price != null) out.push(`${name} at ${fmtUsd(price)}!`)
    if (d != null) out.push(d >= 0 ? `${name} up ${fmtPct(d)} on the day` : `${name} ${fmtPct(d)} today, ouch`)
  }
  if (mood === 'up') out.push('To the moon!', 'Buy buy buy!', 'Bull market, baby!', 'Green candles everywhere!')
  if (mood === 'down') out.push('Sell, sell, sell!', 'My portfolio…', 'Who sold the top?', 'Margin call!')
  if (mood === 'flat') out.push('Quiet tape today', 'Waiting on the Fed', 'Anyone taking YES?', 'Check the board!')
  for (const r of rows.slice(0, 4)) if (r.yes != null) out.push(`${Math.round(r.yes * 100)}% on "${r.q.length > 34 ? r.q.slice(0, 33) + '…' : r.q}"`)
  return out
}

export function StockExchange({ client, paused, openMarkets, onLeave }: { client: ChainClient; paused: boolean; openMarkets: (pit?: PitId) => void; onLeave: () => void }) {
  const host = useRef<HTMLDivElement>(null)
  const floorRef = useRef<Floor | null>(null)
  const [flat, setFlat] = useState(false)
  const [pulse, setPulse] = useState<Pulse>(() => ({ ...currentPulse() }))
  const [forced, setForced] = useState<Mood | null>(null)
  const [autoMood, setAutoMood] = useState<Mood>('flat')
  const [bellAt, setBellAt] = useState(0)
  const { rows, loaded } = useBoardRows(client)
  const mood = forced ?? autoMood
  const live = useRef({ pulse, mood, rows, loaded, openMarkets, paused })
  live.current = { pulse, mood, rows, loaded, openMarkets, paused }

  // prices: shared store, polled once a minute; the mood is recomputed on every update
  useEffect(
    () =>
      watchPulse((p) => {
        setPulse({ price: { ...p.price }, day: { ...p.day }, at: p.at })
        setAutoMood(marketMood())
      }),
    [],
  )

  // the 3D floor (one renderer); flat fallback if WebGL fails
  useEffect(() => {
    let f: Floor | null = null
    try {
      f = createFloor(host.current!, (pit) => live.current.openMarkets(pit))
    } catch (e) {
      console.warn('[exchange] 3D floor failed, showing the flat board', e)
      setFlat(true)
      return
    }
    floorRef.current = f
    f.setPulse(live.current.pulse)
    f.setRows(live.current.rows, live.current.loaded)
    f.setMood(live.current.mood)
    f.setPaused(live.current.paused)
    return () => {
      f?.dispose()
      floorRef.current = null
    }
  }, [])
  useEffect(() => floorRef.current?.setPulse(pulse), [pulse])
  useEffect(() => floorRef.current?.setRows(rows, loaded), [rows, loaded])
  useEffect(() => floorRef.current?.setMood(mood), [mood])
  useEffect(() => floorRef.current?.setPaused(paused), [paused])

  // the opening bell at the top of every hour (visual)
  useEffect(() => {
    let hour = Math.floor(Date.now() / 3_600_000)
    const id = setInterval(() => {
      const h = Math.floor(Date.now() / 3_600_000)
      if (h !== hour) {
        hour = h
        floorRef.current?.bell()
        setBellAt(Date.now())
      }
    }, 1000)
    return () => clearInterval(id)
  }, [])
  const belling = Date.now() - bellAt < 5000
  useEffect(() => {
    if (!bellAt) return
    const id = setTimeout(() => setBellAt(0), 5000)
    return () => clearTimeout(id)
  }, [bellAt])

  // speech bubbles with live data
  useEffect(() => {
    const id = setInterval(() => {
      const { pulse: p, mood: m, rows: r, paused: z } = live.current
      if (z || !floorRef.current) return
      const lines = linesFor(p, m, r)
      floorRef.current.say(lines[Math.floor(Math.random() * lines.length)])
    }, 1700)
    return () => clearInterval(id)
  }, [])

  // Esc leaves (but not while BetOS or another overlay is open on top)
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !typing(e) && !live.current.paused) (e.preventDefault(), onLeave())
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onLeave])

  // dev hook: force the crowd's mood and ring the bell
  useEffect(() => {
    if (!import.meta.env.DEV) return
    const w = window as unknown as { __exchange?: unknown }
    w.__exchange = {
      mood: (m: Mood | null) => setForced(m),
      bell: () => (floorRef.current?.bell(), setBellAt(Date.now())),
      say: (t: string) => floorRef.current?.say(t),
      get floor() {
        return floorRef.current
      },
      get state() {
        return { mood: live.current.mood, pulse: live.current.pulse, rows: live.current.rows.length, flat }
      },
    }
    return () => {
      delete w.__exchange
    }
  }, [flat])

  const byPit = useMemo(() => Object.fromEntries(PITS.map((p) => [p.id, rows.filter((r) => r.pit === p.id).slice(0, 2)])) as Record<PitId, BoardRow[]>, [rows])

  return (
    <section className={`place sx sx-${mood}${belling ? ' sx-bell' : ''}`} aria-label="Stock Exchange">
      <header className="sx-head">
        <h2>🏛️ Stock Exchange</h2>
        <span className={`sx-mood ${mood}`}>{belling ? '🔔 Opening bell!' : mood === 'up' ? '📈 Bull run' : mood === 'down' ? '📉 Sell-off' : 'Market open'}</span>
        <span className="sx-grow" />
        <button className="btn" onClick={onLeave} title="Back to the city (Esc)">
          Leave
        </button>
      </header>

      {!flat ? (
        <div className="sx-stage" ref={host} />
      ) : (
        <div className="sx-flat" role="img" aria-label="Trading board">
          <h3>BETROPOLIS STOCK EXCHANGE</h3>
          <div className="sx-flat-prices">
            {SYMS.map((s) => (
              <div key={s}>
                <em>{s.toUpperCase()}</em>
                <strong>{fmtUsd(pulse.price[s])}</strong>
                <span className={(pulse.day[s] ?? 0) < 0 ? 'dn' : 'up'}>{pulse.day[s] == null ? '' : `24h ${fmtPct(pulse.day[s])}`}</span>
              </div>
            ))}
          </div>
          <ul>
            {rows.slice(0, 6).map((r, i) => (
              <li key={i}>
                <span>{r.q}</span>
                <b>{r.yes == null ? '—' : `${Math.round(r.yes * 100)}%`}</b>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="sx-pits">
        {PITS.map((p) => (
          <button key={p.id} className="sx-pit" style={{ '--pit': p.colour } as CSSProperties} onClick={() => openMarkets(p.id)}>
            <strong>{p.name} pit</strong>
            {byPit[p.id].length ? (
              byPit[p.id].map((r, i) => (
                <span key={i}>
                  {r.q.length > 48 ? r.q.slice(0, 47) + '…' : r.q} <b>{r.yes == null ? '—' : `${Math.round(r.yes * 100)}%`}</b>
                </span>
              ))
            ) : (
              <span>Open BetOS to bet on {p.name.toLowerCase()} markets</span>
            )}
            <em>Trade in this pit →</em>
          </button>
        ))}
      </div>
      <p className="meta sx-hint">Click a pit on the floor or below to open the live markets. The crowd reacts when BTC or SOL moves more than 1% in 5 minutes.</p>
    </section>
  )
}
