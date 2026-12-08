# Betropolis city style guide

The look of the outdoor island city: a polished, stylised low-poly tropical island that reads like a multiplayer sandbox. Clean shapes, bright colour, soft light, one style for everything. This guide supersedes the "cozy pixel town" direction in `GAME-DESIGN.md` section 7c for the city. Characters, cars and interiors will move to the same rules in later PRs.

Code: `app/src/iso/island.ts` (coast, terrain, sea), `cityKit.ts` (materials, facades, signs, instanced props), `sky.ts` (day and night), `cityWorld.ts` (the city itself).

## 1. Shape language

- Low poly, faceted where nature is concerned (terrain, rocks, tree canopies use flat shading), crisp boxes for architecture.
- No outlines in the city. Detail comes from geometry (trims, balconies, fins, parapets) and smooth textures, not from pixel edges.
- Every building has three readable parts: a base (door, shop front or lobby), a body (windows) and a top (cornice, parapet, crown, roof kit).
- Silhouettes stay varied: setbacks on towers, hipped roofs on homes, tanks and AC units on flat roofs.

## 2. Palette

| Role | Colours |
|---|---|
| Sand | `#f2dcaa` dry, `#d9bb86` wet |
| Sea | shallows `#52dbcc`, mid `#129eb8`, deep `#084d80`, foam `#f5fcff` |
| Grass and hills | `#6cbf4f`, `#4f9e3e`; rock `#8b8780`, `#6e6a66` |
| Streets | asphalt `#4f525c`, pavers `#d8d2c6`, kerbs `#e9e6df`, promenade `#e9c9a2` |
| Caribbean walls | orange `#f39a4a`, teal `#38b2a4`, pink `#f59bb3`, yellow `#f7cf5a`, mint `#9fdcc0`, coral `#f2775f`, lavender `#b9a6ef`, sky `#8fc8f0`, cream `#f1e6d2` |
| Trim | warm white `#f6f2ea` on every plaster building |
| Glass towers | blue `#3f8ad6`, sky `#5aa6e0`, teal `#1f8f8a`, gold `#a88a4e`, dark `#2f4470`, white mullions |
| Roofs | terracotta `#c8553d`, `#d9703f`, `#b5483a`, `#e08a4f`; flat roofs `#b9b4aa` |
| Night light | lamps `#ffd28a`, lit rooms `#ffd59a` to `#fff3da`, Neon Strip pink `#ff3fa4` and cyan `#34e1ff` |

Accent colours (shutters, awnings, signs) are saturated; walls are a step softer so signs and neon stay readable.

## 3. Materials

- Everything in the city is `MeshStandardMaterial` (PBR), authored directly in `cityKit.ts` so `hdify` leaves it alone and night lighting can drive it.
- Facades are drawn on canvases at 256 px per tile, with mip-maps and anisotropic filtering, never nearest filtering. Each facade has three maps drawn together: colour, emissive (lit windows) and a roughness/metalness map (glass is glossy, walls are matte).
- One facade tile covers a fixed world size, so windows stay the same size whatever the building size: curtain wall 6 x 13.2 m (4 bays x 4 floors of 3.3 m), plaster 7.5 x 9 m (3 bays x 3 floors of 3 m), shop front 6 x 4.5 m.
- Ground surfaces use world-anchored UVs (`slab()`), so paving and asphalt line up across slabs.
- Signs are painted into one shared atlas texture and glow softly at night.
- Plain colours are merged into a few vertex-coloured meshes (one per roughness and metalness pair); glowing trims into one per brightness pair.

## 4. Lighting

| | Day | Night |
|---|---|---|
| Sun / moon | 2.9, warm white `#fff1d6` | 0.45, blue `#9fb4ff` |
| Hemisphere | 0.75, sky `#dff3ff` over sand `#8a7a5a` | 0.32, `#4a5a9a` over `#1a1a2a` |
| Environment (sky reflections) | 0.72 | 0.35 |
| Fog (colour = horizon) | `#cfe9f5`, 150 to 620 m | `#141c3a`, 90 to 460 m |
| Exposure (ACES) | 0.82 | 1.0 |
| Bloom threshold / strength | 1.0 / 0.28 | 0.82 / 0.62 |

- The sky is a painted equirectangular dome that cross-fades between day and night; each sky is prefiltered once into a PMREM reflection map.
- Night is carried by emissive materials plus bloom, never by many real lights: lit windows (emissive map), lamp bulbs, glow pools under lamps (instanced additive decals), neon, tower crown LEDs and signs.
- The toggle (button or N key) eases everything over 2.5 s; the choice is saved.

## 5. Building kit

| Kind | Rules |
|---|---|
| Glass tower | curtain wall, dark metal corner fins, a band every 13.2 m, optional setback at 60 to 72 percent height, LED crown, roof plant, optional spire with red beacon or helipad |
| Mid-rise | plaster facade with shutters and sills, white cornice and parapet, balconies with glass rails on the street side (from 7 m up), stair core, water tank, AC unit, entrance canopy |
| Shop | plaster body, glass shop front strip, striped awning colour, sign over the door |
| Home | one storey plaster, white trim, hipped terracotta roof, chimney, picket fence |
| Villa | white walls, big glazing, flat roofs, terrace with glass rail, pool |
| Gameplay building | same kit, door on the street face, sign 3.3 m up, door frame 2 x 2.8 m to match the glowing entrance |

Props: modern street lamps (6 m pole), curved palms, round broadleaf trees in plazas and on hills, faceted rocks on the coast, benches, bins, planters, flags, traffic lights, lifeguard towers, umbrellas and loungers, pier bollards.

## 6. Scale rules

- 1 unit = 1 metre. The player is about 2.3 m tall (stylised), cars about 4.4 m long.
- Roads 7 m (two lanes), sidewalks 2.5 m, promenade 5 m, kerb height 0.1 m.
- Floors are 3 m (homes, mid-rises) or 3.3 m (towers). Doors 1.8 x 2.6 m.
- Palms 5.5 to 8 m, street lamps 6 m, the tallest tower 40 m plus spire, the rocky peak about 45 m.
- The island is flat where people walk (sand at 0, roads 0.04, sidewalks 0.1). Hills, the peak and islets are scenery and are not walkable.

## 7. Performance budget

Target: 60 fps on a mid-range laptop at 1080p with the engine's 30 Hz render loop leaving headroom.

| | Budget | Now (day, standing / driving) |
|---|---|---|
| Draw calls per frame (all passes, incl. shadow and bloom) | under 200 | about 158 / 191 |
| Triangles per frame (all passes) | under 400k | about 275k |
| World meshes after baking | under 160 | 154 |
| Textures | facades 256 px tiles, one 2048 sign atlas, skies 2048 x 1024 | |

Rules:

- Static geometry is merged (`bakeStatic`, then `collapseBaked` and `collapsePlain`).
- Anything repeated (palms, trees, rocks, lamps, glow pools) is an `InstancedMesh`, added after baking.
- Small props, trims, glow strips and far scenery (hill forest) do not cast shadows.
- No real lights per lamp: changing the number of lights recompiles every shader.
- Measure with `window.__city.view` in dev: sample 5 s standing and driving, count draw calls with `renderer.info` and `autoReset = false`.
