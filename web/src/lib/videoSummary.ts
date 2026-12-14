/**
 * Summarise a YouTube video from its transcript, the way "Learn with" explains a task in
 * Ashish's Checkvist app: a patient tutor, big picture first, then the parts and how they
 * connect, with [m:ss] times that jump the video there.
 *
 * Two Claudes (Settings › Summaries, `videoSummaryClaude`):
 *  - local (default): Claude Code on the Mac (`claude -p` through /api/brief/claude, the same
 *    call the Morning brief uses). In the Mac app it runs right away; anywhere else (a browser,
 *    the phone) the summary is asked for over sync and the Mac app makes it (macBrief.ts).
 *  - cloud: Claude through this app's backend (POST /api/v2/summarise, server/summarise.ts),
 *    proved with the sync account, so it works from any device without the Mac.
 *
 * A summary is synced (kind "ytsum", key = video id), so it is made once for every device.
 * Same shape on Android (model/videosummary/VideoSummaries.kt).
 */
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getKv, setKv } from './db'
import { deviceName } from './device'
import type { TranscriptCue } from './transcriptFormats'

export const YTSUM_KIND = 'ytsum'
export const YTSUMS_KEY = 'ytsums'
/** An ask nobody picked up for this long (Mac app closed for days) stops showing "waiting". */
export const STALE_ASK_MS = 2 * 86400_000
/** "working" this old means the app that took it was closed mid-way: it is picked up again. */
export const STALE_WORK_MS = 15 * 60_000
/** About 4 hours of captions; longer transcripts are cut (the end says so). */
export const MAX_TRANSCRIPT_CHARS = 200_000

export const SUMMARY_PROMPT = [
  'You are a patient tutor. The person wants to learn what this YouTube video teaches, from its transcript.',
  'Each line of the transcript starts with its time as [m:ss].',
  'Start with the big picture in a sentence or two: what the video is about and its main point.',
  'Then go through its main parts in order and show how they connect. Start each part with the [m:ss] where it begins,',
  'and give a concrete example from the video where it helps. Use plain words and define jargon the first time it appears.',
  'Skip sponsor reads, intros and requests to like or subscribe. Captions can mishear words, so fix obvious mistakes',
  "quietly and never add claims the video doesn't make.",
  'End with **Key takeaways**: 3 to 5 bullets.',
  'Write Markdown: short paragraphs, bullets for lists. Keep it focused: about 150 to 400 words, and up to 600 for videos',
  'over 30 minutes.',
].join(' ')

/** Articles get the same summary (Learn-style), keyed "a:<item id>" in the same store. */
export const ARTICLE_PROMPT = [
  'You are a patient tutor. The person wants to learn what this article says, from its text.',
  'Start with the big picture in a sentence or two: what the article is about and its main point.',
  'Then go through its main parts in order and show how they connect, with a concrete example from the article where it helps.',
  'Use plain words and define jargon the first time it appears. Skip ads, newsletter plugs and links to other stories.',
  "Never add claims the article doesn't make. End with **Key takeaways**: 3 to 5 bullets.",
  'Write Markdown: short paragraphs, bullets for lists. Keep it focused: about 150 to 350 words, shorter for short articles.',
].join(' ')
export const MAX_ARTICLE_CHARS = 60_000
export const articleKey = (itemId: string) => `a:${itemId}`
export const isArticleKey = (key: string) => key.startsWith('a:')

