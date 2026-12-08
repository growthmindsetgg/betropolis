// Real devnet markets on the pm-AMM. Loaded lazily so web3.js/Anchor stay out of the first download.
import { useCallback, useEffect, useRef, useState } from 'react'
import { buyPm, claimPm, faucet, listPmMarkets, PmMarket, solBalance, txUrl, usdcBalance } from '../chain/pmamm'
import type { InjectedWallet } from '../chain/wallet'
import { Dispatch, Player, rewardFor } from '../game/state'
import { takeBounty } from '../game/bpol'
import { money, Msg, Odds, timeLeft, Toast } from './marketBits'


export default function SolanaTab({ player, dispatch, wallet, onConnect }: { player: Player; dispatch: Dispatch; wallet: InjectedWallet | null; onConnect: () => void }) {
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
                          dispatch({ type: 'call' })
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
                        const bounty = r.profit > 0 ? takeBounty() : 0
                        if (bounty) {
                          const cash = rewardFor(player, bounty)
                          dispatch({ type: 'cash', delta: cash })
                          return { text: `Claimed ${money(r.payout)} mUSDC. Winner's bounty: +${cash} BPOL.`, link: txUrl(r.sig) }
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

