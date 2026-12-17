import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handleSync2, MemoryStore, type SyncRecord } from '../../../server/sync2'
import { db } from '../db'
import { decryptString, encryptString } from '../crypto'
import { deviceId } from '../device'
import { elsewhere, publishShelf, readElsewhere, zimCatalogId, dropboxProblem } from '../libraryCatalog'
import { DropboxError } from '../dropbox'
import { deriveKeys, joinSync, recordId, syncNow, type Payload } from '../sync2'

const CODE = 'ab'.repeat(32)
const KEY = 'AAECAwQFBgcICQoLDA0ODw==:AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8='
let store: MemoryStore

async function api(body: unknown) {
  const res = await handleSync2(new Request('http://x/api/v2/sync', { method: 'POST', body: JSON.stringify(body) }), {}, store)
  return { status: res.status, body: await res.json() }
}

async function otherDevice() {
  const keys = await deriveKeys(CODE, KEY)
  return {
    async push(...items: (Payload & { ts: number })[]) {
      const push: SyncRecord[] = await Promise.all(
        items.map(async (p) => ({ id: await recordId(keys, p.k, p.key), ts: p.ts, data: await encryptString(JSON.stringify({ k: p.k, key: p.key, v: p.v }), keys.secret) })),
      )
      return api({ account: keys.account, auth: keys.auth, since: 0, push })
    },
    async all(): Promise<(Payload & { ts: number })[]> {
      const r = await api({ account: keys.account, auth: keys.auth, since: 0, push: [] })
      return Promise.all(r.body.changes.map(async (c: SyncRecord) => ({ ...JSON.parse(await decryptString(c.data, keys.secret)), ts: c.ts })))
    },
  }
}

beforeEach(async () => {
  store = new MemoryStore()
  await db.delete()
  await db.open()
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.startsWith('/api/v2/status')) return new Response(JSON.stringify({ store: 'memory' }))
    if (url.startsWith('/api/v2/sync')) return handleSync2(new Request(`http://x${url}`, { method: init?.method, body: init?.body as string }), {}, store)
    return new Response('{}')
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})


const book = (id: string, over: Partial<{ title: string; inDropbox: boolean; onDevice: boolean; size: number }> = {}) => ({
  id,
  title: over.title ?? `Book ${id}`,
  size: over.size ?? 100,
  inDropbox: over.inDropbox ?? false,
  onDevice: over.onDevice ?? true,
})

