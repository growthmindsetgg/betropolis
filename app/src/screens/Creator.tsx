import { useState } from 'react'
import { CreatorStage } from './CreatorStage'
import './creator.css'
import { Dispatch, FACES, HAIR_COLORS, HAIRS, Look, NEW_SHIFT, OUTFITS, Player, Shift, SKINS, STARTING_CASH, TRAITS, TraitId } from '../game/state'

const cap = (s: string) => s[0].toUpperCase() + s.slice(1)
const pick = <T,>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)]

const FIRST = ['Ser', 'Degen', 'Wagie', 'Anon', 'Based', 'Lil', 'Big', 'Moon', 'Sir', 'Chad', 'Cozy', 'Rekt']
const LAST = ['Pump', 'Kai', 'Bags', 'Ape', 'Alpha', 'Juno', 'Wen', 'Gm', 'Floki', 'Reef', 'Pepe', 'Candle']
const randomName = () => `${pick(FIRST)} ${pick(LAST)}`

const VIBES: Record<TraitId, { icon: string; style: string }> = {
  gambler: { icon: '🎲', style: 'Thrill seeker' },
  hustler: { icon: '💼', style: 'Grinder' },
  analyst: { icon: '📊', style: 'Thinker' },
  baller: { icon: '💎', style: 'Show-off' },
}

function Cycler<T extends string>({ label, value, options, onChange, show = cap }: { label: string; value: T; options: readonly T[]; onChange: (v: T) => void; show?: (v: T) => string }) {
  const i = options.indexOf(value)
  const step = (d: number) => onChange(options[(i + d + options.length) % options.length])
  return (
    <div className="cycler">
      <span className="cycler-label">{label}</span>
      <div className="cycler-row">
        <button aria-label={`Previous ${label}`} onClick={() => step(-1)}>‹</button>
        <strong>{show(value)}</strong>
        <button aria-label={`Next ${label}`} onClick={() => step(1)}>›</button>
      </div>
    </div>
  )
}

// "New character" keeps your BPOL balance, unlocked trophies, feats and shift record here, so a restart
// changes your look and trait but never wipes SOL-bought BPOL, mints a fresh 2,000 or pays trophies again
export const CARRY_KEY = 'btp_carry_v1'
export interface Carry { cash: number; achievements?: Record<string, number>; feats?: Record<string, number>; shift?: Partial<Shift> }
export function carryFrom(p: Player): Carry {
  const sh = p.shift
  return {
    cash: Math.max(0, Math.floor(p.cash)),
    achievements: p.achievements,
    feats: p.feats,
    // the streak resets, but today's shift stays worked and the best streak stays earned
    shift: sh && { lastDay: sh.lastDay, best: sh.best, shifts: sh.shifts, extra: sh.extra, extraDay: sh.extraDay, extraToday: sh.extraToday, freezeWeek: sh.freezeWeek, streak: 0 },
  }
}
function carried(): Carry | null {
  try {
    const raw = localStorage.getItem(CARRY_KEY)
    if (raw == null) return null
    const v = JSON.parse(raw)
    if (typeof v === 'number') return v >= 0 ? { cash: v } : null // older format: cash only
    return v && typeof v.cash === 'number' && v.cash >= 0 ? (v as Carry) : null
  } catch {
    return null
  }
}
function takeCarry() {
  const c = carried()
  localStorage.removeItem(CARRY_KEY)
  return c
}

