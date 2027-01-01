/** Keeps the index fresh: sync pull, feed refresh, Dropbox listing, chunking. */
import { loadSecret } from './config.js'
import { getKv, setKv, type Db } from './db.js'
import { Dropbox } from './dropbox.js'
import { refreshBooks } from './ebooks.js'
import { refreshFeeds } from './feeds.js'
import { kindOfRow, type ItemRow } from './content.js'
import { deleteDocument, putDocument } from './store.js'
import { chunkBlocks, estTokens, htmlToBlocks, textToBlocks } from './text.js'
import { pull } from './sync.js'
import { indexZim, listZims, refreshZims, zimIndexed } from './zims.js'

const log = (...a: unknown[]) => console.error('[feeder-mcp]', ...a)

export interface Step {
  sync?: boolean
  feeds?: boolean
  dropbox?: boolean
  zimFullText?: boolean
}

export async function syncNow(db: Db) {
  const secret = loadSecret()
  if (!secret) throw new Error('Not set up: run `feeder-mcp setup` and paste Feeder’s “add device” link.')
  const r = await pull(db, secret)
  indexHighlights(db)
  return r
}

/** One document per highlight: the passage plus its note. */
export function indexHighlights(db: Db) {
  const rows = db.prepare('SELECT id, item_id, title, feed, text, note, deleted, cfi FROM highlights').all() as {
    id: string
    item_id: string
    title: string
    feed: string
    text: string
    note: string
    deleted: number
    cfi: string | null
  }[]
  db.transaction(() => {
    for (const h of rows) {
      const docId = `highlight:${h.id}`
      if (h.deleted) {
        deleteDocument(db, docId)
        continue
      }
      const text = h.note ? `${h.text}\n\nNote: ${h.note}` : h.text
      putDocument(db, docId, 'highlight', h.id, `Highlight in ${h.title}${h.feed ? ' — ' + h.feed : ''}`, [
        { seq: 0, heading: '', text, tokens: estTokens(text), locator: { highlight: h.id, item: h.item_id, ...(h.cfi ? { cfi: h.cfi } : {}) } },
      ])
    }
  })()
}

/** Chunks the feed text of articles not indexed yet (full text and transcripts are made on demand). */
export function indexNewItems(db: Db, limit = 3000): number {
  const rows = db
    .prepare(
      `SELECT i.* FROM items i LEFT JOIN documents d ON d.doc_id = 'item:' || i.id
       LEFT JOIN item_state s ON s.id = i.id
       WHERE d.doc_id IS NULL AND COALESCE(s.hidden, 0) = 0
       ORDER BY i.sort_time DESC LIMIT ?`,
    )
    .all(limit) as ItemRow[]
  let n = 0
  // Small transactions so other readers (tool calls) aren't held up
  for (let at = 0; at < rows.length; at += 200) db.transaction(() => {
    for (const it of rows.slice(at, at + 200)) {
      let blocks = htmlToBlocks(it.full_html || it.content_html)
      if (!blocks.length && it.snippet) blocks = textToBlocks(it.snippet)
      if (!blocks.length) blocks = [{ level: 0, text: it.title }]
      const kind = kindOfRow(it)
      putDocument(db, `item:${it.id}`, kind, it.id, it.title, chunkBlocks(blocks, { item: it.id }))
      n++
    }
  })()
  return n
}

export async function runOnce(db: Db, what: Step = { sync: true, feeds: true, dropbox: true, zimFullText: true }) {
  const out: Record<string, unknown> = {}
  if (what.sync) {
    try {
      const r = await syncNow(db)
      out.sync = { records: r.records, byKind: r.byKind }
      // New feeds get fetched right away
      if (r.newFeeds.length && !what.feeds) out.newFeeds = await refreshFeeds(db, r.newFeeds)
    } catch (e) {
      out.syncError = String((e as Error).message ?? e)
    }
  }
  if (what.feeds) {
    out.feeds = await refreshFeeds(db)
    setKv(db, 'lastFeedRefresh', Date.now())
  }
  out.indexedItems = indexNewItems(db)
  if (what.dropbox) {
    const dbx = Dropbox.fromDb(db)
    try {
      if (dbx) out.books = await refreshBooks(db, dbx)
      out.zims = await refreshZims(db, dbx)
      setKv(db, 'lastDropbox', Date.now())
    } catch (e) {
      out.dropboxError = String((e as Error).message ?? e)
    }
  }
  if (what.zimFullText) {
    for (const z of listZims(db)) {
      if (!zimIndexed(db, z.id) && z.local_path) {
        try {
          out[`zim:${z.name}`] = await indexZim(db, z)
        } catch (e) {
          log('ZIM index failed', z.name, e)
        }
      }
    }
  }
  return out
}

