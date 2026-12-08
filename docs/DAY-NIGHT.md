# Plan: time of day and dynamic lighting

Status: plan, not built. Builds on what exists today: `iso/sky.ts` (`cityDaylight().set(n)` blends a DAY and a NIGHT preset), the Day / Night toggle and N key in `screens/City.tsx`, and the night rules in `docs/STYLE-GUIDE.md` section 4.

## 1. Goal

Today the island is either day or night, chosen by a button. The goal is an island that **lives through a full day by itself**: sunrise, bright midday, golden hour, a pink and purple dusk, then night with glowing windows, street lamps and neon. Light should come from real sources that move: the sun crossing the sky, shadows turning, car headlights, lamps switching on as it gets dark.

## 2. Modes

A small clock in the HUD (sun or moon icon plus the island time) opens three choices, saved on the device:

| Mode | What it does |
|---|---|
| **Island time** (default) | Shared clock: everyone sees the same time of day at the same moment |
| Always day | Fixed at midday |
| Always night | Fixed at 22:00 |

The N key still works: it switches between Always day and Always night, and a second press of the clock returns to Island time.

**Island clock:** one island day lasts **48 real minutes** (day about 30 minutes, dusk and dawn about 6 minutes each, night about 6 to 12 minutes). It is computed from UTC time, so it needs no server and matches for every player, which also matters for the shared apartment building in `docs/APARTMENTS.md`. The length is one constant so it is easy to tune.

## 3. Phases of the day

Replace the two presets with a small set of keyframes. `set(t)` takes the time of day (0 to 24) and blends the two keyframes on either side.

| Time | Phase | Feel |
|---|---|---|
| 05:30 | Dawn | Cool blue going pink, long soft shadows, mist on the sea |
| 08:00 | Morning | Clean, bright, slightly cool |
| 13:00 | Midday | Brightest, short shadows (today's DAY preset) |
| 17:30 | Golden hour | Warm orange sun, long shadows, glass towers glow gold |
| 19:30 | Dusk | Pink and purple sky, lamps and windows switch on |
| 22:00 | Night | Today's NIGHT preset, moon on the water |

Each keyframe holds the values `sky.ts` already blends (sun and hemisphere colour and strength, fog, exposure, bloom) plus the **sun direction**.

## 4. Dynamic lighting

1. **The sun moves.** Its direction follows the time of day (rises in the east, sets in the west), so shadows turn and stretch. At night the same light becomes the moon (blue, weak, opposite side). The shadow camera keeps following the player as it does today.
2. **Sky and reflections.** Keep the painted dome, and add dawn and dusk skies to the cross-fade. Prefilter reflection maps for day, golden hour and night once at load, and switch between them at the keyframes so glass and car paint reflect the right sky.
3. **Lamps and windows switch on in a wave, not all at once.** Each lamp and window gets a small random offset around sunset (19:00 to 19:45), so the city lights up block by block. Same in reverse at dawn. This reuses the emissive materials and glow decals the style guide describes.
4. **A few real lights near the player.** Keep the style guide rule (night is mostly emissive plus bloom), and add a **pool of at most 6 real point lights** that move to the lamps, neon signs and shop doors nearest the camera. Far away, the emissive glow is enough; up close, light actually falls on the player and the street.
5. **Car headlights.** The player's car gets two real spot lights and red tail lights at dusk and night. Other cars use emissive headlight cones and glow decals on the road (no real lights).
6. **Interiors.** The home and shops follow the same clock: warm lamps on at night, sunlight through the windows during the day, matching the time outside.

## 5. Things that change with the time (gameplay)

Small touches that make the clock matter, without locking anyone out:
- **Neon Strip and the Arena** look their best at night: brighter signs, and a "Night owl" trophy for an Arena bet after 22:00 island time.
- **Wagie Burger night shift:** the same shift, with a "late night rush" look.
- **Fireworks** over the leaderboard square when a city market resolves at night.
- Nothing ever closes because it is night.

## 6. Performance budget

Keep the game fast on a mid-range laptop:
- One shadow-casting light (sun or moon). Point lights and headlights never cast shadows.
- At most 6 pooled point lights, plus 2 headlight spot lights, at any moment.
- Lamp and window switching is a value in the existing materials or instanced attributes; no new meshes per lamp.
- Update the lighting a few times per second unless the time is changing fast (toggle easing), not every frame.
- **Low quality setting:** no pooled lights and no headlight spot lights; emissive and bloom only.
- Check the frame rate in day, golden hour and night, both walking and driving, and post the numbers in each PR.

## 7. Build order (one PR each)

1. **Island clock and HUD clock:** the three modes, UTC-based time, keep the N key.
2. **Keyframes and moving sun:** dawn, morning, midday, golden hour, dusk and night presets, sun direction, dawn and dusk skies, reflection maps.
3. **Lights switching on in a wave:** lamps, windows, signs and neon timed around dusk and dawn.
4. **Dynamic lights:** pooled point lights near the player, headlights and tail lights on the player's car.
5. **Interiors follow the clock.**
6. **Night gameplay touches:** Night owl trophy, night shift look, fireworks.

Each PR includes screenshots at dawn, midday, golden hour, dusk and night, and the frame rate check.

## 8. Decisions for the founder

- Length of an island day (48 minutes proposed).
- Island time as the default, or the player's real local time.
