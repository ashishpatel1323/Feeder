/**
 * The page helper's side panel (the toolbar button): the open page's summary and its highlights,
 * like the ZIM reader's "This page" and "Highlights" panels, and the connection to Feeder's sync.
 *
 * Summaries are made here (not in the background, which Chrome may stop while Claude writes):
 * Claude cloud through Feeder's backend (POST /api/v2/summarise), proved with the sync account,
 * the same call and prompt Feeder uses for articles. Built into web/extension/panel.js.
 */
import { Readability } from '@mozilla/readability'
import { deriveKeys } from '../lib/sync2keys'
import { ARTICLE_PROMPT, articleInput } from '../lib/summaryPrompts'
import { CHANGED, DEFAULT_SERVER, HIDDEN_SITES, isPageNote, pageKeyOf, siteOf, webItemId, webSummaryKey, type ListedHighlight, type Message, type PageData, type PageMessage, type SummaryValue, type SyncInfo } from './shared'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
declare const chrome: any

const ICONS = {
  summarize:
    'M7.5 5.6 10 7 8.6 4.5 10 2 7.5 3.4 5 2l1.4 2.5L5 7l2.5-1.4m12 9.8L17 14l1.4 2.5L17 19l2.5-1.4L22 19l-1.4-2.5L22 14l-2.5 1.4M22 2l-2.5 1.4L17 2l1.4 2.5L17 7l2.5-1.4L22 7l-1.4-2.5L22 2m-7.63 5.29a.996.996 0 0 0-1.41 0L1.29 18.96a.996.996 0 0 0 0 1.41l2.34 2.34c.39.39 1.02.39 1.41 0L16.7 11.05a.996.996 0 0 0 0-1.41l-2.33-2.35m-1.03 5.49-2.12-2.12 2.44-2.44 2.12 2.12-2.44 2.44Z',
  refresh: 'M17.65 6.35A7.96 7.96 0 0 0 12 4a8 8 0 0 0-8 8 8 8 0 0 0 8 8c3.73 0 6.84-2.55 7.73-6h-2.08A5.99 5.99 0 0 1 12 18a6 6 0 0 1-6-6 6 6 0 0 1 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35Z',
  copy: 'M19 21H8V7h11m0-2H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2m-3-4H4a2 2 0 0 0-2 2v14h2V3h12V1Z',
  note: 'M20 2H4a2 2 0 0 0-2 2v18l4-4h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2m-3 9h-4v4h-2v-4H7V9h4V5h2v4h4v2Z',
  eye: 'M12 9a3 3 0 0 0-3 3 3 3 0 0 0 3 3 3 3 0 0 0 3-3 3 3 0 0 0-3-3m0 8a5 5 0 0 1-5-5 5 5 0 0 1 5-5 5 5 0 0 1 5 5 5 5 0 0 1-5 5m0-12.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5Z',
  eyeOff:
    'M11.83 9 15 12.16V12a3 3 0 0 0-3-3h-.17m-4.3.8 1.55 1.55c-.05.21-.08.42-.08.65a3 3 0 0 0 3 3c.22 0 .44-.03.65-.08l1.55 1.55c-.67.33-1.41.53-2.2.53a5 5 0 0 1-5-5c0-.79.2-1.53.53-2.2M2 4.27l2.28 2.28.45.45C3.08 8.3 1.78 10 1 12c1.73 4.39 6 7.5 11 7.5 1.55 0 3.03-.3 4.38-.84l.43.42L19.73 22 21 20.73 3.27 3M12 7a5 5 0 0 1 5 5c0 .64-.13 1.26-.36 1.82l2.93 2.93c1.5-1.25 2.7-2.89 3.43-4.75-1.73-4.39-6-7.5-11-7.5-1.4 0-2.74.25-4 .7l2.17 2.15C10.74 7.13 11.35 7 12 7Z',
  download: 'M5 20h14v-2H5m14-9h-4V3H9v6H5l7 7 7-7Z',
  search: 'M9.5 3A6.5 6.5 0 0 1 16 9.5c0 1.61-.59 3.09-1.56 4.23l.27.27h.79l5 5-1.5 1.5-5-5v-.79l-.27-.27A6.52 6.52 0 0 1 9.5 16 6.5 6.5 0 0 1 3 9.5 6.5 6.5 0 0 1 9.5 3m0 2C7 5 5 7 5 9.5S7 14 9.5 14 14 12 14 9.5 12 5 9.5 5Z',
  listen: 'M3 9v6h4l5 5V4L7 9H3m13.5 3A4.5 4.5 0 0 0 14 8v8a4.47 4.47 0 0 0 2.5-4M14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4-.91 7-4.49 7-8.77 0-4.28-3-7.86-7-8.77Z',
  speed: 'M12 16a3 3 0 0 1-3-3c0-1.12.61-2.1 1.5-2.61l9.71-5.62-5.53 9.58c-.5.98-1.51 1.65-2.68 1.65m0-13c1.81 0 3.5.5 4.97 1.32l-2.1 1.21C14 5.19 13 5 12 5a8 8 0 0 0-8 8c0 2.21.89 4.21 2.34 5.65h.01c.39.39.39 1.02 0 1.41-.39.39-1.03.39-1.42.01A9.97 9.97 0 0 1 2 13 10 10 0 0 1 12 3m10 10c0 2.76-1.12 5.26-2.93 7.07-.39.38-1.02.38-1.41-.01a.996.996 0 0 1 0-1.41A7.95 7.95 0 0 0 20 13c0-1-.19-2-.54-2.9L20.67 8C21.5 9.5 22 11.18 22 13Z',
  bold: 'M13.5 15.5H10v-3h3.5A1.5 1.5 0 0 1 15 14a1.5 1.5 0 0 1-1.5 1.5m-3.5-10h3A1.5 1.5 0 0 1 14.5 7 1.5 1.5 0 0 1 13 8.5h-3M15.6 10.29c.97-.68 1.65-1.79 1.65-2.79 0-2.26-1.75-4-4-4H7v14h7.04c2.1 0 3.71-1.7 3.71-3.79 0-1.52-.86-2.82-2.15-3.42Z',
  sync: 'M12 18a6 6 0 0 1-6-6c0-1 .25-1.97.7-2.8L5.24 7.74A7.93 7.93 0 0 0 4 12a8 8 0 0 0 8 8v3l4-4-4-4m0-11V1L8 5l4 4V6a6 6 0 0 1 6 6c0 1-.25 1.97-.7 2.8l1.46 1.46A7.93 7.93 0 0 0 20 12a8 8 0 0 0-8-8Z',
} as const
const icon = (name: keyof typeof ICONS, size = 18) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="${ICONS[name]}"/></svg>`

const app = document.getElementById('app')!

function send<T>(msg: Message): Promise<T> {
  return chrome.runtime.sendMessage(msg).then((r: { ok: boolean; r?: T; error?: string } | undefined) => {
    if (!r?.ok) throw new Error(r?.error ?? 'No answer')
    return r.r as T
  })
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** **bold**, *italic*, `code` (VideoSummaryCard.tsx inline, without video times). */
function inline(text: string): string {
  return esc(text)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*|_([^_]+)_/g, (_, a, b) => `<em>${a ?? b}</em>`)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
}

/** Enough Markdown for a summary (VideoSummaryCard.tsx SummaryMarkdown). */
function markdown(text: string): string {
  const out: string[] = []
  let list: { ordered: boolean; items: string[] } | null = null
  let para: string[] = []
  const flushPara = () => {
    if (para.length) out.push(`<p>${inline(para.join(' '))}</p>`)
    para = []
  }
  const flushList = () => {
    if (list) {
      const tag = list.ordered ? 'ol' : 'ul'
      out.push(`<${tag}>${list.items.map((t) => `<li>${inline(t)}</li>`).join('')}</${tag}>`)
    }
    list = null
  }
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    const heading = /^#{1,6}\s+(.*)$/.exec(line)
    const bullet = /^[-*+•]\s+(.*)$/.exec(line)
    const numbered = /^\d+[.)]\s+(.*)$/.exec(line)
    if (!line) {
      flushPara()
      flushList()
    } else if (heading) {
      flushPara()
      flushList()
      out.push(`<h4>${inline(heading[1])}</h4>`)
    } else if (bullet || numbered) {
      flushPara()
      const ordered = !bullet
      if (list && list.ordered !== ordered) flushList()
      list ??= { ordered, items: [] }
      list.items.push((bullet ?? numbered)![1])
    } else if (list && /^\s{2,}/.test(raw)) {
      list.items[list.items.length - 1] += ` ${line}`
    } else {
      flushList()
      para.push(line)
    }
  }
  flushPara()
  flushList()
  return `<div class="vsum-text">${out.join('')}</div>`
}

function ago(at: number | undefined): string {
  if (!at) return ''
  const s = Math.round((Date.now() - at) / 1000)
  if (s < 45) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  return new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

interface Tab {
  id: number
  url?: string
  title?: string
}

let tab: Tab | null = null
let data: PageData | null = null
let info: SyncInfo | null = null
let connectError = ''
let busy = false
type Scope = 'page' | 'site' | 'all'
let scope: Scope = 'page'
let query = ''
let everything: ListedHighlight[] = []
let hiddenSites: string[] = []
/** The page note being written: '' new, an id when editing one, null when the box is closed. */
let noteEditing: string | null = null
let exportOpen = false
let flash = ''

/** panel.html?tab=<id> follows that tab (opened outside the side panel, as in tests). */
const pinnedTab = Number(new URLSearchParams(location.search).get('tab')) || null

async function activeTab(): Promise<Tab | null> {
  if (pinnedTab) return chrome.tabs.get(pinnedTab).catch(() => null)
  const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
  return t ?? null
}

const isWebPage = (url?: string) => !!url && /^https?:\/\//.test(url)

let refreshes = 0

/** Shows the active tab and its page's data together; a refresh overtaken by a newer one is dropped. */
async function refresh() {
  const n = ++refreshes
  const t = await activeTab()
  const i = await send<SyncInfo>({ type: 'sync-info' }).catch(() => null)
  const d = t && isWebPage(t.url) ? await send<PageData>({ type: 'page-data', url: t.url! }).catch(() => null) : null
  const all = await send<ListedHighlight[]>({ type: 'list-highlights' }).catch(() => [])
  const st = await chrome.storage.local.get([HIDDEN_SITES, 'panelScope'])
  if (n !== refreshes) return
  tab = t
  info = i
  data = d
  everything = all
  hiddenSites = Array.isArray(st[HIDDEN_SITES]) ? st[HIDDEN_SITES] : []
  if (st.panelScope === 'page' || st.panelScope === 'site' || st.panelScope === 'all') scope = st.panelScope
  // Writing a note: the box keeps what's typed
  if (document.activeElement?.id === 'note') return
  render()
  await maybeAutoSummarise()
}

/** From the page's ⋯ or the right-click menu: summarise as soon as the panel is open. */
async function maybeAutoSummarise() {
  const { autoSummarise } = await chrome.storage.local.get('autoSummarise')
  if (!autoSummarise || !tab || autoSummarise.tabId !== tab.id || Date.now() - autoSummarise.at > 60_000) return
  await chrome.storage.local.remove('autoSummarise')
  // Only the page it was asked on (the tab may have gone on to another)
  if (data?.summary?.v.s !== 'working') void summarise(autoSummarise.url || undefined)
}

/**
 * The page's article text, without its menus and sidebars (Readability, as Feeder's full text);
 * the page's main text when it finds no article.
 */
function articleText(html: string, url: string): string {
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const base = doc.createElement('base')
    base.href = url
    doc.head.prepend(base)
    const article = new Readability(doc).parse()
    if (!article?.content) return ''
    const body = new DOMParser().parseFromString(article.content, 'text/html')
    body.querySelectorAll('p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, tr, figcaption').forEach((e) => e.append('\n\n'))
    const text = (body.body.textContent ?? '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
    return text.length > 200 ? text : ''
  } catch {
    return ''
  }
}

async function pageText(): Promise<{ url: string; title: string; text: string } | null> {
  if (!tab) return null
  const page: { url: string; title: string; text: string; html?: string } | null = await chrome.tabs.sendMessage(tab.id, { type: 'page-text' } satisfies PageMessage).catch(() => null)
  if (!page) return null
  return { url: page.url, title: page.title, text: (page.html && articleText(page.html, page.url)) || page.text }
}

/** `expected`: the page it was asked for; nothing is sent when the tab shows another by now. */
async function summarise(expected?: string) {
  const page = await pageText()
  if (!page) {
    alert('Reload the page first: Feeder’s helper isn’t running on it yet.')
    return
  }
  if (expected && pageKeyOf(expected) !== pageKeyOf(page.url)) return
  const key = webSummaryKey(pageKeyOf(page.url))
  const asked = Date.now()
  const base: SummaryValue = { s: 'working', asked, t: page.title, c: 'cloud', by: 'Chrome', u: page.url }
  const { sync } = await chrome.storage.local.get('sync')
  // The answer is kept only if the same Feeder is still connected when it comes
  const putSummary = (v: SummaryValue) => send({ type: 'put-summary', key, v, conn: sync?.syncCode ?? '' })
  await putSummary(base)
  try {
    if (!page.text.trim()) throw new Error('This page has no text to summarise')
    if (!sync) throw new Error('Connect to Feeder first (below): summaries use Claude cloud through your Feeder sync')
    const keys = await deriveKeys(sync.syncCode, sync.secretKey)
    const res = await fetch(`${(sync.server || DEFAULT_SERVER).replace(/\/+$/, '')}/api/v2/summarise`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ account: keys.account, auth: keys.auth, system: ARTICLE_PROMPT, input: articleInput(page.title, page.text) }),
    })
    const j = (await res.json().catch(() => ({}))) as { text?: string; error?: string }
    if (!res.ok || typeof j.text !== 'string') throw new Error(j.error || `Claude cloud failed (${res.status})`)
    await putSummary({ ...base, s: 'done', via: 'cloud', text: j.text.trim(), at: Date.now() })
  } catch (e) {
    await putSummary({ ...base, s: 'failed', err: e instanceof Error ? e.message : String(e), at: Date.now() })
  }
}

function summaryHtml(): string {
  const s = data?.summary?.v
  if (!s) {
    return `<div class="empty"><p class="muted">No summary of this page yet.</p><button type="button" class="chip" data-act="summarise">${icon('summarize')} Summarise this page</button></div>`
  }
  if (s.s === 'working' || s.s === 'asked') {
    // An answer that never came (the panel was closed): ask again
    const stale = Date.now() - s.asked > 3 * 60_000
    return `<div class="vsum"><div class="vsum-head"><span class="spin" aria-hidden="true"></span><span class="vsum-title">${stale ? 'The summary didn’t finish' : 'Claude cloud is summarising…'}</span></div>${
      stale ? `<div class="vsum-actions"><button type="button" class="mf-btn" data-act="summarise">${icon('refresh')} Try again</button></div>` : ''
    }</div>`
  }
  if (s.s === 'failed') {
    return `<div class="vsum is-failed" role="alert"><div class="vsum-head">${icon('summarize')}<span class="vsum-title">Couldn't summarise</span></div><p class="vsum-note">${esc(s.err || 'Something went wrong.')}</p><div class="vsum-actions"><button type="button" class="mf-btn" data-act="summarise">${icon('refresh')} Try again</button></div></div>`
  }
  return `<div class="vsum"><div class="vsum-head">${icon('summarize')}<span class="vsum-title">Summary</span><span class="vsum-meta">${s.via === 'mac' ? 'Claude Code on your Mac' : 'Claude cloud'}${s.at ? ` · ${ago(s.at)}` : ''}</span></div>${markdown(
    s.text ?? '',
  )}<div class="vsum-actions"><button type="button" class="mf-ib" title="Copy the summary" aria-label="Copy the summary" data-act="copy-summary">${icon('copy')}</button><button type="button" class="mf-ib" title="Summarise again" aria-label="Summarise again" data-act="summarise">${icon('refresh')}</button></div></div>`
}

