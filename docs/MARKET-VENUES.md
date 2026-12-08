# Plan: market venues, one building per kind of prediction market

Status: plan, version 2 (December 9, 2026). The Stock Exchange is built (PR #24); every other venue below is not built yet. Extends `GAME-DESIGN.md` section 7 (districts) and 7b (real markets as games).

## 1. What exists today (checked on `main`, December 9)

| Building | Built? | What it does today |
|---|---|---|
| **Stock Exchange** | Yes (PR #24) | Building with ticker, trading floor, three pits (Crypto, Macro, Tech), a crowd that cheers or despairs with the live BTC and SOL move, green confetti, the opening bell. Each pit opens BetOS filtered to that pit |
| **The Arena** | Yes (PR #13, #14) | Horse race and Rooster Rumble in BPOL. A house-run game, **not a real prediction market** |
| Football Stadium | **No** | |
| Sports Park (tennis, basketball) | **No** | |
| Speedway (F1, motorsport) | **No** | |
| Fight Club (UFC, boxing) | **No** | |
| Esports Arena | **No** | |
| Town Hall (elections) | **No** | |
| World Forum (geopolitics, summits) | **No** | |
| Central Bank (Fed, rates, CPI) | **No** (today: the Macro pit inside the Stock Exchange) | |
| Tech Campus (AI, launches, IPOs) | **No** (today: the Tech pit inside the Stock Exchange) | |
| Cinema (awards, box office, music) | **No** | |
| Weather Station | **No** | |
| Launch Pad (space launches) | **No** | |
| Newsstand (today's trending markets) | **No** | |

Still missing at the Stock Exchange: watch parties, its trophies ("Opening Bell", "Wolf of Betropolis") and pit trader NPCs you talk to.

## 2. Every prediction market topic gets a home

Polymarket groups markets into categories (Sports, Politics, Crypto, Finance, Tech, Culture, World, Weather and so on). Each category gets a building in the district that already owns that category in `GAME-DESIGN.md` section 7.

| Topic | Building | District | Signature moment |
|---|---|---|---|
| Football (soccer, NFL) | **Football Stadium** | Sunbaked Dunes | Match day: the stands fill, floodlights on, full-time fireworks in the winner's colours (section 5) |
| Basketball, tennis | **Sports Park** | Sunbaked Dunes | Courts with their own screens; finals watch party courtside |
| F1, motorsport | **Speedway** | Sunbaked Dunes | Pit lane grandstand; cars do laps while the race market is open |
| UFC, boxing | **Fight Club** | Neon Strip | A ring under one spotlight; walkout music when a fight market goes live |
| Esports, gaming | **Esports Arena** | Neon Strip | Neon stage, players in gaming chairs, the crowd watches the big screen (section 6) |
| Elections, local politics | **Town Hall** | Windy Coast | Election night: results board, two crowds in the square, confetti for the winner (section 7) |
| Geopolitics, summits, trade | **World Forum** | Windy Coast | Flags of every country, a summit table, a "breaking" news ticker |
| Crypto, stocks | **Stock Exchange** (built) | Harbour | Bull runs, sell-offs, the opening bell |
| Fed, rates, CPI, jobs | **Central Bank** | Harbour, next to the Exchange | Vault door, a "rate decision" countdown clock, the crowd goes silent before the number |
| AI, tech, launches, IPOs | **Tech Campus** | Harbour | Keynote stage with a "Will it ship by Friday?" board (section 7) |
| Awards, box office, music | **Cinema** (red carpet) | Neon Strip | Red carpet, camera flashes, envelope opening on awards night |
| Weather, climate | **Weather Station** | Frostpeak | Radar screens; weather markets drive the in-game weather |
| Space launches | **Launch Pad** | Frostpeak headland | A rocket on the pad; a real countdown when a launch market is due |
| Whatever is trending | **Newsstand** (a kiosk in every district) | Everywhere | Today's 5 hottest markets on the front page; the paper boy shouts the headline |

**Topics we leave out of the game on purpose:** markets about deaths, wars, attacks, disasters and named private people. They don't fit a cartoon city and they look bad to judges and players. The category filter drops them (section 3.1).

## 3. The venue kit (build once, every building reuses it)

The Stadium is a lot of work. The next ten buildings are cheap because they reuse its parts.

### 3.1 Markets per venue (`chain/venues.ts`)
- One function, `marketsFor(venue): Promise<VenueMarket[]>`, merging three sources:
  - **Polymarket** (read only): filter by the event's tags from the Gamma API. Verify the exact tag parameter in the first PR. Fall back to keyword matching on the question, as the Stock Exchange already does (`KEYWORDS` in `screens/StockExchange.tsx`, which moves here).
  - **City markets** (our Anchor program on devnet, practice mode without a wallet): keyword match.
  - **pm-AMM** on devnet: keyword match (today these are mostly crypto).
- A blocklist for the topics in section 2.
- One shared cache: Polymarket refreshes every 30 seconds and devnet every 15, so walking between buildings never refetches.

### 3.2 Bettable versions of real-world markets ("fixture markets")
Today Polymarket odds are read only, and a city market is settled by whoever created it, which a judge can call a trust problem. Venues fix both:
- A small scheduled job (a Vercel cron route) uses the **city arbiter wallet** to create a city market for each big Polymarket question in a venue's category (for example "Will Arsenal beat Chelsea on Saturday?"), with the same close time.
- When Polymarket settles, the same job resolves our market the same way. The card says **"Settled by the city arbiter from Polymarket's result"** and links to the Polymarket page.
- The arbiter key lives only in Vercel's server secrets, never in the browser or the repo.
- Players bet in practice mode, or on devnet with a wallet, exactly as BetOS works today.

### 3.3 Inside every venue
- **Outside:** a landmark building with a big screen over the door showing the venue's hottest market and a countdown.
- **Big board** on the back wall: the open markets, odds and time left.
- **Counter NPC** (bookie, clerk, croupier) from `WALK-IN-PLACES.md`. Talking opens the **venue deck**: the BetOS card deck filtered to this venue, in the venue's own colours.
- **Crowd:** instanced low-poly fans (one draw call for hundreds), 4 to 6 animated people near you, reactions tied to odds moves.
- **Watch party:** when a market you bet on in this venue settles, the board counts down from 10, everyone's tickets flip, fireworks or confetti go off in the winner's colour, and your payout flies into the HUD coin counter.
- **Trophies:** two per venue.

### 3.4 Performance budget (posted in every PR)
- Interiors load only when you walk in, as their own code chunk.
- 60 fps on a mid-range laptop, never below 30, measured with a full crowd.
- Phones: half the crowd, no shadows, same gameplay.

## 4. Honest about what's real

Every venue card shows where the market lives: **Solana devnet**, **Practice** or **Polymarket odds**. Nothing pretends to be live sport. The pitch and courts show ambient players and crowd reactions driven by the real odds. They never show a made-up score as if it were the real match. A live score feed would be a separate decision (section 9).

## 5. Football Stadium in depth (the flagship, build first)

The goal is the moment a judge or player remembers: walking out of the tunnel into a full stadium under floodlights, with a bet riding on the match.

### 5.1 Outside
- A bowl stadium on the Sunbaked Dunes island, big enough to see from the Harbour across the bridge. Its four **floodlight towers** turn on at dusk and on match days, so you can find it from anywhere at night.
- **Giant screen** over the main gate: the next big fixture, both teams' colours, live odds and a kick-off countdown.
- **Ticket booth and turnstiles** at the gate, with the door glow from PR #20.
- **Jersey stand:** club scarves and shirts as cosmetics, worn in the city too. **Food truck:** hot dogs for hunger, and drinks for "Hydrated" against the dunes heat.
- On match days, NPC fans in team colours stream across the bridge 30 minutes before kick-off.

### 5.2 Inside: the route
1. **Concourse** behind the stands: the bookie window with **Gaffer** (loud, superstitious, wears both teams' scarves "to be safe"), the fixture board and the jersey stand.
2. **The tunnel:** walk up and out into the bowl. On the first entry of each visit, the camera does one slow sweep of the full stadium.
3. **Your seat:** sit down with E. The camera settles behind you looking at the pitch. You can bet from your seat with the venue deck.

### 5.3 Match day cycle (driven by real markets)

| Phase | When | What you see | What you can do |
|---|---|---|---|
| **Pre-match** | Until kick-off | Players warming up, stands filling, both team colours on the big screen with odds | Bet; pick the team you support for this match |
| **Live** | Kick-off to market close | Ambient play on the pitch, chants, flags. A **momentum bar** on the big screen moves with the live odds; a swing of 5 points or more makes your side's stand roar or groan | Watch. Bets close when the market closes |
| **Full time** | When the market settles | Watch party: countdown, result, fireworks in the winner's colours, losing fans walk out | Collect winnings and trophies |
| **Off-day** | No fixture within 24 hours | Groundskeeper mowing, a youth team training, the board shows the next fixtures | Bet on fixtures later in the week |

### 5.4 Betting at the Stadium
- Polymarket lists a football match as separate yes/no markets ("Arsenal win?", "Draw?", "Chelsea win?"). The Stadium groups them into **one match card** with three big buttons, **HOME**, **DRAW** and **AWAY**, each showing its odds. Picking one bets "Yes" on that market. It reads like real football betting while staying a prediction market underneath.
- Stake chips, keys and Brain fog work as in BetOS. Here the side keys are 1, X and 2 instead of Y and N.
- An **"Upset"** tag when you back a side under 30 percent.
- Calls made from your seat before kick-off count double on the weekly board (founder decision, section 9).

### 5.5 Progress and status
- **Pick a club** on your first visit. Your character wears its scarf in the stands and sits in its end.
- **Season ticket** (BPOL, weekly): a reserved seat with your name on it and a free hot dog each match day.
- **Trophies:** "Twelfth Man" (5 match bets), "Called the Upset" (win a bet under 30 percent), "Season Ticket Holder".

### 5.6 Polish checklist (what "well polished" means here)
- **Lighting:** at night the pitch is the brightest thing on the island, with bloom on the floodlight towers. This goes with the night lighting fix (night is too dark today; see `DAY-NIGHT.md`).
- **Crowd:** about 2,000 instanced fans in team colours, waving and jumping in waves, plus 6 fully animated fans around your seat.
- **Pitch:** striped mown grass, line markings, goal nets that move.
- **Camera:** the tunnel walk-out sweep, the seat camera, and a smooth return when you stand up.
- **Sound,** once sound lands: crowd hum, chants, the referee's whistle, the roar on a swing.
- **Speed:** load the interior lazily and keep the 60 fps budget with the full crowd.
- **Controls:** works with keyboard only, mouse only and on a phone.

### 5.7 Done means
- You can walk from the Harbour to the Stadium, go in, talk to Gaffer, take a seat, bet on a real fixture (practice and devnet) and collect after the market settles.
- The card always says where the market lives and who settles it.
- The PR has screenshots, a short screen recording and the fps reading with a full crowd.

## 6. Esports Arena (second sports-style venue)
- **Outside:** a black and neon box on the Neon Strip with a giant screen showing the next match (League, CS, Dota and similar Polymarket esports markets).
- **Inside:** a stage with two teams of NPC players at desks, a huge screen above, and a dark crowd with light sticks.
- **Betting:** the same match card as the Stadium (Team A or Team B), from the merch desk or your seat.
- **Moment:** when a series market settles, confetti cannons fire on stage and the winners lift a trophy.
- **Trophies:** "GG" (first esports win), "Clutch" (win a bet under 30 percent).

## 7. Town Hall and Tech Campus (non-sports examples)
**Town Hall** (Windy Coast):
- A marble hall with a debate stage, campaign posters for both sides of the biggest election market, and a results board.
- On election night the square fills with two crowds, and the result sets off confetti on the winning side.
- Counter NPC: the city clerk.
- Trophies: "Kingmaker" (win 3 politics bets), "Swing Voter" (win on both sides of the same election across two markets).

**Tech Campus** (Harbour):
- A glass building with a keynote stage. The "Will it ship by Friday?" board lists AI and product launch markets with countdowns.
- When a launch market settles Yes, the stage lights up and a product unveiling plays.
- Counter NPC: an intern with a lanyard.
- Trophies: "Early Adopter", "Vaporware" (win a "No" on a launch).

The remaining buildings follow the same kit with a lighter touch: a building, a big board, a counter NPC, one signature moment from section 2, and two trophies each.

## 8. Build order (one PR each)

| # | PR | Size |
|---|---|---|
| 1 | **Venue kit:** `chain/venues.ts` (sources, filters, blocklist, cache), the venue deck, the match card (HOME, DRAW, AWAY) | Medium |
| 2 | **Fixture markets:** the arbiter cron job that creates and resolves city markets from Polymarket | Medium |
| 3 | **Stadium outside:** island bridge, stadium, floodlights, giant screen, gate, jersey stand, food truck | Large |
| 4 | **Stadium inside:** concourse, Gaffer, tunnel sweep, seats, pitch, betting from your seat | Large |
| 5 | **Stadium crowd and match day:** instanced crowd, momentum bar, phases, watch party, trophies, season ticket | Large |
| 6 | **Stock Exchange finish:** watch parties, trophies, pit trader NPCs | Small |
| 7 | **Esports Arena** | Medium |
| 8 | **Town Hall** | Medium |
| 9 | **Tech Campus and Central Bank** (moving the Tech and Macro pits out of the Exchange, or linking to them) | Medium |
| 10 | **Newsstand** kiosks in every district | Small |
| 11+ | Sports Park, Speedway, Fight Club, Cinema, Weather Station, World Forum, Launch Pad | Small to medium each |

Each PR includes screenshots, what was tested in the browser, and the fps reading.

## 9. Decisions for the founder
- Confirm the Stadium as the flagship and the build order above.
- Fixture markets: is it OK to run an arbiter cron job with the arbiter key as a Vercel server secret?
- Live scores: stay odds-only (free and honest), or add a football score feed later (needs an API key and a budget)?
- Double count on the weekly board: only from your Stadium seat before kick-off, or in every venue?
- Confirm the blocklist (no death, war, attack or disaster markets in the game).
