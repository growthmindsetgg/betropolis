// Live BTC / SOL / ETH prices shared by the Stock Exchange (the LED ticker outside and the trading floor).
// Same CoinGecko endpoint as chain/prices.ts, but a module-level store (no React) with a short history,
// so the crowd can react to the move over the last 5 minutes. Fails silently: values stay null.
export type Sym = 'btc' | 'sol' | 'eth'
export const SYMS: Sym[] = ['btc', 'sol', 'eth']
export interface Pulse {
  price: Record<Sym, number | null>
  day: Record<Sym, number | null> // 24 h change, percent
  at: number // ms of the last good fetch (0 = never)
}
export type Mood = 'up' | 'down' | 'flat'

const URL = 'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,solana,ethereum&vs_currencies=usd&include_24hr_change=true'
const IDS: Record<Sym, string> = { btc: 'bitcoin', sol: 'solana', eth: 'ethereum' }
const POLL = 60_000
const WINDOW = 5 * 60_000

const pulse: Pulse = { price: { btc: null, sol: null, eth: null }, day: { btc: null, sol: null, eth: null }, at: 0 }
const history: { t: number; p: Record<Sym, number | null> }[] = []
const subs = new Set<(p: Pulse) => void>()
let timer: ReturnType<typeof setInterval> | null = null
let users = 0

async function load() {
  try {
    const j = await (await fetch(URL)).json()
    for (const s of SYMS) {
      const v = j?.[IDS[s]]
      if (typeof v?.usd === 'number') pulse.price[s] = v.usd
      if (typeof v?.usd_24h_change === 'number') pulse.day[s] = v.usd_24h_change
    }
    pulse.at = Date.now()
    history.push({ t: pulse.at, p: { ...pulse.price } })
    while (history.length && history[0].t < pulse.at - WINDOW * 3) history.shift()
    subs.forEach((f) => f(pulse))
  } catch {
    /* offline or rate limited: keep the last values */
  }
}

/** Subscribe to price updates (starts polling with the first subscriber). Returns the unsubscribe. */
export function watchPulse(f: (p: Pulse) => void): () => void {
  subs.add(f)
  if (users++ === 0) {
    load()
    timer = setInterval(load, POLL)
  } else if (pulse.at) f(pulse)
  return () => {
    subs.delete(f)
    if (--users === 0 && timer) (clearInterval(timer), (timer = null))
  }
}

export const currentPulse = () => pulse

/** Percent move over (about) the last 5 minutes, from the oldest sample inside the window; null without data. */
export function change5m(s: Sym): number | null {
  const now = pulse.price[s]
  if (now == null || !history.length) return null
  const from = history.find((h) => h.t >= Date.now() - WINDOW - POLL / 2 && h.p[s] != null)
  const old = from?.p[s]
  if (old == null || old === 0) return null
  return ((now - old) / old) * 100
}

/** The floor's mood: BTC or SOL up more than 1% in 5 minutes, down more than 1%, or flat. */
export function marketMood(): Mood {
  const moves = (['btc', 'sol'] as Sym[]).map(change5m).filter((v): v is number => v != null)
  if (moves.some((m) => m > 1)) return 'up'
  if (moves.some((m) => m < -1)) return 'down'
  return 'flat'
}

export const fmtUsd = (n: number | null) => (n == null ? '—' : '$' + n.toLocaleString('en-US', { maximumFractionDigits: n < 10 ? 2 : n < 1000 ? 1 : 0 }))
export const fmtPct = (n: number | null) => (n == null ? '' : `${n >= 0 ? '+' : ''}${n.toFixed(Math.abs(n) < 10 ? 2 : 1)}%`)
