import { useState } from 'react'
import { AvatarStage } from '../game/Avatar'
import { Dispatch, FACES, HAIR_COLORS, HAIRS, Look, OUTFITS, SKINS, STARTING_CASH, TRAITS, TraitId } from '../game/state'

const cap = (s: string) => s[0].toUpperCase() + s.slice(1)

export function Creator({ dispatch }: { dispatch: Dispatch }) {
  const [name, setName] = useState('')
  const [trait, setTrait] = useState<TraitId>('gambler')
  const [look, setLook] = useState<Look>({ skin: SKINS[1], hair: 'short', hairColor: HAIR_COLORS[0], face: 'smile', outfit: 'tee', hat: 'none' })
  const set = (patch: Partial<Look>) => setLook((l) => ({ ...l, ...patch }))
  const starters = OUTFITS.filter((o) => o.starter)

  const moveIn = () =>
    dispatch({
      type: 'create',
      player: {
        name: name.trim() || 'Newcomer',
        look,
        trait,
        cash: STARTING_CASH,
        outfits: starters.map((o) => o.id),
        hats: [],
        car: null,
        stats: { resolved: 0, won: 0, streak: 0, bestStreak: 0 },
        lastAllowance: null,
      },
    })

  return (
    <div className="creator">
      <section className="creator-stage">
        <h1 className="logo">Betropolis</h1>
        <div className="mirror">
          <AvatarStage look={look} height={340} />
        </div>
        <p className="stage-name">{name.trim() || 'Newcomer'} · {TRAITS[trait].name}</p>
      </section>

      <section className="creator-panel panel">
        <h2>Who's moving to the island?</h2>
        <label className="field">
          <span>Name</span>
          <input value={name} maxLength={18} onChange={(e) => setName(e.target.value)} placeholder="Newcomer" />
        </label>

        <fieldset>
          <legend>Skin</legend>
          <div className="swatches">
            {SKINS.map((c) => (
              <button key={c} className="swatch" aria-label={`Skin tone ${c}`} aria-pressed={look.skin === c} style={{ background: c }} onClick={() => set({ skin: c })} />
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend>Hair</legend>
          <div className="chips">
            {HAIRS.map((h) => (
              <button key={h} className="chip" aria-pressed={look.hair === h} onClick={() => set({ hair: h })}>{cap(h)}</button>
            ))}
          </div>
          <div className="swatches">
            {HAIR_COLORS.map((c) => (
              <button key={c} className="swatch" aria-label={`Hair colour ${c}`} aria-pressed={look.hairColor === c} style={{ background: c }} onClick={() => set({ hairColor: c })} />
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend>Face</legend>
          <div className="chips">
            {FACES.map((f) => (
              <button key={f} className="chip" aria-pressed={look.face === f} onClick={() => set({ face: f })}>{cap(f)}</button>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend>Starting outfit</legend>
          <div className="chips">
            {starters.map((o) => (
              <button key={o.id} className="chip" aria-pressed={look.outfit === o.id} onClick={() => set({ outfit: o.id })}>
                <i className="dot" style={{ background: o.top }} />{o.name}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend>Trait</legend>
          <div className="traits">
            {(Object.keys(TRAITS) as TraitId[]).map((t) => (
              <button key={t} className="trait" aria-pressed={trait === t} onClick={() => setTrait(t)}>
                <strong>{TRAITS[t].name}</strong>
                <span>{TRAITS[t].perk}</span>
              </button>
            ))}
          </div>
        </fieldset>

        <button className="btn primary big" onClick={moveIn}>Move in with {STARTING_CASH.toLocaleString()} BPOL</button>
      </section>
    </div>
  )
}
