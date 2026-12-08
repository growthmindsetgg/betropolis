import type { PublicKey, Transaction, VersionedTransaction } from '@solana/web3.js'

// Minimal injected-wallet bridge for Phantom, Solflare and Backpack (no adapter libraries needed).
// We only ask the wallet to *sign*; Betropolis sends every transaction through its own devnet RPC,
// so bets always land on devnet whatever network the wallet UI shows.
export interface InjectedWallet {
  publicKey: PublicKey
  isConnected?: boolean
  connect(opts?: { onlyIfTrusted?: boolean }): Promise<unknown>
  disconnect?(): Promise<void>
  signTransaction<T extends Transaction | VersionedTransaction>(tx: T): Promise<T>
  signAllTransactions<T extends Transaction | VersionedTransaction>(txs: T[]): Promise<T[]>
  on?(event: string, fn: (...args: any[]) => void): void
  off?(event: string, fn: (...args: any[]) => void): void
  removeListener?(event: string, fn: (...args: any[]) => void): void
}

export type WalletId = 'phantom' | 'solflare' | 'backpack' | 'injected'
export interface WalletInfo {
  id: WalletId
  name: string
  provider: InjectedWallet
}

const enc = encodeURIComponent
const here = () => window.location.href
/** Wallets we know, with install links and (mobile) "open this site in the wallet's browser" deep links. */
export const KNOWN_WALLETS: { id: WalletId; name: string; install: string; browse?: () => string }[] = [
  { id: 'phantom', name: 'Phantom', install: 'https://phantom.com/download', browse: () => `https://phantom.com/ul/browse/${enc(here())}?ref=${enc(window.location.origin)}` },
  { id: 'solflare', name: 'Solflare', install: 'https://solflare.com/download', browse: () => `https://solflare.com/ul/v1/browse/${enc(here())}?ref=${enc(window.location.origin)}` },
  { id: 'backpack', name: 'Backpack', install: 'https://backpack.app/downloads' },
]

export const isMobile = () => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)

const usable = (p: any): p is InjectedWallet => !!p && typeof p.connect === 'function' && typeof p.signTransaction === 'function'

/** Every Solana wallet injected into this page (Phantom, Solflare, Backpack, or a generic window.solana). */
export function detectWallets(): WalletInfo[] {
  const w = window as any
  const out: WalletInfo[] = []
  const phantom = w.phantom?.solana?.isPhantom ? w.phantom.solana : w.solana?.isPhantom ? w.solana : null
  if (usable(phantom)) out.push({ id: 'phantom', name: 'Phantom', provider: phantom })
  const solflare = w.solflare?.isSolflare ? w.solflare : w.solana?.isSolflare ? w.solana : null
  if (usable(solflare)) out.push({ id: 'solflare', name: 'Solflare', provider: solflare })
  const backpack = usable(w.backpack?.solana) ? w.backpack.solana : usable(w.backpack) ? w.backpack : null
  if (backpack) out.push({ id: 'backpack', name: 'Backpack', provider: backpack })
  if (usable(w.solana) && !out.some((x) => x.provider === w.solana)) out.push({ id: 'injected', name: 'Solana wallet', provider: w.solana })
  return out
}

export const findWallet = (id?: WalletId): WalletInfo | null => {
  const list = detectWallets()
  return (id ? list.find((x) => x.id === id) : list[0]) ?? null
}

/** Remove an event listener, whichever API the wallet exposes. */
export function offWallet(p: InjectedWallet, event: string, fn: (...args: any[]) => void) {
  try {
    if (p.off) p.off(event, fn)
    else p.removeListener?.(event, fn)
  } catch {
    /* ignore */
  }
}
