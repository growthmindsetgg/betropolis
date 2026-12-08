// The in-game HUD: floating panels over a full-screen world, like a console game.
// Left: your player plate and hunger meter. Centre: BPOL wallet, rank and streak. Right: wallet, bag, menu.
import { useEffect, useRef, useState } from 'react'
import { Avatar } from '../game/Avatar'
import { HUNGRY, isFed, Player, TRAITS } from '../game/state'

/** BPOL counter that rolls to the new value and pops a "+50" / "-100" when it changes. */
function Coins({ value }: { value: number }) {
  const [shown, setShown] = useState(value)
  const [delta, setDelta] = useState<{ n: number; k: number } | null>(null)
  const from = useRef(value)
  useEffect(() => {
    const start = from.current
    const diff = Math.round(value - start)
    from.current = value
    if (!diff) return
    setDelta({ n: diff, k: Date.now() })
    const t0 = performance.now()
    const dur = Math.min(900, 250 + Math.abs(diff) * 2)
    let raf = 0
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / dur)
      setShown(start + (value - start) * (1 - (1 - k) ** 3))
      if (k < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    const clear = setTimeout(() => setDelta(null), 1400)
    return () => {
      cancelAnimationFrame(raf)
      clearTimeout(clear)
      setShown(value)
    }
  }, [value])
  return (
    <span className="coins">
      <strong key={`n${delta?.k ?? 0}`} className={delta ? (delta.n > 0 ? 'pop up' : 'pop down') : ''}>{Math.round(shown).toLocaleString()}</strong>
      {delta && (
        <em key={`d${delta.k}`} className={delta.n > 0 ? 'up' : 'down'} aria-hidden>
          {delta.n > 0 ? '+' : ''}
          {delta.n.toLocaleString()}
        </em>
      )}
    </span>
  )
}

export function Hud({
  player,
  rank,
  walletLabel,
  onConnect,
  onBuy,
  onBag,
  onNewCharacter,
}: {
  player: Player
  rank: number
  walletLabel: string | null
  onConnect: () => void
  onBuy: () => void
  onBag: (tab: 'wear' | 'food') => void
  onNewCharacter: () => void
}) {
  const [menu, setMenu] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!menu) return
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !menuRef.current?.contains(e.target as Node)) setMenu(false)
    }
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', close)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', close)
    }
  }, [menu])

  const hunger = Math.round(player.hunger ?? 80)
  const fog = hunger < HUNGRY
  const fed = isFed(player)
  const mood = fog ? 'Brain fog' : fed ? 'Fed' : hunger < 50 ? 'Peckish' : 'Hunger'

  return (
    <header className="ghud">
      <div className="ghud-left">
        <button className="plate" onClick={() => onBag('wear')} title="Your bag (I)">
          <span className="plate-face">
            <Avatar look={player.look} size={58} />
            <b className="plate-rank" aria-label={`Rank ${rank}`}>#{rank}</b>
          </span>
          <span className="plate-text">
            <strong>{player.name}</strong>
            <em>{TRAITS[player.trait].name}</em>
          </span>
        </button>
        <button className={`meter-btn${fog ? ' fog' : fed ? ' fed' : hunger < 50 ? ' mid' : ''}`} onClick={() => onBag('food')} title="Hunger: open your food">
          <span className="meter-icon" aria-hidden>{fog ? '😵' : fed ? '😋' : '🍔'}</span>
          <span className="meter-track" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={hunger} aria-label={`${mood} ${hunger} of 100`}>
            <i style={{ width: `${hunger}%` }} />
            <span>{mood}</span>
          </span>
        </button>
      </div>

      <div className="ghud-mid">
        <div className="pill wallet-pill" title="BPOL, the city currency">
          <span className="coin" aria-hidden>B</span>
          <Coins value={player.cash} />
          <button className="plus" onClick={onBuy} aria-label="Buy BPOL with SOL" title="Buy BPOL with SOL">+</button>
        </div>
        <div className="pill small-pill" title="Win streak">
          <span aria-hidden>🔥</span>
          <strong>{player.stats.streak}</strong>
        </div>
      </div>

      <div className="ghud-right">
        {walletLabel ? (
          <span className="pill chain-pill" title="Connected to Solana devnet">
            <i aria-hidden />
            {walletLabel}
          </span>
        ) : (
          <button className="gbtn purple" onClick={onConnect} aria-label="Connect wallet">Connect<span className="long"> wallet</span></button>
        )}
        <button className="round-btn" onClick={() => onBag('wear')} aria-label="Your bag (I)" title="Your bag (I)">
          <span aria-hidden>🎒</span>
          <kbd>I</kbd>
        </button>
        <div className="menu-wrap" ref={menuRef}>
          <button className="round-btn" onClick={() => setMenu((m) => !m)} aria-label="Menu" aria-expanded={menu} title="Menu">
            <span aria-hidden>☰</span>
          </button>
          {menu && (
            <div className="menu-pop" role="menu">
              <button role="menuitem" className="danger" onClick={() => (setMenu(false), onNewCharacter())}>
                New character
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
