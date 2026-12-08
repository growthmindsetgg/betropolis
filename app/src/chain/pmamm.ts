// Real devnet prediction markets through the Predict pm-AMM (https://predict-pm-amm.dev).
// Same program ID on devnet and mainnet; collateral on devnet is mock USDC (mUSDC) from a faucet.
// Works independently of our own Betropolis program: a connected Phantom/Solflare on devnet is enough.
import { AnchorProvider } from '@anchor-lang/core'
import { PmAmmClient, decodeName, type MarketAccount } from '@pm-amm/sdk'
import { poolValue } from '@pm-amm/sdk/math'
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from '@solana/spl-token'
import { Connection, PublicKey } from '@solana/web3.js'
import { marketState, minOutput, quoteSwap } from './pmammMath'
import type { InjectedWallet } from './wallet'
import { friendlyMessage } from './errors'

export const PM_PROGRAM = new PublicKey('GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y')
export const MUSDC = new PublicKey('3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ')
const FAUCET = 'https://pm-amm-devnet.vercel.app/api/faucet'
const RPC = (import.meta.env.VITE_RPC_URL as string | undefined) || 'https://api.devnet.solana.com'
const MARKET_SIZE = 443
const END_TS_OFFSET = 184 // 8 discriminator + authority 32 + marketId 8 + collateral 32 + yes/no mints 64 + vault 32 + startTs 8
const COLLATERAL_OFFSET = 48
const MIN_POOL_USDC = 20

export const conn = new Connection(RPC, 'confirmed')
const reader = PmAmmClient.readOnly(conn, PM_PROGRAM, MUSDC)

// Hand-picked live markets so the PC shows something instantly; the full scan merges in after.
const FEATURED = [
  'qqMLP238dvL2aZSAjHPveuUZUxofiqv8wmmSnPrF5jy', // BTC >= $110k Dec 15
  'mmKfZnrceqVKUDe5hcxcncfc9HX4kcEcPqacsobLZ6b', // BTC above $55k Dec 20
  'XVF1YFkvAcjhfC9bWpJ36XJviAXHvogbEYrWJuA9S1z', // SOL > $70 Dec 16
  'YxqoJeA8m2iYY4MNkJZoTPjkUogDHr9pAtV7fSzGvHX', // SOL > $200 by Jan 15
  'zwuNTFnqSv1e9PMPw5eQFpC3DrQVyShVfA1GmsTX61Y', // ETH > $5k by Jan 31
  'CJ4FDCpoBgHEhzYSceSaqqRFVPNpGj2NmN9QaMsazQK', // gold beat S&P 500
  '5fZEST2pbxxchpzrAaak56vej163Ku3Qps97ys3PBc4', // Army beat Navy
  'CEUeVNBwCoX8ejDGfyW5hfHodE7oZHLUPoci391gQwX', // rain in London
  'EBk52pwc4ws1QKb9XDypLibVKUd6fPm8XV4cSDgqksA', // SOL > $60 Dec 11
  '13dYqw192U6NuzMvNEzvELoEHg8D8dSL5UxdXNoDmA87', // hackathon prize
]

export interface PmMarket {
  pubkey: string
  question: string
  yesPrice: number // 0..1
  endTs: number
  resolved: boolean
  winner: 'yes' | 'no' | null
  poolUsdc: number
  myYes: number // tokens (1 token pays 1 mUSDC if it wins)
  myNo: number
  spent: number // mUSDC this device spent on the market
  url: string
}

// ---- positions remembered on this device (cost basis for city-cash rewards) ----
const HELD_KEY = 'betropolis.pm.held'
type Held = Record<string, { spent: number; claimed?: boolean }>
function loadHeld(): Held {
  try {
    return JSON.parse(localStorage.getItem(HELD_KEY) || '{}')
  } catch {
    return {}
  }
}
function saveHeld(h: Held) {
  try {
    localStorage.setItem(HELD_KEY, JSON.stringify(h))
  } catch {
    /* storage blocked */
  }
}

const now = () => Math.floor(Date.now() / 1000)
const readable = (q: string) => q.length >= 10 && !/[|<>@]|^\w+[-_]\w+[-_]/.test(q)

function toPm(pubkey: PublicKey, m: MarketAccount, bal: Map<string, number>, held: Held): PmMarket {
  const s = marketState(m)
  return {
    pubkey: pubkey.toBase58(),
    question: decodeName(m.name) || 'Untitled market',
    yesPrice: s.price,
    endTs: m.endTs.toNumber(),
    resolved: m.resolved,
    winner: s.winner,
    poolUsdc: s.resolved || s.lEff <= 0 ? 0 : poolValue(Math.min(Math.max(s.price, 1e-6), 1 - 1e-6), s.lEff) / 1e6,
    myYes: bal.get(m.yesMint.toBase58()) ?? 0,
    myNo: bal.get(m.noMint.toBase58()) ?? 0,
    spent: held[pubkey.toBase58()]?.spent ?? 0,
    url: `https://solscan.io/account/${pubkey.toBase58()}?cluster=devnet`,
  }
}

async function tokenBalances(owner: PublicKey | null) {
  const map = new Map<string, number>()
  if (!owner) return map
  const res = await conn.getParsedTokenAccountsByOwner(owner, { programId: TOKEN_PROGRAM_ID })
  for (const a of res.value) {
    const info = (a.account.data as any).parsed?.info
    if (info) map.set(info.mint, (map.get(info.mint) ?? 0) + Number(info.tokenAmount.uiAmount ?? 0))
  }
  return map
}

async function fetchMany(keys: PublicKey[]): Promise<(MarketAccount | null)[]> {
  const ns = reader.program.account as unknown as { market: { fetchMultiple(a: PublicKey[]): Promise<(MarketAccount | null)[]> } }
  const out: (MarketAccount | null)[] = []
  for (let i = 0; i < keys.length; i += 100) out.push(...(await ns.market.fetchMultiple(keys.slice(i, i + 100))))
  return out
}