describe('shared library (kind "shelf")', () => {
  it('sends what is on this shelf, then takes off what left it', async () => {
    await joinSync(CODE, KEY)
    await publishShelf('audiobook', [book('a', { title: 'Local one' }), book('b', { inDropbox: true, onDevice: false })])
    expect((await syncNow())?.sent).toBe(2)
    const other = await otherDevice()
    const recs = (await other.all()).filter((p) => p.k === 'shelf')
    const me = deviceId()
    expect(recs.find((p) => p.key === `audiobook:a@${me}`)?.v).toMatchObject({ t: 'Local one', n: 100, d: 0, l: 1 })
    expect(recs.find((p) => p.key === `audiobook:b@${me}`)?.v).toMatchObject({ d: 1, l: 0 })
    expect((await syncNow())?.sent).toBe(0)

    // Not complete (Dropbox couldn't be read): b stays
    await publishShelf('audiobook', [book('a', { title: 'Local one' })], false)
    expect((await syncNow())?.sent).toBe(0)
    // Complete: b is gone from this shelf
    await publishShelf('audiobook', [book('a', { title: 'Local one' })], true)
    expect((await syncNow())?.sent).toBe(1)
    expect((await other.all()).find((p) => p.key === `audiobook:b@${me}`)?.v).toEqual({ deleted: true })
  })

  it('lists books other devices have that this one does not', async () => {
    await joinSync(CODE, KEY)
    const other = await otherDevice()
    const now = Date.now()
    await other.push(
      { k: 'shelf', key: 'audiobook:p1@phone', v: { t: 'Phone only', n: 5, d: 0, l: 1, dn: 'Pixel 8' }, ts: now },
      { k: 'shelf', key: 'audiobook:d1@phone', v: { t: 'In Dropbox', n: 7, d: 1, l: 0, dn: 'Pixel 8' }, ts: now },
      { k: 'shelf', key: 'audiobook:p1@mac', v: { t: 'Phone only', n: 5, d: 0, l: 1, dn: 'Mac app' }, ts: now },
      { k: 'shelf', key: 'audiobook:mine@phone', v: { t: 'Here too', n: 1, d: 0, l: 1, dn: 'Pixel 8' }, ts: now },
      { k: 'shelf', key: 'audiobook:gone@phone', v: { deleted: true }, ts: now },
      { k: 'shelf', key: 'ebook:e1@phone', v: { t: 'An ebook', n: 1, d: 0, l: 1, dn: 'Pixel 8' }, ts: now },
    )
    await syncNow()
    const rows = await db.catalog.toArray()
    const away = elsewhere(rows, 'audiobook', new Set(['mine']))
    expect(away.map((b) => [b.id, b.inDropbox, b.holders]).sort()).toEqual([
      ['d1', true, []],
      ['p1', false, ['Mac app', 'Pixel 8']],
    ])
    // A device not heard from in two months is left out
    expect(elsewhere(rows, 'audiobook', new Set(), deviceId(), now + 61 * 86_400_000)).toEqual([])
    // Taken off the phone's shelf
    await other.push({ k: 'shelf', key: 'audiobook:d1@phone', v: { deleted: true }, ts: now + 10 })
    await syncNow()
    expect(elsewhere(await db.catalog.toArray(), 'audiobook', new Set(['mine'])).map((b) => b.id)).toEqual(['p1'])
  })

  it('leaves out books another device said are in Dropbox once Dropbox was read here without them', () => {
    const at = 1_800_000_000_000
    const row = (id: string, dv: string, d: 0 | 1, l: 0 | 1, ts: number) => ({ key: `zim:${id}@${dv}`, kind: 'zim' as const, id, dv, t: id, n: 5, d, l, dn: dv, ts })
    const rows = [row('deleted', 'phone', 1, 0, at - 10), row('still-on-phone', 'phone', 1, 1, at - 10), row('just-uploaded', 'phone', 1, 1, at + 10)]
    const list = (listedAt: number | null) => elsewhere(rows, 'zim', new Set(), 'me', at + 20, listedAt).map((b) => [b.id, b.inDropbox])
    // Dropbox can't be read here: the other devices' word is all there is
    expect(list(null)).toEqual([['deleted', true], ['still-on-phone', true], ['just-uploaded', true]])
    expect(list(at)).toEqual([['still-on-phone', false], ['just-uploaded', true]])
  })

  it('names ZIMs the same on every device, and explains Dropbox failures', () => {
    expect(zimCatalogId('Hub Architecture (docs).zim', 10)).toBe(zimCatalogId('Hub_Architecture_docs.zim', 10))
    expect(zimCatalogId('wikipedia_en_2024-01.zim', 5)).toBe('wikipedia_en_2024-01:5')
    expect(dropboxProblem(new TypeError('Failed to fetch'))).toMatch(/Can't reach Dropbox/)
    expect(dropboxProblem(new DropboxError(0, 'could not reach'))).toMatch(/Can't reach Dropbox/)
    expect(dropboxProblem(new DropboxError(401, 'expired'))).toMatch(/sign-in expired/)
    expect(dropboxProblem(new DropboxError(409, 'path/not_found'))).toBeNull()
  })
})

describe('readElsewhere', () => {
  const row = (dv: string, l: 0 | 1, t: string, ts: number, a?: string) => ({ key: `ebook:h@${dv}`, kind: 'ebook' as const, id: 'h', dv, dn: dv, t, ...(a ? { a } : {}), n: 1, d: 1 as const, l, ts })
  it('takes the title and author from the newest other device that has the file', () => {
    const now = 1_000_000
    const rows = [row('me', 1, 'mine', now), row('mac', 1, 'Dune', now - 10, 'Frank Herbert'), row('phone', 0, 'dune', now - 1), row('old', 1, 'Old', now - 20)]
    expect(readElsewhere(rows, 'ebook', 'me', now).get('h')).toEqual({ title: 'Dune', author: 'Frank Herbert' })
    expect(readElsewhere(rows, 'zim', 'me', now).size).toBe(0)
  })
})
