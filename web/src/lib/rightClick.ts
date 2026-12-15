/**
 * Right-click on a page being read (an article, a ZIM page or an ebook chapter, the last two in
 * their own iframes): finds what was clicked, the selected text or a saved highlight, and where to
 * open the highlight toolbar.
 */

/** The last press on a page. Shared by every document of a reader. */
export interface PagePress {
  /** Made with a mouse or trackpad (not touch, pen or the keyboard) */
  mouse: boolean
  /** Where, in the app's window */
  at: { x: number; y: number }
  /** The text that was selected before it */
  selected: string
}

export const newPress = (): PagePress => ({ mouse: false, at: { x: 0, y: 0 }, selected: '' })

/** A mouse event's place in the app's window, also from inside a (scaled) iframe. */
export function windowPoint(e: MouseEvent): { x: number; y: number } {
  const frame = (e.target as Node | null)?.ownerDocument?.defaultView?.frameElement as HTMLElement | null | undefined
  if (!frame) return { x: e.clientX, y: e.clientY }
  const r = frame.getBoundingClientRect()
  // PDF pages are drawn larger and scaled down
  const scale = frame.offsetWidth ? r.width / frame.offsetWidth : 1
  return { x: r.left + e.clientX * scale, y: r.top + e.clientY * scale }
}

const isMac = () => /mac/i.test(navigator.platform)
const WORD = /[\p{L}\p{N}\p{M}_'’-]/u

/** The word drawn at a point of the page, or null (a gap, a picture, the margin). */
function wordAt(doc: Document, x: number, y: number): Range | null {
  const at = doc.caretRangeFromPoint?.(x, y)
  const node = at?.startContainer
  if (!at || node?.nodeType !== Node.TEXT_NODE) return null
  const text = (node as Text).data
  let start = at.startOffset
  let end = start
  while (start > 0 && WORD.test(text[start - 1])) start--
  while (end < text.length && WORD.test(text[end])) end++
  if (start === end) return null
  const range = doc.createRange()
  range.setStart(node, start)
  range.setEnd(node, end)
  // The caret also lands on the nearest word from the margin: only a word really under the pointer counts
  const under = [...range.getClientRects()].some((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)
  return under ? range : null
}

/**
 * Keeps `press` up to date for a document and handles its right-clicks. Returns how to stop.
 * `onHighlight` opens a saved highlight under the pointer and says whether there was one;
 * `onSelection` takes the selected text and says whether it could.
 */
export function watchRightClick(doc: Document, press: PagePress, on: { highlight: (e: MouseEvent) => boolean; selection: (e: MouseEvent) => boolean }): () => void {
  const down = (e: PointerEvent) => {
    press.mouse = e.pointerType === 'mouse'
    press.at = windowPoint(e)
    press.selected = doc.getSelection()?.toString() ?? ''
  }
  // Text selected with the keyboard has no pointer to open at
  const key = () => (press.mouse = false)
  const menu = (e: MouseEvent) => {
    if (!press.mouse) return
    press.at = windowPoint(e)
    let text = doc.getSelection()?.toString() ?? ''
    // macOS selects the word under the pointer on a right-click: that isn't the reader's own
    // selection, so a saved highlight there comes first, and links keep their own menu
    const own = !!text.trim() && text === press.selected
    if (!own) {
      if (on.highlight(e)) {
        e.preventDefault()
        doc.getSelection()?.removeAllRanges()
        return
      }
      if ((e.target as Element | null)?.closest?.('a[href]')) return
      // The browser selects that word only after this event: do it now, so the options open on it
      const word = !text.trim() && isMac() ? wordAt(doc, e.clientX, e.clientY) : null
      if (word) {
        doc.getSelection()?.removeAllRanges()
        doc.getSelection()?.addRange(word)
        text = word.toString()
      }
    }
    if (text.trim() && on.selection(e)) e.preventDefault()
  }
  doc.addEventListener('pointerdown', down, { capture: true, passive: true })
  doc.addEventListener('keydown', key, { capture: true, passive: true })
  doc.addEventListener('contextmenu', menu)
  return () => {
    doc.removeEventListener('pointerdown', down, { capture: true })
    doc.removeEventListener('keydown', key, { capture: true })
    doc.removeEventListener('contextmenu', menu)
  }
}

/** Top left of a popup at the pointer: below and right of it, flipped where there's no room, inside the window. */
export function popupPlace(at: { x: number; y: number }, size: { width: number; height: number }, win: { width: number; height: number }, gap = 8): { left: number; top: number } {
  const left = at.x + gap + size.width <= win.width - gap ? at.x + gap : at.x - gap - size.width
  const top = at.y + gap + size.height <= win.height - gap ? at.y + gap : at.y - gap - size.height
  return {
    left: Math.max(gap, Math.min(left, win.width - size.width - gap)),
    top: Math.max(gap, Math.min(top, win.height - size.height - gap)),
  }
}

/** Where the highlight options open: at the pointer, or beside text (selected, or a saved highlight's). */
export type HighlightPlace = { x: number; y: number } | { beside: Range }

/**
 * Top left of a popup beside text: centered under it and its touch handles, or over it and the
 * system's own Copy bar where there is no room below. Always inside the window.
 */
export function besidePlace([left, top, right, bottom]: [number, number, number, number], size: { width: number; height: number }, win: { width: number; height: number }, gap = 8): { left: number; top: number } {
  const under = bottom + 32
  const over = top - 72 - size.height
  const lowest = win.height - size.height - gap
  return {
    left: Math.max(gap, Math.min((left + right - size.width) / 2, win.width - size.width - gap)),
    // No room on either side (a long selection): over the text, in the middle of the window
    top: under <= lowest ? under : over >= gap ? over : Math.max(gap, (win.height - size.height) / 2),
  }
}
