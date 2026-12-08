import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { onChainReady } from './chain/config'
import { resetSim, SimClient } from './chain/sim'
import type { ChainClient } from './chain/types'
import { connectWallet, InjectedWallet } from './chain/wallet'
import { Avatar } from './game/Avatar'
import { CENTRE_RANK, itemValue, Player, RIVALS, TRAITS, usePlayer } from './game/state'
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
  return [you, ...RIVALS.map((r) => ({ name: r.name, wealth: r.wealth, accuracy: r.accuracy, streak: r.streak }))]
}

export default function App() {
  const [player, dispatch] = usePlayer()
  const [screen, setScreen] = useState<Screen>('room')
  const [pc, setPc] = useState(false)
  const [exchange, setExchange] = useState(false)
  const [wallet, setWallet] = useState<{ name: string; provider: InjectedWallet } | null>(null)
  const [walletErr, setWalletErr] = useState<string | null>(null)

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
        <span className="grow" />
        {wallet ? (
          <span className="mode devnet">{wallet.name} · {wallet.provider.publicKey.toBase58().slice(0, 4)}… · devnet</span>
        ) : (
          <button className="btn small" onClick={connect}>Connect wallet</button>
        )}
        <button
          className="btn small ghost"
          onClick={() => {
            if (confirm('Start over with a new character? Your progress on this device will be erased.')) {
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
        {screen === 'room' && <Room player={player} dispatch={dispatch} openPC={() => setPc(true)} goOutside={() => setScreen('city')} />}
        {/* the city stays alive (frozen and blurred) behind a place's panel, so walking out is instant */}
        {screen !== 'room' && <City player={player} centreUnlocked={unlocked} enter={enter} active={screen === 'city'} />}
        {screen !== 'room' && screen !== 'city' && (
          <div className="place-layer">
            {screen === 'clothing' && <Clothing player={player} dispatch={dispatch} onLeave={leave} />}
            {screen === 'dealership' && <Dealership player={player} dispatch={dispatch} onLeave={leave} />}
            {screen === 'bar' && <Bar player={player} client={client} dispatch={dispatch} onLeave={leave} />}
            {screen === 'leaderboard' && <Leaderboard rows={rows} onLeave={leave} />}
            {screen === 'centre' && <Centre player={player} unlocked={unlocked} rank={rank} onLeave={leave} />}
          </div>
        )}
      </main>

      {exchange && (
        <Suspense fallback={null}>
          <Exchange player={player} dispatch={dispatch} wallet={wallet?.provider ?? null} onConnect={connect} onClose={() => setExchange(false)} />
        </Suspense>
      )}
      {pc && <Markets client={client} player={player} dispatch={dispatch} wallet={wallet?.provider ?? null} onConnect={connect} onClose={() => setPc(false)} />}
    </div>
  )
}
