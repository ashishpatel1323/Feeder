import Dexie, { type EntityTable } from 'dexie'

/** A subscription. The synced fields mirror EncryptedFeed in the Android app's sync/RestBodies.kt. */
export interface Feed {
  url: string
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
  /** Listed under Music subscriptions in the Android YouTube tab */
  youtubeMusic?: boolean
  /** Epoch millis; the newer side wins when syncing. */
  whenModified: number
  // Local only
  siteUrl?: string | null
  lastFetched?: number
  lastError?: string | null
}

export interface Item {
  /** feedUrl + "\n" + guid */
  id: string
  feedUrl: string
  guid: string
  title: string
  link: string | null
  contentHtml: string
  snippet: string
  imageUrl: string | null
  author: string | null
  /** Publication time, or first-seen time when the feed gives none (epoch millis). */
  sortTime: number
  firstSeen: number
  wordCount: number
  /** 0/1 so they can be indexed. */
  read: number
  readTime: number | null
  /** 1 once the read mark has been sent to (or came from) the sync chain. */
  readSynced: number
  saved: number
  enclosureUrl?: string | null
  /** Audio/video length in seconds from the feed (itunes:duration), when it gives one. */
  duration?: number | null
  fullHtml?: string | null
  fullWordCount?: number
  ogChecked?: number
  summary?: string | null
  /** Offline reading (offline.ts), local only: when the offline copy was saved. */
  offlineAt?: number
  /** Image URLs of this article saved in the offline image cache. */
  offlineImages?: string[]
  /** Size in bytes of the YouTube video saved for offline watching. */
  offlineVideo?: number
  /** When the video was saved (ms), for the Downloads order of new downloads. */
  offlineVideoAt?: number
  /** Subtitle languages saved with the video ([] = none available, unset = not tried). */
  offlineSubs?: string[]
}

/** A read mark received from the chain for an article this browser hasn't fetched yet. */
export interface RemoteReadMark {
  key: string
}

/** Feed URLs seen in the chain's feed list, to tell remote deletions from new local feeds. */
export interface RemoteFeed {
  url: string
}

/** A highlighted passage of an article, with an optional note. Synced as "highlight" records (sync2.ts). */
export interface Highlight {
  id: string
  itemId: string
  /** Copied from the article so the Highlights page still works after the article is cleaned up. */
  itemTitle: string
  itemLink: string | null
  feedTitle: string
  imageUrl: string | null
  /** The highlighted text, and where it starts in the article body's text. */
  text: string
  start: number
  /** A few characters before the text, to find it again if the article text shifted. */
  prefix: string
  color: HighlightColor
  note: string
  createdAt: number
  /** Last color or note change, which sync goes by (newest wins). Unset = createdAt. */
  modifiedAt?: number
  /** Ebook highlights (itemId "ebook:\n<book id>"): where the text is, as an EPUB CFI. */
  cfi?: string
  /** A margin sketch tied to the text instead of a colored highlight (JSON, see lib/sketch.ts). */
  sketch?: string
  /** Old handwriting on the page (no longer drawn on the text): shown as a margin sketch (lib/sketch.ts inkAsSketch). */
  ink?: string
}

export type HighlightColor = 'yellow' | 'green' | 'blue' | 'pink'

/** The last value exchanged for one sync record (sync2.ts): kind + "\n" + key. */
export interface SyncKnown {
  k: string
  v: unknown
  ts: number
  a?: unknown
}

/** An article deleted for good: never shown again, even when its feed still lists it. */
export interface HiddenItem {
  /** feedUrl + "\n" + guid */
  id: string
  ts: number
}

/** Where a YouTube video in an article was left (videopos.ts), synced as kind "video". */
export interface VideoPos {
  /** feedUrl + "\n" + guid */
  id: string
  /** Seconds watched */
  t: number
  /** Video length in seconds (0 when not known yet) */
  d: number
  /** When it was saved, or the synced record's time when it came from another device */
  ts: number
  /** Device that saved it (device.ts): id and name */
  dv?: string
  dn?: string
}

/** What YouTube says about one video (server/youtube.ts meta), cached for the YouTube tab. Local only. */
export interface YouTubeMeta {
  /** The video id */
  id: string
  /** Seconds, 0 = not known (or live) */
  duration: number
  views: number | null
  isLive: boolean
  isShort: boolean
  /** When it was looked up (ms) */
  at: number
}

