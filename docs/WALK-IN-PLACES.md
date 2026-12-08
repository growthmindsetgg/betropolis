# Walk-in places and shopkeepers

Status: plan, December 8, 2026. Builds on the doors from PR #8 and the walkable home. Part of `docs/GAME-DESIGN.md` (section 2, "Inside").

## 1. What we want

Today a door opens a panel over the blurred city. Next, every place becomes **a small room you walk into**. A shopkeeper stands behind the counter. You walk up and talk to them, and the conversation is how you buy, eat, work or bet.

Why it is more fun:
- **Places feel like places.** The neon of The Dive, the racks at Threads and the grill at Wagie Burger each have their own mood.
- **People give the city personality.** Shopkeepers remember you, roast your outfit, and celebrate your streak.
- **Shopkeepers feed the core loop.** Every shopkeeper has a market **rumour**: a real question with live odds, and a nudge to bet on it. Talking to people is how you discover markets around the city.

## 2. Player flow

1. Walk to a glowing door and press E (or click it). The door wipe plays, as it does today.
2. You appear just inside the door, in a dollhouse view like the home. WASD or click to walk.
3. The shopkeeper has a name tag and a small "!" bubble when they have something new for you (first visit, a rumour, a streak milestone).
4. Walk close: their floor ring glows and the prompt reads "E Talk to Coco". Click them from anywhere to walk over.
5. A **dialogue box** opens at the bottom of the screen: their portrait, their name, a line typed out letter by letter, and 2 to 4 choices.
6. A choice either continues the conversation or opens the **shop panel**. The panel docks on the right side while you stay in the room, so you can see your character wearing what you buy.
7. Leave by walking onto the door mat or pressing Esc. The wipe plays and you are back on the street, facing out.

Controls in dialogue: Space or click skips the typing, keys 1 to 4 pick a choice, and Esc closes.

## 3. The cast

Each place has one shopkeeper with a personality, what they handle, and a rumour category. The lines below set the tone; the dialogue files hold more.

| Place | Shopkeeper | Personality | What they do | Rumour category |
|---|---|---|---|---|
| Threads | **Coco**, stylist | Brutally honest about your fit | Clothes and hats. A **mirror** spot to try things on before buying | Pop culture |
| Island Motors | **Vince**, car salesman | Too smooth, "certified pre-pumped" | Cars and trade-ins; test drive later | Crypto (BTC, SOL) |
| The Dive | **Mo**, bartender | Seen every rug, calm | Drinks (hunger and Fed), the duel board. **Rivals sit at tables**: talk to one to challenge them | Sports |
| Wagie Burger | **Chad**, shift manager, and **Kim** on the till | Chad is a hard boss, Kim is your work friend | Chad starts the shift (at the grill station in the kitchen). Kim sells the menu | Whatever is trending |
| Corner Mart | **Auntie Pam** | Knows all the gossip | Groceries, veg box, "you look thin, eat something" when you are hungry | Politics and world news |
| City Centre gate | **Reginald**, doorman | Snobby, polite | Checks your rank; lets you in or tells you exactly how far you are | The weekly Big Question |
| Later: Casino | **Lucky**, croupier | Showman | Slots, crash, duels | None (the casino is the game) |
| Later: Stadium | **Gaffer**, bookie | Loud football fan | Football markets on match days | Football |

Sample lines:
- Coco, first visit: "Oh no. Who dressed you, a bear market? Let's fix this."
- Coco, wearing the Gold drip jacket: "Now THAT is exit liquidity energy. Love it."
- Vince: "This baby does zero to moon in four seconds. Financing? Sorry, only spot."
- Mo, after a losing streak: "Rough week? First one's on the house." (one free drink a day while on a 3+ loss streak)
- Chad, day 7 streak: "Seven days straight. You're Locked In, wagie. Respect."
- Auntie Pam, rumour: "People are saying the Fed cuts in December. 38 percent, they say. Me, I'd take that bet."
- Reginald, too low: "The Centre is for the top three, sir. You are 2,140 BPOL short of Juno Reef."