const matches = (h: { v: ListedHighlight['v']; url: string }) => {
  const q = query.trim().toLowerCase()
  return !q || `${h.v.text}\n${h.v.note}\n${h.v.title}\n${h.url}`.toLowerCase().includes(q)
}

/** What the switch shows: this page's, this site's or every site's highlights, searched. */
function scoped(): ListedHighlight[] {
  const url = tab?.url ? pageKeyOf(tab.url) : ''
  const site = siteOf(url)
  if (scope === 'page') return (data?.highlights ?? []).map((h) => ({ ...h, url })).filter(matches)
  return everything.filter((h) => (scope === 'all' || siteOf(h.url) === site) && matches(h))
}

function hlRow(h: { id: string; v: ListedHighlight['v'] }, num: number, url: string): string {
  return `<button type="button" class="hl" data-hl="${esc(h.id)}" data-url="${esc(url)}">${num ? `<span class="hl-n n-${h.v.color}">${num}</span>` : `<span class="hl-swatch hl-${h.v.color}"></span>`}<span class="hl-text">${esc(h.v.text)}${
    h.v.note ? `<span class="hl-note">${esc(h.v.note)}</span>` : ''
  }</span></button>`
}

function noteCard(h: { id: string; v: ListedHighlight['v'] }): string {
  return `<button type="button" class="pnote" data-note="${esc(h.id)}" title="Edit the note"><span class="pnote-label">Note on this page</span><span class="pnote-text">${esc(h.v.note)}</span></button>`
}