/** An ebook in the Ebooks tab (ebooks/library.ts). */
export interface Book {
  /** Dropbox content hash of the file (dropbox.ts contentHash): the same on every device. */
  id: string
  title: string
  author: string
  /** File extension: epub, mobi, azw3, fb2, cbz… */
  ext: string
  size: number
  /** A small cover picture (data: URL), or null. */
  cover: string | null
  /** Where the file is in Dropbox, or null when it is only on this device. */
  dropboxPath: string | null
  /** Whether the file is on this device (in the browser's private storage). */
  local: boolean
  /** Whether title, author and cover were read from the file itself (not just its name). */
  described: boolean
  addedAt: number
  lastOpenedAt: number
}

/** A Books status picked by hand (shelfMarks.ts): key "ebook:<id>", "audiobook:<id>" or "zim:<id>". */
export interface ShelfStatusMark {
  key: string
  /** "new", "current" or "done" */
  s: string
  ts: number
}

/**
 * One book on one device's Books shelf (libraryCatalog.ts, synced as kind "shelf"): this device's
 * own (dv = this device) and what other devices said. [del] = 1 once it is off that shelf.
 */
export interface CatalogRow {
  key: string
  kind: 'ebook' | 'audiobook' | 'zim'
  id: string
  dv: string
  dn: string
  t: string
  a?: string
  n: number
  d: 0 | 1
  l: 0 | 1
  ts: number
  del?: 1
}

/** A cover picked from the Internet (shelfMarks.ts): [url] syncs, [data] is this device's small copy. */
/** Book details set by hand (bookMeta.ts), or a tab's group-by when [key] is "group:<tab>" */
export interface BookMetaRow {
  key: string
  t?: string
  a?: string
  g?: string
  se?: string
  sn?: string
  nr?: string
  src?: string
  /** group:<tab> rows: what the tab groups by */
  gb?: string
  ts: number
}

export interface BookCoverMark {
  key: string
  url: string
  ts: number
  data: string | null
}

/** Where an ebook was left (synced as kind "bookpos"). */
export interface BookPos {
  id: string
  /** EPUB CFI of the page start */
  cfi: string
  /** 0–1 through the book */
  f: number
  /** Page and pages (library.ts pageNumbers), when known */
  p?: number
  n?: number
  ts: number
  /** Device that saved it (device.ts): id and name */
  dv?: string
  dn?: string
}

/** One audio file of an audiobook (audiobooks/library.ts). */
export interface AudioTrack {
  /** Where it is in Dropbox, or "local:<path in the picked folder>" for a file only on this device */
  path: string
  /** File name, for the chapter name when the file has no title */
  name: string
  /** Dropbox content hash */
  hash: string
  size: number
  /** Length in seconds, null until measured */
  duration: number | null
  /** Title from the file's tags */
  title: string | null
  /** Chapter marks inside the file (m4b chapters, ID3 CHAP), in ms */
  marks: { startMs: number; title: string }[]
  /** Whether the tags have been read (they are read once, on the first play) */
  scanned: boolean
  /** Whether this browser keeps a copy (in its private storage), so it plays without Dropbox */
  local?: boolean
}

/** An audiobook in the Audiobooks tab: one file, or a folder of files played in name order. */
export interface Audiobook {
  /** One file: its Dropbox content hash. A folder: a hash of its files' hashes, in play order. */
  id: string
  title: string
  author: string
  cover: string | null
  /** The file, or the folder, in Dropbox; null when the book is only on this device */
  dropboxPath: string | null
  folder: boolean
  tracks: AudioTrack[]
  size: number
  /** Whether title, author and cover came from the files' tags (not just the name) */
  described: boolean
  addedAt: number
  lastOpenedAt: number
}

/**
 * One audio or video file in Library > Player (media/library.ts): in Dropbox's /Media folder
 * (subfolders are folders here too) and/or kept on this device. Its place syncs as kind
 * "audiopos", by [id], like a one-file audiobook.
 */
export interface MediaFile {
  /** Dropbox content hash of the file */
  id: string
  name: string
  /** The folder it is in, under /Media or inside what was picked ("Talks/2024"), '' at the top */
  folder: string
  /** Where it is in Dropbox, or null when it is only on this device */
  dropboxPath: string | null
  size: number
  kind: 'audio' | 'video'
  /** Length in seconds, once known */
  duration: number | null
  /** A subtitle file next to it (.vtt or .srt): its Dropbox path, or "local:" + its stored name */
  subs: string | null
  /** Whether this browser keeps a copy (in its private storage) */
  local: boolean
  addedAt: number
  lastOpenedAt: number
  /** A picture in Dropbox next to it with the same name (.jpg, .png, .webp): its row's thumbnail */
  thumb?: string | null
}