/** Live markets ending between 10 minutes and 45 days from now (one light RPC call: 8 bytes per market). */
async function scanLive(limit = 200): Promise<PublicKey[]> {
  const accs = await conn.getProgramAccounts(PM_PROGRAM, {
    filters: [{ dataSize: MARKET_SIZE }, { memcmp: { offset: COLLATERAL_OFFSET, bytes: MUSDC.toBase58() } }],
    dataSlice: { offset: END_TS_OFFSET, length: 8 },
  })
  const t = now()
  return accs
    .map((a) => ({ k: a.pubkey, end: Number(new DataView(a.account.data.buffer, a.account.data.byteOffset, 8).getBigInt64(0, true)) }))
    .filter((a) => a.end > t + 600 && a.end < t + 45 * 86400)
    .sort((a, b) => b.end - a.end)
    .slice(0, limit)
    .map((a) => a.k)
}

/** Featured + the player's own markets; with scan=true also the wider live list. */
export async function listPmMarkets(owner: PublicKey | null, scan = false): Promise<PmMarket[]> {
  const held = loadHeld()
  const keys = new Map<string, PublicKey>()
  for (const k of [...FEATURED, ...Object.keys(held)]) keys.set(k, new PublicKey(k))
  if (scan) for (const k of await scanLive()) keys.set(k.toBase58(), k)
  const list = [...keys.values()]
  const [accs, bal] = await Promise.all([fetchMany(list), tokenBalances(owner)])
  const t = now()
  const out: PmMarket[] = []
  accs.forEach((m, i) => {
    if (!m || !m.collateralMint.equals(MUSDC)) return
    const pm = toPm(list[i], m, bal, held)
    const mine = pm.myYes + pm.myNo > 0 || pm.pubkey in held
    const live = !m.resolved && pm.endTs > t
    if (mine || (live && pm.poolUsdc >= MIN_POOL_USDC && readable(pm.question))) out.push(pm)
  })
  const rank = (m: PmMarket) => (m.myYes + m.myNo > 0 ? 0 : FEATURED.includes(m.pubkey) ? 1 : 2)
  return out.sort((a, b) => rank(a) - rank(b) || b.poolUsdc - a.poolUsdc).slice(0, 40)
}

export async function usdcBalance(owner: PublicKey) {
  try {
    const r = await conn.getTokenAccountBalance(getAssociatedTokenAddressSync(MUSDC, owner))
    return Number(r.value.uiAmount ?? 0)
  } catch {
    return 0
  }
}

export async function solBalance(owner: PublicKey) {
  return (await conn.getBalance(owner)) / 1e9
}

/** 1,000 test mUSDC, once per wallet per hour (pm-AMM's public devnet faucet). */
export async function faucet(owner: PublicKey) {
  const r = await fetch(FAUCET, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ wallet: owner.toBase58() }) })
  const j = await r.json().catch(() => ({}))
  if (r.status === 429) throw new Error('Faucet already used this hour. Try again later.')
  if (!r.ok || !j.ok) throw new Error(j.error || `Faucet failed (${r.status}).`)
  return j.amount as number
}

function signer(wallet: InjectedWallet) {
  const provider = new AnchorProvider(conn, wallet as any, { commitment: 'confirmed' })
  return PmAmmClient.fromProvider(provider, PM_PROGRAM, MUSDC)
}

function friendly(e: unknown): Error {
  const m = (e as Error)?.message || String(e)
  if (/6007|SlippageExceeded/.test(m)) return new Error('Price moved before your bet landed. Try again.')
  // SPL token program: custom error 0x1 is "insufficient funds" (not enough mUSDC)
  if (/insufficient funds|custom program error: 0x1\b/i.test(m) && !/lamports|prior credit/i.test(m)) return new Error('Not enough mUSDC (or devnet SOL for fees). Use the faucets first.')
  return new Error(friendlyMessage(e))
}

/** Buy YES or NO with mUSDC. Returns tokens received (each pays 1 mUSDC if it wins). */
export async function buyPm(wallet: InjectedWallet, market: string, yes: boolean, usdc: number) {
  if (!(usdc > 0)) throw new Error('Enter an amount above 0.')
  const pk = new PublicKey(market)
  try {
    const client = signer(wallet)
    const m = await client.fetchMarket(pk)
    if (!m) throw new Error('Market not found.')
    const dir = yes ? 'usdcToYes' : 'usdcToNo'
    const raw = Math.round(usdc * 1e6)
    const q = quoteSwap(m, dir, raw)
    const sig = await client.send.swap(pk, dir, raw, minOutput(q, 200))
    const held = loadHeld()
    held[market] = { spent: (held[market]?.spent ?? 0) + usdc }
    saveHeld(held)
    return { tokens: q.out / 1e6, sig }
  } catch (e) {
    throw friendly(e)
  }
}

/** Redeem winning tokens after the creator resolves the market. Returns mUSDC paid out. */
export async function claimPm(wallet: InjectedWallet, m: PmMarket) {
  try {
    const sig = await signer(wallet).send.claimWinnings(new PublicKey(m.pubkey))
    const payout = m.winner === 'yes' ? m.myYes : m.winner === 'no' ? m.myNo : 0
    const held = loadHeld()
    const spent = held[m.pubkey]?.spent ?? 0
    delete held[m.pubkey]
    saveHeld(held)
    return { payout, profit: payout - spent, won: payout > 0, sig }
  } catch (e) {
    throw friendly(e)
  }
}

export const txUrl = (sig: string) => `https://solscan.io/tx/${sig}?cluster=devnet`
