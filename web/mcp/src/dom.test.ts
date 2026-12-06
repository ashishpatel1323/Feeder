import v8 from 'node:v8'
import vm from 'node:vm'
import { describe, expect, it } from 'vitest'
import * as dom from './dom'
import { domWindow, parseHtml, patchNamedPropertyLeak } from './dom'
import { htmlToText, parseFeed } from './vendor/feedparse'

v8.setFlagsFromString('--expose-gc')
const gc = vm.runInNewContext('gc') as () => void

const page = (n: number) =>
  `<html><body><div id="main-${n}"><form name="f${n}"><img name="pic${n}"></form>` +
  `<p class="x">Hello <b>world</b> ${'text '.repeat(200)}</p></div></body></html>`

/** True when every document made by `make` can be collected once it's dropped. */
async function collectable(make: (i: number) => object, count = 20): Promise<boolean> {
  const refs: WeakRef<object>[] = []
  for (let i = 0; i < count; i++) refs.push(new WeakRef(make(i)))
  for (let round = 0; round < 3; round++) {
    await new Promise((r) => setTimeout(r, 0))
    gc()
  }
  return refs.every((r) => r.deref() === undefined)
}

describe('shared jsdom window does not keep parsed documents', () => {
  it('elements with id/name in parsed documents are not window properties', () => {
    parseHtml('<div id="feederLeakProbe">x</div>')
    expect((domWindow as unknown as Record<string, unknown>).feederLeakProbe).toBeUndefined()
  })

  it('the patch is in place (and applying it again is harmless)', () => {
    expect(patchNamedPropertyLeak()).toBe(true)
  })

  it('selector queries add no window listeners', () => {
    const before = dom.droppedSelectorListeners
    parseHtml('<p>a</p>').querySelector('p')
    expect(dom.droppedSelectorListeners).toBeGreaterThan(before)
  })

  it('the window’s own document still has named properties', () => {
    const el = domWindow.document.createElement('div')
    el.id = 'feederOwnProbe'
    domWindow.document.body.append(el)
    expect((domWindow as unknown as Record<string, unknown>).feederOwnProbe).toBeDefined()
    el.remove()
  })

  it('parsed pages are freed', async () => {
    expect(await collectable((i) => parseHtml(page(i)))).toBe(true)
  })

  it('pages that were queried with selectors are freed', async () => {
    expect(
      await collectable((i) => {
        const doc = parseHtml(page(i))
        doc.querySelectorAll('p, b, #main-1').forEach((n) => n.textContent)
        return doc
      }),
    ).toBe(true)
  })

  it('feed parsing keeps nothing', async () => {
    const xml = (i: number) =>
      `<?xml version="1.0"?><rss version="2.0"><channel><title>T${i}</title><link>https://example.com</link>` +
      Array.from({ length: 5 }, (_, k) => `<item><title>A${k}</title><guid>g${i}-${k}</guid><description><![CDATA[${page(k)}]]></description></item>`).join('') +
      `</channel></rss>`
    const before = process.memoryUsage().heapUsed
    for (let i = 0; i < 150; i++) for (const a of parseFeed(xml(i), 'https://example.com/feed').articles) htmlToText(a.contentHtml)
    gc()
    // Without the fixes this keeps every article document (~60+ MB here)
    expect(process.memoryUsage().heapUsed - before).toBeLessThan(25 * 1024 * 1024)
  })
})