/** A Player file's row picture, found once and kept on this device (media/thumbs.ts). */
export interface MediaThumb {
  id: string
  /** A small JPEG data URL, an image link (a YouTube thumbnail), or null when none was found */
  url: string | null
  /** When it was looked for */
  at: number
  /** Whether the file was on this device then (a miss is tried again once it is) */
  local: boolean
  /** The Dropbox picture next to the file it came from, if any (a new one there replaces a frame) */
  from?: string | null
  /** When loading that Dropbox picture last failed (tried again an hour later) */
  sideFailedAt?: number | null
}

/** Where an audiobook was left (synced as kind "audiopos"). */
export interface AudioPos {
  id: string
  /** Which file (index in play order) and its content hash, in case the folder was re-sorted */
  i: number
  h: string
  /** Milliseconds into that file */
  ms: number
  /** 0–1 through the book (0 while the length is unknown) */
  f: number
  ts: number
  /** Device that saved it (device.ts): id and name */
  dv?: string
  dn?: string
}

/** One play, pause, open or close of an audiobook, ebook or ZIM site (history.ts; synced as "history"). */
export interface HistoryEvent {
  id: string
  /** "kind:item id", for looking up one item's history */
  item: string
  c: 'audiobook' | 'ebook' | 'zim' | 'podcast'
  i: string
  a: 'play' | 'pause' | 'open' | 'close'
  r?: string
  at: number
  p?: string
  s?: string
  f?: number
  x?: string
  dv?: string
  dn?: string
  /** 1 once sent to the sync server (or when it came from there) */
  synced: number
}

/**
 * One History entry (recent.ts; synced as "recent"): something opened, or a highlight, note or
 * feed made or deleted. docs/central-history.md lists the fields.
 */
export interface RecentEntry {
  /** "t:i" for opens, "t:i:a" for changes; "*" is the Clear history marker (at = cleared up to) */
  key: string
  t: 'article' | 'youtube' | 'podcast' | 'audiobook' | 'ebook' | 'zim' | 'media' | 'highlight' | 'note' | 'feed'
  a: 'open' | 'create' | 'delete'
  i: string
  n: string
  s?: string
  img?: string
  at: number
  f?: number
  pos?: number
  dur?: number
  d?: number
  pl?: string
  pn?: string
  x?: string
  q?: string
  c?: HighlightColor
  u?: string
  dv?: string
  dn?: string
  /** Last change (the sync record's time); the newest wins */
  ts: number
  /** 1 = removed from history (sent as { deleted: true }) */
  del?: number
  /** 1 once sent to the sync server (or when it came from there) */
  synced: number
}

export interface KeyValue {
  key: string
  value: unknown
}

export const itemId = (feedUrl: string, guid: string) => `${feedUrl}\n${guid}`

class FeederDb extends Dexie {
  feeds!: EntityTable<Feed, 'url'>
  items!: EntityTable<Item, 'id'>
  remoteReadMarks!: EntityTable<RemoteReadMark, 'key'>
  remoteFeeds!: EntityTable<RemoteFeed, 'url'>
  kv!: EntityTable<KeyValue, 'key'>
  highlights!: EntityTable<Highlight, 'id'>
  syncKnown!: EntityTable<SyncKnown, 'k'>
  hidden!: EntityTable<HiddenItem, 'id'>
  videoPos!: EntityTable<VideoPos, 'id'>
  books!: EntityTable<Book, 'id'>
  bookPos!: EntityTable<BookPos, 'id'>
  audiobooks!: EntityTable<Audiobook, 'id'>
  audioPos!: EntityTable<AudioPos, 'id'>
  media!: EntityTable<MediaFile, 'id'>
  mediaThumbs!: EntityTable<MediaThumb, 'id'>
  history!: EntityTable<HistoryEvent, 'id'>
  recent!: EntityTable<RecentEntry, 'key'>
  ytMeta!: EntityTable<YouTubeMeta, 'id'>
  shelfStatus!: EntityTable<ShelfStatusMark, 'key'>
  bookCovers!: EntityTable<BookCoverMark, 'key'>
  bookMeta!: EntityTable<BookMetaRow, 'key'>
  catalog!: EntityTable<CatalogRow, 'key'>

