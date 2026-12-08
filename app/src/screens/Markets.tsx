import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChainClient, Market } from '../chain/types'
import { payoutFor } from '../chain/types'
import { usd, usePrices } from '../chain/prices'
import { buyPm, claimPm, faucet, listPmMarkets, PmMarket, solBalance, txUrl, usdcBalance } from '../chain/pmamm'
import { listWorldMarkets, WorldMarket } from '../chain/polymarket'
import type { InjectedWallet } from '../chain/wallet'
import { Dispatch, Player, rewardFor } from '../game/state'

const CASH_PER_SOL_PROFIT = 500
const CASH_PER_USDC_PROFIT = 5

type Tab = 'solana' | 'world' | 'city'
type Msg = { text: string; bad?: boolean; link?: string } | null

function timeLeft(ts: number) {
  const s = ts - Date.now() / 1000
  if (s <= 0) return 'Closed'
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  return d > 0 ? `${d}d ${h}h left` : h > 0 ? `${h}h left` : `${m}m left`
}

const pct = (p: number) => `${Math.round(p * 100)}%`
const money = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: n < 10 ? 2 : 0 })

function Toast({ msg }: { msg: Msg }) {
  if (!msg) return null
  return (
    <p className={msg.bad ? 'toast bad' : 'toast'} role="status">
      {msg.text}
      {msg.link && (
        <>
          {' '}
          <a href={msg.link} target="_blank" rel="noreferrer">View on Solscan</a>
        </>
      )}
    </p>
  )
}

function Odds({ yes }: { yes: number }) {
  const y = Math.min(99, Math.max(1, Math.round(yes * 100)))
  return (
    <div className="odds" aria-label={`${y}% Yes`}>
      <div className="yes" style={{ width: `${y}%` }}>Yes {y}%</div>
      <div className="no">No {100 - y}%</div>
    </div>
  )
}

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
            City markets <em>{client.mode === 'devnet' ? 'devnet' : 'simulation'}</em>
          </button>
        </nav>

        {tab === 'solana' && <SolanaTab player={player} dispatch={dispatch} wallet={wallet} onConnect={onConnect} />}
        {tab === 'world' && (
          <WorldTab
            onSeed={(m) => {
              setSeed(m)
              setTab('city')
            }}
          />
        )}
        {tab === 'city' && <CityTab client={client} player={player} dispatch={dispatch} seed={seed} />}
      </div>
    </div>
  )
}

// ---------------- Solana: real devnet markets on the pm-AMM ----------------

