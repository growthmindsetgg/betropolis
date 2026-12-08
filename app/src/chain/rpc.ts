// Tiny devnet JSON-RPC helpers for the top bar (balance, airdrop) without pulling web3.js into the
// first download. Everything in Betropolis runs on Solana devnet: test SOL only, no real money.
export const RPC_URL = (import.meta.env.VITE_RPC_URL as string | undefined) || 'https://api.devnet.solana.com'
export const DEVNET_GENESIS = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG'
export const FAUCET_URL = 'https://faucet.solana.com'
export const explorerAddr = (a: string) => `https://solscan.io/account/${a}?cluster=devnet`

let nextId = 1
async function call<T>(method: string, params: unknown[]): Promise<T> {
  const r = await fetch(RPC_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params }) })
  if (r.status === 429) throw new Error('429 Too Many Requests')
  const j = await r.json().catch(() => null)
  if (!j) throw new Error(`RPC ${r.status}`)
  if (j.error) throw new Error(j.error.message || `RPC error ${j.error.code}`)
  return j.result as T
}

export async function solBalance(address: string): Promise<number> {
  const r = await call<{ value: number }>('getBalance', [address, { commitment: 'confirmed' }])
  return r.value / 1e9
}

/** True when the configured RPC really is devnet (guards against a mainnet VITE_RPC_URL by mistake). */
export async function isDevnet(): Promise<boolean> {
  return (await call<string>('getGenesisHash', [])) === DEVNET_GENESIS
}

export type AirdropResult = { ok: true; sig: string } | { ok: false; reason: string; faucet: boolean }

/** Ask the devnet faucet for 1 SOL and wait (up to ~30 s) for it to land. */
export async function airdrop(address: string, sol = 1): Promise<AirdropResult> {
  let sig: string
  try {
    sig = await call<string>('requestAirdrop', [address, Math.round(sol * 1e9), { commitment: 'confirmed' }])
  } catch (e) {
    const m = (e as Error).message || ''
    if (/429|limit|too many|faucet has run dry|internal error/i.test(m))
      return { ok: false, faucet: true, reason: 'The devnet faucet is rate-limited right now. Use faucet.solana.com instead (free), then come back.' }
    if (/failed to fetch|network/i.test(m)) return { ok: false, faucet: true, reason: "Can't reach Solana devnet. Try faucet.solana.com." }
    return { ok: false, faucet: true, reason: `Airdrop failed: ${m.split('\n')[0].slice(0, 100)}. Try faucet.solana.com.` }
  }
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 1500))
    try {
      const st = await call<{ value: ({ err: unknown; confirmationStatus?: string } | null)[] }>('getSignatureStatuses', [[sig]])
      const s = st.value[0]
      if (s?.err) return { ok: false, faucet: true, reason: 'The airdrop failed on chain. Try faucet.solana.com.' }
      if (s && (s.confirmationStatus === 'confirmed' || s.confirmationStatus === 'finalized')) return { ok: true, sig }
    } catch {
      /* keep polling */
    }
  }
  return { ok: true, sig } // sent; the balance refresh will show it when it lands
}

/** Ask the top bar to refresh the SOL balance (after a bet, claim or payment). */
export const balanceChanged = () => window.dispatchEvent(new Event('btp-balance'))