### How a rumour works
- The shopkeeper picks a live market in their category (Polymarket or pm-AMM, already loaded by `chain/polymarket.ts` and `chain/pmamm.ts`), says it in their own voice with the current odds, and offers "Open it on my phone" which opens BetOS on that card.
- One new rumour per shopkeeper per UTC day, so walking the city each day is how you find fresh markets.
- When a rumour you acted on wins, the shopkeeper congratulates you next visit (+ rapport, see 4).

## 4. Shopkeepers remember you (rapport)

- Each visit and purchase adds rapport. Levels: Stranger, Regular (5 visits), Friend (15), Family (40).
- Regulars get a small perk at that place: Coco 5 percent off, Mo a free drink a week, Kim a free fries with every shift, Auntie Pam a free veg box on Sundays, Vince a better trade-in (60 percent).
- Lines change with rapport, your hunger, your streak, your outfit, your rank, the time of day and recent wins or losses. That is what makes them feel alive, not more lines.
- New achievement: **Regular** (reach Regular with 3 shopkeepers), **Main Character** (Family with anyone).

## 5. How to build it (fits the current code)

### 5.1 One interior engine for every place
Generalise the home screen instead of writing a new one.
- Rename the contract in `iso/houseTypes.ts` to `InteriorWorld` (keep `HouseWorld` as an alias so the home keeps working). Add:
  ```ts
  npcs: {
    id: string            // 'coco'
    name: string          // 'Coco'
    look: Look            // reuse the player character model
    pos: { x: number; z: number; rotY: number }
    talkStand: { x: number; z: number } // where you stand to talk (glowing ring)
    dialogue: string      // id in game/dialogue.ts
  }[]
  exit: { x: number; z: number }       // door mat: walking onto it leaves
  ```
  `spots` stays for other interactables (Threads mirror, Wagie grill station, Dive duel board).
- Turn `screens/Room.tsx` into `screens/Interior.tsx` that renders any `InteriorWorld`. It already has click-to-walk (`iso/nav.ts`), glowing floor rings, the single floating label, the camera and the key handling. The home becomes `<Interior world={home} />`.
- NPC models: `character(look)` from `iso/models.ts`, with a breathing idle, turning the head toward the player within 4 m, and a wave when you walk in.

### 5.2 Rooms
- One file per room in `iso/interiors/` (`dive.ts`, `threads.ts`, `wagie.ts`, `mart.ts`, `motors.ts`), built with the same baking kit as `iso/house.ts`. About 9 x 7 m each, walls cut on the camera side like the home.
- Build lazily on first visit and cache (the home already does this). Import each room lazily so the first download stays small.
- `validateHouse` in `iso/house.ts` becomes `validateInterior` and also checks every `talkStand` and the `exit` are reachable from the spawn.

### 5.2b What each room looks like

Every interior shows what the place sells, so you know where you are before anyone talks. The things on display are the real items for sale, not decoration.

| Place | Room | Shopkeeper | What you can do there |
|---|---|---|---|
| **Threads** (clothes) | Outfits on the walls and on mannequins, a long mirror, a fitting-room curtain, a till | Coco at the till | Walk up to an outfit on the wall to try it on in the mirror, then buy it from Coco |
| **Wagie Burger** | Counter at the front; behind it a kitchen with grill, fryer, burger station and an order screen | Chad and Kim behind the counter | Order food at the counter; your shift happens in that kitchen, behind the counter |
| **Corner Mart** | Grocery shelves, a veg stand, drinks fridges, a till | Auntie Pam at the till | Pick items off the shelves and pay at the till |
| **Island Motors** | Showroom floor with the cars for sale on display, a desk, big windows | Vince at the desk | Walk around a car to see its price and buy it |
| **The Dive** (bar) | Bar counter with stools, a TV with live market odds, a duel table | Mo behind the bar | Duels at the table, rumours from Mo, odds on the TV |
| **The Arena** | Betting window, screens with the next race or bout, seats looking down on the track | Lucky at the betting window | Place a bet at the window, watch from the seats |

