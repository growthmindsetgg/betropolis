import { useCallback, useEffect, useState } from 'react'
import type { ChainClient, Market } from '../chain/types'
import { payoutFor } from '../chain/types'
import { usd, usePrices } from '../chain/prices'
import { Dispatch, Player, rewardFor } from '../game/state'

const CASH_PER_SOL_PROFIT = 500

function timeLeft(ts: number) {
  const s = ts - Date.now() / 1000
  if (s <= 0) return 'Closed'
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  return d > 0 ? `${d}d ${h}h left` : `${h}h left`
}

export function Markets({ client, player, dispatch, onClose }: { client: ChainClient; player: Player; dispatch: Dispatch; onClose: () => void }) {
  const prices = usePrices()
  const [markets, setMarkets] = useState<Market[]>([])
  const [bal, setBal] = useState(0)
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [amount, setAmount] = useState<Record<string, string>>({})
  const [q, setQ] = useState('')
  const [days, setDays] = useState('3')
  const analyst = player.trait === 'analyst'

  const refresh = useCallback(async () => {
    try {
      setMarkets(await client.listMarkets())
      setBal(await client.balance())
    } catch (e) {
      setMsg({ text: (e as Error).message, bad: true })
    }
  }, [client])
  useEffect(() => {
    refresh()
  }, [refresh])

  const run = async (fn: () => Promise<string>) => {
    setBusy(true)
    setMsg(null)
    try {
      setMsg({ text: await fn() })
      await refresh()
    } catch (e) {
      setMsg({ text: (e as Error).message, bad: true })
    } finally {
      setBusy(false)
    }
  }

  const bet = (m: Market, side: boolean) =>
    run(async () => {
      const sol = parseFloat(amount[m.id] || '0.1')
      await client.placeBet(m, side, sol)
      return `Bet placed: ${sol} SOL on ${side ? 'Yes' : 'No'}.`
    })

  const claim = (m: Market) =>
    run(async () => {
      const staked = m.myYes + m.myNo
      const won = (m.outcome ? m.myYes : m.myNo) > 0
      const pay = await client.claim(m)
      dispatch({ type: 'betResult', won })
      const profit = pay - staked
      if (profit > 0) {
        const cash = rewardFor(player, profit * CASH_PER_SOL_PROFIT)
        dispatch({ type: 'cash', delta: cash })
        return `Claimed ${pay.toFixed(3)} SOL and earned $${cash.toLocaleString()} city cash.`
      }
      return pay > 0 ? `Refunded ${pay.toFixed(3)} SOL.` : 'Position closed. Better luck next market.'
    })

  return (
    <div className="pc-overlay" role="dialog" aria-label="Prediction markets">
      <div className="pc-monitor">
        <header className="pc-bar">
          <strong>BetOS · Markets</strong>
          <span className={`mode ${client.mode}`}>{client.mode === 'devnet' ? 'Solana devnet' : 'Simulation'}</span>
          <span>BTC {usd(prices.btc)}</span>
          <span>SOL {usd(prices.sol)}</span>
          <span>ETH {usd(prices.eth)}</span>
          <span className="grow" />
          <span>{bal.toFixed(3)} SOL</span>
          <button className="btn small" onClick={onClose}>Log off</button>
        </header>

        {msg && <p className={msg.bad ? 'toast bad' : 'toast'} role="status">{msg.text}</p>}

        <div className="market-list">
          {markets.map((m) => {
            const total = m.yesPool + m.noPool
            const yesPct = total ? Math.round((m.yesPool / total) * 100) : 50
            const closed = m.resolved || Date.now() / 1000 >= m.closeTs
            const hasPos = m.myYes + m.myNo > 0
            const pay = payoutFor(m)
            return (
              <article key={m.id} className="market">
                <h3>{m.question}</h3>
                <div className="odds" aria-label={`${yesPct}% Yes`}>
                  <div className="yes" style={{ width: `${yesPct}%` }}>Yes {yesPct}%</div>
                  <div className="no">No {100 - yesPct}%</div>
                </div>
                <p className="meta">
                  {m.resolved ? `Resolved ${m.outcome ? 'Yes' : 'No'}` : timeLeft(m.closeTs)} · {total.toFixed(2)} SOL pooled
                  {analyst && total > 0 && (
                    <> · Yes pays {(total / Math.max(m.yesPool, 1e-9)).toFixed(2)}x · No pays {(total / Math.max(m.noPool, 1e-9)).toFixed(2)}x</>
                  )}
                </p>
                {hasPos && <p className="meta mine">Your stake: {m.myYes.toFixed(2)} Yes · {m.myNo.toFixed(2)} No</p>}

                {!closed && (
                  <div className="bet-row">
                    <input type="number" min="0.01" step="any" aria-label="Stake in SOL" value={amount[m.id] ?? '0.1'} onChange={(e) => setAmount({ ...amount, [m.id]: e.target.value })} />
                    <span>SOL</span>
                    <button className="btn yes" disabled={busy} onClick={() => bet(m, true)}>Bet Yes</button>
                    <button className="btn no" disabled={busy} onClick={() => bet(m, false)}>Bet No</button>
                  </div>
                )}
                <div className="bet-row">
                  {m.isAuthority && !m.resolved && (
                    <>
                      <span className="meta">Resolve as</span>
                      <button className="btn small" disabled={busy} onClick={() => run(async () => (await client.resolveMarket(m, true), 'Market resolved Yes.'))}>Yes</button>
                      <button className="btn small" disabled={busy} onClick={() => run(async () => (await client.resolveMarket(m, false), 'Market resolved No.'))}>No</button>
                    </>
                  )}
                  {m.resolved && hasPos && !m.claimed && (
                    <button className="btn primary" disabled={busy} onClick={() => claim(m)}>{pay > 0 ? `Claim ${pay.toFixed(3)} SOL` : 'Close position'}</button>
                  )}
                  {m.claimed && <span className="meta">Claimed</span>}
                </div>
              </article>
            )
          })}
        </div>

        <form
          className="create-market"
          onSubmit={(e) => {
            e.preventDefault()
            run(async () => {
              await client.createMarket(q, Math.floor(Date.now() / 1000) + parseFloat(days) * 86400)
              setQ('')
              return 'Market created.'
            })
          }}
        >
          <input value={q} maxLength={120} onChange={(e) => setQ(e.target.value)} placeholder="Will BTC close above $110k next Friday?" aria-label="Market question" />
          <select value={days} onChange={(e) => setDays(e.target.value)} aria-label="Closes in">
            <option value="0.01">Closes in 15 min</option>
            <option value="1">Closes in 1 day</option>
            <option value="3">Closes in 3 days</option>
            <option value="7">Closes in 7 days</option>
          </select>
          <button className="btn" disabled={busy || !q.trim()}>Create market</button>
        </form>
      </div>
    </div>
  )
}
