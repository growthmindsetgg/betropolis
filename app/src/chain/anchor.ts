// Devnet client for programs/betropolis (live at PROGRAM_ID, IDL in app/src/chain/idl.json).
// Loaded lazily once a wallet connects. Accounts come from ./pdas, which scripts/check-devnet.ts
// verifies against the real devnet accounts and by simulating every instruction.
import { AnchorProvider, BN, Idl, Program } from '@coral-xyz/anchor'
import { Connection, LAMPORTS_PER_SOL, PublicKey } from '@solana/web3.js'
import { friendly, NO_SOL } from './errors'
import { ixAccounts } from './pdas'
import { balanceChanged } from './rpc'
import type { ChainClient, Challenge, ChallengeState, Market } from './types'
import { payoutFor } from './types'
import type { InjectedWallet } from './wallet'

const idlModules = import.meta.glob('./idl.json', { eager: true }) as Record<string, { default: Idl }>
export const IDL: Idl | null = idlModules['./idl.json']?.default ?? null
// Deployed to devnet on Dec 8, 2026 (programs/betropolis). Override with VITE_PROGRAM_ID.
export const PROGRAM_ID = (import.meta.env.VITE_PROGRAM_ID as string | undefined) || '3JZLP2dzfkKQVgzxuLpH95KzczaxUqSiVPaLpiq5XtXC'
const RPC = (import.meta.env.VITE_RPC_URL as string | undefined) || 'https://api.devnet.solana.com'
// Team devnet arbiter that settles bar challenges. Override with VITE_ARBITER.
const ARBITER = (import.meta.env.VITE_ARBITER as string | undefined) || '35JnBgk3TtBfvXwt9qb8GUP3E8numRgrsowyahBGfxQj'
export const onChainReady = Boolean(PROGRAM_ID && IDL)

const sol = (lamports: BN | number) => Number(lamports.toString()) / LAMPORTS_PER_SOL
const lamports = (s: number) => new BN(Math.round(s * LAMPORTS_PER_SOL))
const MAX_TEXT = 120 // bytes, as in the program
const RENT_AND_FEES = 0.004 // SOL: a new account's rent (at most ~0.0027) plus fees

function pubkey(s: string, what: string) {
  try {
    return new PublicKey(s.trim())
  } catch {
    throw new Error(`${what} is not a valid Solana wallet address.`)
  }
}

export class AnchorClient implements ChainClient {
  mode = 'devnet' as const
  private conn = new Connection(RPC, 'confirmed')
  private program: any
  private pid: PublicKey
  private me: PublicKey
  constructor(private wallet: InjectedWallet) {
    this.me = wallet.publicKey
    const provider = new AnchorProvider(this.conn, wallet as any, { commitment: 'confirmed' })
    this.program = new Program({ ...(IDL as Idl), address: PROGRAM_ID! } as Idl, provider)
    this.pid = this.program.programId
  }
  address() {
    return this.me.toBase58()
  }
  async balance() {
    try {
      return (await this.conn.getBalance(this.me)) / LAMPORTS_PER_SOL
    } catch (e) {
      throw friendly(e)
    }
  }
  /** Fail early, with a clear message, instead of a wallet popup that is doomed to fail. */
  private async need(solAmount: number) {
    const have = await this.balance()
    if (have < solAmount + RENT_AND_FEES) throw new Error(have < 0.001 ? NO_SOL : `Not enough devnet SOL: you have ${have.toFixed(3)}, this needs about ${(solAmount + RENT_AND_FEES).toFixed(3)}. Tap "Get devnet SOL" in the top bar.`)
  }
  /** Run a transaction: one-line errors, and the top bar balance refreshes afterwards. */
  private async tx<T>(fn: () => Promise<T>): Promise<T> {
    if (!this.wallet.publicKey || !this.wallet.publicKey.equals(this.me)) throw new Error('Your wallet account changed. Reconnect it from the top bar.')
    try {
      return await fn()
    } catch (e) {
      throw friendly(e)
    } finally {
      balanceChanged()
    }
  }
  private text(s: string, what: string) {
    const t = s.trim()
    if (!t) throw new Error(`Write the ${what} first.`)
    if (new TextEncoder().encode(t).length > MAX_TEXT) throw new Error(`The ${what} is too long (120 characters max).`)
    return t
  }

