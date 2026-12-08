# Betropolis: Degen City game design

Status: plan approved for building, December 8, 2026. Built from two design reviews (game logic and economy, visual and UX) of the live game and the code.

## 1. Why it is fun: one verb

Everything in the city feeds one action: **make a call**. You pick a side on a real question and put BPOL on it. Every other system exists to:

- give you BPOL to call with (Wagie Burger shifts, quests, achievements, winnings),
- make a call tenser or more meaningful (hunger, districts, matchday, rivals),
- or let you show off what your calls earned (clothes, cars, homes, the leaderboard, the city centre).

A feature that does not do one of these three is cut.

### The four loops

| Loop | What you do | What makes it good |
|---|---|---|
| **30 seconds** | Flip one market card on the PC or at a venue, pick YES or NO, stake, stamp. Or one slot spin or duel round. | Tension ("the crowd says 72 percent, am I smarter?"), a clear "win X / lose Y" before you commit, a stamp and coins flying |
| **5 minutes** | An errand: eat, travel to a district, make 3 to 5 calls in its category, maybe a duel, buy one thing, head home | Hunger is ticking, a short market is closing, something new to wear |
| **1 session (20 to 30 min)** | **Settlement morning**: open yesterday's tickets one by one like envelopes, work your Wagie Burger shift, spend winnings, do the 3 daily quests, check your rank | The reveal is the best moment in the game |
| **1 week** | **Season**: weekly Net worth and Caller boards, Sunday matchday at the stadium, a key to the city centre for the top players | A leaderboard race and a place only winners can enter |

### Design rules

1. A system stays only if it feeds the call loop.
2. One play currency: **BPOL**. SOL and mUSDC are the real on-chain "pro desk"; they give badges and a small flat bounty, never a proportional BPOL mint.
3. Reward presence, never punish absence: hunger stops falling while you are offline, streaks have a freeze, starving costs your edge, not your savings.
4. Every action gets three kinds of feedback: something moves, something sounds, a number changes where you can see it. Nothing blocks input for more than 0.9 s.
5. No floating web buttons in the 3D world. You walk to things; doors and objects light up.

## 2. Moving around

### Doors (stores and buildings)
- Far away: the shop sign glows. Closer (under 20 m): the door frame pulses slowly.
- In range (under 3 m) or under the mouse: the door gets a gold outline and glow, and a prompt "E Enter Threads" appears above it. Locked doors glow red and show what unlocks them.
- Click a door from anywhere: you **walk there**, you do not teleport. Any movement key cancels.
- Entering: the door swings open, warm light spills out, a circle wipe in the shop's colour (under 1 s). Leaving puts you on the mat facing the street.
- Inside, for now, the shop opens as a panel sliding over the frozen, blurred city. Next, every place becomes a small room you walk into and a shopkeeper you talk to: see `docs/WALK-IN-PLACES.md`.

### Home
- You spawn in the open living room, not wedged by the door, and the first prompt is never "go outside".
- **Click the floor to walk there** (pathfinding round furniture), or use WASD. Clicking the PC, bed or wardrobe walks you to it and then uses it.
- The camera follows you fully and opens with a wide shot so you can see the whole flat.
- Furniture lights up when you are close or hover it. No floating labels. Things off screen get an arrow at the edge.
- Keys work on any keyboard layout (key codes, not letters).

## 3. The PC: BetOS 95

A pixel retro operating system that shows **one market at a time**, like a card.

- Fonts: Press Start 2P (titles, YES/NO), VT323 (numbers). Hard 2 px bevels, no rounded corners, CRT scanlines, Solana purple and green title bar.
- Channels: **Solana** (pm-AMM, live devnet trading), **World** (Polymarket, read only, "open a city market on this"), **City** (player markets, last card is "+ New market"), **My bets** (claimable first).
- Controls: A / D or arrows flip, Y / N pick a side, 1 to 5 stake chips, Enter confirm, Esc back. Swipe on touch. Swipe never places a bet.
- Flow: card, pick side, ticket shows stake and "if YES wins you get X", confirm, a "BET PLACED" stamp slams down, coins fly to your balance, next card slides in.
- Hungry players see the crowd odds as TV static (see 4).

## 4. Needs: hunger

One need, done well. Hunger runs 100 to 0, falls slowly while you play (one full bar in about 3 hours), and **never drops below 40 while you are offline**.

**Starving penalty: Brain fog.** Below 25 hunger:
- the crowd odds on market cards turn to TV static (you can still call, blind),
- your streak bonus pauses (it is not lost),
- your maximum stake halves.

At 0 you faint and wake at the clinic with a small bill (at most 100 BPOL). Nothing you own is taken, and one meal fixes it.