function noteBox(): string {
  if (noteEditing === null) return ''
  const editing = noteEditing ? data?.highlights.find((h) => h.id === noteEditing) : undefined
  return `<div class="pnote-box"><label class="pnote-label" for="note">Note on this page</label><textarea id="note" rows="3" placeholder="What do you think of this page?">${esc(editing?.v.note ?? '')}</textarea>
    <div class="row">${editing ? `<button type="button" class="mf-btn ghost danger" data-act="note-delete">Delete</button><span class="grow"></span>` : ''}<button type="button" class="mf-btn ghost" data-act="note-cancel">Cancel</button><button type="button" class="mf-btn primary" data-act="note-save">${editing ? 'Save' : 'Comment'}</button></div></div>`
}

function highlightsHtml(): string {
  const list = scoped()
  if (scope === 'page') {
    const notes = list.filter((h) => isPageNote(h.v))
    const hls = list.filter((h) => !isPageNote(h.v)).sort((a, b) => a.v.start - b.v.start)
    if (!notes.length && !hls.length && noteEditing === null) {
      return `<p class="muted pad">${query ? 'Nothing matches.' : 'Select text on the page to highlight it or add a comment, or add a note on the whole page.'}</p>`
    }
    // Numbers match the dots on the page: comments only, in page order
    let n = 0
    return `<div class="hls">${noteBox()}${notes.map(noteCard).join('')}${hls.map((h) => hlRow(h, h.v.note.trim() ? ++n : 0, h.url)).join('')}</div>`
  }
  if (!list.length) return `<p class="muted pad">${query ? 'Nothing matches.' : scope === 'site' ? 'No highlights on this site yet.' : 'No highlights on web pages yet.'}</p>`
  // Grouped by page, the page with the newest highlight first
  const pages = new Map<string, ListedHighlight[]>()
  for (const h of list) pages.set(h.url, [...(pages.get(h.url) ?? []), h])
  const here = tab?.url ? pageKeyOf(tab.url) : ''
  return `<div class="hls">${[...pages.entries()]
    .map(([url, hs]) => {
      let path = url
      try {
        const u = new URL(url)
        path = scope === 'all' ? `${siteOf(url)}${u.pathname === '/' ? '' : u.pathname}` : `${u.pathname}${u.search}`
      } catch {
        // keep the address
      }
      const title = hs[0].v.title || path
      const sorted = [...hs].sort((a, b) => (isPageNote(a.v) ? -1 : isPageNote(b.v) ? 1 : a.v.start - b.v.start))
      return `<div class="pg"><button type="button" class="pg-head" data-open="${esc(url)}"><span class="pg-title">${esc(title)}${url === here ? ' <span class="pg-here">this page</span>' : ''}</span><span class="pg-path">${esc(path)} · ${hs.length}</span></button>${sorted
        .map((h) => (isPageNote(h.v) ? `<div class="pnote small"><span class="pnote-label">Note</span><span class="pnote-text">${esc(h.v.note)}</span></div>` : hlRow(h, 0, url)))
        .join('')}</div>`
    })
    .join('')}</div>`
}

