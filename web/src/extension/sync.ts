/**
 * The page helper's background: keeps web page highlights and summaries, and exchanges them with
 * Feeder's own sync (POST /api/v2/sync, see lib/sync2.ts) as one more device. Only highlights and
 * page summaries ("ytsum" records keyed "w:") are kept; every other record is read past.
 *
 * Built into web/extension/sync.js (npm run build:extension) and loaded by background.js.
 */
import { decodeKey, decryptString, encryptString, parseJoinLink } from '../lib/crypto'
import { deriveKeys, knownKey, recordId, type Sync2Keys } from '../lib/sync2keys'
import { backgroundWait, CHANGED, DEFAULT_SERVER, highlightUrl, pageKeyOf, WEB_ITEM_PREFIX, type ListedHighlight, type HighlightValue, type Message, type PageData, type StoredHighlight, type StoredPageSummary, type SummaryValue, type SyncInfo } from './shared'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
declare const chrome: any

interface SyncConf {
  syncCode: string
  secretKey: string
  server: string
  cursor: number
  lastSyncAt?: number
  lastError?: string | null
  /** When the last exchange was tried, and how many in a row failed (for backing off). */
  lastTryAt?: number
  failures?: number
}

/** A change waiting to be sent: kind, key, value and when it was made. */
interface Pending {
  k: string
  key: string
  v: unknown
  ts: number
}

type Tomb = { v: { deleted: true }; ts: number }
type HlMap = Record<string, StoredHighlight | Tomb>
type SumMap = Record<string, StoredPageSummary>
type PendingMap = Record<string, Pending>

const store = chrome.storage.local
const get = async <T>(key: string, fallback: T): Promise<T> => ((await store.get(key))[key] as T | undefined) ?? fallback
const put = (key: string, value: unknown) => store.set({ [key]: value })

/** Storage changes one at a time, so a sync and a save never undo each other. */
let chain: Promise<unknown> = Promise.resolve()
function locked<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn)
  chain = run.catch(() => undefined)
  return run
}

const isTomb = (x: StoredHighlight | Tomb | undefined): x is Tomb => !!x && (x.v as { deleted?: boolean }).deleted === true

// ---------------------------------------------------------------------------------------------
// What pages see

/** Highlights for a page: made on it, or on a Feeder article whose link is this page. */
async function pageData(url: string): Promise<PageData> {
  const key = pageKeyOf(url)
  const hl = await get<HlMap>('hl', {})
  const highlights: PageData['highlights'] = []
  for (const [id, h] of Object.entries(hl)) {
    if (isTomb(h)) continue
    const v = h.v
    if (v.item === `${WEB_ITEM_PREFIX}${key}` || (v.link && !v.item.startsWith(WEB_ITEM_PREFIX) && pageKeyOf(v.link) === key)) highlights.push({ id, v, ts: h.ts })
  }
  const sums = await get<SumMap>('sum', {})
  return { highlights, summary: sums[`w:${key}`] ?? null, sync: await syncInfo() }
}

/** Every highlight with a web address (pages and Feeder articles), newest first. */
async function listHighlights(): Promise<ListedHighlight[]> {
  const hl = await get<HlMap>('hl', {})
  const out: ListedHighlight[] = []
  for (const [id, h] of Object.entries(hl)) {
    if (isTomb(h)) continue
    const url = highlightUrl(h.v)
    if (url) out.push({ id, v: h.v, ts: h.ts, url })
  }
  return out.sort((a, b) => b.v.createdAt - a.v.createdAt)
}

/** The toolbar button shows how many highlights and comments the tab's page has. */
async function badge(tabId: number, url: string | undefined) {
  if (!chrome.action?.setBadgeText) return
  const n = url && /^https?:\/\//.test(url) ? (await pageData(url)).highlights.length : 0
  await chrome.action.setBadgeText({ tabId, text: n ? String(n) : '' }).catch(() => undefined)
}
chrome.action?.setBadgeBackgroundColor?.({ color: '#1f7a4d' }).catch?.(() => undefined)
chrome.action?.setBadgeTextColor?.({ color: '#ffffff' }).catch?.(() => undefined)
chrome.tabs.onUpdated.addListener((id: number, change: { url?: string; status?: string }, t: { url?: string }) => {
  if (change.url || change.status === 'complete') void badge(id, t.url)
})

