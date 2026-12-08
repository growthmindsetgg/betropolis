// Read-only devnet check of the Betropolis program, its IDL and the app's account derivations.
//
//   cd app && node scripts/check-devnet.ts          (Node 23.6+; on Node 22 add --experimental-strip-types)
//   RPC_URL=https://... node scripts/check-devnet.ts (optional custom devnet RPC)
//
// No wallet, no keys, nothing is sent: it reads accounts and runs simulateTransaction with
// sigVerify:false and replaceRecentBlockhash:true, using public addresses as the (unsigned) signers.
// It uses the app's own src/chain/pdas.ts and src/chain/errors.ts, so it checks the code the game runs.
import { createHash, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { Connection, LAMPORTS_PER_SOL, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction } from '@solana/web3.js'
import { friendlyMessage } from '../src/chain/errors.ts'
import { challengePda, ixAccounts, marketPda, positionPda } from '../src/chain/pdas.ts'

const anchor = createRequire(import.meta.url)('@coral-xyz/anchor')
const { AnchorProvider, BN, Program } = anchor

// --- the app's own defaults, read from source so this script never drifts from the game ---
const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')
const def = (p: string, re: RegExp) => {
  const m = re.exec(src(p))
  if (!m) throw new Error(`could not read default from ${p}`)
  return m[1]
}
const PROGRAM_ID = new PublicKey(process.env.VITE_PROGRAM_ID || def('../src/chain/config.ts', /\|\|\s*'([1-9A-HJ-NP-Za-km-z]{32,44})'/))
const ARBITER = new PublicKey(process.env.VITE_ARBITER || def('../src/chain/anchor.ts', /VITE_ARBITER.*?\|\|\s*'([1-9A-HJ-NP-Za-km-z]{32,44})'/))
const TREASURY = new PublicKey(process.env.VITE_BPOL_TREASURY || def('../src/game/bpol.ts', /VITE_BPOL_TREASURY.*?\|\|\s*'([1-9A-HJ-NP-Za-km-z]{32,44})'/))
const DEPLOYER = new PublicKey('4F2N2PZCkbe6pxmqPCZBZtn5bR1MnPWvAUKmZFjRhd3D') // upgrade authority (docs/DEPLOY.md), used only as a funded public address
const RPC = process.env.RPC_URL || 'https://api.devnet.solana.com'
const DEVNET_GENESIS = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG'
const idl = JSON.parse(src('../src/chain/idl.json'))

const conn = new Connection(RPC, 'confirmed')
let passed = 0
let failed = 0
const ok = (name: string, detail = '') => (passed++, console.log(`  PASS  ${name}${detail ? ' - ' + detail : ''}`))
const bad = (name: string, detail = '') => (failed++, console.log(`  FAIL  ${name}${detail ? ' - ' + detail : ''}`))
const info = (name: string, detail = '') => console.log(`  info  ${name}${detail ? ' - ' + detail : ''}`)
const head = (t: string) => console.log(`\n${t}`)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const sha8 = (s: string) => [...createHash('sha256').update(s).digest().subarray(0, 8)]
const eq = (a: number[], b: number[]) => a.length === b.length && a.every((x, i) => x === b[i])
const snake = (s: string) => s.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase())
const short = (k: PublicKey | string) => String(k).slice(0, 4) + '…' + String(k).slice(-4)
const lamports = (sol: number) => new BN(Math.round(sol * LAMPORTS_PER_SOL))

// A read-only Anchor program: a random public key stands in for the wallet; it can never sign.
const noWallet = { publicKey: new PublicKey(randomBytes(32)), signTransaction: () => Promise.reject(new Error('read only')), signAllTransactions: () => Promise.reject(new Error('read only')) }
const program = new Program({ ...idl, address: PROGRAM_ID.toBase58() }, new AnchorProvider(conn, noWallet, { commitment: 'confirmed' }))
const ANCHOR_ERRORS: Record<number, string> = { 100: 'InstructionMissing', 101: 'InstructionFallbackNotFound', 102: 'InstructionDidNotDeserialize', 2000: 'ConstraintMut', 2001: 'ConstraintHasOne', 2002: 'ConstraintSigner', 2003: 'ConstraintRaw', 2006: 'ConstraintSeeds', 3001: 'AccountDiscriminatorNotFound', 3002: 'AccountDiscriminatorMismatch', 3007: 'AccountOwnedByWrongProgram', 3012: 'AccountNotInitialized' }
const BET_ERRORS: string[] = (idl.errors || []).map((e: any) => e.name)

