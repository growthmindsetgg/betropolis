# BPOL: city currency, today and the token plan

## Today (devnet demo)

| | |
|---|---|
| What it is | The Betropolis city currency. Clothes, hats, cars, homes and leaderboard wealth are priced in BPOL. |
| Rate | Fixed: **0.001 SOL = 10 BPOL** (1 SOL = 10,000 BPOL). Packs of 0.001, 0.01, 0.1, 0.5 and 1 SOL, or any amount from 0.001 SOL. |
| How you buy it | Press **+ BPOL** in the top bar. The game sends a real Solana **devnet** transfer from your wallet to the city treasury, waits for confirmation, then credits BPOL once per transaction. |
| Treasury | `4aAbnreFu4aWVodMrYVrjLGcWUZJQzSmxSD3s16fffPT` (devnet). Override with `VITE_BPOL_TREASURY`. |
| How you earn it | 2,000 BPOL welcome balance, a daily allowance from the bed, and market winnings: 10,000 BPOL per 1 SOL profit on city markets, 100 BPOL per 1 mUSDC profit on Solana (pm-AMM) markets. Hustlers get +10%. |
| Where the balance lives | In the game, on the player's device (`localStorage`). It is **not** an on-chain token yet. |

### Honest limits of the demo
- A balance can be edited by someone who opens the browser's developer tools. Fine for a demo, not for real value.
- Clearing browser data loses the balance (the SOL payment stays on chain as a record).
- The rate is fixed in code (`app/src/game/bpol.ts`).

## Plan: BPOL as a real token

### Phase 2 (devnet, with funding)
1. **BPOL SPL token** (Token-2022, 6 decimals). Mint authority held by the Betropolis program, not a person.
2. **Exchange instruction** in `programs/betropolis`: `buy_bpol(lamports)` takes SOL into a treasury PDA and mints BPOL at the published rate in the same transaction. No server, nothing to trust off chain.
3. **Spend instructions**: shops burn or transfer BPOL to the treasury when a player buys a car, outfit or home, so ownership is on chain too.
4. **Market rewards** paid in BPOL by the program when a player claims.
5. **Migration of demo balances**: players who bought BPOL in the demo can claim the same amount once, proven by their devnet payment signatures (the game already records them).

### Phase 3 (mainnet launch)
1. Security review of the program before any real SOL is involved.
2. Launch BPOL on mainnet. Options for price discovery, decided at launch:
   - keep a fixed in-game rate for buying from the treasury (simple, predictable for players), and
   - open a liquidity pool (for example on a Solana DEX) so BPOL can trade freely and the market sets its value.
3. Treasury SOL funds market liquidity, seasons prizes and player-owned businesses, per the roadmap in `CLAUDE.md`.
4. The rate, supply and treasury rules are published before launch; nothing about them changes silently.

## Wallets used for the demo
All devnet only, test money. Public addresses:

| Role | Address |
|---|---|
| City treasury (receives BPOL payments) | `4aAbnreFu4aWVodMrYVrjLGcWUZJQzSmxSD3s16fffPT` |
| Test player 2 (for head-to-head bets) | `GzEnAR5cyTviQimiSi9phGNP5qURr2Ge8mjMSfuoQHup` |
| Arbiter (settles bar challenges) | `35JnBgk3TtBfvXwt9qb8GUP3E8numRgrsowyahBGfxQj` |
| Program upgrade authority (deployer) | `4F2N2PZCkbe6pxmqPCZBZtn5bR1MnPWvAUKmZFjRhd3D` |

The secret keys are kept outside the repository by the founder. Never commit a keypair file.