let syncing = false

async function syncInfo(): Promise<SyncInfo> {
  const conf = await get<SyncConf | null>('sync', null)
  return { connected: !!conf, server: conf?.server ?? DEFAULT_SERVER, lastSyncAt: conf?.lastSyncAt, lastError: conf?.lastError ?? null, syncing }
}

/** Tells open pages and the side panel to show what changed. */
async function announce() {
  chrome.runtime.sendMessage({ type: CHANGED }).catch(() => undefined)
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] }).catch(() => [])
  for (const t of tabs) {
    if (t.id == null) continue
    chrome.tabs.sendMessage(t.id, { type: CHANGED }).catch(() => undefined)
    void badge(t.id, t.url)
  }
}

async function queue(p: Pending) {
  const pending = await get<PendingMap>('pending', {})
  pending[knownKey(p.k, p.key)] = p
  await put('pending', pending)
}

/** The server takes records up to 64 KB (server/sync2.ts); encrypted, a value grows by about a third. */
const MAX_VALUE_CHARS = 40_000

/** A change's time: now, but always after the version it replaces (another device's clock may be ahead). */
async function nextTs(k: string, key: string, was: { ts: number } | undefined): Promise<number> {
  const pending = (await get<PendingMap>('pending', {}))[knownKey(k, key)]
  return Math.max(Date.now(), (was?.ts ?? 0) + 1, (pending?.ts ?? 0) + 1)
}

async function saveHighlight(id: string, v: HighlightValue) {
  if (JSON.stringify(v).length > MAX_VALUE_CHARS) throw new Error('This highlight or comment is too long to save')
  await locked(async () => {
    const hl = await get<HlMap>('hl', {})
    const ts = await nextTs('highlight', id, hl[id])
    hl[id] = { v, ts }
    await put('hl', hl)
    await queue({ k: 'highlight', key: id, v, ts })
  })
  void announce()
  soon()
}

async function deleteHighlight(id: string) {
  await locked(async () => {
    const hl = await get<HlMap>('hl', {})
    const ts = await nextTs('highlight', id, hl[id])
    hl[id] = { v: { deleted: true }, ts }
    await put('hl', hl)
    await queue({ k: 'highlight', key: id, v: { deleted: true }, ts })
  })
  void announce()
  soon()
}

/** `conn`: the sync code the summary was asked under; an answer for an earlier connection is dropped. */
async function putSummary(key: string, v: SummaryValue, conn?: string) {
  if (JSON.stringify(v).length > MAX_VALUE_CHARS) v = { ...v, text: `${(v.text ?? '').slice(0, MAX_VALUE_CHARS - 2000)}…` }
  await locked(async () => {
    if (conn !== undefined && (await get<SyncConf | null>('sync', null))?.syncCode !== conn) return
    const sums = await get<SumMap>('sum', {})
    const ts = await nextTs('ytsum', key, sums[key])
    sums[key] = { v, ts }
    await put('sum', sums)
    // "working" stays on this device: others only need the answer (or the failure)
    if (v.s !== 'working') await queue({ k: 'ytsum', key, v, ts })
  })
  void announce()
  if (v.s !== 'working') soon()
}

// ---------------------------------------------------------------------------------------------
// Exchange

interface ExchangeResponse {
  cursor: number
  more: boolean
  changes: { id: string; ts: number; data: string }[]
}

