import { proxyFetch } from './api'
import { db, type BookMetaRow } from './db'

/**
 * Book details you set by hand (title, author, genre, series, narrator, source) and how each Books
 * tab is grouped. Same rules as Android's model/shelf/BookMeta.kt. Synced as kind "bookmeta" keyed
 * "ebook:<id>", "audiobook:<id>", "zim:<id>" or "media:<id>" ({ t, a, g, se, sn, nr, src }, the
 * whole record, newest wins) and kind "booksgroup" keyed by the tab ({ g }). What you set always
 * wins over what the file says; an empty field falls back to the file.
 */
export interface BookDetails {
  /** Title */
  t?: string
  /** Author (or artist) */
  a?: string
  /** Genre: one of [GENRES] or your own word */
  g?: string
  /** Series name */
  se?: string
  /** Number in the series, "3" or "2.5" */
  sn?: string
  /** Narrator (audiobooks) */
  nr?: string
  /** Where a ZIM site came from ("Zeta docs") */
  src?: string
}

export const DETAIL_FIELDS = ['t', 'a', 'g', 'se', 'sn', 'nr', 'src'] as const

/** The broad shelves online subjects are folded into, in the order groups are shown. */
export const GENRES = [
  'Fiction',
  'Self-help',
  'Psychology',
  'Health & fitness',
  'Business & money',
  'Technology',
  'Science',
  'History',
  'Biography & memoir',
  'Philosophy & religion',
  'Arts & design',
  'Children',
  'Other',
] as const

/** Words in a subject that point to a shelf. Same list as Android's BookMeta.GENRE_WORDS. */
const GENRE_WORDS: Record<string, string[]> = {
  Fiction: ['fiction', 'novel', 'fantasy', 'mystery', 'thriller', 'romance', 'short stories', 'poetry', 'literature', 'drama'],
  'Self-help': ['self-help', 'self help', 'personal development', 'success', 'motivation', 'habit', 'conduct of life', 'productivity', 'mindset', 'self-actualization', 'self-improvement'],
  Psychology: ['psychology', 'communication', 'interpersonal', 'emotion', 'relationships', 'neuroscience', 'behavior', 'behaviour'],
  'Health & fitness': ['health', 'fitness', 'exercise', 'weight training', 'strength training', 'nutrition', 'diet', 'sports', 'medicine', 'bodybuilding', 'running', 'longevity'],
  'Business & money': ['business', 'management', 'leadership', 'economics', 'finance', 'investing', 'marketing', 'entrepreneur', 'entrepreneurship', 'money', 'career', 'organizational'],
  Technology: ['computer', 'software', 'programming', 'artificial intelligence', 'technology', 'engineering', 'internet', 'data', 'machine learning', 'information systems'],
  Science: ['science', 'physics', 'biology', 'chemistry', 'mathematics', 'astronomy', 'evolution', 'nature'],
  History: ['history', 'war', 'ancient', 'civilization', 'historical'],
  'Biography & memoir': ['biography', 'autobiography', 'memoir'],
  'Philosophy & religion': ['philosophy', 'religion', 'spiritual', 'buddhism', 'christianity', 'meditation', 'ethics', 'stoic', 'stoicism', 'theology'],
  'Arts & design': ['art', 'design', 'music', 'photography', 'architecture', 'film', 'crafts'],
  Children: ['juvenile', 'children'],
}

/**
 * The shelf most of [subjects] point to ("Weight training", "Exercise" → Health & fitness), or
 * Other when none fit, or undefined when there are none.
 */
export function foldGenre(subjects: string[]): string | undefined {
  const subs = subjects.map((s) => s.toLowerCase()).filter(Boolean)
  if (!subs.length) return undefined
  let best: string | undefined
  let bestHits = 0
  for (const g of GENRES) {
    const words = GENRE_WORDS[g] ?? []
    const hits = subs.filter((s) => words.some((w) => new RegExp(`(^|[^a-z])${w.replace(/[-]/g, '\\-')}(e?s)?([^a-z]|$)`).test(s))).length
    if (hits > bestHits) {
      best = g
      bestHits = hits
    }
  }
  return best ?? 'Other'
}

const clean = (d: BookDetails): BookDetails => {
  const out: BookDetails = {}
  for (const f of DETAIL_FIELDS) {
    const v = d[f]?.trim()
    if (v) out[f] = v
  }
  return out
}

function syncSoon() {
  void import('./sync2').then((m) => m.syncNow()).catch(() => undefined)
}

