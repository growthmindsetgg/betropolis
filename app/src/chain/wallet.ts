import type { PublicKey, Transaction, VersionedTransaction } from '@solana/web3.js'

// Minimal injected-wallet bridge for Phantom and Solflare (no adapter libraries needed).
export interface InjectedWallet {
  publicKey: PublicKey
  connect(): Promise<unknown>
  signTransaction<T extends Transaction | VersionedTransaction>(tx: T): Promise<T>
  signAllTransactions<T extends Transaction | VersionedTransaction>(txs: T[]): Promise<T[]>
}

export function findWallet(): { name: string; provider: InjectedWallet } | null {
  const w = window as any
  if (w.phantom?.solana?.isPhantom) return { name: 'Phantom', provider: w.phantom.solana }
  if (w.solflare?.isSolflare) return { name: 'Solflare', provider: w.solflare }
  if (w.solana) return { name: 'Wallet', provider: w.solana }
  return null
}

export async function connectWallet() {
  const found = findWallet()
  if (!found) throw new Error('Install Phantom or Solflare, switch it to devnet, then try again.')
  await found.provider.connect()
  return found
}
