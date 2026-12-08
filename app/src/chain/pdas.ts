// Pure account derivations for programs/betropolis (no import.meta, no Anchor), shared by the
// devnet client (anchor.ts) and the node check script (scripts/check-devnet.ts), so both build
// exactly the same accounts. Seeds mirror the #[account(seeds = ...)] in programs/betropolis/src/lib.rs.
import { PublicKey, SystemProgram } from '@solana/web3.js'

const enc = (s: string) => new TextEncoder().encode(s)

/** u64 little-endian, like Rust's `to_le_bytes()`. */
export function u64le(n: bigint | number | string): Uint8Array {
  const b = new Uint8Array(8)
  new DataView(b.buffer).setBigUint64(0, BigInt(n), true)
  return b
}

const find = (programId: PublicKey, seeds: Uint8Array[]) => PublicKey.findProgramAddressSync(seeds, programId)

/** seeds = [b"market", authority, market_id.to_le_bytes()] */
export const marketPda = (programId: PublicKey, authority: PublicKey, marketId: bigint | number | string) =>
  find(programId, [enc('market'), authority.toBytes(), u64le(marketId)])

/** seeds = [b"position", market, bettor] */
export const positionPda = (programId: PublicKey, market: PublicKey, bettor: PublicKey) =>
  find(programId, [enc('position'), market.toBytes(), bettor.toBytes()])

/** seeds = [b"challenge", challenger, challenge_id.to_le_bytes()] */
export const challengePda = (programId: PublicKey, challenger: PublicKey, challengeId: bigint | number | string) =>
  find(programId, [enc('challenge'), challenger.toBytes(), u64le(challengeId)])

/** Accounts for each instruction, named as in the IDL (camelCase, as Anchor's TS client expects). */
export const ixAccounts = {
  createMarket: (programId: PublicKey, authority: PublicKey, marketId: bigint | number | string) => ({
    market: marketPda(programId, authority, marketId)[0],
    authority,
    systemProgram: SystemProgram.programId,
  }),
  placeBet: (programId: PublicKey, market: PublicKey, bettor: PublicKey) => ({
    market,
    position: positionPda(programId, market, bettor)[0],
    bettor,
    systemProgram: SystemProgram.programId,
  }),
  resolveMarket: (market: PublicKey, authority: PublicKey) => ({ market, authority }),
  claim: (programId: PublicKey, market: PublicKey, bettor: PublicKey) => ({
    market,
    position: positionPda(programId, market, bettor)[0],
    bettor,
  }),
  createChallenge: (programId: PublicKey, challenger: PublicKey, challengeId: bigint | number | string) => ({
    challenge: challengePda(programId, challenger, challengeId)[0],
    challenger,
    systemProgram: SystemProgram.programId,
  }),
  acceptChallenge: (challenge: PublicKey, opponent: PublicKey) => ({ challenge, opponent, systemProgram: SystemProgram.programId }),
  settleChallenge: (challenge: PublicKey, arbiter: PublicKey, winner: PublicKey) => ({ challenge, arbiter, winner }),
  cancelChallenge: (challenge: PublicKey, challenger: PublicKey) => ({ challenge, challenger }),
}
