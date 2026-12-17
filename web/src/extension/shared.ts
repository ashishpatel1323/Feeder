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
