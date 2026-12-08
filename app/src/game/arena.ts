// The Arena's live schedule. A horse race starts every 10 minutes (on :00, :10, :20 ...) and a Rooster
// Rumble bout every 10 minutes in between (:05, :15 ...). Each event is live for 2 minutes. Betting on an
// event is open until it starts. The field, odds, winner and the whole show come from a seed made from the
// event id, so everyone sees the same race at the same moment and anyone can join halfway through.
export type ArenaGame = 'race' | 'rumble'
export const PERIOD = 10 * 60_000
export const LIVE = 2 * 60_000
export const EDGE = 0.92 // the house keeps 8%
export const ALL_IN_MIN = 500 // All In and Rugged only count from this stake up

export const HORSES = [
  { name: 'Moon Mission', color: '#9945ff', coat: '#5b3a29' },
  { name: 'Diamond Hooves', color: '#14f195', coat: '#d9c7a6' },
  { name: 'Rug Puller', color: '#ff4f7b', coat: '#2b2b2b' },
  { name: 'Paper Hands', color: '#f2c230', coat: '#f4f1ea' },
  { name: 'Gas Fee', color: '#3e7bfa', coat: '#8a4b2a' },
  { name: 'Wen Lambo', color: '#ff9f43', coat: '#6e4a30' },
]
export const ROOSTERS = ['Sir Clucks', 'Bok Lee', 'Captain Comb', 'El Pollo Loco', 'Nugget Norris', 'Feather Fury']

export interface ArenaEvent { id: string; game: ArenaGame; start: number }

const offset = (g: ArenaGame) => (g === 'race' ? 0 : PERIOD / 2)
/** The next event of a game that you can still bet on (it has not started yet). */
export function nextEvent(game: ArenaGame, now = Date.now()): ArenaEvent {
  const start = Math.ceil((now - offset(game) + 1) / PERIOD) * PERIOD + offset(game)
  return { id: `${game}:${start}`, game, start }
}
/** The event of a game that is live right now, if any. */
export function liveEvent(game: ArenaGame, now = Date.now()): ArenaEvent | null {
  const start = Math.floor((now - offset(game)) / PERIOD) * PERIOD + offset(game)
  return now - start < LIVE ? { id: `${game}:${start}`, game, start } : null
}
export function parseEvent(id: string): ArenaEvent {
  const [game, start] = id.split(':')
  return { id, game: game as ArenaGame, start: Number(start) }
}

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const hash = (s: string) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261)

export interface Race { probs: number[]; odds: number[]; winner: number; finish: number[]; wobble: number[] }
export function raceFor(id: string): Race {
  const r = rng(hash(id))
  const w = HORSES.map(() => 0.4 + r() * 1.6)
  const sum = w.reduce((a, b) => a + b, 0)
  const probs = w.map((x) => x / sum)
  let roll = r()
  let winner = HORSES.length - 1
  for (let i = 0; i < probs.length; i++) if ((roll -= probs[i]) <= 0) { winner = i; break }
  // finish times as a share of the race (the winner crosses first); a wobble makes the lead change
  const finish = HORSES.map((_, i) => (i === winner ? 1 : 1.02 + r() * 0.12))
  const wobble = HORSES.map(() => r() * Math.PI * 2)
  return { probs, odds: probs.map((p) => Math.max(1.05, (1 / p) * EDGE)), winner, finish, wobble }
}
export const RACE_RUN = 0.85 // the race runs for 85% of the live window; the rest is the winner's lap
/** Each horse's progress (0..1) at a moment of the live window, the same for every viewer. */
export function racePositions(race: Race, t: number) {
  const k = Math.min(1, t / RACE_RUN)
  return race.finish.map((f, i) => {
    const surge = 0.035 * Math.sin(k * 7 + race.wobble[i]) * Math.sin(Math.PI * k) // lead changes mid-race, none at the post
    return Math.max(0, Math.min(1, k / f + surge))
  })
}

export interface Bout { names: [string, string]; probs: [number, number]; odds: [number, number]; winner: 0 | 1; moves: { at: number; target: 0 | 1; hp: [number, number]; line: string }[] }
export function boutFor(id: string): Bout {
  const r = rng(hash(id))
  const a = Math.floor(r() * ROOSTERS.length)
  let b = Math.floor(r() * (ROOSTERS.length - 1))
  if (b >= a) b++
  const p = 0.3 + r() * 0.4
  const probs: [number, number] = [p, 1 - p]
  const winner: 0 | 1 = r() < p ? 0 : 1
  const loser = (1 - winner) as 0 | 1
  const hp: [number, number] = [100, 100]
  const lines = ['Peck!', 'Wing slap!', 'Flying kick!', 'Feather storm!', 'Big flap!', 'Spin move!', 'Sneaky dodge!']
  const moves: Bout['moves'] = []
  let guard = 0
  while (hp[loser] > 0 && guard++ < 60) {
    const target: 0 | 1 = r() < 0.62 ? loser : winner
    const dmg = 6 + Math.floor(r() * 9)
    if (target === winner && hp[winner] - dmg <= 15) continue // the winner always ends on their feet
    hp[target] = Math.max(0, hp[target] - dmg)
    moves.push({ at: 0, target, hp: [hp[0], hp[1]], line: lines[Math.floor(r() * lines.length)] })
  }
  // spread the exchanges over the bout, which takes 90% of the live window
  moves.forEach((m, i) => (m.at = 0.04 + (0.86 * (i + 1)) / moves.length))
  return { names: [ROOSTERS[a], ROOSTERS[b]], probs, odds: [Math.max(1.05, (1 / p) * EDGE), Math.max(1.05, (1 / (1 - p)) * EDGE)], winner, moves }
}

/** Winning pick and its odds for a finished event. */
export function resultFor(id: string): { winner: number; odds: number[] } {
  const e = parseEvent(id)
  if (e.game === 'race') {
    const r = raceFor(id)
    return { winner: r.winner, odds: r.odds }
  }
  const b = boutFor(id)
  return { winner: b.winner, odds: b.odds }
}
export const pickName = (id: string, pick: number) => (parseEvent(id).game === 'race' ? HORSES[pick].name : boutFor(id).names[pick as 0 | 1])
