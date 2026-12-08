import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import type { ChainClient, Market } from '../chain/types'
import { payoutFor } from '../chain/types'
import { usd, usePrices } from '../chain/prices'
import { listWorldMarkets, WorldMarket } from '../chain/polymarket'
import type { InjectedWallet } from '../chain/wallet'
import { Dispatch, Player, rewardFor } from '../game/state'

import { takeBounty } from '../game/bpol'
import { money, Msg, Odds, pct, timeLeft, Toast } from './marketBits'

const SolanaTab = lazy(() => import('./SolanaMarkets'))

type Tab = 'solana' | 'world' | 'city'
export function Markets({
  client,
  player,
  dispatch,
  wallet,
  onConnect,
  onClose,
}: {
  client: ChainClient
  player: Player
  dispatch: Dispatch
  wallet: InjectedWallet | null
  onConnect: () => void
  onClose: () => void
}) {
  const prices = usePrices()
  const [tab, setTab] = useState<Tab>('solana')
  const [seed, setSeed] = useState<WorldMarket | null>(null)

  return (
    <div className="pc-overlay" role="dialog" aria-label="Prediction markets">
      <div className="pc-monitor">
        <header className="pc-bar">
          <strong>BetOS · Markets</strong>
          <span>BTC {usd(prices.btc)}</span>
          <span>SOL {usd(prices.sol)}</span>
          <span>ETH {usd(prices.eth)}</span>
          <span className="grow" />
          <button className="btn small" onClick={onClose}>Log off</button>
        </header>
        <nav className="pc-tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'solana'} className={tab === 'solana' ? 'on' : ''} onClick={() => setTab('solana')}>
            Solana markets <em>live · pm-AMM</em>
          </button>
          <button role="tab" aria-selected={tab === 'world'} className={tab === 'world' ? 'on' : ''} onClick={() => setTab('world')}>
            World odds <em>Polymarket</em>
          </button>
          <button role="tab" aria-selected={tab === 'city'} className={tab === 'city' ? 'on' : ''} onClick={() => setTab('city')}>
            City markets <em>{client.mode === 'devnet' ? 'devnet' : 'practice'}</em>
          </button>
        </nav>

        {tab === 'solana' && (
          <Suspense fallback={<p className="meta">Loading Solana markets…</p>}>
            <SolanaTab player={player} dispatch={dispatch} wallet={wallet} onConnect={onConnect} />
          </Suspense>
        )}
        {tab === 'world' && (
          <WorldTab
            onSeed={(m) => {
              setSeed(m)
              setTab('city')
            }}
          />
        )}
        {tab === 'city' && <CityTab client={client} player={player} dispatch={dispatch} seed={seed} onConnect={onConnect} />}
      </div>
    </div>
  )
}

// ---------------- World: Polymarket odds (read-only) ----------------

function WorldTab({ onSeed }: { onSeed: (m: WorldMarket) => void }) {
  const [rows, setRows] = useState<WorldMarket[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    listWorldMarkets()
      .then(setRows)
      .catch((e) => {
        setErr((e as Error).message)
        setRows([])
      })
  }, [])
  return (
    <section>
      <p className="meta">What the world is betting on right now, live from Polymarket (read-only). Turn any question into a city market and bet on it against other players.</p>
      {err && <p className="toast bad">{err}</p>}
      <div className="market-list">
        {rows == null && <p className="meta">Loading world odds…</p>}
        {rows?.map((m) => (
          <article key={m.id} className="market">
            <h3>{m.question}</h3>
            <Odds yes={m.yes} />
            <p className="meta">
              {pct(m.yes)} chance · ${money(m.volume24h)} traded today{m.endTs > 0 && <> · {timeLeft(m.endTs)}</>} ·{' '}
              <a href={m.url} target="_blank" rel="noreferrer">Polymarket</a>
            </p>
            <div className="bet-row">
              <button className="btn small" onClick={() => onSeed(m)}>Open a city market on this</button>
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}

// ---------------- City: our own program on devnet with a wallet, practice mode (play money) without ----------------

function CityTab({ client, player, dispatch, seed, onConnect }: { client: ChainClient; player: Player; dispatch: Dispatch; seed: WorldMarket | null; onConnect: () => void }) {
  const [markets, setMarkets] = useState<Market[]>([])
  const [bal, setBal] = useState(0)
  const [msg, setMsg] = useState<Msg>(null)
  const [busy, setBusy] = useState(false)
  const [amount, setAmount] = useState<Record<string, string>>({})
  const [q, setQ] = useState(seed?.question.slice(0, 120) ?? '')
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
    // devnet indexes new accounts a few seconds late, so keep the list fresh
    const t = setInterval(refresh, 15_000)
    return () => clearInterval(t)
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
      dispatch({ type: 'call' })
      return `Bet placed: ${sol} SOL on ${side ? 'Yes' : 'No'}.`
    })

  const claim = (m: Market) =>
    run(async () => {
      const staked = m.myYes + m.myNo
      const won = (m.outcome ? m.myYes : m.myNo) > 0
      const pay = await client.claim(m)
      // a market you resolved yourself pays out but never counts as a win or a loss
      // (otherwise create, bet, resolve, claim farms streaks, win rate and achievements)
      if (!m.isAuthority) dispatch({ type: 'betResult', won })
      const profit = pay - staked > 1e-9 ? pay - staked : 0 // float dust from the pool math is not a profit
      // no bounty on markets you resolved yourself
      const bounty = profit > 0 && !m.isAuthority ? takeBounty() : 0
      if (bounty) {
        const cash = rewardFor(player, bounty)
        dispatch({ type: 'cash', delta: cash })
        return `Claimed ${pay.toFixed(3)} SOL. Winner's bounty: +${cash} BPOL.`
      }
      if (profit > 0) return `Claimed ${pay.toFixed(3)} SOL.`
      return pay > 0 ? `Refunded ${pay.toFixed(3)} SOL.` : 'Position closed. Better luck next market.'
    })

  return (
    <section>
      <p className="meta">
        Player-made markets, pooled (winners split the pot).{' '}
        {client.mode === 'devnet' ? 'On Solana devnet.' : <>Practice mode with play money. <button className="linkish" onClick={onConnect}>Connect a wallet</button> (Phantom or Solflare on devnet) to bet for real on Solana devnet.</>}{' '}
        Balance <strong>{bal.toFixed(3)} SOL</strong>
        {client.mode !== 'devnet' && <span className="practice-badge">Practice</span>}
      </p>
      <Toast msg={msg} />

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
    </section>
  )
}
