import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handleSync2, MemoryStore } from '../../../server/sync2'
import { handleSummarise } from '../../../server/summarise'
import { db } from '../db'
import { deriveKeys, joinSync, syncNow } from '../sync2'
import {
  applyRemoteSummary,
  loadSummaries,
  makeAskedSummaries,
  summariseArticle,
  ARTICLE_PROMPT,
  summarisePage,
  summariseZimPage,
  PAGE_PROMPT,
  needsMac,
  parseStamp,
  putSummary,
  resetClaudeCodeCheck,
  stamp,
  summariseVideo,
  summaryFromValue,
  SUMMARY_PROMPT,
  transcriptText,
  type SummaryValue,
} from '../videoSummary'

const CODE = 'ab'.repeat(32)
const KEY = 'AAECAwQFBgcICQoLDA0ODw==:AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8='
const cues = [
  { startMs: 0, endMs: 2000, text: "I've never done this before" },
  { startMs: 2000, endMs: 4000, text: "I've never done this before" },
  { startMs: 75_000, endMs: 77_000, text: 'to talk about\n the iPhone Duo' },
  { startMs: 3_723_000, endMs: 3_725_000, text: 'the end' },
]

describe('transcript for Claude', () => {
  it('stamps times like the transcript panel and reads them back', () => {
    expect(stamp(0)).toBe('0:00')
    expect(stamp(75_000)).toBe('1:15')
    expect(stamp(3_723_000)).toBe('1:02:03')
    expect(parseStamp('1:15')).toBe(75_000)
    expect(parseStamp('1:02:03')).toBe(3_723_000)
    expect(parseStamp('nope')).toBeNull()
  })

  it('puts a time on each line and drops repeated rolling captions', () => {
    expect(transcriptText(cues)).toBe("[0:00] I've never done this before\n[1:15] to talk about the iPhone Duo\n[1:02:03] the end")
  })

  it('cuts very long transcripts and says so', () => {
    const t = transcriptText(cues, 60)
    expect(t).toContain('[0:00]')
    expect(t).not.toContain('the end')
    expect(t).toMatch(/cut/)
  })

  it('is based on Learn: tutor, big picture, takeaways', () => {
    expect(SUMMARY_PROMPT).toMatch(/patient tutor/)
    expect(SUMMARY_PROMPT).toMatch(/big picture/)
    expect(SUMMARY_PROMPT).toMatch(/Key takeaways/)
  })
})

describe('summary records', () => {
  it('keeps known fields only', () => {
    expect(summaryFromValue({ s: 'nope' })).toBeNull()
    expect(summaryFromValue({ s: 'done', asked: 5, t: 'T', c: 'cloud', via: 'cloud', text: 'x', extra: 1 })).toEqual({ s: 'done', asked: 5, t: 'T', c: 'cloud', via: 'cloud', text: 'x' })
    expect(summaryFromValue({ s: 'asked', c: 'weird' })?.c).toBe('local')
  })

  it('waits for the Mac only for local asks that are not stale', () => {
    const now = 10 * 86400_000
    const v = (x: Partial<SummaryValue>): SummaryValue => ({ s: 'asked', asked: now - 1000, t: '', c: 'local', ...x })
    expect(needsMac(v({}), now)).toBe(true)
    expect(needsMac(v({ c: 'cloud' }), now)).toBe(false)
    expect(needsMac(v({ asked: now - 3 * 86400_000 }), now)).toBe(false)
    expect(needsMac(v({ s: 'working', at: now - 1000 }), now)).toBe(false)
    expect(needsMac(v({ s: 'working', at: now - 20 * 60_000 }), now)).toBe(true)
    expect(needsMac(v({ s: 'done' }), now)).toBe(false)
  })
})

