/**
 * Comments on highlights, shown on the page without a tap (like comments in a shared document).
 *
 * "Highlight" is the colour on the text; "comment" is the words written on it (the `note` field,
 * which keeps its name in the database, sync and KOReader). Each block (paragraph, list item…)
 * that holds a commented highlight gets one `.feeder-comments` box as its last child, with one
 * `.feeder-comment` per comment. They hold no text nodes (the words are drawn from data
 * attributes by CSS), so read aloud, tap-to-read and highlight offsets see the same text.
 *
 * Used by the article reader (applyHighlights) and on ZIM pages (lib/zim/marks.ts), which the
 * Android app also runs, so both platforms show comments the same way.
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
export function commentCard(doc: Document, m: CommentMark): HTMLElement {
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
    if (!hit) continue
    // One box per block: put a probe in, see which block it landed in
    const probe = el(doc, 'feeder-comments')
    placeStrip(root, hit.node, probe)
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
  return items.length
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
  const surface = paper ? '#fff' : dark ? '#1d231f' : '#f2f5f3'
  const ink = paper ? '#000' : dark ? '#e8ece9' : '#18201b'
  const ink2 = paper ? '#000' : dark ? '#a9b4ad' : '#55625b'
  const edge = paper ? '#000' : dark ? '#3a443e' : '#dde3df'
  const accent = paper ? '#000' : dark ? '#5bd08f' : '#1f7a4d'
  return `
    .feeder-comments { display: block; margin: 0.5em 0 0.2em; text-indent: 0; font: 14px/1.45 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; }
    .feeder-comment { display: block; position: relative; box-sizing: border-box; margin: 0 0 6px; padding: 8px 12px 8px 30px;
      border-radius: 12px; background: ${surface}; border: 1px solid ${paper ? '#000' : 'transparent'}; color: ${ink}; cursor: pointer;
      text-align: left; white-space: pre-wrap; max-width: 40em; }
    .feeder-comment:focus-visible { outline: 2px solid ${accent}; }
    .feeder-comment::before { content: ''; position: absolute; left: 12px; top: 13px; width: 10px; height: 10px; border-radius: 5px;
      background: var(--fc-dot, #f2c200); ${paper ? 'border: 1px solid #000; box-sizing: border-box;' : ''} }
    .feeder-comment .fc-text, .feeder-comment .fc-when { display: block; }
    .feeder-comment .fc-text::before { content: attr(data-c); }
    .feeder-comment .fc-when::before { content: attr(data-c); font-size: 12px; color: ${ink2}; }
    .feeder-comment .fc-when:empty[data-c=''] { display: none; }
    .feeder-comment.fc-yellow { --fc-dot: ${paper ? '#fff' : '#f2c200'}; }
    .feeder-comment.fc-green { --fc-dot: ${paper ? '#bbb' : '#2fa86a'}; }
    .feeder-comment.fc-blue { --fc-dot: ${paper ? '#777' : '#3b82f6'}; }
    .feeder-comment.fc-pink { --fc-dot: ${paper ? '#000' : '#db4f9b'}; }
    .feeder-comment.active { border-color: ${accent}; }
    .feeder-comments-off .feeder-comments { display: inline; margin: 0 0 0 4px; }
    .feeder-comments-off .feeder-comment:not(.open) { display: inline-block; vertical-align: middle; width: 26px; height: 22px; padding: 0; margin: 0 2px;
      border-radius: 11px; border: 1px solid ${edge}; background: ${paper ? '#fff' : dark ? '#151a17' : '#fff'}; }
    .feeder-comments-off .feeder-comment:not(.open)::before { left: 6px; top: 4px; width: 13px; height: 13px; border-radius: 0; border: 0;
      background: ${accent}; -webkit-mask: ${BUBBLE} center / contain no-repeat; mask: ${BUBBLE} center / contain no-repeat; }
    .feeder-comments-off .feeder-comment:not(.open) > span { display: none; }
    .feeder-comments-off .feeder-comment.open { display: block; margin-top: 6px; }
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
