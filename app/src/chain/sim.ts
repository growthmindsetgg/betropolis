// Local simulation of the on-chain program, used until VITE_PROGRAM_ID + IDL are configured.
// Same rules as programs/betropolis (parimutuel markets, 2-sided escrow) so the UI behaves identically.
import type { ChainClient, Challenge, Market } from './types'
import { payoutFor } from './types'

interface SimState {
  balance: number
  nextId: number
  markets: (Omit<Market, 'myYes' | 'myNo' | 'claimed' | 'isAuthority'> & { mine?: boolean })[]
  positions: Record<string, { yes: number; no: number; claimed: boolean }>
  challenges: Omit<Challenge, 'iAmChallenger' | 'iAmOpponent' | 'iAmArbiter'>[]
}

const KEY = 'btp_sim_chain_v1'
const day = 86400
const now = () => Math.floor(Date.now() / 1000)

function seed(): SimState {
  const t = now()
  return {
    balance: 5,
    nextId: 10,
    markets: [
      { id: '1', question: 'Will BTC close this week higher than it opened?', closeTs: t + 3 * day, yesPool: 42.5, noPool: 31.2, resolved: false, outcome: null },
      { id: '2', question: 'Will SOL outperform BTC this month?', closeTs: t + 24 * day, yesPool: 18.4, noPool: 27.9, resolved: false, outcome: null },
      { id: '3', question: 'Will ETH outperform BTC this week?', closeTs: t + 5 * day, yesPool: 9.1, noPool: 12.6, resolved: false, outcome: null },
      { id: '4', question: 'Will the Fed cut rates at the December meeting?', closeTs: t + 10 * day, yesPool: 55.0, noPool: 20.3, resolved: false, outcome: null },
    ],
    positions: {},
    challenges: [],
  }
}

function load(): SimState {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return JSON.parse(raw)
  } catch {}
  return seed()
}

