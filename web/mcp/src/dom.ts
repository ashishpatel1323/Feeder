/**
 * The vendored Feeder modules (feedparse.ts, transcriptFormats.ts) use the browser's DOMParser.
 * Node has none, so jsdom's is installed as a global before they run.
 */
import { createRequire } from 'node:module'
import { JSDOM } from 'jsdom'

const win = new JSDOM('').window
const g = globalThis as Record<string, unknown>
if (!g.DOMParser) g.DOMParser = win.DOMParser
if (!g.Node) g.Node = win.Node

/**
 * jsdom 29 leak: every element with an id or name in ANY document of a window (DOMParser results
 * included) goes into that window's "named properties" table (window.someId) and is never taken
 * out, so each parsed feed or web page stays in memory with its whole tree. The MCP server parses
 * every feed every 30 minutes, which filled the 4 GB heap in about 5 hours and crashed it.
 * jsdom 30 tracks only the window's own document; 30 needs Node 22.22.2 and Electron 38 has
 * 22.22.0, so the same check is added here. Exported for tests.
 */
export function patchNamedPropertyLeak(): boolean {
  try {
    const req = createRequire(import.meta.url)
    const wp = req('jsdom/lib/jsdom/living/window-properties.js') as Record<string, (el: never, ...rest: unknown[]) => void>
    const utils = req('jsdom/lib/generated/idl/utils.js') as { implForWrapper: (w: unknown) => unknown }
    if ((wp as { __feederPatched?: boolean }).__feederPatched) return true
    type El = { _ownerDocument?: { _globalObject?: { _document?: unknown } } }
    const ownDocument = (el: El) => {
      const doc = el._ownerDocument
      const w = doc?._globalObject
      return !!w && (w._document === doc || utils.implForWrapper(w._document) === doc)
    }
    for (const name of ['elementAttached', 'elementAttributeModified']) {
      const orig = wp[name]
      if (typeof orig !== 'function') return false
      wp[name] = ((el: El, ...rest: unknown[]) => {
        if (ownDocument(el)) orig(el as never, ...rest)
      }) as (el: never, ...rest: unknown[]) => void
    }
    ;(wp as { __feederPatched?: boolean }).__feederPatched = true
    return true
  } catch {
    // jsdom's internals moved (a newer jsdom has its own fix)
    return false
  }
}
patchNamedPropertyLeak()

/**
 * Second jsdom 29 leak: the first querySelector on a document makes a selector engine (dom-selector's
 * Finder) that adds ten focus/keyboard/mouse listeners to the window and never removes them, so every
 * document that was queried stays reachable from the shared window. Nothing here sends those events,
 * so the engine's listeners are dropped (they only track :focus-visible).
 */
const SELECTOR_EVENTS = new Set(['focus', 'focusin', 'keydown', 'keyup', 'mouseover', 'mousedown', 'mouseup', 'click', 'mouseout'])
const addListener = win.addEventListener.bind(win)
/** How many selector-engine listeners were dropped (tests check the match still works). */
export let droppedSelectorListeners = 0
win.addEventListener = ((type: string, listener: unknown, options?: unknown) => {
  if (SELECTOR_EVENTS.has(type) && typeof listener === 'function' && /^_handle(Focus|Keyboard|Mouse)Event$/.test(listener.name)) {
    droppedSelectorListeners++
    return
  }
  return (addListener as (...a: unknown[]) => void)(type, listener, options)
}) as typeof win.addEventListener

const parser = new win.DOMParser()

/** The shared window, for tests. */
export const domWindow = win

/**
 * Parses HTML with the one shared jsdom window. A new JSDOM per call keeps a whole window alive per
 * document and ran the process out of memory indexing ~12k articles.
 */
export function parseHtml(html: string, url?: string): Document {
  const doc = parser.parseFromString(html, 'text/html')
  if (url && !doc.querySelector('base')) {
    const base = doc.createElement('base')
    base.setAttribute('href', url)
    doc.head?.prepend(base)
  }
  return doc
}