Rules for every room:
- Same art style as the city (`docs/STYLE-GUIDE.md`).
- One room each, no maze.
- The shopkeeper stands where you naturally walk to from the door.
- Lit by the same time of day as outside (`docs/DAY-NIGHT.md`).

### 5.3 Dialogue
New file `game/dialogue.ts`, data only:
```ts
type Cond = (p: Player, ctx: { place: Place; hour: number; rapport: number }) => boolean
interface Node {
  id: string
  lines: { text: string | ((p: Player) => string); when?: Cond }[] // first line whose `when` passes
  choices: { label: string; when?: Cond; next?: string; act?: Act }[]
}
type Act =
  | { kind: 'shop'; tab?: string }        // open the shop panel
  | { kind: 'buy'; item: string }         // quick buy (a drink at the bar)
  | { kind: 'shift' }                     // Wagie Burger shift
  | { kind: 'rumour' }                    // open BetOS on today's rumour
  | { kind: 'duel'; rival: string }       // challenge a rival at The Dive
  | { kind: 'leave' }
```
- `components/DialogueBox.tsx`: portrait (from `game/Avatar.tsx`), name plate, typewriter text, numbered choices, a little "blip" sound per letter when sound lands.
- Spending still goes through the typed actions in `game/state.ts` (`buyFood`, `shift`, and so on). Dialogue never writes cash directly.

### 5.4 Shop panels
- The existing shop screens (`Clothing`, `Dealership`, `Bar` in `screens/Places.tsx`, `WagieBurger` and `CornerMart` in `screens/Food.tsx`) become **side panels** opened by a dialogue action. Remove their "Leave" header: you leave by walking out.
- The Wagie Burger shift mini-game moves to the grill station spot in the kitchen; the counter menu is Kim's panel.

### 5.5 App and the city
- `App.tsx`: entering a place shows `<Interior>` for that place instead of the panel over the city.
- Keep the city mounted but **paused** (stop its render loop, hide its canvas) so walking out is instant and you land on the mat where you entered (`returnTo` in `screens/City.tsx` already does this).
- Add a `paused` flag to `IsoView` (`iso/engine.ts`) that skips the update and render while set.

### 5.6 Saved state
Add to `Player` in `game/state.ts` (optional, with defaults in `withDefaults`):
```ts
npc?: Record<string, { visits: number; rapport: number; lastRumourDay: number; lastSeen: number }>
```

## 6. Build order (one PR each)
1. **Interior engine + The Dive**: rename the contract, `Interior.tsx`, `DialogueBox`, `dialogue.ts`, Mo, two rivals at tables you can challenge, the duel board. The Dive goes first because it is the most social place.
2. **Threads**: Coco and the mirror (your character turns slowly while the outfit panel is open).
3. **Wagie Burger**: Kim at the till, Chad and the grill station for the shift.
4. **Corner Mart**: Auntie Pam, groceries, rumours about world news.
5. **Island Motors**: Vince and a car on a turntable.
6. **City Centre gate**: Reginald (outdoors, no interior needed).
7. **Rapport and rumours** across all shopkeepers, plus the Regular and Main Character achievements.

## 7. Done means (for each place)
- You can walk in, walk around without getting stuck, talk to the shopkeeper by E or click, and walk out by the door or Esc.
- Every purchase from the old panel still works from the dialogue.
- First visit has its own greeting; the shopkeeper says something different when you are hungry, on a streak, or wearing something you bought there.
- The rumour opens a real market.
- Works with keyboard only and with mouse only. Tested in the browser; what was checked is listed in the PR.

## 8. Not now
- Voice acting, branching quest chains, NPCs walking around the city, other players inside shops (multiplayer, Phase 6).