type Outcome = { ok: true; logs: string[] } | { ok: false; code?: number; err: unknown; logs: string[] }
async function simulate(ixs: TransactionInstruction[], payer: PublicKey): Promise<Outcome> {
  const { blockhash } = await conn.getLatestBlockhash()
  const msg = new TransactionMessage({ payerKey: payer, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message()
  const r = await conn.simulateTransaction(new VersionedTransaction(msg), { sigVerify: false, replaceRecentBlockhash: true, commitment: 'confirmed' })
  await sleep(400) // be gentle with the public RPC
  const logs = r.value.logs ?? []
  if (!r.value.err) return { ok: true, logs }
  const ie = (r.value.err as any)?.InstructionError
  return { ok: false, code: ie?.[1]?.Custom, err: r.value.err, logs }
}
const describe = (o: Outcome) => {
  if (o.ok) return 'success'
  if (o.code != null) return `${o.code >= 6000 ? BET_ERRORS[o.code - 6000] : ANCHOR_ERRORS[o.code] ?? 'error'} (${o.code})`
  return JSON.stringify(o.err)
}
const invoked = (o: Outcome) => o.logs.some((l) => l.startsWith(`Program ${PROGRAM_ID.toBase58()} invoke`))
/** expect: 'ok', a BetError name (the program's own business rule, so accounts and seeds passed), or 'nofunds'. */
async function expectSim(name: string, ixs: TransactionInstruction[], payer: PublicKey, expect: string) {
  try {
    const o = await simulate(ixs, payer)
    const got = describe(o)
    if (expect === 'ok' && o.ok) return ok(name, `${got}, ${o.logs.filter((l) => /Instruction: /.test(l)).map((l) => l.split('Instruction: ')[1]).join(' > ')}`)
    const noFunds = !o.ok && (/AccountNotFound|InsufficientFunds|InvalidAccountForFee/.test(JSON.stringify(o.err)) || o.logs.some((l) => /insufficient lamports/.test(l)))
    if (expect === 'nofunds' && noFunds) return ok(name, `${got}: only lack of funds; app shows "${friendlyMessage({ message: `${JSON.stringify(o.err)} ${o.code === 1 ? 'custom program error: 0x1' : ''}`, logs: o.logs })}"`)
    if (expect !== 'ok' && !o.ok && o.code != null && BET_ERRORS[o.code - 6000] === expect && invoked(o))
      return ok(name, `${got}: accounts, seeds and discriminator accepted, program rule hit as expected; app shows "${friendlyMessage({ message: `custom program error: 0x${o.code.toString(16)}` })}"`)
    bad(name, `expected ${expect}, got ${got}\n        ${o.logs.slice(-6).join('\n        ')}`)
  } catch (e) {
    bad(name, (e as Error).message)
  }
}

async function main() {
  console.log(`Betropolis devnet check\n  RPC ${RPC}\n  program ${PROGRAM_ID.toBase58()}  arbiter ${short(ARBITER)}  treasury ${short(TREASURY)}`)

  head('1. Cluster and program')
  const genesis = await conn.getGenesisHash()
  genesis === DEVNET_GENESIS ? ok('RPC is devnet', genesis) : bad('RPC is devnet', `genesis ${genesis}`)
  const prog = await conn.getAccountInfo(PROGRAM_ID)
  if (prog?.executable && prog.owner.toBase58() === 'BPFLoaderUpgradeab1e11111111111111111111111') ok('program account is executable (upgradeable loader)')
  else bad('program account is executable', prog ? `owner ${prog.owner.toBase58()} executable ${prog.executable}` : 'not found')

  head('2. IDL matches the program')
  idl.address === PROGRAM_ID.toBase58() ? ok('IDL address = program id') : bad('IDL address = program id', idl.address)
  const ixNames = idl.instructions.map((i: any) => i.name)
  const want = ['create_market', 'place_bet', 'resolve_market', 'claim', 'create_challenge', 'accept_challenge', 'settle_challenge', 'cancel_challenge']
  want.every((n) => ixNames.includes(n)) ? ok('IDL has all 8 instructions from lib.rs') : bad('IDL instructions', ixNames.join(','))
  const badIx = idl.instructions.filter((i: any) => !eq(i.discriminator, sha8(`global:${snake(i.name).replace(/^_/, '')}`)))
  badIx.length ? bad('instruction discriminators = sha256("global:<name>")[..8]', badIx.map((i: any) => i.name).join(',')) : ok('instruction discriminators = sha256("global:<name>")[..8]')
  const badAcc = idl.accounts.filter((a: any) => !eq(a.discriminator, sha8(`account:${a.name}`)))
  badAcc.length ? bad('account discriminators = sha256("account:<Name>")[..8]', badAcc.map((a: any) => a.name).join(',')) : ok('account discriminators = sha256("account:<Name>")[..8]', idl.accounts.map((a: any) => a.name).join(', '))
  const codes = BET_ERRORS.join(',') === 'TextTooLong,ZeroAmount,MarketClosed,MarketResolved,NotResolved,AlreadyClaimed,Unauthorized,MathOverflow,InsufficientVault,BadState,InvalidParty'
  codes ? ok('IDL error codes 6000-6010 match lib.rs BetError (and the app messages in errors.ts)') : bad('IDL error codes', BET_ERRORS.join(','))

  head('3. Real devnet accounts: decode with the IDL and re-derive every PDA with src/chain/pdas.ts')
  const coder = program.coder.accounts // camelCase field names, exactly as the app's Program decodes them
  const raw = await conn.getProgramAccounts(PROGRAM_ID)
  const markets: { key: PublicKey; a: any }[] = []
  const positions: { key: PublicKey; a: any }[] = []
  const challenges: { key: PublicKey; a: any }[] = []
  let unknown = 0
  for (const { pubkey, account } of raw) {
    const disc = [...account.data.subarray(0, 8)]
    const def = idl.accounts.find((a: any) => eq(a.discriminator, disc))
    if (!def) {
      unknown++
      continue
    }
    const a = coder.decode(def.name.charAt(0).toLowerCase() + def.name.slice(1), account.data)
    ;({ Market: markets, Position: positions, Challenge: challenges } as any)[def.name].push({ key: pubkey, a })
  }
  info('accounts on devnet', `${markets.length} markets, ${positions.length} positions, ${challenges.length} challenges${unknown ? `, ${unknown} unknown` : ''}`)
  unknown ? bad('every program account has a known discriminator', `${unknown} unknown`) : ok('every program account decodes with the IDL')
  const pdaCheck = (label: string, list: { key: PublicKey; a: any }[], derive: (a: any) => [PublicKey, number]) => {
    const wrong = list.filter(({ key, a }) => {
      const [k, bump] = derive(a)
      return !k.equals(key) || bump !== a.bump
    })
    if (!list.length) return info(`${label} PDAs`, 'none on chain yet')
    wrong.length ? bad(`${label} PDAs re-derive`, wrong.map((w) => short(w.key)).join(',')) : ok(`${label} PDAs re-derive (address and bump)`, `${list.length}/${list.length}`)
  }
  pdaCheck('market ["market", authority, id_le]', markets, (a) => marketPda(PROGRAM_ID, a.authority, a.marketId.toString()))
  pdaCheck('position ["position", market, bettor]', positions, (a) => positionPda(PROGRAM_ID, a.market, a.bettor))
  pdaCheck('challenge ["challenge", challenger, id_le]', challenges, (a) => challengePda(PROGRAM_ID, a.challenger, a.challengeId.toString()))
  // the app lists markets/challenges with program.account.X.all(): same filter path as the UI
  const viaApp = await program.account.market.all()
  viaApp.length === markets.length ? ok('program.account.market.all() (what the PC screen calls) sees every market', String(viaApp.length)) : bad('program.account.market.all()', `${viaApp.length} vs ${markets.length}`)

  head('4. Simulated transactions (sigVerify off, nothing is sent)')
  // pick funded public wallets to act as unsigned signers
  const candidates = [DEPLOYER, TREASURY, ARBITER, ...positions.map((p) => p.a.bettor as PublicKey), ...challenges.flatMap((c) => [c.a.challenger as PublicKey, c.a.opponent as PublicKey | null].filter(Boolean) as PublicKey[])]
  const uniq = [...new Map(candidates.map((k) => [k.toBase58(), k])).values()].slice(0, 100)
  const infos = await conn.getMultipleAccountsInfo(uniq)
  const funded = uniq.map((k, i) => ({ k, sol: (infos[i]?.lamports ?? 0) / LAMPORTS_PER_SOL })).filter((x) => x.sol > 0.05).sort((a, b) => b.sol - a.sol)
  const treasuryInfo = infos[uniq.findIndex((k) => k.equals(TREASURY))]
  info('treasury (Exchange payee)', treasuryInfo ? `${(treasuryInfo.lamports / LAMPORTS_PER_SOL).toFixed(3)} SOL, owner ${short(treasuryInfo.owner)}` : 'not created yet (first payment >= 0.00089 SOL creates it)')
  const payer = funded.find((x) => !x.k.equals(ARBITER))?.k
  if (!payer) {
    bad('found a funded public wallet to simulate with', 'none of the known wallets has > 0.05 SOL; rerun later')
  } else {
    info('simulating as', `${short(payer)} (public address only)`)
    const pid = PROGRAM_ID
    const now = Math.floor(Date.now() / 1000)

    // A) full market lifecycle in one transaction: create > bet Yes > resolve > claim
    const mid = new BN(Date.now())
    const mAcc = ixAccounts.createMarket(pid, payer, mid.toString())
    await expectSim('market: create > bet Yes 0.01 + No 0.01 > resolve Yes > claim (one tx)', [
      await program.methods.createMarket(mid, 'check-devnet simulation', new BN(now + 3600)).accountsPartial(mAcc).instruction(),
      await program.methods.placeBet(true, lamports(0.01)).accountsPartial(ixAccounts.placeBet(pid, mAcc.market, payer)).instruction(),
      await program.methods.placeBet(false, lamports(0.01)).accountsPartial(ixAccounts.placeBet(pid, mAcc.market, payer)).instruction(),
      await program.methods.resolveMarket(true).accountsPartial(ixAccounts.resolveMarket(mAcc.market, payer)).instruction(),
      await program.methods.claim().accountsPartial(ixAccounts.claim(pid, mAcc.market, payer)).instruction(),
    ], payer, 'ok')

    // B) bar challenge lifecycle: create > accept > settle (and create > cancel)
    const opponent = funded.find((x) => !x.k.equals(payer) && !x.k.equals(ARBITER))?.k
    const cid = new BN(Date.now() + 1)
    const cAcc = ixAccounts.createChallenge(pid, payer, cid.toString())
    if (opponent) {
      await expectSim(`bar: create 0.01 SOL vs ${short(opponent)} > accept > arbiter settles (one tx)`, [
        await program.methods.createChallenge(cid, 'check-devnet simulation', lamports(0.01), opponent, ARBITER).accountsPartial(cAcc).instruction(),
        await program.methods.acceptChallenge().accountsPartial(ixAccounts.acceptChallenge(cAcc.challenge, opponent)).instruction(),
        await program.methods.settleChallenge(true).accountsPartial(ixAccounts.settleChallenge(cAcc.challenge, ARBITER, payer)).instruction(),
      ], payer, 'ok')
    } else info('bar accept/settle', 'skipped: needs a second funded wallet')
    const cid2 = new BN(Date.now() + 2)
    const cAcc2 = ixAccounts.createChallenge(pid, payer, cid2.toString())
    await expectSim('bar: open challenge (anyone can accept) > cancel (one tx)', [
      await program.methods.createChallenge(cid2, 'check-devnet simulation', lamports(0.01), null, ARBITER).accountsPartial(cAcc2).instruction(),
      await program.methods.cancelChallenge().accountsPartial(ixAccounts.cancelChallenge(cAcc2.challenge, payer)).instruction(),
    ], payer, 'ok')

    // C) against real accounts already on devnet
    const open = markets.filter((m) => !m.a.resolved && Number(m.a.closeTs.toString()) > now + 60).slice(0, 3)
    for (const m of open) await expectSim(`real market ${short(m.key)} "${String(m.a.question).slice(0, 40)}": bet No 0.01`, [await program.methods.placeBet(false, lamports(0.01)).accountsPartial(ixAccounts.placeBet(pid, m.key, payer)).instruction()], payer, 'ok')
    if (!open.length) info('real open market bet', 'no open market on devnet right now')
    const closed = markets.find((m) => !m.a.resolved && Number(m.a.closeTs.toString()) <= now)
    if (closed) await expectSim(`real closed market ${short(closed.key)}: bet`, [await program.methods.placeBet(true, lamports(0.01)).accountsPartial(ixAccounts.placeBet(pid, closed.key, payer)).instruction()], payer, 'MarketClosed')
    const claimedPos = positions.find((p) => p.a.claimed)
    if (claimedPos) await expectSim(`real position ${short(claimedPos.key)}: claim again as its bettor`, [await program.methods.claim().accountsPartial(ixAccounts.claim(pid, claimedPos.a.market, claimedPos.a.bettor)).instruction()], claimedPos.a.bettor, 'AlreadyClaimed')
    const settled = challenges.find((c) => 'settled' in c.a.state || 'cancelled' in c.a.state)
    if (settled && opponent) {
      const acceptor = [payer, opponent].find((k) => !k.equals(settled.a.challenger) && !k.equals(settled.a.arbiter))!
      await expectSim(`real ${Object.keys(settled.a.state)[0]} challenge ${short(settled.key)}: accept`, [await program.methods.acceptChallenge().accountsPartial(ixAccounts.acceptChallenge(settled.key, acceptor)).instruction()], acceptor, 'BadState')
    }
    const openCh = challenges.find((c) => 'open' in c.a.state)
    if (openCh) await expectSim(`real open challenge ${short(openCh.key)}: cancel as its challenger`, [await program.methods.cancelChallenge().accountsPartial(ixAccounts.cancelChallenge(openCh.key, openCh.a.challenger)).instruction()], openCh.a.challenger, 'ok')

    // D) the BPOL Exchange payment (Exchange.tsx): a plain transfer to the treasury
    await expectSim(`exchange: pay 0.01 SOL to treasury ${short(TREASURY)}`, [SystemProgram.transfer({ fromPubkey: payer, toPubkey: TREASURY, lamports: 0.01 * LAMPORTS_PER_SOL })], payer, 'ok')
  }

  // E) a brand-new wallet with no devnet SOL: must fail only for lack of funds, with a clear message
  const fresh = new PublicKey(randomBytes(32)) // random public key, no private key exists
  const target = markets.find((m) => !m.a.resolved)?.key ?? marketPda(PROGRAM_ID, fresh, 1)[0]
  await expectSim('fresh wallet with 0 SOL pays its own fee: bet', [await program.methods.placeBet(true, lamports(0.01)).accountsPartial(ixAccounts.placeBet(PROGRAM_ID, target, fresh)).instruction()], fresh, 'nofunds')
  if (payer) {
    // fee paid by a funded wallet, so the program itself runs and the 0-SOL bettor's transfer is what fails
    const mid = new BN(Date.now() + 3)
    const mAcc = ixAccounts.createMarket(PROGRAM_ID, payer, mid.toString())
    await expectSim('fresh wallet with 0 SOL bets on a new market (program runs, stake transfer fails)', [
      await program.methods.createMarket(mid, 'check-devnet simulation', new BN(Math.floor(Date.now() / 1000) + 3600)).accountsPartial(mAcc).instruction(),
      await program.methods.placeBet(true, lamports(0.01)).accountsPartial(ixAccounts.placeBet(PROGRAM_ID, mAcc.market, fresh)).instruction(),
    ], payer, 'nofunds')
  }

  head('5. Error messages the player sees (src/chain/errors.ts)')
  const samples: [string, unknown][] = [
    ['wallet rejected', { code: 4001, message: 'User rejected the request.' }],
    ['no devnet SOL', { message: 'Simulation failed. Attempt to debit an account but found no record of a prior credit.' }],
    ['blockhash expired', { message: 'Signature abc has expired: block height exceeded.' }],
    ['rate limited', { message: '429 Too Many Requests' }],
    ['bad opponent', { message: 'Non-base58 character' }],
    ['program rule', { message: 'AnchorError occurred. Error Code: MarketClosed. Error Number: 6002.' }],
  ]
  for (const [k, e] of samples) {
    const m = friendlyMessage(e)
    m && !m.includes('\n') && m.length <= 160 ? ok(k, m) : bad(k, m)
  }

  console.log(`\n${failed ? 'FAILED' : 'ALL GOOD'}: ${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
}

main().catch((e) => {
  console.error('check crashed:', e?.message ?? e)
  process.exit(2)
})
