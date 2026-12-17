import { db, type CatalogRow } from './db'
import { deviceId, deviceName } from './device'

/**
 * What every device has on its Books shelves, so each device can list the same library.
 *
 * A device's own books live only on that device (files added with Add stay there) or in Dropbox,
 * and each device reads Dropbox itself, so lists used to differ: a book added on the phone never
 * showed on the web, and a browser that can't reach Dropbox (or isn't signed in) showed nothing.
 * Now every device tells the others what is on its shelves, through sync kind "shelf":
 *
 *   key "<kind>:<id>@<device id>"  { t, a?, n, d, l, dn }: title, author, bytes, d = 1 when it is in
 *                                   Dropbox, l = 1 when that device has the file, dn = device name;
 *                                   { deleted: true } once it is off that device's shelf
 *
 * [kind] is ebook, audiobook or zim. Ebook and audiobook ids are the same everywhere already (the
 * Dropbox content hash); a ZIM's id here is [zimCatalogId] of its file name and size, because each
 * device names its ZIM copies its own way. Same rules as Android's model/shelf/LibraryCatalog.kt.
 */
export type CatalogKind = 'ebook' | 'audiobook' | 'zim'

/** One book as a device lists it. */
export interface CatalogBook {
  id: string
  title: string
  author?: string
  size: number
  inDropbox: boolean
  onDevice: boolean
}

/** Sync value of a "shelf" record. */
export interface ShelfValue {
  t: string
  a?: string
  n: number
  d: 0 | 1
  l: 0 | 1
  dn: string
}

/** Lists older than this are from a device that is gone (each device says it again weekly). */
export const STALE_AFTER = 60 * 86_400_000
const RESAY_AFTER = 7 * 86_400_000

export const catalogKey = (kind: CatalogKind, id: string, dv: string) => `${kind}:${id}@${dv}`

