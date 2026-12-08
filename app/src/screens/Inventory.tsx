import { useEffect, useState } from 'react'
import { Avatar, CarSprite, HatIcon } from '../game/Avatar'
import {
  ACHIEVEMENTS, CARS, Dispatch, FOODS, FoodId, HATS, HUNGRY, isFed, ItemKind, OUTFITS, Player, RECIPES, resaleValue, TRAITS, withDefaults,
} from '../game/state'

export type BagTab = 'wear' | 'food' | 'rides' | 'trophies'

/** The bag: everything you own, wear it, eat it, cook it, and your trophy shelf. */
export function Inventory({ player: raw, dispatch, atHome, tab: start = 'wear', onClose }: { player: Player; dispatch: Dispatch; atHome: boolean; tab?: BagTab; onClose: () => void }) {
  const player = withDefaults(raw)
  const [tab, setTab] = useState<BagTab>(start)
  const [toast, setToast] = useState<string | null>(null)
  useEffect(() => {
    const k = (e: KeyboardEvent) => (e.key === 'Escape' || e.code === 'KeyI') && (e.preventDefault(), onClose())
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => setToast(null), 2600)
    return () => clearTimeout(id)
  }, [toast])

  const sell = (kind: ItemKind, id: string, name: string) => {
    const v = resaleValue(kind, id)
    if (!confirm(`Sell ${name} for ${v.toLocaleString()} BPOL? Items resell at half the shop price.`)) return
    dispatch({ type: 'sell', kind, id })
    setToast(`Sold ${name} for ${v.toLocaleString()} BPOL.`)
  }
  const sellable = [
    ...player.outfits
      .filter((id) => id !== player.look.outfit && (OUTFITS.find((o) => o.id === id)?.price ?? 0) > 0)
      .map((id) => ({ kind: 'outfit' as ItemKind, id, name: OUTFITS.find((o) => o.id === id)!.name })),
    ...player.hats.map((id) => ({ kind: 'hat' as ItemKind, id, name: HATS.find((h) => h.id === id)!.name })),
  ]
  const wear = (patch: Partial<Player['look']>) => dispatch({ type: 'patch', patch: { look: { ...player.look, ...patch } } })
  const food = Object.entries(player.food!).filter(([, n]) => n > 0) as [FoodId, number][]
  const hunger = Math.round(player.hunger!)
  const unlocked = player.achievements!

  const TABS: [BagTab, string, number][] = [
    ['wear', 'Wear', player.outfits.length + player.hats.length],
    ['food', 'Food', food.reduce((a, [, n]) => a + n, 0)],
    ['rides', 'Rides', player.car ? 1 : 0],
    ['trophies', 'Trophies', Object.keys(unlocked).length],
  ]

  return (
    <div className="bag-overlay" role="dialog" aria-label="Your bag" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="bag">
        <aside className="bag-me">
          <div className="bag-portrait"><Avatar look={player.look} size={170} /></div>
          <strong className="bag-name">{player.name}</strong>
          <span className="bag-trait">{TRAITS[player.trait].name}</span>
          <div className="meter" aria-label={`Hunger ${hunger} of 100`}>
            <span>Hunger</span>
            <i><b style={{ width: `${hunger}%` }} className={hunger < HUNGRY ? 'low' : hunger < 50 ? 'mid' : ''} /></i>
            <em>{hunger}</em>
          </div>
          {hunger < HUNGRY && <p className="bag-warn">Brain fog: you can't read the crowd odds. Eat something.</p>}
          {isFed(player) && <p className="bag-good">Fed: winnings feel sweeter.</p>}
          <dl className="bag-stats">
            <div><dt>BPOL</dt><dd>{player.cash.toLocaleString()}</dd></div>
            <div><dt>Shift streak</dt><dd>{player.shift!.streak} day{player.shift!.streak === 1 ? '' : 's'}</dd></div>
            <div><dt>Bets won</dt><dd>{player.stats.won} / {player.stats.resolved}</dd></div>
          </dl>
        </aside>

        <section className="bag-main">
          <header className="bag-head">
            <nav className="bag-tabs" role="tablist">
              {TABS.map(([id, label, n]) => (
                <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
                  {label} <em>{n}</em>
                </button>
              ))}
            </nav>
            <button className="btn small" onClick={onClose}>Close <kbd>I</kbd></button>
          </header>
          {toast && <p className="toast" role="status">{toast}</p>}

          {tab === 'wear' && (
            <div className="slots">
              {player.outfits.map((id) => {
                const o = OUTFITS.find((x) => x.id === id)!
                const on = player.look.outfit === id
                return (
                  <button key={id} className={`slot${on ? ' on' : ''}`} onClick={() => wear({ outfit: id })} aria-pressed={on}>
                    <Avatar look={{ ...player.look, outfit: id, hat: 'none' }} size={86} />
                    <strong>{o.name}</strong>
                    <span>{on ? 'Wearing' : 'Wear'}</span>
                  </button>
                )
              })}
              <button className={`slot${player.look.hat === 'none' ? ' on' : ''}`} onClick={() => wear({ hat: 'none' })} aria-pressed={player.look.hat === 'none'}>
                <span className="slot-icon">🙅</span>
                <strong>No hat</strong>
                <span>{player.look.hat === 'none' ? 'Wearing' : 'Wear'}</span>
              </button>
              {player.hats.map((id) => {
                const on = player.look.hat === id
                return (
                  <button key={id} className={`slot${on ? ' on' : ''}`} onClick={() => wear({ hat: id })} aria-pressed={on}>
                    <HatIcon hat={id} width={72} />
                    <strong>{HATS.find((h) => h.id === id)!.name}</strong>
                    <span>{on ? 'Wearing' : 'Wear'}</span>
                  </button>
                )
              })}
              <p className="meta wide">More clothes at Threads, on the shopping street.</p>
              {sellable.length > 0 && (
                <div className="sell-list wide">
                  <strong>Sell</strong> <span className="meta">(half the shop price; take off an outfit to sell it)</span>
                  {sellable.map((it) => (
                    <button key={it.kind + it.id} className="btn small ghost" onClick={() => sell(it.kind, it.id, it.name)}>
                      {it.name} · {resaleValue(it.kind, it.id).toLocaleString()} BPOL
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'food' && (
            <>
              <div className="slots">
                {food.length === 0 && <p className="meta wide">Nothing to eat. Buy groceries at the Corner Mart or a meal at Wagie Burger. Every shift comes with a free staff burger.</p>}
                {food.map(([id, n]) => {
                  const f = FOODS[id]
                  return (
                    <button
                      key={id}
                      className="slot"
                      onClick={() => {
                        dispatch({ type: 'eat', id, now: Date.now() })
                        setToast(`Nom. +${f.hunger} hunger${f.fed ? ', and you feel Fed' : ''}.`)
                      }}
                    >
                      <span className="slot-icon">{f.icon}</span>
                      <b className="slot-count">x{n}</b>
                      <strong>{f.name}</strong>
                      <span>Eat · +{f.hunger}</span>
                    </button>
                  )
                })}
              </div>
              <h3 className="bag-sub">Cook at home</h3>
              <p className="meta">{atHome ? 'Your kitchen is right here.' : 'Go home to cook. Cooking gets far more food out of your groceries than eating them raw.'}</p>
              <div className="recipes">
                {RECIPES.map((r) => {
                  const f = FOODS[r.out]
                  const can = Object.entries(r.needs).every(([id, k]) => (player.food![id] ?? 0) >= k!)
                  return (
                    <div key={r.out} className="recipe">
                      <span className="slot-icon">{f.icon}</span>
                      <div>
                        <strong>{f.name}</strong> <span className="meta">+{f.hunger} hunger, Fed</span>
                        <p className="meta">
                          {Object.entries(r.needs).map(([id, k]) => (
                            <span key={id} className={(player.food![id] ?? 0) >= k! ? 'have' : 'need'}>{FOODS[id as FoodId].icon} {FOODS[id as FoodId].name} </span>
                          ))}
                        </p>
                      </div>
                      <button
                        className="btn small primary"
                        disabled={!atHome || !can}
                        onClick={() => {
                          dispatch({ type: 'cook', out: r.out })
                          setToast(`You cooked ${f.name}. Let him cook.`)
                        }}
                      >
                        Cook
                      </button>
                    </div>
                  )
                })}
              </div>
            </>
          )}

          {tab === 'rides' && (
            <div className="slots">
              {player.car ? (
                <div className="slot on wide-slot">
                  <CarSprite carId={player.car} width={150} />
                  <strong>{CARS.find((c) => c.id === player.car)?.name}</strong>
                  <span>Parked by your home. Press F next to it.</span>
                  <button className="btn small ghost" onClick={() => sell('car', player.car!, CARS.find((c) => c.id === player.car)?.name ?? 'your car')}>
                    Sell for {resaleValue('car', player.car).toLocaleString()} BPOL
                  </button>
                </div>
              ) : (
                <p className="meta wide">No ride yet. Island Motors sells cars from 800 BPOL.</p>
              )}
            </div>
          )}

          {tab === 'trophies' && (
            <div className="trophies">
              {ACHIEVEMENTS.map((a) => {
                const got = unlocked[a.id]
                return (
                  <div key={a.id} className={`trophy${got ? ' got' : ''}${a.soon ? ' soon' : ''}`}>
                    <span className="trophy-icon">{got ? '🏆' : a.soon ? '🔒' : '⬜'}</span>
                    <div>
                      <strong>{a.name}</strong>
                      <p>{a.how}</p>
                      <em>{got ? `Unlocked · +${a.reward.toLocaleString()} BPOL` : a.soon ? `Coming ${a.soon}` : `+${a.reward.toLocaleString()} BPOL`}</em>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
