// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import * as CFI from '../../vendor/foliate-js/epubcfi.js'
import { contentsPageToc, currentHeading, headingToc } from '../ebooks/headingToc'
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

describe('contentsPageToc', () => {
  const contents = [
    '<p class="c1"><a href="p1.html">1 Introducing Teams ........ 9</a></p>',
    '<p class="c2"><a href="p1.html#page_9">1.1 Why Teams? ........ 9</a></p>',
    '<p class="c3"><a href="p1.html#page_10">1.1.1 Plain Title ........ 10</a></p>',
    '<p class="c2"><a href="p1.html#page_10">1.2 A Long Title That Wraps Onto</a></p>',
    '<p class="c2"><a href="p1.html#page_10">Two Lines ........ 10</a></p>',
    '<p class="c2"><a href="p1.html#page_12">References ........ 12</a></p>',
    '<p class="c1"><a href="p2.html#page_14">2 Second Chapter ........ 14</a></p>',
    '<p class="c1"><a href="p2.html#page_99">Glossary ........ 99</a></p>',
  ].join('')
  const pages = [
    contents,
    '<h1>1 INTRODUCING TEAMS</h1><h2>1.1 WHY TEAMS?</h2><span id="page_10"></span><p>text</p><p><b>1.1.1 P</b><b>LAIN TITLE</b></p><h2>1.2 A long title that wraps onto two lines</h2><span id="page_12"></span><h3>References</h3>',
    '<h1>2 Second Chapter</h1><span id="page_98"></span><p>Glossary</p>',
  ]
  function view() {
    const v = fakeView(pages)
    ;(v.book.sections as unknown as Record<string, unknown>[]).forEach((s, i) => {
      s.id = `p${i}.html`
      s.resolveHref = (h: string) => h
    })
    return v
  }

  it('reads the contents page, merges wrapped lines and nests by number and indent', async () => {
    const toc = await contentsPageToc(view())
    const shape = (xs: typeof toc): unknown => xs.map((t) => (t.subitems ? [t.label, shape(t.subitems)] : t.label))
    expect(shape(toc)).toEqual([
      ['1 Introducing Teams', [['1.1 Why Teams?', ['1.1.1 Plain Title']], '1.2 A Long Title That Wraps Onto Two Lines', 'References']],
      '2 Second Chapter',
      'Glossary',
    ])
  })

  it('opens entries at their heading or title text, else the nearest page marker', async () => {
    const v = view()
    const toc = await contentsPageToc(v)
    const heads = await headingToc(v)
    const flatHeads: string[] = []
    const walk = (xs: typeof heads) => xs.forEach((x) => (flatHeads.push(x.href), x.subitems && walk(x.subitems)))
    walk(heads)
    const [ch1, ch2, glossary] = toc
    expect(ch1.href).toBe(flatHeads[0]) // "1 INTRODUCING TEAMS"
    expect(ch1.subitems![0].subitems![0].href).toMatch(/^epubcfi\(\/6\/4!/) // bold paragraph in p1
    expect(ch2.href).toBe(flatHeads.find((h) => h.startsWith('epubcfi(/6/6!')))
    expect(glossary.href).toMatch(/^epubcfi\(\/6\/6!/) // page_99 is missing: page_98, then the title
  })

  it('finds nothing in a book without a contents page', async () => {
    expect(await contentsPageToc(fakeView(['<h1>A</h1><p>a</p>', '<h1>B</h1>']))).toEqual([])
  })
})