/**
 * Background pulls from Feeder sync. Each one wakes the sync database (Neon), which then stays up
 * for 5 minutes, so pulling every 5 minutes kept it awake all day and used up its monthly compute.
 * Tool calls pull too when the last pull is older than FRESH_FOR (see freshen).
 */
export const SYNC_EVERY = 2 * 60 * 60_000
/** A failed pull is tried again after this long, not on the next minute's tick. */
export const SYNC_RETRY = 15 * 60_000
export const FRESH_FOR = 10 * 60_000
const FEEDS_EVERY = 30 * 60_000
const DROPBOX_EVERY = 30 * 60_000

/**
 * Only one MCP server process refreshes in the background. Claude Desktop, Claude Code sessions and
 * the Feeder app each start their own copy, and five copies refreshing the same index at once hit
 * "database is locked" and did the same work five times. The others serve tool calls from the
 * shared index. The lease is a kv row the owner renews every minute; a stale one is taken over.
 */
const LEASE_KEY = 'bgLease'
const LEASE_MS = 3 * 60_000
const OWNER = `${process.pid}-${Math.random().toString(36).slice(2, 8)}`

/** Takes or renews the background lease; true when this process holds it. Exported for tests. */
export function takeLease(db: Db, owner = OWNER, now = Date.now()): boolean {
  try {
    const r = db
      .prepare(
        `INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value
         WHERE json_extract(kv.value, '$.owner') = ? OR json_extract(kv.value, '$.at') < ?`,
      )
      .run(LEASE_KEY, JSON.stringify({ owner, at: now }), owner, now - LEASE_MS)
    return Number(r.changes) > 0
  } catch {
    return false // busy: try again next minute
  }
}

/** Gives the lease up (on exit) so another copy takes over at once. */
export function releaseLease(db: Db, owner = OWNER) {
  try {
    db.prepare(`DELETE FROM kv WHERE key = ? AND json_extract(value, '$.owner') = ?`).run(LEASE_KEY, owner)
  } catch {
    // closing anyway
  }
}

/**
 * True when a pull is due: the last good one is older than `every`, and no try (good or failed)
 * was made in the last SYNC_RETRY (or `every`, when shorter). Exported for tests.
 */
export function syncDue(db: Db, now: number, every: number): boolean {
  if (now - getKv<number>(db, 'lastSync', 0) <= every) return false
  return now - getKv<number>(db, 'lastSyncTry', 0) > Math.min(every, SYNC_RETRY)
}

let freshening: Promise<unknown> | null = null
/**
 * Before a tool answers: pulls what other devices changed when the last pull is older than
 * FRESH_FOR, waiting at most `waitMs` (a slow or failing sync never holds the answer up for long).
 */
export async function freshen(db: Db, waitMs = 4_000): Promise<void> {
  const now = Date.now()
  if (!freshening) {
    // Tests never reach the real sync (on a Mac, loadSecret reads the Keychain)
    if (process.env.VITEST || !syncDue(db, now, FRESH_FOR) || !loadSecret()) return
    setKv(db, 'lastSyncTry', now)
    freshening = syncNow(db)
      .catch((e) => log('sync before a tool call failed', e))
      .finally(() => (freshening = null))
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([freshening, new Promise((r) => (timer = setTimeout(r, waitMs)))])
  clearTimeout(timer)
}

/** Background loop inside the MCP server process. */
export function startBackground(db: Db) {
  let busy = false
  const tick = async () => {
    // Renewed even while a long refresh runs, so the lease doesn't go stale under it
    if (!takeLease(db)) return
    if (busy) return
    busy = true
    try {
      const now = Date.now()
      const step: Step = {
        sync: syncDue(db, now, SYNC_EVERY),
        feeds: now - getKv(db, 'lastFeedRefresh', 0) > FEEDS_EVERY,
        dropbox: now - getKv(db, 'lastDropbox', 0) > DROPBOX_EVERY,
        zimFullText: true,
      }
      if (step.sync) setKv(db, 'lastSyncTry', now)
      if (step.sync || step.feeds || step.dropbox) {
        const r = await runOnce(db, step)
        log('refreshed', JSON.stringify(r))
      }
    } catch (e) {
      log('background refresh failed', e)
    } finally {
      busy = false
    }
  }
  setTimeout(tick, 2_000)
  const timer = setInterval(tick, 60_000)
  timer.unref()
  process.on('exit', () => releaseLease(db))
  for (const sig of ['SIGINT', 'SIGTERM'] as const) process.once(sig, () => process.exit(0))
}
