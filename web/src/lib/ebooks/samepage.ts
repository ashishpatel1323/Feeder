/**
 * Same page on every device for ebooks (settings.samePage on the web, the same setting on
 * Android): the page is the same box of text on every screen, only bigger or smaller, so pages
 * and lines break at the same words and handwriting lands where it was written. 30 text sizes a
 * line in Literata, 24 lines a page, line breaks worked out by lib/samepage.ts like articles.
 */
import { applySamePageLines, SAME_PAGE_LINES } from '../samepage'
import type { FoliateView } from '../../vendor/foliate-js/view.js'

export const BOOK_LINES = 24
const MEASURE = 30
const LINE_HEIGHT = 1.6
/** foliate's top and bottom margin (header and footer), px */
const MARGIN = 48

/** The text size for a reader this big: 30 text sizes wide and 24 lines tall must fit. */
export function samePageBookSize(width: number, height: number): number {
  // foliate's column is the width less its gaps (6 to 7 %) and padding: 30 text sizes must fit inside it
  const w = width * 0.84
  const h = Math.max(1, height - 2 * MARGIN)
  return Math.min(24, Math.max(10, Math.min(w / MEASURE, h / (BOOK_LINES * LINE_HEIGHT))))
}

/** Sets the page box on the reader: one column, 30 text sizes wide, 24 lines tall. */
export function applySamePageBox(view: FoliateView, fontSize: number) {
  const r = view.renderer as unknown as HTMLElement
  r.setAttribute('max-column-count', '1')
  r.setAttribute('margin', `${MARGIN}px`)
  r.setAttribute('max-inline-size', `${Math.ceil((fontSize * MEASURE) / 0.88)}px`)
  r.setAttribute('max-block-size', `${Math.floor(fontSize * LINE_HEIGHT * BOOK_LINES)}px`)
}

/** Back to the reader's usual page box (EbooksPage / ebook-android main.ts). */
export function resetPageBox(view: FoliateView) {
  const r = view.renderer as unknown as HTMLElement
  r.setAttribute('max-column-count', '2')
  r.setAttribute('margin', `${MARGIN}px`)
  r.setAttribute('max-inline-size', '720px')
  r.setAttribute('max-block-size', '1440px')
}

/** The book's styles for the same page, after the reader's own (bookCss). */
export function samePageBookCss(fontSize: number, fontBase: string): string {
  return `
    @font-face { font-family: 'Literata'; src: url('${fontBase}Literata.ttf') format('truetype'); font-weight: 200 900; font-style: normal; font-display: block; }
    @font-face { font-family: 'Literata'; src: url('${fontBase}Literata-Italic.ttf') format('truetype'); font-weight: 200 900; font-style: italic; font-display: block; }
    html { font-size: ${fontSize}px !important; }
    body { width: ${MEASURE}em !important; max-width: 100% !important; margin: 0 auto !important; padding: 0 !important; }
    body, p, li, blockquote, dd, div, span, h1, h2, h3, h4, h5, h6 {
      font-family: 'Literata', serif !important; font-optical-sizing: none !important; font-variation-settings: 'opsz' 12 !important;
      letter-spacing: 0 !important; word-spacing: 0 !important; hyphens: manual !important;
    }
    p { line-height: ${LINE_HEIGHT} !important; font-size: 1rem !important; text-indent: 0 !important; margin: 0 0 1em !important; text-align: start !important; }
    p.${SAME_PAGE_LINES} { white-space: pre-line !important; text-wrap-mode: wrap !important; overflow-wrap: anywhere !important; }
  `
}

/** Marks a section's page and breaks its plain paragraphs' lines (the full width of the text). */
export function applySamePageSection(doc: Document) {
  doc.documentElement.classList.add('same-page')
  const body = doc.body
  if (!body) return
  // The first box: a book page is in columns, and a paragraph's whole box spans several of them
  const width = (body.getClientRects()[0] ?? body.getBoundingClientRect()).width
  for (const p of body.querySelectorAll('p')) {
    if (p.closest('li, blockquote, td, th, aside, figure')) continue
    if (Math.abs((p.getClientRects()[0] ?? p.getBoundingClientRect()).width - width) > 1) continue
    applySamePageLines(p)
  }
}
