import { useEffect, useReducer } from 'react'

export type TraitId = 'gambler' | 'hustler' | 'analyst' | 'baller'
export type Hair = 'short' | 'long' | 'buzz' | 'curly' | 'bun'
export type Face = 'smile' | 'grin' | 'shades' | 'calm'
export type HatId = 'none' | 'cap' | 'beanie' | 'bucket' | 'cowboy' | 'crown'

export interface Look {
  skin: string
  hair: Hair
  hairColor: string
  face: Face
  outfit: string // outfit id
  hat: HatId
}

export interface Player {
  name: string
  look: Look
  trait: TraitId
  cash: number
  outfits: string[]
  hats: HatId[]
  car: string | null
  stats: { resolved: number; won: number; streak: number; bestStreak: number }
  lastAllowance: string | null
}

export const TRAITS: Record<TraitId, { name: string; perk: string }> = {
  gambler: { name: 'Gambler', perk: 'Bar challenges up to 5 SOL instead of 1 SOL' },
  hustler: { name: 'Hustler', perk: '+10% on every cash reward' },
  analyst: { name: 'Analyst', perk: 'Sees implied odds and pool depth on every market' },
  baller: { name: 'Baller', perk: '15% off in the clothing store and dealership' },
}

export const SKINS = ['#F7D7C4', '#E8B896', '#C98E64', '#9A6440', '#6B4128', '#4A2C1A']
export const HAIR_COLORS = ['#1E1A17', '#5A3420', '#B5651D', '#E3C16F', '#D4D4D4', '#E85D9A', '#3E7BFA']
export const HAIRS: Hair[] = ['short', 'long', 'buzz', 'curly', 'bun']
export const FACES: Face[] = ['smile', 'grin', 'shades', 'calm']

export interface Outfit { id: string; name: string; top: string; bottom: string; price: number; starter?: boolean }
export const OUTFITS: Outfit[] = [
  { id: 'tee', name: 'Island tee', top: '#FFFFFF', bottom: '#35507A', price: 0, starter: true },
  { id: 'hoodie', name: 'Harbour hoodie', top: '#3B6E5A', bottom: '#2A2A38', price: 0, starter: true },
  { id: 'track', name: 'Tracksuit', top: '#E2483D', bottom: '#E2483D', price: 0, starter: true },
  { id: 'floral', name: 'Floral shirt', top: '#FF9F43', bottom: '#F3E2C0', price: 350 },
  { id: 'suit', name: 'Trading-floor suit', top: '#23233F', bottom: '#23233F', price: 1200 },
  { id: 'gold', name: 'Gold drip jacket', top: '#E8B923', bottom: '#14141F', price: 2500 },
  { id: 'wetsuit', name: 'Surf wetsuit', top: '#1AA0B8', bottom: '#14141F', price: 600 },
]

export const HATS: { id: HatId; name: string; price: number }[] = [
  { id: 'cap', name: 'Snapback', price: 120 },
  { id: 'beanie', name: 'Beanie', price: 90 },
  { id: 'bucket', name: 'Bucket hat', price: 150 },
  { id: 'cowboy', name: 'Cowboy hat', price: 400 },
  { id: 'crown', name: 'Crown', price: 5000 },
]

export interface Car { id: string; name: string; color: string; price: number; kind: 'compact' | 'coupe' | 'suv' | 'super' }
export const CARS: Car[] = [
  { id: 'scoot', name: 'Pelican compact', color: '#7EC8E3', price: 800, kind: 'compact' },
  { id: 'coupe', name: 'Reef coupe', color: '#FF6B57', price: 2200, kind: 'coupe' },
  { id: 'suv', name: 'Lagoon SUV', color: '#2F8F5B', price: 3500, kind: 'suv' },
  { id: 'super', name: 'Tsunami GT', color: '#F2C230', price: 9000, kind: 'super' },
]

export const STARTING_CASH = 2000
export const ALLOWANCE = 200

export function priceFor(p: Player, base: number) {
  return Math.round(p.trait === 'baller' ? base * 0.85 : base)
}
export function rewardFor(p: Player, base: number) {
  return Math.round(p.trait === 'hustler' ? base * 1.1 : base)
}
export function maxChallengeSol(p: Player) {
  return p.trait === 'gambler' ? 5 : 1
}
export function itemValue(p: Player) {
  const o = p.outfits.reduce((s, id) => s + (OUTFITS.find((x) => x.id === id)?.price ?? 0), 0)
  const h = p.hats.reduce((s, id) => s + (HATS.find((x) => x.id === id)?.price ?? 0), 0)
  const c = CARS.find((x) => x.id === p.car)?.price ?? 0
  return o + h + c
}

// ---------- store ----------
type Action =
  | { type: 'create'; player: Player }
  | { type: 'patch'; patch: Partial<Player> }
  | { type: 'cash'; delta: number }
  | { type: 'betResult'; won: boolean }
  | { type: 'reset' }

const KEY = 'btp_player_v1'

function reducer(s: Player | null, a: Action): Player | null {
  switch (a.type) {
    case 'create':
      return a.player
    case 'reset':
      return null
    case 'patch':
      return s && { ...s, ...a.patch }
    case 'cash':
      return s && { ...s, cash: s.cash + a.delta }
    case 'betResult': {
      if (!s) return s
      const streak = a.won ? s.stats.streak + 1 : 0
      return {
        ...s,
        stats: {
          resolved: s.stats.resolved + 1,
          won: s.stats.won + (a.won ? 1 : 0),
          streak,
          bestStreak: Math.max(s.stats.bestStreak, streak),
        },
      }
    }
  }
}

export function usePlayer() {
  const [player, dispatch] = useReducer(reducer, null, () => {
    try {
      const raw = localStorage.getItem(KEY)
      return raw ? (JSON.parse(raw) as Player) : null
    } catch {
      return null
    }
  })
  useEffect(() => {
    if (player) localStorage.setItem(KEY, JSON.stringify(player))
    else localStorage.removeItem(KEY)
  }, [player])
  return [player, dispatch] as const
}
export type Dispatch = ReturnType<typeof usePlayer>[1]

// ---------- rivals (NPC players until real multiplayer in Phase 2) ----------
export interface Rival { name: string; wealth: number; accuracy: number; streak: number; look: Look }
export const RIVALS: Rival[] = [
  { name: 'Coral Kai', wealth: 14200, accuracy: 0.71, streak: 6, look: { skin: SKINS[2], hair: 'curly', hairColor: HAIR_COLORS[0], face: 'shades', outfit: 'gold', hat: 'none' } },
  { name: 'Marlo Vex', wealth: 9800, accuracy: 0.64, streak: 3, look: { skin: SKINS[0], hair: 'short', hairColor: HAIR_COLORS[3], face: 'grin', outfit: 'suit', hat: 'cap' } },
  { name: 'Juno Reef', wealth: 6100, accuracy: 0.58, streak: 2, look: { skin: SKINS[4], hair: 'bun', hairColor: HAIR_COLORS[5], face: 'smile', outfit: 'floral', hat: 'none' } },
  { name: 'Tide Okafor', wealth: 4300, accuracy: 0.52, streak: 1, look: { skin: SKINS[5], hair: 'buzz', hairColor: HAIR_COLORS[0], face: 'calm', outfit: 'wetsuit', hat: 'bucket' } },
  { name: 'Pip Salazar', wealth: 2600, accuracy: 0.47, streak: 0, look: { skin: SKINS[1], hair: 'long', hairColor: HAIR_COLORS[1], face: 'smile', outfit: 'hoodie', hat: 'beanie' } },
]
export const CENTRE_RANK = 3 // top N unlock the city centre
