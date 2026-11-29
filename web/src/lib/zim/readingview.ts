/**
 * Same page for ZIM pages (saved websites): instead of the site's own layout, its main text is
 * shown in the same-page layout of articles (styles.css .article.same-page, SamePage.kt):
 * Literata, 30 text sizes a line, the text size set by the width, lines broken by
 * lib/samepage.ts. So the page looks the same on every device and handwriting lands exactly.
 * Links, pictures and tables stay; the site's styles and menus go. A page without a clear main
 * text (a menu, a portal page) keeps its own layout.
 *
 * Used by the web app's ZIM reader (ZimPage) and the Android app's ZIM pages (zim-android).
 */
import { Readability } from '@mozilla/readability'
import { applySamePageLines } from '../samepage'

/** Set on <html> when the page shows as the reading view. */
export const READING_ATTR = 'data-feeder-reading'

/** A main text shorter than this (letters) isn't worth a reading view. */
const MIN_TEXT = 400

function css(fontBase: string, dark: boolean): string {
  return `
    @font-face { font-family: 'Literata'; src: url('${fontBase}Literata.ttf') format('truetype'); font-weight: 200 900; font-style: normal; font-display: block; }
    @font-face { font-family: 'Literata'; src: url('${fontBase}Literata-Italic.ttf') format('truetype'); font-weight: 200 900; font-style: italic; font-display: block; }
    html { color-scheme: ${dark ? 'dark' : 'light'}; background: ${dark ? '#111412' : '#ffffff'}; color: ${dark ? '#e3e3df' : '#1b1c1a'}; }
    body { margin: 0; }
    .feeder-zim-read {
      --pad: 20px;
      font-size: clamp(10px, calc((100vw - 2 * var(--pad) - 2px) / 30), 24px);
      max-width: calc(30em + 2 * var(--pad));
      margin: 0 auto;
      padding: 24px var(--pad) 48px;
      box-sizing: border-box;
    }
    .feeder-zim-read, .feeder-zim-read * {
      font-family: 'Literata', serif;
      font-optical-sizing: none;
      font-variation-settings: 'opsz' 12;
      letter-spacing: 0;
      word-spacing: 0;
      hyphens: manual;
    }
    .feeder-zim-read h1.feeder-zim-title { font-size: 1.55em; line-height: 1.25; margin: 0 0 0.8em; }
    .feeder-zim-read .article-body { line-height: 1.6; text-align: start; }
    .feeder-zim-read .article-body p { margin: 0 0 1em; text-indent: 0; }
    .feeder-zim-read .article-body p.sp-lines { white-space: pre-line; text-wrap-mode: nowrap; }
    .feeder-zim-read img, .feeder-zim-read video, .feeder-zim-read svg { max-width: 100%; height: auto; }
    .feeder-zim-read table { display: block; overflow-x: auto; border-collapse: collapse; }
    .feeder-zim-read td, .feeder-zim-read th { border: 1px solid ${dark ? '#444' : '#ccc'}; padding: 4px 8px; }
    .feeder-zim-read pre { overflow-x: auto; white-space: pre-wrap; }
    .feeder-zim-read a { color: ${dark ? '#8cd5ac' : '#1f6f4a'}; }
    .feeder-zim-read figure { margin: 1em 0; }
  `
}

/**
 * Shows the page as the reading view, if it has a main text. Returns whether it does. Call it
 * before anything marks the page (highlights, ink, read aloud): it replaces the page's body.
 */
export function applyZimReadingView(doc: Document, fontBase: string, dark = false): boolean {
  const html = doc.documentElement
  if (html.hasAttribute(READING_ATTR)) return true
  let article: { title?: string | null; content?: string | null; textContent?: string | null } | null = null
  try {
    article = new Readability(doc.cloneNode(true) as Document, { charThreshold: MIN_TEXT }).parse()
  } catch {
    return false
  }
  if (!article?.content || (article.textContent ?? '').replace(/\s+/g, '').length < MIN_TEXT) return false
  // The site's own styles would fight the layout
  doc.querySelectorAll('link[rel~="stylesheet"], style').forEach((n) => n.remove())
  const style = doc.createElement('style')
  style.id = 'feeder-zim-reading'
  style.textContent = css(fontBase, dark)
  ;(doc.head ?? html).append(style)
  const title = (article.title ?? doc.title ?? '').trim()
  const wrap = doc.createElement('article')
  wrap.className = 'feeder-zim-read same-page'
  if (title) {
    const h = doc.createElement('h1')
    h.className = 'feeder-zim-title'
    h.textContent = title
    wrap.append(h)
  }
  const body = doc.createElement('div')
  body.className = 'article-body'
  body.innerHTML = article.content
  wrap.append(body)
  doc.body.replaceChildren(wrap)
  html.setAttribute(READING_ATTR, '')
  breakLines(body)
  return true
}

/** Breaks the lines of the plain paragraphs that run the full width of the text. */
function breakLines(body: Element) {
  // The first box: a book page is in columns, and a paragraph's whole box spans several of them
  const width = (body.getClientRects()[0] ?? body.getBoundingClientRect()).width
  for (const p of body.querySelectorAll('p')) {
    if (p.closest('li, blockquote, td, th, aside, figure, table')) continue
    if (Math.abs((p.getClientRects()[0] ?? p.getBoundingClientRect()).width - width) > 1) continue
    applySamePageLines(p)
  }
}
