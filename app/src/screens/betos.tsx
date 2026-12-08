// BetOS 95 building blocks: a deck that shows one market card at a time, a bet ticket driven by
// keys (Y / N side, 1 to 5 stake chips, Enter confirm), a "BET PLACED" stamp, and Brain fog static.
import { ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { typing } from '../game/input'

/** One card at a time. A / D or arrows flip, swipe flips on touch (a swipe never bets). */
export function Deck<T>({
  items,
  keyOf,
  render,
  empty,
}: {
  items: T[]
  keyOf: (t: T) => string
  render: (t: T, nav: { next: () => void }) => ReactNode
  empty: ReactNode
}) {
  const [i, setI] = useState(0)
  const [dir, setDir] = useState(1)
  const n = items.length
  const idx = n ? Math.min(i, n - 1) : 0
  const go = useCallback(
    (d: number) => {
      if (n < 2) return
      setDir(d)
      setI((x) => (Math.min(x, n - 1) + d + n) % n)
    },
    [n],
  )
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (typing(e) || e.repeat) return
      if (e.code === 'KeyA' || e.key === 'ArrowLeft') (e.preventDefault(), go(-1))
      else if (e.code === 'KeyD' || e.key === 'ArrowRight') (e.preventDefault(), go(1))
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [go])
  const down = useRef<number | null>(null)
  if (!n) return <div className="deck empty">{empty}</div>
  const item = items[idx]
  return (
    <div className="deck">
      <div className="deck-row">
        <button className="b95 deck-arrow" onClick={() => go(-1)} disabled={n < 2} aria-label="Previous card">◀</button>
        <div
          className={`card-slot from-${dir > 0 ? 'right' : 'left'}`}
          key={keyOf(item)}
          onPointerDown={(e) => (down.current = e.pointerType === 'touch' ? e.clientX : null)}
          onPointerUp={(e) => {
            if (down.current == null) return
            const dx = e.clientX - down.current
            down.current = null
            if (Math.abs(dx) > 60) go(dx < 0 ? 1 : -1)
          }}
        >
          {render(item, { next: () => go(1) })}
        </div>
        <button className="b95 deck-arrow" onClick={() => go(1)} disabled={n < 2} aria-label="Next card">▶</button>
      </div>
      <p className="deck-count">
        {idx + 1} / {n} <span>A / D to flip</span>
      </p>
    </div>
  )
}

/** Crowd odds bar, or TV static while you have Brain fog (you can still call, blind). */
export function OddsBar({ yes, fog }: { yes: number; fog?: boolean }) {
  if (fog)
    return (
      <div className="odds95 static" aria-label="Crowd odds hidden by Brain fog">
        <span>BRAIN FOG · eat something to see the odds</span>
      </div>
    )
  const y = Math.min(99, Math.max(1, Math.round(yes * 100)))
  return (
    <div className="odds95" aria-label={`${y}% Yes`}>
      <div className="yes" style={{ width: `${y}%` }}>YES {y}%</div>
      <div className="no">NO {100 - y}%</div>
    </div>
  )
}

/**
 * The bet ticket on the visible card. Y / N pick a side, 1 to 5 pick a stake chip, Enter confirms.
 * `payout(side, stake)` is what you get back if that side wins. Chips above `max` are off (Brain fog halves it).
 */
export function Ticket({
  chips,
  max,
  unit,
  fog,
  busy,
  payout,
  onConfirm,
  onPlaced,
}: {
  chips: number[]
  max: number
  unit: string
  fog?: boolean
  busy?: boolean
  payout: (side: 'yes' | 'no', stake: number) => number | null
  onConfirm: (side: 'yes' | 'no', stake: number) => Promise<boolean>
  onPlaced?: () => void
}) {
  const [side, setSide] = useState<'yes' | 'no' | null>(null)
  const ok = chips.filter((c) => c <= max + 1e-9)
  const [stake, setStake] = useState(ok[Math.min(1, ok.length - 1)] ?? chips[0])
  const [stamp, setStamp] = useState(false)
  const lock = useRef(false) // busy lands a render late; this stops a quick second Enter from betting twice
  const confirm = useCallback(async () => {
    if (!side || busy || stamp || lock.current || stake > max + 1e-9) return
    lock.current = true
    let ok = false
    try {
      ok = await onConfirm(side, stake)
    } finally {
      lock.current = false
    }
    if (ok) {
      setStamp(true)
      setTimeout(() => {
        setStamp(false)
        setSide(null)
        onPlaced?.()
      }, 1300)
    }
  }, [side, busy, stamp, stake, max, onConfirm, onPlaced])
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (typing(e) || e.repeat) return
      if (e.code === 'KeyY') setSide('yes')
      else if (e.code === 'KeyN') setSide('no')
      else if (/^Digit[1-5]$/.test(e.code)) {
        const c = chips[Number(e.code.slice(5)) - 1]
        if (c != null && c <= max + 1e-9) setStake(c)
      } else if (e.key === 'Enter' && side) (e.preventDefault(), confirm())
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [chips, max, side, confirm])
  const win = side ? payout(side, stake) : null
  return (
    <div className="ticket">
      <div className="sides">
        <button className={`b95 big yes${side === 'yes' ? ' on' : ''}`} aria-pressed={side === 'yes'} onClick={() => setSide('yes')}>
          YES <kbd>Y</kbd>
        </button>
        <button className={`b95 big no${side === 'no' ? ' on' : ''}`} aria-pressed={side === 'no'} onClick={() => setSide('no')}>
          NO <kbd>N</kbd>
        </button>
      </div>
      <div className="chips" role="radiogroup" aria-label={`Stake in ${unit}`}>
        {chips.map((c, i) => (
          <button
            key={c}
            role="radio"
            aria-checked={stake === c}
            className={`b95 chip${stake === c ? ' on' : ''}`}
            disabled={c > max + 1e-9}
            title={c > max + 1e-9 ? 'Brain fog halves your maximum stake' : undefined}
            onClick={() => setStake(c)}
          >
            <kbd>{i + 1}</kbd> {c} {unit}
          </button>
        ))}
      </div>
      <p className="slip">
        {side ? (
          <>
            Stake <b>{stake} {unit}</b> on <b>{side.toUpperCase()}</b>
            {win != null && !fog && <> · if {side.toUpperCase()} wins you get <b>{win.toFixed(win < 10 ? 3 : 1)} {unit}</b></>}
            {fog && <> · payout hidden by Brain fog</>}
          </>
        ) : (
          'Pick a side: Y or N'
        )}
      </p>
      <button className="b95 confirm" disabled={!side || busy || stamp} onClick={confirm}>
        {busy ? 'SIGNING…' : 'CONFIRM'} <kbd>Enter</kbd>
      </button>
      {stamp && <div className="stamp" aria-live="assertive">BET PLACED</div>}
    </div>
  )
}
