import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { onChainReady } from './chain/config'
import { resetSim, SimClient } from './chain/sim'
import type { ChainClient } from './chain/types'
import { connectWallet, InjectedWallet } from './chain/wallet'
import { Avatar } from './game/Avatar'
import { ACHIEVEMENTS, CENTRE_RANK, HUNGRY, isFed, itemValue, Player, rivalsNow, TRAITS, usePlayer } from './game/state'
import { CARRY_KEY, carryFrom } from './screens/Creator'
import { PENDING_KEY } from './game/bpol'
import { typing } from './game/input'
import { BagTab, Inventory } from './screens/Inventory'
import { CornerMart, WagieBurger } from './screens/Food'
import { Arena } from './screens/Arena'
import { LIVE, parseEvent, resultFor } from './game/arena'
import { preloadHumans } from './iso/glbCharacter'

preloadHumans()
import { City, Place } from './screens/City'
import { Creator } from './screens/Creator'
import { Markets } from './screens/Markets'

const Exchange = lazy(() => import('./screens/Exchange'))
import { Bar, Centre, Clothing, Dealership, Leaderboard, Row } from './screens/Places'
import { Room } from './screens/Room'

type Screen = 'room' | 'city' | Place

function rowsFor(p: Player): Row[] {
  const you: Row = {
    name: p.name,
    wealth: p.cash + itemValue(p),
    accuracy: p.stats.resolved ? p.stats.won / p.stats.resolved : 0,
    streak: p.stats.bestStreak,
    you: true,
  }
  return [you, ...rivalsNow().map((r) => ({ name: r.name, wealth: r.wealth, accuracy: r.accuracy, streak: r.streak }))]
}

