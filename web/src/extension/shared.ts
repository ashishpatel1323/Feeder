/**
 * Shared by the Feeder page helper's parts (web/extension): the content script on every page
 * (page.ts), the background sync (sync.ts) and the side panel (panel.ts).
 *
 * A highlight made on a web page is an ordinary synced highlight (sync2.ts HighlightValue) whose
 * item is "web:\n<page address>", so it shows on Feeder's Highlights page on every device, opens
 * the page from there, and comes back when the page is visited again. A page's summary is a
 * "ytsum" record keyed "w:<page address>", like an article's ("a:<item id>").
 */
import type { HighlightColor } from '../lib/db'
import type { HighlightValue } from '../lib/sync2'
import type { SummaryValue } from '../lib/videoSummary'

export type { HighlightColor, HighlightValue, SummaryValue }

export const WEB_ITEM_PREFIX = 'web:\n'
export const webItemId = (url: string) => `${WEB_ITEM_PREFIX}${url}`
export const webSummaryKey = (url: string) => `w:${url}`

/** Feeder's own sync server (the deployed web app). */
export const DEFAULT_SERVER = 'https://feeder-web-snowy.vercel.app'

/**
 * A page's address as highlights are kept under: no #fragment, no tracking parameters, so the
 * same article found from a newsletter or a search finds its highlights.
 */
export function pageKeyOf(href: string): string {
  try {
    const u = new URL(href)
    u.hash = ''
    for (const k of [...u.searchParams.keys()]) {
      if (/^(utm_|fbclid$|gclid$|mc_cid$|mc_eid$|ref_src$|igshid$|si$)/i.test(k)) u.searchParams.delete(k)
    }
    return u.toString()
  } catch {
    return href.split('#')[0]
  }
}

/**
 * A note on the whole page (the side panel's note button): a highlight with no place in the text
 * (start -1) whose text is the page's title, so every device's Highlights list still shows it.
 */
export const isPageNote = (v: Pick<HighlightValue, 'start'>) => v.start < 0

/** chrome.storage.local key: sites (host names) where highlights and comments are hidden. */
export const HIDDEN_SITES = 'hiddenSites'

/** A page's site as the side panel groups it: host name without "www.". */
export function siteOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

/** The address a highlight belongs to: its web page, or the Feeder article's own link. */
export function highlightUrl(v: Pick<HighlightValue, 'item' | 'link'>): string | null {
  if (v.item.startsWith(WEB_ITEM_PREFIX)) return v.item.slice(WEB_ITEM_PREFIX.length)
  return v.link && /^https?:\/\//.test(v.link) ? pageKeyOf(v.link) : null
}

/** A highlight on any web page, for the side panel's This site and All sites. */
export interface ListedHighlight {
  id: string
  v: HighlightValue
  ts: number
  url: string
}

/** A stored highlight: its synced value and when it last changed. */
export interface StoredHighlight {
  v: HighlightValue
  ts: number
}

export interface StoredPageSummary {
  v: SummaryValue
  ts: number
}

export interface SyncInfo {
  connected: boolean
  server: string
  lastSyncAt?: number
  lastError?: string | null
  syncing?: boolean
}

/** What a page has: its highlights (by id) and summary. */
export interface PageData {
  highlights: { id: string; v: HighlightValue; ts: number }[]
  summary: StoredPageSummary | null
  sync: SyncInfo
}

export type Message =
  | { type: 'page-data'; url: string }
  | { type: 'list-highlights' }
  | { type: 'save-highlight'; id: string; v: HighlightValue }
  | { type: 'delete-highlight'; id: string }
  | { type: 'put-summary'; key: string; v: SummaryValue; conn?: string }
  | { type: 'sync-now' }
  | { type: 'sync-info' }
  | { type: 'connect'; link: string; server?: string }
  | { type: 'connect-from-feeder'; syncCode: string; secretKey: string; server: string }
  | { type: 'disconnect' }
  | { type: 'feeder-tab' }
  | { type: 'open-panel'; summarise?: boolean }

/** Sent to tabs and the side panel when something they show changed. */
export const CHANGED = 'feeder-changed'

/** Messages to a page's content script from the side panel. */
export type PageMessage = { type: 'scroll-to'; id: string } | { type: 'page-text' } | { type: typeof CHANGED }

/**
 * Background pulls (page visits, the alarm, browser start) wait this long after the last try.
 * Every exchange wakes the sync database (Neon), which then stays up for 5 minutes, so pulling
 * every few minutes kept it awake all day and used up its monthly compute.
 */
export const PULL_GAP_MS = 30 * 60_000
export const MAX_BACKOFF_MS = 60 * 60_000

/**
 * How long a background exchange waits after the last try: longer after each failure in a row
 * (1, 2, 4 … 60 minutes). Changes made here don't wait for these: they go out right away.
 */
export function backgroundWait(failures: number): number {
  if (failures > 0) return Math.min(MAX_BACKOFF_MS, 60_000 * 2 ** Math.min(failures - 1, 10))
  return PULL_GAP_MS
}
