# Betropolis — brief for Claude

Read this first. It is the product description, then the build workflow.

## What Betropolis is

Betropolis turns prediction markets into a living world instead of another trading dashboard.

Players create a custom character with their own look, clothes and a trait that shapes how they play. They start with a small room on an island city surrounded by ocean, a bed, a PC and some starting cash. The PC opens live prediction markets on real-world events like BTC price, and every bet is placed and settled on Solana.

Step outside and the city is yours to explore. Buy clothes and cars, meet other players, and challenge someone in the bar to a head-to-head bet, for example 2 SOL on whether BTC hits a certain price by Friday. Both stakes go into an on-chain escrow and the winner takes the pot. A leaderboard ranks players by wealth, prediction accuracy and winning streaks, and only the top players can live in the exclusive city centre.

**Why Solana:** fast, cheap transactions make small, frequent and social bets practical, and wallets like Phantom and Solflare make onboarding one click.

**Built during the hackathon:** character creator with traits, the island city map, the PC markets screen, the on-chain prediction market program (create, bet, resolve, claim), head-to-head bet escrow, the clothing store, the car dealership and the leaderboard. Everything is on Solana devnet. In-game cash, clothes and cars are off-chain for now.

**What's next:** players minting their own items for a shared marketplace, apartments and hotels across climate zones, player-owned businesses that earn from bets and sales, liquidity vaults where players back markets and earn fees, and seasonal competitions with prizes.

## Workflow

### Phase 1 — Hackathon build (due Dec 8, 4pm ET)

| Part | What it does |
|---|---|
| Character creator | On first join, pick skin, hair, face and starting outfit, and choose one trait. |
| Traits | Gambler (bigger head-to-head limits), Hustler (+10% business income), Analyst (extra market stats), Baller (shop discounts). |
| Your room | A bed and a PC. The PC opens the prediction markets. |
| Prediction markets | Real on Solana devnet: create, bet Yes/No, resolve, claim. |
| City | A small island with ocean around it, plus a clothing store, car dealership, bar and a gated city centre. |
| Clothing store | Buy outfits and hats with in-game cash. Your character changes right away. |
| Car dealership | Buy a car, and it parks outside your house. |
| Bar | Challenge another player to a 1-to-1 bet, both stakes held in an on-chain escrow. |
| Leaderboard | Ranks wealth, prediction accuracy and streaks. Top players unlock the city centre. |

### Phase 2 — Funding build (2–3 weeks after)

| Part | What it does |
|---|---|
| Mint your own assets | Players design clothes, cars or furniture and mint them as NFTs; shared marketplace with creator royalties. |
| Apartments and hotels | Property by zone (beach, snow, desert, city centre). Hotels earn rent from visitors. |
| Businesses | Own a bar, shop or betting lounge; earn a cut of bets and sales there. |
| Liquidity vaults | Deposit SOL/USDC to back markets and earn a share of fees (can lose money). |
| Seasons | Monthly leaderboard competitions with prizes and exclusive items. |
| Real multiplayer | Players see each other move live and can challenge each other anywhere. |
| Climate zones | Each zone has its own look and housing prices. |

### Phase 3 — Later

- Players create their own markets.
- Real money (mainnet SOL and USDC) after an outside security review of the contracts.
- A phone version.

**Pitch:** Phase 1 proves the core loop (play, bet, win, show off); Phase 2 is what the funding pays for. The demo video opens on the character creator and the PC betting screen.

## Hackathon

Solana "Perps and Prediction Markets": https://hackathons.solana.com/hackathons/perps-and-prediction-markets
Submissions close **Tue Dec 8 2026, 4:00pm ET**. Needs at least one link (GitHub, live demo or video). Judging asks: could this be a real product people use? — real user/problem, working end-to-end demo, why Solana, execution quality.

## Repo layout and conventions

- `app/` — Vite + React + TypeScript web game. Game state in `localStorage`.
  - `src/iso/` — three.js world drawn at low resolution and upscaled with nearest-neighbour ("pixelated blocky 3D"). `engine.ts` (view, isometric or perspective camera), `kit.ts` (boxes, pixel textures, `bakeStatic`), `models.ts` (characters, cars, buildings), `props.ts` + `cityWorld.ts` (the island city; contract in `cityTypes.ts`), `portrait.ts` (shared renderer for avatar/car/hat images).
  - Home interior (`house.ts`, contract `houseTypes.ts`) renders in the engine's `hd` mode (MSAA, soft shadows, ACES, PMREM reflections, bloom) and the player walks around it; the city also renders in `hd` mode (`hdify.ts` swaps its Lambert materials for PBR, adds an outdoor sky environment and glossy water) with a third-person chase camera: walking, sprinting, jumping, and driving with the player visibly seated (`setSeated`, `bakedCar().userData.seat`).
  - Startup: inline boot splash in `index.html`, loading veils while the house/city build and shaders compile, Anchor/web3 split into a lazy chunk.
- `programs/betropolis/` — Anchor program: prediction markets + head-to-head escrow. Single `lib.rs` so it can be pasted into Solana Playground (https://beta.solpg.io) to build/deploy on devnet.
- Frontend runs in **simulation mode** until `VITE_PROGRAM_ID` and the IDL (`app/src/chain/idl.json`) are set; then the PC and bar use devnet.
- Keep credits low: small focused changes, no new heavy dependencies without reason.
- Never commit keypairs, `.env`, `target/`, `node_modules/`.
