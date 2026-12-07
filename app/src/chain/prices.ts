import { useEffect, useState } from 'react'

export interface Prices { btc: number | null; sol: number | null; eth: number | null }

// Live spot prices for market context. Falls back silently if the API is unreachable.
export function usePrices() {
  const [p, setP] = useState<Prices>({ btc: null, sol: null, eth: null })
  useEffect(() => {
    let alive = true
    const load = () =>
      fetch('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,solana,ethereum&vs_currencies=usd')
        .then((r) => r.json())
        .then((j) => alive && setP({ btc: j.bitcoin?.usd ?? null, sol: j.solana?.usd ?? null, eth: j.ethereum?.usd ?? null }))
        .catch(() => {})
    load()
    const t = setInterval(load, 60_000)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [])
  return p
}

export const usd = (n: number | null) => (n == null ? '—' : '$' + n.toLocaleString(undefined, { maximumFractionDigits: n < 10 ? 2 : 0 }))
