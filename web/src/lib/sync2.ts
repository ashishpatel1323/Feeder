/**
 * Feeder's own sync (v2), shared with the Android app (sync2/ in the app).
 *
 * Talks to POST /api/v2/sync on this app's backend (server/sync2.ts). Every fact is one
 * encrypted last-writer-wins record:
 *
 *   kind     key                  value
 *   feed     feed URL             synced feed fields, or { deleted: true } after unsubscribing
 *   read     feedUrl \n guid      true / false
 *   saved    feedUrl \n guid      true / false (with a small copy of the article in `a`)
 *   hidden   feedUrl \n guid      true = deleted for good on every device
 *   layout   "main"               { feedOrder, folderOrder, emptyFolders } (web only so far)
 *   video    feedUrl \n guid      { t, d }: where a video or podcast episode was left, in seconds
 *   playlist playlist id          PlaylistValue, or { deleted: true } after deleting it
 *   plorder  "main"               { ids }: the order playlists were dragged into (playlist ids;
 *                                 ones not named go after, as each device has them). Newest wins
 *   highlight highlight id        HighlightValue, or { deleted: true } after deleting it
 *   bookpos  ebook id             { cfi, f }: where an ebook was left (f = 0–1 through the book)
 *   audiopos audiobook id         { i, h, ms, f }: where an audiobook was left (file index and
 *                                 content hash, ms into that file, f = 0–1 through the book)
 *   shelfstatus "kind:id"         { s }: a Books status picked by hand, "new" / "current" / "done"
 *   bookcover "kind:id"           { url }: a cover picked from the Internet for an ebook or audiobook
 *   bookmeta "kind:id"            { t, a, g, se, sn, nr, src }: book details set by hand (title, author, genre, series, number, narrator, source)
 *   booksgroup "<tab>"            { g }: what a Books tab groups by ("status", "genre", "author"…)
 *   shelf    "kind:id@device"     ShelfValue (libraryCatalog.ts): one book on one device's Books
 *                                 shelf, so every device lists the same library
 *   dropbox  "main"               DropboxLink (the Dropbox sign-in), or { deleted: true } after signing out
 *   history  event id             HistoryValue (history.ts): one play, pause, open or close of an
 *                                 audiobook, ebook or ZIM site. Never changes, so events from every
 *                                 device add up; not remembered in syncKnown (db.history.synced)
 *   recent   "t:i" or "t:i:a"      RecentValue (recent.ts): one History entry, newest wins, or
 *                                 { deleted: true } once removed from history. Key "*" =
 *                                 { before }: Clear history up to then. Not remembered in
 *                                 syncKnown (db.recent.synced)
 *   abtx     "<book id>:<ms>"    { e, c, d? }: a piece of an audiobook's transcript (audiobooks/transcripts.ts)
 *   abtxon   audiobook id        { on }: "Transcribe this book" turned on or off, newest wins (own
 *                                 synced flag, not in syncKnown), so the Mac works ahead for books
 *                                 turned on on the phone
 *   brief    playlist id          BriefValue (briefs.ts): a playlist's brief, asked for on any device
 *                                 and written by Claude on the Mac. Newest wins
 *   ytsum    YouTube video id     SummaryValue (videoSummary.ts): a video's summary from its transcript,
 *                                 asked for on any device, written by Claude Code on the Mac or
 *                                 Claude cloud. Newest wins
 *
 * New kinds (Read later links, …) can be added later: devices keep records of kinds they
 * don't know and the server never looks inside.
 *
 * The device remembers the last value it exchanged for every record (db.syncKnown). A sync
 * sends whatever differs locally, then applies what other devices changed.
 */
import type { DeviceStamp } from './device'
import { offlineNow } from './settings'
import { apiHeaders, HttpError } from './api'
import { b64encode, decodeKey, decryptString, encryptString, type SecretKeys } from './crypto'
import { applyDropboxLink, dropboxLink, DROPBOX_TS_KEY, type DropboxLink } from './dropbox'
import { eventFromValue, historyValue } from './history'
import { applyRecent, recentValue } from './recent'
import { briefFromValue, BRIEFS_KEY, loadBriefs, type StoredBrief } from './briefs'
import { loadSummaries, summaryFromValue, YTSUMS_KEY, type StoredSummary } from './videoSummary'
import { fillCoverData, isStatus } from './shelfMarks'
import { applyRemoteShelf, recordValue } from './libraryCatalog'
import { applyRemoteDetails, applyRemoteGroup, detailsValue, groupTabOf, isGroupRow } from './bookMeta'
import { deviceId } from './device'
import { DELETED_PLAYLISTS_KEY, PLAYLISTS_KEY, PLAYLIST_ORDER_KEY, STARTER_IDS, loadPlaylists, type Playlist, type PlaylistOrder } from './playlists'
import {
  db,
  EMPTY_FOLDERS_KEY,
  FEED_ORDER_KEY,
  FOLDER_ORDER_KEY,
  getKv,
  newFeed,
  setKv,
  type Feed,
  type Highlight,
  type HighlightColor,
  type Item,
  type SyncKnown,
} from './db'

export interface SyncState {
  /** 64 hex characters; together with the key it names the sync account. */
  syncCode: string
  /** "aesKey:hmacKey", same as Feeder's old sync chain. */
  secretKey: string
  /** Server cursor: changes up to here have been applied. */
  cursor: number
  /** Moved over from Feeder's old sync chain. */
  fromChain?: boolean
  lastSyncAt?: number
  lastError?: string | null
}

export type Kind = 'feed' | 'read' | 'saved' | 'hidden' | 'layout' | 'video' | 'playlist' | 'plorder' | 'highlight' | 'bookpos' | 'audiopos' | 'shelfstatus' | 'bookcover' | 'bookmeta' | 'booksgroup' | 'shelf' | 'dropbox' | 'history' | 'recent' | 'abtx' | 'abtxon' | 'brief' | 'ytsum'

/** The plaintext inside a record. */
export interface Payload {
  k: string
  key: string
  v: unknown
  /** Saved records carry a small copy of the article for devices that never fetched it. */
  a?: SavedArticle
}

export interface SavedArticle {
  title: string
  link: string | null
  sortTime: number
  author?: string | null
  imageUrl?: string | null
  snippet?: string
}

export interface FeedValue {
  title: string
  customTitle: string
  tag: string
  imageUrl: string | null
  fullTextByDefault: boolean
  openArticlesWith: string
  alternateId: boolean
  fetchOgImages: boolean
  blockRules: string
  allowRules: string
  /** Only sent when true */
  music?: boolean
}

export interface BookPosValue {
  /** EPUB CFI of the page start */
  cfi: string
  /** 0–1 through the book */
  f: number
  /** Page and pages, when known (library.ts pageNumbers) */
  p?: number
  n?: number
  /** Device that saved it (device.ts), left out by older versions */
  dv?: string
  dn?: string
}

