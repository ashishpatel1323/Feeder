/**
 * Reading view for ZIM pages (saved websites): instead of the site's own layout, its main text is
 * shown like an article: Literata at the reader's text size (READER_SIZE_VAR, set per device),
 * lines no longer than about 70 letters. Links, pictures and tables stay; the site's styles and menus go. A page without a clear main
 * text (a menu, a portal page) keeps its own layout.
 *
 * Used by the web app's ZIM reader (ZimPage) and the Android app's ZIM pages (zim-android).
 */
import { Readability } from '@mozilla/readability'

/** Set on <html> when the page shows as the reading view. */
export const READING_ATTR = 'data-feeder-reading'

/** A main text shorter than this (letters) isn't worth a reading view. */
const MIN_TEXT = 400

/** The CSS variable on <html> with the reader's text size. */
export const READER_SIZE_VAR = '--feeder-text-size'

/** Sets the reading view's text size (px); the page reflows at once. */
export function setZimReadingSize(doc: Document, px: number) {
  doc.documentElement.style.setProperty(READER_SIZE_VAR, `${px}px`)
}

function css(fontBase: string, dark: boolean): string {
  return `
    @font-face { font-family: 'Literata'; src: url('${fontBase}Literata.ttf') format('truetype'); font-weight: 200 900; font-style: normal; font-display: block; }
    @font-face { font-family: 'Literata'; src: url('${fontBase}Literata-Italic.ttf') format('truetype'); font-weight: 200 900; font-style: italic; font-display: block; }
    html { color-scheme: ${dark ? 'dark' : 'light'}; background: ${dark ? '#111412' : '#ffffff'}; color: ${dark ? '#e3e3df' : '#1b1c1a'}; }
    body { margin: 0; }
    .feeder-zim-read {
      --pad: 20px;
      font-size: var(${READER_SIZE_VAR}, 18px);
      max-width: calc(34em + 2 * var(--pad));
      margin: 0 auto;
      padding: 24px var(--pad) 48px;
      box-sizing: border-box;
    }
    .feeder-zim-read, .feeder-zim-read * {
      font-family: 'Literata', serif;
      font-optical-sizing: none;
    }
    .feeder-zim-read h1.feeder-zim-title { font-size: 1.55em; line-height: 1.25; margin: 0 0 0.8em; }
    .feeder-zim-read .article-body { line-height: 1.6; text-align: start; }
    .feeder-zim-read .article-body p { margin: 0 0 1em; text-indent: 0; }
    .feeder-zim-read img, .feeder-zim-read video, .feeder-zim-read svg { max-width: 100%; height: auto; }
    .feeder-zim-read table { display: block; overflow-x: auto; border-collapse: collapse; }
    .feeder-zim-read td, .feeder-zim-read th { border: 1px solid ${dark ? '#444' : '#ccc'}; padding: 4px 8px; }
    .feeder-zim-read pre { overflow-x: auto; white-space: pre-wrap; }
    .feeder-zim-read a { color: ${dark ? '#8cd5ac' : '#1f6f4a'}; }
    .feeder-zim-read figure { margin: 1em 0; }
  `
}

const fontUrls = new Map<string, Promise<string | null>>()

/**
 * Zimit pages rewrite every URL they load (fonts too) into the archive, where Literata isn't, so
 * the @font-face above fails there. The font is fetched here, outside the page, and handed to it
 * as a blob: URL, which the rewriting leaves alone.
 */
function addLiterata(doc: Document, fontBase: string) {
  if (typeof URL.createObjectURL !== 'function' || !/^https?:/.test(fontBase)) return
  const blobUrl = (file: string) => {
    const url = fontBase + file
    let p = fontUrls.get(url)
    if (!p) {
      p = fetch(url)
        .then((r) => (r.ok ? r.blob() : null))
        .then((b) => (b ? URL.createObjectURL(b) : null))
        .catch(() => null)
      fontUrls.set(url, p)
    }
    return p
  }
  void Promise.all([blobUrl('Literata.ttf'), blobUrl('Literata-Italic.ttf')]).then(([normal, italic]) => {
    if (!normal || doc.getElementById('feeder-zim-font')) return
    const style = doc.createElement('style')
    style.id = 'feeder-zim-font'
    style.textContent =
      `@font-face { font-family: 'Literata'; src: url('${normal}') format('truetype'); font-weight: 200 900; font-style: normal; font-display: swap; }` +
      (italic ? `@font-face { font-family: 'Literata'; src: url('${italic}') format('truetype'); font-weight: 200 900; font-style: italic; font-display: swap; }` : '')
    ;(doc.head ?? doc.documentElement).append(style)
  })
}

/**
 * Shows the page as the reading view, if it has a main text. Returns whether it does. Call it
 * before anything marks the page (highlights, ink, read aloud): it replaces the page's body.
 */
export function applyZimReadingView(doc: Document, fontBase: string, dark = false, textSize = 18): boolean {
  const html = doc.documentElement
  setZimReadingSize(doc, textSize)
  if (html.hasAttribute(READING_ATTR)) return true
  let article: { title?: string | null; content?: Node | null; textContent?: string | null } | null = null
  try {
    article = new Readability(doc.cloneNode(true) as Document, {
      charThreshold: MIN_TEXT,
      // Kept as elements, never as HTML text: zimit's replay script changes addresses in innerHTML,
      // and turned a picture's /_assets/a.svg into _assets/a.svg, which isn't in the book
      serializer: (el) => el,
    }).parse()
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
  addLiterata(doc, fontBase)
  const title = (article.title ?? doc.title ?? '').trim()
  const wrap = doc.createElement('article')
  wrap.className = 'feeder-zim-read'
  if (title) {
    const h = doc.createElement('h1')
    h.className = 'feeder-zim-title'
    h.textContent = title
    wrap.append(h)
  }
  const body = doc.createElement('div')
  body.className = 'article-body'
  body.append(...article.content.childNodes)
  wrap.append(body)
  doc.body.replaceChildren(wrap)
  html.setAttribute(READING_ATTR, '')
  return true
}
