/**
 * Contents built from the headings in a book's pages (h1 to h6), the way KOReader's
 * "alternative table of contents" works. For books whose own contents list is missing or broken,
 * such as EPUBs converted from a PDF. Used by the web Ebooks tab and the Android reader page.
 *
 * Every heading is listed, in reading order, nested by its level (an h3 under the h2 before it).
 * Each entry's href is a CFI, so it opens at the heading itself even when the heading has no id.
 */
import * as CFI from '../../vendor/foliate-js/epubcfi.js'
import type { FoliateView, TocItem } from '../../vendor/foliate-js/view.js'

const HEADINGS = 'h1, h2, h3, h4, h5, h6'

export async function headingToc(view: FoliateView): Promise<TocItem[]> {
  const sections = view.book?.sections ?? []
  if (view.isFixedLayout) return []
  const root: TocItem[] = []
  const stack: { level: number; item: TocItem }[] = []
  for (let index = 0; index < sections.length; index++) {
    const section = sections[index]
    if (!section.createDocument) continue
    let doc: Document
    try {
      doc = await section.createDocument()
    } catch {
      continue
    }
    for (const h of Array.from(doc.querySelectorAll(HEADINGS))) {
      const label = (h.textContent ?? '').replace(/\s+/g, ' ').trim()
      if (!label) continue
      const range = doc.createRange()
      range.selectNodeContents(h)
      range.collapse(true)
      const item: TocItem = { label, href: view.getCFI(index, range) }
      const level = Number(h.tagName[1])
      while (stack.length && stack[stack.length - 1].level >= level) stack.pop()
      const parent = stack[stack.length - 1]?.item
      if (parent) (parent.subitems ??= []).push(item)
      else root.push(item)
      stack.push({ level, item })
    }
  }
  return root
}

/** The heading the reader is at: the last one that starts at or before the position (a CFI). */
export function currentHeading(items: TocItem[], cfi: string | null | undefined): TocItem | null {
  if (!cfi) return null
  let at: TocItem | null = null
  const walk = (xs: TocItem[]) => {
    for (const t of xs) {
      try {
        if (CFI.compare(t.href, cfi) > 0) return false
      } catch {
        return false
      }
      at = t
      if (t.subitems && walk(t.subitems) === false) return false
    }
    return true
  }
  walk(items)
  return at
}
