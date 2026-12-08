import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import type { ChainClient, Market } from '../chain/types'
import { payoutFor } from '../chain/types'
import { usd, usePrices } from '../chain/prices'
import { listWorldMarkets, WorldMarket } from '../chain/polymarket'
import type { InjectedWallet } from '../chain/wallet'
import { Dispatch, isFoggy, maxStake, Player, rewardFor } from '../game/state'
import { typing } from '../game/input'
import { Deck, OddsBar, Ticket } from './betos'

import { takeBounty } from '../game/bpol'
import { money, Msg, pct, timeLeft, Toast } from './marketBits'

const SolanaTab = lazy(() => import('./SolanaMarkets'))

type Channel = 'solana' | 'world' | 'city' | 'mine'
const CHANNELS: [Channel, string, string][] = [
  ['solana', 'Solana', 'live pm-AMM'],
  ['world', 'World', 'Polymarket'],
  ['city', 'City', ''],
  ['mine', 'My bets', 'claim here'],
]

/** BetOS 95: the PC as a pixel retro OS. One market card at a time, across four channels. */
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
  const [ch, setCh] = useState<Channel>('solana')
  const [mine, setMine] = useState<'city' | 'solana'>('city')
  const [seed, setSeed] = useState<WorldMarket | null>(null)
  const fog = isFoggy(player)
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !typing(e)) (e.preventDefault(), onClose())
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])

  return (
    <div className="pc-overlay" role="dialog" aria-label="BetOS 95 prediction markets">
      <div className="pc-monitor betos">
        <header className="title95">
          <strong>BetOS 95</strong>
          <span>BTC {usd(prices.btc)}</span>
          <span>SOL {usd(prices.sol)}</span>
          <span>ETH {usd(prices.eth)}</span>
          <span className="grow" />
          <span className="cash95">{Math.round(player.cash).toLocaleString()} BPOL</span>
          <button className="b95 x" onClick={onClose} aria-label="Log off (Esc)" title="Log off (Esc)">✕</button>
        </header>
        {fog && <p className="fog95">BRAIN FOG: you are starving. Crowd odds show as static and your max stake is halved. Eat something.</p>}
        <nav className="tabs95" role="tablist">
          {CHANNELS.map(([id, name, sub]) => (
            <button key={id} role="tab" aria-selected={ch === id} className={ch === id ? 'on' : ''} onClick={() => setCh(id)}>
              {name} <em>{id === 'city' ? (client.mode === 'devnet' ? 'devnet' : 'practice') : sub}</em>
            </button>
          ))}
        </nav>

        <div className="screen95">
          {ch === 'solana' && (
            <Suspense fallback={<p className="meta">Loading live markets…</p>}>
              <SolanaTab player={player} dispatch={dispatch} wallet={wallet} onConnect={onConnect} />
            </Suspense>
          )}
          {ch === 'world' && (
            <WorldTab
              fog={fog}
              onSeed={(m) => {
                setSeed(m)
                setCh('city')
              }}
            />
          )}
          {ch === 'city' && <CityTab client={client} player={player} dispatch={dispatch} seed={seed} onConnect={onConnect} />}
          {ch === 'mine' && (
            <>
              <div className="sub95" role="tablist" aria-label="Which markets">
                <button role="tab" aria-selected={mine === 'city'} className={`b95${mine === 'city' ? ' on' : ''}`} onClick={() => setMine('city')}>City bets</button>
                <button role="tab" aria-selected={mine === 'solana'} className={`b95${mine === 'solana' ? ' on' : ''}`} onClick={() => setMine('solana')}>Solana bets</button>
              </div>
              {mine === 'city' ? (
                <CityTab client={client} player={player} dispatch={dispatch} seed={null} onConnect={onConnect} mine />
              ) : (
                <Suspense fallback={<p className="meta">Loading your positions…</p>}>
                  <SolanaTab player={player} dispatch={dispatch} wallet={wallet} onConnect={onConnect} mine />
                </Suspense>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

// ---------------- World: Polymarket odds (read-only) ----------------

function WorldTab({ onSeed, fog }: { onSeed: (m: WorldMarket) => void; fog: boolean }) {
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
      <p className="meta">What the world is betting on right now, live from Polymarket (read only). Turn any question into a city market and bet on it against other players.</p>
      {err && <p className="toast bad">{err}</p>}
      {rows == null ? (
        <p className="meta">Loading world odds…</p>
      ) : (
        <Deck
          items={rows}
          keyOf={(m) => m.id}
          empty={<p className="meta">No world markets right now.</p>}
          render={(m) => (
            <article className="card95">
              <h3>{m.question}</h3>
              <OddsBar yes={m.yes} fog={fog} />
              <p className="meta">
                {fog ? '??' : pct(m.yes)} chance · ${money(m.volume24h)} traded today{m.endTs > 0 && <> · {timeLeft(m.endTs)}</>} ·{' '}
                <a href={m.url} target="_blank" rel="noreferrer">Polymarket</a>
              </p>
              <button className="b95 confirm" onClick={() => onSeed(m)}>Open a city market on this</button>
            </article>
          )}
        />
      )}
    </section>
  )
}

// ---------------- City: our own program on devnet with a wallet, practice mode (play money) without ----------------

function CityTab({ client, player, dispatch, seed, onConnect, mine }: { client: ChainClient; player: Player; dispatch: Dispatch; seed: WorldMarket | null; onConnect: () => void; mine?: boolean }) {
  const [markets, setMarkets] = useState<Market[]>([])
  const [bal, setBal] = useState(0)
  const [msg, setMsg] = useState<Msg>(null)
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState(seed?.question.slice(0, 120) ?? '')
  const [days, setDays] = useState('3')
  const analyst = player.trait === 'analyst'
  const fog = isFoggy(player)
  const ledger = player.ledger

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

  // remember how low your side has been seen, for Diamond Hands
  useEffect(() => {
    for (const m of markets) {
      const total = m.yesPool + m.noPool
      if (ledger?.[`city:${m.id}`] && total > 0 && !m.resolved) dispatch({ type: 'seen', key: `city:${m.id}`, yes: m.yesPool / total })
    }
  }, [markets]) // eslint-disable-line react-hooks/exhaustive-deps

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

  const bet = async (m: Market, side: boolean, sol: number) => {
    const total = m.yesPool + m.noPool
    const yes = total ? m.yesPool / total : 0.5
    let ok = false
    await run(async () => {
      await client.placeBet(m, side, sol)
      dispatch({ type: 'call' })
      dispatch({ type: 'bet', key: `city:${m.id}`, side: side ? 'yes' : 'no', price: side ? yes : 1 - yes, now: Date.now() })
      ok = true
      return `Bet placed: ${sol} SOL on ${side ? 'Yes' : 'No'}.`
    })
    return ok
  }

  const claim = (m: Market) =>
    run(async () => {
      const staked = m.myYes + m.myNo
      const won = (m.outcome ? m.myYes : m.myNo) > 0
      const pay = await client.claim(m)
      // a market you resolved yourself pays out but never counts as a win or a loss
      // (otherwise create, bet, resolve, claim farms streaks, win rate and achievements)
      if (!m.isAuthority) {
        dispatch({ type: 'betResult', won })
        dispatch({ type: 'settled', key: `city:${m.id}`, won, winner: m.outcome ? 'yes' : 'no', now: Date.now() })
      }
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

      {(() => {
        const form = (
          <form
            className="card95 create-market"
            onSubmit={(e) => {
              e.preventDefault()
              run(async () => {
                await client.createMarket(q, Math.floor(Date.now() / 1000) + parseFloat(days) * 86400)
                setQ('')
                return 'Market created. Flip to find its card.'
              })
            }}
          >
            <h3>+ New market</h3>
            <input value={q} maxLength={120} onChange={(e) => setQ(e.target.value)} placeholder="Will BTC close above $110k next Friday?" aria-label="Market question" />
            <select value={days} onChange={(e) => setDays(e.target.value)} aria-label="Closes in">
              <option value="0.01">Closes in 15 min</option>
              <option value="1">Closes in 1 day</option>
              <option value="3">Closes in 3 days</option>
              <option value="7">Closes in 7 days</option>
            </select>
            <button className="b95 confirm" disabled={busy || !q.trim()}>Create market</button>
          </form>
        )
        const claimable = (m: Market) => m.resolved && m.myYes + m.myNo > 0 && !m.claimed
        const list: (Market | 'new')[] = mine
          ? markets.filter((m) => m.myYes + m.myNo > 0).sort((a, b) => Number(claimable(b)) - Number(claimable(a)))
          : seed
            ? ['new', ...markets]
            : [...markets, 'new']
        return (
          <Deck
            items={list}
            keyOf={(m) => (m === 'new' ? 'new' : m.id)}
            empty={<p className="meta">{mine ? 'No city bets yet. Place one in the City channel.' : 'No markets yet.'}</p>}
            render={(m, nav) => {
              if (m === 'new') return form
              const total = m.yesPool + m.noPool
              const yes = total ? m.yesPool / total : 0.5
              const closed = m.resolved || Date.now() / 1000 >= m.closeTs
              const hasPos = m.myYes + m.myNo > 0
              const pay = payoutFor(m)
              return (
                <article className="card95">
                  <h3>{m.question}</h3>
                  <OddsBar yes={yes} fog={fog} />
                  <p className="meta">
                    {m.resolved ? `Resolved ${m.outcome ? 'Yes' : 'No'}` : timeLeft(m.closeTs)} · {total.toFixed(2)} SOL pooled
                    {analyst && total > 0 && !fog && (
                      <> · Yes pays {(total / Math.max(m.yesPool, 1e-9)).toFixed(2)}x · No pays {(total / Math.max(m.noPool, 1e-9)).toFixed(2)}x</>
                    )}
                  </p>
                  {hasPos && <p className="meta mine">Your stake: {m.myYes.toFixed(2)} Yes · {m.myNo.toFixed(2)} No</p>}
                  {!closed && (
                    <Ticket
                      chips={[0.01, 0.05, 0.1, 0.5, 1]}
                      max={maxStake(player, 1)}
                      unit="SOL"
                      fog={fog}
                      busy={busy}
                      payout={(side, st) => (st * (total + st)) / ((side === 'yes' ? m.yesPool : m.noPool) + st)}
                      onConfirm={(side, st) => bet(m, side === 'yes', st)}
                      onPlaced={nav.next}
                    />
                  )}
                  <div className="bet-row">
                    {m.isAuthority && !m.resolved && (
                      <>
                        <span className="meta">Resolve as</span>
                        <button className="b95" disabled={busy} onClick={() => run(async () => (await client.resolveMarket(m, true), 'Market resolved Yes.'))}>Yes</button>
                        <button className="b95" disabled={busy} onClick={() => run(async () => (await client.resolveMarket(m, false), 'Market resolved No.'))}>No</button>
                      </>
                    )}
                    {claimable(m) && (
                      <button className="b95 confirm" disabled={busy} onClick={() => claim(m)}>{pay > 0 ? `Claim ${pay.toFixed(3)} SOL` : 'Close position'}</button>
                    )}
                    {m.claimed && <span className="meta">Claimed</span>}
                  </div>
                </article>
              )
            }}
          />
        )
      })()}
    </section>
  )
}