/** Ebook pages: what this page says, for someone partway through the book. Keyed "p:<book id>:<page CFI>". */
export const PAGE_PROMPT = [
  'You are a patient tutor helping someone read a book. They are on the page below and want to understand it.',
  'Start with a sentence on what happens or what is argued on this page.',
  'Then explain the parts that need it: who the people are, what places, events, terms or references mean, and how it connects to what the book has been saying, as far as this page shows.',
  'Use plain words. Never reveal anything from later in the book.',
  'Write Markdown: short paragraphs, bullets where they help. Keep it short: about 80 to 200 words.',
].join(' ')
export const MAX_PAGE_CHARS = 20_000
export const pageKey = (bookId: string, cfi: string) => `p:${bookId}:${cfi}`
export const isPageKey = (key: string) => key.startsWith('p:')
/** ZIM pages: keyed "z:" + the page's highlight item id (zim:<book>:<path>); the text travels with a phone's ask */
export const zimKey = (zimItemId: string) => `z:${zimItemId}`
export const isZimKey = (key: string) => key.startsWith('z:')
export const MAX_ZIM_SRC_CHARS = 40_000
export function pageInput(title: string, text: string): string {
  const t = text.replace(/\s+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_PAGE_CHARS)
  return `<book>${title.trim() || 'Book'}</book>\n\n<page>\n${t}\n</page>`
}

export type SummaryState = 'asked' | 'working' | 'done' | 'failed'
export type SummaryClaude = 'local' | 'cloud'

export interface SummaryValue {
  s: SummaryState
  /** When it was asked for (epoch ms); a newer ask replaces an older one. */
  asked: number
  /** The video's title, for the prompt and for the Mac to show */
  t: string
  /** Which Claude was asked */
  c: SummaryClaude
  /** Device name that asked */
  by?: string
  /** "mac" (Claude Code on the Mac) or "cloud" */
  via?: 'mac' | 'cloud'
  /** The summary, Markdown */
  text?: string
  err?: string
  /** When it was written */
  at?: number
  /** An article's link, so the Mac can read it (articles only) */
  u?: string
  /** An ebook page's own text, kept only until the Mac has summarised it (pages only) */
  src?: string
}

export interface StoredSummary {
  v: SummaryValue
  ts: number
}

const isState = (s: unknown): s is SummaryState => s === 'asked' || s === 'working' || s === 'done' || s === 'failed'

/** A record from sync, checked; null when it isn't one this version understands. */
export function summaryFromValue(v: unknown): SummaryValue | null {
  if (!v || typeof v !== 'object') return null
  const r = v as Record<string, unknown>
  if (!isState(r.s)) return null
  const out: SummaryValue = {
    s: r.s,
    asked: typeof r.asked === 'number' ? r.asked : 0,
    t: typeof r.t === 'string' ? r.t : '',
    c: r.c === 'cloud' ? 'cloud' : 'local',
  }
  if (typeof r.by === 'string') out.by = r.by
  if (r.via === 'mac' || r.via === 'cloud') out.via = r.via
  if (typeof r.text === 'string') out.text = r.text
  if (typeof r.err === 'string') out.err = r.err
  if (typeof r.at === 'number') out.at = r.at
  if (typeof r.u === 'string') out.u = r.u
  if (typeof r.src === 'string') out.src = r.src
  return out
}

/** Waiting for the Mac: asked (not too long ago), or taken by an app that was closed mid-way. */
export function needsMac(v: SummaryValue | undefined, now = Date.now()): boolean {
  if (!v || v.c !== 'local') return false
  if (v.s === 'asked') return now - v.asked < STALE_ASK_MS
  if (v.s === 'working') return now - (v.at ?? v.asked) > STALE_WORK_MS && now - v.asked < STALE_ASK_MS
  return false
}

// ---------------------------------------------------------------------------------------------
// The transcript as Claude reads it