/** Highlights as Markdown, page by page, for Obsidian and notes. */
function markdownOf(list: ListedHighlight[]): string {
  const pages = new Map<string, ListedHighlight[]>()
  for (const h of list) pages.set(h.url, [...(pages.get(h.url) ?? []), h])
  const out: string[] = []
  for (const [url, hs] of pages) {
    out.push(`## [${(hs[0].v.title || url).replace(/[[\]]/g, '')}](${url.replace(/\(/g, '%28').replace(/\)/g, '%29')})`, '')
    const sorted = [...hs].sort((a, b) => (isPageNote(a.v) ? -1 : isPageNote(b.v) ? 1 : a.v.start - b.v.start))
    for (const h of sorted) {
      if (isPageNote(h.v)) out.push(`**Note:** ${h.v.note.trim()}`, '')
      else {
        out.push(`> ${h.v.text.trim().replace(/\n+/g, '\n> ')}`, '')
        if (h.v.note.trim()) out.push(h.v.note.trim(), '')
      }
    }
  }
  return out.join('\n').trim() + '\n'
}

function scopeName(): string {
  const site = tab?.url ? siteOf(tab.url) : ''
  return scope === 'page' ? tab?.title || site : scope === 'site' ? site : 'All sites'
}

function toolsHtml(): string {
  const url = tab?.url ? pageKeyOf(tab.url) : ''
  const site = siteOf(url)
  const counts = { page: data?.highlights.length ?? 0, site: everything.filter((h) => siteOf(h.url) === site).length, all: everything.length }
  const seg = (s: Scope, label: string) => `<button type="button" role="tab" class="seg${scope === s ? ' on' : ''}" aria-selected="${scope === s}" data-scope="${s}">${label}${counts[s] ? ` <span class="seg-n">${counts[s]}</span>` : ''}</button>`
  const hidden = hiddenSites.includes(site)
  return `<div class="tools">
    <div class="segs" role="tablist" aria-label="Show highlights from">${seg('page', 'This page')}${seg('site', 'This site')}${seg('all', 'All sites')}</div>
    <div class="tool-row">
      <label class="search">${icon('search', 16)}<input id="q" type="search" placeholder="Search highlights and notes" aria-label="Search highlights and notes" value="${esc(query)}" /></label>
      <button type="button" class="mf-ib" title="Note on this page" aria-label="Note on this page" data-act="note-new">${icon('note')}</button>
      <button type="button" class="mf-ib${hidden ? ' on' : ''}" title="${hidden ? `Show comments on ${esc(site)}` : `Hide comments on ${esc(site)}`}" aria-label="${hidden ? 'Show' : 'Hide'} comments on this site" aria-pressed="${hidden}" data-act="hide">${icon(hidden ? 'eyeOff' : 'eye')}</button>
      <span class="menu-wrap"><button type="button" class="mf-ib${exportOpen ? ' on' : ''}" title="Copy or download as Markdown" aria-label="Copy or download as Markdown" aria-expanded="${exportOpen}" data-act="export">${icon('download')}</button>${
        exportOpen
          ? `<div class="menu" role="menu"><button type="button" role="menuitem" data-act="md-copy">Copy ${scope === 'page' ? 'this page' : scope === 'site' ? 'this site' : 'all sites'} as Markdown</button><button type="button" role="menuitem" data-act="md-download">Download as .md file</button></div>`
          : ''
      }</span>
    </div>
    ${hidden ? `<p class="hidden-note">Comments are hidden on ${esc(site)}. <button type="button" class="linkish" data-act="hide">Show them</button></p>` : ''}
    ${flash ? `<p class="flash" role="status">${esc(flash)}</p>` : ''}
  </div>`
}