  async listMarkets(): Promise<Market[]> {
    try {
      const all = await this.program.account.market.all()
      const posKeys = all.map((a: any) => ixAccounts.placeBet(this.pid, a.publicKey, this.me).position)
      const positions = posKeys.length ? await this.program.account.position.fetchMultiple(posKeys) : []
      return all
        .map((a: any, i: number) => {
          const m = a.account
          const p = positions[i]
          return {
            id: m.marketId.toString(),
            pubkey: a.publicKey.toBase58(),
            question: m.question,
            closeTs: Number(m.closeTs.toString()),
            yesPool: sol(m.yesPool),
            noPool: sol(m.noPool),
            resolved: m.resolved,
            outcome: m.outcome ?? null,
            isAuthority: m.authority.equals(this.me),
            myYes: p ? sol(p.yesAmount) : 0,
            myNo: p ? sol(p.noAmount) : 0,
            claimed: p ? p.claimed : false,
          } as Market
        })
        .sort((a: Market, b: Market) => Number(a.resolved) - Number(b.resolved) || a.closeTs - b.closeTs)
    } catch (e) {
      throw friendly(e)
    }
  }
  async createMarket(question: string, closeTs: number) {
    const q = this.text(question, 'question')
    await this.need(0)
    const id = new BN(Date.now())
    await this.tx(() => this.program.methods.createMarket(id, q, new BN(closeTs)).accountsPartial(ixAccounts.createMarket(this.pid, this.me, id.toString())).rpc())
  }
  async placeBet(m: Market, side: boolean, s: number) {
    if (!(s > 0)) throw new Error('Enter an amount above 0.')
    await this.need(s)
    const market = new PublicKey(m.pubkey!)
    await this.tx(() => this.program.methods.placeBet(side, lamports(s)).accountsPartial(ixAccounts.placeBet(this.pid, market, this.me)).rpc())
  }
  async resolveMarket(m: Market, outcome: boolean) {
    await this.tx(() => this.program.methods.resolveMarket(outcome).accountsPartial(ixAccounts.resolveMarket(new PublicKey(m.pubkey!), this.me)).rpc())
  }
  async claim(m: Market) {
    const market = new PublicKey(m.pubkey!)
    const before = await this.conn.getBalance(this.me).catch(() => null)
    await this.tx(() => this.program.methods.claim().accountsPartial(ixAccounts.claim(this.pid, market, this.me)).rpc())
    const after = await this.conn.getBalance(this.me).catch(() => null)
    // the program pays out exactly what the pool math says; fall back to it if the RPC is slow
    if (before == null || after == null) return payoutFor(m)
    return Math.max(0, (after - before + 5000) / LAMPORTS_PER_SOL) // add back the tx fee
  }

  async listChallenges(): Promise<Challenge[]> {
    try {
      const all = await this.program.account.challenge.all()
      const me = this.me.toBase58()
      return all
        .map((a: any) => {
          const c = a.account
          const state = Object.keys(c.state)[0] as ChallengeState
          const challenger = c.challenger.toBase58()
          const opponent = c.opponent ? c.opponent.toBase58() : null
          return {
            id: c.challengeId.toString(),
            pubkey: a.publicKey.toBase58(),
            terms: c.terms,
            stake: sol(c.stake),
            challenger,
            opponent,
            state,
            winnerIsChallenger: null,
            iAmChallenger: challenger === me,
            iAmOpponent: opponent === me,
            iAmArbiter: c.arbiter.toBase58() === me,
          } as Challenge
        })
        .sort((a: Challenge, b: Challenge) => Number(b.id) - Number(a.id)) // newest first
    } catch (e) {
      throw friendly(e)
    }
  }
  async createChallenge(terms: string, stake: number, opponent: string | null) {
    if (!ARBITER) throw new Error('Set VITE_ARBITER to the wallet that settles bar challenges.')
    const t = this.text(terms, 'bet')
    if (!(stake > 0)) throw new Error('Enter a stake above 0.')
    const arbiter = pubkey(ARBITER, 'The referee (VITE_ARBITER)')
    const opp = opponent?.trim() ? pubkey(opponent, 'The opponent') : null
    if (arbiter.equals(this.me)) throw new Error("You are the bar's referee wallet, so you can't challenge anyone. Switch to another wallet.")
    if (opp?.equals(this.me)) throw new Error("You can't challenge yourself. Paste your opponent's wallet address, or leave it blank.")
    if (opp?.equals(arbiter)) throw new Error("The referee can't be your opponent. Pick another wallet.")
    await this.need(stake)
    const id = new BN(Date.now())
    await this.tx(() => this.program.methods.createChallenge(id, t, lamports(stake), opp, arbiter).accountsPartial(ixAccounts.createChallenge(this.pid, this.me, id.toString())).rpc())
  }
  async acceptChallenge(c: Challenge) {
    if (c.iAmChallenger) throw new Error("You can't accept your own challenge.")
    if (c.iAmArbiter) throw new Error("The referee can't take a side. Switch to another wallet.")
    await this.need(c.stake)
    await this.tx(() => this.program.methods.acceptChallenge().accountsPartial(ixAccounts.acceptChallenge(new PublicKey(c.pubkey!), this.me)).rpc())
  }
  async settleChallenge(c: Challenge, challengerWon: boolean) {
    const winner = new PublicKey(challengerWon ? c.challenger : c.opponent!)
    await this.tx(() => this.program.methods.settleChallenge(challengerWon).accountsPartial(ixAccounts.settleChallenge(new PublicKey(c.pubkey!), this.me, winner)).rpc())
  }
  async cancelChallenge(c: Challenge) {
    await this.tx(() => this.program.methods.cancelChallenge().accountsPartial(ixAccounts.cancelChallenge(new PublicKey(c.pubkey!), this.me)).rpc())
  }
}