/** Puts [details] on the book [key] on every device; all fields empty = back to what the file says. */
export async function setDetails(key: string, details: BookDetails, now = Date.now()): Promise<void> {
  const old = await db.bookMeta.get(key)
  await db.bookMeta.put({ key, ...clean(details), ts: Math.max(now, (old?.ts ?? 0) + 1) })
  syncSoon()
}

/** Only these fields of [key], keeping the rest (the bulk genre lookup). */
export async function patchDetails(key: string, patch: BookDetails): Promise<void> {
  const old = await db.bookMeta.get(key)
  const { key: _k, ts: _t, ...rest } = old ?? { key, ts: 0 }
  await setDetails(key, { ...rest, ...patch })
}

/** A record from another device, kept when newer. */
export async function applyRemoteDetails(key: string, v: unknown, ts: number): Promise<void> {
  if (!v || typeof v !== 'object') return
  const old = await db.bookMeta.get(key)
  if (old && old.ts >= ts) return
  const raw = v as Record<string, unknown>
  const d: BookDetails = {}
  for (const f of DETAIL_FIELDS) if (typeof raw[f] === 'string') d[f] = raw[f] as string
  await db.bookMeta.put({ key, ...clean(d), ts })
}

export const detailsValue = (r: BookMetaRow): BookDetails => clean(r)

/** [mine] laid over what the file says: an empty field keeps the file's. */
export function withDetails<T extends { title: string; subtitle?: string }>(
  item: T,
  mine: BookDetails | undefined,
): T & { genre?: string; series?: string; seriesNo?: string; narrator?: string; source?: string } {
  if (!mine) return item
  return {
    ...item,
    title: mine.t || item.title,
    subtitle: mine.a || item.subtitle,
    genre: mine.g,
    series: mine.se,
    seriesNo: mine.sn,
    narrator: mine.nr,
    source: mine.src,
  }
}

// --- Group by ---

export type GroupBy = 'status' | 'genre' | 'author' | 'series' | 'narrator' | 'added' | 'source' | 'kind' | 'folder' | 'none'
export const GROUP_LABEL: Record<GroupBy, string> = {
  status: 'Status',
  genre: 'Genre',
  author: 'Author',
  series: 'Series',
  narrator: 'Narrator',
  added: 'Recently added',
  source: 'Source',
  kind: 'Kind',
  folder: 'Folders',
  none: 'None (A–Z)',
}

/** A ZIM's genre is called its category (Work docs, Reference…): free words, no online lookup. */
export function groupLabel(tab: string, g: GroupBy): string {
  return tab === 'zim' && g === 'genre' ? 'Category' : GROUP_LABEL[g]
}

/** What each Books tab can group by; the first is the default. */
export const GROUPS_FOR: Record<string, GroupBy[]> = {
  ebooks: ['status', 'genre', 'author', 'series', 'added', 'none'],
  audiobooks: ['status', 'genre', 'author', 'series', 'narrator', 'added', 'none'],
  zim: ['status', 'genre', 'source', 'added', 'none'],
  player: ['folder', 'kind', 'genre', 'author', 'added', 'none'],
}

const groupKey = (tab: string) => `group:${tab}`

export function groupOf(rows: BookMetaRow[] | undefined, tab: string): GroupBy {
  const allowed = GROUPS_FOR[tab] ?? ['status']
  const g = rows?.find((r) => r.key === groupKey(tab))?.gb as GroupBy | undefined
  return g && allowed.includes(g) ? g : allowed[0]
}

/** Groups the tab [tab] by [g] on every device. */
export async function setGroup(tab: string, g: GroupBy, now = Date.now()): Promise<void> {
  const old = await db.bookMeta.get(groupKey(tab))
  await db.bookMeta.put({ key: groupKey(tab), gb: g, ts: Math.max(now, (old?.ts ?? 0) + 1) })
  syncSoon()
}

export async function applyRemoteGroup(tab: string, v: unknown, ts: number): Promise<void> {
  const g = (v as { g?: unknown } | null)?.g
  if (typeof g !== 'string' || !(GROUPS_FOR[tab] ?? []).includes(g as GroupBy)) return
  const old = await db.bookMeta.get(groupKey(tab))
  if (old && old.ts >= ts) return
  await db.bookMeta.put({ key: groupKey(tab), gb: g, ts })
}

export const isGroupRow = (r: BookMetaRow) => r.key.startsWith('group:')
export const groupTabOf = (r: BookMetaRow) => r.key.slice('group:'.length)

