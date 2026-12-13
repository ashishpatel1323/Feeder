// Encrypts with Feeder's web crypto (web/src/lib/crypto.ts logic via WebCrypto) and derives sync2 ids,
// so the Lua plugin can be checked against it byte for byte.
import { webcrypto as crypto } from 'node:crypto'
import { readFileSync } from 'node:fs'
const enc = new TextEncoder()
const b64 = (u) => Buffer.from(u).toString('base64')
const b64url = (u) => b64(u).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const [, , mode, code, key, arg] = process.argv
const [a, h] = key.split(':').map((x) => Buffer.from(x, 'base64'))
const aes = await crypto.subtle.importKey('raw', a, { name: 'AES-CBC' }, false, ['encrypt', 'decrypt'])
const hmacK = await crypto.subtle.importKey('raw', h, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
const hmac = async (k, t) => new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(t)))
if (mode === 'derive') {
  const account = b64url(await hmac(hmacK, `feeder-sync2 account\n${code}`))
  const auth = b64url(await hmac(hmacK, `feeder-sync2 auth\n${code}`))
  const idKey = await crypto.subtle.importKey('raw', await hmac(hmacK, 'feeder-sync2 id'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const rid = b64url(await hmac(idKey, 'bookpos\nabc123'))
  console.log(JSON.stringify({ account, auth, rid }))
} else if (mode === 'encrypt') {
  const iv = crypto.getRandomValues(new Uint8Array(16))
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, aes, enc.encode(arg)))
  const both = new Uint8Array([...iv, ...c])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', hmacK, both))
  console.log(`${b64(iv)}:${b64(mac)}:${b64(c)}`)
} else if (mode === 'decrypt') {
  const [iv, mac, c] = arg.split(':').map((x) => Buffer.from(x, 'base64'))
  const ok = await crypto.subtle.verify('HMAC', hmacK, mac, new Uint8Array([...iv, ...c]))
  if (!ok) throw new Error('bad mac')
  console.log(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, aes, c)))
}
