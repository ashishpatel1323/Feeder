import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db, type Item } from '../db'
import { downloadForOffline, notYetDownloaded, offlineDuration, offlineSinceLabel } from '../offline'
import { getSettings, updateSettings } from '../settings'
import { loadFullText } from '../extras'

vi.mock('../extras', () => ({ loadFullText: vi.fn(async (i: Item) => `<p>full ${i.id}</p>`) }))

const item = (id: string, over: Partial<Item> = {}): Item =>
  ({ id, feedUrl: 'f', guid: id, title: id, link: `https://example.com/${id}`, contentHtml: '', snippet: '', imageUrl: null, author: null, sortTime: 0, firstSeen: 0, wordCount: 0, read: 0, readTime: null, readSynced: 1, saved: 0, ...over }) as Item

beforeEach(async () => {
  await db.items.clear()
  await db.feeds.clear()
  await updateSettings({ offlineMode: false })
})

describe('offline banner text', () => {
  it('says how long, in minutes, hours, then days and hours', () => {
    expect(offlineDuration(20_000)).toBe('just now')
    expect(offlineDuration(12 * 60_000)).toBe('12 min')
    expect(offlineDuration((5 * 60 + 12) * 60_000)).toBe('5 h 12 min')
    expect(offlineDuration(3 * 3_600_000)).toBe('3 h')
    expect(offlineDuration((2 * 24 + 5) * 3_600_000 + 9 * 60_000)).toBe('2 days 5 h')
    expect(offlineDuration(24 * 3_600_000)).toBe('1 day')
  })
  it('shows a weekday for this week and a date before that', () => {
    const now = new Date(2026, 11, 11, 15, 0).getTime()
    expect(offlineSinceLabel(new Date(2026, 11, 11, 9, 40).getTime(), now)).not.toMatch(/[A-Za-z]{3} /)
    expect(offlineSinceLabel(new Date(2026, 11, 9, 9, 40).getTime(), now)).toMatch(/^[A-Za-z]+ /)
    expect(offlineSinceLabel(new Date(2026, 10, 20, 9, 40).getTime(), now)).toMatch(/20/)
  })
})

describe('offline since', () => {
  it('is set when Offline mode goes on, kept while on, cleared when off', async () => {
    await updateSettings({ offlineMode: true })
    const since = (await getSettings()).offlineSince
    expect(since).toBeGreaterThan(Date.now() - 5000)
    await updateSettings({ offlineMode: true, readerTextSize: 20 })
    expect((await getSettings()).offlineSince).toBe(since)
    await updateSettings({ offlineMode: false })
    expect((await getSettings()).offlineSince).toBe(0)
  })
})

describe('Download these for offline', () => {
  it('downloads exactly the given list, skipping ones already downloaded', async () => {
    vi.stubGlobal('caches', undefined)
    await db.items.bulkAdd([item('a'), item('b', { offlineAt: 1 }), item('c'), item('other')])
    const list = (await db.items.bulkGet(['a', 'b', 'c'])) as Item[]
    expect(notYetDownloaded(list).map((i) => i.id)).toEqual(['a', 'c'])
    await downloadForOffline({ limit: 0, images: false, items: list, scope: 'Feed · Unread' })
    const after = await db.items.toArray()
    const byId = Object.fromEntries(after.map((i) => [i.id, i]))
    expect(byId.a.offlineAt).toBeTruthy()
    expect(vi.mocked(loadFullText).mock.calls.map(([i]) => i.id).sort()).toEqual(['a', 'c'])
    expect(byId.other.offlineAt).toBeFalsy()
    expect(byId.b.offlineAt).toBe(1)
  })
})
