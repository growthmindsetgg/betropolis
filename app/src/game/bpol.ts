// BPOL: the Betropolis city currency. Bought with SOL at a fixed rate; spent on clothes, cars and homes;
// earned by winning markets. Prototype: the SOL payment is a real devnet transfer to the city treasury,
// and the BPOL balance is kept by the game (an on-chain BPOL token is a Phase 2 item).
export const BPOL_PER_SOL = 10_000 // 0.001 SOL = 10 BPOL
export const MIN_SOL = 0.001
export const PACKS = [0.001, 0.01, 0.1, 0.5, 1] // SOL

// Winning a market paid in SOL or test mUSDC earns a flat BPOL bounty, capped per UTC day.
// (Paying BPOL in proportion to profit let players mint BPOL from free devnet tokens and wash trades.)
export const WIN_BOUNTY = 50
export const BOUNTIES_PER_DAY = 5
const BOUNTY_KEY = 'btp_bounty_v1'

/** Returns the BPOL to credit for one winning claim (0 once today's cap is used). */
export function takeBounty(): number {
  const day = Math.floor(Date.now() / 86_400_000)
  let b = { day, count: 0 }
  try {
    const raw = JSON.parse(localStorage.getItem(BOUNTY_KEY) || 'null')
    if (raw && raw.day === day) b = raw
  } catch {}
  if (b.count >= BOUNTIES_PER_DAY) return 0
  b.count++
  localStorage.setItem(BOUNTY_KEY, JSON.stringify(b))
  return WIN_BOUNTY
}

// Team devnet treasury (public address). Override with VITE_BPOL_TREASURY.
export const TREASURY = (import.meta.env.VITE_BPOL_TREASURY as string | undefined) || '4aAbnreFu4aWVodMrYVrjLGcWUZJQzSmxSD3s16fffPT'

export const bpolFor = (sol: number) => Math.floor(sol * BPOL_PER_SOL + 1e-9)
export const fmtBpol = (n: number) => `${Math.round(n).toLocaleString()} BPOL`

// SOL payments sent but not yet confirmed (a timeout must never lose BPOL): rechecked on the next game load
export const PENDING_KEY = 'betropolis.bpol.pending'
