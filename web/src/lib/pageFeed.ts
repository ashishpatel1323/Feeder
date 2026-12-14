/**
 * Feeds made from web pages that have no RSS ("page feeds").
 *
 * A page feed is an ordinary feed whose address is the page plus a fragment that names the page's
 * list of links: `https://example.com/news#feeder-page=<css selector>`. Because the selector lives in
 * the address, the feed syncs to every device like any other feed, and the Android app reads the same
 * address (model/PageFeed.kt). The two must stay in step: same selector rules, same article ids.
 *
 * Every refresh downloads the page and turns each link the selector finds into an article. Pages have
 * no dates, so an article is dated when it is first seen, and its id is its link (without #fragment).
 */
import type { ParsedArticle, ParsedFeed } from './feedparse'

export const PAGE_FEED_MARK = '#feeder-page='

export function isPageFeedUrl(url: string): boolean {
  return url.includes(PAGE_FEED_MARK)
}

/** The page to download and the selector of its list, or null for an ordinary feed. */
export function pageFeedParts(url: string): { page: string; selector: string } | null {
  const at = url.indexOf(PAGE_FEED_MARK)
  if (at < 0) return null
  let selector = url.slice(at + PAGE_FEED_MARK.length)
  try {
    selector = decodeURIComponent(selector)
  } catch {
    // Kept as written
  }
  return { page: url.slice(0, at), selector: selector.trim() }
}

export function makePageFeedUrl(page: string, selector: string): string {
  const bare = page.split('#')[0]
  return `${bare}${PAGE_FEED_MARK}${encodeURIComponent(selector.trim())}`
}

/** A list of links found on a page: one possible page feed. */
export interface PageList {
  selector: string
  /** How many different links it has. */
  count: number
  /** The first few titles, to show what following it would give. */
  samples: string[]
}

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim()

/** Classes that read like words; generated ones (css-1x2y3z, sc-abc123) change between deploys. */
const STABLE_CLASS = /^[A-Za-z][A-Za-z_-]{0,29}$/

function part(el: Element): string {
  const tag = el.tagName.toLowerCase()
  const classes = clean(el.getAttribute('class'))
    .split(' ')
    .filter((c) => STABLE_CLASS.test(c))
    .slice(0, 2)
  return [tag, ...classes].join('.')
}

/** body > … > el, one part per element (no positions, so every row of a list shares it). */
function pathOf(el: Element): string[] {
  const parts: string[] = []
  for (let e: Element | null = el; e && e.tagName.toLowerCase() !== 'body' && e.tagName.toLowerCase() !== 'html'; e = e.parentElement) {
    parts.unshift(part(e))
  }
  return ['body', ...parts]
}

function baseOf(doc: Document, pageUrl: string): string {
  const href = doc.querySelector('base[href]')?.getAttribute('href')
  if (!href) return pageUrl
  try {
    return new URL(href, pageUrl).toString()
  } catch {
    return pageUrl
  }
}

/** The absolute http(s) link without #fragment, or null. */
export function absoluteLink(href: string | null, base: string): string | null {
  if (!href || href.startsWith('#') || /^(javascript|mailto|tel):/i.test(href.trim())) return null
  try {
    const u = new URL(href.trim(), base)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    u.hash = ''
    return u.toString()
  } catch {
    return null
  }
}

/** A link's title: its heading when it wraps a whole card (heading + summary), else all its text. */
function linkTitle(a: Element): string {
  return clean(a.querySelector('h1, h2, h3, h4, h5, h6')?.textContent) || clean(a.textContent)
}

const MIN_TITLE = 12
const MAX_TITLE = 250
const SKIP_AREAS = 'nav, header, footer, aside, [role="navigation"], [role="banner"], [role="contentinfo"]'

/**
 * The lists of links on a page that look like articles, best first: links with title-length text,
 * outside menus, headers and footers, grouped by where they sit in the page. Each comes with the
 * shortest selector that finds exactly its links.
 */
