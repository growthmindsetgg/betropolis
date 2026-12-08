// The BPOL exchange: swap devnet SOL for city currency. Loaded lazily (pulls in web3.js).
import { Connection, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction } from '@solana/web3.js'
import { useEffect, useState } from 'react'
import { BPOL_PER_SOL, bpolFor, fmtBpol, MIN_SOL, PACKS, PENDING_KEY, TREASURY } from '../game/bpol'
import type { InjectedWallet } from '../chain/wallet'
import { friendlyMessage, NO_SOL } from '../chain/errors'
import { balanceChanged } from '../chain/rpc'
import { Dispatch, Player } from '../game/state'

const RPC = (import.meta.env.VITE_RPC_URL as string | undefined) || 'https://api.devnet.solana.com'
const conn = new Connection(RPC, 'confirmed')
const SEEN_KEY = 'betropolis.bpol.paid' // signatures already credited, so a purchase is never counted twice

function seen(): string[] {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) || '[]')
  } catch {
    return []
  }
}

type Pending = { sig: string; lamports: number; at: number }
function pending(): Pending[] {
  try {
    return JSON.parse(localStorage.getItem(PENDING_KEY) || '[]')
  } catch {
    return []
  }
}
function savePending(list: Pending[]) {
  try {
    if (list.length) localStorage.setItem(PENDING_KEY, JSON.stringify(list.slice(-50)))
    else localStorage.removeItem(PENDING_KEY)
  } catch {
    /* storage blocked */
  }
}
/** Credit a confirmed payment exactly once. Returns the BPOL credited (0 if it was already counted). */
function credit(sig: string, lamports: number, dispatch: Dispatch): number {
  savePending(pending().filter((p) => p.sig !== sig))
  const paid = seen()
  if (paid.includes(sig)) return 0
  const bpol = bpolFor(lamports / LAMPORTS_PER_SOL)
  dispatch({ type: 'cash', delta: bpol })
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...paid, sig].slice(-200)))
  } catch {
    /* storage blocked */
  }
  return bpol
}

/** Recheck payments that timed out: credit the ones that landed, drop the ones that failed or expired. */
export async function checkPending(dispatch: Dispatch) {
  const list = pending()
  if (!list.length) return
  const { value } = await conn.getSignatureStatuses(list.map((p) => p.sig), { searchTransactionHistory: true })
  let keep = pending()
  list.forEach((p, i) => {
    const st = value[i]
    if (st && !st.err && (st.confirmationStatus === 'confirmed' || st.confirmationStatus === 'finalized')) credit(p.sig, p.lamports, dispatch)
    else if (st?.err || (!st && Date.now() - p.at > 15 * 60_000)) keep = keep.filter((x) => x.sig !== p.sig) // failed, or never landed
  })
  savePending(keep.filter((x) => pending().some((y) => y.sig === x.sig)))
}

export default function Exchange({ player, dispatch, wallet, onConnect, onClose }: { player: Player; dispatch: Dispatch; wallet: InjectedWallet | null; onConnect: () => void; onClose: () => void }) {
  const [sol, setSol] = useState('0.01')
  const [bal, setBal] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ text: string; bad?: boolean; link?: string } | null>(null)
  const amount = parseFloat(sol)
  const valid = Number.isFinite(amount) && amount >= MIN_SOL

  useEffect(() => {
    if (wallet) conn.getBalance(wallet.publicKey).then((l) => setBal(l / LAMPORTS_PER_SOL)).catch(() => {})
  }, [wallet, busy])

  const buy = async () => {
    if (!wallet || !valid) return
    if (!TREASURY) return setMsg({ text: 'The city treasury address is not set yet (VITE_BPOL_TREASURY).', bad: true })
    if (bal != null && bal < amount + 0.00001) return setMsg({ text: bal < 0.001 ? NO_SOL : `Not enough devnet SOL: you have ${bal.toFixed(3)}. Tap "Get devnet SOL" in the top bar.`, bad: true })
    setBusy(true)
    setMsg(null)
    let sent: string | null = null
    try {
      const lamports = Math.round(amount * LAMPORTS_PER_SOL)
      const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: wallet.publicKey, toPubkey: new PublicKey(TREASURY), lamports }))
      tx.feePayer = wallet.publicKey
      const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash()
      tx.recentBlockhash = blockhash
      const signed = await wallet.signTransaction(tx)
      const sig = await conn.sendRawTransaction(signed.serialize())
      // remember it before waiting: if confirmation times out, the next game load checks it again
      savePending([...pending(), { sig, lamports, at: Date.now() }])
      sent = sig
      const res = await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, 'confirmed')
      if (res.value.err) {
        savePending(pending().filter((p) => p.sig !== sig))
        throw new Error('The payment failed on chain.')
      }
      const got = credit(sig, lamports, dispatch)
      if (got) setMsg({ text: `Paid ${amount} SOL. ${fmtBpol(got)} added to your wallet.`, link: `https://solscan.io/tx/${sig}?cluster=devnet` })
    } catch (e) {
      if (sent && pending().some((p) => p.sig === sent)) {
        setMsg({ text: 'Your payment was sent but is not confirmed yet. We will check it again the next time you open the game and add your BPOL if it went through.', link: `https://solscan.io/tx/${sent}?cluster=devnet` })
        return
      }
      setMsg({ text: friendlyMessage(e), bad: true })
    } finally {
      setBusy(false)
      balanceChanged()
    }
  }

  return (
    <div className="pc-overlay" role="dialog" aria-label="BPOL exchange">
      <div className="pc-monitor exchange">
        <header className="pc-bar">
          <strong>BPOL Exchange</strong>
          <span>1 SOL = {BPOL_PER_SOL.toLocaleString()} BPOL</span>
          <span className="grow" />
          <span>You have {fmtBpol(player.cash)}</span>
          <button className="btn small" onClick={onClose}>Close</button>
        </header>
        <p className="meta">BPOL is the city's currency: buy clothes, cars and homes with it, and earn more by winning prediction markets. Pay with SOL on Solana devnet: free test SOL with no real value (tap "Get devnet SOL" in the top bar).</p>

        <div className="packs">
          {PACKS.map((p) => (
            <button key={p} className={`pack ${amount === p ? 'on' : ''}`} onClick={() => setSol(String(p))}>
              <strong>{fmtBpol(bpolFor(p))}</strong>
              <span>{p} SOL</span>
            </button>
          ))}
        </div>

        <div className="bet-row">
          <input type="number" min={MIN_SOL} step="0.001" value={sol} onChange={(e) => setSol(e.target.value)} aria-label="SOL to pay" />
          <span>SOL</span>
          <span className="meta">= <strong>{valid ? fmtBpol(bpolFor(amount)) : `minimum ${MIN_SOL} SOL`}</strong></span>
        </div>

        {msg && (
          <p className={msg.bad ? 'toast bad' : 'toast'} role="status">
            {msg.text}{' '}
            {msg.link && <a href={msg.link} target="_blank" rel="noreferrer">View on Solscan</a>}
          </p>
        )}

        <div className="bet-row">
          {wallet ? (
            <>
              <button className="btn primary" disabled={busy || !valid} onClick={buy}>
                {busy ? 'Confirm in your wallet…' : `Buy ${valid ? fmtBpol(bpolFor(amount)) : 'BPOL'}`}
              </button>
              <span className="meta">Wallet balance: {bal == null ? '…' : `${bal.toFixed(3)} devnet SOL`}</span>
            </>
          ) : (
            <button className="btn primary" onClick={onConnect}>Connect wallet to buy BPOL</button>
          )}
        </div>
      </div>
    </div>
  )
}