export interface AudioPosValue {
  /** File index in play order */
  i: number
  /** That file's Dropbox content hash */
  h: string
  /** Milliseconds into that file */
  ms: number
  /** 0–1 through the book, 0 when the length isn't known */
  f: number
  /** Device that saved it (device.ts) */
  dv?: string
  dn?: string
}

export const DROPBOX_RECORD_KEY = 'main'

export interface VideoValue {
  /** Seconds watched */
  t: number
  /** Video length in seconds, 0 when not known */
  d: number
  /** Device that saved it (device.ts), left out by older versions */
  dv?: string
  dn?: string
}

/**
 * A playlist as synced. The Android app writes the same fields in the same order: articles by
 * "feedUrl \n guid", feeds by URL, and colours as "#rrggbb".
 */
export interface PlaylistValue {
  name: string
  icon: string
  color: string
  smart: boolean
  rules: {
    folders: string[]
    feeds: string[]
    kinds: string[]
    statuses: string[]
    savedOnly: boolean
    downloadedOnly: boolean
    withinDays: number | null
    minMinutes: number | null
    maxMinutes: number | null
  }
  items: string[]
  sort: string
  createdAt: number
}

/** Items of a manual playlist that fit in one record (the server takes up to 64 KB). */
export const MAX_SYNCED_PLAYLIST_ITEMS = 300

