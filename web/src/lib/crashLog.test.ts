import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearCrashLog, crashEntries, importAgentServerCrashes } from './crashLog'

const serve = (list: unknown, ok = true) =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok, json: async () => list } as Response)

describe('AI agents (MCP) server crashes in the crash log', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    clearCrashLog()
    localStorage.removeItem('feeder.crashLog.mcpSeen')
  })

  it('adds each server crash once, newest first', async () => {
    serve([
      { at: 2000, reason: 'memory', title: 'AI agents (MCP) server ran out of memory', text: 'Last output: FATAL ERROR' },
      { at: 1000, reason: 'stopped', title: 'AI agents (MCP) server stopped (exit 1)', text: '' },
    ])
    expect(await importAgentServerCrashes()).toBe(2)
    expect(crashEntries().map((e) => e.title)).toEqual(['AI agents (MCP) server ran out of memory', 'AI agents (MCP) server stopped (exit 1)'])
    expect(crashEntries()[0].text).toContain('FATAL ERROR')
    expect(await importAgentServerCrashes()).toBe(0)
    expect(crashEntries()).toHaveLength(2)
  })

  it('does nothing in the browser version (no local server)', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'))
    expect(await importAgentServerCrashes()).toBe(0)
    serve({ error: 'Not found' }, false)
    expect(await importAgentServerCrashes()).toBe(0)
    expect(crashEntries()).toHaveLength(0)
  })
})
