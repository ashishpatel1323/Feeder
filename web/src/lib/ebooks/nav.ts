/**
 * The two foliate-js renderers don't offer the same methods: reflowable books (paginator) have
 * styles, chapters and scrolling to a range; fixed-layout ones (PDF, comics) only turn pages.
 */
import type { FoliateView, Location } from '../../vendor/foliate-js/view.js'
import { injectSketchStyles, isDarkPage, parseSketch, placeStrip, removeStrips, sketchStrip, type SketchColor } from '../sketch'
import { addCommentAt, injectCommentStyles, removeComments } from '../comments'

export const isFixed = (v: FoliateView | null | undefined) => !!v?.isFixedLayout

export function setStyles(v: FoliateView | null | undefined, css: string) {
  v?.renderer?.setStyles?.(css)
}

export function atEnd(v: FoliateView | null | undefined): boolean {
  const r = v?.renderer
  if (!r) return true
  if (typeof r.atEnd === 'boolean') return r.atEnd
  return (v!.lastLocation?.fraction ?? 0) >= 0.999
}

export function atStart(v: FoliateView | null | undefined): boolean {
  const r = v?.renderer
  if (!r) return true
  if (typeof r.atStart === 'boolean') return r.atStart
  return (v!.lastLocation?.fraction ?? 0) <= 0.001
}

export function nextSection(v: FoliateView | null | undefined) {
  const r = v?.renderer
  return r?.nextSection ? r.nextSection() : r?.next()
}

export function prevSection(v: FoliateView | null | undefined) {
  const r = v?.renderer
  return r?.prevSection ? r.prevSection() : r?.prev()
}

/** Shows a range of the current page (reflowable books only; a fixed page is all on screen). */
export function reveal(v: FoliateView | null | undefined, range: Range) {
  return v?.renderer?.scrollToAnchor?.(range)
}

/** Read-aloud marks for fixed-layout pages, which get no reader styles (PDF text is see-through). */
export function markFixedPage(v: FoliateView | null | undefined, doc: Document) {
  if (!isFixed(v) || doc.getElementById('feeder-marks')) return
  const style = doc.createElement('style')
  style.id = 'feeder-marks'
  style.textContent = `
    ::highlight(ra-sentence) { background-color: rgba(31, 111, 74, 0.18); }
    ::highlight(ra-word) { background-color: rgba(31, 111, 74, 0.45); }
    ::highlight(feeder-hl-yellow) { background-color: rgba(255, 212, 59, 0.45); }
    ::highlight(feeder-hl-green) { background-color: rgba(92, 197, 131, 0.4); }
    ::highlight(feeder-hl-blue) { background-color: rgba(90, 165, 240, 0.4); }
    ::highlight(feeder-hl-pink) { background-color: rgba(224, 123, 180, 0.4); }
  `
  ;(doc.head ?? doc.documentElement).append(style)
}

type HighlightWindow = Window & { CSS: typeof CSS; Highlight: typeof Highlight }
const pageIndex = new WeakMap<Document, number>()
const COLORS = ['yellow', 'green', 'blue', 'pink']

/**
 * Draws saved highlights on a fixed-layout page (PDF, comics): foliate-js has no annotation layer
 * there, so they are marked with the page's CSS highlights instead. Pass the page's index when it
 * loads; later calls (highlights changed) use the remembered one.
 */
export function drawFixedHighlights(v: FoliateView | null | undefined, doc: Document, index: number | undefined, highlights: { cfi?: string; color: string }[]) {
  if (!v || !isFixed(v)) return
  if (index !== undefined) pageIndex.set(doc, index)
  const at = pageIndex.get(doc)
  const w = doc.defaultView as HighlightWindow | null
  if (at === undefined || !w?.CSS?.highlights) return
  const byColor = new Map<string, Range[]>(COLORS.map((c) => [c, []]))
  for (const h of highlights) {
    if (!h.cfi) continue
    try {
      const r = v.resolveNavigation(h.cfi)
      if (r?.index !== at || !r.anchor) continue
      const range = r.anchor(doc)
      if (range && 'startContainer' in range) byColor.get(COLORS.includes(h.color) ? h.color : 'yellow')!.push(range)
    } catch {
      // a highlight from another edition of the file
    }
  }
  for (const [color, ranges] of byColor) {
    if (ranges.length) w.CSS.highlights.set(`feeder-hl-${color}`, new w.Highlight(...ranges))
    else w.CSS.highlights.delete(`feeder-hl-${color}`)
  }
}

/** The CFI (of the given ones) whose text is under the pointer in a chapter or PDF page, or ''. */
export function highlightCfiAt(v: FoliateView, doc: Document, index: number, e: { clientX: number; clientY: number }, cfis: Iterable<string>): string {
  for (const cfi of cfis) {
    try {
      const r = v.resolveNavigation(cfi)
      if (r?.index !== index || !r.anchor) continue
      const range = r.anchor(doc)
      if (!range || !('startContainer' in range)) continue
      for (const b of range.getClientRects()) if (e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top && e.clientY <= b.bottom) return cfi
    } catch {
      // a highlight from another edition of the file
    }
  }
  return ''
}

