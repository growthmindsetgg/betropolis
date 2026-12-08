// Devnet client for programs/betropolis. Active only when VITE_PROGRAM_ID is set and
// app/src/chain/idl.json exists (export it from Solana Playground after deploying).
import { AnchorProvider, BN, Idl, Program } from '@coral-xyz/anchor'
import { Connection, LAMPORTS_PER_SOL, PublicKey, SystemProgram } from '@solana/web3.js'
import type { ChainClient, Challenge, ChallengeState, Market } from './types'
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
const u64le = (n: BN) => n.toArrayLike(Uint8Array as any, 'le', 8) as Uint8Array

export class AnchorClient implements ChainClient {
  mode = 'devnet' as const
  private conn = new Connection(RPC, 'confirmed')
  private program: any
  private me: PublicKey
  constructor(private wallet: InjectedWallet) {
    this.me = wallet.publicKey
    const provider = new AnchorProvider(this.conn, wallet as any, { commitment: 'confirmed' })
    this.program = new Program({ ...(IDL as Idl), address: PROGRAM_ID! } as Idl, provider)
  }
  private pda(seeds: (Uint8Array | Buffer)[]) {
    return PublicKey.findProgramAddressSync(seeds, this.program.programId)[0]
  }
  address() {
    return this.me.toBase58()
  }
  async balance() {
    return (await this.conn.getBalance(this.me)) / LAMPORTS_PER_SOL
  }

  async listMarkets(): Promise<Market[]> {
    const all = await this.program.account.market.all()
    const posKeys = all.map((a: any) => this.pda([Buffer.from('position'), a.publicKey.toBuffer(), this.me.toBuffer()]))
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
  }
  async createMarket(question: string, closeTs: number) {
    const id = new BN(Date.now())
    const market = this.pda([Buffer.from('market'), this.me.toBuffer(), u64le(id)])
    await this.program.methods
      .createMarket(id, question, new BN(closeTs))
      .accountsPartial({ market, authority: this.me, systemProgram: SystemProgram.programId })
      .rpc()
  }
  async placeBet(m: Market, side: boolean, s: number) {
    const market = new PublicKey(m.pubkey!)
    const position = this.pda([Buffer.from('position'), market.toBuffer(), this.me.toBuffer()])
    await this.program.methods
      .placeBet(side, lamports(s))
      .accountsPartial({ market, position, bettor: this.me, systemProgram: SystemProgram.programId })
      .rpc()
  }
  async resolveMarket(m: Market, outcome: boolean) {
    await this.program.methods.resolveMarket(outcome).accountsPartial({ market: new PublicKey(m.pubkey!), authority: this.me }).rpc()
  }
  async claim(m: Market) {
    const market = new PublicKey(m.pubkey!)
    const position = this.pda([Buffer.from('position'), market.toBuffer(), this.me.toBuffer()])
    const before = await this.conn.getBalance(this.me)
    await this.program.methods.claim().accountsPartial({ market, position, bettor: this.me }).rpc()
    const after = await this.conn.getBalance(this.me)
    return Math.max(0, (after - before + 5000) / LAMPORTS_PER_SOL) // add back the tx fee
  }

  async listChallenges(): Promise<Challenge[]> {
    const all = await this.program.account.challenge.all()
    const me = this.me.toBase58()
    return all.map((a: any) => {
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
  }
  async createChallenge(terms: string, stake: number, opponent: string | null) {
    if (!ARBITER) throw new Error('Set VITE_ARBITER to the wallet that settles bar challenges.')
    const id = new BN(Date.now())
    const challenge = this.pda([Buffer.from('challenge'), this.me.toBuffer(), u64le(id)])
    await this.program.methods
      .createChallenge(id, terms, lamports(stake), opponent ? new PublicKey(opponent) : null, new PublicKey(ARBITER))
      .accountsPartial({ challenge, challenger: this.me, systemProgram: SystemProgram.programId })
      .rpc()
  }
  async acceptChallenge(c: Challenge) {
    await this.program.methods
      .acceptChallenge()
      .accountsPartial({ challenge: new PublicKey(c.pubkey!), opponent: this.me, systemProgram: SystemProgram.programId })
      .rpc()
  }
  async settleChallenge(c: Challenge, challengerWon: boolean) {
    const winner = new PublicKey(challengerWon ? c.challenger : c.opponent!)
    await this.program.methods.settleChallenge(challengerWon).accountsPartial({ challenge: new PublicKey(c.pubkey!), arbiter: this.me, winner }).rpc()
  }
  async cancelChallenge(c: Challenge) {
    await this.program.methods.cancelChallenge().accountsPartial({ challenge: new PublicKey(c.pubkey!), challenger: this.me }).rpc()
  }
}
