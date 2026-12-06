/**
 * Crash records of the MCP server, kept in <data dir>/crashes.json (newest 20) so the Feeder Mac app
 * can show them in Settings › Crash log. Every copy writes here: the one the app runs and the ones
 * Claude Desktop and Claude Code start.
 *
 * A JavaScript heap that fills up aborts the process with no chance to write anything, so a guard
 * checks the heap every 30 seconds and, near the limit, writes a record and exits cleanly instead.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import v8 from 'node:v8'
import { DATA_DIR } from './config.js'

export interface ServerCrash {
  /** ms since epoch */
  at: number
  /** 'memory' (heap near its limit), 'stopped' (exited with an error) */
  reason: 'memory' | 'stopped'
  /** One line for the crash log */
  title: string
  /** Details: heap numbers, uptime, last lines of output */
  text: string
}

const KEEP = 20
const FILE = () => join(DATA_DIR, 'crashes.json')

export function readServerCrashes(file = FILE()): ServerCrash[] {
  try {
    const list = JSON.parse(readFileSync(file, 'utf8')) as ServerCrash[]
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

export function recordServerCrash(c: ServerCrash, file = FILE()) {
  try {
    writeFileSync(file, JSON.stringify([c, ...readServerCrashes(file)].slice(0, KEEP)))
  } catch {
    // nowhere to keep it
  }
}

const mb = (n: number) => Math.round(n / 1048576)

/** What a heap check decides; exported for tests. */
export function heapVerdict(used: number, limit: number, share = 0.75): 'ok' | 'near-limit' {
  return used > limit * share ? 'near-limit' : 'ok'
}

/** Starts the heap guard (unref'd: it never keeps the process alive). `via` says which copy this is. */
export function startMemoryGuard(via: string) {
  const timer = setInterval(() => {
    const h = v8.getHeapStatistics()
    if (heapVerdict(h.used_heap_size, h.heap_size_limit) === 'ok') return
    recordServerCrash({
      at: Date.now(),
      reason: 'memory',
      title: `AI agents (MCP) server stopped: memory nearly full (${mb(h.used_heap_size)} of ${mb(h.heap_size_limit)} MB)`,
      text: [
        `Started by: ${via}`,
        `Process ${process.pid}, running ${Math.round(process.uptime() / 60)} min`,
        `Heap ${mb(h.used_heap_size)} MB used of ${mb(h.heap_size_limit)} MB, ${mb(process.memoryUsage().rss)} MB resident`,
        'It stopped itself before running out; it starts again with the app or the next Claude session.',
      ].join('\n'),
    })
    console.error('[feeder-mcp] memory nearly full, stopping')
    process.exit(70)
  }, Number(process.env.FEEDER_MCP_GUARD_MS) || 30_000)
  timer.unref()
}
