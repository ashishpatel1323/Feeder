/**
 * Sync v2 keys: the account, its proof and record ids, all derived from the sync code and secret
 * key. The Android app derives the same values (sync2/Sync2Keys.kt). No app imports, so the Chrome
 * extension (src/extension) uses it too.
 */
import { b64encode, decodeKey, type SecretKeys } from './crypto'

export const knownKey = (kind: string, key: string) => `${kind}\n${key}`

const enc = new TextEncoder()

function b64url(bytes: Uint8Array): string {
  return b64encode(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function hmac(key: CryptoKey, text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(text)))
}

export interface Sync2Keys {
  secret: SecretKeys
  account: string
  auth: string
  idKey: CryptoKey
}

export async function deriveKeys(syncCode: string, secretKey: string): Promise<Sync2Keys> {
  const secret = await decodeKey(secretKey)
  const account = b64url(await hmac(secret.hmac, `feeder-sync2 account\n${syncCode.toLowerCase()}`))
  const auth = b64url(await hmac(secret.hmac, `feeder-sync2 auth\n${syncCode.toLowerCase()}`))
  const idBytes = await hmac(secret.hmac, 'feeder-sync2 id')
  const idKey = await crypto.subtle.importKey('raw', idBytes as Uint8Array<ArrayBuffer>, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return { secret, account, auth, idKey }
}

export async function recordId(keys: Sync2Keys, kind: string, key: string): Promise<string> {
  return b64url(await hmac(keys.idKey, knownKey(kind, key)))
}
