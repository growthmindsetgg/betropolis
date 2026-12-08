// Wallet state for the whole game: connect (with a picker when several wallets are installed),
// silent reconnect on reload, disconnect, and account switches inside the wallet.
import { useCallback, useEffect, useState } from 'react'
import { friendlyMessage } from './errors'
import { detectWallets, findWallet, InjectedWallet, offWallet, WalletId, WalletInfo } from './wallet'

const KEY = 'betropolis.wallet'

/** A connected wallet. A new object every time the account changes, so clients built from it rebuild. */
export interface Connected {
  id: WalletId
  name: string
  provider: InjectedWallet
  address: string
}

export interface WalletState {
  wallet: Connected | null
  error: string | null
  clearError(): void
  picker: boolean
  closePicker(): void
  connecting: boolean
  /** Connect: straight away if exactly one wallet is installed, otherwise open the picker (or the install help). */
  open(): void
  connect(id: WalletId): Promise<void>
  disconnect(): Promise<void>
}

const remember = (id: WalletId | null) => {
  try {
    if (id) localStorage.setItem(KEY, id)
    else localStorage.removeItem(KEY)
  } catch {
    /* storage blocked */
  }
}

export function useWallet(): WalletState {
  const [wallet, setWallet] = useState<Connected | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [picker, setPicker] = useState(false)
  const [connecting, setConnecting] = useState(false)

  const adopt = useCallback((info: WalletInfo) => {
    const pk = info.provider.publicKey
    setWallet(pk ? { id: info.id, name: info.name, provider: info.provider, address: pk.toBase58() } : null)
  }, [])

  const connect = useCallback(
    async (id: WalletId) => {
      setError(null)
      setPicker(false)
      const info = findWallet(id)
      if (!info) return setError('That wallet is not installed in this browser.')
      setConnecting(true)
      try {
        await info.provider.connect()
        if (!info.provider.publicKey) throw new Error('The wallet did not share an address. Unlock it and try again.')
        remember(info.id)
        adopt(info)
      } catch (e) {
        setError(friendlyMessage(e))
      } finally {
        setConnecting(false)
      }
    },
    [adopt],
  )

  const open = useCallback(() => {
    setError(null)
    const list = detectWallets()
    if (list.length === 1) void connect(list[0].id)
    else setPicker(true) // several wallets: let the player choose; none: install / open-in-app help
  }, [connect])

  const disconnect = useCallback(async () => {
    const p = wallet?.provider
    remember(null)
    setWallet(null)
    try {
      await p?.disconnect?.()
    } catch {
      /* already gone */
    }
  }, [wallet])

  // Reload: silently reconnect the wallet used last time, only if it already trusts this site.
  useEffect(() => {
    let id: WalletId | null = null
    try {
      id = localStorage.getItem(KEY) as WalletId | null
    } catch {
      /* storage blocked */
    }
    if (!id) return
    let live = true
    const t = setTimeout(async () => {
      const info = findWallet(id!)
      if (!info) return
      try {
        if (!(info.provider.isConnected && info.provider.publicKey)) {
          // Solflare has no silent mode and would pop up on page load, so it reconnects on click instead
          if (info.id === 'solflare') return
          await info.provider.connect({ onlyIfTrusted: true })
        }
        if (live) adopt(info)
      } catch {
        /* no longer trusted: stay disconnected, quietly */
      }
    }, 300) // wallets inject a moment after page load
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [adopt])

  // Account switched or disconnected inside the wallet.
  const provider = wallet?.provider
  const wid = wallet?.id
  const wname = wallet?.name
  useEffect(() => {
    if (!provider || !wid || !wname) return
    const info: WalletInfo = { id: wid, name: wname, provider }
    const onAccount = (pk: unknown) => {
      if (pk) return adopt(info)
      // Phantom sends null when you switch to an account that has not approved this site yet
      if (wid === 'phantom' || wid === 'backpack')
        provider
          .connect({ onlyIfTrusted: true })
          .then(() => adopt(info))
          .catch(() => setWallet(null))
      else setWallet(null)
    }
    const onDisconnect = () => {
      remember(null)
      setWallet(null)
    }
    provider.on?.('accountChanged', onAccount)
    provider.on?.('disconnect', onDisconnect)
    return () => {
      offWallet(provider, 'accountChanged', onAccount)
      offWallet(provider, 'disconnect', onDisconnect)
    }
  }, [provider, wid, wname, adopt])

  return {
    wallet,
    error,
    clearError: useCallback(() => setError(null), []),
    picker,
    closePicker: useCallback(() => setPicker(false), []),
    connecting,
    open,
    connect,
    disconnect,
  }
}