function footHtml(): string {
  if (!info?.connected) {
    return `<div class="connect">
      <p><strong>Connect to your Feeder</strong> so highlights and summaries save to Feeder and show on all your devices.</p>
      <p>In Feeder, open Settings › Sync › Add a device, copy the link, and paste it here.</p>
      <input id="link" type="text" placeholder="https://feederapp.nononsenseapps.com/sync/join?…" aria-label="Add-device link" autocomplete="off" spellcheck="false" />
      <details><summary>Sync server</summary><input id="server" type="url" value="${esc(info?.server ?? DEFAULT_SERVER)}" aria-label="Sync server" /></details>
      ${connectError ? `<p class="err-text">${esc(connectError)}</p>` : ''}
      <div class="row"><button type="button" class="mf-btn primary" data-act="connect" ${busy ? 'disabled' : ''}>${busy ? 'Connecting…' : 'Connect'}</button></div>
    </div>`
  }
  const state = info.syncing ? 'Syncing…' : info.lastError ? 'Sync failed' : info.lastSyncAt ? `Synced with Feeder ${ago(info.lastSyncAt)}` : 'Connected to Feeder'
  return `<div class="status"><span class="dot${info.lastError ? ' err' : ''}"></span><span class="grow">${esc(state)}</span>
    <button type="button" class="mf-ib" title="Sync now" aria-label="Sync now" data-act="sync">${icon('sync')}</button></div>
    ${info.lastError ? `<p class="err-text">${esc(info.lastError)}</p>` : ''}
    <div class="row"><button type="button" class="mf-btn ghost" data-act="disconnect">Disconnect</button></div>`
}

