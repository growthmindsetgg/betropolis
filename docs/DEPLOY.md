# Deploying the Betropolis program (devnet)

**Live on devnet:** program `3JZLP2dzfkKQVgzxuLpH95KzczaxUqSiVPaLpiq5XtXC` (deployed December 8, 2026).
The game uses it by default (`app/src/chain/config.ts`, `app/src/chain/anchor.ts`, IDL in `app/src/chain/idl.json`); `VITE_PROGRAM_ID` overrides it.

| Role | Address |
|---|---|
| Program | `3JZLP2dzfkKQVgzxuLpH95KzczaxUqSiVPaLpiq5XtXC` |
| Upgrade authority (deployer) | `4F2N2PZCkbe6pxmqPCZBZtn5bR1MnPWvAUKmZFjRhd3D` |
| Arbiter for bar challenges (default `VITE_ARBITER`) | `35JnBgk3TtBfvXwt9qb8GUP3E8numRgrsowyahBGfxQj` |

The keypairs are kept by the founder outside the repository. Never commit them.

## Verified on devnet
- City market: create, bet 0.05 SOL Yes, resolve Yes, claim (stake returned, single bettor).
- Bar challenge: create 0.02 SOL, opponent accepts, arbiter settles for the opponent, who receives the 0.04 SOL pot.

## Why Solana Playground does not work any more
Devnet runs Agave 4.5 and rejects programs built for the old SBPF v0 format ("sbpf_version not enabled" / "invalid account data for instruction"). Playground and Agave 2.x tools build v0. Build with Agave 4.x, which targets SBPF v3 by default.

## Recipe (Linux or WSL)
1. Tools: Agave CLI **4.4.2** (`cargo-build-sbf` 4.5, platform-tools v1.57) and Anchor CLI **0.31.1**. If WSL's network is unreliable, download the release tarballs on Windows and unpack them in WSL; put platform-tools under `~/.cache/solana/v1.57/platform-tools`.
2. The program uses `anchor-lang = 0.31.1` and `rust-version = "1.79"` in `programs/betropolis/Cargo.toml`. `Cargo.lock` is committed with crate versions that build; regenerate it with
   `CARGO_RESOLVER_INCOMPATIBLE_RUST_VERSIONS=fallback cargo generate-lockfile` then `cargo update -p blake3 --precise 1.5.5`.
3. Put the program keypair at `target/deploy/betropolis-keypair.json`, then `anchor build`. The IDL lands in `target/idl/betropolis.json`; copy it to `app/src/chain/idl.json`.
4. Deploy (about 3.7 SOL needed at the peak; most comes back after):
   `solana program deploy target/deploy/betropolis.so --program-id <program-keypair> --keypair <deployer> --url https://api.devnet.solana.com --max-sign-attempts 20 --with-compute-unit-price 20000`
   Do **not** add `--use-rpc`: the public devnet RPC rate-limits the upload into a stall.
5. If a deploy fails, recover the SOL with `solana program close --buffers --keypair <deployer> --url devnet`.