export function playlistValue(p: Playlist): PlaylistValue {
  const r = p.rules
  return {
    name: p.name,
    icon: p.icon,
    color: p.color.toLowerCase(),
    smart: p.smart,
    rules: {
      folders: [...r.folders],
      feeds: [...r.feeds],
      kinds: [...r.kinds],
      statuses: [...r.statuses],
      savedOnly: !!r.savedOnly,
      downloadedOnly: !!r.downloadedOnly,
      withinDays: r.withinDays ?? null,
      minMinutes: r.minMinutes ?? null,
      maxMinutes: r.maxMinutes ?? null,
    },
    items: p.smart ? [] : p.itemIds.slice(0, MAX_SYNCED_PLAYLIST_ITEMS),
    sort: p.sort,
    createdAt: p.createdAt || 0,
  }
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
const numOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** A playlist from a synced value; fields an older or newer device left out get defaults. */
export function playlistFromValue(id: string, v: Partial<PlaylistValue>, ts: number): Playlist {
  const r = (v.rules ?? {}) as Partial<PlaylistValue['rules']>
  const sorts = ['newest', 'oldest', 'shortest', 'longest']
  return {
    id,
    name: typeof v.name === 'string' ? v.name : 'Playlist',
    icon: typeof v.icon === 'string' ? v.icon : '★',
    color: typeof v.color === 'string' ? v.color.toLowerCase() : '#1d4ed8',
    smart: v.smart === true,
    rules: {
      folders: strings(r.folders),
      feeds: strings(r.feeds),
      kinds: strings(r.kinds).filter((k) => k === 'podcast' || k === 'youtube' || k === 'article') as Playlist['rules']['kinds'],
      statuses: strings(r.statuses).filter((k) => k === 'unread' || k === 'inprogress' || k === 'read') as Playlist['rules']['statuses'],
      savedOnly: r.savedOnly === true,
      downloadedOnly: r.downloadedOnly === true,
      withinDays: numOrNull(r.withinDays),
      minMinutes: numOrNull(r.minMinutes),
      maxMinutes: numOrNull(r.maxMinutes),
    },
    itemIds: strings(v.items),
    sort: (sorts.includes(v.sort as string) ? v.sort : 'newest') as Playlist['sort'],
    createdAt: typeof v.createdAt === 'number' ? v.createdAt : 0,
    modifiedAt: ts,
  }
}

/**
 * Starter playlists made before they had fixed ids get them, unless already synced under their
 * old id, so two devices end up with one "Morning drive" between them.
 */
export function adoptStarterIds(list: Playlist[], synced: Set<string>): Playlist[] {
  const taken = new Set(list.map((p) => p.id))
  return list.map((p) => {
    const fixed = STARTER_IDS[p.name]
    if (!fixed || !p.smart || p.id === fixed || synced.has(p.id) || taken.has(fixed)) return p
    taken.add(fixed)
    return { ...p, id: fixed }
  })
}

/**
 * A highlight as synced; the Android app writes the same fields in the same order. `item` is the
 * article's "feedUrl \n guid"; title, link, feed and image are copied so the Highlights page works
 * on devices that never fetched the article. `start` counts characters of that device's article
 * text, so devices find the text again by `text` and `prefix` when it doesn't match.
 */
export interface HighlightValue {
  item: string
  title: string
  link: string | null
  feed: string
  image: string | null
  text: string
  start: number
  prefix: string
  color: HighlightColor
  note: string
  createdAt: number
  /** Ebook highlights only: where the text is, as an EPUB CFI. */
  cfi?: string
  /** Margin sketches only: the drawing (JSON, see lib/sketch.ts). Older devices drop it and show a highlight. */
  sketch?: string
  /** Old handwriting on the page, kept so nothing is lost: shown as a margin sketch (lib/sketch.ts inkAsSketch). */
  ink?: string
}

const HIGHLIGHT_COLOR_IDS: HighlightColor[] = ['yellow', 'green', 'blue', 'pink']

export function highlightValue(h: Highlight): HighlightValue {
  return {
    item: h.itemId,
    title: h.itemTitle,
    link: h.itemLink,
    feed: h.feedTitle,
    image: h.imageUrl,
    text: h.text,
    start: h.start,
    prefix: h.prefix,
    color: h.color,
    note: h.note,
    createdAt: h.createdAt,
    ...(h.cfi ? { cfi: h.cfi } : {}),
    ...(h.sketch ? { sketch: h.sketch } : {}),
    ...(h.ink ? { ink: h.ink } : {}),
  }
}

/** A highlight from a synced value; fields an older or newer device left out get defaults. */
export function highlightFromValue(id: string, v: Partial<HighlightValue>, ts: number): Highlight {
  const str = (x: unknown) => (typeof x === 'string' ? x : '')
  return {
    id,
    itemId: str(v.item),
    itemTitle: str(v.title),
    itemLink: typeof v.link === 'string' ? v.link : null,
    feedTitle: str(v.feed),
    imageUrl: typeof v.image === 'string' ? v.image : null,
    text: str(v.text),
    start: typeof v.start === 'number' && Number.isFinite(v.start) ? v.start : 0,
    prefix: str(v.prefix),
    color: HIGHLIGHT_COLOR_IDS.includes(v.color as HighlightColor) ? (v.color as HighlightColor) : 'yellow',
    note: str(v.note),
    createdAt: typeof v.createdAt === 'number' ? v.createdAt : ts,
    modifiedAt: ts,
    ...(typeof v.cfi === 'string' && v.cfi ? { cfi: v.cfi } : {}),
    ...(typeof v.sketch === 'string' && v.sketch ? { sketch: v.sketch } : {}),
    ...(typeof v.ink === 'string' && v.ink ? { ink: v.ink } : {}),
  }
}

export interface LayoutValue {
  feedOrder: string[]
  folderOrder: string[]
  emptyFolders: string[]
}

const STATE_KEY = 'sync2'
/** Where the old chain's state goes once moved over, so it is never used again. */
const OLD_CHAIN_KEY = 'sync'
const OLD_CHAIN_DONE_KEY = 'syncChainMovedToV2'
export const LAYOUT_KEY = 'main'
export const PLAYLIST_ORDER_SYNC_KEY = 'main'

export const knownKey = (kind: string, key: string) => `${kind}\n${key}`

export async function getSyncState(): Promise<SyncState | null> {
  return getKv<SyncState | null>(STATE_KEY, null)
}
const saveState = (s: SyncState | null) => setKv(STATE_KEY, s)

// ---------------------------------------------------------------------------------------------
// Keys. The Android app derives the same values (sync2/Sync2Keys.kt).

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

// ---------------------------------------------------------------------------------------------
// Values

export function feedValue(f: Feed): FeedValue {
  return {
    title: f.title,
    customTitle: f.customTitle,
    tag: f.tag,
    imageUrl: f.imageUrl,
    fullTextByDefault: f.fullTextByDefault,
    openArticlesWith: f.openArticlesWith,
    alternateId: f.alternateId,
    fetchOgImages: f.fetchOgImages,
    blockRules: f.blockRules,
    allowRules: f.allowRules,
    ...(f.youtubeMusic ? { music: true } : {}),
  }
}

function applyFeedValue(v: Partial<FeedValue>, base: Feed, ts: number): Feed {
  return {
    ...base,
    title: v.title ?? base.title ?? '',
    customTitle: v.customTitle ?? '',
    tag: v.tag ?? '',
    imageUrl: v.imageUrl ?? null,
    fullTextByDefault: v.fullTextByDefault ?? base.fullTextByDefault,
    openArticlesWith: v.openArticlesWith ?? '',
    alternateId: v.alternateId ?? false,
    fetchOgImages: v.fetchOgImages ?? false,
    blockRules: v.blockRules ?? '',
    allowRules: v.allowRules ?? '',
    youtubeMusic: v.music ?? false,
    whenModified: ts,
  }
}

async function layoutValue(): Promise<LayoutValue> {
  return {
    feedOrder: await getKv<string[]>(FEED_ORDER_KEY, []),
    folderOrder: await getKv<string[]>(FOLDER_ORDER_KEY, []),
    emptyFolders: await getKv<string[]>(EMPTY_FOLDERS_KEY, []),
  }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** A book position's page fields, only when both are there. */
function pagesOf(p: { p?: unknown; n?: unknown }): { p?: number; n?: number } {
  return typeof p.p === 'number' && typeof p.n === 'number' && p.n > 0 ? { p: p.p, n: p.n } : {}
}

/** The device fields of a position, only when both are there (older versions send neither). */
function stampOf(p: { dv?: unknown; dn?: unknown }): DeviceStamp {
  return typeof p.dv === 'string' && p.dv && typeof p.dn === 'string' && p.dn ? { dv: p.dv, dn: p.dn } : {}
}
const isDeleted = (v: unknown) => !!v && typeof v === 'object' && (v as { deleted?: boolean }).deleted === true
/** Known value of a record seen but never exchanged (moving over from the old chain, Force sync). */
const isPlaceholder = (v: unknown) => !!v && typeof v === 'object' && (v as { known?: boolean }).known === true

/**
 * The time sent for a feed or Saved mark this device has never exchanged: joining with feeds
 * already here (an OPML import, a restored copy), or Force sync. It is older than anything another
 * device synced, so their value wins and this one only fills in what the server lacks. The Android
 * app sends the same.
 */
export const FIRST_CONTACT_TS = 1

// ---------------------------------------------------------------------------------------------
// Local changes

interface Pending extends Payload {
  ts: number
  /** Item rows to mark as sent afterwards, with the values that were sent. */
  item?: { id: string; read: number; saved: number }
}

/** History events are only sent once, and never remembered in syncKnown. */
const isHistory = (p: { k: string }) => p.k === 'history'
/** History entries keep their own synced flag too (db.recent.synced). */
const isRecent = (p: { k: string }) => p.k === 'recent'
/**
 * Audiobook transcript pieces (key "<book id>:<start ms>", { e, c: [[start, end, text]…] } in book
 * ms): never change, keep their own synced flag (audiobooks/transcripts.ts), not in syncKnown.
 */
const isAbtx = (p: { k: string }) => p.k === 'abtx'
const isAbtxOn = (p: { k: string }) => p.k === 'abtxon'
const abtx = () => import('./audiobooks/transcripts')

/** Everything that differs from what was last exchanged. */
export async function collectChanges(now = Date.now()): Promise<Pending[]> {
  const out: Pending[] = []

  // Feeds: edits, new feeds, and unsubscribes (known but gone here)
  const feeds = await db.feeds.toArray()
  const knownFeeds = new Map((await db.syncKnown.where('k').startsWith('feed\n').toArray()).map((r) => [r.k.slice(5), r]))
  for (const f of feeds) {
    const v = feedValue(f)
    const kn = knownFeeds.get(f.url)
    if (!kn || !same(kn.v, v)) {
      const ts = !kn || isPlaceholder(kn.v) ? FIRST_CONTACT_TS : Math.max(f.whenModified || now, kn.ts + 1)
      out.push({ k: 'feed', key: f.url, v, ts })
    }
  }
  const local = new Set(feeds.map((f) => f.url))
  for (const [url, kn] of knownFeeds) {
    if (!local.has(url) && !isDeleted(kn.v)) {
      out.push({ k: 'feed', key: url, v: { deleted: true }, ts: isPlaceholder(kn.v) ? Math.max(kn.ts, 1) : Math.max(now, kn.ts + 1) })
    }
  }

  // Articles touched here since the last sync
  const dirty = await db.items.where('readSynced').equals(0).toArray()
  const knownItems = new Map<string, SyncKnown>()
  const keys = dirty.flatMap((i) => [knownKey('read', i.id), knownKey('saved', i.id)])
  for (const r of await db.syncKnown.bulkGet(keys)) if (r) knownItems.set(r.k, r)
  for (const i of dirty) {
    const before = out.length
    const item = { id: i.id, read: i.read, saved: i.saved }
    const kr = knownItems.get(knownKey('read', i.id))
    if (!!i.read !== (kr?.v === true)) {
      out.push({ k: 'read', key: i.id, v: !!i.read, ts: Math.max(i.read ? (i.readTime ?? now) : now, (kr?.ts ?? 0) + 1), item })
    }
    const ks = knownItems.get(knownKey('saved', i.id))
    if (!!i.saved !== (ks?.v === true)) {
      const ts = ks ? Math.max(now, ks.ts + 1) : FIRST_CONTACT_TS
      out.push({ k: 'saved', key: i.id, v: !!i.saved, a: i.saved ? savedArticle(i) : undefined, ts, item })
    }
    if (out.length === before) out.push({ k: '', key: i.id, v: null, ts: 0, item }) // just mark as sent
  }

  // Deleted articles, and deletions undone here
  const hidden = await db.hidden.toArray()
  const knownHidden = await db.syncKnown.bulkGet(hidden.map((h) => knownKey('hidden', h.id)))
  hidden.forEach((h, n) => {
    const kn = knownHidden[n]
    if (kn?.v !== true) out.push({ k: 'hidden', key: h.id, v: true, ts: Math.max(h.ts, (kn?.ts ?? 0) + 1) })
  })
  const hiddenHere = new Set(hidden.map((h) => h.id))
  for (const kn of await db.syncKnown.where('k').startsWith('hidden\n').toArray()) {
    const id = kn.k.slice('hidden\n'.length)
    if (kn.v === true && !hiddenHere.has(id)) out.push({ k: 'hidden', key: id, v: false, ts: Math.max(now, kn.ts + 1) })
  }

  // Feed and folder order
  const layout = await layoutValue()
  const kl = await db.syncKnown.get(knownKey('layout', LAYOUT_KEY))
  const emptyLayout = !layout.feedOrder.length && !layout.folderOrder.length && !layout.emptyFolders.length
  if (kl ? !same(kl.v, layout) : !emptyLayout) {
    out.push({ k: 'layout', key: LAYOUT_KEY, v: layout, ts: Math.max(now, (kl?.ts ?? 0) + 1) })
  }

  // Playlists: new, edited (newest edit wins) and deleted ones
  const knownLists = new Map((await db.syncKnown.where('k').startsWith('playlist\n').toArray()).map((r) => [r.k.slice('playlist\n'.length), r]))
  const deletedHere = await getKv<Record<string, number>>(DELETED_PLAYLISTS_KEY, {})
  const before = await loadPlaylists()
  let lists = adoptStarterIds(before, new Set(knownLists.keys()))
  // Synced playlists missing here that weren't deleted here come back from what was last
  // exchanged. Only a delete made in this browser goes out as a delete, so one device can't
  // wipe them everywhere.
  const back = [...knownLists]
    .filter(([id, kn]) => !(id in deletedHere) && !lists.some((p) => p.id === id) && !isDeleted(kn.v) && kn.v && typeof kn.v === 'object')
    .map(([id, kn]) => playlistFromValue(id, kn.v as Partial<PlaylistValue>, kn.ts))
  if (back.length) {
    console.warn('Putting back synced playlists missing here', back.map((p) => p.id))
    lists = [...lists, ...back]
  }
  if (back.length || lists.some((p, n) => p.id !== before[n].id)) await setKv(PLAYLISTS_KEY, lists)
  for (const pl of lists) {
    const v = playlistValue(pl)
    const kn = knownLists.get(pl.id)
    if (!kn || !same(kn.v, v)) out.push({ k: 'playlist', key: pl.id, v, ts: Math.max(pl.modifiedAt || pl.createdAt || 1, (kn?.ts ?? 0) + 1) })
  }
  const localLists = new Set(lists.map((p) => p.id))
  const done: string[] = []
  for (const [id, deletedAt] of Object.entries(deletedHere)) {
    const kn = knownLists.get(id)
    // Back here, never synced, or the delete already went out
    if (localLists.has(id) || !kn || isDeleted(kn.v)) done.push(id)
    else out.push({ k: 'playlist', key: id, v: { deleted: true }, ts: Math.max(deletedAt, kn.ts + 1) })
  }
  if (done.length) {
    await db.transaction('rw', db.kv, async () => {
      const cur = await getKv<Record<string, number>>(DELETED_PLAYLISTS_KEY, {})
      await setKv(DELETED_PLAYLISTS_KEY, Object.fromEntries(Object.entries(cur).filter(([id]) => !done.includes(id))))
    })
  }

  // The order playlists were dragged into (newest wins)
  const order = await getKv<PlaylistOrder>(PLAYLIST_ORDER_KEY, { ids: [], ts: 0 })
  const ko = await db.syncKnown.get(knownKey('plorder', PLAYLIST_ORDER_SYNC_KEY))
  const orderValue = { ids: order.ids ?? [] }
  if (order.ts > 0 && (!ko || !same(ko.v, orderValue))) {
    out.push({ k: 'plorder', key: PLAYLIST_ORDER_SYNC_KEY, v: orderValue, ts: Math.max(order.ts, (ko?.ts ?? 0) + 1) })
  }

  // Highlights: new, recolored or noted (newest edit wins) and deleted ones
  const knownHl = new Map((await db.syncKnown.where('k').startsWith('highlight\n').toArray()).map((r) => [r.k.slice('highlight\n'.length), r]))
  const highlights = await db.highlights.toArray()
  for (const h of highlights) {
    const v = highlightValue(h)
    const kn = knownHl.get(h.id)
    if (!kn || !same(kn.v, v)) out.push({ k: 'highlight', key: h.id, v, ts: Math.max(h.modifiedAt || h.createdAt || 1, (kn?.ts ?? 0) + 1) })
  }
  const localHl = new Set(highlights.map((h) => h.id))
  for (const [id, kn] of knownHl) {
    if (!localHl.has(id) && !isDeleted(kn.v)) out.push({ k: 'highlight', key: id, v: { deleted: true }, ts: Math.max(now, kn.ts + 1) })
  }

  // Video and episode positions saved here since they were last exchanged
  const videos = await db.videoPos.toArray()
  const knownVideos = await db.syncKnown.bulkGet(videos.map((v) => knownKey('video', v.id)))
  videos.forEach((v, n) => {
    const kn = knownVideos[n]
    const value: VideoValue = { t: v.t, d: v.d, ...stampOf(v) }
    if (!kn || (v.ts > kn.ts && !same(kn.v, value))) out.push({ k: 'video', key: v.id, v: value, ts: Math.max(v.ts, (kn?.ts ?? 0) + 1) })
  })

  // Ebook positions saved here since they were last exchanged
  const positions = await db.bookPos.toArray()
  const knownPos = await db.syncKnown.bulkGet(positions.map((p) => knownKey('bookpos', p.id)))
  positions.forEach((p, n) => {
    const kn = knownPos[n]
    const value: BookPosValue = { cfi: p.cfi, f: p.f, ...pagesOf(p), ...stampOf(p) }
    if (!kn || (p.ts > kn.ts && !same(kn.v, value))) out.push({ k: 'bookpos', key: p.id, v: value, ts: Math.max(p.ts, (kn?.ts ?? 0) + 1) })
  })

  // Audiobook positions saved here since they were last exchanged
  const audio = await db.audioPos.toArray()
  const knownAudio = await db.syncKnown.bulkGet(audio.map((p) => knownKey('audiopos', p.id)))
  audio.forEach((p, n) => {
    const kn = knownAudio[n]
    const value: AudioPosValue = { i: p.i, h: p.h, ms: p.ms, f: p.f, ...stampOf(p) }
    if (!kn || (p.ts > kn.ts && !same(kn.v, value))) out.push({ k: 'audiopos', key: p.id, v: value, ts: Math.max(p.ts, (kn?.ts ?? 0) + 1) })
  })

  // Books statuses and covers picked here since they were last exchanged
  const statuses = await db.shelfStatus.toArray()
  const knownStatus = await db.syncKnown.bulkGet(statuses.map((m) => knownKey('shelfstatus', m.key)))
  statuses.forEach((m, n) => {
    const kn = knownStatus[n]
    const value = { s: m.s }
    if (!kn || (m.ts > kn.ts && !same(kn.v, value))) out.push({ k: 'shelfstatus', key: m.key, v: value, ts: Math.max(m.ts, (kn?.ts ?? 0) + 1) })
  })
  const covers = await db.bookCovers.toArray()
  const knownCovers = await db.syncKnown.bulkGet(covers.map((m) => knownKey('bookcover', m.key)))
  covers.forEach((m, n) => {
    const kn = knownCovers[n]
    const value = { url: m.url }
    if (!kn || (m.ts > kn.ts && !same(kn.v, value))) out.push({ k: 'bookcover', key: m.key, v: value, ts: Math.max(m.ts, (kn?.ts ?? 0) + 1) })
  })

  // Book details and group-bys set here since they were last exchanged
  const metas = await db.bookMeta.toArray()
  const knownMeta = await db.syncKnown.bulkGet(metas.map((m) => (isGroupRow(m) ? knownKey('booksgroup', groupTabOf(m)) : knownKey('bookmeta', m.key))))
  metas.forEach((m, n) => {
    const kn = knownMeta[n]
    const group = isGroupRow(m)
    const value = group ? { g: m.gb } : detailsValue(m)
    if (!kn || (m.ts > kn.ts && !same(kn.v, value))) out.push(group ? { k: 'booksgroup', key: groupTabOf(m), v: value, ts: Math.max(m.ts, (kn?.ts ?? 0) + 1) } : { k: 'bookmeta', key: m.key, v: value, ts: Math.max(m.ts, (kn?.ts ?? 0) + 1) })
  })

  // What is on this device's Books shelves, changed since it was last exchanged
  const me = deviceId()
  const mine = await db.catalog.filter((r) => r.dv === me).toArray()
  const knownShelf = await db.syncKnown.bulkGet(mine.map((r) => knownKey('shelf', r.key)))
  mine.forEach((r, n) => {
    const kn = knownShelf[n]
    const value = recordValue(r)
    if (!kn || (r.ts > kn.ts && !same(kn.v, value))) out.push({ k: 'shelf', key: r.key, v: value, ts: Math.max(r.ts, (kn?.ts ?? 0) + 1) })
  })

  // The Dropbox sign-in, so other devices use the same Dropbox without signing in
  const link = await dropboxLink()
  const kd = await db.syncKnown.get(knownKey('dropbox', DROPBOX_RECORD_KEY))
  const dropboxValue = link ?? { deleted: true }
  if (kd ? !same(kd.v, dropboxValue) : !!link) {
    const changedAt = await getKv<number>(DROPBOX_TS_KEY, 0)
    out.push({ k: 'dropbox', key: DROPBOX_RECORD_KEY, v: dropboxValue, ts: Math.max(changedAt || now, (kd?.ts ?? 0) + 1) })
  }

  // History events noted here and not sent yet
  for (const e of await db.history.where('synced').equals(0).toArray()) {
    out.push({ k: 'history', key: e.id, v: historyValue(e), ts: Math.max(1, e.at) })
  }

  // History entries changed here and not sent yet
  for (const e of await db.recent.where('synced').equals(0).toArray()) {
    out.push({ k: 'recent', key: e.key, v: recentValue(e), ts: Math.max(1, e.ts) })
  }

  // Playlist briefs asked for or written here since they were last exchanged
  const briefs = Object.entries(await loadBriefs())
  const knownBriefs = await db.syncKnown.bulkGet(briefs.map(([id]) => knownKey('brief', id)))
  briefs.forEach(([id, b], n) => {
    const kn = knownBriefs[n]
    if (!kn || (b.ts > kn.ts && !same(kn.v, b.v))) out.push({ k: 'brief', key: id, v: b.v, ts: Math.max(b.ts, (kn?.ts ?? 0) + 1) })
  })

  // Video summaries asked for or written here since they were last exchanged
  const sums = Object.entries(await loadSummaries())
  const knownSums = await db.syncKnown.bulkGet(sums.map(([id]) => knownKey('ytsum', id)))
  sums.forEach(([id, b], n) => {
    const kn = knownSums[n]
    if (!kn || (b.ts > kn.ts && !same(kn.v, b.v))) out.push({ k: 'ytsum', key: id, v: b.v, ts: Math.max(b.ts, (kn?.ts ?? 0) + 1) })
  })

  // Audiobook transcript pieces made here and not sent yet
  for (const p of await (await abtx()).unsyncedPieces()) out.push({ k: 'abtx', key: p.key, v: p.v, ts: now })
  // "Transcribe this book" turned on or off here and not sent yet
  for (const w of await (await abtx()).unsyncedWanted()) out.push({ k: 'abtxon', key: w.key, v: w.v, ts: w.ts })
  return out
}

function savedArticle(i: Item): SavedArticle {
  return { title: i.title, link: i.link, sortTime: i.sortTime, author: i.author, imageUrl: i.imageUrl, snippet: i.snippet.slice(0, 300) }
}

// ---------------------------------------------------------------------------------------------
// Remote changes

export interface ApplyResult {
  addedFeeds: string[]
  applied: number
}

/** Applies one record from another device, unless what this device knows is newer. */
export async function applyRemote(p: Payload, ts: number, result: ApplyResult): Promise<void> {
  if (isHistory(p)) {
    const e = eventFromValue(p.key, p.v, ts)
    if (e && !(await db.history.get(e.id))) {
      await db.history.put(e)
      result.applied++
    }
    return
  }
  if (isRecent(p)) {
    if (await applyRecent(p.key, p.v, ts)) result.applied++
    return
  }
  if (isAbtx(p)) {
    if (await (await abtx()).applyRemotePiece(p.key, p.v)) result.applied++
    return
  }
  if (isAbtxOn(p)) {
    if (await (await abtx()).applyRemoteWanted(p.key, p.v, ts)) result.applied++
    return
  }
  const k = knownKey(p.k, p.key)
  let dropbox: { link: DropboxLink | null } | null = null
  let coverToFetch: { key: string; url: string } | null = null
  await db.transaction('rw', [db.feeds, db.items, db.syncKnown, db.hidden, db.kv, db.videoPos, db.highlights, db.bookPos, db.audioPos, db.shelfStatus, db.bookCovers, db.bookMeta, db.catalog], async () => {
    const kn = await db.syncKnown.get(k)
    if (kn && kn.ts > ts) return
    if (kn && kn.ts === ts && same(kn.v, p.v)) return
    await db.syncKnown.put({ k, v: p.v, ts, ...(p.a ? { a: p.a } : {}) })
    result.applied++
    switch (p.k) {
      case 'feed': {
        const local = await db.feeds.get(p.key)
        if (isDeleted(p.v)) {
          if (local) {
            await db.feeds.delete(p.key)
            await db.items.where('feedUrl').equals(p.key).delete()
          }
        } else if (p.v && typeof p.v === 'object') {
          if (!local) result.addedFeeds.push(p.key)
          const feed = applyFeedValue(p.v as Partial<FeedValue>, local ?? newFeed(p.key), ts)
          await db.feeds.put(feed)
          // Remember it as stored here, so fields an older device left out don't look like edits
          await db.syncKnown.put({ k, v: feedValue(feed), ts })
        }
        break
      }
      case 'read': {
        const item = await db.items.get(p.key)
        if (item && !!item.read !== (p.v === true)) {
          await db.items.update(p.key, { read: p.v === true ? 1 : 0, readTime: p.v === true ? ts : null })
        }
        break
      }
      case 'saved': {
        const item = await db.items.get(p.key)
        if (item) {
          if (!!item.saved !== (p.v === true)) await db.items.update(p.key, { saved: p.v === true ? 1 : 0 })
        } else if (p.v === true && p.a && !(await db.hidden.get(p.key))) {
          await db.items.put(stubItem(p.key, p.a, ts, await db.syncKnown.get(knownKey('read', p.key))))
        }
        break
      }
      case 'hidden': {
        if (p.v === true) {
          await db.items.delete(p.key)
          await db.hidden.put({ id: p.key, ts })
        } else {
          await db.hidden.delete(p.key)
        }
        break
      }
      case 'layout': {
        const v = p.v as Partial<LayoutValue>
        await setKv(FEED_ORDER_KEY, Array.isArray(v?.feedOrder) ? v.feedOrder : [])
        await setKv(FOLDER_ORDER_KEY, Array.isArray(v?.folderOrder) ? v.folderOrder : [])
        await setKv(EMPTY_FOLDERS_KEY, Array.isArray(v?.emptyFolders) ? v.emptyFolders : [])
        break
      }
      case 'video': {
        const v = p.v as Partial<VideoValue> | null
        if (v && typeof v.t === 'number' && Number.isFinite(v.t)) {
          const local = await db.videoPos.get(p.key)
          if (!local || local.ts <= ts) {
            await db.videoPos.put({ id: p.key, t: v.t, d: typeof v.d === 'number' && Number.isFinite(v.d) ? v.d : 0, ts, ...stampOf(v) })
          }
        }
        break
      }
      case 'playlist': {
        const list = await loadPlaylists()
        if (isDeleted(p.v)) {
          if (list.some((x) => x.id === p.key)) await setKv(PLAYLISTS_KEY, list.filter((x) => x.id !== p.key))
        } else if (p.v && typeof p.v === 'object') {
          const pl = playlistFromValue(p.key, p.v as Partial<PlaylistValue>, ts)
          await setKv(PLAYLISTS_KEY, list.some((x) => x.id === p.key) ? list.map((x) => (x.id === p.key ? pl : x)) : [...list, pl])
          // Remember it as stored here, so fields another device wrote differently don't look like edits
          await db.syncKnown.put({ k, v: playlistValue(pl), ts })
        }
        break
      }
      case 'plorder': {
        const v = p.v as { ids?: unknown } | null
        const local = await getKv<PlaylistOrder>(PLAYLIST_ORDER_KEY, { ids: [], ts: 0 })
        if (p.key === PLAYLIST_ORDER_SYNC_KEY && (local.ts ?? 0) <= ts) await setKv(PLAYLIST_ORDER_KEY, { ids: strings(v?.ids), ts })
        break
      }
      case 'highlight': {
        if (isDeleted(p.v)) {
          await db.highlights.delete(p.key)
        } else if (p.v && typeof p.v === 'object') {
          const h = highlightFromValue(p.key, p.v as Partial<HighlightValue>, ts)
          if (h.itemId && h.text) {
            await db.highlights.put(h)
            await db.syncKnown.put({ k, v: highlightValue(h), ts })
          }
        }
        break
      }
      case 'bookpos': {
        const v = p.v as Partial<BookPosValue> | null
        if (v && typeof v.cfi === 'string' && v.cfi) {
          const local = await db.bookPos.get(p.key)
          if (!local || local.ts <= ts) {
            await db.bookPos.put({ id: p.key, cfi: v.cfi, f: typeof v.f === 'number' && Number.isFinite(v.f) ? v.f : 0, ts, ...pagesOf(v), ...stampOf(v) })
          }
        }
        break
      }
      case 'shelfstatus': {
        const s = (p.v as { s?: unknown } | null)?.s
        const old = await db.shelfStatus.get(p.key)
        if (isStatus(s) && (!old || old.ts < ts)) await db.shelfStatus.put({ key: p.key, s, ts })
        break
      }
      case 'bookmeta': {
        await applyRemoteDetails(p.key, p.v, ts)
        break
      }
      case 'booksgroup': {
        await applyRemoteGroup(p.key, p.v, ts)
        break
      }
      case 'shelf': {
        await applyRemoteShelf(p.key, p.v, ts)
        break
      }
      case 'bookcover': {
        const url = (p.v as { url?: unknown } | null)?.url
        const old = await db.bookCovers.get(p.key)
        if (typeof url === 'string' && /^https?:/.test(url) && (!old || old.ts < ts)) {
          const keep = old?.url === url ? old.data : null
          await db.bookCovers.put({ key: p.key, url, ts, data: keep })
          if (!keep) coverToFetch = { key: p.key, url }
        }
        break
      }
      case 'audiopos': {
        const v = p.v as Partial<AudioPosValue> | null
        if (v && typeof v.ms === 'number' && Number.isFinite(v.ms)) {
          const local = await db.audioPos.get(p.key)
          if (!local || local.ts <= ts) {
            await db.audioPos.put({
              id: p.key,
              i: typeof v.i === 'number' && v.i >= 0 ? Math.floor(v.i) : 0,
              h: typeof v.h === 'string' ? v.h : '',
              ms: Math.max(0, v.ms),
              f: typeof v.f === 'number' && Number.isFinite(v.f) ? Math.max(0, Math.min(1, v.f)) : 0,
              ts,
              ...stampOf(v),
            })
          }
        }
        break
      }
      case 'dropbox': {
        if (p.key !== DROPBOX_RECORD_KEY) break
        const v = p.v as Partial<DropboxLink> | null
        if (isDeleted(v) || !v) dropbox = { link: null }
        else if (typeof v.refreshToken === 'string' && typeof v.appKey === 'string' && v.refreshToken && v.appKey) {
          dropbox = { link: { appKey: v.appKey, refreshToken: v.refreshToken, name: typeof v.name === 'string' ? v.name : '', email: typeof v.email === 'string' ? v.email : '' } }
        }
        if (dropbox) await setKv(DROPBOX_TS_KEY, ts)
        break
      }
      case 'brief': {
        const brief = briefFromValue(p.v)
        if (brief) {
          const all = await getKv<Record<string, StoredBrief>>(BRIEFS_KEY, {})
          if ((all[p.key]?.ts ?? 0) < ts) await setKv(BRIEFS_KEY, { ...all, [p.key]: { v: brief, ts } })
        }
        break
      }
      case 'ytsum': {
        const sum = summaryFromValue(p.v)
        if (sum) {
          const all = await getKv<Record<string, StoredSummary>>(YTSUMS_KEY, {})
          if ((all[p.key]?.ts ?? 0) < ts) await setKv(YTSUMS_KEY, { ...all, [p.key]: { v: sum, ts } })
        }
        break
      }
      // Unknown kinds are only remembered (a newer version of the app will use them)
    }
  })
  // Outside the transaction: it writes the kv table and tells the Ebooks and ZIM tabs
  const d = dropbox as { link: DropboxLink | null } | null
  if (d) await applyDropboxLink(d.link)
  // A cover picked on another device: fetched in the background, so sync doesn't wait for it
  const c = coverToFetch as { key: string; url: string } | null
  if (c) void fillCoverData(c.key, c.url).catch(() => undefined)
}

/** A saved article another device has but this one never fetched. */
function stubItem(id: string, a: SavedArticle, ts: number, read: SyncKnown | undefined): Item {
  const cut = id.indexOf('\n')
  return {
    id,
    feedUrl: id.slice(0, cut),
    guid: id.slice(cut + 1),
    title: a.title ?? '',
    link: a.link ?? null,
    contentHtml: '',
    snippet: a.snippet ?? '',
    imageUrl: a.imageUrl ?? null,
    author: a.author ?? null,
    sortTime: a.sortTime || ts,
    firstSeen: Date.now(),
    wordCount: 0,
    read: read?.v === true ? 1 : 0,
    readTime: read?.v === true ? read.ts : null,
    readSynced: 1,
    saved: 1,
  }
}

/** What a newly fetched article should start as, from records received before it existed here. */
export async function knownStateFor(ids: string[]): Promise<Map<string, { read?: boolean; readTs?: number; saved?: boolean; hidden?: boolean }>> {
  const keys = ids.flatMap((id) => [knownKey('read', id), knownKey('saved', id), knownKey('hidden', id)])
  const rows = await db.syncKnown.bulkGet(keys)
  const out = new Map<string, { read?: boolean; readTs?: number; saved?: boolean; hidden?: boolean }>()
  ids.forEach((id, n) => {
    const [r, s, h] = [rows[n * 3], rows[n * 3 + 1], rows[n * 3 + 2]]
    if (r || s || h) out.set(id, { read: r?.v === true, readTs: r?.ts, saved: s?.v === true, hidden: h?.v === true })
  })
  return out
}

// ---------------------------------------------------------------------------------------------
// Exchange

interface ExchangeResponse {
  cursor: number
  more: boolean
  changes: { id: string; ts: number; data: string }[]
}

async function post(body: unknown): Promise<ExchangeResponse> {
  const res = await fetch('/api/v2/sync', {
    method: 'POST',
    headers: apiHeaders({ 'content-type': 'application/json' }),
    body: JSON.stringify(body),
  })
  const text = await res.text()
  if (!res.ok) {
    let msg = text
    try {
      msg = (JSON.parse(text) as { error?: string }).error ?? text
    } catch {
      // keep text
    }
    throw new HttpError(res.status, msg)
  }
  return JSON.parse(text) as ExchangeResponse
}

export interface SyncResult extends ApplyResult {
  sent: number
}

class StateChanged extends Error {}

async function assertCurrent(state: SyncState) {
  const now = await getSyncState()
  if (now?.syncCode !== state.syncCode || now.secretKey !== state.secretKey) throw new StateChanged()
}

async function runSync(state: SyncState): Promise<SyncResult> {
  const keys = await deriveKeys(state.syncCode, state.secretKey)
  const pending = await collectChanges()
  const toSend = pending.filter((p) => p.k)
  const result: SyncResult = { addedFeeds: [], applied: 0, sent: toSend.length }

  const records = await Promise.all(
    toSend.map(async (p) => ({
      id: await recordId(keys, p.k, p.key),
      ts: p.ts,
      data: await encryptString(JSON.stringify({ k: p.k, key: p.key, v: p.v, ...(p.a ? { a: p.a } : {}) } satisfies Payload), keys.secret),
    })),
  )

  let cursor = state.cursor
  const BATCH = 400
  let i = 0
  do {
    const batch = records.slice(i, i + BATCH)
    let res = await post({ account: keys.account, auth: keys.auth, since: cursor, push: batch })
    await assertCurrent(state)
    // What was sent is now the known value; the server's answer below may still override it
    const sent = toSend.slice(i, i + BATCH)
    await db.syncKnown.bulkPut(
      sent.filter((p) => !isHistory(p) && !isRecent(p) && !isAbtx(p) && !isAbtxOn(p)).map((p) => ({ k: knownKey(p.k, p.key), v: p.v, ts: p.ts, ...(p.a ? { a: p.a } : {}) })),
    )
    const sentHistory = sent.filter(isHistory).map((p) => p.key)
    if (sentHistory.length) await db.history.bulkUpdate(sentHistory.map((key) => ({ key, changes: { synced: 1 } })))
    await markRecentSent(sent.filter(isRecent))
    const sentPieces = sent.filter(isAbtx).map((p) => p.key)
    if (sentPieces.length) await (await abtx()).markPiecesSent(sentPieces)
    const sentWanted = sent.filter(isAbtxOn)
    if (sentWanted.length) await (await abtx()).markWantedSent(sentWanted)
    for (;;) {
      for (const c of res.changes) {
        let payload: Payload
        try {
          payload = JSON.parse(await decryptString(c.data, keys.secret)) as Payload
          if (typeof payload.k !== 'string' || typeof payload.key !== 'string') throw new Error('Bad record')
        } catch (e) {
          console.warn('Skipping unreadable sync record', e)
          continue
        }
        await applyRemote(payload, c.ts, result)
      }
      cursor = res.cursor
      await saveState({ ...(await getSyncState())!, cursor })
      if (!res.more) break
      res = await post({ account: keys.account, auth: keys.auth, since: cursor, push: [] })
      await assertCurrent(state)
    }
    i += BATCH
  } while (i < records.length)

  // Articles whose state went out unchanged since: no longer dirty
  const sentItems = pending.filter((p) => p.item).map((p) => p.item!)
  await db.transaction('rw', db.items, async () => {
    const rows = await db.items.bulkGet(sentItems.map((s) => s.id))
    const done = rows.filter((r, n) => r && r.read === sentItems[n].read && r.saved === sentItems[n].saved).map((r) => r!.id)
    await db.items.bulkUpdate([...new Set(done)].map((key) => ({ key, changes: { readSynced: 1 } })))
  })
  return result
}

let running: Promise<SyncResult | null> | null = null

/** One full exchange. Safe to call often; concurrent calls share one run. */
export function syncNow(): Promise<SyncResult | null> {
  if (running) return running
  running = (async () => {
    // Offline mode or no connection: changes wait in the queue
    if (await offlineNow()) return null
    const state = await moveFromOldChain()
    if (!state) return null
    try {
      const r = await runSync(state)
      await assertCurrent(state)
      await saveState({ ...(await getSyncState())!, lastSyncAt: Date.now(), lastError: null })
      return r
    } catch (e) {
      if (e instanceof StateChanged) return null
      const fresh = await getSyncState()
      if (fresh?.syncCode === state.syncCode) await saveState({ ...fresh, lastError: e instanceof Error ? e.message : String(e) })
      throw e
    }
  })().finally(() => {
    running = null
  })
  return running
}

/** Starts over: forgets what was exchanged, sends everything this browser has and pulls everything. */
export async function forceSync(): Promise<SyncResult | null> {
  if (running) await running.catch(() => undefined)
  const state = await getSyncState()
  if (!state) return null
  await resetExchange(state)
  return syncNow()
}

/** Marks sent History entries as sent, unless they changed again meanwhile. */
async function markRecentSent(sent: Pending[]) {
  if (!sent.length) return
  await db.transaction('rw', db.recent, async () => {
    for (const p of sent) {
      const e = await db.recent.get(p.key)
      if (e && !e.synced && Math.max(1, e.ts) === p.ts) await db.recent.update(p.key, { synced: 1 })
    }
  })
}

async function resetExchange(state: SyncState) {
  await db.transaction('rw', [db.items, db.syncKnown, db.kv, db.history, db.recent], async () => {
    await db.history.toCollection().modify({ synced: 0 })
    await db.recent.toCollection().modify({ synced: 0 })
    // Keep remembered unsubscribes and deletions, so they are sent again rather than undone.
    // Unsubscribes keep the time they happened, so a feed subscribed to again elsewhere since stays.
    const keep = await db.syncKnown.filter((r) => (r.k.startsWith('feed\n') && isDeleted(r.v)) || r.k.startsWith('hidden\n')).toArray()
    await db.syncKnown.clear()
    await db.syncKnown.bulkPut(
      keep.map((r) => (r.k.startsWith('feed\n') ? { ...r, v: { known: true } } : { ...r, ts: 0, v: false })),
    )
    await db.items.toCollection().modify({ readSynced: 0 })
    await setKv(STATE_KEY, { ...state, cursor: 0 })
  })
  await (await abtx()).markAllPiecesUnsent()
}

// ---------------------------------------------------------------------------------------------
// Setting up

export function randomSyncCode(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('')
}

export function randomSecretKey(): string {
  return `${b64encode(crypto.getRandomValues(new Uint8Array(16)))}:${b64encode(crypto.getRandomValues(new Uint8Array(32)))}`
}

async function start(syncCode: string, secretKey: string, extra: Partial<SyncState> = {}): Promise<SyncState> {
  const keys = await decodeKey(secretKey) // validates
  const state: SyncState = { syncCode: syncCode.toLowerCase(), secretKey: keys.encoded, cursor: 0, ...extra }
  await db.transaction('rw', [db.items, db.syncKnown, db.kv, db.history, db.recent], async () => {
    await db.syncKnown.clear()
    await db.items.toCollection().modify({ readSynced: 0 })
    await db.history.toCollection().modify({ synced: 0 })
    await db.recent.toCollection().modify({ synced: 0 })
    await setKv(STATE_KEY, state)
  })
  await (await abtx()).markAllPiecesUnsent()
  return state
}

/** Joins the sync other devices use, from the "add device" link they show. */
export async function joinSync(syncCode: string, secretKey: string): Promise<SyncState> {
  if (running) await running.catch(() => undefined)
  return start(syncCode, secretKey)
}

/** Starts a new sync with this browser as the first device. */
export async function createSync(): Promise<SyncState> {
  if (running) await running.catch(() => undefined)
  return start(randomSyncCode(), randomSecretKey())
}

/** Stops syncing in this browser. Feeds and articles stay; other devices are not touched. */
export async function leaveSync(): Promise<void> {
  if (running) await running.catch(() => undefined)
  await db.transaction('rw', [db.items, db.syncKnown, db.kv, db.history, db.recent], async () => {
    await setKv(STATE_KEY, null)
    await db.syncKnown.clear()
    await db.items.toCollection().modify({ readSynced: 0 })
    await db.history.toCollection().modify({ synced: 0 })
    await db.recent.toCollection().modify({ synced: 0 })
  })
}

/** The link other devices open (or paste) to join. Same format as Feeder's old chain links. */
export function addDeviceLink(state: Pick<SyncState, 'syncCode' | 'secretKey'>): string {
  return `https://feederapp.nononsenseapps.com/sync/join?sync_code=${state.syncCode}&key=${encodeURIComponent(state.secretKey)}`
}

async function serverReady(): Promise<boolean> {
  try {
    const res = await fetch('/api/v2/status', { headers: apiHeaders() })
    return res.ok && ((await res.json()) as { store?: string }).store !== 'none'
  } catch {
    return false
  }
}

/**
 * Moving over from Feeder's old sync chain, once per browser, with nothing lost:
 *  1. one last pull from the old chain, so read marks and feed changes made elsewhere arrive
 *  2. the same sync code and key name the new sync account, so no device needs re-pairing
 *  3. feeds the chain knew but this browser removed become unsubscribes, and the chain's read
 *     marks for articles not fetched yet are kept
 *  4. the first sync then sends every feed, read mark and saved article this browser has
 */
export async function moveFromOldChain(): Promise<SyncState | null> {
  const current = await getSyncState()
  if (current) return current
  const old = await getKv<{ syncCode: string; secretKey: string } | null>(OLD_CHAIN_KEY, null)
  if (!old?.syncCode || !old.secretKey) return null

  const { syncNow: oldSync } = await import('./sync')
  // Until the server has its sync database, keep using the old chain
  if (!(await serverReady())) {
    await oldSync()
    return null
  }
  try {
    await Promise.race([oldSync(), new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 30_000))])
  } catch (e) {
    console.warn('Last pull from the old sync chain failed; moving over with what is here', e)
  }

  const state = await start(old.syncCode, old.secretKey, { fromChain: true })
  await db.transaction('rw', [db.syncKnown, db.remoteFeeds, db.remoteReadMarks, db.kv], async () => {
    const seen = await db.remoteFeeds.toArray()
    await db.syncKnown.bulkPut(seen.map((r) => ({ k: knownKey('feed', r.url), v: { known: true }, ts: 0 })))
    const marks = await db.remoteReadMarks.toArray()
    await db.syncKnown.bulkPut(marks.map((m) => ({ k: knownKey('read', m.key), v: true, ts: 0 })))
    await setKv(OLD_CHAIN_DONE_KEY, { ...old, at: Date.now() })
    await setKv(OLD_CHAIN_KEY, null)
  })
  return state
}
