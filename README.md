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

## BPOL, the city currency

Everything in the city is priced in **BPOL**: clothes, hats, cars and leaderboard wealth. New players move in with 2,000 BPOL and get a daily allowance.

- **Buy BPOL:** press **+ BPOL** in the top bar. The rate is fixed: **0.001 SOL = 10 BPOL** (1 SOL = 10,000 BPOL). Packs from 0.001 to 1 SOL, or type any amount. The payment is a real Solana devnet transfer to the city treasury (`VITE_BPOL_TREASURY`), and each payment is credited once.
- **Earn BPOL:** winning a prediction market pays BPOL (10,000 BPOL per 1 SOL profit on city markets, 100 BPOL per 1 mUSDC profit on Solana markets). Hustlers get +10%.
- **Prototype limits:** the BPOL balance is kept by the game on this device. An on-chain BPOL token and a treasury program are Phase 2.

Payments go to the team devnet treasury `4aAbnreFu4aWVodMrYVrjLGcWUZJQzSmxSD3s16fffPT` by default (override with `VITE_BPOL_TREASURY`). The token plan for mainnet is in [docs/BPOL.md](docs/BPOL.md).

## Live Solana markets (pm-AMM) and world odds (Polymarket)

The PC has three tabs:

| Tab | What it is | Real or simulated |
|---|---|---|
| **Solana markets** | Live prediction markets on the [Predict pm-AMM](https://predict-pm-amm.dev) (program `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`). Buy Yes/No shares with test mUSDC, claim winnings after resolution. | **Real**, Solana devnet. Test money only. |
| **World odds** | What the world is betting on, from Polymarket's public Gamma API. "Open a city market on this" turns a real question into a city market. | Real data, read-only. No trading. |
| **City markets** | Player-made pooled markets on our own program (`programs/betropolis`). | Simulation until the program is deployed to devnet. Solana Playground builds it but devnet currently rejects its output ("sbpf_version not enabled", Dec 8, 2026); deploy with a local Anchor 0.30 toolchain instead. |

To bet on the Solana tab: install Phantom or Solflare, switch it to devnet, click **Connect wallet**, press **Get 1,000 test mUSDC** (pm-AMM faucet, once per hour), and get a little devnet SOL for fees from https://faucet.solana.com. Winning a market also pays city cash, which feeds the leaderboard.

Why pm-AMM and not World: World (world.xyz) is mainnet only and needs an API key (2 to 5 day wait), so it is our planned mainnet venue. pm-AMM runs the same program on devnet and mainnet.

## Layout

| Path | What |
|---|---|
| `app/` | Vite + React + TypeScript game (2D SVG city, no game engine) |
| `app/src/chain/sim.ts` | Local simulation of the program |
| `app/src/chain/anchor.ts` | Devnet client for the program |
| `app/src/chain/pmamm.ts`, `pmammMath.ts` | pm-AMM devnet client: list live markets, quote, buy Yes/No, claim, faucet |
| `app/src/chain/polymarket.ts` | Read-only Polymarket odds |
| `programs/betropolis/src/lib.rs` | Anchor program: parimutuel markets (create, bet, resolve, claim) and head-to-head escrow (create, accept, settle, cancel) |

## Hosting

Every push to `main` deploys the game to GitHub Pages (`.github/workflows/pages.yml`). To put the live site on devnet, add repository variables `VITE_PROGRAM_ID` and `VITE_ARBITER` (Settings → Secrets and variables → Actions → Variables), commit `app/src/chain/idl.json`, then push or re-run the workflow.

Vercel: run `vercel deploy --prod --scope growthmindsets-projects` from `app/` to update https://betropolis-city.vercel.app. The Vercel project isn't connected to the Git repo, so pushes only update GitHub Pages.