async function post(server: string, body: unknown): Promise<ExchangeResponse> {
  const res = await fetch(`${server.replace(/\/+$/, '')}/api/v2/sync`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const text = await res.text()
  if (!res.ok) {
    let msg = text
    try {
      msg = (JSON.parse(text) as { error?: string }).error ?? text
    } catch {
      // keep text
    }
    throw new Error(`Sync failed (${res.status}): ${msg.slice(0, 200)}`)
  }
  return JSON.parse(text) as ExchangeResponse
}

/** Applies a page of other devices' changes. Returns how many were for us. */
/** Thrown when the connection changed (disconnected, another sync) while an exchange ran: its answers are dropped. */
class ConnectionChanged extends Error {}

const sameConnection = (a: SyncConf | null, b: SyncConf) => a?.syncCode === b.syncCode && a.secretKey === b.secretKey && a.server === b.server

/** Inside the lock: stops when the connection is no longer the one the exchange started with. */
async function assertConnection(conf: SyncConf) {
  if (!sameConnection(await get<SyncConf | null>('sync', null), conf)) throw new ConnectionChanged()
}

async function applyChanges(conf: SyncConf, keys: Sync2Keys, changes: ExchangeResponse['changes']): Promise<number> {
  const mine: { k: string; key: string; v: unknown; ts: number }[] = []
  for (const c of changes) {
    try {
      const p = JSON.parse(await decryptString(c.data, keys.secret)) as { k?: unknown; key?: unknown; v?: unknown }
      if (typeof p.k !== 'string' || typeof p.key !== 'string') continue
      if (p.k === 'highlight' || (p.k === 'ytsum' && p.key.startsWith('w:'))) mine.push({ k: p.k, key: p.key, v: p.v, ts: c.ts })
    } catch {
      // a record this key can't read
    }
  }
  if (!mine.length) return 0
  await locked(async () => {
    await assertConnection(conf)
    const hl = await get<HlMap>('hl', {})
    const sums = await get<SumMap>('sum', {})
    const pending = await get<PendingMap>('pending', {})
    for (const m of mine) {
      // A change made here since, not sent yet, wins over an older one from elsewhere
      const local = pending[knownKey(m.k, m.key)]
      if (local && local.ts > m.ts) continue
      if (m.k === 'highlight') {
        const was = hl[m.key]
        if (was && was.ts > m.ts) continue
        const v = m.v as Partial<HighlightValue> & { deleted?: boolean }
        if (!v || typeof v !== 'object') continue
        hl[m.key] = v.deleted ? { v: { deleted: true }, ts: m.ts } : { v: highlightOf(v), ts: m.ts }
      } else {
        const was = sums[m.key]
        if (was && was.ts > m.ts) continue
        const v = summaryOf(m.v)
        if (v) sums[m.key] = { v, ts: m.ts }
      }
    }
    await put('hl', hl)
    await put('sum', sums)
  })
  return mine.length
}

function highlightOf(v: Partial<HighlightValue>): HighlightValue {
  const str = (x: unknown) => (typeof x === 'string' ? x : '')
  return {
    ...v,
    item: str(v.item),
    title: str(v.title),
    link: typeof v.link === 'string' ? v.link : null,
    feed: str(v.feed),
    image: typeof v.image === 'string' ? v.image : null,
    text: str(v.text),
    start: typeof v.start === 'number' && Number.isFinite(v.start) ? v.start : 0,
    prefix: str(v.prefix),
    color: (['yellow', 'green', 'blue', 'pink'] as const).includes(v.color as never) ? v.color! : 'yellow',
    note: str(v.note),
    createdAt: typeof v.createdAt === 'number' ? v.createdAt : Date.now(),
  }
}

function summaryOf(v: unknown): SummaryValue | null {
  if (!v || typeof v !== 'object') return null
  const r = v as SummaryValue
  return ['asked', 'working', 'done', 'failed'].includes(r.s) ? r : null
}

let running: Promise<void> | null = null
/** The connection the running exchange is for. */
let runningFor = ''
const connKey = (c: SyncConf | null) => (c ? `${c.syncCode}\n${c.secretKey}\n${c.server}` : '')

async function runSync(conf: SyncConf): Promise<void> {
  const keys = await deriveKeys(conf.syncCode, conf.secretKey)
  const pending = Object.values(await get<PendingMap>('pending', {}))
  const sealed = await Promise.all(
    pending.map(async (p) => ({
      id: await recordId(keys, p.k, p.key),
      ts: p.ts,
      data: await encryptString(JSON.stringify({ k: p.k, key: p.key, v: p.v }), keys.secret),
    })),
  )
  // One the server would refuse would stop every other change: it stays here, the rest go
  const records = sealed.filter((r) => r.data.length <= 64 * 1024)
  const tooBig = new Set(sealed.filter((r) => r.data.length > 64 * 1024).map((r) => r.ts + r.id))
  let cursor = conf.cursor
  let applied = 0
  const BATCH = 400
  let i = 0
  do {
    let res = await post(conf.server, { account: keys.account, auth: keys.auth, since: cursor, push: records.slice(i, i + BATCH) })
    for (;;) {
      applied += await applyChanges(conf, keys, res.changes)
      cursor = res.cursor
      await locked(async () => {
        await assertConnection(conf)
        await put('sync', { ...(await get<SyncConf>('sync', conf)), cursor })
      })
      if (!res.more) break
      res = await post(conf.server, { account: keys.account, auth: keys.auth, since: cursor, push: [] })
    }
    i += BATCH
  } while (i < records.length)
  // Sent: no longer waiting, unless changed again meanwhile
  await locked(async () => {
    await assertConnection(conf)
    const now = await get<PendingMap>('pending', {})
    for (const [n, p] of pending.entries()) {
      const k = knownKey(p.k, p.key)
      if (now[k]?.ts === p.ts && !tooBig.has(sealed[n].ts + sealed[n].id)) delete now[k]
    }
    await put('pending', now)
  })
  if (applied || pending.length) void announce()
}

/**
 * One exchange; calls while one runs for the same connection share it. `background`: skipped
 * when the last try was recent (see backgroundWait); a person's own Sync now always runs.
 */
async function syncNow(opts: { background?: boolean } = {}): Promise<void> {
  const conf = await get<SyncConf | null>('sync', null)
  if (!conf) return
  const key = connKey(conf)
  if (opts.background && !(running && runningFor === key) && Date.now() - (conf.lastTryAt ?? 0) < backgroundWait(conf.failures ?? 0)) return
  if (running && runningFor === key) return running
  // An exchange for an earlier connection: let it end (its answers are dropped), then start this one's
  if (running) await running
  if (running && runningFor === key) return running
  syncing = true
  runningFor = key
  const run: Promise<void> = (async () => {
    try {
      await runSync(conf)
      await setResult(conf, null)
    } catch (e) {
      if (!(e instanceof ConnectionChanged)) await setResult(conf, e instanceof Error ? e.message : String(e))
    }
  })().finally(() => {
    if (running === run) {
      running = null
      runningFor = ''
      syncing = false
    }
    chrome.runtime.sendMessage({ type: CHANGED }).catch(() => undefined)
  })
  running = run
  return run
}

/** Only for the connection the exchange was for. */
async function setResult(conf: SyncConf, error: string | null) {
  await locked(async () => {
    const now = await get<SyncConf | null>('sync', null)
    if (now && sameConnection(now, conf)) {
      const at = Date.now()
      await put('sync', { ...now, lastError: error, lastTryAt: at, failures: error ? (now.failures ?? 0) + 1 : 0, ...(error ? {} : { lastSyncAt: at }) })
    }
  })
}

let soonTimer: ReturnType<typeof setTimeout> | undefined
/** Sends a change a moment after it's made (a few edits in a row go together). */
function soon() {
  clearTimeout(soonTimer)
  soonTimer = setTimeout(() => void syncNow(), 1500)
}

// ---------------------------------------------------------------------------------------------
// Connecting

async function connect(syncCode: string, secretKey: string, server: string) {
  const key = await decodeKey(secretKey) // checks it
  const conf: SyncConf = { syncCode: syncCode.toLowerCase(), secretKey: key.encoded, server: server.replace(/\/+$/, '') || DEFAULT_SERVER, cursor: 0 }
  await locked(async () => {
    // Highlights made before connecting go to this sync too
    const hl = await get<HlMap>('hl', {})
    const pending = await get<PendingMap>('pending', {})
    for (const [id, h] of Object.entries(hl)) pending[knownKey('highlight', id)] ??= { k: 'highlight', key: id, v: h.v, ts: h.ts }
    await put('pending', pending)
    await put('sync', conf)
  })
  await syncNow()
}

async function disconnect() {
  await locked(async () => {
    await store.remove(['sync', 'hl', 'sum', 'pending'])
    // A Feeder tab won't connect it again by itself: only Connect does
    await store.set({ noAutoConnect: true })
  })
  void announce()
}

// ---------------------------------------------------------------------------------------------

/** Feeder's own web app: only it may hand over its sync (mark.js reads it there). */
const FEEDER_ORIGINS = [/^http:\/\/localhost(:\d+)?\//, /^http:\/\/127\.0\.0\.1(:\d+)?\//, /^https:\/\/feeder-web-snowy\.vercel\.app\//]

interface Sender {
  url?: string
  tab?: { id?: number; windowId?: number; url?: string }
}

async function handle(msg: Message, sender: Sender): Promise<unknown> {
  const senderUrl = sender.url ?? ''
  switch (msg.type) {
    case 'page-data': {
      // Visiting a page is a good time to fetch what other devices added (at most every half hour,
      // minutes, and backing off while sync fails: each try wakes the sync database)
      void syncNow({ background: true })
      return pageData(msg.url)
    }
    case 'list-highlights':
      return listHighlights()
    case 'save-highlight':
      return saveHighlight(msg.id, msg.v)
    case 'delete-highlight':
      return deleteHighlight(msg.id)
    case 'put-summary':
      return putSummary(msg.key, msg.v, msg.conn)
    case 'sync-now':
      await syncNow()
      return syncInfo()
    case 'sync-info':
      return syncInfo()
    case 'connect': {
      const parsed = parseJoinLink(msg.link)
      if (!parsed) throw new Error('That isn’t an add-device link. Copy it from Feeder › Settings › Sync › Add a device.')
      await store.remove('noAutoConnect')
      await connect(parsed.syncCode, parsed.key, msg.server || DEFAULT_SERVER)
      return syncInfo()
    }
    case 'connect-from-feeder': {
      if (!FEEDER_ORIGINS.some((re) => re.test(senderUrl)) || (await syncInfo()).connected || (await get('noAutoConnect', false))) return null
      await connect(msg.syncCode, msg.secretKey, msg.server)
      return syncInfo()
    }
    case 'open-panel': {
      // From the page's toolbar (a click): the side panel shows the summary
      const tabId = sender.tab?.id
      if (tabId == null || !chrome.sidePanel?.open) throw new Error('No side panel')
      // open() first: it only works straight from the click
      const opening = chrome.sidePanel.open({ tabId })
      if (msg.summarise) await store.set({ autoSummarise: { tabId, url: sender.tab?.url ?? sender.url ?? '', at: Date.now() } })
      await opening
      return null
    }
    case 'disconnect':
      await disconnect()
      return syncInfo()
    default:
      return undefined
  }
}

chrome.runtime.onMessage.addListener((msg: Message | { type: typeof CHANGED }, sender: Sender, reply: (r: unknown) => void) => {
  if (!msg || typeof msg !== 'object' || msg.type === 'feeder-tab' || msg.type === CHANGED) return false
  handle(msg, sender).then(
    (r) => reply({ ok: true, r }),
    (e) => reply({ ok: false, error: e instanceof Error ? e.message : String(e) }),
  )
  return true
})

// Picks up other devices' highlights now and then while no page is being read (page visits pull
// too). Not every few minutes: each exchange keeps the sync database awake (see backgroundWait in shared.ts).
chrome.alarms.create('feeder-sync', { periodInMinutes: 120 })
chrome.alarms.onAlarm.addListener((a: { name: string }) => a.name === 'feeder-sync' && void syncNow({ background: true }))
chrome.runtime.onStartup?.addListener(() => void syncNow({ background: true }))
// The toolbar button opens the side panel (summary and this page's highlights)
chrome.sidePanel?.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined)

// Right-click a page: Summarise this page (opens the side panel)
chrome.runtime.onInstalled?.addListener(() => {
  chrome.contextMenus?.create({ id: 'feeder-summarise', title: 'Summarise this page with Feeder', contexts: ['page', 'selection'] })
})
chrome.contextMenus?.onClicked.addListener((info: { menuItemId: string; pageUrl?: string }, tab?: { id?: number; url?: string }) => {
  if (info.menuItemId !== 'feeder-summarise' || tab?.id == null) return
  // open() must come straight from the click
  chrome.sidePanel.open({ tabId: tab.id }).catch(() => undefined)
  void store.set({ autoSummarise: { tabId: tab.id, url: info.pageUrl ?? tab.url ?? '', at: Date.now() } })
})
