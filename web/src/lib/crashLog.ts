/**
 * The crash log behind Settings > Crash log (Android has the same in Settings > Crash log):
 * errors nothing else caught (window "error", unhandled promise rejections) and screens that
 * failed to draw (the ErrorBoundary in main.tsx). Kept in this browser only, newest 30.
 */

export type CrashKind = 'crash' | 'error' | 'promise'

export interface CrashEntry {
  id: string
  /** ms since epoch */
  at: number
  kind: CrashKind
  /** One line: the error */
  title: string
  /** Stack, what was open and playing, browser */
  text: string
}

const KEY = 'feeder.crashLog'
const KEEP = 30
const MAX_TEXT = 20_000
const listeners = new Set<() => void>()

export function crashEntries(): CrashEntry[] {
  try {
    const raw = localStorage.getItem(KEY)
    const list = raw ? (JSON.parse(raw) as CrashEntry[]) : []
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

function save(list: CrashEntry[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, KEEP)))
  } catch {
    /* storage full or blocked: nothing to keep it in */
  }
  listeners.forEach((l) => l())
}

export function onCrashLogChange(l: () => void): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function clearCrashLog() {
  save([])
}

/** What was open and playing, so an entry says what Feeder was doing. */
function context(): string {
  const lines = [`Page: ${location.pathname}${location.hash}`]
  document.querySelectorAll<HTMLMediaElement>('audio, video').forEach((m) => {
    if (!m.currentSrc) return
    const src = m.currentSrc.startsWith('blob:') ? 'a file on this device' : m.currentSrc.split('?')[0].slice(0, 120)
    lines.push(`${m.tagName.toLowerCase()} ${m.paused ? 'paused' : 'playing'} at ${Math.round(m.currentTime)} s of ${Math.round(m.duration || 0)} s, ${m.playbackRate}x: ${src}`)
  })
  lines.push(`Browser: ${navigator.userAgent}`)
  return lines.join('\n')
}

function describe(err: unknown): { title: string; stack: string } {
  if (err instanceof Error) return { title: `${err.name}: ${err.message}`.slice(0, 300), stack: err.stack ?? '' }
  if (typeof err === 'string') return { title: err.slice(0, 300), stack: '' }
  try {
    return { title: JSON.stringify(err).slice(0, 300), stack: '' }
  } catch {
    return { title: String(err).slice(0, 300), stack: '' }
  }
}

export function recordCrash(kind: CrashKind, err: unknown, extra = ''): void {
  const { title, stack } = describe(err)
  // Some extensions and cross-origin scripts report only "Script error.": nothing to learn from it
  if (title === 'Script error.' || title === 'Script error') return
  const at = Date.now()
  const list = crashEntries()
  // The same error again within a minute (a loop) is kept once
  if (list.some((e) => e.title === title && at - e.at < 60_000)) return
  const text = [kind === 'crash' ? 'A screen failed to draw.' : 'An error nothing caught.', '', 'What Feeder was doing:', context(), extra ? `\n${extra}` : '', '', stack]
    .join('\n')
    .slice(0, MAX_TEXT)
  save([{ id: `${at}-${Math.random().toString(36).slice(2, 7)}`, at, kind, title, text }, ...list])
}

export function crashKindLabel(kind: CrashKind): string {
  return kind === 'crash' ? 'Screen crashed' : kind === 'promise' ? 'Error in background work' : 'Error'
}

export function crashShareText(e: CrashEntry): string {
  return `Feeder (web) crash log: ${crashKindLabel(e.kind)}, ${new Date(e.at).toLocaleString()}\n${e.title}\n\n${e.text}`
}

/**
 * Mac app: crashes of the AI agents (MCP) server, which runs as its own process (also when Claude
 * Desktop starts it), come from the app's local server and are added once each. The browser
 * version has no such server; the request just fails.
 */
const MCP_SEEN = 'feeder.crashLog.mcpSeen'

export async function importAgentServerCrashes(): Promise<number> {
  let list: { at: number; title: string; text: string }[]
  try {
    const res = await fetch('/api/mcp/crashes', { headers: { 'x-feeder-app': '1' } })
    if (!res.ok) return 0
    list = (await res.json()) as typeof list
  } catch {
    return 0
  }
  if (!Array.isArray(list)) return 0
  const seen = Number(localStorage.getItem(MCP_SEEN)) || 0
  const fresh = list.filter((c) => typeof c.at === 'number' && c.at > seen)
  if (!fresh.length) return 0
  const entries: CrashEntry[] = fresh.map((c) => ({
    id: `${c.at}-mcp`,
    at: c.at,
    kind: 'promise',
    title: String(c.title).slice(0, 300),
    text: `The AI agents (MCP) server stopped. It runs on its own, so the app kept working.\n\n${String(c.text)}`.slice(0, MAX_TEXT),
  }))
  save([...entries, ...crashEntries()].sort((a, b) => b.at - a.at))
  localStorage.setItem(MCP_SEEN, String(Math.max(...fresh.map((c) => c.at))))
  return fresh.length
}

let installed = false

/** Call once at start. */
export function installCrashLog() {
  if (installed) return
  installed = true
  window.addEventListener('error', (ev) => recordCrash('error', ev.error ?? ev.message))
  window.addEventListener('unhandledrejection', (ev) => {
    const r = ev.reason
    // A fetch or play() the user stopped is not a crash
    if (r instanceof DOMException && (r.name === 'AbortError' || r.name === 'NotAllowedError')) return
    recordCrash('promise', r)
  })
  const mcp = () => void importAgentServerCrashes()
  setTimeout(mcp, 5_000)
  setInterval(mcp, 10 * 60_000)
}
