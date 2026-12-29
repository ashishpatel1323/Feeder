// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import * as CFI from '../../vendor/foliate-js/epubcfi.js'
import { currentHeading, headingToc } from '../ebooks/headingToc'
import type { FoliateView } from '../../vendor/foliate-js/view.js'

const page = (body: string) => new DOMParser().parseFromString(`<html><head></head><body>${body}</body></html>`, 'text/html')

function fakeView(pages: string[], fixed = false): FoliateView {
  const sections = pages.map((b, i) => ({ size: 1, cfi: `/6/${(i + 1) * 2}`, createDocument: async () => page(b) }))
  return {
    book: { sections },
    isFixedLayout: fixed,
    getCFI: (index: number, range?: Range) => {
      const base = `epubcfi(${sections[index].cfi}!)`
      return range ? CFI.joinIndir(base, CFI.fromRange(range)) : base
    },
  } as unknown as FoliateView
}

describe('headingToc', () => {
  it('lists every heading in reading order, nested by level across files', async () => {
    const view = fakeView([
      '<h1>Chapter 1</h1><p>text</p><h2>1.1 Why</h2><h3>Detail</h3><h2> 1.2   How </h2>',
      '<p>no headings here</p>',
      '<h2>2.1 Next</h2><h2></h2><h1>Chapter 2</h1>',
    ])
    const toc = await headingToc(view)
    const shape = (xs: typeof toc): unknown => xs.map((t) => (t.subitems ? [t.label, shape(t.subitems)] : t.label))
    expect(shape(toc)).toEqual([['Chapter 1', [['1.1 Why', ['Detail']], '1.2 How', '2.1 Next']], 'Chapter 2'])
    expect(toc.every((t) => t.href.startsWith('epubcfi('))).toBe(true)
  })

  it('gives nothing for page-image books (PDF)', async () => {
    expect(await headingToc(fakeView(['<h1>x</h1>'], true))).toEqual([])
  })

  it('marks the last heading at or before the position', async () => {
    const view = fakeView(['<h1>A</h1><p>a</p><h2>B</h2><p>b</p>', '<h1>C</h1>'])
    const toc = await headingToc(view)
    const [a, c] = toc
    const b = a.subitems![0]
    expect(currentHeading(toc, a.href)?.href ?? null).toBe(a.href)
    expect(currentHeading(toc, b.href)?.href ?? null).toBe(b.href)
    expect(currentHeading(toc, 'epubcfi(/6/2!/4/4/1:0)')?.href ?? null).toBe(b.href)
    expect(currentHeading(toc, c.href)?.href ?? null).toBe(c.href)
    expect(currentHeading(toc, null)?.href ?? null).toBe(null)
  })
})