  constructor() {
    super('feeder-web')
    this.version(1).stores({
      feeds: '&url, tag',
      items: '&id, feedUrl, sortTime, read, saved, [read+readSynced]',
      remoteReadMarks: '&key',
      remoteFeeds: '&url',
      kv: '&key',
    })
    // Full article by default for every feed: switch the existing ones on once. Bumping
    // whenModified makes the change win over older settings from the sync chain.
    this.version(2).upgrade(async (tx) => {
      const now = Date.now()
      await tx
        .table('feeds')
        .toCollection()
        .modify((f: Feed) => {
          if (!f.fullTextByDefault) {
            f.fullTextByDefault = true
            f.whenModified = now
          }
        })
    })
    this.version(3).stores({ highlights: '&id, itemId, createdAt' })
    // Feeder's own sync (sync2.ts) and deleting articles for good
    this.version(4).stores({
      items: '&id, feedUrl, sortTime, read, saved, readSynced, [read+readSynced]',
      syncKnown: '&k',
      hidden: '&id',
    })
    // Watch positions of YouTube videos
    this.version(5).stores({ videoPos: '&id' })
    // The Ebooks tab: books and where each was left
    this.version(6).stores({ books: '&id, lastOpenedAt', bookPos: '&id' })
    // The Audiobooks tab: books and where each was left
    this.version(7).stores({ audiobooks: '&id, lastOpenedAt', audioPos: '&id' })
    // History of plays, pauses, opens and closes (history.ts)
    this.version(8).stores({ history: '&id, [item+at], at, synced' })
    // The YouTube tab: lengths, views and Shorts flags looked up per video (youtubeTab.ts), local only
    this.version(9).stores({ ytMeta: '&id' })
    // History: everything opened, and highlights, notes and feeds made or deleted (recent.ts)
    this.version(10).stores({ recent: '&key, at, synced' })
    // Books: statuses and covers picked by hand (shelfMarks.ts; synced as "shelfstatus" / "bookcover")
    this.version(11).stores({ shelfStatus: '&key', bookCovers: '&key' })
    // Library > Player: audio and video files from Dropbox's /Media and this device (media/library.ts)
    this.version(12).stores({ media: '&id, folder, lastOpenedAt' })
    // Library > Player: each file's row picture (media/thumbs.ts), local only
    this.version(13).stores({ mediaThumbs: '&id' })
    // Books: what every device has on its shelves (libraryCatalog.ts; synced as "shelf")
    this.version(14).stores({ catalog: '&key, kind' })
    // Books: details set by hand and each tab's group-by (bookMeta.ts; synced as "bookmeta" / "booksgroup")
    this.version(15).stores({ bookMeta: '&key' })
  }
}

export const db = new FeederDb()

export async function getKv<T>(key: string, fallback: T): Promise<T> {
  const row = await db.kv.get(key)
  return row === undefined ? fallback : (row.value as T)
}

export async function setKv(key: string, value: unknown): Promise<void> {
  await db.kv.put({ key, value })
}

export function newFeed(url: string, partial: Partial<Feed> = {}): Feed {
  return {
    url,
    title: '',
    customTitle: '',
    tag: '',
    imageUrl: null,
    fullTextByDefault: true,
    openArticlesWith: '',
    alternateId: false,
    fetchOgImages: true,
    blockRules: '',
    allowRules: '',
    whenModified: Date.now(),
    ...partial,
  }
}

export const feedDisplayTitle = (f: Pick<Feed, 'customTitle' | 'title' | 'url'> | undefined) =>
  f ? f.customTitle.trim() || f.title || f.url : ''

/**
 * Moves a feed into another folder (tag); "" means no folder. Bumps whenModified so the move
 * wins over the older tag in the sync chain. Returns false when nothing changed.
 */
export async function moveFeedToTag(url: string, tag: string): Promise<boolean> {
  return db.transaction('rw', db.feeds, async () => {
    const feed = await db.feeds.get(url)
    if (!feed || feed.tag === tag) return false
    await db.feeds.put({ ...feed, tag, whenModified: Math.max(Date.now(), feed.whenModified + 1) })
    return true
  })
}

/**
 * The manual order of feeds inside their folders, as a list of feed URLs. Kept in this browser
 * only: the sync chain (EncryptedFeed in the Android app) has no field for it.
 */
