import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { heapVerdict, readServerCrashes, recordServerCrash } from './crashes'
import { openDb, setKv } from './db'
import { releaseLease, SYNC_EVERY, SYNC_RETRY, syncDue, takeLease } from './indexer'

describe('background lease: one copy refreshes', () => {
  const db = openDb(join(mkdtempSync(join(tmpdir(), 'feeder-lease-')), 'index.db'))
  it('first owner takes it, a second is refused, the owner renews', () => {
    expect(takeLease(db, 'a', 1_000_000)).toBe(true)
    expect(takeLease(db, 'b', 1_010_000)).toBe(false)
    expect(takeLease(db, 'a', 1_060_000)).toBe(true)
    expect(takeLease(db, 'b', 1_100_000)).toBe(false)
  })
  it('a stale lease (owner crashed) is taken over', () => {
    expect(takeLease(db, 'b', 1_060_000 + 3 * 60_000 + 1)).toBe(true)
    expect(takeLease(db, 'a', 1_060_000 + 3 * 60_000 + 2)).toBe(false)
  })
  it('a released lease is free at once', () => {
    releaseLease(db, 'b')
    expect(takeLease(db, 'c', 1_300_000)).toBe(true)
  })
})

describe('crash records', () => {
  it('keeps the newest 20, newest first', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'feeder-crash-')), 'crashes.json')
    for (let i = 0; i < 25; i++) recordServerCrash({ at: i, reason: 'memory', title: `t${i}`, text: '' }, file)
    const list = readServerCrashes(file)
    expect(list).toHaveLength(20)
    expect(list[0].at).toBe(24)
  })
  it('heap guard trips near the limit only', () => {
    expect(heapVerdict(2_900, 4_000)).toBe('ok')
    expect(heapVerdict(3_100, 4_000)).toBe('near-limit')
  })
})

describe('background sync pulls rarely, so the sync database can sleep', () => {
  const db = openDb(join(mkdtempSync(join(tmpdir(), 'feeder-syncdue-')), 'index.db'))
  const t0 = 10_000_000_000
  it('not again until SYNC_EVERY after a good pull', () => {
    setKv(db, 'lastSync', t0)
    setKv(db, 'lastSyncTry', t0)
    expect(syncDue(db, t0 + 5 * 60_000, SYNC_EVERY)).toBe(false)
    expect(syncDue(db, t0 + SYNC_EVERY + 1, SYNC_EVERY)).toBe(true)
  })
  it('a failed pull waits SYNC_RETRY, not the next minute', () => {
    setKv(db, 'lastSyncTry', t0 + SYNC_EVERY + 1)
    expect(syncDue(db, t0 + SYNC_EVERY + 61_000, SYNC_EVERY)).toBe(false)
    expect(syncDue(db, t0 + SYNC_EVERY + 1 + SYNC_RETRY + 1, SYNC_EVERY)).toBe(true)
  })
})