function render() {
  const keepLink = (document.getElementById('link') as HTMLInputElement | null)?.value ?? ''
  const keepServer = (document.getElementById('server') as HTMLInputElement | null)?.value
  const keepFocus = document.activeElement?.id
  const head = `<header class="head"><img class="logo" src="icon-48.png" alt="" /><h1>Feeder</h1></header>`
  if (!tab || !isWebPage(tab.url)) {
    app.innerHTML = `${head}<p class="muted nopage">Open a web page to highlight it, comment on it or get a summary.</p><footer class="foot">${footHtml()}</footer>`
  } else {
    let site = ''
    try {
      site = new URL(tab.url!).hostname.replace(/^www\./, '')
    } catch {
      // keep empty
    }
    app.innerHTML = `${head}
      <div class="page"><p class="page-title">${esc(tab.title || site)}</p><div class="page-site">${esc(site)}</div></div>
      <div class="listen" role="group" aria-label="Read aloud">
        <button type="button" class="mf-btn primary" data-act="speech-page" title="Read this page aloud with a natural voice">${icon('listen')}Listen</button>
        <button type="button" class="mf-btn" data-act="speech-speed" title="Speed read: one word at a time">${icon('speed')}Speed read</button>
        <button type="button" class="mf-btn" data-act="speech-fast" title="Fast read: bold the start of every word (again to turn off)">${icon('bold')}Fast read</button>
      </div>
      ${scope === 'page' && !query ? `<div class="section-head"><h2>Summary</h2></div>${summaryHtml()}` : ''}
      <div class="section-head"><h2>Highlights</h2></div>
      ${toolsHtml()}
      ${highlightsHtml()}
      <footer class="foot">${footHtml()}</footer>`
  }
  const q = document.getElementById('q') as HTMLInputElement | null
  if (q && keepFocus === 'q') {
    q.focus()
    q.setSelectionRange(q.value.length, q.value.length)
  }
  const note = document.getElementById('note') as HTMLTextAreaElement | null
  if (note && keepFocus !== 'q') note.focus()
  const link = document.getElementById('link') as HTMLInputElement | null
  if (link) link.value = keepLink
  const server = document.getElementById('server') as HTMLInputElement | null
  if (server && keepServer !== undefined) server.value = keepServer
}

