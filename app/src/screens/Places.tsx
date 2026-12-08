import { useCallback, useEffect, useState } from 'react'
import type { ChainClient, Challenge } from '../chain/types'
import { Avatar, CarSprite, HatIcon } from '../game/Avatar'
import { CARS, CENTRE_RANK, Dispatch, HATS, maxChallengeSol, OUTFITS, Player, priceFor, RIVALS, TRAITS } from '../game/state'
import { ShopRoom, type ShopRoomId } from './ShopRoom'

export function Shell({ title, onLeave, children, room }: { title: string; onLeave: () => void; children: React.ReactNode; room?: ShopRoomId }) {
  // the 3D interior behind the panel; until it is ready (or if WebGL fails) the panel keeps its flat look
  const [roomState, setRoomState] = useState<'wait' | 'ok' | 'fail'>('wait')
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onLeave()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onLeave])
  return (
    <>
      {room && roomState !== 'fail' && <ShopRoom id={room} onReady={() => setRoomState('ok')} onFail={() => setRoomState('fail')} />}
      <div className={room && roomState === 'ok' ? 'place has-room' : 'place'} role="dialog" aria-label={title}>
        <header className="place-head">
          <h2>{title}</h2>
          <button className="btn" onClick={onLeave} autoFocus>Leave <kbd>Esc</kbd></button>
        </header>
        {children}
      </div>
    </>
  )
}

function useBuy(player: Player, dispatch: Dispatch) {
  const [msg, setMsg] = useState<string | null>(null)
  const buy = (base: number, name: string, patch: Partial<Player>) => {
    const price = priceFor(player, base)
    if (player.cash < price) return setMsg(`${name} costs ${price.toLocaleString()} BPOL. You have ${player.cash.toLocaleString()} BPOL. Top up at the BPOL exchange (+ BPOL in the top bar).`)
    dispatch({ type: 'patch', patch: { ...patch, cash: player.cash - price } })
    setMsg(`Bought ${name} for ${price.toLocaleString()} BPOL.`)
  }
  return { msg, buy }
}

