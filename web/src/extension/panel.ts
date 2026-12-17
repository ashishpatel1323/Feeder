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
import { CHANGED, DEFAULT_SERVER, pageKeyOf, webSummaryKey, type Message, type PageData, type PageMessage, type SummaryValue, type SyncInfo } from './shared'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
declare const chrome: any

const ICONS = {
  summarize:
    'M7.5 5.6 10 7 8.6 4.5 10 2 7.5 3.4 5 2l1.4 2.5L5 7l2.5-1.4m12 9.8L17 14l1.4 2.5L17 19l2.5-1.4L22 19l-1.4-2.5L22 14l-2.5 1.4M22 2l-2.5 1.4L17 2l1.4 2.5L17 7l2.5-1.4L22 7l-1.4-2.5L22 2m-7.63 5.29a.996.996 0 0 0-1.41 0L1.29 18.96a.996.996 0 0 0 0 1.41l2.34 2.34c.39.39 1.02.39 1.41 0L16.7 11.05a.996.996 0 0 0 0-1.41l-2.33-2.35m-1.03 5.49-2.12-2.12 2.44-2.44 2.12 2.12-2.44 2.44Z',
  refresh: 'M17.65 6.35A7.96 7.96 0 0 0 12 4a8 8 0 0 0-8 8 8 8 0 0 0 8 8c3.73 0 6.84-2.55 7.73-6h-2.08A5.99 5.99 0 0 1 12 18a6 6 0 0 1-6-6 6 6 0 0 1 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35Z',
  copy: 'M19 21H8V7h11m0-2H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2m-3-4H4a2 2 0 0 0-2 2v14h2V3h12V1Z',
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
  if (n !== refreshes) return
  tab = t
  info = i
  data = d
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

function highlightsHtml(): string {
  const hls = [...(data?.highlights ?? [])].sort((a, b) => a.v.start - b.v.start)
  if (!hls.length) return `<p class="muted pad">Select text on the page to highlight it or add a comment.</p>`
  // Numbers match the dots on the page: comments only, in page order
  let n = 0
  return `<div class="hls">${hls
    .map((h) => {
      const num = h.v.note.trim() ? ++n : 0
      return `<button type="button" class="hl" data-hl="${esc(h.id)}">${num ? `<span class="hl-n n-${h.v.color}">${num}</span>` : `<span class="hl-swatch hl-${h.v.color}"></span>`}<span class="hl-text">${esc(h.v.text)}${
        h.v.note ? `<span class="hl-note">${esc(h.v.note)}</span>` : ''
      }</span></button>`
    })
    .join('')}</div>`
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
    const count = data?.highlights.length ?? 0
    app.innerHTML = `${head}
      <div class="page"><p class="page-title">${esc(tab.title || site)}</p><div class="page-site">${esc(site)}</div></div>
      <div class="section-head"><h2>This page</h2></div>
      ${summaryHtml()}
      <div class="section-head"><h2>Highlights <span class="count">${count || ''}</span></h2></div>
      ${highlightsHtml()}
      <footer class="foot">${footHtml()}</footer>`
  }
  const link = document.getElementById('link') as HTMLInputElement | null
  if (link) link.value = keepLink
  const server = document.getElementById('server') as HTMLInputElement | null
  if (server && keepServer !== undefined) server.value = keepServer
}

app.addEventListener('click', async (e) => {
  const el = (e.target as Element).closest<HTMLElement>('[data-act], [data-hl]')
  if (!el) return
  if (el.dataset.hl && tab) {
    await chrome.tabs.sendMessage(tab.id, { type: 'scroll-to', id: el.dataset.hl } satisfies PageMessage).catch(() => undefined)
    return
  }
  switch (el.dataset.act) {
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
  if (!document.querySelector('input:focus')) render()
}, 60_000)
void refresh()