/** 75 000 ms → "1:15", 3 723 000 → "1:02:03" */
export function stamp(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

/** "[1:02:03]" or "[1:15]" → ms; null when it isn't a time. */
export function parseStamp(text: string): number | null {
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{2})$/.exec(text.trim())
  if (!m) return null
  return ((Number(m[1] ?? 0) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000
}

/** One line per cue, "[m:ss] text", repeated lines (rolling auto-captions) dropped. */
export function transcriptText(cues: readonly Pick<TranscriptCue, 'startMs' | 'text'>[], max = MAX_TRANSCRIPT_CHARS): string {
  const lines: string[] = []
  let size = 0
  let last = ''
  for (const c of cues) {
    const text = c.text.replace(/\s+/g, ' ').trim()
    if (!text || text === last) continue
    last = text
    const line = `[${stamp(c.startMs)}] ${text}`
    if (size + line.length + 1 > max) {
      lines.push('[The rest of the transcript was cut: it is too long.]')
      break
    }
    lines.push(line)
    size += line.length + 1
  }
  return lines.join('\n')
}

/** The message Claude gets with SUMMARY_PROMPT as its instructions. */
export function summaryInput(title: string, transcript: string): string {
  return `<title>${title.trim() || 'YouTube video'}</title>\n\n<transcript>\n${transcript}\n</transcript>`
}

/** For `claude -p`, which takes one prompt: instructions, then the video. */
export function localPrompt(title: string, transcript: string): string {
  return `${SUMMARY_PROMPT}\n\n${summaryInput(title, transcript)}`
}

export function articleInput(title: string, text: string): string {
  const t = text.replace(/\n{3,}/g, '\n\n').trim()
  const body = t.length > MAX_ARTICLE_CHARS ? `${t.slice(0, MAX_ARTICLE_CHARS)}\n[The rest of the article was cut: it is too long.]` : t
  return `<title>${title.trim() || 'Article'}</title>\n\n<article>\n${body}\n</article>`
}

// ---------------------------------------------------------------------------------------------
// Store (kv "ytsums": video id → { v, ts }, like briefs)

export async function loadSummaries(): Promise<Record<string, StoredSummary>> {
  return getKv<Record<string, StoredSummary>>(YTSUMS_KEY, {})
}

export function useVideoSummary(videoId: string): StoredSummary | undefined {
  return useLiveQuery(async () => (await loadSummaries())[videoId], [videoId])
}

function syncSoon() {
  void import('./sync2').then((m) => m.syncNow()).catch(() => undefined)
}

/** Writes a summary asked for or made here; it goes to other devices with the next sync. */
export async function putSummary(videoId: string, v: SummaryValue, now = Date.now(), sync = true): Promise<StoredSummary> {
  let stored: StoredSummary = { v, ts: now }
  await db.transaction('rw', db.kv, async () => {
    const all = await loadSummaries()
    stored = { v, ts: Math.max(now, (all[videoId]?.ts ?? 0) + 1) }
    await setKv(YTSUMS_KEY, { ...all, [videoId]: stored })
  })
  if (sync) syncSoon()
  return stored
}

/** A summary from another device, kept when newer. */
export async function applyRemoteSummary(videoId: string, v: unknown, ts: number): Promise<boolean> {
  const sum = summaryFromValue(v)
  if (!sum) return false
  let changed = false
  await db.transaction('rw', db.kv, async () => {
    const all = await loadSummaries()
    if ((all[videoId]?.ts ?? 0) >= ts) return
    await setKv(YTSUMS_KEY, { ...all, [videoId]: { v: sum, ts } })
    changed = true
  })
  return changed
}

// ---------------------------------------------------------------------------------------------
// Making one

const appHeaders = { 'x-feeder-app': '1' }

let macClaude: Promise<boolean> | null = null
/** True in the Mac app with Claude Code installed (the Morning brief's check). */
export function claudeCodeHere(): Promise<boolean> {
  macClaude ??= fetch('/api/brief/status', { headers: appHeaders })
    .then((r) => (r.ok ? (r.json() as Promise<{ available?: boolean }>) : null))
    .then((j) => !!j?.available)
    .catch(() => false)
  return macClaude
}

/** For tests */
export function resetClaudeCodeCheck() {
  macClaude = null
}

/** `claude -p` on this Mac (Mac app only). */
export async function askClaudeCode(prompt: string): Promise<string> {
  const res = await fetch('/api/brief/claude', {
    method: 'POST',
    headers: { ...appHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({ prompt }),
  })
  const j = (await res.json().catch(() => ({}))) as { text?: string; error?: string }
  if (!res.ok || typeof j.text !== 'string') throw new Error(j.error || `Claude Code failed (${res.status})`)
  return j.text
}

/** Claude cloud through this app's backend, proved with the sync account. */
export async function askClaudeCloud(system: string, input: string): Promise<string> {
  const { getSyncState, deriveKeys } = await import('./sync2')
  const state = await getSyncState()
  if (!state) throw new Error('Claude cloud needs Sync turned on (Settings › Sync)')
  const keys = await deriveKeys(state.syncCode, state.secretKey)
  const { apiHeaders } = await import('./api')
  const res = await fetch('/api/v2/summarise', {
    method: 'POST',
    headers: apiHeaders({ 'content-type': 'application/json' }),
    body: JSON.stringify({ account: keys.account, auth: keys.auth, system, input }),
  })
  const j = (await res.json().catch(() => ({}))) as { text?: string; error?: string }
  if (!res.ok || typeof j.text !== 'string') throw new Error(j.error || `Claude cloud failed (${res.status})`)
  return j.text
}

/**
 * Summarise a video with the chosen Claude. Writes "working" then "done"/"failed", or "asked"
 * when the Mac has to make it. Resolves once that is written.
 */
export async function summariseVideo(videoId: string, title: string, cues: readonly TranscriptCue[], claude: SummaryClaude, now = Date.now()): Promise<void> {
  const by = deviceName()
  const base: SummaryValue = { s: 'working', asked: now, t: title, c: claude, ...(by ? { by } : {}) }
  const transcript = transcriptText(cues)
  if (claude === 'local' && !(await claudeCodeHere())) {
    // Not the Mac app: the Mac makes it from its own copy of the captions
    await putSummary(videoId, { ...base, s: 'asked' })
    return
  }
  if (!transcript) {
    await putSummary(videoId, { ...base, s: 'failed', err: 'This video has no transcript to summarise', at: Date.now() })
    return
  }
  await putSummary(videoId, { ...base, at: now }, now, claude === 'cloud')
  try {
    const text = claude === 'cloud' ? await askClaudeCloud(SUMMARY_PROMPT, summaryInput(title, transcript)) : await askClaudeCode(localPrompt(title, transcript))
    await putSummary(videoId, { ...base, s: 'done', via: claude === 'cloud' ? 'cloud' : 'mac', text: text.trim(), at: Date.now() })
  } catch (e) {
    await putSummary(videoId, { ...base, s: 'failed', err: e instanceof Error ? e.message : String(e), at: Date.now() })
  }
}

/** Summarise an ebook page (its text as shown) with the chosen Claude. The Mac gets the text with the ask. */
export function summarisePage(bookId: string, cfi: string, title: string, text: string, claude: SummaryClaude, now = Date.now()): Promise<void> {
  return summariseShownText(pageKey(bookId, cfi), title, text, claude, PAGE_PROMPT, pageInput, MAX_PAGE_CHARS, now)
}

/** Summarise the ZIM page that's open (its text as shown), like an article. The Mac gets the text with the ask. */
export function summariseZimPage(zimItemId: string, title: string, text: string, claude: SummaryClaude, now = Date.now()): Promise<void> {
  return summariseShownText(zimKey(zimItemId), title, text, claude, ARTICLE_PROMPT, articleInput, MAX_ZIM_SRC_CHARS, now)
}

async function summariseShownText(
  key: string,
  title: string,
  text: string,
  claude: SummaryClaude,
  prompt: string,
  input: (title: string, text: string) => string,
  maxSrc: number,
  now: number,
): Promise<void> {
  const by = deviceName()
  const base: SummaryValue = { s: 'working', asked: now, t: title, c: claude, ...(by ? { by } : {}) }
  if (!text.trim()) {
    await putSummary(key, { ...base, s: 'failed', err: 'This page has no text to summarise', at: Date.now() })
    return
  }
  if (claude === 'local' && !(await claudeCodeHere())) {
    await putSummary(key, { ...base, s: 'asked', src: text.slice(0, maxSrc) })
    return
  }
  await putSummary(key, { ...base, at: now }, now, claude === 'cloud')
  try {
    const answer = claude === 'cloud' ? await askClaudeCloud(prompt, input(title, text)) : await askClaudeCode(`${prompt}\n\n${input(title, text)}`)
    await putSummary(key, { ...base, s: 'done', via: claude === 'cloud' ? 'cloud' : 'mac', text: answer.trim(), at: Date.now() })
  } catch (e) {
    await putSummary(key, { ...base, s: 'failed', err: e instanceof Error ? e.message : String(e), at: Date.now() })
  }
}

/** Summarise an article (its full text, else the feed's text) with the chosen Claude. */
export async function summariseArticle(itemId: string, title: string, link: string | null, text: string, claude: SummaryClaude, now = Date.now()): Promise<void> {
  const key = articleKey(itemId)
  const by = deviceName()
  const base: SummaryValue = { s: 'working', asked: now, t: title, c: claude, ...(by ? { by } : {}), ...(link ? { u: link } : {}) }
  if (claude === 'local' && !(await claudeCodeHere())) {
    await putSummary(key, { ...base, s: 'asked' })
    return
  }
  if (!text.trim()) {
    await putSummary(key, { ...base, s: 'failed', err: 'This article has no text to summarise', at: Date.now() })
    return
  }
  await putSummary(key, { ...base, at: now }, now, claude === 'cloud')
  try {
    const input = articleInput(title, text)
    const answer = claude === 'cloud' ? await askClaudeCloud(ARTICLE_PROMPT, input) : await askClaudeCode(`${ARTICLE_PROMPT}\n\n${input}`)
    await putSummary(key, { ...base, s: 'done', via: claude === 'cloud' ? 'cloud' : 'mac', text: answer.trim(), at: Date.now() })
  } catch (e) {
    await putSummary(key, { ...base, s: 'failed', err: e instanceof Error ? e.message : String(e), at: Date.now() })
  }
}

/**
 * Mac app: makes the summaries other devices asked Claude Code for, from the captions yt-dlp
 * gets here. Called from the Morning brief's loop (macBrief.ts).
 */
export async function makeAskedSummaries(
  loadCues: (videoId: string) => Promise<TranscriptCue[]>,
  loadArticle: (itemId: string, title: string, link: string | null) => Promise<string> = async () => '',
  now = Date.now(),
): Promise<number> {
  let made = 0
  for (const [id, sum] of Object.entries(await loadSummaries())) {
    if (!needsMac(sum.v, now)) continue
    const asked = sum.v
    const base: SummaryValue = { ...asked, s: 'working', at: Date.now() }
    delete base.err
    delete base.text
    await putSummary(id, base)
    const stillAsked = async () => (await loadSummaries())[id]?.v.asked === asked.asked
    try {
      let text: string
      if (isPageKey(id)) {
        if (!asked.src?.trim()) throw new Error('This page has no text to summarise')
        text = await askClaudeCode(`${PAGE_PROMPT}\n\n${pageInput(asked.t, asked.src)}`)
      } else if (isZimKey(id)) {
        if (!asked.src?.trim()) throw new Error('This page has no text to summarise')
        text = await askClaudeCode(`${ARTICLE_PROMPT}\n\n${articleInput(asked.t, asked.src)}`)
      } else if (isArticleKey(id)) {
        const body = await loadArticle(id.slice(2), asked.t, asked.u ?? null)
        if (!body.trim()) throw new Error('Couldn’t read this article')
        text = await askClaudeCode(`${ARTICLE_PROMPT}\n\n${articleInput(asked.t, body)}`)
      } else {
        const transcript = transcriptText(await loadCues(id))
        if (!transcript) throw new Error('This video has no captions to summarise')
        text = await askClaudeCode(localPrompt(asked.t, transcript))
      }
      if (!(await stillAsked())) continue
      const done: SummaryValue = { ...base, s: 'done', via: 'mac', text: text.trim(), at: Date.now() }
      delete done.src // the page's text isn't needed once it's summarised
      await putSummary(id, done)
      made++
    } catch (e) {
      if (!(await stillAsked())) continue
      await putSummary(id, { ...base, s: 'failed', err: e instanceof Error ? e.message : String(e), at: Date.now() })
    }
  }
  return made
}
