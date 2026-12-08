// Cheap check for on-chain mode, so the heavy Anchor/web3 bundle is only downloaded when it is used.
export const PROGRAM_ID = import.meta.env.VITE_PROGRAM_ID as string | undefined
const hasIdl = Object.keys(import.meta.glob('./idl.json')).length > 0
export const onChainReady = Boolean(PROGRAM_ID && hasIdl)
