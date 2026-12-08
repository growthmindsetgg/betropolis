// BPOL: the Betropolis city currency. Bought with SOL at a fixed rate; spent on clothes, cars and homes;
// earned by winning markets. Prototype: the SOL payment is a real devnet transfer to the city treasury,
// and the BPOL balance is kept by the game (an on-chain BPOL token is a Phase 2 item).
export const BPOL_PER_SOL = 10_000 // 0.001 SOL = 10 BPOL
export const MIN_SOL = 0.001
export const PACKS = [0.001, 0.01, 0.1, 0.5, 1] // SOL
export const BPOL_PER_USDC_PROFIT = 100 // market winnings in test mUSDC pay this much BPOL per 1 mUSDC profit

// Team devnet treasury (public address). Override with VITE_BPOL_TREASURY.
export const TREASURY = (import.meta.env.VITE_BPOL_TREASURY as string | undefined) || '4aAbnreFu4aWVodMrYVrjLGcWUZJQzSmxSD3s16fffPT'

export const bpolFor = (sol: number) => Math.floor(sol * BPOL_PER_SOL + 1e-9)
export const fmtBpol = (n: number) => `${Math.round(n).toLocaleString()} BPOL`
