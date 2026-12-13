/**
 * "Add a Kindle": a short code another device types to join this sync, for devices where typing
 * the add-device link is impractical (the Feeder plugin for KOReader on a Kindle, kindle/).
 *
 * The code is 10 characters from an alphabet without look-alikes (about 50 bits). This browser
 * encrypts its add-device link with keys made from the code and leaves it on the sync server for
 * 10 minutes (server/sync2.ts handlePair); the server sees neither the code nor the link. The
 * other device derives the same id and keys from the code and takes the link once.
 * Same derivation as kindle/feeder.koplugin/feeder_sync.lua and Android's sync2/PairCode.kt.
 */
import { apiHeaders, HttpError } from './api'
import { encryptString, type SecretKeys } from './crypto'
import { addDeviceLink, deriveKeys, type SyncState } from './sync2'

export const PAIR_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
export const PAIR_LENGTH = 10
export const PAIR_TTL_MS = 10 * 60_000

export function randomPairCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(PAIR_LENGTH))
  return Array.from(bytes, (b) => PAIR_ALPHABET[b % PAIR_ALPHABET.length]).join('')
}

/** "K7Q4MX29PB" → "K7Q4-MX29-PB" */
export const formatPairCode = (code: string) => code.replace(/(.{4})(?=.)/g, '$1-')

export const normalizePairCode = (code: string) => code.toUpperCase().replace(new RegExp(`[^${PAIR_ALPHABET}]`, 'g'), '')

async function sha256(text: string): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
}

function b64url(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export async function pairKeys(code: string): Promise<{ id: string; keys: SecretKeys }> {
  const c = normalizePairCode(code)
  const id = b64url(await sha256(`feeder-pair id\n${c}`))
  const aesBytes = (await sha256(`feeder-pair aes\n${c}`)).slice(0, 16)
  const hmacBytes = await sha256(`feeder-pair mac\n${c}`)
  const aes = await crypto.subtle.importKey('raw', aesBytes, { name: 'AES-CBC' }, false, ['encrypt', 'decrypt'])
  const hmac = await crypto.subtle.importKey('raw', hmacBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
  return { id, keys: { aes, hmac, encoded: '' } }
}

/** Leaves this sync's add-device link on the server under a new code. */
export async function makePairCode(state: Pick<SyncState, 'syncCode' | 'secretKey'>): Promise<{ code: string; expiresAt: number }> {
  const code = randomPairCode()
  const { id, keys } = await pairKeys(code)
  const account = await deriveKeys(state.syncCode, state.secretKey)
  const data = await encryptString(addDeviceLink(state), keys)
  const res = await fetch('/api/v2/pair', {
    method: 'POST',
    headers: apiHeaders({ 'content-type': 'application/json' }),
    body: JSON.stringify({ op: 'put', account: account.account, auth: account.auth, id, data }),
  })
  const text = await res.text()
  if (!res.ok) {
    let msg = text
    try {
      msg = (JSON.parse(text) as { error?: string }).error ?? text
    } catch {
      // keep text
    }
    throw new HttpError(res.status, msg)
  }
  // The server's clock may differ from this one; it keeps the code for PAIR_TTL_MS
  return { code, expiresAt: Date.now() + PAIR_TTL_MS }
}