export function redrawFixedHighlights(v: FoliateView | null | undefined, highlights: { cfi?: string; color: string }[]) {
  if (!v || !isFixed(v)) return
  for (const { doc } of v.renderer.getContents()) if (doc) drawFixedHighlights(v, doc, undefined, highlights)
}

/** The shown page to read aloud: a fixed-layout spread can start with an empty frame. */
export function readableContent(v: FoliateView | null | undefined): { doc: Document } | undefined {
  const all = v?.renderer.getContents() ?? []
  return all.find((c) => c.doc?.body && (c.doc.body.textContent ?? '').trim()) ?? all[0]
}

/**
 * Page numbers the same on every device and text size: a PDF's own pages, else foliate's
 * locations (1500 characters each, like Kindle locations). Null when not known yet.
 */
export function pageNumbers(l: Pick<Location, 'location' | 'section'> | null | undefined, fixedLayout: boolean): { page: number; pages: number } | null {
  const src = fixedLayout ? l?.section : l?.location
  if (!src || !(src.total > 0)) return null
  return { page: Math.min(src.total, Math.max(1, src.current + 1)), pages: src.total }
}

/**
 * Margin sketches in a reflowable book: a strip at the end of the paragraph the sketch's text
 * ends in. Added inside the paragraph, so CFIs of everything after it stay the same. Fixed-layout
 * pages (PDF) can't make room, so there the passage shows as a highlight that opens the sketch.
 */
export function placeBookSketches(v: FoliateView | null | undefined, doc: Document, index: number, highlights: { id: string; cfi?: string; color: string; sketch?: string }[]) {
  if (!v || isFixed(v) || !doc.body) return
  removeStrips(doc.body)
  const mine = highlights.filter((h) => h.sketch && h.cfi)
  if (!mine.length) return
  injectSketchStyles(doc)
  for (const h of mine) {
    const sk = parseSketch(h.sketch)
    if (!sk) continue
    try {
      const r = v.resolveNavigation(h.cfi!)
      if (r?.index !== index || !r.anchor) continue
      const range = r.anchor(doc)
      if (!range || !('endContainer' in range)) continue
      placeStrip(doc.body, range.endContainer, sketchStrip(doc, h.id, (['yellow', 'green', 'blue', 'pink'].includes(h.color) ? h.color : 'pink') as SketchColor, sk))
    } catch {
      // a sketch from another edition of the file
    }
  }
}

interface CommentedMark {
  id: string
  cfi?: string
  color: string
  note?: string | null
  sketch?: string
  ink?: unknown
  createdAt?: number
  modifiedAt?: number | null
}

/**
 * Comments on highlights in a reflowable book: a card at the end of the paragraph the highlight
 * ends in, shown without a tap (lib/comments.ts). Added inside the paragraph as its last child, so
 * CFIs of everything else stay the same. Fixed-layout pages (PDF) can't make room: none there.
 */
export function placeBookComments(v: FoliateView | null | undefined, doc: Document, index: number, highlights: CommentedMark[], opts: { paper?: boolean } = {}) {
  if (!v || isFixed(v) || !doc.body) return
  removeComments(doc.body)
  const mine = highlights.filter((h) => h.cfi && h.note?.trim() && !h.sketch && !h.ink)
  if (!mine.length) return
  injectCommentStyles(doc, isDarkPage(doc), opts.paper)
  const boxes = new Map<Node, HTMLElement>()
  const placed: { h: CommentedMark; range: Range }[] = []
  for (const h of mine) {
    try {
      const r = v.resolveNavigation(h.cfi!)
      if (r?.index !== index || !r.anchor) continue
      const range = r.anchor(doc)
      if (range && 'endContainer' in range) placed.push({ h, range: range as Range })
    } catch {
      // a highlight from another edition of the file
    }
  }
  // In reading order, so cards in one paragraph follow the text
  placed.sort((a, b) => a.range.compareBoundaryPoints(Range.START_TO_START, b.range))
  for (const { h, range } of placed) addCommentAt(doc.body, range.endContainer, h, boxes)
}

/** Places the comments again in the chapters on screen (after a comment is added, edited or synced). */
export function replaceBookComments(v: FoliateView | null | undefined, highlights: CommentedMark[], opts: { paper?: boolean } = {}) {
  if (!v || isFixed(v)) return
  for (const { doc, index } of v.renderer.getContents()) if (doc && index !== undefined) placeBookComments(v, doc, index, highlights, opts)
}

/** Places the sketches again in the chapters on screen (after a sketch is added, edited or synced). */
export function replaceBookSketches(v: FoliateView | null | undefined, highlights: { id: string; cfi?: string; color: string; sketch?: string }[]) {
  if (!v || isFixed(v)) return
  for (const { doc, index } of v.renderer.getContents()) if (doc && index !== undefined) placeBookSketches(v, doc, index, highlights)
}