function SolanaTab({ player, dispatch, wallet, onConnect }: { player: Player; dispatch: Dispatch; wallet: InjectedWallet | null; onConnect: () => void }) {
  const [markets, setMarkets] = useState<PmMarket[] | null>(null)
  const [scanning, setScanning] = useState(false)
  const [usdc, setUsdc] = useState<number | null>(null)
  const [sol, setSol] = useState<number | null>(null)
  const [msg, setMsg] = useState<Msg>(null)
  const [busy, setBusy] = useState(false)
  const [amount, setAmount] = useState<Record<string, string>>({})
  const [filter, setFilter] = useState('')
  const owner = wallet?.publicKey ?? null
  const scanned = useRef(false)

  const refresh = useCallback(async () => {
    try {
      const quick = await listPmMarkets(owner, false)
      setMarkets((prev) => (scanned.current && prev ? mergeKeep(prev, quick) : quick))
      if (owner) {
        setUsdc(await usdcBalance(owner))
        setSol(await solBalance(owner))
      }
    } catch (e) {
      setMsg({ text: 'Could not reach Solana devnet: ' + (e as Error).message, bad: true })
      setMarkets((m) => m ?? [])
    }
  }, [owner])

  const scan = useCallback(async () => {
    setScanning(true)
    try {
      setMarkets(await listPmMarkets(owner, true))
      scanned.current = true
    } catch (e) {
      setMsg({ text: 'Market scan failed (devnet is busy). Showing featured markets. ' + (e as Error).message, bad: true })
    } finally {
      setScanning(false)
    }
  }, [owner])

  useEffect(() => {
    refresh().then(scan)
  }, [refresh, scan])

  const run = async (fn: () => Promise<Msg>) => {
    setBusy(true)
    setMsg(null)
    try {
      setMsg(await fn())
      await refresh()
    } catch (e) {
      setMsg({ text: (e as Error).message, bad: true })
    } finally {
      setBusy(false)
    }
  }

  const shown = (markets ?? []).filter((m) => !filter || m.question.toLowerCase().includes(filter.toLowerCase()))

  return (
    <section>
      <div className="pm-wallet">
        {wallet ? (
          <>
            <span>
              Wallet <strong>{owner!.toBase58().slice(0, 4)}…{owner!.toBase58().slice(-4)}</strong>
            </span>
            <span><strong>{usdc == null ? '…' : money(usdc)}</strong> mUSDC</span>
            <span><strong>{sol == null ? '…' : sol.toFixed(3)}</strong> devnet SOL</span>
            <button
              className="btn small"
              disabled={busy}
              onClick={() => run(async () => ({ text: `Faucet sent ${money(await faucet(owner!))} test mUSDC to your wallet.` }))}
            >
              Get 1,000 test mUSDC
            </button>
            {sol != null && sol < 0.01 && (
              <a className="meta" href="https://faucet.solana.com" target="_blank" rel="noreferrer">Need devnet SOL for fees? faucet.solana.com</a>
            )}
          </>
        ) : (
          <>
            <span>Real bets on Solana devnet. Connect Phantom or Solflare (set to devnet) to trade.</span>
            <button className="btn small primary" onClick={onConnect}>Connect wallet</button>
          </>
        )}
      </div>
      <p className="meta">
        Markets run on the <a href="https://predict-pm-amm.dev" target="_blank" rel="noreferrer">Predict pm-AMM</a>: an automated market maker,
        so the price is the crowd's probability. Each winning share pays 1 mUSDC. Test money only (devnet).
      </p>

      <Toast msg={msg} />

      <div className="pm-tools">
        <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search markets: BTC, SOL, rain…" aria-label="Search markets" />
        <span className="meta">{scanning ? 'Scanning devnet for more live markets…' : markets ? `${shown.length} markets` : 'Loading…'}</span>
      </div>

      <div className="market-list">
        {markets == null && <p className="meta">Loading live markets from Solana devnet…</p>}
        {shown.map((m) => {
          const closed = m.resolved || Date.now() / 1000 >= m.endTs
          const has = m.myYes + m.myNo > 0
          const win = m.winner === 'yes' ? m.myYes : m.winner === 'no' ? m.myNo : 0
          const amt = parseFloat(amount[m.pubkey] || '10')
          return (
            <article key={m.pubkey} className="market">
              <h3>{m.question}</h3>
              <Odds yes={m.yesPrice} />
              <p className="meta">
                {m.resolved ? `Resolved ${m.winner === 'yes' ? 'Yes' : 'No'}` : closed ? 'Closed, waiting for result' : timeLeft(m.endTs)}
                {!m.resolved && <> · ${money(m.poolUsdc)} pool</>}
                {' · '}
                <a href={m.url} target="_blank" rel="noreferrer">on-chain</a>
              </p>
              {player.trait === 'analyst' && !closed && (
                <p className="meta">Yes pays {(1 / Math.max(m.yesPrice, 0.01)).toFixed(2)}x · No pays {(1 / Math.max(1 - m.yesPrice, 0.01)).toFixed(2)}x (before 2% fee)</p>
              )}
              {has && (
                <p className="meta mine">
                  You hold {money(m.myYes)} Yes · {money(m.myNo)} No{m.spent > 0 && <> · spent {money(m.spent)} mUSDC</>}
                </p>
              )}
              {!closed && wallet && (
                <div className="bet-row">
                  <input
                    type="number"
                    min="1"
                    step="any"
                    aria-label="Stake in mUSDC"
                    value={amount[m.pubkey] ?? '10'}
                    onChange={(e) => setAmount({ ...amount, [m.pubkey]: e.target.value })}
                  />
                  <span>mUSDC</span>
                  {(['yes', 'no'] as const).map((side) => (
                    <button
                      key={side}
                      className={`btn ${side}`}
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          const r = await buyPm(wallet, m.pubkey, side === 'yes', amt)
                          return { text: `Bought ${money(r.tokens)} ${side === 'yes' ? 'Yes' : 'No'} shares for ${money(amt)} mUSDC.`, link: txUrl(r.sig) }
                        })
                      }
                    >
                      Buy {side === 'yes' ? 'Yes' : 'No'}
                    </button>
                  ))}
                </div>
              )}
              {m.resolved && has && wallet && (
                <div className="bet-row">
                  <button
                    className="btn primary"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const r = await claimPm(wallet, m)
                        dispatch({ type: 'betResult', won: r.won })
                        if (r.profit > 0) {
                          const cash = rewardFor(player, Math.round(r.profit * CASH_PER_USDC_PROFIT))
                          dispatch({ type: 'cash', delta: cash })
                          return { text: `Claimed ${money(r.payout)} mUSDC and earned $${cash.toLocaleString()} city cash.`, link: txUrl(r.sig) }
                        }
                        return { text: r.payout > 0 ? `Claimed ${money(r.payout)} mUSDC.` : 'Position closed. Better luck next market.', link: txUrl(r.sig) }
                      })
                    }
                  >
                    {win > 0 ? `Claim ${money(win)} mUSDC` : 'Close position'}
                  </button>
                </div>
              )}
            </article>
          )
        })}
      </div>
    </section>
  )
}

function mergeKeep(prev: PmMarket[], fresh: PmMarket[]) {
  const byKey = new Map(fresh.map((m) => [m.pubkey, m]))
  const merged = prev.map((m) => byKey.get(m.pubkey) ?? m)
  for (const m of fresh) if (!prev.some((p) => p.pubkey === m.pubkey)) merged.unshift(m)
  return merged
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

// ---------------- City: our own program (devnet when deployed, otherwise simulation) ----------------

function CityTab({ client, player, dispatch, seed }: { client: ChainClient; player: Player; dispatch: Dispatch; seed: WorldMarket | null }) {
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
    <section>
      <p className="meta">
        Player-made markets, pooled (winners split the pot). {client.mode === 'devnet' ? 'On Solana devnet.' : 'Simulation mode until the Betropolis program is deployed.'} Balance{' '}
        <strong>{bal.toFixed(3)} SOL</strong>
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