export function Clothing({ player, dispatch, onLeave }: { player: Player; dispatch: Dispatch; onLeave: () => void }) {
  const { msg, buy } = useBuy(player, dispatch)
  const wear = (patch: Partial<Player['look']>) => dispatch({ type: 'patch', patch: { look: { ...player.look, ...patch } } })
  return (
    <Shell title="Threads clothing" onLeave={onLeave} room="clothing">
      <div className="shop">
        <div className="mirror small"><Avatar look={player.look} size={240} /></div>
        <div className="shelf">
          {player.trait === 'baller' && <p className="meta">Baller discount: 15% off every price.</p>}
          {msg && <p className="toast" role="status">{msg}</p>}
          <h3>Outfits</h3>
          <div className="grid">
            {OUTFITS.filter((o) => !o.starter).map((o) => {
              const owned = player.outfits.includes(o.id)
              return (
                <div key={o.id} className="item panel" data-pick={o.id}>
                  <Avatar look={{ ...player.look, outfit: o.id, hat: 'none' }} size={110} />
                  <strong>{o.name}</strong>
                  {owned ? (
                    <button className="btn small" disabled={player.look.outfit === o.id} onClick={() => wear({ outfit: o.id })}>{player.look.outfit === o.id ? 'Wearing' : 'Wear'}</button>
                  ) : (
                    <button className="btn small primary" onClick={() => buy(o.price, o.name, { outfits: [...player.outfits, o.id], look: { ...player.look, outfit: o.id } })}>{priceFor(player, o.price).toLocaleString()} BPOL</button>
                  )}
                </div>
              )
            })}
          </div>
          <h3>Hats</h3>
          <div className="grid">
            {HATS.map((h) => {
              const owned = player.hats.includes(h.id)
              return (
                <div key={h.id} className="item panel" data-pick={h.id}>
                  <HatIcon hat={h.id} width={84} />
                  <strong>{h.name}</strong>
                  {owned ? (
                    <button className="btn small" disabled={player.look.hat === h.id} onClick={() => wear({ hat: h.id })}>{player.look.hat === h.id ? 'Wearing' : 'Wear'}</button>
                  ) : (
                    <button className="btn small primary" onClick={() => buy(h.price, h.name, { hats: [...player.hats, h.id], look: { ...player.look, hat: h.id } })}>{priceFor(player, h.price).toLocaleString()} BPOL</button>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </Shell>
  )
}

export function Dealership({ player, dispatch, onLeave }: { player: Player; dispatch: Dispatch; onLeave: () => void }) {
  const { msg, buy } = useBuy(player, dispatch)
  return (
    <Shell title="Island Motors" onLeave={onLeave} room="dealership">
      {msg && <p className="toast" role="status">{msg}</p>}
      <p className="meta">Your car parks outside your house. Buying a new one trades in the old one for nothing, so choose well.</p>
      <div className="grid cars">
        {CARS.map((c) => (
          <div key={c.id} className="item panel" data-pick={c.id}>
            <CarSprite carId={c.id} width={160} />
            <strong>{c.name}</strong>
            {player.car === c.id ? (
              <span className="meta">Parked at home</span>
            ) : (
              <button className="btn primary" onClick={() => buy(c.price, c.name, { car: c.id })}>Buy for {priceFor(player, c.price).toLocaleString()} BPOL</button>
            )}
          </div>
        ))}
      </div>
    </Shell>
  )
}

const short = (a: string) => (a.length > 16 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a)

export function Bar({ player, client, dispatch, onLeave }: { player: Player; client: ChainClient; dispatch: Dispatch; onLeave: () => void }) {
  const sim = client.mode === 'simulation'
  const max = maxChallengeSol(player)
  const [list, setList] = useState<Challenge[]>([])
  const [opp, setOpp] = useState(sim ? RIVALS[0].name : '')
  const [terms, setTerms] = useState('BTC closes above $100k on Friday. I say yes.')
  const [stake, setStake] = useState('0.5')
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(() => client.listChallenges().then(setList).catch((e) => setMsg({ text: e.message, bad: true })), [client])
  useEffect(() => {
    refresh()
    window.addEventListener('btp-chain', refresh)
    return () => window.removeEventListener('btp-chain', refresh)
  }, [refresh])
  // practice duels are called by a neutral referee: count the result when it lands
  useEffect(() => {
    const onDuel = (e: Event) => {
      const won = (e as CustomEvent<{ won: boolean }>).detail.won
      dispatch({ type: 'betResult', won })
      setMsg({ text: won ? 'The referee called it for you. You took the pot!' : 'The referee called it for your rival. Better luck next round.', bad: !won })
    }
    window.addEventListener('btp-duel', onDuel)
    return () => window.removeEventListener('btp-duel', onDuel)
  }, [dispatch])

  const run = async (fn: () => Promise<string>) => {
    setBusy(true)
    setMsg(null)
    try {
      setMsg({ text: await fn() })
      await refresh()
    } catch (e) {
      setMsg({ text: (e as Error).message, bad: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Shell title="The Dive bar" onLeave={onLeave} room="bar">
      <div className="bar">
        <form
          className="panel challenge-form"
          onSubmit={(e) => {
            e.preventDefault()
            const s = parseFloat(stake)
            if (!(s > 0) || s > max) return setMsg({ text: `Stake between 0.01 and ${max} SOL. ${player.trait === 'gambler' ? '' : 'Gamblers can go up to 5 SOL.'}`, bad: true })
            run(async () => {
              await client.createChallenge(terms, s, opp.trim() || null)
              dispatch({ type: 'call' })
              return `Challenge sent. ${s} SOL is locked in escrow until it's settled.`
            })
          }}
        >
          <h3>Challenge someone</h3>
          <p className="meta">
            {sim
              ? 'Practice duel with play money. Connect a wallet (top bar) for a real on-chain escrow on Solana devnet.'
              : 'Both stakes go into an on-chain escrow on Solana devnet (free test SOL, no real value). A neutral referee wallet settles it.'}
          </p>
          <label className="field">
            <span>{sim ? 'Opponent' : 'Opponent wallet (blank = anyone can accept)'}</span>
            {sim ? (
              <select value={opp} onChange={(e) => setOpp(e.target.value)}>
                {RIVALS.map((r) => <option key={r.name}>{r.name}</option>)}
              </select>
            ) : (
              <input value={opp} onChange={(e) => setOpp(e.target.value)} placeholder="Wallet address" />
            )}
          </label>
          <label className="field">
            <span>The bet</span>
            <input value={terms} maxLength={120} onChange={(e) => setTerms(e.target.value)} />
          </label>
          <label className="field">
            <span>Stake each (max {max} SOL{player.trait === 'gambler' ? ', Gambler' : ''})</span>
            <input type="number" min="0.01" step="any" max={max} value={stake} onChange={(e) => setStake(e.target.value)} />
          </label>
          <button className="btn primary" disabled={busy}>Lock stake and challenge</button>
          {msg && <p className={msg.bad ? 'toast bad' : 'toast'} role="status">{msg.text}</p>}
        </form>

        <div className="challenges">
          <h3>Open tabs</h3>
          {list.length === 0 && <p className="meta">No challenges yet. Pick someone and put your SOL where your mouth is.</p>}
          {list.map((c) => (
            <article key={c.id} className={`panel challenge ${c.state}`}>
              <p><strong>{short(c.challenger)}</strong> vs <strong>{c.opponent ? short(c.opponent) : 'anyone'}</strong> · {c.stake} SOL each</p>
              <p>{c.terms}</p>
              <p className="meta">
                {c.state === 'open' && 'Waiting for the opponent to match the stake'}
                {c.state === 'accepted' && `Pot of ${(c.stake * 2).toFixed(2)} SOL in escrow`}
                {c.state === 'settled' && (c.winnerIsChallenger == null ? 'Settled' : `Settled: ${c.winnerIsChallenger ? short(c.challenger) : short(c.opponent ?? '')} took the pot`)}
                {c.state === 'cancelled' && 'Cancelled and refunded'}
              </p>
              <div className="bet-row">
                {c.state === 'open' && c.iAmChallenger && <button className="btn small" disabled={busy} onClick={() => run(async () => (await client.cancelChallenge(c), 'Challenge cancelled. Stake refunded.'))}>Cancel</button>}
                {c.state === 'open' && !c.iAmChallenger && (!c.opponent || c.iAmOpponent) && (
                  <button className="btn small primary" disabled={busy} onClick={() => run(async () => (await client.acceptChallenge(c), 'Accepted. Both stakes are in escrow.'))}>Match {c.stake} SOL</button>
                )}
                {c.state === 'accepted' && c.iAmArbiter && (
                  <>
                    <span className="meta">Settle:</span>
                    {(['challenger', 'opponent'] as const).map((side) => (
                      <button
                        key={side}
                        className="btn small"
                        disabled={busy}
                        onClick={() =>
                          run(async () => {
                            const challengerWon = side === 'challenger'
                            await client.settleChallenge(c, challengerWon)
                            const mine = c.iAmChallenger || c.iAmOpponent
                            if (mine) dispatch({ type: 'betResult', won: challengerWon === c.iAmChallenger })
                            return `Settled. ${short(challengerWon ? c.challenger : c.opponent ?? '')} wins ${(c.stake * 2).toFixed(2)} SOL.`
                          })
                        }
                      >
                        {short(side === 'challenger' ? c.challenger : c.opponent ?? '')} won
                      </button>
                    ))}
                  </>
                )}
              </div>
            </article>
          ))}
        </div>
      </div>
    </Shell>
  )
}

export interface Row { name: string; wealth: number; accuracy: number; streak: number; you?: boolean }

export function Leaderboard({ rows, onLeave }: { rows: Row[]; onLeave: () => void }) {
  const [sort, setSort] = useState<'wealth' | 'accuracy' | 'streak'>('wealth')
  const sorted = [...rows].sort((a, b) => b[sort] - a[sort])
  return (
    <Shell title="Leaderboard" onLeave={onLeave}>
      <p className="meta">The top {CENTRE_RANK} by wealth get the keys to the city centre.</p>
      <div className="chips" role="tablist">
        {(['wealth', 'accuracy', 'streak'] as const).map((k) => (
          <button key={k} className="chip" role="tab" aria-selected={sort === k} aria-pressed={sort === k} onClick={() => setSort(k)}>
            {k === 'wealth' ? 'Wealth' : k === 'accuracy' ? 'Accuracy' : 'Best streak'}
          </button>
        ))}
      </div>
      <table className="board panel">
        <thead>
          <tr><th>#</th><th>Player</th><th>Wealth</th><th>Accuracy</th><th>Best streak</th></tr>
        </thead>
        <tbody>
          {sorted.map((r, i) => (
            <tr key={r.name} className={r.you ? 'you' : ''}>
              <td>{i + 1}</td>
              <td>{r.name}{r.you && ' (you)'}</td>
              <td>{Math.round(r.wealth).toLocaleString()} BPOL</td>
              <td>{Math.round(r.accuracy * 100)}%</td>
              <td>{r.streak}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Shell>
  )
}

export function Centre({ player, unlocked, rank, onLeave }: { player: Player; unlocked: boolean; rank: number; onLeave: () => void }) {
  return (
    <Shell title="City centre" onLeave={onLeave}>
      {unlocked ? (
        <div className="panel centre">
          <Avatar look={player.look} size={180} />
          <div>
            <h3>Welcome to the penthouse district, {player.name}.</h3>
            <p>You're ranked #{rank}. City-centre apartments, hotels and the high-roller lounge open in the next build.</p>
            <p className="meta">Trait: {TRAITS[player.trait].name}</p>
          </div>
        </div>
      ) : (
        <div className="panel centre locked">
          <h3>The gate stays shut.</h3>
          <p>You're ranked #{rank} by wealth. Reach the top {CENTRE_RANK} to get in: win markets on your PC, take bets at the bar, and keep your streak alive.</p>
        </div>
      )}
    </Shell>
  )
}
