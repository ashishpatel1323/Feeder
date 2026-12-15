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
  'Biography & memoir': ['biography', 'biographies', 'autobiography', 'memoir'],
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
  allbooks: ['status', 'kind', 'genre', 'author', 'added', 'none'],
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

export function parseAppleDetails(root: unknown): FoundDetails[] {
  const results = ((root as Json)?.results as Json[] | undefined) ?? []
  return results.map((r) => {
    // "Books" and "eBooks" say nothing about the book
    const subjects = [...strs(r.genres), str(r.primaryGenreName)].filter((g) => g && !/^(e?books|audiobooks)$/i.test(g))
    const who = str(r.artistName)
    // Apple sometimes writes authors "SONIA, GANDHI": make that "Sonia Gandhi"
    const author = /^[A-Z\s,.'-]+$/.test(who) ? who.toLowerCase().replace(/,\s*/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : who
    return {
      title: str(r.trackName) || str(r.collectionName) || undefined,
      author: author || undefined,
      genre: foldGenre(subjects),
      subjects: subjects.slice(0, 6),
      year: str(r.releaseDate).slice(0, 4) || undefined,
      from: 'Apple Books',
    }
  })
}

const words = (s: string | undefined) =>
  (s ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((w) => w.length > 1)

/** How much of [want] is in [got], 0–1: the share of its words found there. */
export function overlap(want: string | undefined, got: string | undefined): number {
  const w = words(want)
  if (!w.length) return 0
  const g = new Set(words(got))
  return w.filter((x) => g.has(x)).length / w.length
}

/** How well [f] matches the book: title counts most, then author, then having a genre. */
export function matchScore(f: FoundDetails, title: string, author: string): number {
  return overlap(title, f.title) * 2 + (author ? overlap(author, f.author) : 0) + (f.genre && f.genre !== 'Other' ? 0.25 : 0)
}

async function fromSources(sources: [string, (j: unknown) => FoundDetails[]][]): Promise<FoundDetails[]> {
  const found = await Promise.all(
    sources.map(async ([url, parse]) => {
      try {
        return parse(JSON.parse((await proxyFetch(url)).text))
      } catch {
        // A source that is down or out of quota (Google Books often is) just adds nothing
        return []
      }
    }),
  )
  return found.flat()
}

/**
 * Details for a book from Apple Books, Open Library and Google Books, best match first. Asks for
 * title and author together first; when nothing fits, asks for the title alone and keeps what
 * has the author, then for the author alone and keeps what has the title.
 */
export async function lookUpDetails(title: string, author = ''): Promise<FoundDetails[]> {
  title = title.trim()
  author = author.trim()
  if (!title && !author) return []
  const e = encodeURIComponent
  const ask = (term: string, olQuery: string, gQuery: string): [string, (j: unknown) => FoundDetails[]][] => [
    [`https://itunes.apple.com/search?term=${e(term)}&media=ebook&limit=8`, parseAppleDetails],
    [`https://itunes.apple.com/search?term=${e(term)}&media=audiobook&limit=5`, parseAppleDetails],
    [`https://openlibrary.org/search.json?${olQuery}&fields=title,author_name,subject,first_publish_year&limit=8`, parseOpenLibraryDetails],
    [`https://www.googleapis.com/books/v1/volumes?q=${e(gQuery)}&maxResults=8&printType=books`, parseGoogleBooksDetails],
  ]
  const both = [title, author].filter(Boolean).join(' ')
  const tries: { sources: [string, (j: unknown) => FoundDetails[]][]; keep: (f: FoundDetails) => boolean }[] = [
    { sources: ask(both, `q=${e(both)}`, [title && `intitle:${title}`, author && `inauthor:${author}`].filter(Boolean).join(' ')), keep: (f) => !title || overlap(title, f.title) >= 0.5 },
  ]
  if (title && author) {
    tries.push({ sources: ask(title, `title=${e(title)}`, `intitle:${title}`), keep: (f) => overlap(title, f.title) >= 0.5 && overlap(author, f.author) > 0 })
    tries.push({ sources: ask(author, `author=${e(author)}`, `inauthor:${author}`), keep: (f) => overlap(title, f.title) >= 0.5 })
  }
  for (const t of tries) {
    const hits = (await fromSources(t.sources)).filter(t.keep)
    if (!hits.length) continue
    const seen = new Set<string>()
    return hits
      .sort((a, b) => matchScore(b, title, author) - matchScore(a, title, author))
      .filter((f) => {
        const k = `${words(f.title).join(' ')}|${words(f.author).join(' ')}|${f.genre ?? ''}`
        return !seen.has(k) && !!seen.add(k)
      })
      .slice(0, 8)
  }
  return []
}

/** The genre of the best match, for the "Find genres online" button. */
export async function findGenre(title: string, author = ''): Promise<string | undefined> {
  const found = await lookUpDetails(title, author)
  return found.find((f) => f.genre && f.genre !== 'Other')?.genre ?? found[0]?.genre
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