export function findPageLists(html: string, pageUrl: string, max = 5): PageList[] {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const base = baseOf(doc, pageUrl)
  const page = absoluteLink(pageUrl, pageUrl)
  const groups = new Map<string, { parts: string[]; links: Set<string>; titles: string[]; textLen: number }>()
  doc.body?.querySelectorAll('a[href]').forEach((a) => {
    if (a.closest(SKIP_AREAS)) return
    const text = linkTitle(a)
    if (text.length < MIN_TITLE || text.length > MAX_TITLE) return
    const link = absoluteLink(a.getAttribute('href'), base)
    if (!link || link === page) return
    const parts = pathOf(a)
    const key = parts.join(' > ')
    const g = groups.get(key) ?? { parts, links: new Set<string>(), titles: [], textLen: 0 }
    if (!g.links.has(link)) {
      g.links.add(link)
      g.titles.push(text)
      // Title-length text counts, but more links count more: a list of long summaries
      // shouldn't beat the list of headlines next to it
      g.textLen += Math.min(text.length, 40)
    }
    groups.set(key, g)
  })
  const ranked = [...groups.values()].filter((g) => g.links.size >= 3).sort((a, b) => b.textLen - a.textLen)
  // Pages often repeat a list (a wide and a narrow layout): offer each set of links once
  const kept: typeof ranked = []
  for (const g of ranked) {
    if (kept.some((k) => [...g.links].every((l) => k.links.has(l)))) continue
    kept.push(g)
    if (kept.length >= max) break
  }
  return kept.map((g) => ({ selector: shortestSelector(doc, g.parts), count: g.links.size, samples: g.titles.slice(0, 3) }))
}

/** The shortest tail of [parts] that finds the same elements as the whole path. */
function shortestSelector(doc: Document, parts: string[]): string {
  const full = parts.join(' > ')
  const want = doc.querySelectorAll(full).length
  for (let k = 1; k < parts.length; k++) {
    const sel = parts.slice(-k).join(' > ')
    try {
      if (doc.querySelectorAll(sel).length === want) return sel
    } catch {
      // Try a longer one
    }
  }
  return full
}

/** The articles a page feed's selector finds on the page, in page order. */
export function parsePageFeed(html: string, feedUrl: string, finalUrl?: string): ParsedFeed {
  const parts = pageFeedParts(feedUrl)
  if (!parts) throw new Error('Not a page feed')
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const base = baseOf(doc, finalUrl || parts.page)
  let found: Element[]
  try {
    found = [...doc.querySelectorAll(parts.selector)]
  } catch {
    throw new Error("This page feed's selector is not valid")
  }
  const seen = new Set<string>()
  const articles: ParsedArticle[] = []
  for (const el of found) {
    const a = el.matches('a[href]') ? el : el.querySelector('a[href]')
    if (!a) continue
    const link = absoluteLink(a.getAttribute('href'), base)
    if (!link || seen.has(link)) continue
    const title = linkTitle(a) || clean(el.textContent)
    if (!title) continue
    seen.add(link)
    const row = a.closest('li, article') ?? a
    const img = a.querySelector('img[src]') ?? row.querySelector('img[src]')
    const imageUrl = img ? absoluteLink(img.getAttribute('src'), base) : null
    articles.push({
      guid: link,
      title,
      link,
      contentHtml: '',
      snippet: '',
      imageUrl,
      author: null,
      published: null,
      tags: [],
      enclosureUrl: null,
    })
  }
  if (!found.length) throw new Error('The page no longer has this list: its layout may have changed. Make the feed again.')
  return {
    title: clean(doc.querySelector('meta[property="og:site_name"]')?.getAttribute('content')) || clean(doc.title) || new URL(parts.page).hostname,
    siteUrl: parts.page,
    iconUrl: null,
    articles,
  }
}