export function Creator({ dispatch }: { dispatch: Dispatch }) {
  const starters = OUTFITS.filter((o) => o.starter)
  const outfitIds = starters.map((o) => o.id)
  const [name, setName] = useState(randomName)
  const [trait, setTrait] = useState<TraitId>('gambler')
  const [look, setLook] = useState<Look>({ skin: SKINS[1], hair: 'short', hairColor: HAIR_COLORS[0], face: 'smile', outfit: 'tee', hat: 'none' })
  const set = (patch: Partial<Look>) => setLook((l) => ({ ...l, ...patch }))
  const [wave, setWave] = useState(0) // bump to make the preview wave (new outfit, Surprise me)

  const surprise = () => {
    setLook({ skin: pick(SKINS), hair: pick(HAIRS), hairColor: pick(HAIR_COLORS), face: pick(FACES), outfit: pick(outfitIds), hat: 'none' })
    setTrait(pick(Object.keys(TRAITS) as TraitId[]))
    setName(randomName())
    setWave((w) => w + 1)
  }

  const moveIn = () => {
    const carry = takeCarry()
    dispatch({
      type: 'create',
      player: {
        name: name.trim() || 'Newcomer',
        look,
        trait,
        cash: carry?.cash ?? STARTING_CASH,
        outfits: outfitIds,
        hats: [],
        car: null,
        stats: { resolved: 0, won: 0, streak: 0, bestStreak: 0 },
        lastAllowance: null,
        calls: 0,
        food: { noodles: 2 },
        hunger: 80,
        hungerAt: Date.now(),
        meals: 0,
        cooked: 0,
        shift: { ...NEW_SHIFT, ...carry?.shift },
        achievements: carry?.achievements ?? {},
        feats: carry?.feats,
      },
    })
  }

  return (
    <div className="maker cv2">
      <div className="maker-sky" aria-hidden>
        <i className="sun" />
        <i className="cloud c1" />
        <i className="cloud c2" />
        <i className="cloud c3" />
        <i className="isle" />
      </div>

      <header className="maker-title">
        <h1>Betropolis</h1>
        <p>A degen island city on Solana. Live your life, call the future.</p>
      </header>

      <section className="maker-card maker-look" aria-label="Your look">
        <h2>Look</h2>
        <div className="maker-field">
          <span className="cycler-label">Skin</span>
          <div className="swatches">
            {SKINS.map((c) => (
              <button key={c} className="swatch" aria-label={`Skin tone ${c}`} aria-pressed={look.skin === c} style={{ background: c }} onClick={() => set({ skin: c })} />
            ))}
          </div>
        </div>
        <Cycler label="Hair" value={look.hair} options={HAIRS} onChange={(hair) => set({ hair })} />
        <div className="maker-field">
          <span className="cycler-label">Hair colour</span>
          <div className="swatches">
            {HAIR_COLORS.map((c) => (
              <button key={c} className="swatch" aria-label={`Hair colour ${c}`} aria-pressed={look.hairColor === c} style={{ background: c }} onClick={() => set({ hairColor: c })} />
            ))}
          </div>
        </div>
        <Cycler label="Face" value={look.face} options={FACES} onChange={(face) => set({ face })} />
        <Cycler label="Starter fit" value={look.outfit} options={outfitIds} onChange={(outfit) => {
          set({ outfit })
          setWave((w) => w + 1)
        }} show={(id) => starters.find((o) => o.id === id)?.name ?? id} />
      </section>

      <section className="maker-centre">
        <div className="maker-stage">
          <CreatorStage look={look} wave={wave} />
        </div>
        <div className="nameplate">
          <input value={name} maxLength={18} onChange={(e) => setName(e.target.value)} aria-label="Your name" placeholder="Your name" />
          <button className="dice" onClick={() => setName(randomName())} aria-label="Random name" title="Random name">🎲</button>
        </div>
        <button className="btn small surprise" onClick={surprise}>✨ Surprise me</button>
      </section>

      <section className="maker-card maker-vibe" aria-label="Your vibe">
        <h2>Vibe</h2>
        <div className="vibes">
          {(Object.keys(TRAITS) as TraitId[]).map((t) => (
            <button key={t} className="vibe" aria-pressed={trait === t} onClick={() => setTrait(t)}>
              <span className="vibe-icon">{VIBES[t].icon}</span>
              <span className="vibe-text">
                <strong>{TRAITS[t].name} <em>{VIBES[t].style}</em></strong>
                <span>{TRAITS[t].perk}</span>
              </span>
            </button>
          ))}
        </div>
      </section>

      <footer className="maker-go">
        <button className="btn primary big" onClick={moveIn}>Move in as {name.trim() || 'Newcomer'}</button>
        <span>You start with {(carried()?.cash ?? STARTING_CASH).toLocaleString()} BPOL{carried() != null ? ' carried over from your last character' : ''}, a flat by the harbour and a job at Wagie Burger.</span>
      </footer>
    </div>
  )
}
