/**
 * Contents lists Feeder builds itself, for books whose own contents list is missing or broken
 * (such as EPUBs converted from a PDF). Used by the web Ebooks tab and the Android reader page.
 *
 * - From headings: every h1 to h6 in the pages, in reading order, nested by level, the way
 *   KOReader's "alternative table of contents" works.
 * - From the contents page: the printed contents page near the front of the book ("1.1 Why …
 *   ...... 9"), its lines cleaned up and nested by their numbers. Each entry opens at the matching
 *   heading when there is one, else where the line links to.
 *
 * Every entry's href is a CFI, so it opens at the place itself (headings rarely have ids) and the
 * entry being read can be found by comparing positions.
 */
import * as CFI from '../../vendor/foliate-js/epubcfi.js'
import type { FoliateView, TocItem } from '../../vendor/foliate-js/view.js'

export type TocSource = 'file' | 'page' | 'headings'

const HEADINGS = 'h1, h2, h3, h4, h5, h6'
/** How far into the book a contents page is looked for (sections, at most). */
const FRONT = 40

interface Heading {
  label: string
  level: number
  cfi: string
  index: number
  key: string
}

interface Scan {
  headings: Heading[]
  /** Element ids in each section, by section index. */
  ids: Set<string>[]
  /** Section documents near the front, where a contents page would be. */
  front: Map<number, Document>
}

type Section = FoliateView['book']['sections'][number] & { id?: string; resolveHref?: (href: string) => string }

const scans = new WeakMap<FoliateView, Promise<Scan>>()

/** One pass over the whole book, shared by both lists. */
function scan(view: FoliateView): Promise<Scan> {
  let s = scans.get(view)
  if (!s) {
    s = scanBook(view)
    scans.set(view, s)
  }
  return s
}

async function scanBook(view: FoliateView): Promise<Scan> {
  const sections = (view.book?.sections ?? []) as Section[]
  const out: Scan = { headings: [], ids: [], front: new Map() }
  for (let index = 0; index < sections.length; index++) {
    out.ids[index] = new Set()
    const doc = await loadDoc(sections[index])
    if (!doc) continue
    for (const el of Array.from(doc.querySelectorAll('[id]'))) out.ids[index].add(el.id)
    if (index < FRONT) out.front.set(index, doc)
    for (const h of Array.from(doc.querySelectorAll(HEADINGS))) {
      const label = clean(h.textContent ?? '')
      if (!label) continue
      out.headings.push({ label, level: Number(h.tagName[1]), cfi: cfiAt(view, index, h), index, key: matchKey(label) })
    }
  }
  return out
}

async function loadDoc(section: Section | undefined): Promise<Document | null> {
  if (!section?.createDocument) return null
  try {
    return await section.createDocument()
  } catch {
    return null
  }
}

function cfiAt(view: FoliateView, index: number, el: Element): string {
  const range = el.ownerDocument.createRange()
  range.selectNodeContents(el)
  range.collapse(true)
  return view.getCFI(index, range)
}

const clean = (s: string) => s.replace(/\s+/g, ' ').trim()
/** For matching a contents line to a heading: case, spacing, dashes and punctuation ignored. */
const matchKey = (s: string) =>
  s
    .toLowerCase()
    .replace(/[‐-―−]/g, '-')
    .replace(/[^\p{L}\p{N}.-]+/gu, ' ')
    .trim()

/** Nests flat entries (depth 0, 1, 2 …) into a tree. */
function nest(flat: { item: TocItem; depth: number }[]): TocItem[] {
  const root: TocItem[] = []
  const stack: { depth: number; item: TocItem }[] = []
  for (const { item, depth } of flat) {
    while (stack.length && stack[stack.length - 1].depth >= depth) stack.pop()
    const parent = stack[stack.length - 1]?.item
    if (parent) (parent.subitems ??= []).push(item)
    else root.push(item)
    stack.push({ depth, item })
  }
  return root
}

export async function headingToc(view: FoliateView): Promise<TocItem[]> {
  if (view.isFixedLayout) return []
  const { headings } = await scan(view)
  return nest(headings.map((h) => ({ item: { label: h.label, href: h.cfi }, depth: h.level })))
}

// ---- From the contents page ----

/** A page number at the end of a contents line, after dot leaders or a wide gap. */
const PAGE_NUMBER = /(?:\s*[.·…_]{2,}[\s.·…_]*|\s{2,}|\t+)(\d+|[ivxlcdm]+)\s*$/i
const NUMBERED = /^(?:(?:chapter|part|section)\s+)?(\d+(?:\.\d+)*)\.?\s+\S/i

interface Line {
  label: string
  href: string
  index: number
  depth: number | null
  cls: string
  complete: boolean
}

function isInternal(href: string | null): href is string {
  return !!href && !/^[a-z][a-z0-9+.-]*:/i.test(href) && !href.startsWith('//')
}

