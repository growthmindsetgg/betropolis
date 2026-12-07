export interface Market {
  id: string // u64 as string
  pubkey?: string
  question: string
  closeTs: number // unix seconds
  yesPool: number // SOL
  noPool: number // SOL
  resolved: boolean
  outcome: boolean | null
  isAuthority: boolean
  myYes: number
  myNo: number
  claimed: boolean
}

export type ChallengeState = 'open' | 'accepted' | 'settled' | 'cancelled'
export interface Challenge {
  id: string
  pubkey?: string
  terms: string
  stake: number // SOL, each side
  challenger: string // display name or address
  opponent: string | null
  state: ChallengeState
  winnerIsChallenger: boolean | null
  iAmChallenger: boolean
  iAmOpponent: boolean
  iAmArbiter: boolean
}

export interface ChainClient {
  mode: 'simulation' | 'devnet'
  address(): string | null
  balance(): Promise<number>
  listMarkets(): Promise<Market[]>
  createMarket(question: string, closeTs: number): Promise<void>
  placeBet(m: Market, side: boolean, sol: number): Promise<void>
  resolveMarket(m: Market, outcome: boolean): Promise<void>
  claim(m: Market): Promise<number> // payout SOL
  listChallenges(): Promise<Challenge[]>
  createChallenge(terms: string, stake: number, opponent: string | null): Promise<void>
  acceptChallenge(c: Challenge): Promise<void>
  settleChallenge(c: Challenge, challengerWon: boolean): Promise<void>
  cancelChallenge(c: Challenge): Promise<void>
}

export function payoutFor(m: Market): number {
  if (!m.resolved || m.outcome === null) return 0
  const stake = m.outcome ? m.myYes : m.myNo
  const winPool = m.outcome ? m.yesPool : m.noPool
  const total = m.yesPool + m.noPool
  if (winPool === 0) return m.myYes + m.myNo // refund
  return (stake * total) / winPool
}