export default function App() {
  const [player, dispatch] = usePlayer()
  const [screen, setScreen] = useState<Screen>('room')
  const [pc, setPc] = useState(false)
  const [exchange, setExchange] = useState(false)
  const [wallet, setWallet] = useState<{ name: string; provider: InjectedWallet } | null>(null)
  const [walletErr, setWalletErr] = useState<string | null>(null)
  const [bag, setBag] = useState<BagTab | null>(null)
  const [banner, setBanner] = useState<{ name: string; reward: number; k: number } | null>(null)

  const alive = !!player
  // a BPOL purchase that timed out last time: check it again on chain and credit it if it landed
  useEffect(() => {
    if (!alive || !localStorage.getItem(PENDING_KEY)?.includes('sig')) return
    import('./screens/Exchange').then((m) => m.checkPending(dispatch)).catch(() => {})
  }, [alive, dispatch])

  // Arena bets pay out when their live event ends, wherever you are (you can't dodge a loss by leaving)
  const arenaBets = player?.arenaBets
  useEffect(() => {
    if (!arenaBets?.length) return
    const settle = () => {
      const now = Date.now()
      for (const b of arenaBets) {
        if (parseEvent(b.id).start + LIVE > now) continue
        const r = resultFor(b.id)
        dispatch({ type: 'arenaSettle', id: b.id, payout: b.pick === r.winner ? Math.floor(b.stake * r.odds[b.pick]) : 0, now })
      }
    }
    settle()
    const id = setInterval(settle, 3000)
    return () => clearInterval(id)
  }, [arenaBets, dispatch])

  // hunger ticks while you play (and catches up gently when you come back)
  useEffect(() => {
    if (!alive) return
    const tick = () => dispatch({ type: 'tick', now: Date.now() })
    tick()
    const id = setInterval(tick, 20_000)
    return () => clearInterval(id)
  }, [alive, dispatch])

  // achievements: unlock anything newly earned and celebrate it
  useEffect(() => {
    if (!player) return
    for (const a of ACHIEVEMENTS) {
      if (a.check && !player.achievements?.[a.id] && a.check(player)) {
        dispatch({ type: 'unlock', id: a.id, reward: a.reward, now: Date.now() })
        setBanner({ name: a.name, reward: a.reward, k: Date.now() })
        break // one at a time; the next render picks up the rest
      }
    }
  }, [player, dispatch])
  useEffect(() => {
    if (!banner) return
    const id = setTimeout(() => setBanner(null), 3800)
    return () => clearTimeout(id)
  }, [banner])

  // I opens the bag anywhere (the bag closes itself)
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (typing(e) || bag || pc || exchange) return
      if (e.code === 'KeyI') setBag('wear')
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [bag, pc, exchange])

  const sim = useMemo(() => (player ? new SimClient(player.name) : null), [player?.name]) // eslint-disable-line react-hooks/exhaustive-deps
  // the devnet client (Anchor + web3.js) is a separate chunk, fetched only once a wallet connects
  const [chain, setChain] = useState<ChainClient | null>(null)
  useEffect(() => {
    setChain(null)
    if (!(onChainReady && wallet)) return
    let live = true
    import('./chain/anchor').then((m) => live && setChain(new m.AnchorClient(wallet.provider)))
    return () => {
      live = false
    }
  }, [wallet])
  const client: ChainClient | null = player ? (chain ?? sim) : null

  const rows = useMemo(() => (player ? rowsFor(player) : []), [player])
  const rank = useMemo(() => [...rows].sort((a, b) => b.wealth - a.wealth).findIndex((r) => r.you) + 1, [rows])
  const unlocked = rank > 0 && rank <= CENTRE_RANK
  const enter = useCallback((p: Place) => setScreen(p === 'home' ? 'room' : p), [])

  if (!player || !client) return <Creator dispatch={dispatch} />

  const connect = async () => {
    setWalletErr(null)
    try {
      setWallet(await connectWallet())
    } catch (e) {
      setWalletErr((e as Error).message)
    }
  }
  const leave = () => setScreen('city')

  return (
    <div className="app">
      <header className="hud">
        <div className="hud-me">
          <Avatar look={player.look} size={44} />
          <div>
            <strong>{player.name}</strong>
            <span>{TRAITS[player.trait].name}</span>
          </div>
        </div>
        <div className="hud-stat"><span>BPOL</span><strong>{player.cash.toLocaleString()}</strong></div>
        <button className="btn small primary" onClick={() => setExchange(true)} title="Buy BPOL with SOL">+ BPOL</button>
        <div className="hud-stat"><span>Rank</span><strong>#{rank}</strong></div>
        <div className="hud-stat"><span>Streak</span><strong>{player.stats.streak}</strong></div>
        <button className={`hud-hunger${(player.hunger ?? 80) < HUNGRY ? ' low' : ''}${isFed(player) ? ' fed' : ''}`} onClick={() => setBag('food')} title="Hunger: open your food">
          <span>{(player.hunger ?? 80) < HUNGRY ? 'Brain fog' : isFed(player) ? 'Fed' : 'Hunger'}</span>
          <i><b style={{ width: `${Math.round(player.hunger ?? 80)}%` }} /></i>
        </button>
        <button className="btn small" onClick={() => setBag('wear')} title="Your bag (I)">🎒 Bag</button>
        <span className="grow" />
        {wallet ? (
          <span className="mode devnet">{wallet.name} · {wallet.provider.publicKey.toBase58().slice(0, 4)}… · devnet</span>
        ) : (
          <button className="btn small" onClick={connect}>Connect wallet</button>
        )}
        <button
          className="btn small ghost"
          onClick={() => {
            const bal = Math.floor(player.cash).toLocaleString()
            if (
              confirm(
                `Start over with a new character?

Your look, trait, clothes, car, food and stats on this device will be erased.

Your ${bal} BPOL (including any you bought with SOL) carries over to the new character, and so do your trophies and today's shift. You do not get another starting 2,000 BPOL or trophy rewards again.`,
              )
            ) {
              localStorage.setItem(CARRY_KEY, JSON.stringify(carryFrom(player)))
              resetSim()
              dispatch({ type: 'reset' })
              setScreen('room')
            }
          }}
        >
          New character
        </button>
      </header>
      {walletErr && <p className="toast bad" role="alert">{walletErr}</p>}

      <main className="stage">
        {screen === 'room' && <Room player={player} dispatch={dispatch} openPC={() => setPc(true)} goOutside={() => setScreen('city')} openInventory={(t) => setBag(t ?? 'wear')} paused={pc || !!bag || exchange || !!player.fainted} />}
        {/* the city stays alive (frozen and blurred) behind a place's panel, so walking out is instant */}
        {screen !== 'room' && <City player={player} centreUnlocked={unlocked} enter={enter} active={screen === 'city'} />}
        {screen !== 'room' && screen !== 'city' && (
          <div className="place-layer">
            {screen === 'clothing' && <Clothing player={player} dispatch={dispatch} onLeave={leave} />}
            {screen === 'dealership' && <Dealership player={player} dispatch={dispatch} onLeave={leave} />}
            {screen === 'bar' && <Bar player={player} client={client} dispatch={dispatch} onLeave={leave} />}
            {screen === 'leaderboard' && <Leaderboard rows={rows} onLeave={leave} />}
            {screen === 'centre' && <Centre player={player} unlocked={unlocked} rank={rank} onLeave={leave} />}
            {screen === 'burger' && <WagieBurger player={player} dispatch={dispatch} onLeave={leave} />}
            {screen === 'mart' && <CornerMart player={player} dispatch={dispatch} onLeave={leave} />}
            {screen === 'arena' && <Arena player={player} dispatch={dispatch} onLeave={leave} />}
          </div>
        )}
      </main>

      {exchange && (
        <Suspense fallback={null}>
          <Exchange player={player} dispatch={dispatch} wallet={wallet?.provider ?? null} onConnect={connect} onClose={() => setExchange(false)} />
        </Suspense>
      )}
      {player.fainted && (
        <div className="pc-overlay" role="alertdialog" aria-label="You fainted">
          <div className="pc-monitor clinic">
            <h2>🏥 You fainted</h2>
            <p>You ran out of food and passed out on the street. You woke up at the island clinic.</p>
            <p>
              Clinic bill: <strong>{player.fainted.fee.toLocaleString()} BPOL</strong> (never more than 100). They gave you a snack, but eat a proper meal soon.
            </p>
            <button
              className="btn primary"
              autoFocus
              onClick={() => {
                dispatch({ type: 'woke' })
                setScreen('room')
              }}
            >
              Walk home
            </button>
          </div>
        </div>
      )}
      {bag && <Inventory player={player} dispatch={dispatch} atHome={screen === 'room'} tab={bag} onClose={() => setBag(null)} />}
      {banner && (
        <div key={banner.k} className="achv-banner" role="status">
          <span>🏆</span>
          <div>
            <em>Achievement unlocked</em>
            <strong>{banner.name}</strong>
          </div>
          <b>+{banner.reward.toLocaleString()} BPOL</b>
        </div>
      )}
      {pc && <Markets client={client} player={player} dispatch={dispatch} wallet={wallet?.provider ?? null} onConnect={connect} onClose={() => setPc(false)} />}
    </div>
  )
}