describe('making summaries', () => {
  let store: MemoryStore
  let anthropic: { system: string; input: string }[]
  let claudeCode: string[]
  let macApp: boolean

  beforeEach(async () => {
    store = new MemoryStore()
    anthropic = []
    claudeCode = []
    macApp = false
    resetClaudeCodeCheck()
    await db.delete()
    await db.open()
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.startsWith('/api/v2/sync')) return handleSync2(new Request(`http://x${url}`, { method: 'POST', body: init?.body as string }), {}, store)
      if (url.startsWith('/api/v2/summarise')) {
        return handleSummarise(new Request(`http://x${url}`, { method: 'POST', body: init?.body as string }), { ANTHROPIC_API_KEY: 'k' }, {
          store,
          fetcher: (async (_u: RequestInfo | URL, i?: RequestInit) => {
            const b = JSON.parse(String(i?.body)) as { system: string; messages: { content: string }[] }
            anthropic.push({ system: b.system, input: b.messages[0].content })
            return new Response(JSON.stringify({ content: [{ type: 'text', text: 'From the cloud [1:15]' }], stop_reason: 'end_turn' }))
          }) as typeof fetch,
        })
      }
      if (url.startsWith('/api/brief/status')) return macApp ? new Response('{"available":true}') : new Response('', { status: 404 })
      if (url.startsWith('/api/brief/claude')) {
        claudeCode.push((JSON.parse(String(init?.body)) as { prompt: string }).prompt)
        return new Response(JSON.stringify({ text: ' From the Mac ' }))
      }
      return new Response('{}', { status: 404 })
    })
    await joinSync(CODE, KEY)
    await syncNow()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('Claude cloud: only for the sync account, and the summary is stored', async () => {
    await summariseVideo('vid1', 'iPhone Duo', cues, 'cloud')
    const s = (await loadSummaries()).vid1.v
    expect(s).toMatchObject({ s: 'done', c: 'cloud', via: 'cloud', text: 'From the cloud [1:15]', t: 'iPhone Duo' })
    expect(anthropic[0].system).toBe(SUMMARY_PROMPT)
    expect(anthropic[0].input).toContain('<title>iPhone Duo</title>')
    expect(anthropic[0].input).toContain('[1:15] to talk about the iPhone Duo')

    const keys = await deriveKeys(CODE, KEY)
    const bad = await handleSummarise(
      new Request('http://x/api/v2/summarise', { method: 'POST', body: JSON.stringify({ account: keys.account, auth: 'x'.repeat(43), system: 's', input: 'i' }) }),
      { ANTHROPIC_API_KEY: 'k' },
      { store },
    )
    expect(bad.status).toBe(403)
    const stranger = await handleSummarise(
      new Request('http://x/api/v2/summarise', { method: 'POST', body: JSON.stringify({ account: 'A'.repeat(43), auth: 'x'.repeat(43), system: 's', input: 'i' }) }),
      { ANTHROPIC_API_KEY: 'k' },
      { store },
    )
    expect(stranger.status).toBe(403)
  })

  it('Claude cloud without a key says what to set up', async () => {
    const keys = await deriveKeys(CODE, KEY)
    const res = await handleSummarise(
      new Request('http://x/api/v2/summarise', { method: 'POST', body: JSON.stringify({ account: keys.account, auth: keys.auth, system: 's', input: 'i' }) }),
      {},
      { store },
    )
    expect(res.status).toBe(503)
    expect(((await res.json()) as { error: string }).error).toMatch(/ANTHROPIC_API_KEY/)
  })

  it('local in the Mac app runs Claude Code right away', async () => {
    macApp = true
    await summariseVideo('vid2', 'T', cues, 'local')
    expect((await loadSummaries()).vid2.v).toMatchObject({ s: 'done', via: 'mac', text: 'From the Mac' })
    expect(claudeCode[0].startsWith(SUMMARY_PROMPT)).toBe(true)
  })

  it('local elsewhere is asked for, and the Mac makes it from its own captions', async () => {
    await summariseVideo('vid3', 'Asked on phone', cues, 'local')
    expect((await loadSummaries()).vid3.v.s).toBe('asked')
    expect(claudeCode).toEqual([])
    const made = await makeAskedSummaries(async () => cues)
    expect(made).toBe(1)
    expect((await loadSummaries()).vid3.v).toMatchObject({ s: 'done', via: 'mac', text: 'From the Mac', t: 'Asked on phone' })
  })

  it('articles: cloud uses the article prompt; a local ask is made by the Mac from the page', async () => {
    await summariseArticle('feed\nguid1', 'Tigers', 'https://x/t', 'The tiger was moved.', 'cloud')
    expect((await loadSummaries())['a:feed\nguid1'].v).toMatchObject({ s: 'done', via: 'cloud', u: 'https://x/t' })
    expect(anthropic.at(-1)!.system).toBe(ARTICLE_PROMPT)
    expect(anthropic.at(-1)!.input).toContain('<article>\nThe tiger was moved.\n</article>')

    await summariseArticle('feed\nguid2', 'Asked', 'https://x/a', 'text', 'local')
    expect((await loadSummaries())['a:feed\nguid2'].v.s).toBe('asked')
    const read: string[] = []
    await makeAskedSummaries(async () => cues, async (id, _t, u) => {
      read.push(`${id} ${u}`)
      return 'Full page text'
    })
    expect(read).toEqual(['feed\nguid2 https://x/a'])
    expect((await loadSummaries())['a:feed\nguid2'].v).toMatchObject({ s: 'done', via: 'mac' })
    expect(claudeCode.at(-1)!.startsWith(ARTICLE_PROMPT)).toBe(true)
    expect(claudeCode.at(-1)).toContain('Full page text')
  })

  it('ebook pages: a local ask carries the page text, and the Mac drops it once done', async () => {
    await summarisePage('book1', 'epubcfi(/6/4!/4/2)', 'Belonging — Chapter One', 'Rajiv was twenty-one.', 'local')
    const key = 'p:book1:epubcfi(/6/4!/4/2)'
    expect((await loadSummaries())[key].v).toMatchObject({ s: 'asked', src: 'Rajiv was twenty-one.' })
    await makeAskedSummaries(async () => cues)
    const done = (await loadSummaries())[key].v
    expect(done).toMatchObject({ s: 'done', via: 'mac' })
    expect(done.src).toBeUndefined()
    expect(claudeCode.at(-1)!.startsWith(PAGE_PROMPT)).toBe(true)
    expect(claudeCode.at(-1)).toContain('<book>Belonging — Chapter One</book>')
    expect(claudeCode.at(-1)).toContain('Rajiv was twenty-one.')
  })

  it('ZIM pages: summarised like an article from the page text, which travels with a local ask', async () => {
    await summariseZimPage('zim:book9:A/Hub', 'Hub — Hub Architecture', 'Hub connects people.', 'local')
    expect((await loadSummaries())['z:zim:book9:A/Hub'].v).toMatchObject({ s: 'asked', src: 'Hub connects people.' })
    await makeAskedSummaries(async () => cues)
    expect((await loadSummaries())['z:zim:book9:A/Hub'].v).toMatchObject({ s: 'done', via: 'mac' })
    expect(claudeCode.at(-1)!.startsWith(ARTICLE_PROMPT)).toBe(true)
    expect(claudeCode.at(-1)).toContain('<article>\nHub connects people.\n</article>')
  })

  it('a newer summary from another device wins, an older one is ignored', async () => {
    await putSummary('v', { s: 'done', asked: 1, t: 'a', c: 'local', text: 'mine' }, 100, false)
    expect(await applyRemoteSummary('v', { s: 'done', asked: 1, t: 'a', c: 'cloud', text: 'old' }, 50)).toBe(false)
    expect(await applyRemoteSummary('v', { s: 'done', asked: 2, t: 'a', c: 'cloud', text: 'new' }, 200)).toBe(true)
    expect((await loadSummaries()).v.v.text).toBe('new')
  })
})
