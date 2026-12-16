/**
 * The script the Android app injects into every ZIM page it shows (ui/compose/zim/ZimReaderScreen.kt):
 * highlights and read aloud marks, with the same code as the web app's ZIM reader (lib/zim/marks.ts),
 * so a highlight made on one is found on the other.
 *
 * Built into app/src/main/assets/zim/feeder-zim.js by `npm run build:android-zim`. Talks to the app
 * through `FeederZim` (a JavaScript interface) and is driven through `window.feederZim`.
 */
import { indexText, rangeFor, type TextIndex } from '../ebook-android/textindex'
import { commentAt, setCommentsShown, toggleOneComment } from '../lib/comments'
import { withInkSketches } from '../lib/sketch'
import { selectionBox } from '../lib/selectionBox'
import { firstVisibleText, highlightAt, injectMarkStyles, keepInView, paintHighlights, readableRoot, scrollToRange, selectionAnchor, sketchAt, type PageMark } from '../lib/zim/marks'

interface Bridge {
  onSelection(json: string): void
  onHighlightTap(id: string): void
  /** A mouse right-click on the selection (json, else 'null') or a saved highlight (id, else ''). */
  onContextMenu(selectionJson: string, highlightId: string): void
  onTtsText(text: string, offset: number): void
}

type ZimWindow = Window & { feederZim?: unknown; FeederZim?: Bridge; CSS: typeof CSS; Highlight: typeof Highlight }
const w = window as unknown as ZimWindow

if (!w.feederZim && document.body) {
  const bridge: Bridge = w.FeederZim ?? (new Proxy({}, { get: (_, name) => (...args: unknown[]) => console.log('FeederZim', String(name), ...args) }) as Bridge)
  let painted = new Map<string, Range>()
  let scrollWanted: string | null = null
  let tts: TextIndex | null = null
  let following = true
  let lastMark: Range | null = null

  // Pages always show as they were saved. The app says whether comments show and if it is in Paper
  const look = (w as unknown as { FEEDER_ZIM_LOOK?: { comments?: boolean; paper?: boolean } }).FEEDER_ZIM_LOOK ?? {}
  let commentsShown = look.comments !== false
  setCommentsShown(document.body, commentsShown)

  injectMarkStyles(document)

  let selTimer = 0
  let lastSent = ''
  /** The selected text, and where it is on screen for the toolbar beside it. */
  const selectionJson = () => {
    const a = selectionAnchor(document)
    return a ? JSON.stringify({ ...a, box: selectionBox(document.getSelection()!.getRangeAt(0)) }) : 'null'
  }
  const sendSelection = (delay: number) => {
    window.clearTimeout(selTimer)
    selTimer = window.setTimeout(() => {
      const json = selectionJson()
      if (json === lastSent) return
      lastSent = json
      bridge.onSelection(json)
    }, delay)
  }
  document.addEventListener('selectionchange', () => sendSelection(350))
  // The toolbar follows the selected text when the page moves or is zoomed
  const moved = () => document.getSelection()?.isCollapsed === false && sendSelection(150)
  document.addEventListener('scroll', moved, { capture: true, passive: true })
  window.visualViewport?.addEventListener('scroll', moved)
  window.visualViewport?.addEventListener('resize', moved)
  document.addEventListener(
    'click',
    (e) => {
      if (document.getSelection()?.isCollapsed === false) return
      if ((e.target as Element | null)?.closest?.('a[href]')) return
      // A tap on a comment: hidden comments open one at a time; else it opens to edit
      const card = commentAt(e.target)
      if (card?.dataset.hl) {
        if (!commentsShown && !card.classList.contains('open')) toggleOneComment(card)
        else bridge.onHighlightTap(card.dataset.hl)
        return
      }
      // A tap on a margin sketch opens it (sketches are highlights with a drawing)
      const sketch = sketchAt(e.target)
      if (sketch) {
        bridge.onHighlightTap(sketch)
        return
      }
      const id = highlightAt(document, e.clientX, e.clientY, painted)
      if (id) bridge.onHighlightTap(id)
    },
    true,
  )
  // Right-click with a mouse: the app opens the highlight toolbar at the pointer. A long press
  // also fires contextmenu; that keeps the system's own selection handling.
  let mouse = false
  document.addEventListener('pointerdown', (e) => (mouse = e.pointerType === 'mouse'), { capture: true, passive: true })
  document.addEventListener('contextmenu', (e) => {
    if (!mouse) return
    const a = selectionAnchor(document)
    const id = a ? '' : (sketchAt(e.target) ?? highlightAt(document, e.clientX, e.clientY, painted) ?? '')
    if (!a && !id) return
    e.preventDefault()
    window.clearTimeout(selTimer)
    bridge.onContextMenu(a ? JSON.stringify(a) : 'null', id)
  })
  // Scrolling the page yourself stops read aloud from scrolling it, until "Go to spoken text"
  document.addEventListener('touchmove', () => (following = false), { passive: true })

  w.feederZim = {
    setHighlights(json: string) {
      const marks = withInkSketches(JSON.parse(json) as (PageMark & { ink?: string })[])
      painted = paintHighlights(document, marks.filter((m) => !m.ink || m.sketch), { paper: look.paper })
      if (scrollWanted && painted.has(scrollWanted)) {
        scrollToRange(document, painted.get(scrollWanted)!)
        scrollWanted = null
      }
    },
    scrollToHighlight(id: string) {
      const r = painted.get(id)
      if (r) scrollToRange(document, r)
      else scrollWanted = id
    },
    /** Shows comments under their paragraphs, or hides them as small bubbles (the top bar's Comments button). */
    setCommentsShown(on: boolean) {
      commentsShown = on
      setCommentsShown(document.body, on)
    },
    /** About a screen down (1) or up (-1). */
    pageBy(dir: number) {
      ;(document.scrollingElement ?? document.documentElement).scrollBy({ top: Math.sign(dir) * innerHeight * 0.9, behavior: 'smooth' })
    },
    clearSelection() {
      document.getSelection()?.removeAllRanges()
      lastSent = 'null'
    },
    /** The page's text for read aloud, and where the text on screen starts in it. */
    ttsText() {
      tts = indexText(readableRoot(document) ?? document.body)
      following = true
      const top = firstVisibleText(document)
      // The first spoken text at or after it (it may be in something read aloud skips)
      const seg = top ? tts.segments.find((s) => s.node === top.node || !!(top.node.compareDocumentPosition(s.node) & Node.DOCUMENT_POSITION_FOLLOWING)) : null
      bridge.onTtsText(tts.text, seg ? seg.start : 0)
    },
    /** Marks the sentence and word being spoken and keeps them on screen. */
    ttsMark(start: number, end: number, wordStart: number, wordEnd: number) {
      if (!tts) tts = indexText(readableRoot(document) ?? document.body)
      const sentence = rangeFor(tts, document, start, end)
      const word = wordEnd > wordStart ? rangeFor(tts, document, wordStart, wordEnd) : null
      if (w.CSS?.highlights && w.Highlight) {
        if (sentence) w.CSS.highlights.set('ra-sentence', new w.Highlight(sentence))
        if (word) w.CSS.highlights.set('ra-word', new w.Highlight(word))
        else w.CSS.highlights.delete('ra-word')
      }
      lastMark = word ?? sentence
      if (lastMark && following) keepInView(document, lastMark)
    },
    ttsClear() {
      w.CSS?.highlights?.delete('ra-sentence')
      w.CSS?.highlights?.delete('ra-word')
      lastMark = null
    },
    ttsFollow() {
      following = true
      if (lastMark) scrollToRange(document, lastMark)
    },
  }
}