Being **Fed** (after a proper meal, 2 hours) adds 5 percent to winning calls, capped per day. So "eat before matchday" is real advice.

Food: snack 15 BPOL, meal 40, feast 80. Food counters are walk-up windows (no interior needed).

Groceries: the **Corner Mart** sells raw food (veg, eggs, rice, noodles) cheaper than restaurants. You cook at the home kitchen (a short cooking mini-game: hit the timing), which gives more hunger per BPOL than eating out. Restaurants are faster and give the Fed buff; cooking is the thrifty option. Food sits in your inventory until you eat it.

## 5. Daily check-in: the shift at Wagie Burger

Crypto culture joke: when you get rekt, you go back to flipping burgers. So the daily check-in is **clocking in for a shift at Wagie Burger** (a fast-food joint in the Harbour), not just sleeping.

- Walk in, put on the cap, clock in. A 30 to 60 second shift mini-game: orders pop up (burger, fries, shake), you assemble them in time. Pay 100 BPOL plus 25 per streak day, up to 300, plus tips for a perfect shift.
- One shift per UTC day. Streak freeze once a week. Day 7 bonus (750), day 14 (the Wagie cap, a rare hat), day 30 ("Employee of the Month" title and 3,000).
- If your cash drops under 100, the manager offers an **extra shift** (smaller pay): you can always grind your way back, so nobody is ever fully out of the game.
- The bed stays as the place you rest and save; sleeping ends the day and shows tomorrow's market recap.
- Days use UTC and only move forward, so changing the clock does nothing.

### Quests and achievements
- **3 daily quests** about the core loop ("make 5 calls", "call against the crowd", "eat before noon", "visit 3 districts"), 60 to 150 each.
- **Achievements with degen names**, each with a banner, sound and a spot on the trophy shelf at home:

| Achievement | How |
|---|---|
| Wagmi | Move in and work your first shift |
| Locked In | 7-day shift streak |
| Employee of the Month | 30-day shift streak |
| First Call | Place your first call |
| Called It | Win a call |
| Contrarian | Win a call the crowd priced under 25 percent |
| Hot Hand | 5 winning calls in a row |
| Oracle | 10 winning calls in a row |
| Diamond Hands | Hold a call to resolution that was down more than 30 percent and win |
| Paper Hands | Sell a call early that would have won (a joke badge) |
| All In | Put your whole balance on one call or spin, and win |
| Rugged | Lose an All In (joke badge, unlocks a sad hat) |
| Back to the Grill | Take an extra shift after going broke |
| Exit Liquidity | Buy into a market at over 90 percent and lose |
| Touch Grass | Visit every district |
| Well Fed | Stay above 50 hunger for 7 days |
| Whale | Reach 100,000 net worth |
| Keys to the City | Earn a season key to the centre |
| Calibrated | 50+ resolved calls with a Brier score under 0.20 |

## 5b. Character, creator and inventory

- **Creator redesigned as a game screen**, not a form: your character stands large in the middle on a turntable in a pixel-art backdrop; left side picks body (skin, hair, face), right side picks style; a "Surprise me" button and a prefilled fun name, so "Move in" works instantly. Traits are shown as four cards with a one-line play style each.
- **Inventory (I key, or the backpack in the HUD)**: a grid of everything you own, in tabs: Wear (outfits, hats, jerseys), Food (groceries and meals you can eat now), Rides (cars), Home (furniture), Cards (your won calls as collectible cards, see 7b), Trophies (achievements). Wear and eat straight from it. Sell at the pawn shop for resale value.

## 6. Casino and PvP mini-games

One casino on the Neon Strip, three games, all in BPOL only (never SOL):

| Game | Type | House edge | Limits |
|---|---|---|---|
| Slots "Bull Run" (SOL, BTC, rocket, diamond hands, chart, rug) | solo | 5 percent | 10 to 200 |
| Crash "Liquidation" (a chart climbs, cash out before the rug) | solo | 3 percent | 10 to 500 |
| Duels: coin flip, dice | player vs player (NPC rivals until multiplayer) | 2.5 percent rake | 10 to 1,000 |

Player-friendly limits enforced in code: a daily loss limit, a 10-minute cooldown after 10 losses in a row, a reality check every 30 minutes, no BPOL top-up from inside the casino, a self-exclusion switch, and the casino unlocks only after 10 market calls. Payout tables and return rates are printed on every machine. Fairness: commit and reveal now, server seeds with multiplayer, on-chain randomness (VRF) later.

## 7. The map: six districts

Each district has one market category, one climate effect and two or three places.