export const FEED_ORDER_KEY = 'feedOrder'

/** Sorts one folder's feeds: by manual position first, then the rest alphabetically. */
export function sortFolder(feeds: Feed[], order: string[]): Feed[] {
  const pos = new Map(order.map((u, i) => [u, i]))
  return [...feeds].sort((a, b) => {
    const pa = pos.get(a.url) ?? Infinity
    const pb = pos.get(b.url) ?? Infinity
    if (pa !== pb) return pa < pb ? -1 : 1
    return feedDisplayTitle(a).toLowerCase().localeCompare(feedDisplayTitle(b).toLowerCase())
  })
}

/**
 * Puts `url` into a folder whose feeds are currently shown as `folderUrls`, just before
 * `beforeUrl` (null = at the end). Returns the new manual order for every feed.
 */
export function placeInOrder(order: string[], folderUrls: string[], url: string, beforeUrl: string | null): string[] {
  const folder = folderUrls.filter((u) => u !== url)
  const at = beforeUrl === null ? -1 : folder.indexOf(beforeUrl)
  folder.splice(at < 0 ? folder.length : at, 0, url)
  const inFolder = new Set(folder)
  return [...order.filter((u) => !inFolder.has(u)), ...folder]
}

// ---------------------------------------------------------------------------------------------
// Manage feeds page

const bump = (f: Feed) => Math.max(Date.now(), f.whenModified + 1)

/**
 * Changes synced fields of a feed and bumps whenModified so the change wins in the sync chain.
 * Returns false when the feed is gone or nothing changed.
 */
export async function updateFeed(url: string, patch: Partial<Omit<Feed, 'url' | 'whenModified'>>): Promise<boolean> {
  return db.transaction('rw', db.feeds, async () => {
    const feed = await db.feeds.get(url)
    if (!feed) return false
    const changed = (Object.keys(patch) as (keyof typeof patch)[]).some((k) => feed[k] !== patch[k])
    if (!changed) return false
    await db.feeds.put({ ...feed, ...patch, whenModified: bump(feed) })
    return true
  })
}

/** Sets the title shown for a feed. An empty title, or the feed's own title, clears the custom one. */
export async function renameFeed(url: string, title: string): Promise<boolean> {
  const feed = await db.feeds.get(url)
  if (!feed) return false
  const t = title.trim()
  return updateFeed(url, { customTitle: t === feed.title ? '' : t })
}

/** Moves several feeds into folder `tag` ("" = no folder). Returns how many moved. */
export async function moveFeedsToTag(urls: string[], tag: string): Promise<number> {
  let n = 0
  for (const url of urls) if (await moveFeedToTag(url, tag)) n++
  return n
}

/** Unsubscribes from feeds: removes them and their articles. The next sync removes them from the chain. */
export async function deleteFeeds(urls: string[]): Promise<void> {
  await db.transaction('rw', db.feeds, db.items, async () => {
    await db.feeds.bulkDelete(urls)
    await db.items.where('feedUrl').anyOf(urls).delete()
  })
}

/**
 * Folders created on the manage page that have no feeds yet. Kept in this browser only: in the
 * sync chain a folder is just the tag on its feeds, so an empty one can't be sent.
 */
export const EMPTY_FOLDERS_KEY = 'emptyFolders'

/** The manual order of folders (tags), kept in this browser only like FEED_ORDER_KEY. */
export const FOLDER_ORDER_KEY = 'folderOrder'

/** Sorts folder names by manual position first, then the rest alphabetically. */
export function sortFolders(tags: string[], order: string[]): string[] {
  const pos = new Map(order.map((t, i) => [t, i]))
  return [...tags].sort((a, b) => {
    const pa = pos.get(a) ?? Infinity
    const pb = pos.get(b) ?? Infinity
    if (pa !== pb) return pa < pb ? -1 : 1
    return a.toLowerCase().localeCompare(b.toLowerCase())
  })
}

/** Moves `tag` just before `beforeTag` (null = at the end) among `shown`. Returns the new folder order. */
export function placeFolder(shown: string[], tag: string, beforeTag: string | null): string[] {
  const list = shown.filter((t) => t !== tag)
  const at = beforeTag === null ? -1 : list.indexOf(beforeTag)
  list.splice(at < 0 ? list.length : at, 0, tag)
  return list
}

