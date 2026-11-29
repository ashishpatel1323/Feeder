import { describe, expect, it } from 'vitest'
import type { Audiobook, Book, HistoryEvent } from '../db'
import { dayStart } from '../historyStats'
import { continueRows, playlistCounts, takeListen, requestListen, type ContinueInput } from '../homeBooks'

const NOW = new Date(2026, 10, 29, 10, 0).getTime()
const at = (back: number, h: number) => dayStart(NOW, back) + h * 3600_000
const ab = (id: string, more: Partial<Audiobook> = {}): Audiobook => ({ id, title: id, author: '', cover: null, dropboxPath: null, folder: false, tracks: [], size: 0, described: true, addedAt: 0, lastOpenedAt: 0, ...more })
const eb = (id: string, more: Partial<Book> = {}): Book => ({ id, title: id, author: '', ext: 'epub', size: 0, cover: null, dropboxPath: null, local: true, described: true, addedAt: 0, lastOpenedAt: 0, ...more })
const ev = (item: string, a: HistoryEvent['a'], t: number): HistoryEvent => ({ id: `${item}${t}${a}`, item, c: item.split(':')[0] as HistoryEvent['c'], i: item.split(':')[1], a, at: t, synced: 0 })

const base = (more: Partial<ContinueInput>): ContinueInput => ({
  audiobooks: [],
  audioPos: [],
  books: [],
  bookPos: [],
  zims: [],
  zimOpens: [],
  marks: [],
  covers: new Map(),
  history: [],
  lengthOf: () => 0,
  now: NOW,
  ...more,
})

describe('Home Continue', () => {
  it('keeps only Current books, newest first, with minutes a day', () => {
    const rows = continueRows(
      base({
        audiobooks: [ab('started', { lastOpenedAt: at(1, 9) }), ab('new'), ab('finished', { lastOpenedAt: at(2, 9) })],
        audioPos: [
          { id: 'started', i: 0, h: '', ms: 0, f: 0.4, ts: at(0, 9) },
          { id: 'finished', i: 0, h: '', ms: 0, f: 0.99, ts: at(2, 9) },
        ],
        books: [eb('reading', { lastOpenedAt: at(3, 9) })],
        bookPos: [{ id: 'reading', cfi: '', f: 0.19, p: 41, n: 220, ts: at(3, 9) }],
        history: [ev('audiobook:started', 'play', at(0, 8)), ev('audiobook:started', 'pause', at(0, 8) + 30 * 60_000)],
        lengthOf: () => 10 * 3600_000,
      }),
    )
    expect(rows.map((r) => r.id)).toEqual(['started', 'reading'])
    expect(rows[0].line).toBe('40% · 6h left')
    expect(rows[0].days.at(-1)).toBe(30)
    expect(rows[0].days).toHaveLength(14)
    expect(rows[1].line).toBe('p. 41 of 220 · 19%')
  })

  it('follows a status picked by hand until the book is used again', () => {
    const rows = continueRows(
      base({
        books: [eb('picked'), eb('unpicked', { lastOpenedAt: at(5, 9) })],
        marks: [
          { key: 'ebook:picked', s: 'current', ts: at(1, 9) },
          { key: 'ebook:unpicked', s: 'new', ts: at(1, 9) },
        ],
      }),
    )
    expect(rows.map((r) => r.id)).toEqual(['picked'])
    expect(rows[0].line).toBe('Not started')
  })

  it('counts ZIM pages a day and never finishes a site', () => {
    const rows = continueRows(base({ zims: [{ id: 'wiki', title: 'Wiki', icon: null }], zimOpens: [['wiki', at(0, 9)], ['wiki', at(0, 8)], ['wiki', at(3, 8)]] }))
    expect(rows).toHaveLength(1)
    expect(rows[0].days.at(-1)).toBe(2)
    expect(rows[0].line).toBe('3 pages this week')
  })
})

describe('Home playlists', () => {
  it('counts unread items and the new ones since last seen', () => {
    expect(playlistCounts([{ read: 0, sortTime: 5 }, { read: 1, sortTime: 9 }, { read: 0, sortTime: 9 }], 6)).toEqual({ left: 2, fresh: 1 })
  })

  it('hands the read-aloud request to one book, once', () => {
    requestListen('a')
    expect(takeListen('b')).toBe(false)
    expect(takeListen('a')).toBe(true)
    expect(takeListen('a')).toBe(false)
  })
})
