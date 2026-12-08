# Plan: market venues, one building per kind of prediction market

Status: plan, not built. Extends `GAME-DESIGN.md` section 7 (districts) and 7b (real markets as games).

## 1. The idea

Today every real market lives on the PC at home (BetOS). The city has no building about markets themselves: the Arena is a house-run BPOL game, not a real market.

Instead, each **kind of market gets its own building** in the city. You go to the Stock Exchange to bet on BTC, the Stadium for football, the Town Hall for elections. Each venue has:
- **a big board** showing live markets in its category, and a **counter or pit** where you bet
- **a crowd** of NPCs that reacts to the real odds and prices moving
- **a watch party** when a big market in its category settles: a countdown, the result on the screen, fireworks for the winning side

The PC at home stays as the "trade from bed" option. The venues are where betting feels like an event.

## 2. Where the markets come from

| Source | What you can do |
|---|---|
| Solana devnet (pm-AMM) | Real bets with a wallet, as in BetOS today |
| Polymarket | Live odds, read only. "Open a city market on this" turns one into a city market you can bet on |
| City markets | Player-made markets, practice mode without a wallet |

Each venue filters markets by category, using Polymarket's tags (crypto, sports, politics and so on) plus keywords in the question for our own markets. One shared function in `chain/` returns the markets for a venue, so every building reuses it.

## 3. The venues

| Venue | Markets | Look and crowd |
|---|---|---|
| **Stock Exchange** (first) | Crypto and stocks: BTC, SOL, ETH, Nvidia, Tesla, the S&P 500, Fed rates, CPI | Trading floor full of traders (section 4) |
| **Football Stadium** | Football | Stands, pitch, fixture board at the gate. On match days the stands fill with fans in team colours, and calls made inside count double on the weekly board |
| **Sports Park** | Tennis, basketball, F1 and other sports | A tennis court, a basketball court and a pit lane, each with its own small screen. Watch parties for finals |
| **Town Hall** | Politics and elections | Debate stage, campaign posters, a countdown to election night. Supporters of both sides fill the square |
| **Weather Station** | Weather and climate | Radar screens. Weather markets drive the in-game weather |
| **Cinema** (red carpet) | Pop culture, awards, music | Red carpet, camera flashes, an awards-night countdown |
| **Tech Campus** | AI and tech | Launch-event stage with a "Will it ship by Friday?" board |
| **Esports Arena** | Gaming and esports | Neon, gaming chairs, a crowd watching the big screen |

Each venue fits a district in `GAME-DESIGN.md` section 7 (Stock Exchange in Downtown, Stadium and Sports Park on the edge of the island, Town Hall in the City Centre, Cinema and Esports Arena on the Neon Strip).

## 4. Stock Exchange in detail (build first)

The busiest, loudest building in the city, and the best one for a demo.

**Outside:** a tall classical building in Downtown with columns and a huge LED ticker wrapping the front, scrolling live BTC, SOL and ETH prices (green up, red down). A bronze bull statue on the steps.

**Inside:** one big trading floor.
- **The big board** fills the back wall: live prices and the open markets, each with its odds.
- **Ticker tape** runs around all the walls.
- **The crowd:** 20 to 40 NPC traders in jackets and lanyards, standing in groups around three trading pits. They wave tickets, shout, point at the board, high-five and jump. Speech bubbles use live data ("SOL just ripped 3 percent!", "Sell, sell, sell!").
- **The crowd follows the market:**

  | Real move | What the crowd does |
  |---|---|
  | BTC or SOL up more than 1 percent in the last 5 minutes | Cheering, jumping, tickets thrown in the air, green confetti |
  | Down more than 1 percent | Head in hands, shouting, red flashing board |
  | Flat | Normal floor noise and pointing |
- **The opening bell:** a bell rings at the top of each island hour, and the crowd roars.

**How you bet:**
1. Walk into one of the three pits: **Crypto**, **Stocks**, or **Rates and macro** (Fed, CPI).
2. Talk to the pit trader (an NPC, as in `WALK-IN-PLACES.md`). The BetOS card deck opens for that pit only, so it's one market at a time.
3. Bet as in BetOS: with a wallet on Solana devnet, or in practice mode. Polymarket-only markets offer "Open a city market on this".
4. When you place a bet, the traders around you cheer.

**Watch party:** when a crypto or stock market you bet on settles, the board counts down from 10, your result appears, and the floor goes wild for the winning side.

**Trophies:**
- "Opening Bell": bet in the pit when the bell rings.
- "Wolf of Betropolis": win 5 Stock Exchange bets.

## 5. Keep it fast

- The crowd uses the same few character models and animations, drawn as instanced meshes. Only the 6 nearest NPCs get speech bubbles.
- Prices and odds refresh every 30 seconds (Polymarket) or 15 seconds (devnet), shared by every screen in the building.
- The building interior loads only when you walk in.
- The frame rate is checked in a full crowd and posted in the PR.

## 6. Build order (one PR each)

1. **Shared category filter** in `chain/`, plus a "Pit" view of BetOS that shows one category.
2. **Stock Exchange outside:** building, ticker and bull statue.
3. **Stock Exchange inside:** floor, big board, pits, pit traders, betting.
4. **The crowd:** NPC traders, reactions to real price moves, the opening bell.
5. **Watch parties and trophies** for the Stock Exchange.
6. **Football Stadium**, then the Sports Park, then the others, one per PR, reusing the same parts (board, counter, crowd, watch party).

Each PR includes screenshots and states what was tested in the browser.

## 7. Decisions for the founder

- Which venue comes second after the Stock Exchange (Stadium proposed).
- Whether calls made inside a venue count double on the weekly board, or only at the Stadium on match days.
