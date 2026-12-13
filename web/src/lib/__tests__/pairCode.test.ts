import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handlePair, handleSync2, MemoryStore, PAIR_TTL_MS } from '../../../server/sync2'
import { decryptString } from '../crypto'
import { deriveKeys } from '../sync2'
import { formatPairCode, makePairCode, normalizePairCode, pairKeys, PAIR_ALPHABET, randomPairCode } from '../pairCode'

const CODE = 'ab'.repeat(32)
const KEY = 'AAECAwQFBgcICQoLDA0ODw==:AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8='

let store: MemoryStore
let now = 1_000_000

const pair = async (body: unknown) => {
  const res = await handlePair(new Request('http://x/api/v2/pair', { method: 'POST', body: JSON.stringify(body) }), {}, store, now)
  return { status: res.status, body: (await res.json()) as { data?: string; error?: string; expiresAt?: number } }
}

beforeEach(async () => {
  store = new MemoryStore()
  now = 1_000_000
  // Create the sync account the way a first device does: an empty push
  const keys = await deriveKeys(CODE, KEY)
  const res = await handleSync2(
    new Request('http://x/api/v2/sync', { method: 'POST', body: JSON.stringify({ account: keys.account, auth: keys.auth, cursor: 0, records: [] }) }),
    {},
    store,
  )
  expect(res.status).toBe(200)
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    expect(url).toBe('/api/v2/pair')
    return handlePair(new Request('http://x/api/v2/pair', init), {}, store, now)
  })
})

afterEach(() => vi.unstubAllGlobals())

describe('pair codes', () => {
  it('formats and normalizes', () => {
    const c = randomPairCode()
    expect(c).toHaveLength(10)
    for (const ch of c) expect(PAIR_ALPHABET).toContain(ch)
    expect(formatPairCode('K7Q4MX29PB')).toBe('K7Q4-MX29-PB')
    expect(normalizePairCode(' k7q4-mx29 pb ')).toBe('K7Q4MX29PB')
  })

  it('matches the Lua plugin derivation', async () => {
    // Same value as kindle/feeder.koplugin/feeder_sync.lua pairKeys("k7q4-mx29 pb")
    const { id } = await pairKeys('K7Q4-MX29-PB')
    expect(id).toBe('H6eQ9bn0_GObx466rC8ZcDoeh9gSIe_CMhu5fwSY-rY')
    expect((await pairKeys('k7q4mx29pb')).id).toBe(id)
  })

  it('hands the add-device link to the device that types the code, once', async () => {
    const { code, expiresAt } = await makePairCode({ syncCode: CODE, secretKey: KEY })
    expect(expiresAt).toBeGreaterThan(Date.now())
    const { id, keys } = await pairKeys(formatPairCode(code))
    const took = await pair({ op: 'take', id })
    expect(took.status).toBe(200)
    const link = await decryptString(took.body.data!, keys)
    expect(link).toContain(`sync_code=${CODE}`)
    expect(decodeURIComponent(link.split('key=')[1])).toBe(KEY)
    expect((await pair({ op: 'take', id })).status).toBe(404)
  })

  it('forgets codes after ten minutes', async () => {
    const { code } = await makePairCode({ syncCode: CODE, secretKey: KEY })
    const { id } = await pairKeys(code)
    now += PAIR_TTL_MS + 1
    expect((await pair({ op: 'take', id })).status).toBe(404)
  })

  it('only takes codes from an existing sync account', async () => {
    const keys = await deriveKeys('cd'.repeat(32), KEY)
    const { id } = await pairKeys('K7Q4MX29PB')
    const res = await pair({ op: 'put', account: keys.account, auth: keys.auth, id, data: 'x' })
    expect(res.status).toBe(403)
    const good = await deriveKeys(CODE, KEY)
    expect((await pair({ op: 'put', account: good.account, auth: 'wrong'.repeat(8), id, data: 'x' })).status).toBe(403)
    expect((await pair({ op: 'take', id: 'short' })).status).toBe(400)
  })

  it('limits how many codes wait at once', async () => {
    const good = await deriveKeys(CODE, KEY)
    let last = 0
    for (let i = 0; i < 21; i++) {
      const { id } = await pairKeys(`AAAAAAAA${PAIR_ALPHABET[i]}2`)
      last = (await pair({ op: 'put', account: good.account, auth: good.auth, id, data: 'x' })).status
    }
    expect(last).toBe(429)
  })
})