/** The contents lines in one section: internal links that look like "1.2 Title ..... 13". */
function contentsLines(section: Section, index: number, doc: Document): Line[] {
  const lines: Line[] = []
  for (const a of Array.from(doc.querySelectorAll('a[href]'))) {
    const href = a.getAttribute('href')
    if (!isInternal(href)) continue
    const block = a.closest('p, li, div, td, dd, dt') ?? a
    const onlyLink = block.querySelectorAll('a[href]').length === 1
    const raw = clean((onlyLink ? block.textContent : a.textContent) ?? '')
    if (!raw) continue
    const complete = PAGE_NUMBER.test(raw)
    const label = clean(raw.replace(PAGE_NUMBER, '').replace(/[\s.·…_]+$/, ''))
    if (!label) continue
    const num = NUMBERED.exec(label)
    // A long title wrapped onto a second link: belongs to the line before
    const prev = lines[lines.length - 1]
    if (prev && !prev.complete && !num) {
      prev.label = `${prev.label} ${label}`
      prev.complete = complete
      continue
    }
    lines.push({ label, href: section.resolveHref?.(href) ?? href, index, depth: num ? num[1].split('.').length - 1 : null, cls: block.className, complete })
  }
  // Only lines that look like contents lines
  return lines.filter((l) => l.complete || l.depth !== null)
}

export async function contentsPageToc(view: FoliateView): Promise<TocItem[]> {
  if (view.isFixedLayout) return []
  const sections = (view.book?.sections ?? []) as Section[]
  const { headings, ids, front } = await scan(view)

  // The contents page: the first section near the front with several contents lines, and the
  // sections right after it that carry on (converters often split a long contents page)
  let lines: Line[] = []
  for (const [index, doc] of [...front].sort((a, b) => a[0] - b[0])) {
    const found = contentsLines(sections[index], index, doc)
    if (!lines.length) {
      if (found.length >= 5) lines = found
    } else if (found.length >= 3) lines.push(...found)
    else break
  }
  if (lines.length < 5) return []
  const lastPage = lines.reduce((m, l) => Math.max(m, l.index), 0)

  // Lines without a number take the level of numbered lines styled the same (indented alike)
  const depthOfClass = new Map<string, number>()
  for (const l of lines) if (l.depth !== null && l.cls && !depthOfClass.has(l.cls)) depthOfClass.set(l.cls, l.depth)

  const indexOfPath = new Map(sections.map((s, i) => [s.id ?? '', i]))
  const docs = new Map<number, Promise<Document | null>>()
  const docAt = (i: number) => {
    let d = docs.get(i)
    if (!d) {
      d = front.has(i) ? Promise.resolve(front.get(i)!) : loadDoc(sections[i])
      docs.set(i, d)
    }
    return d
  }

  const flat: { item: TocItem; depth: number }[] = []
  let after = headings.findIndex((h) => h.index > lastPage)
  if (after < 0) after = headings.length
  let prevDepth = 0
  for (const line of lines) {
    const depth = line.depth ?? depthOfClass.get(line.cls) ?? prevDepth
    prevDepth = depth
    // The heading with the same words, after the contents page and the entry before
    const key = matchKey(line.label)
    const h = key.length >= 3 ? headings.findIndex((x, i) => i >= after && (x.key === key || x.key.startsWith(key))) : -1
    let href: string | null = null
    if (h >= 0) {
      href = headings[h].cfi
      after = h + 1
    } else {
      href = await linkTarget(view, line.href, key, indexOfPath, ids, docAt)
    }
    if (href) flat.push({ item: { label: line.label, href }, depth })
  }
  return nest(flat)
}

/**
 * Where a contents line links to, as a CFI. Converted books often link to the top of the printed
 * page, so the line's own title is looked for from there on (a bold paragraph rather than a
 * heading, say) and opened at instead. A link to an id that isn't in the book (converters drop
 * some page markers) starts from the nearest page marker before it ("page_51" → "page_50").
 */
async function linkTarget(
  view: FoliateView,
  href: string,
  key: string,
  indexOfPath: Map<string, number>,
  ids: Set<string>[],
  docAt: (i: number) => Promise<Document | null>,
): Promise<string | null> {
  const [path, frag = ''] = href.split('#')
  let index = indexOfPath.get(path)
  if (index === undefined) return null
  let id = frag ? decodeURIComponent(frag) : ''
  if (id && !ids[index]?.has(id)) {
    const m = /^(.*?)(\d+)$/.exec(id)
    id = ''
    if (m) {
      let best = -1
      ids.forEach((set, i) => {
        for (const x of set) {
          const n = x.startsWith(m[1]) ? Number(x.slice(m[1].length)) : NaN
          if (Number.isInteger(n) && n <= Number(m[2]) && n > best) {
            best = n
            index = i
            id = x
          }
        }
      })
    }
  }
  const doc = await docAt(index)
  const el = id ? (doc?.getElementById(id) ?? null) : null
  const title = key.length >= 3 ? await findTitle(index, el, key, docAt) : null
  if (title) return cfiAt(view, title.index, title.el)
  return el ? cfiAt(view, index, el) : view.getCFI(index)
}

const BLOCKS = 'p, div, li, td, dt, dd, h1, h2, h3, h4, h5, h6'

/** The first short block whose words are the title, from `from` on (this section and the next few). */
async function findTitle(index: number, from: Element | null, key: string, docAt: (i: number) => Promise<Document | null>) {
  for (let i = index; i < index + 4; i++) {
    const doc = await docAt(i)
    if (!doc) continue
    for (const el of Array.from(doc.querySelectorAll(BLOCKS))) {
      if (i === index && from && from !== el && !(from.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)) continue
      const text = el.textContent ?? ''
      if (text.length > key.length + 40) continue
      const k = matchKey(text)
      if (k === key || (k.startsWith(key) && k.length <= key.length + 3)) return { index: i, el }
    }
  }
  return null
}

export function builtToc(view: FoliateView, source: TocSource): Promise<TocItem[]> {
  return source === 'page' ? contentsPageToc(view) : headingToc(view)
}

/** The entry being read: the last one that starts at or before the position (a CFI). */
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
