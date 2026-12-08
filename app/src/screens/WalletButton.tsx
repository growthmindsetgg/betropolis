// Top-bar wallet area: devnet badge, connect / picker / install help, address, live SOL balance,
// free devnet airdrop, disconnect. Uses raw JSON-RPC so web3.js stays out of the first download.
import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { airdrop, explorerAddr, FAUCET_URL, isDevnet, solBalance } from '../chain/rpc'
import type { WalletState } from '../chain/useWallet'
import { detectWallets, isMobile, KNOWN_WALLETS } from '../chain/wallet'
import './wallet.css'

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`
type Note = { text: string; bad?: boolean; faucet?: boolean } | null

export function WalletButton({ w }: { w: WalletState }) {
  const addr = w.wallet?.address ?? null
  const [bal, setBal] = useState<number | null>(null)
  const [menu, setMenu] = useState(false)
  const [note, setNote] = useState<Note>(null)
  const [dropping, setDropping] = useState(false)
  const [rpcOk, setRpcOk] = useState(true)

  const refresh = useCallback(() => {
    if (addr) solBalance(addr).then(setBal).catch(() => {})
  }, [addr])
  useEffect(() => {
    setBal(null)
    setMenu(false)
    if (!addr) return
    refresh()
    const t = setInterval(refresh, 15_000)
    window.addEventListener('btp-balance', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      clearInterval(t)
      window.removeEventListener('btp-balance', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [addr, refresh])
  useEffect(() => {
    isDevnet().then(setRpcOk).catch(() => {})
  }, [])
  useEffect(() => {
    if (!note || note.bad) return
    const t = setTimeout(() => setNote(null), 7000)
    return () => clearTimeout(t)
  }, [note])

  const getSol = async () => {
    if (!addr || dropping) return
    setMenu(false)
    setDropping(true)
    setNote({ text: 'Asking the devnet faucet for 1 free test SOL…' })
    const r = await airdrop(addr, 1)
    setDropping(false)
    setNote(r.ok ? { text: '1 devnet SOL landed in your wallet. Test money only, have fun.' } : { text: r.reason, bad: true, faucet: r.faucet })
    refresh()
  }

  const error = w.error ? { text: w.error, bad: true } : note
  const dismiss = () => (w.error ? w.clearError() : setNote(null))

  return (
    <div className="wallet-area">
      <span className="net-badge" title="Betropolis runs on Solana devnet. All SOL here is free test money with no real value.">
        Devnet · play money
      </span>
      {w.wallet && addr ? (
        <>
          <button className="btn small wallet-chip" onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-haspopup="menu" title={addr}>
            {w.wallet.name} <b>{short(addr)}</b> <span className="wallet-bal">{bal == null ? '…' : `${bal.toFixed(bal < 10 ? 3 : 1)} SOL`}</span> ▾
          </button>
          <button className={`btn small${bal != null && bal < 0.05 ? ' primary' : ''}`} disabled={dropping} onClick={getSol} title="Free 1 SOL from the Solana devnet faucet">
            {dropping ? 'Requesting…' : 'Get devnet SOL'}
          </button>
          {menu && (
            <div className="wallet-menu" role="menu">
              <p>
                Connected to Solana <strong>devnet</strong> (test SOL, no real value). Bets are sent to devnet even if your wallet shows mainnet; for matching balances set it to devnet
                (Phantom: Settings › Developer settings › Testnet mode. Solflare: Settings › Network › Devnet).
              </p>
              <button role="menuitem" onClick={getSol} disabled={dropping}>Get 1 devnet SOL (free)</button>
              <a role="menuitem" href={FAUCET_URL} target="_blank" rel="noreferrer">faucet.solana.com (if the airdrop is busy)</a>
              <button
                role="menuitem"
                onClick={() => {
                  navigator.clipboard?.writeText(addr).then(() => setNote({ text: 'Address copied.' }), () => {})
                  setMenu(false)
                }}
              >
                Copy address
              </button>
              <a role="menuitem" href={explorerAddr(addr)} target="_blank" rel="noreferrer">View on Solscan (devnet)</a>
              <button role="menuitem" onClick={() => (setMenu(false), w.disconnect())}>Disconnect</button>
            </div>
          )}
        </>
      ) : (
        <button className="gbtn purple" onClick={w.open} disabled={w.connecting}>{w.connecting ? 'Check your wallet…' : 'Connect wallet'}</button>
      )}
      {!rpcOk && <span className="net-badge bad" title="VITE_RPC_URL does not point at devnet">RPC is not devnet</span>}
      {error &&
        createPortal(
        <p className={`wallet-toast${error.bad ? ' bad' : ''}`} role={error.bad ? 'alert' : 'status'}>
          {error.text}
          {'faucet' in error && error.faucet && (
            <>
              {' '}
              <a href={FAUCET_URL} target="_blank" rel="noreferrer">Open faucet.solana.com</a>
            </>
          )}
          <button aria-label="Dismiss" onClick={dismiss}>✕</button>
        </p>,
          document.body,
        )}
      {/* portalled to <body> so they sit above the PC / Exchange overlays */}
      {w.picker && createPortal(<Picker w={w} />, document.body)}
    </div>
  )
}

function Picker({ w }: { w: WalletState }) {
  const found = detectWallets()
  const mobile = isMobile()
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopPropagation(), w.closePicker())
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [w])
  return (
    <div className="wallet-overlay" role="dialog" aria-label="Connect a Solana wallet" onClick={(e) => e.target === e.currentTarget && w.closePicker()}>
      <div className="wallet-picker">
        <header>
          <strong>{found.length ? 'Pick a wallet' : 'No Solana wallet found'}</strong>
          <button className="btn small ghost" onClick={w.closePicker} aria-label="Close">✕</button>
        </header>
        {found.length > 0 ? (
          <div className="wallet-list">
            {found.map((x) => (
              <button key={x.id} className="btn" onClick={() => w.connect(x.id)}>{x.name}</button>
            ))}
          </div>
        ) : mobile ? (
          <>
            <p>On a phone, open Betropolis inside your wallet app's browser:</p>
            <div className="wallet-list">
              {KNOWN_WALLETS.filter((k) => k.browse).map((k) => (
                <a key={k.id} className="btn primary" href={k.browse!()}>Open in {k.name}</a>
              ))}
            </div>
            <p className="meta">No wallet app yet? Get {KNOWN_WALLETS.map((k, i) => <span key={k.id}>{i ? ', ' : ''}<a href={k.install} target="_blank" rel="noreferrer">{k.name}</a></span>)}.</p>
          </>
        ) : (
          <>
            <p>Install a Solana wallet extension, refresh this page, then connect:</p>
            <div className="wallet-list">
              {KNOWN_WALLETS.map((k) => (
                <a key={k.id} className="btn" href={k.install} target="_blank" rel="noreferrer">Get {k.name}</a>
              ))}
            </div>
          </>
        )}
        <p className="meta">
          Betropolis runs on Solana <strong>devnet</strong>: SOL here is free test money. After connecting, tap "Get devnet SOL". You can keep playing in practice mode without a wallet.
        </p>
      </div>
    </div>
  )
}
