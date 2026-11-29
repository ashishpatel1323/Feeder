/**
 * Home's Continue section: the audiobooks, ebooks and ZIM sites whose Books status is Current
 * (shelfMarks.ts), each with where you are and a 14-day strip from History (historyStats.ts):
 * minutes a day for books, pages visited a day for ZIM sites. Also how many items a playlist has
 * left and how many are new since you last opened it. The Android app does the same in
 * ui/compose/home/HomeBooks.kt.
 */
import type { AudioPos, Audiobook, Book, BookPos, HistoryEvent, Item, ShelfStatusMark } from './db'
import { countByDay, DAYS, dayStart, MAX_SESSION_MS, minutesByDay, sessions } from './historyStats'
import { autoStatus, effectiveStatus, markKey } from './shelfMarks'

export type ContinueKind = 'audiobook' | 'ebook' | 'zim'

export interface ContinueRow {
  kind: ContinueKind
  id: string
  title: string
  cover: string | null
  /** "42% listened · 6 h 10 min left", "p. 41 of 220 · 19%", "34 pages this week" */
  line: string
  /** 0–1 through it, when known (never for ZIM) */
  f: number | null
  /** Minutes (books) or pages (ZIM) on each of the last [DAYS] days, oldest first */
  days: number[]
  /** Last read, played or opened, on any device */
  at: number
}

export interface ContinueInput {
  audiobooks: Audiobook[]
  audioPos: AudioPos[]
  books: Book[]
  bookPos: BookPos[]
  zims: { id: string; title: string; icon: string | null; lastPath?: boolean }[]
  /** When each ZIM page was last opened (central History), as [book id, at] */
  zimOpens: [string, number][]
  marks: ShelfStatusMark[]
  covers: Map<string, string>
  /** History events since [historyFrom] */
  history: HistoryEvent[]
  /** Length of each audiobook in ms (0 when not known yet) */
  lengthOf: (b: Audiobook) => number
  now?: number
}

/** History events from this time on are enough for the 14-day strips. */
export const historyFrom = (now = Date.now()) => dayStart(now, DAYS - 1) - MAX_SESSION_MS

const pct = (f: number) => `${Math.max(1, Math.round(f * 100))}%`

/** Short, so it fits next to the strip on a phone: "45m", "6h 54m", "3h". */
function leftText(m: number): string {
  if (m < 60) return `${Math.max(1, m)}m`
  const h = Math.floor(m / 60)
  return m % 60 ? `${h}h ${m % 60}m` : `${h}h`
}

export function continueRows(p: ContinueInput): ContinueRow[] {
  const now = p.now ?? Date.now()
  const marks = new Map(p.marks.map((m) => [m.key, m]))
  const byItem = new Map<string, HistoryEvent[]>()
  for (const e of p.history) {
    const list = byItem.get(e.item)
    if (list) list.push(e)
    else byItem.set(e.item, [e])
  }
  const minutes = (kind: ContinueKind, id: string) => minutesByDay(sessions(byItem.get(`${kind}:${id}`) ?? [], now), now).minutes
  const out: ContinueRow[] = []

  const apos = new Map(p.audioPos.map((x) => [x.id, x]))
  for (const b of p.audiobooks) {
    const pos = apos.get(b.id)
    const at = Math.max(b.lastOpenedAt || 0, pos?.ts ?? 0)
    const key = markKey('audiobook', b.id)
    if (effectiveStatus(autoStatus(pos?.f, (b.lastOpenedAt || 0) > 0), marks.get(key), at) !== 'current') continue
    const len = p.lengthOf(b)
    const f = pos?.f || null
    const line = f ? (len ? `${pct(f)} · ${leftText(Math.round(((1 - f) * len) / 60_000))} left` : `${pct(f)} listened`) : 'Not started'
    out.push({ kind: 'audiobook', id: b.id, title: b.title, cover: p.covers.get(key) ?? b.cover, line, f, days: minutes('audiobook', b.id), at })
  }

  const bpos = new Map(p.bookPos.map((x) => [x.id, x]))
  for (const b of p.books) {
    const pos = bpos.get(b.id)
    const at = Math.max(b.lastOpenedAt || 0, pos?.ts ?? 0)
    const key = markKey('ebook', b.id)
    if (effectiveStatus(autoStatus(pos?.f, (b.lastOpenedAt || 0) > 0), marks.get(key), at) !== 'current') continue
    const f = pos?.f || null
    const line = f ? (pos?.n ? `p. ${pos.p} of ${pos.n} · ${pct(f)}` : `${pct(f)} read`) : 'Not started'
    out.push({ kind: 'ebook', id: b.id, title: b.title, cover: p.covers.get(key) ?? b.cover, line, f, days: minutes('ebook', b.id), at })
  }

  const pagesAt = new Map<string, number[]>()
  for (const [book, at] of p.zimOpens) {
    const list = pagesAt.get(book)
    if (list) list.push(at)
    else pagesAt.set(book, [at])
  }
  for (const z of p.zims) {
    const times = pagesAt.get(z.id) ?? []
    const at = Math.max(0, ...times)
    const key = markKey('zim', z.id)
    // A site has no end, so it never becomes Completed by itself
    if (effectiveStatus(autoStatus(null, at > 0 || !!z.lastPath, false), marks.get(key), at) !== 'current') continue
    const days = countByDay(times, now)
    const week = days.slice(-7).reduce((s, n) => s + n, 0)
    const line = week ? `${week === 1 ? '1 page' : `${week} pages`} this week` : 'Nothing this week'
    out.push({ kind: 'zim', id: z.id, title: z.title, cover: p.covers.get(key) ?? z.icon, line, f: null, days, at })
  }

  return out.sort((a, b) => b.at - a.at)
}

// ---- Ebook Play: open the book and start reading aloud once its first page shows ----

let listenFor: string | null = null
/** Home's Play on an ebook: EbooksPage starts read aloud when it opens this book. */
export const requestListen = (id: string) => void (listenFor = id)
/** True once for the book Home asked to read aloud. */
export function takeListen(id: string): boolean {
  if (listenFor !== id) return false
  listenFor = null
  return true
}

// ---- Playlists: what's left and what's new since the playlist was last opened (this device) ----

const SEEN_KEY = 'feeder.playlistSeen'
/** Before a playlist was ever opened here, the last day counts as new */
export const FIRST_NEW_MS = 86_400_000

function readSeen(): Record<string, number> {
  try {
    const v = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '{}')
    return v && typeof v === 'object' ? v : {}
  } catch {
    return {}
  }
}

export function playlistSeenAt(id: string, now = Date.now()): number {
  return readSeen()[id] ?? now - FIRST_NEW_MS
}

export function markPlaylistSeen(id: string, now = Date.now()): void {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify({ ...readSeen(), [id]: now }))
  } catch {
    // private window: counts reset when the page closes
  }
}

/** Items not read yet, and those of them that came out after [seenAt]. */
export function playlistCounts(items: Pick<Item, 'read' | 'sortTime'>[], seenAt: number): { left: number; fresh: number } {
  let left = 0
  let fresh = 0
  for (const i of items) {
    if (i.read) continue
    left++
    if (i.sortTime > seenAt) fresh++
  }
  return { left, fresh }
}