| District | Where | Climate effect | Places | Market category |
|---|---|---|---|---|
| **Harbour** (start) | west and middle blocks, marina | none; bus stop to every district | Home, Diner, Threads, Motors, Pawn shop, Clinic, Exchange Tower, Food Pier | Crypto |
| **Neon Strip** | east blocks (hotel becomes the casino) | always dusk, hunger falls 25 percent faster | Casino, The Dive (duel board), Ramen | Pop culture |
| **Sunbaked Dunes** | new east island over a bridge | heat: hunger 1.5x unless Hydrated (a drink) or in a car | **Stadium**, Oasis food truck, jersey stand | **Football** and sports |
| **Frostpeak** | north blocks and a north isle | cold: hunger 2x unless you wear a warm outfit or had cocoa | Weather Station, Ski Lodge cafe, ice rink | Weather |
| **Windy Coast** | north-east headland | wind slows walking, hats blow off (pick them up) | News Cafe, Estate agent, lighthouse lookout | Politics and world news |
| **City Centre** (gated) | the gold block | status: the week's #1 is on the skyline billboard | High-roller lounge, Penthouse, Oracle Hall | The weekly Big Question |

Each district has its own lighting, fog and one weather effect (snow, wind streaks, heat shimmer, neon), blended as you cross over, with a title card the first time you arrive ("NEON STRIP"). Districts unlock by level, so the map teaches one market category at a time.

## 7b. Making real prediction markets fun (not just "a building per category")

A stadium alone is only a skin on a list of markets. These are the mechanics that make real markets feel like a game. They are ranked by fun for the effort.

1. **Coin Derby (race track).** A short race every 15 minutes where the runners are BTC, SOL, ETH and a meme coin, and each runner's speed is its **real price change** during the race. You back a runner in BPOL before the gate opens, then watch it run live in the city. A real market you can watch resolve in minutes, with the tension of a horse race. This is the signature attraction.
2. **Call Cards (collect your wins).** Every call you win becomes a trading card in your inventory: the question, your side, the odds you got and the date. Rarity comes from how unlikely your side was (a 10 percent call that won is a gold card). Cards fill a binder, show on your trophy shelf and later can be traded. It turns a good prediction into something you own and can show off.
3. **Watch parties.** When a big market resolves (an election, a match, a CPI print), the matching venue throws a party: the bar or stadium fills with NPCs, a countdown runs on the big screen, everyone's tickets reveal at once, fireworks for the winning side. Resolution becomes an event you go to.
4. **Parlay Pub.** Combine 2 to 4 calls into one ticket for a bigger multiplier. Building a parlay is a little puzzle; watching the legs land one by one is a slow-burn thrill.
5. **Settlement morning newspaper.** The *Betropolis Daily* lands at your door: headlines are yesterday's resolved markets, with your name in print when you called it right ("Local wagie calls the Fed cut at 18 percent").
6. **The world reacts to real markets.** Weather markets drive the in-game weather; a big SOL move makes the Exchange Tower ticker flash and NPCs cheer or cry; a match day fills the streets with team colours.
7. **Venues by category** (the stadium for football, the weather station, the news cafe, the exchange tower) stay, but as places for the events above, not just menus.

### Football stadium
Football markets from Polymarket on a fixture board at the gate. On match days the stands fill with fans; calls made inside count double on the weekly Caller board and give a ticket-stub Call Card. Watch parties happen here for big matches. Jerseys give bragging rights when your team wins.

## 7c. Art direction: cozy pixel town

Target look: the warm pixel-art town style the founder shared (thatched and tiled cottages, dirt paths, rivers and waterfalls, wooden bridges, lanterns, glowing windows at night, a lighthouse on a rocky isle under the moon).

- Render the 3D world through the engine's existing pixel mode (low-resolution render, nearest-neighbour upscale) with a limited, warm palette, outlines, and dithered shadows, so 3D movement keeps working but reads as pixel art.
- Replace the flat low-poly city with a **day and night cycle**: golden afternoon, lantern-lit evenings with glowing windows and a moon on the water.
- Nature as the default between districts: rivers with waterfalls, wooden and stone bridges, fenced gardens, flowers, rocks, big round trees. Roads become dirt and cobble paths in the cozy areas; the Neon Strip and city centre keep the crypto-city contrast.
- One art style for home and city (today they look like two different games).

### Walking should be fun on its own
Alleys through big blocks, a boardwalk, jump pads on the beach, a slide off the pier, 12 hidden Golden Tickets (full set unlocks a gold hat), photo spots, and NPCs whose speech bubbles use live market data ("SOL is up 6 percent today!"). Fireworks over the leaderboard square when a city market resolves.

### Collisions in the city
Nothing passes through anything else:
- **Your car** stops against traffic, parked cars and walls with a small bump and a camera shake. Pedestrians in its way jump aside with a shout. The car never runs through or over anyone, and it slows to a stop if they can't move.
- **Traffic cars** brake for your car, for pedestrians and for you on foot, then drive on.
- **On foot**, you can't walk through pedestrians, other players, cars or the rivals; you slide around them.
- **Pedestrians** step around each other and around you instead of overlapping.
- **Keep it cheap:** simple circles for people and boxes for cars, checked only against things nearby (a grid of the city, not every object against every object).

