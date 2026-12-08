// Cheap check for on-chain mode, so the heavy Anchor/web3 bundle is only downloaded when it is used.
// Deployed to devnet on Dec 8, 2026 (programs/betropolis). Override with VITE_PROGRAM_ID.
export const PROGRAM_ID = (import.meta.env.VITE_PROGRAM_ID as string | undefined) || '3JZLP2dzfkKQVgzxuLpH95KzczaxUqSiVPaLpiq5XtXC'
const hasIdl = Object.keys(import.meta.glob('./idl.json')).length > 0
export const onChainReady = Boolean(PROGRAM_ID && hasIdl)