/** Adds an empty folder. Returns false when a folder with that name already exists. */
export async function addEmptyFolder(name: string): Promise<boolean> {
  const tag = name.trim()
  if (!tag) return false
  if (await db.feeds.where('tag').equals(tag).count()) return false
  const empty = await getKv<string[]>(EMPTY_FOLDERS_KEY, [])
  if (empty.includes(tag)) return false
  await setKv(EMPTY_FOLDERS_KEY, [...empty, tag])
  return true
}

const renameIn = (list: string[], from: string, to: string) => {
  const out: string[] = []
  for (const t of list) {
    const n = t === from ? to : t
    if (!out.includes(n)) out.push(n)
  }
  return out
}

/**
 * Renames a folder by changing the tag on all its feeds (each bumped so it syncs). Renaming onto
 * an existing folder merges the two. Returns how many feeds changed.
 */
export async function renameTag(from: string, to: string): Promise<number> {
  const target = to.trim()
  if (!from || !target || from === target) return 0
  return db.transaction('rw', db.feeds, db.kv, async () => {
    const feeds = await db.feeds.where('tag').equals(from).toArray()
    await db.feeds.bulkPut(feeds.map((f) => ({ ...f, tag: target, whenModified: bump(f) })))
    await setKv(EMPTY_FOLDERS_KEY, renameIn(await getKv<string[]>(EMPTY_FOLDERS_KEY, []), from, target))
    await setKv(FOLDER_ORDER_KEY, renameIn(await getKv<string[]>(FOLDER_ORDER_KEY, []), from, target))
    return feeds.length
  })
}

/**
 * Deletes a folder. With "keep" its feeds move to no folder; with "unsubscribe" they are removed.
 * Returns how many feeds were affected.
 */
export async function deleteTag(tag: string, feedsMode: 'keep' | 'unsubscribe'): Promise<number> {
  if (!tag) return 0
  return db.transaction('rw', db.feeds, db.items, db.kv, async () => {
    const feeds = await db.feeds.where('tag').equals(tag).toArray()
    if (feedsMode === 'keep') await db.feeds.bulkPut(feeds.map((f) => ({ ...f, tag: '', whenModified: bump(f) })))
    else await deleteFeeds(feeds.map((f) => f.url))
    await setKv(EMPTY_FOLDERS_KEY, (await getKv<string[]>(EMPTY_FOLDERS_KEY, [])).filter((t) => t !== tag))
    await setKv(FOLDER_ORDER_KEY, (await getKv<string[]>(FOLDER_ORDER_KEY, [])).filter((t) => t !== tag))
    return feeds.length
  })
}

/**
 * Per-feed "open articles with", using the Android app's values (SettingsStore.kt). "" follows the
 * app default (the reader on the web). Web page ('1', Android's web view) shows the article's own
 * page in the reader pane on both; custom tab opens a browser tab on the web.
 */
export const OPEN_WITH_READER = '0'
export const OPEN_WITH_WEB_PAGE = '1'
export const OPEN_WITH_BROWSER = '2'
export const opensInBrowser = (f: Pick<Feed, 'openArticlesWith'> | undefined) => !!f && ['2', '3'].includes(f.openArticlesWith)
export const opensAsWebPage = (f: Pick<Feed, 'openArticlesWith'> | undefined) => !!f && f.openArticlesWith === OPEN_WITH_WEB_PAGE

/**
 * Deletes articles for good: they disappear here, never come back when their feed is
 * refreshed, and the next sync deletes them on every other device too.
 */
export async function hideItems(ids: string[]): Promise<void> {
  if (!ids.length) return
  const now = Date.now()
  await db.transaction('rw', db.items, db.hidden, async () => {
    await db.items.bulkDelete(ids)
    await db.hidden.bulkPut(ids.map((id) => ({ id, ts: now })))
  })
}

/** Undo for hideItems: brings the articles back here, and the next sync brings them back elsewhere. */
export async function unhideItems(items: Item[]): Promise<void> {
  await db.transaction('rw', db.items, db.hidden, async () => {
    await db.hidden.bulkDelete(items.map((i) => i.id))
    // Deleting removed the downloaded copies (offline.ts), so they come back without them
    await db.items.bulkPut(items.map((i) => ({ ...i, readSynced: 0, offlineAt: undefined, offlineImages: undefined, offlineVideo: undefined, offlineVideoAt: undefined, offlineSubs: undefined })))
  })
}