function showFlash(text: string) {
  flash = text
  render()
  window.setTimeout(() => {
    if (flash !== text) return
    flash = ''
    render()
  }, 2500)
}

/** Opens a highlight's page in a new tab, scrolled to its words (Chrome's text fragments). */
function openPage(url: string, text?: string) {
  const words = text?.trim().split(/\s+/).slice(0, 8).join(' ')
  void chrome.tabs.create({ url: words ? `${url}#:~:text=${encodeURIComponent(words)}` : url })
}

async function saveNote() {
  const text = (document.getElementById('note') as HTMLTextAreaElement | null)?.value.trim() ?? ''
  if (!tab?.url || noteEditing === null) return
  const existing = noteEditing ? data?.highlights.find((h) => h.id === noteEditing) : undefined
  if (!text) {
    noteEditing = null
    render()
    return
  }
  const url = pageKeyOf(tab.url)
  const v = existing
    ? { ...existing.v, note: text }
    : { item: webItemId(url), title: tab.title?.trim() || siteOf(url), link: url, feed: siteOf(url), image: null, text: tab.title?.trim() || url, start: -1, prefix: '', color: 'green' as const, note: text, createdAt: Date.now() }
  noteEditing = null
  await send({ type: 'save-highlight', id: existing?.id ?? crypto.randomUUID(), v }).catch((e) => showFlash(`Couldn’t save: ${e instanceof Error ? e.message : e}`))
  await refresh()
}

