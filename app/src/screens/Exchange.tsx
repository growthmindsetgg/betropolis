// The BPOL exchange: swap devnet SOL for city currency. Loaded lazily (pulls in web3.js).
import { Connection, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction } from '@solana/web3.js'
import { useEffect, useState } from 'react'
import { BPOL_PER_SOL, bpolFor, fmtBpol, MIN_SOL, PACKS, TREASURY } from '../game/bpol'
import type { InjectedWallet } from '../chain/wallet'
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
    setBusy(true)
    setMsg(null)
    try {
      const lamports = Math.round(amount * LAMPORTS_PER_SOL)
      const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: wallet.publicKey, toPubkey: new PublicKey(TREASURY), lamports }))
      tx.feePayer = wallet.publicKey
      const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash()
      tx.recentBlockhash = blockhash
      const signed = await wallet.signTransaction(tx)
      const sig = await conn.sendRawTransaction(signed.serialize())
      const res = await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, 'confirmed')
      if (res.value.err) throw new Error('The payment failed on chain.')
      const paid = seen()
      if (!paid.includes(sig)) {
        const credit = bpolFor(lamports / LAMPORTS_PER_SOL)
        dispatch({ type: 'cash', delta: credit })
        try {
          localStorage.setItem(SEEN_KEY, JSON.stringify([...paid, sig].slice(-200)))
        } catch {
          /* storage blocked */
        }
        setMsg({ text: `Paid ${amount} SOL. ${fmtBpol(credit)} added to your wallet.`, link: `https://solscan.io/tx/${sig}?cluster=devnet` })
      }
    } catch (e) {
      const m = (e as Error).message || String(e)
      setMsg({ text: /reject/i.test(m) ? 'You cancelled in your wallet.' : /insufficient|0x1\b/i.test(m) ? 'Not enough devnet SOL.' : m.slice(0, 180), bad: true })
    } finally {
      setBusy(false)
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
        <p className="meta">BPOL is the city's currency: buy clothes, cars and homes with it, and earn more by winning prediction markets. Pay with SOL on Solana devnet (test SOL only).</p>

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