/** "Today", "This week", "This month", "Earlier this year", then the year. */
export function addedBucket(at: number | undefined, now = Date.now()): { label: string; order: number } {
  if (!at) return { label: 'Earlier', order: 9999 }
  const day = 86_400_000
  const startToday = new Date(now).setHours(0, 0, 0, 0)
  if (at >= startToday) return { label: 'Today', order: 0 }
  if (at >= startToday - 6 * day) return { label: 'This week', order: 1 }
  if (at >= startToday - 30 * day) return { label: 'This month', order: 2 }
  const y = new Date(at).getFullYear()
  if (y === new Date(now).getFullYear()) return { label: 'Earlier this year', order: 3 }
  return { label: String(y), order: 4 + (new Date(now).getFullYear() - y) }
}

// --- Look up online ---

export interface FoundDetails {
  title?: string
  author?: string
  genre?: string
  /** The subjects the genre was folded from, shown under the genre field */
  subjects: string[]
  year?: string
  from: string
}

type Json = Record<string, unknown>
const str = (v: unknown) => (typeof v === 'string' ? v : '')
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

export function parseOpenLibraryDetails(root: unknown): FoundDetails[] {
  const docs = ((root as Json)?.docs as Json[] | undefined) ?? []
  return docs.map((d) => {
    const subjects = strs(d.subject).slice(0, 25)
    return {
      title: str(d.title) || undefined,
      author: strs(d.author_name)[0],
      genre: foldGenre(subjects),
      subjects: subjects.slice(0, 6),
      year: d.first_publish_year ? String(d.first_publish_year) : undefined,
      from: 'Open Library',
    }
  })
}

export function parseGoogleBooksDetails(root: unknown): FoundDetails[] {
  const items = ((root as Json)?.items as Json[] | undefined) ?? []
  return items.map((it) => {
    const info = (it.volumeInfo as Json | undefined) ?? {}
    const subjects = strs(info.categories)
    return { title: str(info.title) || undefined, author: strs(info.authors)[0], genre: foldGenre(subjects), subjects, year: str(info.publishedDate).slice(0, 4) || undefined, from: 'Google Books' }
  })
}

/**
 * Details for [query] (title and author) from Open Library and Google Books, best first: matches
 * that have a genre come before ones that don't.
 */
export async function lookUpDetails(query: string): Promise<FoundDetails[]> {
  const q = encodeURIComponent(query.trim())
  if (!q) return []
  const sources: [string, (j: unknown) => FoundDetails[]][] = [
    [`https://openlibrary.org/search.json?q=${q}&fields=title,author_name,subject,first_publish_year&limit=5`, parseOpenLibraryDetails],
    [`https://www.googleapis.com/books/v1/volumes?q=${q}&maxResults=5&printType=books`, parseGoogleBooksDetails],
  ]
  const found = await Promise.all(
    sources.map(async ([url, parse]) => {
      try {
        return parse(JSON.parse((await proxyFetch(url)).text))
      } catch {
        return []
      }
    }),
  )
  // Take turns between sources so both show near the top
  const out: FoundDetails[] = []
  for (let n = 0; n < 5; n++) for (const list of found) if (list[n]) out.push(list[n])
  return [...out.filter((f) => f.genre && f.genre !== 'Other'), ...out.filter((f) => !f.genre || f.genre === 'Other')]
}

/** The genre of the best match for [query], for the "Find genres" button. */
export async function findGenre(query: string): Promise<string | undefined> {
  const best = (await lookUpDetails(query))[0]
  return best?.genre
}

/** Projects Kiwix publishes, by the start of their file names: a ZIM's source when you haven't set one. */
const ZIM_PROJECTS: [RegExp, string][] = [
  [/^wikipedia/i, 'Wikipedia'],
  [/^wiktionary/i, 'Wiktionary'],
  [/^wikibooks/i, 'Wikibooks'],
  [/^wikivoyage/i, 'Wikivoyage'],
  [/^wikiquote/i, 'Wikiquote'],
  [/^wikisource/i, 'Wikisource'],
  [/^wikihow/i, 'wikiHow'],
  [/^gutenberg/i, 'Project Gutenberg'],
  [/stackexchange|^stackoverflow|^superuser|^askubuntu|^serverfault|^mathoverflow/i, 'Stack Exchange'],
  [/^ted_/i, 'TED'],
  [/^devdocs/i, 'DevDocs'],
  [/^khan/i, 'Khan Academy'],
]

/** Where a ZIM file came from, by its name, when it's a known project. */
export function zimSource(file: string): string | undefined {
  const name = file.split('/').pop() ?? file
  return ZIM_PROJECTS.find(([re]) => re.test(name))?.[1]
}