## 8. Economy (all in BPOL)

A free, active player nets about **450 BPOL a day**: a suit in 3 days, a jacket in a week, the crown or a supercar in 2 to 3 weeks. Prediction skill moves you faster or slower.

- **In**: start 2,000; daily shift 100 to 300; quests about 300 a day; achievements about 12,000 in total; calls (zero sum, 2 percent rake); on-chain bounty 50 per winning SOL/mUSDC claim, at most 5 a day; exchange 1 SOL = 10,000 BPOL, at most 0.2 SOL a day, never counted on leaderboards.
- **Out**: food (100 to 150 a day), rent (0 to 2,500 a week), market rake, casino edge, duel rake, shops (resale at 50 percent at the pawn shop), clinic, bus fare (free with a car).
- **Wealth** on the leaderboard = cash + 50 percent of what you paid for items, minus BPOL bought with SOL.

### Traits, rebalanced
| Trait | Perk |
|---|---|
| Gambler | Higher duel cap, one free crash round a day, higher casino loss limit |
| Hustler | +10 percent on check-in, quests and achievements (not on winnings) |
| Analyst | "Smart money" hints on cards, and one 50 percent insurance a day on a losing call |
| Baller | 15 percent off shops, resale at 65 percent, rent 10 percent off |

## 9. Bugs found in the current build (fix first)

1. Practice mode (no wallet) lets you resolve the seeded markets yourself: about 100,000 BPOL in four clicks. Fix: you only resolve markets you created; seeded ones resolve on their own.
2. Practice bar: the rival never stakes and you settle your own bet. Fix: the rival stakes, a fair roll settles.
3. On-chain wins pay twice (keep the SOL profit and get BPOL at the exchange rate). Fix: a flat, capped bounty.
4. Wash trading between two of your own wallets, and the pm-AMM cost basis kept in the browser. Fixed by the same flat bounty.
5. The city centre gate can be bought with free devnet SOL, and rivals never move. Fix: bought BPOL does not count; rivals simulate; weekly season key.
6. Item value counts at full price, so Ballers gain wealth by shopping. Fix: resale value.
7. Allowance can be claimed again by changing the clock or timezone. Fix: UTC day index that only moves forward.
8. Losses only count when you press "Close position". Fix: settle tickets automatically.
9. "New character" is a free 2,000 BPOL bailout and silently wipes BPOL bought with SOL. Fix: clear warning, smaller restart grant.
10. The exchange can take SOL and credit nothing if confirmation times out. Fix: keep the signature as pending and re-check.
11. The "Connect wallet" button in the HUD is white on white.
12. Floating buttons let you enter places from 90 m away; the home spawn shows "go outside" first; WASD fails on AZERTY; no touch controls.

## 10. Build order

| Phase | What | Needs |
|---|---|---|
| **1. Feel and controls** (built Dec 8; reset warning and stuck exchange payments move to phase 3) | Door highlight and click-to-walk entry, enter/leave transition, shop panel over the city; home spawn, click-to-move, follow camera, furniture highlight; key codes; HUD fixes; the economy exploits in section 9 | local only |
| **2. BetOS 95** | One-card PC for all channels, stamp and coins, My bets, Esc and focus trap, a small sound set | local only |
| **3. Daily life** (creator, bag, hunger, food, Wagie Burger shifts, achievements built Dec 8; Brain fog effects on markets come with BetOS) | New creator, inventory, hunger with Brain fog, food counters and Corner Mart groceries, cooking, Wagie Burger shifts with streaks, quests, degen achievements, ledger, coins flying to the HUD | local only, Player v2 with a migration |
| **3b. Cozy pixel art pass** | Pixel render, warm palette, day and night, lanterns, rivers, bridges, one style for home and city | local only |
| **3c. Real markets as games** | Coin Derby race track, Call Cards binder, settlement newspaper, watch parties | local only, live price feed |
| **4. Neon Strip** | District lighting and title cards, casino with slots and crash, duels against simulated rivals, simulated rival economy, weekly seasons | local only |
| **5. More districts** | Sunbaked Dunes island with the stadium and football cards, Frostpeak with weather markets, Windy Coast with politics, 3D interiors for The Dive, Threads and the casino, touch controls | local only |
| **6. Multiplayer** | Accounts by wallet signature, balances on a server, real duels, other players visible in the city, visiting homes | backend |
| **7. On chain** | BPOL token (docs/BPOL.md), on-chain duels with VRF, BPOL pools for city and football markets | Solana program |
