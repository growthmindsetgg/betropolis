# Betropolis

Prediction markets as a living island city, on Solana.

Create a character, wake up in your room, open the PC to bet Yes/No on real-world events, then walk out into the city to buy clothes and cars, challenge other players to head-to-head bets at the bar, and climb the leaderboard to unlock the city centre.

**Play it:** https://betropolis-city.vercel.app (mirror: https://growthmindsetgg.github.io/betropolis/). Runs on Solana devnet: connect Phantom or Solflare set to devnet.

Built for the Solana [Perps and Prediction Markets hackathon](https://hackathons.solana.com/hackathons/perps-and-prediction-markets).
See [CLAUDE.md](CLAUDE.md) for the full product brief and phased roadmap.

## Run the game

```bash
cd app
npm install
npm run dev
```

Without a wallet the game runs in **simulation mode**: the city markets and bar escrow follow the same rules as the on-chain program, with a local 5 SOL play balance. Connect Phantom or Solflare (set to devnet) and everything runs on Solana devnet. Controls: click objects in your room; in the city walk with WASD/arrow keys and press E at a door, or click any building.

## On Solana devnet

The Betropolis program is deployed on devnet at `3JZLP2dzfkKQVgzxuLpH95KzczaxUqSiVPaLpiq5XtXC`, and the game uses it by default (no settings needed). With a wallet connected:

- **City markets** (PC, third tab): create a market, bet SOL Yes or No, the creator resolves it, winners claim their share of the pot.
- **Bar challenges**: stake SOL against another player; both stakes sit in an on-chain escrow until the arbiter settles. The program won't let the arbiter be either player. The default arbiter is the team wallet `35JnBgk3TtBfvXwt9qb8GUP3E8numRgrsowyahBGfxQj` (override with `VITE_ARBITER`).

How it was built and deployed, and why Solana Playground no longer works on devnet: [docs/DEPLOY.md](docs/DEPLOY.md).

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
| **City markets** | Player-made pooled markets on our own program (`programs/betropolis`). | **Real**, Solana devnet (program `3JZLP2dz...`). Simulation when no wallet is connected. |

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
