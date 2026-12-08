import { useEffect, useReducer } from 'react'
import { ALL_IN_MIN } from './arena'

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
  // ---- daily life (all optional so older saves load; see withDefaults) ----
  calls?: number // bets placed, any market
  food?: Record<string, number> // inventory: food id -> count
  hunger?: number // 100 full .. 0 starving
  hungerAt?: number // ms timestamp of the last hunger update
  fedUntil?: number // ms: a proper meal keeps you Fed for a while
  meals?: number // things eaten
  cooked?: number // recipes cooked at home
  shift?: Shift
  achievements?: Record<string, number> // id -> unlocked at (ms)
  ledger?: Record<string, BetRec[]> // market key -> bets with the crowd price you paid (BetOS)
  feats?: Record<string, number> // one-off feats seen at settlement: contrarian, diamond, exit_liq
  fainted?: { at: number; fee: number } // set when hunger hit 0; the clinic screen shows it once
  arena?: { day: number; net: number; bets: number } // today's Arena play, for the daily loss limit
  arenaBets?: ArenaBet[] // stakes already taken, paid out when their live event ends
}

/** One bet with the crowd price of your side when you bought (0..1), and the lowest it has been seen since. */
export interface BetRec { side: 'yes' | 'no'; price: number; low: number; at: number }

/** A bet on a live Arena event (see game/arena.ts). */
export interface ArenaBet { id: string; pick: number; stake: number; allIn: boolean }