export class SimClient implements ChainClient {
  mode = 'simulation' as const
  private s = load()
  constructor(private me: string) {}
  private save() {
    localStorage.setItem(KEY, JSON.stringify(this.s))
  }
  private spend(sol: number) {
    if (sol <= 0) throw new Error('Enter an amount above 0 SOL.')
    if (sol > this.s.balance + 1e-9) throw new Error(`Not enough SOL. You have ${this.s.balance.toFixed(2)} SOL.`)
    this.s.balance -= sol
  }
  address() {
    return 'sim-wallet'
  }
  async balance() {
    return this.s.balance
  }
  async listMarkets(): Promise<Market[]> {
    // you only resolve markets you created; the city's own markets resolve themselves when they close,
    // with odds that follow their pools (so betting the long shot and resolving it yourself is gone)
    let changed = false
    for (const m of this.s.markets) {
      const mine = m.mine ?? Number(m.id) >= 10
      if (!mine && !m.resolved && now() >= m.closeTs) {
        const total = m.yesPool + m.noPool
        m.resolved = true
        m.outcome = rand(m.id) < (total ? m.yesPool / total : 0.5)
        changed = true
      }
    }
    if (changed) this.save()
    return this.s.markets.map((m) => {
      const p = this.s.positions[m.id] ?? { yes: 0, no: 0, claimed: false }
      return { ...m, isAuthority: m.mine ?? Number(m.id) >= 10, myYes: p.yes, myNo: p.no, claimed: p.claimed }
    })
  }
  async createMarket(question: string, closeTs: number) {
    if (!question.trim()) throw new Error('Write a question for the market.')
    this.s.markets.unshift({ id: String(this.s.nextId++), question: question.slice(0, 120), closeTs, yesPool: 0, noPool: 0, resolved: false, outcome: null, mine: true })
    this.save()
  }
  async placeBet(m: Market, side: boolean, sol: number) {
    const mk = this.s.markets.find((x) => x.id === m.id)!
    if (mk.resolved || now() >= mk.closeTs) throw new Error('This market is closed for betting.')
    this.spend(sol)
    side ? (mk.yesPool += sol) : (mk.noPool += sol)
    const p = (this.s.positions[m.id] ??= { yes: 0, no: 0, claimed: false })
    side ? (p.yes += sol) : (p.no += sol)
    this.save()
  }
  async resolveMarket(m: Market, outcome: boolean) {
    const mk = this.s.markets.find((x) => x.id === m.id)!
    if (!(mk.mine ?? Number(mk.id) >= 10)) throw new Error('Only the creator can resolve this market.')
    mk.resolved = true
    mk.outcome = outcome
    this.save()
  }
  async claim(m: Market) {
    const p = this.s.positions[m.id]
    if (!p || p.claimed) throw new Error('Nothing to claim on this market.')
    const pay = payoutFor({ ...m, myYes: p.yes, myNo: p.no })
    p.claimed = true
    this.s.balance += pay
    this.save()
    return pay
  }
  async listChallenges(): Promise<Challenge[]> {
    // a neutral NPC referee settles practice bets: you never judge your own bet
    return this.s.challenges.map((c) => ({ ...c, iAmChallenger: c.challenger === this.me, iAmOpponent: c.opponent === this.me, iAmArbiter: false }))
  }
  async createChallenge(terms: string, stake: number, opponent: string | null) {
    if (!terms.trim()) throw new Error('Write what the bet is about.')
    this.spend(stake)
    const id = String(this.s.nextId++)
    this.s.challenges.unshift({ id, terms: terms.slice(0, 120), stake, challenger: this.me, opponent, state: 'open', winnerIsChallenger: null })
    this.save()
    // an NPC rival matches the stake after a beat (stand-in for a second wallet signing accept_challenge),
    // then the referee calls it a few seconds later: a fair coin, the winner takes both stakes
    const step = (fn: (c: SimState['challenges'][number]) => void) => {
      const s = load()
      const c = s.challenges.find((x) => x.id === id)
      if (!c) return
      fn(c)
      localStorage.setItem(KEY, JSON.stringify(s))
      this.s = s
      window.dispatchEvent(new Event('btp-chain'))
    }
    setTimeout(() => step((c) => c.state === 'open' && (c.state = 'accepted')), 1500)
    setTimeout(
      () =>
        step((c) => {
          if (c.state !== 'accepted') return
          const won = Math.random() < 0.5
          c.state = 'settled'
          c.winnerIsChallenger = won
        }),
      6000,
    )
    setTimeout(() => {
      const s = load()
      const c = s.challenges.find((x) => x.id === id)
      if (c?.state === 'settled' && c.winnerIsChallenger && !(c as { paid?: boolean }).paid) {
        ;(c as { paid?: boolean }).paid = true
        s.balance += c.stake * 2
        localStorage.setItem(KEY, JSON.stringify(s))
        this.s = s
        window.dispatchEvent(new CustomEvent('btp-duel', { detail: { won: true } }))
        window.dispatchEvent(new Event('btp-chain'))
      } else if (c?.state === 'settled') window.dispatchEvent(new CustomEvent('btp-duel', { detail: { won: false } }))
    }, 6100)
  }
  async acceptChallenge(c: Challenge) {
    this.spend(c.stake)
    this.s.challenges.find((x) => x.id === c.id)!.state = 'accepted'
    this.save()
  }
  async settleChallenge(c: Challenge, challengerWon: boolean) {
    const ch = this.s.challenges.find((x) => x.id === c.id)!
    if (ch.state !== 'accepted') throw new Error('Only accepted challenges can be settled.')
    ch.state = 'settled'
    ch.winnerIsChallenger = challengerWon
    if ((challengerWon && ch.challenger === this.me) || (!challengerWon && ch.opponent === this.me)) this.s.balance += ch.stake * 2
    this.save()
  }
  async cancelChallenge(c: Challenge) {
    const ch = this.s.challenges.find((x) => x.id === c.id)!
    if (ch.state !== 'open') throw new Error('Only open challenges can be cancelled.')
    ch.state = 'cancelled'
    this.s.balance += ch.stake
    this.save()
  }
}

// deterministic 0..1 from a market id, so a market resolves the same way on every reload
function rand(id: string) {
  let h = 2166136261
  for (const ch of 'btp' + id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  return ((h >>> 0) % 10000) / 10000
}

export function resetSim() {
  localStorage.removeItem(KEY)
}
