import {
  toUint8Array,
  transact,
  useMobileWallet,
  WalletAuthorization,
  type Web3MobileWallet,
} from '@wallet-ui/react-native-web3js'
import { PublicKey, VersionedTransaction } from '@solana/web3.js'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { clearWalletAuthorization, queryClient } from '@/components/app-providers'
import {
  CONNECT_TIMEOUT_MS,
  isUserCancel,
  RETURN_GRACE_MS,
  SIGN_TIMEOUT_MS,
  shouldResetAuthorization,
  WalletClosedError,
  walletErrorMessage,
  walletErrorTitle,
  WalletStage,
  withTimeout,
} from '@/lib/wallet-errors'
import { base58Encode } from '@/lib/base58'
import { saveWalletAddress } from './storage'

export interface WalletProblem {
  title: string
  message: string
  cancelled: boolean
}

export function describeWalletError(e: unknown, stage: WalletStage): WalletProblem {
  return { title: walletErrorTitle(e, stage), message: walletErrorMessage(e, stage), cancelled: isUserCancel(e) }
}

/**
 * Rejects with WalletClosedError when Teza8 comes back to the foreground and the wallet request is
 * still open after a short grace period (the person closed the wallet with the back button, or the
 * wallet crashed). Without this the screen would spin until the 60 s timeout.
 */
export function rejectOnReturn<T>(
  p: Promise<T>,
  stage: WalletStage,
  // Signing gets longer: the wallet may still be broadcasting after it hands focus back.
  graceMs = stage === 'sign' ? RETURN_GRACE_MS * 3 : RETURN_GRACE_MS,
): Promise<T> {
  let sub: { remove: () => void } | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let wentAway = false
  const closed = new Promise<never>((_, reject) => {
    sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') {
        wentAway = true
        if (timer) clearTimeout(timer)
        return
      }
      if (!wentAway) return
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => reject(new WalletClosedError(stage)), graceMs)
    })
  })
  return Promise.race([p, closed]).finally(() => {
    sub?.remove()
    if (timer) clearTimeout(timer)
  }) as Promise<T>
}

/** Forgets the wallet on this phone: saved auth token, account, cached balances. Does not open the wallet. */
export async function resetWalletConnection(disconnect: () => Promise<void>) {
  await disconnect().catch(() => {})
  await clearWalletAuthorization()
  await saveWalletAddress(null).catch(() => {})
  queryClient.removeQueries({ queryKey: ['portfolio'] })
  queryClient.removeQueries({ queryKey: ['genesis'] })
}

/**
 * Connect with Mobile Wallet Adapter (authorize on solana:mainnet). Reuses the saved auth token when
 * there is one (the library retries without it if the wallet answers "authorization failed"); on any
 * failure that a stale token can cause, the saved authorization is cleared so Retry starts clean.
 */
export function useWalletConnect() {
  const { connect, disconnect, account } = useMobileWallet()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<WalletProblem | null>(null)
  const attempt = useRef(0)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  // A late success (wallet answered after we gave up) still connects: clear the error then.
  useEffect(() => {
    if (account) setProblem(null)
  }, [account])

  const run = useCallback(async () => {
    const my = ++attempt.current
    setBusy(true)
    setProblem(null)
    try {
      const pending = connect()
      // If we give up waiting but the wallet answers later, keep that connection (the store saves it).
      pending.catch(() => {})
      await rejectOnReturn(withTimeout(pending, CONNECT_TIMEOUT_MS, 'connect'), 'connect')
      return true
    } catch (e) {
      // Only a real "authorization failed" from the wallet clears the saved connection.
      if (shouldResetAuthorization(e, 'connect')) await resetWalletConnection(disconnect)
      if (mounted.current && my === attempt.current) setProblem(describeWalletError(e, 'connect'))
      return false
    } finally {
      if (mounted.current && my === attempt.current) setBusy(false)
    }
  }, [connect, disconnect])

  const reset = useCallback(async () => {
    attempt.current++
    setBusy(false)
    setProblem(null)
    await resetWalletConnection(disconnect)
  }, [disconnect])

  return { connect: run, reset, busy, problem, dismiss: () => setProblem(null) }
}