export interface Shift {
  lastDay: number // UTC day of the last daily shift (-1 = never)
  streak: number
  best: number
  shifts: number // daily shifts worked
  extra: number // extra shifts taken while broke
  freezeWeek: number // UTC week a streak freeze was last used
  extraDay: number // UTC day of the last extra shift
  extraToday: number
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

// ---------- food ----------
export type FoodId = 'carrot' | 'tomato' | 'eggs' | 'rice' | 'noodles' | 'greens' | 'burger' | 'fries' | 'shake' | 'nuggets' | 'stirfry' | 'omelette' | 'ramen'
export interface Food { id: FoodId; name: string; icon: string; hunger: number; price: number; fed?: number; where: 'mart' | 'burger' | 'kitchen'; blurb: string }
export const FOODS: Record<FoodId, Food> = {
  carrot: { id: 'carrot', name: 'Carrots', icon: '🥕', hunger: 6, price: 8, where: 'mart', blurb: 'Crunchy. Better cooked.' },
  tomato: { id: 'tomato', name: 'Tomatoes', icon: '🍅', hunger: 6, price: 8, where: 'mart', blurb: 'For omelettes and stir-fries.' },
  greens: { id: 'greens', name: 'Greens', icon: '🥬', hunger: 5, price: 10, where: 'mart', blurb: 'Touch grass, eat grass.' },
  eggs: { id: 'eggs', name: 'Eggs', icon: '🥚', hunger: 8, price: 12, where: 'mart', blurb: 'Protein for long trading days.' },
  rice: { id: 'rice', name: 'Rice', icon: '🍚', hunger: 10, price: 12, where: 'mart', blurb: 'The base of every cheap meal.' },
  noodles: { id: 'noodles', name: 'Instant noodles', icon: '🍜', hunger: 14, price: 15, where: 'mart', blurb: 'Bear market staple.' },
  burger: { id: 'burger', name: 'Wagie Burger', icon: '🍔', hunger: 45, price: 40, fed: 2, where: 'burger', blurb: 'Double patty, extra copium.' },
  fries: { id: 'fries', name: 'Fries', icon: '🍟', hunger: 20, price: 20, where: 'burger', blurb: 'Salty like your last trade.' },
  shake: { id: 'shake', name: 'Moon Shake', icon: '🥤', hunger: 15, price: 25, where: 'burger', blurb: 'Vanilla, to the moon.' },
  nuggets: { id: 'nuggets', name: 'Nuggies', icon: '🍗', hunger: 25, price: 28, where: 'burger', blurb: 'Ten pieces of pure alpha.' },
  stirfry: { id: 'stirfry', name: 'Veg stir-fry', icon: '🥘', hunger: 55, price: 0, fed: 2, where: 'kitchen', blurb: 'Home cooked. Cheaper than eating out.' },
  omelette: { id: 'omelette', name: 'Omelette', icon: '🍳', hunger: 40, price: 0, fed: 2, where: 'kitchen', blurb: 'Breakfast of champions.' },
  ramen: { id: 'ramen', name: 'Loaded ramen', icon: '🍲', hunger: 50, price: 0, fed: 2, where: 'kitchen', blurb: 'Noodles that made it.' },
}
export const RECIPES: { out: FoodId; needs: Partial<Record<FoodId, number>> }[] = [
  { out: 'stirfry', needs: { rice: 1, carrot: 1, greens: 1 } },
  { out: 'omelette', needs: { eggs: 1, tomato: 1 } },
  { out: 'ramen', needs: { noodles: 1, eggs: 1, greens: 1 } },
]
export const HUNGRY = 25 // below this: Brain fog
export const OFFLINE_FLOOR = 40 // hunger never drops below this while you're away

// ---------- Wagie Burger shifts (the daily check-in) ----------
export const SHIFT_BASE = 100
export const SHIFT_STEP = 25
export const SHIFT_MAX = 300
export const EXTRA_SHIFT_PAY = 60
export const BROKE = 100 // under this you can always take an extra shift
export const STREAK_BONUS: Record<number, number> = { 7: 750, 14: 1500, 30: 3000 }
export const utcDay = (t = Date.now()) => Math.floor(t / 86_400_000)
export const shiftPay = (streak: number) => Math.min(SHIFT_MAX, SHIFT_BASE + SHIFT_STEP * (streak - 1))
export const NEW_SHIFT: Shift = { lastDay: -1, streak: 0, best: 0, shifts: 0, extra: 0, freezeWeek: -1, extraDay: -1, extraToday: 0 }

/** What today's shift looks like before you work it. */
export function shiftStatus(p: Player, now = Date.now()) {
  const sh = p.shift ?? NEW_SHIFT
  const today = utcDay(now)
  const week = Math.floor(today / 7)
  if (sh.lastDay > today) return { kind: 'clock' as const }
  if (sh.lastDay === today) {
    if (p.cash < BROKE) return { kind: 'extra' as const, pay: EXTRA_SHIFT_PAY }
    return { kind: 'done' as const, nextInMs: (today + 1) * 86_400_000 - now }
  }
  const missed = sh.lastDay < 0 ? Infinity : today - sh.lastDay - 1
  const freeze = missed === 1 && sh.freezeWeek !== week
  const streak = missed === 0 || freeze ? sh.streak + 1 : 1
  return { kind: 'daily' as const, streak, pay: shiftPay(streak), bonus: STREAK_BONUS[streak] ?? 0, freeze, lost: sh.streak > 0 && streak === 1 }
}

// ---------- achievements ----------
export interface Achievement { id: string; name: string; how: string; reward: number; check?: (p: Player) => boolean; soon?: string }
export const ACHIEVEMENTS: Achievement[] = [
  { id: 'wagmi', name: 'Wagmi', how: 'Work your first shift at Wagie Burger', reward: 100, check: (p) => (p.shift?.shifts ?? 0) >= 1 },
  { id: 'locked_in', name: 'Locked In', how: 'Work 7 days in a row', reward: 500, check: (p) => (p.shift?.best ?? 0) >= 7 },
  { id: 'eotm', name: 'Employee of the Month', how: 'Work 30 days in a row', reward: 2500, check: (p) => (p.shift?.best ?? 0) >= 30 },
  { id: 'grill', name: 'Back to the Grill', how: 'Take an extra shift after going broke', reward: 100, check: (p) => (p.shift?.extra ?? 0) >= 1 },
  { id: 'first_call', name: 'First Call', how: 'Place your first bet on any market', reward: 100, check: (p) => (p.calls ?? 0) >= 1 },
  { id: 'called_it', name: 'Called It', how: 'Win a bet', reward: 200, check: (p) => p.stats.won >= 1 },
  { id: 'hot_hand', name: 'Hot Hand', how: 'Win 5 bets in a row', reward: 500, check: (p) => p.stats.bestStreak >= 5 },
  { id: 'oracle', name: 'Oracle', how: 'Win 10 bets in a row', reward: 2500, check: (p) => p.stats.bestStreak >= 10 },
  { id: 'chef', name: 'Let Him Cook', how: 'Cook a meal at home', reward: 150, check: (p) => (p.cooked ?? 0) >= 1 },
  { id: 'foodie', name: 'Snack Maxxing', how: 'Eat 20 things', reward: 200, check: (p) => (p.meals ?? 0) >= 20 },
  { id: 'drip', name: 'Drip Check', how: 'Own 3 bought outfits', reward: 300, check: (p) => p.outfits.filter((id) => !OUTFITS.find((o) => o.id === id)?.starter).length >= 3 },
  { id: 'wheels', name: 'Wheels', how: 'Buy your first car', reward: 200, check: (p) => p.car != null },
  { id: 'whale', name: 'Whale', how: 'Reach 100,000 BPOL net worth', reward: 5000, check: (p) => p.cash + itemValue(p) >= 100_000 },
  { id: 'all_in', name: 'All In', how: 'Bet your whole balance on one thing, and win', reward: 1000, check: (p) => !!p.feats?.all_in },
  { id: 'rugged', name: 'Rugged', how: 'Lose an All In', reward: 50, check: (p) => !!p.feats?.rugged },
  { id: 'contrarian', name: 'Contrarian', how: 'Win a bet the crowd priced under 25%', reward: 750, check: (p) => !!p.feats?.contrarian },
  { id: 'diamond', name: 'Diamond Hands', how: 'Hold a losing position to resolution and win', reward: 500, check: (p) => !!p.feats?.diamond },
  { id: 'exit_liq', name: 'Exit Liquidity', how: 'Buy in above 90% and lose', reward: 50, check: (p) => !!p.feats?.exit_liq },
  { id: 'touch_grass', name: 'Touch Grass', how: 'Visit every district', reward: 400, soon: 'with the districts' },
  { id: 'keys', name: 'Keys to the City', how: 'Earn a season key to the city centre', reward: 1000, soon: 'with seasons' },
]

export function priceFor(p: Player, base: number) {
  return Math.round(p.trait === 'baller' ? base * 0.85 : base)
}
export function rewardFor(p: Player, base: number) {
  return Math.round(p.trait === 'hustler' ? base * 1.1 : base)
}
// ---------- the Arena (Neon Strip): BPOL-only games with player-safety limits ----------
export const ARENA_DAILY_LOSS = 2500 // you can lose at most this much BPOL in the Arena per UTC day
export const ARENA_CHECK_EVERY = 10 // reality check after this many bets
export function arenaLimit(p: Player, now = Date.now()) {
  const today = p.arena?.day === utcDay(now) ? p.arena : { net: 0, bets: 0 }
  const lost = Math.max(0, -today.net)
  return { left: Math.max(0, Math.min(Math.floor(p.cash), ARENA_DAILY_LOSS - lost)), net: today.net, bets: today.bets }
}

/** Biggest stake a BetOS card takes. Brain fog halves it. */
export function maxStake(p: Player, base: number) {
  return isFoggy(p) ? base / 2 : base
}
export function maxChallengeSol(p: Player) {
  return p.trait === 'gambler' ? 5 : 1
}
// items count at what you could sell them for, so shopping never climbs the leaderboard by itself
export const RESALE = 0.5
export type ItemKind = 'outfit' | 'hat' | 'car'
export function basePrice(kind: ItemKind, id: string) {
  const list: { id: string; price: number }[] = kind === 'outfit' ? OUTFITS : kind === 'hat' ? HATS : CARS
  return list.find((x) => x.id === id)?.price ?? 0
}
export const resaleValue = (kind: ItemKind, id: string) => Math.floor(basePrice(kind, id) * RESALE)
export function itemValue(p: Player) {
  const o = p.outfits.reduce((s, id) => s + resaleValue('outfit', id), 0)
  const h = p.hats.reduce((s, id) => s + resaleValue('hat', id), 0)
  const c = p.car ? resaleValue('car', p.car) : 0
  return o + h + c
}

// ---------- fainting ----------
export const CLINIC_FEE = 100 // at most this much BPOL, never more than you have
export const WAKE_HUNGER = 35

// ---------- store ----------
type Action =
  | { type: 'create'; player: Player }
  | { type: 'patch'; patch: Partial<Player> }
  | { type: 'cash'; delta: number }
  | { type: 'betResult'; won: boolean }
  | { type: 'call' }
  | { type: 'tick'; now: number }
  | { type: 'buyFood'; id: FoodId; qty?: number; price: number }
  | { type: 'eat'; id: FoodId; now: number }
  | { type: 'cook'; out: FoodId }
  | { type: 'shift'; extra: boolean; pay: number; now: number }
  | { type: 'unlock'; id: string; reward: number; now: number }
  | { type: 'reset' }
  | { type: 'sell'; kind: ItemKind; id: string }
  | { type: 'woke' }
  | { type: 'arenaBet'; id: string; start: number; pick: number; stake: number; now: number }
  | { type: 'arenaSettle'; id: string; payout: number; now: number }
  | { type: 'bet'; key: string; side: 'yes' | 'no'; price: number; now: number }
  | { type: 'seen'; key: string; yes: number }
  | { type: 'settled'; key: string; won: boolean; winner: 'yes' | 'no'; now: number }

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
    case 'call':
      return s && { ...s, calls: (s.calls ?? 0) + 1 }
    case 'tick': {
      if (!s) return s
      const p = withDefaults(s)
      const away = a.now - p.hungerAt!
      if (away < 1000) return s
      // 2 points per 10 minutes; a long gap means you were away, and you never starve while offline
      const drop = (away / 600_000) * 2
      const online = away < 120_000
      const hunger = online ? Math.max(0, p.hunger! - drop) : Math.max(Math.min(p.hunger!, OFFLINE_FLOOR), p.hunger! - drop)
      if (hunger <= 0) {
        // fainted: wake up at the clinic, pay the bill (capped), with a little food in you
        const fee = Math.min(CLINIC_FEE, Math.max(0, Math.floor(s.cash)))
        return { ...s, cash: s.cash - fee, hunger: WAKE_HUNGER, hungerAt: a.now, fainted: { at: a.now, fee } }
      }
      return { ...s, hunger, hungerAt: a.now }
    }
    case 'buyFood': {
      if (!s) return s
      const qty = a.qty ?? 1
      if (s.cash < a.price) return s
      const food = { ...(s.food ?? {}) }
      food[a.id] = (food[a.id] ?? 0) + qty
      return { ...s, cash: s.cash - a.price, food }
    }
    case 'eat': {
      if (!s) return s
      const have = s.food?.[a.id] ?? 0
      if (have < 1) return s
      const f = FOODS[a.id]
      const p = withDefaults(s)
      return {
        ...s,
        food: { ...s.food, [a.id]: have - 1 },
        hunger: Math.min(100, p.hunger! + f.hunger),
        hungerAt: a.now,
        fedUntil: f.fed ? Math.max(p.fedUntil ?? 0, a.now + f.fed * 3_600_000) : s.fedUntil,
        meals: (s.meals ?? 0) + 1,
      }
    }
    case 'cook': {
      if (!s) return s
      const r = RECIPES.find((x) => x.out === a.out)
      const food = { ...(s.food ?? {}) }
      if (!r || !Object.entries(r.needs).every(([id, n]) => (food[id] ?? 0) >= n!)) return s
      for (const [id, n] of Object.entries(r.needs)) food[id] -= n!
      food[a.out] = (food[a.out] ?? 0) + 1
      return { ...s, food, cooked: (s.cooked ?? 0) + 1 }
    }
    case 'shift': {
      if (!s) return s
      const st = shiftStatus(s, a.now)
      const sh = { ...NEW_SHIFT, ...s.shift }
      const today = utcDay(a.now)
      if (a.extra) {
        if (st.kind !== 'extra') return s
        sh.extra++
        sh.extraToday = sh.extraDay === today ? sh.extraToday + 1 : 1
        sh.extraDay = today
      } else {
        if (st.kind !== 'daily') return s
        if (st.freeze) sh.freezeWeek = Math.floor(today / 7)
        sh.streak = st.streak
        sh.best = Math.max(sh.best, st.streak)
        sh.lastDay = today
        sh.shifts++
      }
      // staff meal: every shift comes with a free burger
      const food = { ...(s.food ?? {}), burger: (s.food?.burger ?? 0) + 1 }
      return { ...s, cash: s.cash + a.pay, shift: sh, food }
    }
    case 'sell': {
      if (!s) return s
      const value = resaleValue(a.kind, a.id)
      if (a.kind === 'outfit') {
        // never your last outfit or the one you're wearing; starter clothes are free and can't be sold
        if (!s.outfits.includes(a.id) || s.look.outfit === a.id || basePrice('outfit', a.id) === 0) return s
        return { ...s, cash: s.cash + value, outfits: s.outfits.filter((x) => x !== a.id) }
      }
      if (a.kind === 'hat') {
        if (!s.hats.includes(a.id as HatId)) return s
        return { ...s, cash: s.cash + value, hats: s.hats.filter((x) => x !== a.id), look: s.look.hat === a.id ? { ...s.look, hat: 'none' } : s.look }
      }
      if (s.car !== a.id) return s
      return { ...s, cash: s.cash + value, car: null }
    }
    case 'bet': {
      if (!s) return s
      const rec: BetRec = { side: a.side, price: a.price, low: a.price, at: a.now }
      return { ...s, ledger: { ...s.ledger, [a.key]: [...(s.ledger?.[a.key] ?? []), rec].slice(-20) } }
    }
    case 'seen': {
      const recs = s?.ledger?.[a.key]
      if (!s || !recs) return s
      let changed = false
      const next = recs.map((r) => {
        const now = r.side === 'yes' ? a.yes : 1 - a.yes
        if (now >= r.low) return r
        changed = true
        return { ...r, low: now }
      })
      return changed ? { ...s, ledger: { ...s.ledger, [a.key]: next } } : s
    }
    case 'settled': {
      const recs = s?.ledger?.[a.key]
      if (!s || !recs) return s
      const feats = { ...s.feats }
      const mine = recs.filter((r) => r.side === a.winner)
      if (a.won && mine.some((r) => r.price < 0.25)) feats.contrarian ??= a.now
      if (a.won && mine.some((r) => r.low < r.price * 0.8)) feats.diamond ??= a.now // it went well against you first
      if (!a.won && recs.some((r) => r.price > 0.9)) feats.exit_liq ??= a.now
      const ledger = { ...s.ledger }
      delete ledger[a.key]
      return { ...s, feats, ledger }
    }
    case 'arenaBet': {
      // the stake leaves your balance the moment you bet, so walking out never dodges a loss
      if (!s || a.stake <= 0 || a.stake > s.cash || arenaLimit(s, a.now).left < a.stake) return s
      if (a.now >= a.start || s.arenaBets?.some((b) => b.id === a.id)) return s // closed, or one bet per event
      const day = utcDay(a.now)
      const prev = s.arena?.day === day ? s.arena : { day, net: 0, bets: 0 }
      const bet: ArenaBet = { id: a.id, pick: a.pick, stake: a.stake, allIn: a.stake >= ALL_IN_MIN && a.stake >= Math.floor(s.cash) }
      return { ...s, cash: s.cash - a.stake, arenaBets: [...(s.arenaBets ?? []), bet], arena: { day, net: prev.net - a.stake, bets: prev.bets + 1 } }
    }
    case 'arenaSettle': {
      const bet = s?.arenaBets?.find((b) => b.id === a.id)
      if (!s || !bet) return s
      const feats = { ...s.feats }
      if (bet.allIn && a.payout > 0) feats.all_in ??= a.now
      if (bet.allIn && a.payout <= 0) feats.rugged ??= a.now
      const day = utcDay(a.now)
      const arena = s.arena?.day === day ? { ...s.arena, net: s.arena.net + a.payout } : s.arena // a win from yesterday's bet doesn't refill today's limit
      return { ...s, cash: s.cash + a.payout, feats, arena, arenaBets: s.arenaBets!.filter((b) => b.id !== a.id) }
    }
    case 'woke':
      return s && { ...s, fainted: undefined }
    case 'unlock':
      if (!s || s.achievements?.[a.id]) return s
      return { ...s, cash: s.cash + a.reward, achievements: { ...s.achievements, [a.id]: a.now } }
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
      return raw ? withDefaults(JSON.parse(raw) as Player) : null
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

/** Fill in the daily-life fields for saves made before they existed. */
export function withDefaults(p: Player): Player {
  return {
    ...p,
    calls: p.calls ?? p.stats.resolved,
    food: p.food ?? {},
    hunger: p.hunger ?? 80,
    hungerAt: p.hungerAt ?? Date.now(),
    meals: p.meals ?? 0,
    cooked: p.cooked ?? 0,
    shift: { ...NEW_SHIFT, ...p.shift },
    achievements: p.achievements ?? {},
  }
}
export const isFed = (p: Player, now = Date.now()) => (p.fedUntil ?? 0) > now
export const isFoggy = (p: Player) => (p.hunger ?? 80) < HUNGRY

// ---------- rivals (NPC players until real multiplayer in Phase 2) ----------
// Each rival starts from a fixed profile and keeps playing: every 4 hours they place a few bets sized to
// their wealth, winning at about their skill. The walk is seeded by name and time slot, so every player
// sees the same rivals at the same moment, and it moves on while you're away.
export interface Rival { name: string; wealth: number; accuracy: number; streak: number; look: Look }
const RIVAL_BASE: Rival[] = [
  { name: 'Coral Kai', wealth: 14200, accuracy: 0.71, streak: 6, look: { skin: SKINS[2], hair: 'curly', hairColor: HAIR_COLORS[0], face: 'shades', outfit: 'gold', hat: 'none' } },
  { name: 'Marlo Vex', wealth: 9800, accuracy: 0.64, streak: 3, look: { skin: SKINS[0], hair: 'short', hairColor: HAIR_COLORS[3], face: 'grin', outfit: 'suit', hat: 'cap' } },
  { name: 'Juno Reef', wealth: 6100, accuracy: 0.58, streak: 2, look: { skin: SKINS[4], hair: 'bun', hairColor: HAIR_COLORS[5], face: 'smile', outfit: 'floral', hat: 'none' } },
  { name: 'Tide Okafor', wealth: 4300, accuracy: 0.52, streak: 1, look: { skin: SKINS[5], hair: 'buzz', hairColor: HAIR_COLORS[0], face: 'calm', outfit: 'wetsuit', hat: 'bucket' } },
  { name: 'Pip Salazar', wealth: 2600, accuracy: 0.47, streak: 0, look: { skin: SKINS[1], hair: 'long', hairColor: HAIR_COLORS[1], face: 'smile', outfit: 'hoodie', hat: 'beanie' } },
]
/** Static profiles (names and looks never change). Use rivalsNow() for live wealth, accuracy and streaks. */
export const RIVALS = RIVAL_BASE
const SLOT_MS = 4 * 3_600_000
const START_SLOT = Math.floor(Date.UTC(2026, 11, 1) / SLOT_MS)
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const hash = (str: string) => [...str].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261)
export function rivalsNow(now = Date.now()): Rival[] {
  const last = Math.min(Math.floor(now / SLOT_MS), START_SLOT + 6 * 400) // capped walk length
  return RIVAL_BASE.map((r) => {
    let wealth = r.wealth
    let streak = r.streak
    let bets = 40
    let won = Math.round(r.accuracy * 40)
    const h = hash(r.name)
    for (let slot = START_SLOT; slot < last; slot++) {
      const rand = rng(h ^ slot)
      const n = Math.floor(rand() * 3) // 0..2 bets this slot
      for (let k = 0; k < n; k++) {
        const stake = Math.max(20, wealth * (0.03 + rand() * 0.05))
        const odds = 0.35 + rand() * 0.3 // crowd price of the side they back
        bets++
        if (rand() < r.accuracy * 0.9 + 0.05) {
          wealth += stake * (1 / odds - 1) * 0.55 // fees and slippage keep the curve sane
          won++
          streak++
        } else {
          wealth -= stake
          streak = 0
        }
      }
      wealth += (r.wealth * 1.5 - wealth) * 0.01 // pull toward their usual range so nobody runs away forever
      wealth = Math.max(300, wealth) // a broke rival takes shifts
    }
    return { ...r, wealth: Math.round(wealth), accuracy: won / bets, streak }
  })
}
export const CENTRE_RANK = 3 // top N unlock the city centre
