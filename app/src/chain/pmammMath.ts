// pm-AMM quote math, adapted from the official helper
// https://predict-pm-amm.dev/helpers/pm-amm-helpers.ts ("copy this file into your project").
// On-chain reserves are stored as of lastAccrualTs; every swap accrues first, so we rescale
// to "now" before pricing or quoting. Quoting raw stored reserves fails with SlippageExceeded.
import type { MarketAccount, SwapDirection } from '@pm-amm/sdk'
import { capitalPhi, i80f48ToNumber, phi } from '@pm-amm/sdk/math'

const FEE_BPS = 200 // 2% on the USDC leg
const Z_CLAMP = 5.9

export interface MarketState {
  x: number
  y: number
  lEff: number
  price: number // YES probability 0..1
  secondsLeft: number
  expired: boolean
  resolved: boolean
  winner: 'yes' | 'no' | null
}

const nowSecs = () => Math.floor(Date.now() / 1000)

export function marketState(m: MarketAccount, now = nowSecs()): MarketState {
  const endTs = m.endTs.toNumber()
  const lZero = i80f48ToNumber(m.lZero)
  const secondsLeft = Math.max(endTs - now, 0)
  const lEff = lZero * Math.sqrt(Math.max(endTs - now, 1))
  const lLast = lZero * Math.sqrt(Math.max(endTs - m.lastAccrualTs.toNumber(), 1))
  const scale = lLast > 0 ? lEff / lLast : 0
  const x = i80f48ToNumber(m.reserveYes) * scale
  const y = i80f48ToNumber(m.reserveNo) * scale
  const winner = m.winningSide === 1 ? 'yes' : m.winningSide === 2 ? 'no' : null
  const price = winner ? (winner === 'yes' ? 1 : 0) : lEff > 0 ? capitalPhi((y - x) / lEff) : 0.5
  return { x, y, lEff, price, secondsLeft, expired: secondsLeft === 0, resolved: m.resolved, winner }
}

const base = (u: number) => u * capitalPhi(u) + phi(u)

function solveU(f: (u: number) => number, target: number, increasing: boolean): number {
  let lo = -40
  let hi = 40
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2
    const v = f(mid)
    if (increasing ? v < target : v > target) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}
const xFromY = (y: number, L: number) => y - L * solveU(base, y / L, true)
const yFromX = (x: number, L: number) => x + solveU((v) => base(v) - v, x / L, false) * L

function curveOut(s: MarketState, dir: SwapDirection, dIn: number): number {
  const { x, y, lEff: L } = s
  const clampZ = (z: number) => Math.max(-Z_CLAMP, Math.min(Z_CLAMP, z))
  switch (dir) {
    case 'usdcToYes':
      return dIn + (x - xFromY(y + dIn, L))
    case 'usdcToNo':
      return dIn + (y - yFromX(x + dIn, L))
    case 'yesToUsdc':
      return y - L * base(clampZ((y - x - dIn) / L))
    case 'noToUsdc': {
      const z = clampZ((y - x + dIn) / L)
      return x - L * (base(z) - z)
    }
    case 'yesToNo':
      return y - yFromX(x + dIn, L)
    case 'noToYes':
      return x - xFromY(y + dIn, L)
  }
}

export interface SwapQuote {
  out: number // raw 6-dp units received, net of fee
  fee: number
  avgPrice: number
}

export function quoteSwap(m: MarketAccount, direction: SwapDirection, amountIn: number, now = nowSecs()): SwapQuote {
  const s = marketState(m, now)
  if (s.resolved || s.expired) throw new Error('This market is closed for trading.')
  const usdcIn = direction === 'usdcToYes' || direction === 'usdcToNo'
  const usdcOut = direction === 'yesToUsdc' || direction === 'noToUsdc'
  const feeIn = usdcIn ? Math.floor((amountIn * FEE_BPS) / 10_000) : 0
  const gross = Math.max(Math.floor(curveOut(s, direction, amountIn - feeIn)), 0)
  const feeOut = usdcOut ? Math.floor((gross * FEE_BPS) / 10_000) : 0
  const out = gross - feeOut
  return { out, fee: feeIn + feeOut, avgPrice: amountIn > 0 ? out / amountIn : 0 }
}

export function minOutput(q: SwapQuote, slippageBps = 100): number {
  return Math.floor((q.out * (10_000 - slippageBps)) / 10_000)
}
