# Betropolis

Prediction markets as a living island city, on Solana.

Create a character, wake up in your room, open the PC to bet Yes/No on real-world events, then walk out into the city to buy clothes and cars, challenge other players to head-to-head bets at the bar, and climb the leaderboard to unlock the city centre.

**Play it:** https://betropolis-city.vercel.app (mirror: https://growthmindsetgg.github.io/betropolis/). Runs in simulation mode until the program is deployed to devnet.

Built for the Solana [Perps and Prediction Markets hackathon](https://hackathons.solana.com/hackathons/perps-and-prediction-markets).
See [CLAUDE.md](CLAUDE.md) for the full product brief and phased roadmap.

## Run the game

```bash
cd app
npm install
npm run dev
```

Out of the box the game runs in **simulation mode**: the PC markets and bar escrow follow the same rules as the on-chain program, with a local 5 SOL play balance. Controls: click objects in your room; in the city walk with WASD/arrow keys and press E at a door, or click any building.

## Go live on Solana devnet

The `anchor`/`solana` CLIs aren't needed; Solana Playground builds and deploys in the browser.

1. Open https://beta.solpg.io, create an Anchor project, and replace `src/lib.rs` with [programs/betropolis/src/lib.rs](programs/betropolis/src/lib.rs).
2. Connect the Playground wallet, airdrop devnet SOL (`solana airdrop 5`), then **Build** and **Deploy**. Playground rewrites `declare_id!` to your program ID.
3. Export the IDL (Build panel → Export IDL) and save it as `app/src/chain/idl.json`. Check that it has a top-level `"address"` field (Anchor 0.30 format); the app can't load the older format.
4. Create `app/.env` from `app/.env.example`:
   ```
   VITE_PROGRAM_ID=<your program id>
   VITE_ARBITER=<wallet that settles bar challenges>
   ```
5. Copy the real program ID back into `declare_id!` in `lib.rs` and `Anchor.toml`, and commit.
6. `npm run dev`, click **Connect wallet** (Phantom or Solflare on devnet). The PC and bar now send real devnet transactions.

Bar challenges need **three wallets**: the challenger, the opponent and the arbiter. The program won't let the arbiter be either player. Use a third Phantom account as `VITE_ARBITER` so it can press Settle in the app. The Playground wallet only works as arbiter if you import it into Phantom. Markets are resolved by whichever wallet created them.

## Layout

| Path | What |
|---|---|
| `app/` | Vite + React + TypeScript game (2D SVG city, no game engine) |
| `app/src/chain/sim.ts` | Local simulation of the program |
| `app/src/chain/anchor.ts` | Devnet client for the program |
| `programs/betropolis/src/lib.rs` | Anchor program: parimutuel markets (create, bet, resolve, claim) and head-to-head escrow (create, accept, settle, cancel) |

## Hosting

Every push to `main` deploys the game to GitHub Pages (`.github/workflows/pages.yml`). To put the live site on devnet, add repository variables `VITE_PROGRAM_ID` and `VITE_ARBITER` (Settings → Secrets and variables → Actions → Variables), commit `app/src/chain/idl.json`, then push or re-run the workflow.

Vercel: run `vercel deploy --prod --scope growthmindsets-projects` from `app/` to update https://betropolis-city.vercel.app. The Vercel project isn't connected to the Git repo, so pushes only update GitHub Pages.
