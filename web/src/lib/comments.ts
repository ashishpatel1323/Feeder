/**
 * Comments on highlights, shown on the page without a tap (like comments in a shared document).
 *
 * "Highlight" is the colour on the text; "comment" is the words written on it (the `note` field,
 * which keeps its name in the database, sync and KOReader). Each block (paragraph, list item…)
 * that holds a commented highlight gets one `.feeder-comments` box as its last child, with one
 * `.feeder-comment` per comment. They hold no text nodes (the words are drawn from data
 * attributes by CSS), so read aloud, tap-to-read and highlight offsets see the same text.
 *
 * Used by the article reader (applyHighlights), on ZIM pages (lib/zim/marks.ts) and in ebooks
 * (lib/ebooks/nav.ts placeBookComments), which the Android app also runs, so both platforms show
 * comments the same way.
 */
import { locateRange } from './textanchor'
import { placeStrip } from './sketch'

export interface CommentMark {
  id: string
  /** The highlighted words, quoted at the top of the card. */
  text: string
  start: number
  prefix: string
  color: string
  note?: string | null
  createdAt?: number
  modifiedAt?: number | null
}

const COLORS = ['yellow', 'green', 'blue', 'pink']

/** "Today 9:14", "Yesterday", "3 Dec": when a comment was written or last changed. */
export function commentWhen(at: number | null | undefined, now = Date.now()): string {
  if (!at) return ''
  const d = new Date(at)
  const today = new Date(now)
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((day(today) - day(d)) / 86_400_000)
  if (diff === 0) return `Today ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
  if (diff === 1) return 'Yesterday'
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(d.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }) })
}

function el(doc: Document, cls: string): HTMLElement {
  // XHTML pages need the namespace, or the element isn't an HTML element
  const e = doc.createElementNS('http://www.w3.org/1999/xhtml', 'span') as HTMLElement
  e.className = cls
  e.setAttribute('contenteditable', 'false')
  return e
}

/** The highlighted words as the card quotes them: one line, cut with "…" when long. */
export function commentQuote(text: string | null | undefined, max = 70): string {
  const t = (text ?? '').replace(/\s+/g, ' ').trim()
  if (!t) return ''
  return `\u201c${t.length > max ? `${t.slice(0, max - 1).trimEnd()}\u2026` : t}\u201d`
}

type CardMark = Pick<CommentMark, 'id' | 'color' | 'note' | 'createdAt' | 'modifiedAt'> & { text?: string }

/**
 * One comment card: no text nodes, CSS shows the data attributes. `n` is the comment's number on
 * the page, the same number as the dot after its highlighted words, so the two can be matched.
 */
export function commentCard(doc: Document, m: CardMark, n?: number): HTMLElement {
  const card = el(doc, `feeder-comment fc-${COLORS.includes(m.color) ? m.color : 'yellow'}`)
  card.dataset.hl = m.id
  card.dataset.comment = (m.note ?? '').trim()
  card.dataset.when = commentWhen(m.modifiedAt ?? m.createdAt)
  const quote = commentQuote(m.text)
  card.setAttribute('role', 'button')
  card.setAttribute('tabindex', '0')
  card.setAttribute('aria-label', `Comment${n ? ` ${n}` : ''}${quote ? ` on ${quote}` : ''}: ${card.dataset.comment}`)
  if (n) {
    card.dataset.n = String(n)
    const num = el(doc, 'fc-n')
    num.dataset.c = String(n)
    card.append(num)
  }
  if (quote) {
    const q = el(doc, 'fc-quote')
    q.dataset.c = quote
    card.append(q)
  }
  const words = el(doc, 'fc-text')
  words.dataset.c = card.dataset.comment
  const when = el(doc, 'fc-when')
  when.dataset.c = card.dataset.when
  card.append(words, when)
  return card
}

/**
 * Adds the comment boxes for `marks` (those with a comment) under `root`, whose text is `full`.
 * Removes boxes added before. Comments are numbered 1, 2, 3… in reading order; the highlight's
 * last <mark> (articles) gets the same number, shown after the words. Returns, in that order,
 * each placed comment with its number and where its words are in `full`.
 */
export function placeComments(root: ParentNode & Node, full: string, marks: CommentMark[]): { m: CommentMark; n: number; at: [number, number] }[] {
  removeComments(root)
  const doc = root.ownerDocument ?? (root as unknown as Document)
  const items = marks
    .filter((m) => m.note?.trim())
    .map((m) => ({ m, at: locateRange(full, m) }))
    .filter((x): x is { m: CommentMark; at: [number, number] } => x.at !== null)
    .sort((a, b) => a.at[0] - b.at[0] || a.at[1] - b.at[1])
  if (!items.length) return []
  // Where each text node ends, to find the node a highlight starts in
  const ends: { node: Text; end: number }[] = []
  let total = 0
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    total += n.nodeValue?.length ?? 0
    ends.push({ node: n as Text, end: total })
  }
  const boxes = new Map<Node, HTMLElement>()
  const out: { m: CommentMark; n: number; at: [number, number] }[] = []
  for (const { m, at } of items) {
    const hit = ends.find((e) => e.end > at[0])
    if (!hit) continue
    const n = out.length + 1
    addCommentAt(root, hit.node, m, boxes, n)
    const owned = root.querySelectorAll<HTMLElement>(`mark[data-hl="${cssId(m.id)}"]`)
    if (owned.length) owned[owned.length - 1].dataset.n = String(n)
    out.push({ m, n, at })
  }
  return out
}

const cssId = (id: string) => id.replace(/["\\]/g, '\\$&')

/**
 * Adds one comment card at the end of the block that holds `node`, in that block's box ([boxes]
 * keeps the boxes made so far, one per block). The box goes in as the block's last child, so
 * nothing before it moves (ebook CFIs stay the same).
 */
export function addCommentAt(root: Node, node: Node, m: CardMark, boxes: Map<Node, HTMLElement>, n?: number) {
  const doc = root.ownerDocument ?? (root as unknown as Document)
  // One box per block: put a probe in, see which block it landed in
  const probe = el(doc, 'feeder-comments')
  placeStrip(root, node, probe)
  const parent = probe.parentNode!
  const existing = boxes.get(parent)
  if (existing) {
    probe.remove()
    existing.append(commentCard(doc, m, n))
  } else {
    probe.append(commentCard(doc, m, n))
    boxes.set(parent, probe)
  }
}

export function removeComments(root: ParentNode) {
  root.querySelectorAll('.feeder-comments').forEach((s) => s.remove())
  root.querySelectorAll('.feeder-cm-layer').forEach((s) => s.remove())
  root.querySelectorAll<HTMLElement>('mark[data-n]').forEach((m) => delete m.dataset.n)
}

/**
 * While the pointer is on a comment card, its highlighted words (and their number) get a ring,
 * so it's plain which words it is about. Returns a function that stops it.
 */
export function ringOnHover(root: Element | Document): () => void {
  const ringed = new Set<Element>()
  const clear = () => {
    ringed.forEach((e) => e.classList.remove('fc-ring'))
    ringed.clear()
  }
  const over = (e: Event) => {
    const card = commentAt(e.target)
    clear()
    const id = card?.dataset.hl
    if (!id) return
    ;(root as ParentNode).querySelectorAll(`mark[data-hl="${cssId(id)}"], .feeder-cn[data-hl="${cssId(id)}"]`).forEach((x) => {
      x.classList.add('fc-ring')
      ringed.add(x)
    })
  }
  root.addEventListener('pointerover', over)
  root.addEventListener('focusin', over)
  return () => {
    root.removeEventListener('pointerover', over)
    root.removeEventListener('focusin', over)
    clear()
  }
}

/**
 * The comment numbers after highlighted words on pages whose highlights aren't elements (ZIM
 * pages use CSS Custom Highlights): small dots in a layer over the page, so the page's text is
 * untouched. Placed again when the page's size changes.
 */
export function placeNumberDots(doc: Document, items: { id: string; n: number; color: string; range: Range }[]) {
  doc.getElementById('feeder-cn-layer')?.remove()
  const w = doc.defaultView as (Window & { __feederCnRo?: ResizeObserver; ResizeObserver?: typeof ResizeObserver }) | null
  w?.__feederCnRo?.disconnect()
  if (!items.length || !doc.body) return
  const layer = el(doc, 'feeder-cn-layer')
  layer.id = 'feeder-cn-layer'
  layer.setAttribute('aria-hidden', 'true')
  const dots = items.map(({ id, n, color }) => {
    const d = el(doc, `feeder-cn fc-${COLORS.includes(color) ? color : 'yellow'}`)
    d.dataset.hl = id
    d.dataset.n = String(n)
    layer.append(d)
    return d
  })
  doc.body.append(layer)
  const place = () => {
    const origin = layer.getBoundingClientRect()
    items.forEach(({ range }, i) => {
      const rects = [...range.getClientRects()].filter((r) => r.width || r.height)
      const last = rects[rects.length - 1]
      dots[i].style.display = last ? '' : 'none'
      if (!last) return
      dots[i].style.left = `${last.right - origin.left + 1}px`
      dots[i].style.top = `${last.top - origin.top - 9}px`
    })
  }
  // Cards first (moving them changes where the words are), then the dots
  floatComments(doc)
  place()
  if (w?.ResizeObserver) {
    const ro = new w.ResizeObserver(() => {
      floatComments(doc)
      place()
    })
    ro.observe(doc.body)
    w.__feederCnRo = ro
  }
}

/** A moved comment box remembers where it belongs, so it can go back (comments hidden, a narrow window). */
type Floatable = HTMLElement & { __fcHome?: Element }

/** Room (px) the page must leave to the right of a paragraph before its comments move there. */
const FLOAT_MIN = 260

/**
 * On a page with room to the right of its text (a ZIM site in a wide window), comment boxes move
 * into that margin, level with their paragraph, like comments in a shared document. Without the
 * room, or with comments hidden, they stay under the paragraph. Pages whose text isn't elements
 * we own (ZIM) only: articles do this with CSS (has-margin).
 */
export function floatComments(doc: Document) {
  const body = doc.body
  if (!body) return
  const boxes = [...doc.querySelectorAll<Floatable>('.feeder-comments')]
  // Back home first, so paragraphs are measured as the page lays them out
  for (const b of boxes) {
    const home = b.__fcHome
    if (home && b.parentElement !== home && home.isConnected) {
      home.append(b)
      b.classList.remove('fc-floated')
      b.style.removeProperty('left')
      b.style.removeProperty('top')
      b.style.removeProperty('width')
    }
  }
  doc.getElementById('feeder-cm-layer')?.remove()
  if (!boxes.length || body.classList.contains('feeder-comments-off')) return
  const view = doc.documentElement.clientWidth
  const placed = boxes
    .map((b) => ({ b, home: b.parentElement!, r: b.parentElement!.getBoundingClientRect() }))
    .filter((x) => x.home !== body)
  if (!placed.length || placed.some((x) => view - x.r.right < FLOAT_MIN || somethingBeside(body, x.home, x.r, Math.min(300, view - x.r.right - 40)))) return
  const layer = el(doc, 'feeder-cm-layer')
  layer.id = 'feeder-cm-layer'
  body.append(layer)
  const origin = layer.getBoundingClientRect()
  placed.sort((a, b) => a.r.top - b.r.top)
  let below = -Infinity
  for (const { b, home, r } of placed) {
    b.__fcHome = home
    const width = Math.min(300, view - r.right - 40)
    b.classList.add('fc-floated')
    b.style.left = `${r.right - origin.left + 20}px`
    b.style.width = `${width}px`
    layer.append(b)
    const top = Math.max(r.top - origin.top, below + 8)
    b.style.top = `${top}px`
    below = top + b.offsetHeight
  }
}

/**
 * Whether the page shows something of its own where a paragraph's comments would go in the right
 * margin (a site's sidebar or menu beside the text), so the cards would cover it: a visible
 * sibling of the paragraph or of one of its containers, to the right of it, at its height.
 */
function somethingBeside(body: HTMLElement, home: Element, r: DOMRect, width: number): boolean {
  const left = r.right + 20
  const right = left + width
  const top = r.top
  const bottom = r.top + Math.max(r.height, 120)
  for (let el: Element | null = home; el && el !== body; el = el.parentElement) {
    for (const sib of el.parentElement?.children ?? []) {
      if (sib === el || sib.classList.contains('feeder-cm-layer') || sib.classList.contains('feeder-cn-layer')) continue
      const b = sib.getBoundingClientRect()
      if (!b.width || !b.height || b.right <= left || b.left >= right || b.bottom <= top || b.top >= bottom) continue
      if (b.left < r.right - 1) continue // spans the text's own column too: a container, not a sidebar
      return true
    }
  }
  return false
}

/** The comment card under a tap, if any. */
export function commentAt(target: EventTarget | null): HTMLElement | null {
  return ((target as Element | null)?.closest?.('.feeder-comment') as HTMLElement | null) ?? null
}

/** Shows or hides comments on a page: hidden leaves a small bubble where each one is. */
export function setCommentsShown(root: Element, shown: boolean) {
  root.classList.toggle('feeder-comments-off', !shown)
  if (shown) root.querySelectorAll('.feeder-comment.open').forEach((c) => c.classList.remove('open'))
  // Comments moved beside their paragraph go back as bubbles, and out again when shown
  const doc = root.ownerDocument
  if (doc && root === doc.body && (root.querySelector('.feeder-cm-layer') || (shown && doc.getElementById('feeder-cn-layer')))) {
    // The dots follow their words when the page reflows (ResizeObserver in placeNumberDots)
    floatComments(doc)
  }
}

/** With comments hidden, a tap on a bubble opens (or closes) just that comment. */
export function toggleOneComment(card: HTMLElement) {
  card.classList.toggle('open')
}

const BUBBLE =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2.4' stroke-linejoin='round'%3E%3Cpath d='M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z'/%3E%3C/svg%3E\")"

/**
 * The look of comments, for pages that don't load the app's styles (ZIM pages). The app's own
 * styles.css has the same rules with its tokens. `paper` = black on white, no tints.
 */
export function commentCss(dark: boolean, paper = false): string {
  const ink = paper ? '#000' : dark ? '#f0f3f1' : '#111813'
  const ink2 = paper ? '#000' : dark ? '#b9c3bd' : '#4a564f'
  const edge = paper ? '#000' : dark ? '#3a443e' : '#dde3df'
  const accent = paper ? '#000' : dark ? '#5bd08f' : '#1f7a4d'
  // Each card is tinted in its highlight colour, with a bar of that colour, so it stands out from the page text
  const tint = (bar: string, light: string, night: string) => `--fc-bar: ${paper ? '#000' : bar} !important; --fc-bg: ${paper ? '#fff' : dark ? night : light} !important;`
  // The page's own styles (ZIM sites) can't override the card, so most rules are !important
  return `
    .feeder-comments { display: block !important; margin: 0.6em 0 0.4em !important; text-indent: 0 !important; font: 500 15px/1.45 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif !important; letter-spacing: normal !important; text-transform: none !important; }
    .feeder-comment { display: block !important; position: relative !important; box-sizing: border-box !important; margin: 0 0 8px !important; padding: 10px 14px 10px 38px !important;
      border-radius: 12px !important; background: var(--fc-bg) !important; border: ${paper ? '2px' : '1px'} solid var(--fc-bar) !important; border-left-width: 5px !important;
      color: ${ink} !important; cursor: pointer; text-align: left !important; white-space: pre-wrap !important; font-style: normal !important; max-width: 40em;
      box-shadow: ${paper ? 'none' : dark ? '0 2px 8px rgba(0,0,0,.45)' : '0 2px 8px rgba(0,0,0,.12)'} !important; float: none !important;
      break-inside: avoid !important; -webkit-column-break-inside: avoid !important; }
    .feeder-comment:focus-visible { outline: 2px solid ${accent} !important; }
    .feeder-comment::before { content: '' !important; position: absolute !important; left: 12px !important; top: 12px !important; width: 18px !important; height: 18px !important;
      background: var(--fc-bar) !important; -webkit-mask: ${BUBBLE} center / contain no-repeat; mask: ${BUBBLE} center / contain no-repeat; }
    .feeder-comment .fc-text, .feeder-comment .fc-when { display: block !important; color: inherit !important; font: inherit !important; font-style: normal !important;
      background: none !important; margin: 0 !important; padding: 0 !important; border: 0 !important; text-decoration: none !important; }
    .feeder-comment .fc-text::before { content: attr(data-c); }
    .feeder-comment .fc-when::before { content: attr(data-c); font-size: 12px !important; font-weight: 400 !important; color: ${ink2} !important; }
    .feeder-comment .fc-when:empty[data-c=''] { display: none !important; }
    .feeder-comment.fc-yellow { ${tint('#d9a800', '#fff4c2', '#3d3412')} }
    .feeder-comment.fc-green { ${tint('#2fa86a', '#dcf3e6', '#163323')} }
    .feeder-comment.fc-blue { ${tint('#3b82f6', '#dfeafe', '#172a48')} }
    .feeder-comment.fc-pink { ${tint('#db4f9b', '#fbe0ef', '#3d1a2e')} }
    .feeder-comment.active { outline: 2px solid ${accent} !important; outline-offset: 1px; }
    .feeder-comments-off .feeder-comments { display: inline !important; margin: 0 0 0 4px !important; }
    .feeder-comments-off .feeder-comment:not(.open) { display: inline-block !important; vertical-align: middle; width: 28px !important; height: 24px !important; padding: 0 !important; margin: 0 2px !important;
      border-radius: 12px !important; border: 1px solid ${edge} !important; background: ${paper ? '#fff' : dark ? '#151a17' : '#fff'} !important; box-shadow: none !important; }
    .feeder-comments-off .feeder-comment:not(.open)::before { left: 6px !important; top: 4px !important; width: 15px !important; height: 15px !important; background: ${accent} !important; }
    .feeder-comments-off .feeder-comment:not(.open) > span { display: none !important; }
    .feeder-comments-off .feeder-comment.open { display: block !important; margin-top: 6px !important; }
    .feeder-comment[data-n]::before { display: none !important; }
    .feeder-comment .fc-n { position: absolute !important; left: 10px !important; top: 10px !important; width: 22px !important; height: 22px !important; border-radius: 11px !important;
      background: var(--fc-bar) !important; color: ${paper ? '#fff' : dark ? '#111' : '#fff'} !important; text-align: center !important; font: 700 12.5px/22px system-ui, -apple-system, sans-serif !important; }
    .feeder-comment .fc-n::before { content: attr(data-c); }
    .feeder-comment .fc-quote { display: block !important; margin: 0 0 2px !important; color: ${ink2} !important; font: italic 400 14px/1.4 Georgia, 'Times New Roman', serif !important;
      white-space: nowrap !important; overflow: hidden !important; text-overflow: ellipsis !important; }
    .feeder-comment .fc-quote::before { content: attr(data-c); }
    .feeder-comments-off .feeder-comment[data-n]:not(.open) { width: auto !important; padding: 0 8px 0 25px !important; }
    .feeder-comments-off .feeder-comment[data-n]:not(.open)::before { display: block !important; }
    .feeder-comments-off .feeder-comment:not(.open) > .fc-n { display: inline !important; position: static !important; background: none !important; color: ${accent} !important; font: 700 12px/22px system-ui, sans-serif !important; width: auto !important; height: auto !important; }
    .feeder-cn-layer { position: absolute !important; left: 0 !important; top: 0 !important; width: 0 !important; height: 0 !important; overflow: visible !important; pointer-events: none !important; z-index: 2 !important; }
    .feeder-cn { position: absolute !important; display: block !important; min-width: 15px !important; height: 15px !important; padding: 0 3px !important; box-sizing: border-box !important; border-radius: 8px !important;
      background: var(--fc-bar) !important; color: ${paper ? '#fff' : dark ? '#111' : '#fff'} !important; text-align: center !important; font: 700 10px/15px system-ui, -apple-system, sans-serif !important; }
    .feeder-cn::before { content: attr(data-n); }
    .feeder-cn.fc-yellow { --fc-bar: ${paper ? '#000' : '#d9a800'}; } .feeder-cn.fc-green { --fc-bar: ${paper ? '#000' : '#2fa86a'}; }
    .feeder-cn.fc-blue { --fc-bar: ${paper ? '#000' : '#3b82f6'}; } .feeder-cn.fc-pink { --fc-bar: ${paper ? '#000' : '#db4f9b'}; }
    .feeder-cn.fc-ring { box-shadow: 0 0 0 2px ${accent} !important; }
    .feeder-cm-layer { position: absolute !important; left: 0 !important; top: 0 !important; width: 0 !important; height: 0 !important; overflow: visible !important; z-index: 3 !important; }
    .feeder-comments.fc-floated { position: absolute !important; margin: 0 !important; }
    .feeder-comments.fc-floated .feeder-comment { max-width: none !important; }
  `
}

/** Adds (or updates) the comment styles in a page that doesn't load the app's styles. */
export function injectCommentStyles(doc: Document, dark: boolean, paper = false) {
  let style = doc.getElementById('feeder-comment-style')
  if (!style) {
    style = doc.createElementNS('http://www.w3.org/1999/xhtml', 'style')
    style.id = 'feeder-comment-style'
    ;(doc.head ?? doc.documentElement).append(style)
  }
  const css = commentCss(dark, paper)
  if (style.textContent !== css) style.textContent = css
}
