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

/** One comment card: no text nodes, CSS shows data-comment and data-when. */
export function commentCard(doc: Document, m: Pick<CommentMark, 'id' | 'color' | 'note' | 'createdAt' | 'modifiedAt'>): HTMLElement {
  const card = el(doc, `feeder-comment fc-${COLORS.includes(m.color) ? m.color : 'yellow'}`)
  card.dataset.hl = m.id
  card.dataset.comment = (m.note ?? '').trim()
  card.dataset.when = commentWhen(m.modifiedAt ?? m.createdAt)
  card.setAttribute('role', 'button')
  card.setAttribute('tabindex', '0')
  card.setAttribute('aria-label', `Comment: ${card.dataset.comment}`)
  const words = el(doc, 'fc-text')
  words.dataset.c = card.dataset.comment
  const when = el(doc, 'fc-when')
  when.dataset.c = card.dataset.when
  card.append(words, when)
  return card
}

/**
 * Adds the comment boxes for `marks` (those with a comment) under `root`, whose text is `full`.
 * Removes boxes added before. Returns how many comments were placed.
 */
export function placeComments(root: ParentNode & Node, full: string, marks: CommentMark[]): number {
  removeComments(root)
  const doc = root.ownerDocument ?? (root as unknown as Document)
  const items = marks
    .filter((m) => m.note?.trim())
    .map((m) => ({ m, at: locateRange(full, m) }))
    .filter((x): x is { m: CommentMark; at: [number, number] } => x.at !== null)
    .sort((a, b) => a.at[0] - b.at[0])
  if (!items.length) return 0
  // Where each text node ends, to find the node a highlight starts in
  const ends: { node: Text; end: number }[] = []
  let total = 0
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    total += n.nodeValue?.length ?? 0
    ends.push({ node: n as Text, end: total })
  }
  const boxes = new Map<Node, HTMLElement>()
  for (const { m, at } of items) {
    const hit = ends.find((e) => e.end > at[0])
    if (hit) addCommentAt(root, hit.node, m, boxes)
  }
  return items.length
}

type CardMark = Pick<CommentMark, 'id' | 'color' | 'note' | 'createdAt' | 'modifiedAt'>

/**
 * Adds one comment card at the end of the block that holds `node`, in that block's box ([boxes]
 * keeps the boxes made so far, one per block). The box goes in as the block's last child, so
 * nothing before it moves (ebook CFIs stay the same).
 */
export function addCommentAt(root: Node, node: Node, m: CardMark, boxes: Map<Node, HTMLElement>) {
  const doc = root.ownerDocument ?? (root as unknown as Document)
  // One box per block: put a probe in, see which block it landed in
  const probe = el(doc, 'feeder-comments')
  placeStrip(root, node, probe)
  const parent = probe.parentNode!
  const existing = boxes.get(parent)
  if (existing) {
    probe.remove()
    existing.append(commentCard(doc, m))
  } else {
    probe.append(commentCard(doc, m))
    boxes.set(parent, probe)
  }
}

export function removeComments(root: ParentNode) {
  root.querySelectorAll('.feeder-comments').forEach((s) => s.remove())
}

/** The comment card under a tap, if any. */
export function commentAt(target: EventTarget | null): HTMLElement | null {
  return ((target as Element | null)?.closest?.('.feeder-comment') as HTMLElement | null) ?? null
}

/** Shows or hides comments on a page: hidden leaves a small bubble where each one is. */
export function setCommentsShown(root: Element, shown: boolean) {
  root.classList.toggle('feeder-comments-off', !shown)
  if (shown) root.querySelectorAll('.feeder-comment.open').forEach((c) => c.classList.remove('open'))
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
