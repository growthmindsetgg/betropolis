// Real devnet markets on the pm-AMM. Loaded lazily so web3.js/Anchor stay out of the first download.
import { useCallback, useEffect, useRef, useState } from 'react'
import { buyPm, claimPm, faucet, listPmMarkets, PmMarket, solBalance, txUrl, usdcBalance } from '../chain/pmamm'
import type { InjectedWallet } from '../chain/wallet'
import { friendlyMessage } from '../chain/errors'
import { airdrop, balanceChanged } from '../chain/rpc'
import { Dispatch, isFoggy, maxStake, Player, rewardFor } from '../game/state'
import { Deck, OddsBar, Ticket } from './betos'
import { takeBounty } from '../game/bpol'
import { money, Msg, timeLeft, Toast } from './marketBits'


export default function SolanaTab({ player, dispatch, wallet, onConnect, mine }: { player: Player; dispatch: Dispatch; wallet: InjectedWallet | null; onConnect: () => void; mine?: boolean }) {
  const [markets, setMarkets] = useState<PmMarket[] | null>(null)
  const [scanning, setScanning] = useState(false)
  const [usdc, setUsdc] = useState<number | null>(null)
  const [sol, setSol] = useState<number | null>(null)
  const [msg, setMsg] = useState<Msg>(null)
  const [busy, setBusy] = useState(false)
  const fog = isFoggy(player)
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
      setMsg({ text: friendlyMessage(e), bad: true })
    } finally {
      setBusy(false)
      balanceChanged()
    }
  }

  // remember how low your side has been seen, for Diamond Hands
  useEffect(() => {
    for (const m of markets ?? []) if (player.ledger?.[`pm:${m.pubkey}`] && !m.resolved) dispatch({ type: 'seen', key: `pm:${m.pubkey}`, yes: m.yesPrice })
  }, [markets]) // eslint-disable-line react-hooks/exhaustive-deps

  const claimable = (m: PmMarket) => m.resolved && m.myYes + m.myNo > 0
  const shown = (markets ?? [])
    .filter((m) => !filter || m.question.toLowerCase().includes(filter.toLowerCase()))
    .filter((m) => !mine || m.myYes + m.myNo > 0)
    .sort((a, b) => (mine ? Number(claimable(b)) - Number(claimable(a)) : 0))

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
              <button
                className="btn small"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    const r = await airdrop(owner!.toBase58(), 1)
                    return r.ok ? { text: '1 free devnet SOL landed for fees. Test money only.' } : { text: r.reason, bad: true }
                  })
                }
              >
                Get devnet SOL for fees
              </button>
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

      {markets == null ? (
        <p className="meta">Loading live markets from Solana devnet…</p>
      ) : (
        <Deck
          items={shown}
          keyOf={(m) => m.pubkey}
          empty={<p className="meta">{mine ? (wallet ? 'No Solana positions yet. Buy shares in the Solana channel.' : 'Connect a wallet to see your Solana positions.') : 'No markets match.'}</p>}
          render={(m, nav) => {
            const closed = m.resolved || Date.now() / 1000 >= m.endTs
            const has = m.myYes + m.myNo > 0
            const win = m.winner === 'yes' ? m.myYes : m.winner === 'no' ? m.myNo : 0
            return (
              <article className="card95">
                <h3>{m.question}</h3>
                <OddsBar yes={m.yesPrice} fog={fog} />
                <p className="meta">
                  {m.resolved ? `Resolved ${m.winner === 'yes' ? 'Yes' : 'No'}` : closed ? 'Closed, waiting for result' : timeLeft(m.endTs)}
                  {!m.resolved && <> · ${money(m.poolUsdc)} pool</>}
                  {' · '}
                  <a href={m.url} target="_blank" rel="noreferrer">on-chain</a>
                </p>
                {player.trait === 'analyst' && !closed && !fog && (
                  <p className="meta">Yes pays {(1 / Math.max(m.yesPrice, 0.01)).toFixed(2)}x · No pays {(1 / Math.max(1 - m.yesPrice, 0.01)).toFixed(2)}x (before 2% fee)</p>
                )}
                {has && (
                  <p className="meta mine">
                    You hold {money(m.myYes)} Yes · {money(m.myNo)} No{m.spent > 0 && <> · spent {money(m.spent)} mUSDC</>}
                  </p>
                )}
                {!closed && wallet && (
                  <Ticket
                    chips={[1, 5, 10, 50, 100]}
                    max={maxStake(player, 100)}
                    unit="mUSDC"
                    fog={fog}
                    busy={busy}
                    payout={(side, st) => (st * 0.98) / Math.max(0.01, side === 'yes' ? m.yesPrice : 1 - m.yesPrice)}
                    onPlaced={nav.next}
                    onConfirm={async (side, amt) => {
                      let ok = false
                      const price = side === 'yes' ? m.yesPrice : 1 - m.yesPrice
                      await run(async () => {
                        const r = await buyPm(wallet, m.pubkey, side === 'yes', amt)
                        dispatch({ type: 'call' })
                        dispatch({ type: 'bet', key: `pm:${m.pubkey}`, side, price, now: Date.now() })
                        ok = true
                        return { text: `Bought ${money(r.tokens)} ${side === 'yes' ? 'Yes' : 'No'} shares for ${money(amt)} mUSDC.`, link: txUrl(r.sig) }
                      })
                      return ok
                    }}
                  />
                )}
                {!closed && !wallet && (
                  <button className="b95 confirm" onClick={onConnect}>Connect wallet to trade</button>
                )}
                {m.resolved && has && wallet && (
                  <div className="bet-row">
                    <button
                      className="b95 confirm"
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          const r = await claimPm(wallet, m)
                          dispatch({ type: 'betResult', won: r.won })
                          dispatch({ type: 'settled', key: `pm:${m.pubkey}`, won: r.won, winner: m.winner === 'yes' ? 'yes' : 'no', now: Date.now() })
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
          }}
        />
      )}
    </section>
  )
}

function mergeKeep(prev: PmMarket[], fresh: PmMarket[]) {
  const byKey = new Map(fresh.map((m) => [m.pubkey, m]))
  const merged = prev.map((m) => byKey.get(m.pubkey) ?? m)
  for (const m of fresh) if (!prev.some((p) => p.pubkey === m.pubkey)) merged.unshift(m)
  return merged
}

