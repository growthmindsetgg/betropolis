// Read-only real-world odds from Polymarket's public Gamma API (no key). Used to show what the
// world is betting on and to seed city markets with real questions. No trading happens here.
export interface WorldMarket {
  id: string
  question: string
  yes: number // 0..1
  volume24h: number
  endTs: number
  url: string
}

const API = 'https://gamma-api.polymarket.com/markets?active=true&closed=false&order=volume24hr&ascending=false&limit=30'

function parse(s: unknown): unknown[] {
  if (Array.isArray(s)) return s
  try {
    return JSON.parse(String(s))
  } catch {
    return []
  }
}

export async function listWorldMarkets(): Promise<WorldMarket[]> {
  const r = await fetch(API)
  if (!r.ok) throw new Error(`Polymarket feed unavailable (${r.status}).`)
  const rows = (await r.json()) as any[]
  const out: WorldMarket[] = []
  for (const m of rows) {
    const outcomes = parse(m.outcomes).map(String)
    const prices = parse(m.outcomePrices).map(Number)
    const yi = outcomes.findIndex((o) => o.toLowerCase() === 'yes')
    if (yi < 0 || !Number.isFinite(prices[yi])) continue
    const endTs = m.endDate ? Math.floor(Date.parse(m.endDate) / 1000) : 0
    out.push({
      id: String(m.id),
      question: String(m.question),
      yes: prices[yi],
      volume24h: Number(m.volume24hr ?? 0),
      endTs,
      url: m.events?.[0]?.slug ? `https://polymarket.com/event/${m.events[0].slug}` : 'https://polymarket.com',
    })
  }
  return out.slice(0, 15)
}