type AuthResult = Awaited<ReturnType<Web3MobileWallet['authorize']>>

/** Builds the saved authorization record from a wallet's authorize/reauthorize answer. */
export function authorizationFromResult(res: AuthResult, previous?: WalletAuthorization | null): WalletAuthorization {
  const accounts = res.accounts.map((a) => {
    const pk = new PublicKey(toUint8Array(a.address))
    return {
      address: pk,
      addressBase64: a.address,
      icon: a.icon,
      label: a.label ?? `${pk.toBase58().slice(0, 4)}..${pk.toBase58().slice(-4)}`,
      publicKey: pk,
    }
  })
  const prev = previous?.selectedAccount
  const selectedAccount = (prev && accounts.find((a) => a.addressBase64 === prev.addressBase64)) || accounts[0]
  return { accounts, authToken: res.auth_token, selectedAccount } as unknown as WalletAuthorization
}

/**
 * One Mobile Wallet Adapter session that reuses the saved auth token. Inside the session Teza8
 * first reauthorizes with the stored token (authorize + auth_token, MWA 2.0) (Phantom answers without showing its Connect
 * sheet again); only if the wallet rejects the token does it authorize once from scratch, and the
 * new token is saved for next time. Every payment and message signature goes through here.
 */
export function useWalletSession() {
  const mw = useMobileWallet()
  const { identity, chain, store } = mw
  const cache = mw.cache
  const run = useCallback(
    async <T>(work: (wallet: Web3MobileWallet, account: WalletAuthorization['selectedAccount']) => Promise<T>) =>
      transact(async (wallet: Web3MobileWallet) => {
        const saved = ((await cache?.get()) ?? null) as WalletAuthorization | null
        let auth: WalletAuthorization | null = null
        if (saved?.authToken) {
          try {
            // MWA 2.0 reauthorize: authorize with the saved token (no Connect sheet when it is accepted).
            const res = await wallet.authorize({ auth_token: saved.authToken, chain, identity })
            auth = authorizationFromResult(res, saved)
          } catch (e) {
            // A cancelled request is the person's answer: never turn it into a fresh Connect.
            if (isUserCancel(e) && !shouldResetAuthorization(e, 'sign')) throw e
          }
        }
        if (!auth) auth = authorizationFromResult(await wallet.authorize({ chain, identity }), saved)
        await store.persist(auth)
        return work(wallet, auth.selectedAccount)
      }),
    [identity, chain, store, cache],
  )
  const signAndSend = useCallback(
    (tx: VersionedTransaction, minContextSlot: number) =>
      run(async (wallet) => (await wallet.signAndSendTransactions({ transactions: [tx], minContextSlot }))[0]),
    [run],
  )
  const signMessage = useCallback(
    (msg: Uint8Array) =>
      run(
        async (wallet, account) =>
          (await wallet.signMessages({ addresses: [account.addressBase64], payloads: [msg] }))[0] as Uint8Array,
      ),
    [run],
  )
  return { signAndSend, signMessage }
}

/**
 * Signs a plain text message with the connected wallet (Mobile Wallet Adapter sign_messages): one
 * approval, no transaction, no fee. Returns the Ed25519 signature in base58. Wallets return the
 * signed payload as message + signature, so the signature is the last 64 bytes.
 */
export function useSignText() {
  const { signMessage } = useWalletSession()
  return useCallback(
    async (text: string): Promise<string> => {
      const msg = new TextEncoder().encode(text)
      const signed = (await rejectOnReturn(
        withTimeout(signMessage(msg), SIGN_TIMEOUT_MS, 'sign'),
        'sign',
      )) as Uint8Array
      const bytes = signed instanceof Uint8Array ? signed : new Uint8Array(signed as ArrayLike<number>)
      if (bytes.length < 64) throw new Error('The wallet did not return a signature')
      return base58Encode(bytes.slice(bytes.length - 64))
    },
    [signMessage],
  )
}