/** A ZIM's id across devices: its file name made safe and lower case, and its size. */
export function zimCatalogId(fileName: string, size: number): string {
  const safe = fileName
    .replace(/\.zim$/i, '')
    .replace(/[^\w.-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase()
  return `${safe}:${size}`
}

export function valueOf(b: CatalogBook, dn: string): ShelfValue {
  return { t: b.title, ...(b.author ? { a: b.author } : {}), n: b.size, d: b.inDropbox ? 1 : 0, l: b.onDevice ? 1 : 0, dn }
}

const sameValue = (r: CatalogRow, v: ShelfValue) => r.t === v.t && (r.a ?? '') === (v.a ?? '') && r.n === v.n && r.d === v.d && r.l === v.l && r.dn === v.dn

function syncSoon() {
  void import('./sync2').then((m) => m.syncNow()).catch(() => undefined)
}

const published = new Map<CatalogKind, string>()

/**
 * Says what is on this device's [kind] shelf now. [complete] = false when Dropbox couldn't be read,
 * so books missing from [books] are kept rather than taken off (they may only be unlisted for now).
 */
export async function publishShelf(kind: CatalogKind, books: CatalogBook[], complete = true, now = Date.now()): Promise<void> {
  const dv = deviceId()
  const dn = deviceName()
  const sig = JSON.stringify([complete, dn, books.map((b) => [b.id, b.title, b.author, b.size, b.inDropbox, b.onDevice])])
  if (published.get(kind) === sig) return
  published.set(kind, sig)
  let changed = false
  await db.transaction('rw', db.catalog, async () => {
    const mine = new Map((await db.catalog.where('kind').equals(kind).filter((r) => r.dv === dv).toArray()).map((r) => [r.key, r]))
    const seen = new Set<string>()
    for (const b of books) {
      const key = catalogKey(kind, b.id, dv)
      if (seen.has(key)) continue
      seen.add(key)
      const v = valueOf(b, dn)
      const old = mine.get(key)
      // Said again once a week, so other devices know this one is still around
      if (old && !old.del && sameValue(old, v) && now - old.ts < RESAY_AFTER) continue
      await db.catalog.put({ key, kind, id: b.id, dv, ...v, ts: Math.max(now, (old?.ts ?? 0) + 1) })
      changed = true
    }
    if (!complete) return
    for (const [key, r] of mine) {
      if (seen.has(key) || r.del) continue
      await db.catalog.put({ ...r, del: 1, ts: Math.max(now, r.ts + 1) })
      changed = true
    }
  })
  if (changed) syncSoon()
}

/** A "shelf" record from sync, kept when newer. */
export async function applyRemoteShelf(key: string, v: unknown, ts: number): Promise<boolean> {
  const m = key.match(/^(ebook|audiobook|zim):(.+)@([^@]+)$/)
  if (!m) return false
  const [, kind, id, dv] = m as unknown as [string, CatalogKind, string, string]
  const old = await db.catalog.get(key)
  if (old && old.ts >= ts) return false
  const o = v as Partial<ShelfValue & { deleted: boolean }> | null
  if (!o || typeof o !== 'object' || o.deleted || typeof o.t !== 'string') {
    if (!old) return false
    await db.catalog.put({ ...old, del: 1, ts })
    return true
  }
  await db.catalog.put({
    key,
    kind,
    id,
    dv,
    t: o.t,
    ...(typeof o.a === 'string' && o.a ? { a: o.a } : {}),
    n: typeof o.n === 'number' && Number.isFinite(o.n) ? o.n : 0,
    d: o.d ? 1 : 0,
    l: o.l ? 1 : 0,
    dn: typeof o.dn === 'string' && o.dn ? o.dn : 'another device',
    ts,
  })
  return true
}

/** This device's own records to send: value, or deleted. */
export function recordValue(r: CatalogRow): ShelfValue | { deleted: true } {
  return r.del ? { deleted: true } : { t: r.t, ...(r.a ? { a: r.a } : {}), n: r.n, d: r.d, l: r.l, dn: r.dn }
}

/** A book other devices have that isn't on this device's shelf. */
export interface ElsewhereBook {
  kind: CatalogKind
  id: string
  title: string
  author: string
  size: number
  /** Some device saw it in Dropbox, and this one hasn't read Dropbox since */
  inDropbox: boolean
  /** Names of the devices that have the file */
  holders: string[]
  /** Newest word about it */
  ts: number
}

/**
 * Books of [kind] that other devices list and this one doesn't ([here] = ids this device lists).
 * Rows from devices not heard from in [STALE_AFTER] are left out. [listedAt] = when this device last
 * read Dropbox in full itself (null when it couldn't): what another device said about Dropbox before
 * that no longer counts, as the file would be on this shelf if it were still there.
 */
export function elsewhere(rows: CatalogRow[], kind: CatalogKind, here: ReadonlySet<string>, me = deviceId(), now = Date.now(), listedAt: number | null = null): ElsewhereBook[] {
  const out = new Map<string, ElsewhereBook>()
  for (const r of rows) {
    if (r.kind !== kind || r.del || r.dv === me || here.has(r.id) || now - r.ts > STALE_AFTER) continue
    const b = out.get(r.id) ?? { kind, id: r.id, title: r.t, author: r.a ?? '', size: r.n, inDropbox: false, holders: [], ts: 0 }
    if (r.d && (listedAt == null || r.ts > listedAt)) b.inDropbox = true
    if (r.l && !b.holders.includes(r.dn)) b.holders.push(r.dn)
    if (r.ts > b.ts) {
      b.ts = r.ts
      b.title = r.t || b.title
      b.author = r.a || b.author
      b.size = r.n || b.size
    }
    out.set(r.id, b)
  }
  return [...out.values()].filter((b) => b.inDropbox || b.holders.length).map((b) => ({ ...b, holders: b.holders.sort((x, y) => x.localeCompare(y)) }))
}

/**
 * Title and author of [kind] books as the other devices that have the file read them (from the file
 * itself), by id. A book this device only knows from Dropbox has just its file name until it's
 * downloaded here; the devices that have it know better.
 */
export function readElsewhere(rows: CatalogRow[], kind: CatalogKind, me = deviceId(), now = Date.now()): Map<string, { title: string; author: string }> {
  const best = new Map<string, CatalogRow>()
  for (const r of rows) {
    if (r.kind !== kind || r.del || r.dv === me || !r.l || !r.t || now - r.ts > STALE_AFTER) continue
    const old = best.get(r.id)
    if (!old || r.ts > old.ts) best.set(r.id, r)
  }
  return new Map([...best].map(([id, r]) => [id, { title: r.t, author: r.a ?? '' }]))
}

/** What a failed Dropbox read means, for the banner over a shelf; null when it's not about reaching Dropbox. */
export function dropboxProblem(e: unknown): string | null {
  const status = (e as { status?: unknown })?.status
  if (e instanceof TypeError || status === 0) {
    return "Can't reach Dropbox from here (the network may block it). Books in Dropbox and on your other devices are still listed; they open once Dropbox can be reached."
  }
  if (status === 401) return 'Dropbox sign-in expired here. Sign in again with the cloud button above to see and open books in Dropbox.'
  return null
}
