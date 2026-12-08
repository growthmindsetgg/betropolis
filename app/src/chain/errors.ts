// One-line, human messages for wallet and Solana errors. Never throws, never returns a stack trace.

// programs/betropolis BetError codes (6000 + index), same order as the #[error_code] enum.
const BET_ERRORS: Record<number, string> = {
  6000: 'That text is too long (120 characters max).',
  6001: 'Enter an amount above 0.',
  6002: 'This market is closed for betting.',
  6003: 'This market is already resolved.',
  6004: 'This market is not resolved yet.',
  6005: 'You already claimed this one.',
  6006: 'Only the creator can do that.',
  6007: 'The numbers overflowed. Try a smaller amount.',
  6008: 'The pot is short of funds for that payout.',
  6009: 'This challenge has already moved on (accepted, settled or cancelled).',
  6010: "You can't take that side: the opponent, challenger and referee must be three different wallets.",
}
const BET_NAMES = ['TextTooLong', 'ZeroAmount', 'MarketClosed', 'MarketResolved', 'NotResolved', 'AlreadyClaimed', 'Unauthorized', 'MathOverflow', 'InsufficientVault', 'BadState', 'InvalidParty']

export const NO_SOL = 'Not enough devnet SOL. Tap "Get devnet SOL" in the top bar (it is free test money).'

function text(e: unknown): string {
  if (!e) return ''
  if (typeof e === 'string') return e
  const x = e as any
  const parts = [x.message, x.error?.message, x.error?.errorMessage, x.code != null ? `code ${x.code}` : '', ...(Array.isArray(x.logs) ? x.logs : []), ...(Array.isArray(x.transactionLogs) ? x.transactionLogs : [])]
  return parts.filter(Boolean).join(' | ') || String(e)
}

export function friendlyMessage(e: unknown): string {
  const x = e as any
  const m = text(e)
  // Anchor program errors (AnchorError, or custom error in the logs / message)
  const code: number | undefined = x?.error?.errorCode?.number ?? (() => {
    const hex = /custom program error: 0x([0-9a-f]+)/i.exec(m)
    if (hex) return parseInt(hex[1], 16)
    const num = /Error Number: (\d+)/.exec(m)
    return num ? Number(num[1]) : undefined
  })()
  if (code != null && BET_ERRORS[code]) return BET_ERRORS[code]
  const named = BET_NAMES.findIndex((n) => new RegExp(`\\b${n}\\b`).test(m))
  if (named >= 0) return BET_ERRORS[6000 + named]

  if (x?.code === 4001 || /user rejected|rejected the request|request rejected|user denied|denied by the user|cancelled|canceled|declined/i.test(m)) return 'You cancelled in your wallet.'
  if (/no record of a prior credit|insufficient (funds|lamports)|custom program error: 0x1\b|AccountNotFound|InvalidAccountForFee/i.test(m)) return NO_SOL
  if (/block ?height exceeded|blockhash not found|has expired|TransactionExpired/i.test(m)) return 'The transaction expired before it landed (devnet was slow). Please try again.'
  if (/was not confirmed in|timed? ?out/i.test(m)) return 'Devnet is slow: the transaction may still land. Check again in a minute before retrying.'
  if (/\b429\b|too many requests|rate.?limit/i.test(m)) return 'Solana devnet is rate-limiting us. Wait a few seconds and try again.'
  if (/failed to fetch|networkerror|network request failed|load failed|ECONNREFUSED|ENOTFOUND/i.test(m)) return "Can't reach Solana devnet right now. Check your connection and try again."
  if (/non-base58|invalid public key|Invalid public key input/i.test(m)) return 'That is not a valid Solana wallet address.'
  if (/already in use/i.test(m)) return 'That account already exists on chain. Please try again.'
  if (/wallet not connected|not connected|publicKey.*null|Cannot read properties of null/i.test(m)) return 'Your wallet is not connected. Connect it again from the top bar.'
  if (/simulation failed/i.test(m)) return 'Solana rejected the transaction in simulation. Make sure your wallet is on devnet and has devnet SOL.'
  const first = (x?.message || m || 'Something went wrong.').split('\n')[0]
  return first.length > 160 ? first.slice(0, 157) + '…' : first
}

export const friendly = (e: unknown) => new Error(friendlyMessage(e))