app.addEventListener('input', (e) => {
  const t = e.target as HTMLInputElement
  if (t.id !== 'q') return
  query = t.value
  render()
})
app.addEventListener('keydown', (e) => {
  const t = e.target as HTMLElement
  if (t.id === 'note' && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void saveNote()
  if (t.id === 'note' && e.key === 'Escape') {
    noteEditing = null
    render()
  }
})

app.addEventListener('click', async (e) => {
  const el = (e.target as Element).closest<HTMLElement>('[data-act], [data-hl], [data-scope], [data-open], [data-note]')
  if (!el) {
    if (exportOpen) {
      exportOpen = false
      render()
    }
    return
  }
  if (el.dataset.scope) {
    scope = el.dataset.scope as Scope
    exportOpen = false
    await chrome.storage.local.set({ panelScope: scope })
    render()
    return
  }
  if (el.dataset.note) {
    noteEditing = el.dataset.note
    render()
    return
  }
  if (el.dataset.open) {
    openPage(el.dataset.open)
    return
  }
  if (el.dataset.hl && tab) {
    const url = el.dataset.url ?? ''
    const here = tab.url ? pageKeyOf(tab.url) : ''
    if (!url || url === here) {
      await chrome.tabs.sendMessage(tab.id, { type: 'scroll-to', id: el.dataset.hl } satisfies PageMessage).catch(() => undefined)
    } else {
      const h = everything.find((x) => x.id === el.dataset.hl)
      openPage(url, h?.v.text)
    }
    return
  }
  switch (el.dataset.act) {
    case 'speech-page':
    case 'speech-speed':
    case 'speech-fast': {
      // Read aloud lives in the service worker (speech-bg.js): it puts speech.js into the page.
      // 'toggle' reads the selection if there is one, else the page, and pauses when reading.
      const mode = el.dataset.act === 'speech-page' ? 'toggle' : el.dataset.act === 'speech-speed' ? 'speed-read' : 'fast-read'
      if (tab) await chrome.runtime.sendMessage({ target: 'speech-start', tabId: tab.id, mode }).catch(() => undefined)
      return
    }
    case 'note-new':
      scope = 'page'
      query = ''
      noteEditing = ''
      render()
      return
    case 'note-cancel':
      noteEditing = null
      render()
      return
    case 'note-save':
      await saveNote()
      return
    case 'note-delete':
      if (noteEditing && confirm('Delete this note?')) {
        await send({ type: 'delete-highlight', id: noteEditing }).catch(() => undefined)
        noteEditing = null
        await refresh()
      }
      return
    case 'hide': {
      const site = tab?.url ? siteOf(tab.url) : ''
      if (!site) return
      const next = hiddenSites.includes(site) ? hiddenSites.filter((x) => x !== site) : [...hiddenSites, site]
      hiddenSites = next
      await chrome.storage.local.set({ [HIDDEN_SITES]: next })
      render()
      return
    }
    case 'export':
      exportOpen = !exportOpen
      render()
      return
    case 'md-copy':
    case 'md-download': {
      exportOpen = false
      const list = scoped()
      if (!list.length) {
        showFlash('Nothing to copy here')
        return
      }
      const title = `Feeder highlights · ${scopeName()}`
      const md = `# ${title}\n\n${markdownOf(list)}`
      if (el.dataset.act === 'md-copy') {
        await navigator.clipboard.writeText(md).then(
          () => showFlash(`Copied ${list.length} as Markdown`),
          () => showFlash('Couldn’t copy'),
        )
      } else {
        const a = document.createElement('a')
        a.href = URL.createObjectURL(new Blob([md], { type: 'text/markdown' }))
        a.download = `${title.replace(/[^\w .·-]+/g, ' ').replace(/\s+/g, ' ').trim()}.md`
        a.click()
        window.setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
        showFlash(`Downloaded ${list.length} as Markdown`)
      }
      return
    }
    case 'summarise':
      void summarise()
      return
    case 'copy-summary': {
      const s = data?.summary?.v
      if (s?.text) await navigator.clipboard.writeText(`# ${s.t}\n\n${s.text}`).catch(() => undefined)
      return
    }
    case 'sync':
      info = info ? { ...info, syncing: true } : info
      render()
      await send({ type: 'sync-now' }).catch(() => undefined)
      await refresh()
      return
    case 'disconnect':
      if (!confirm('Disconnect from Feeder? Highlights stay in Feeder; this browser forgets them until you connect again.')) return
      await send({ type: 'disconnect' }).catch(() => undefined)
      await refresh()
      return
    case 'connect': {
      const link = (document.getElementById('link') as HTMLInputElement).value
      const server = (document.getElementById('server') as HTMLInputElement | null)?.value.trim() || DEFAULT_SERVER
      busy = true
      connectError = ''
      render()
      try {
        await send({ type: 'connect', link, server })
        ;(document.getElementById('link') as HTMLInputElement | null)?.setAttribute('value', '')
      } catch (err) {
        connectError = err instanceof Error ? err.message : String(err)
      }
      busy = false
      await refresh()
      return
    }
  }
})

chrome.runtime.onMessage.addListener((msg: { type?: string }) => {
  if (msg?.type === CHANGED) void refresh()
})
chrome.tabs.onActivated.addListener(() => void refresh())
chrome.tabs.onUpdated.addListener((id: number, change: { status?: string; title?: string; url?: string }) => {
  if (id === tab?.id && (change.status === 'complete' || change.title || change.url)) void refresh()
})
chrome.windows?.onFocusChanged.addListener(() => void refresh())
// "2 min ago" stays true
window.setInterval(() => {
  if (!document.querySelector('input:focus, textarea:focus')) render()
}, 60_000)
void refresh()
