/**
 * Handwriting on the page, the way Kobo's stylus notes work: ink stays exactly where it was
 * written, but only while the text is laid out the same way. Each note remembers the layout of
 * the paragraph it was written on (its width, font, size, line height and text length: the
 * "signature"). When the layout matches, the ink is drawn back at the same place in that
 * paragraph. When it doesn't (other text size, font or screen: another device), each group of
 * strokes is drawn next to the letter it was written by (InkStroke.a), scaled with the text, so
 * notes show on every device and survive settings changes. Only notes without anchors (written
 * before anchors existed, until they're seen once with their own layout) fall back to a small
 * [✎] marker, where the note can be seen as a picture or the settings switched back.
 *
 * A note is a highlight with an `ink` field (JSON, InkData), anchored to the words it covers,
 * so it syncs like one and older app versions show those words highlighted.
 *
 * DOM only, no app imports: the web app (articles, ZIM pages, ebooks) and the Android app's
 * ZIM and ebook page scripts all use this file.
 */
import { caretAt } from './zim/marks'
import { SKETCH_INK, isDarkPage, type SketchColor } from './sketch'
import { textOf } from './textanchor'

export interface InkStroke {
  c: SketchColor
  /** Width in CSS px. */
  w: number
  /** x, y, x, y, … in CSS px from the note's top left corner. */
  p: number[]
  /**
   * Where the stroke sits in the text, so it can follow its words when the text reflows (other
   * screen, text size or font): [k, ax, ay, fs]. k = the anchor letter, counted in letters
   * (not spaces) from the start of the note's words; ax, ay = that letter's top left corner in
   * the note's coordinates when written; fs = its font size then (CSS px). Strokes written close
   * together share one anchor, so a word written in the margin stays in one piece.
   * A fifth value says the group was written in the margin: 1 right of the paragraph, -1 left
   * of it; then ax is that edge of the paragraph instead, so the note stays in the margin.
   */
  a?: [number, number, number, number] | [number, number, number, number, number]
  /**
   * A big drawing over the text (a circle round lines, a scribble or bracket across them):
   * [k1, k2, x0, y0, x1, y1], the first and last letter it covers (counted like a[0]) and the box
   * of those letters in the note's coordinates when written. On another layout the drawing is
   * stretched to cover the same letters, so it still goes round the same words.
   */
  b?: [number, number, number, number, number, number]
}

export interface InkData {
  v: 1
  /** Layout signature of the paragraph it was written on (see layoutSig). */
  sig: string
  /** Where the note's top left corner is from the paragraph's top left corner, CSS px. */
  ox: number
  oy: number
  w: number
  h: number
  s: InkStroke[]
  /**
   * The text size it was written at (CSS px), on a "same page" layout (settings.samePage), where
   * the page is the same on every device but bigger or smaller: there the note is drawn back at
   * the same place scaled by the text size now.
   */
  em?: number
  /** The reader settings it was written with, to switch back to (surface-specific). */
  prefs?: Record<string, unknown>
}

export interface PageInk {
  id: string
  data: InkData
  /** Where its words are on this page now; null when they can't be found. */
  range: Range | null
}

const COLORS: SketchColor[] = ['yellow', 'green', 'blue', 'pink']
const SVG_NS = 'http://www.w3.org/2000/svg'
const HTML_NS = 'http://www.w3.org/1999/xhtml'
const BLOCK = /^(P|LI|BLOCKQUOTE|H[1-6]|PRE|DD|DT|TD|TH|FIGCAPTION|CAPTION|DIV|SECTION|ARTICLE|BODY)$/

export function parseInk(raw: string | null | undefined): InkData | null {
  if (!raw) return null
  try {
    const v = JSON.parse(raw) as Partial<InkData>
    if (!v || typeof v.sig !== 'string' || !Array.isArray(v.s)) return null
    const s = v.s
      .filter((st): st is InkStroke => !!st && Array.isArray(st.p) && st.p.length >= 2)
      .map((st) => {
        const a = Array.isArray(st.a) && (st.a.length === 4 || st.a.length === 5) && st.a.every((n) => typeof n === 'number' && Number.isFinite(n)) && st.a[3] > 0 ? (st.a.slice() as InkStroke['a']) : undefined
        const b = Array.isArray(st.b) && st.b.length === 6 && st.b.every((n) => typeof n === 'number' && Number.isFinite(n)) && st.b[1] >= st.b[0] && st.b[4] > st.b[2] && st.b[5] > st.b[3] ? (st.b.slice() as InkStroke['b']) : undefined
        return { c: COLORS.includes(st.c) ? st.c : 'blue', w: typeof st.w === 'number' && st.w > 0 ? st.w : 2, p: st.p.map((n) => (Number.isFinite(n) ? n : 0)), ...(a ? { a } : {}), ...(a && b ? { b } : {}) }
      })
    if (!s.length) return null
    const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0)
    return { v: 1, sig: v.sig, ox: num(v.ox), oy: num(v.oy), w: Math.max(1, num(v.w)), h: Math.max(1, num(v.h)), s, ...(typeof v.em === 'number' && v.em > 0 ? { em: v.em } : {}), ...(v.prefs && typeof v.prefs === 'object' ? { prefs: v.prefs } : {}) }
  } catch {
    return null
  }
}

export function encodeInk(d: InkData): string {
  const r = (n: number) => Math.round(n * 10) / 10
  return JSON.stringify({ ...d, ox: r(d.ox), oy: r(d.oy), w: r(d.w), h: r(d.h), s: d.s.map((st) => ({ c: st.c, w: r(st.w), p: st.p.map(r), ...(st.a ? { a: [Math.round(st.a[0]), r(st.a[1]), r(st.a[2]), r(st.a[3]), ...(st.a[4] ? [Math.sign(st.a[4])] : [])] } : {}), ...(st.a && st.b ? { b: [Math.round(st.b[0]), Math.round(st.b[1]), r(st.b[2]), r(st.b[3]), r(st.b[4]), r(st.b[5])] } : {}) })) })
}

/** A letter of a note's words: its box, relative to the paragraph's top left corner, and font size (CSS px). */
export interface LetterBox {
  x: number
  y: number
  w: number
  h: number
  fs: number
}

function bboxOf(pts: number[], dx = 0, dy = 0) {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity
  for (let i = 0; i < pts.length - 1; i += 2) {
    x0 = Math.min(x0, pts[i] + dx)
    x1 = Math.max(x1, pts[i] + dx)
    y0 = Math.min(y0, pts[i + 1] + dy)
    y1 = Math.max(y1, pts[i + 1] + dy)
  }
  return { x0, y0, x1, y1 }
}

/**
 * Ties each stroke to a letter of the note's words (InkStroke.a). Strokes written close together
 * (a word, a circle and its arrow) form one group and share the letter nearest the group's middle.
 * `letters` are the note's letters (no spaces) in order, in the paragraph's coordinates, the
 * same ones as the note's (ox, oy).
 */
export function anchorStrokes(d: Pick<InkData, 'ox' | 'oy' | 's'>, letters: LetterBox[], edges?: { left: number; right: number }, before = 0, words = letters.length - before): InkStroke[] {
  if (!letters.length) return d.s
  const wordsCount = words
  const fsMid = letters[Math.floor(letters.length / 2)].fs || 16
  const pad = fsMid * 0.6
  const boxes = d.s.map((st) => bboxOf(st.p, d.ox, d.oy))
  // Groups: strokes whose boxes (grown a little) touch
  const parent = d.s.map((_, i) => i)
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i],
        b = boxes[j]
      if (a.x0 - pad <= b.x1 && b.x0 - pad <= a.x1 && a.y0 - pad <= b.y1 && b.y0 - pad <= a.y1) parent[find(i)] = find(j)
    }
  // Everything written in the same margin is one note there (lines of handwriting stay together)
  if (edges && edges.right - edges.left > 40) {
    const sideOf = (b: { x0: number; x1: number }) => (b.x0 >= edges.right - 2 ? 1 : b.x1 <= edges.left + 2 ? -1 : 0)
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const si = sideOf(boxes[i])
        if (si && si === sideOf(boxes[j])) parent[find(i)] = find(j)
      }
  }
  const groups = new Map<number, number[]>()
  boxes.forEach((_, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), i]))
  const out = d.s.map((st) => ({ ...st }))
  for (const members of groups.values()) {
    const x0 = Math.min(...members.map((i) => boxes[i].x0))
    const x1 = Math.max(...members.map((i) => boxes[i].x1))
    const y0 = Math.min(...members.map((i) => boxes[i].y0))
    const y1 = Math.max(...members.map((i) => boxes[i].y1))
    const cx = (x0 + x1) / 2,
      cy = (y0 + y1) / 2
    let best = 0,
      bestD = Infinity
    letters.forEach((l, k) => {
      const dx = cx < l.x ? l.x - cx : cx > l.x + l.w ? cx - l.x - l.w : 0
      // From the middle of the line; below it counts less, so an underline belongs to the line above it
      const mid = l.y + l.h / 2
      const dy = cy >= mid ? (cy - mid) * 0.7 : mid - cy
      // Rows count more than columns: a note beside a line belongs to that line; the note's own words win ties
      const outside = k < before || k >= before + wordsCount ? fsMid * 0.5 : 0
      const dist = Math.hypot(dx, dy * 2) + outside + Math.hypot(cx - l.x - l.w / 2, cy - l.y - l.h / 2) * 0.001
      if (dist < bestD) (bestD = dist), (best = k)
    })
    const l = letters[best]
    // Wholly beside the paragraph: a margin note, kept in the margin
    const side = edges && edges.right - edges.left > 40 ? (x0 >= edges.right - 2 ? 1 : x1 <= edges.left + 2 ? -1 : 0) : 0
    const ax = side === 1 ? edges!.right : side === -1 ? edges!.left : l.x
    // k counts from the start of the note's words (letters before them count negative)
    const k = best - before
    const cover = side ? null : coverOf(letters, x0, y0, x1, y1)
    for (const i of members) {
      out[i].a = side ? [k, ax - d.ox, l.y - d.oy, l.fs || fsMid, side] : [k, ax - d.ox, l.y - d.oy, l.fs || fsMid]
      if (cover) out[i].b = [cover.k1 - before, cover.k2 - before, cover.x0 - d.ox, cover.y0 - d.oy, cover.x1 - d.ox, cover.y1 - d.oy]
      else delete out[i].b
    }
  }
  return out
}

/**
 * The letters a big drawing covers: those whose middles are inside its box, when they run over
 * two lines or more (a tick or an underline covers no lines and keeps its one letter). Returns the
 * first and last of them and the box of all the letters between, or null.
 */
export function coverOf(letters: LetterBox[], x0: number, y0: number, x1: number, y1: number): { k1: number; k2: number; x0: number; y0: number; x1: number; y1: number } | null {
  let k1 = -1,
    k2 = -1
  const lines = new Set<number>()
  letters.forEach((l, k) => {
    const cx = l.x + l.w / 2,
      cy = l.y + l.h / 2
    if (cx < x0 || cx > x1 || cy < y0 || cy > y1) return
    if (k1 < 0) k1 = k
    k2 = k
    lines.add(Math.round(cy / Math.max(1, l.h * 0.8)))
  })
  if (k1 < 0 || k2 - k1 < 5 || lines.size < 2) return null
  return { k1, k2, ...letterExtent(letters, k1, k2) }
}

/** The box round letters k1..k2. */
function letterExtent(letters: LetterBox[], k1: number, k2: number) {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity
  for (let k = Math.max(0, k1); k <= Math.min(letters.length - 1, k2); k++) {
    const l = letters[k]
    x0 = Math.min(x0, l.x)
    y0 = Math.min(y0, l.y)
    x1 = Math.max(x1, l.x + l.w)
    y1 = Math.max(y1, l.y + l.h)
  }
  return { x0, y0, x1, y1 }
}

/**
 * Stretches a value from the box it covered when written to the box those letters have now. Past
 * the box's edges (a circle's curve round the words) it moves by the text's scale instead.
 */
function stretch(v: number, a0: number, a1: number, b0: number, b1: number, scale: number) {
  if (v < a0) return b0 - (a0 - v) * scale
  if (v > a1) return b1 + (v - a1) * scale
  return b0 + ((v - a0) / Math.max(1e-6, a1 - a0)) * (b1 - b0)
}

/**
 * Where the strokes go in the text as it is laid out now: each group next to its letter, scaled
 * by how much bigger or smaller the text is, and moved sideways to stay within `bounds` (in the
 * paragraph's coordinates). Points come back in the paragraph's coordinates. Null when a stroke
 * has no anchor or there are no letters.
 */
export function reflowStrokes(strokes: InkStroke[], letters: LetterBox[], bounds?: { left: number; right: number } | null, edges?: { left: number; right: number }, before = 0): InkStroke[] | null {
  if (!letters.length || !strokes.length || strokes.some((st) => !st.a)) return null
  const placed = strokes.map((st) => {
    const [k, ax, ay, fs, side = 0] = st.a!
    const l = letters[Math.min(Math.max(0, before + Math.round(k)), letters.length - 1)]
    const scale = Math.min(3, Math.max(0.33, (l.fs || fs) / fs))
    // A margin note starts from the paragraph's edge now; others from their letter
    const x = side === 1 && edges ? edges.right : side === -1 && edges ? edges.left : l.x
    // A big drawing over the text: stretched to cover the same letters as when written
    if (st.b && !side) {
      const [k1, k2, bx0, by0, bx1, by1] = st.b
      const i1 = before + Math.round(k1),
        i2 = before + Math.round(k2)
      if (i1 >= 0 && i2 < letters.length && i2 >= i1) {
        const e = letterExtent(letters, i1, i2)
        const p = st.p.map((n, i) => (i % 2 ? stretch(n, by0, by1, e.y0, e.y1, scale) : stretch(n, bx0, bx1, e.x0, e.x1, scale)))
        // A stretched drawing isn't moved back into the column: it covers its words
        return { st: { ...st, w: st.w * scale, p }, key: st.a!.join(',') + ':' + st.b.join(','), side, stretched: true }
      }
    }
    return { st: { ...st, w: st.w * scale, p: st.p.map((n, i) => (i % 2 ? l.y + (n - ay) * scale : x + (n - ax) * scale)) }, key: st.a!.join(','), side, stretched: false }
  })
  if (bounds && bounds.right > bounds.left) {
    const groups = new Map<string, { g: InkStroke[]; side: number }>()
    for (const { st, key, side, stretched } of placed) if (!stretched) groups.set(key, { g: [...(groups.get(key)?.g ?? []), st], side })
    for (const { g, side } of groups.values()) {
      let x0 = Math.min(...g.map((st) => bboxOf(st.p).x0 - st.w))
      let x1 = Math.max(...g.map((st) => bboxOf(st.p).x1 + st.w))
      // A margin note in a narrow margin: shrink it to fit (down to about a third) before it covers text
      const room = side === 1 && edges ? bounds.right - edges.right : side === -1 && edges ? edges.left - bounds.left : 0
      if (side && room > 0 && x1 - x0 > room) {
        const f = Math.max(0.35, room / (x1 - x0))
        const ox = side === 1 ? x0 : x1
        const oy = Math.min(...g.map((st) => bboxOf(st.p).y0))
        for (const st of g) {
          st.w *= f
          for (let i = 0; i < st.p.length; i += 2) {
            st.p[i] = ox + (st.p[i] - ox) * f
            st.p[i + 1] = oy + (st.p[i + 1] - oy) * f
          }
        }
        x0 = Math.min(...g.map((st) => bboxOf(st.p).x0 - st.w))
        x1 = Math.max(...g.map((st) => bboxOf(st.p).x1 + st.w))
      }
      const shift = x1 - x0 > bounds.right - bounds.left || x0 < bounds.left ? bounds.left - x0 : x1 > bounds.right ? bounds.right - x1 : 0
      if (shift) for (const st of g) for (let i = 0; i < st.p.length; i += 2) st.p[i] += shift
    }
  }
  return placed.map((x) => x.st)
}

/** The letters (not spaces) of a range, in order, as boxes relative to `origin` (the paragraph's first box). */
export function letterBoxes(range: Range, origin: { left: number; top: number }): LetterBox[] {
  const doc = range.startContainer.ownerDocument!
  const view = doc.defaultView!
  const root = range.commonAncestorContainer
  const out: LetterBox[] = []
  const walker = doc.createTreeWalker(root.nodeType === Node.TEXT_NODE ? root.parentNode! : root, NodeFilter.SHOW_TEXT)
  const r = doc.createRange()
  const fsOf = new Map<Element, number>()
  for (let n = walker.nextNode() as Text | null; n && out.length < 4000; n = walker.nextNode() as Text | null) {
    if (!range.intersectsNode(n)) continue
    // Text inside our own drawings or markers isn't the page's
    if (n.parentElement?.closest('.feeder-ink, .feeder-ink-mark, .feeder-sketch')) continue
    const from = n === range.startContainer ? range.startOffset : 0
    const to = n === range.endContainer ? range.endOffset : n.length
    const el = n.parentElement
    let fs = el ? fsOf.get(el) : 16
    if (el && fs === undefined) fsOf.set(el, (fs = parseFloat(view.getComputedStyle(el).fontSize) || 16))
    for (let i = from; i < to; i++) {
      if (/\s/.test(n.data[i])) continue
      r.setStart(n, i)
      r.setEnd(n, i + 1)
      const b = r.getClientRects()[0] ?? r.getBoundingClientRect()
      out.push({ x: b.left - origin.left, y: b.top - origin.top, w: b.width, h: b.height, fs: fs ?? 16 })
    }
  }
  return out
}

/** Letters a note's strokes can be tied to besides its words: this many before and after them. */
const LETTER_WINDOW = 80

/**
 * The note's letters plus up to LETTER_WINDOW letters of its paragraphs on each side (a stroke
 * beside the words is tied to the letter it's really next to), and how many come before the words.
 */
export function letterWindow(range: Range, root: Element, origin: { left: number; top: number }): { letters: LetterBox[]; before: number; words: number } {
  const doc = range.startContainer.ownerDocument!
  const ext = doc.createRange()
  const first = blockOf(range.startContainer, root)
  const last = blockOf(range.endContainer, root)
  try {
    ext.setStart(first === root ? range.startContainer : first, first === root ? range.startOffset : 0)
    if (last === root) ext.setEnd(range.endContainer, range.endOffset)
    else ext.setEnd(last, last.childNodes.length)
  } catch {
    const letters = letterBoxes(range, origin)
    return { letters, before: 0, words: letters.length }
  }
  const head = doc.createRange()
  head.setStart(ext.startContainer, ext.startOffset)
  head.setEnd(range.startContainer, range.startOffset)
  const all = letterBoxes(ext, origin)
  const beforeAll = head.collapsed ? 0 : letterBoxes(head, origin).length
  const words = letterBoxes(range, origin).length
  const from = Math.max(0, beforeAll - LETTER_WINDOW)
  return { letters: all.slice(from, beforeAll + words + LETTER_WINDOW), before: beforeAll - from, words }
}

/** The paragraph-like element holding a node, below `root`. */
export function blockOf(node: Node, root: Element): Element {
  let el: Element | null = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement
  while (el && el !== root && !BLOCK.test(el.tagName.toUpperCase())) el = el.parentElement
  return el && root.contains(el) ? el : root
}

/** What has to be the same for ink to land on the same words: width, font, size, line height and text. */
export function layoutSig(block: Element): string {
  const cs = block.ownerDocument.defaultView!.getComputedStyle(block)
  const first = block.getClientRects()[0] ?? block.getBoundingClientRect()
  // Same page on every device: the layout in text-size units, the same on every screen (and the
  // same as the Android app's for a body paragraph, see SamePage.kt)
  if (block.closest('.same-page')) return samePageSig(first.width, parseFloat(cs.fontSize), parseFloat(cs.lineHeight), lettersPerLine(block))
  const family = cs.fontFamily.split(',')[0].trim().replace(/["']/g, '')
  return [Math.round(first.width), cs.fontSize, cs.lineHeight, family, textOf(block).length].join('|')
}

/** A same-page layout's signature: the column width and line height in text-size units. */
export function samePageSig(width: number, fontSize: number, lineHeight: number, lines: number[]): string {
  const fs = fontSize > 0 ? fontSize : 16
  const lh = Number.isFinite(lineHeight) && lineHeight > 0 ? lineHeight / fs : 1.6
  // The letters on each line: two text engines can still break a nearly full line differently,
  // and then the note follows its words instead of being drawn at the same place
  return `same1|${(Math.round((width / fs) * 2) / 2).toFixed(1)}|${lh.toFixed(2)}|literata|${lines.join('.')}`
}

/** How many letters (not spaces) each line of a paragraph has. */
export function lettersPerLine(block: Element): number[] {
  const doc = block.ownerDocument
  const walker = doc.createTreeWalker(block, NodeFilter.SHOW_TEXT)
  const r = doc.createRange()
  const out: number[] = []
  let lastTop = -Infinity
  let lastH = 0
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    if (n.parentElement?.closest('.feeder-ink, .feeder-ink-mark, .feeder-sketch')) continue
    for (let i = 0; i < n.length; i++) {
      if (/\s/.test(n.data[i])) continue
      r.setStart(n, i)
      r.setEnd(n, i + 1)
      const b = r.getClientRects()[0]
      if (!b) continue
      if (!out.length || b.top > lastTop + Math.max(2, lastH * 0.5)) out.push(0), (lastTop = b.top), (lastH = b.height)
      out[out.length - 1]++
    }
  }
  return out
}

/** The text size of a paragraph, CSS px. */
function fontSizeOf(block: Element): number {
  return parseFloat(block.ownerDocument.defaultView!.getComputedStyle(block).fontSize) || 16
}

/** The pressure-aware width of a stroke point, CSS px. */
function widthFor(e: PointerEvent) {
  return e.pointerType === 'pen' && e.pressure > 0 ? 2.2 * (0.5 + e.pressure) : 2.2
}

function pathOf(p: number[], dx = 0, dy = 0): string {
  if (p.length < 4) return `M${p[0] + dx} ${p[1] + dy}l0.01 0`
  let d = `M${p[0] + dx} ${p[1] + dy}`
  for (let i = 2; i < p.length - 2; i += 2) d += `Q${p[i] + dx} ${p[i + 1] + dy} ${(p[i] + p[i + 2]) / 2 + dx} ${(p[i + 1] + p[i + 3]) / 2 + dy}`
  return d + `L${p[p.length - 2] + dx} ${p[p.length - 1] + dy}`
}

/** The note as SVG markup at its own size (for previews and lists). */
export function inkSvg(d: InkData, dark = false): string {
  const paths = d.s.map((st) => `<path d="${pathOf(st.p)}" stroke="${SKETCH_INK[st.c][dark ? 1 : 0]}" stroke-width="${st.w}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`).join('')
  return `<svg xmlns="${SVG_NS}" viewBox="-4 -4 ${d.w + 8} ${d.h + 8}" width="${Math.round(d.w + 8)}" style="max-width:100%;height:auto;max-height:60vh" aria-hidden="true">${paths}</svg>`
}

function injectInkStyles(doc: Document) {
  if (doc.getElementById('feeder-ink-style')) return
  const style = doc.createElementNS(HTML_NS, 'style')
  style.id = 'feeder-ink-style'
  style.textContent = `
    .feeder-ink { position: absolute; overflow: visible; pointer-events: none; z-index: 2; }
    .feeder-ink-mark { cursor: pointer; white-space: nowrap; }
    .feeder-ink-mark::before { content: "[\\270E]"; font-size: 0.85em; padding: 0 0.15em; color: #c2185b; font-weight: 600; }
    .feeder-ink-live { position: fixed; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 2147483647; overflow: visible; }
  `
  ;(doc.head ?? doc.documentElement).append(style)
}

/** Strokes as SVG paths. */
function pathsOf(strokes: InkStroke[], dark: boolean) {
  return strokes.map((st) => `<path d="${pathOf(st.p)}" stroke="${SKETCH_INK[st.c][dark ? 1 : 0]}" stroke-width="${st.w}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`).join('')
}

/** An ink drawing on the page; `local` = its strokes in the drawing's own coordinates, when moved with the text. */
type InkSvg = SVGSVGElement & { feederLocal?: InkStroke[] }

/** Notes already given anchors on this page (so a repaint before the save lands doesn't save again). */
const upgraded = new Set<string>()

/**
 * Draws the notes on the page: ink where the paragraph's layout matches the one it was written
 * with; moved along with its words (InkStroke.a) where it doesn't; a [✎] marker at its words for
 * an old note without anchors. Adds no text, so text offsets stay the same. Returns which notes
 * show as ink. `onUpgrade` gets anchors worked out for an old note seen with its own layout.
 */
export function paintInk(doc: Document, root: Element, inks: PageInk[], onUpgrade?: (id: string, data: InkData) => void): Set<string> {
  removeInk(root)
  const shown = new Set<string>()
  if (!inks.length) return shown
  injectInkStyles(doc)
  const dark = isDarkPage(doc)
  const view = doc.defaultView!
  // Work out every place first: adding markers splits text nodes (the ranges follow along)
  const plan = inks
    .filter((k) => k.range)
    .map((k) => {
      const block = blockOf(k.range!.startContainer, root)
      const first = block.getClientRects()[0] ?? block.getBoundingClientRect()
      const match = layoutSig(block) === k.data.sig
      const { letters, before, words } = letterWindow(k.range!, root, first)
      let placed: InkStroke[] | null = null
      if (match) {
        if (onUpgrade && k.data.s.some((st) => !st.a) && letters.length) {
          const key = `${k.id}:${k.data.s.length}`
          if (!upgraded.has(key)) {
            upgraded.add(key)
            onUpgrade(k.id, { ...k.data, s: anchorStrokes(k.data, letters, { left: 0, right: first.width }, before, words) })
          }
        }
      } else if (letters.length) {
        // Keep it within the text column: the page's width, or the column a paginated book shows
        const rr = root.getBoundingClientRect()
        // The page's width (margin notes may use the space beside the text), or the column a
        // paginated book shows
        const vw = doc.documentElement.clientWidth || rr.right
        let b = { left: Math.min(rr.left, 4), right: Math.max(rr.right, vw - 4) }
        if (rr.width > first.width * 1.6) {
          const lx = first.left + letters[0].x
          const frag = [...block.getClientRects()].find((f) => lx >= f.left - 1 && lx <= f.right + 1) ?? first
          b = { left: frag.left, right: frag.right }
        }
        placed = reflowStrokes(k.data.s, letters, { left: b.left - first.left, right: b.right - first.left }, { left: 0, right: first.width }, before)
      }
      return { k, block, match, placed, first }
    })
  const blockAt = (block: Element) => {
    if (view.getComputedStyle(block).position === 'static') (block as HTMLElement).style.position = 'relative'
  }
  for (const { k, block, match, placed } of plan) {
    if (match || placed) {
      blockAt(block)
      const svg = doc.createElementNS(SVG_NS, 'svg') as InkSvg
      svg.setAttribute('class', 'feeder-ink')
      svg.setAttribute('data-ink', k.id)
      svg.setAttribute('aria-hidden', 'true')
      if (match) {
        // A same-page note: the same place, scaled with the text size now
        const sc = k.data.em ? fontSizeOf(block) / k.data.em : 1
        svg.setAttribute('style', `left:${k.data.ox * sc}px;top:${k.data.oy * sc}px;width:${k.data.w * sc}px;height:${k.data.h * sc}px`)
        svg.setAttribute('viewBox', `0 0 ${k.data.w} ${k.data.h}`)
        svg.innerHTML = pathsOf(k.data.s, dark)
      } else {
        // Moved with its words: the drawing's box is where the strokes landed
        let x0 = Infinity,
          y0 = Infinity,
          x1 = -Infinity,
          y1 = -Infinity
        for (const st of placed!) {
          const b = bboxOf(st.p)
          x0 = Math.min(x0, b.x0 - st.w)
          y0 = Math.min(y0, b.y0 - st.w)
          x1 = Math.max(x1, b.x1 + st.w)
          y1 = Math.max(y1, b.y1 + st.w)
        }
        const local = placed!.map((st) => ({ ...st, p: st.p.map((n, i) => (i % 2 ? n - y0 : n - x0)) }))
        const w = Math.max(1, x1 - x0),
          h = Math.max(1, y1 - y0)
        svg.setAttribute('style', `left:${x0}px;top:${y0}px;width:${w}px;height:${h}px`)
        svg.setAttribute('viewBox', `0 0 ${w} ${h}`)
        svg.setAttribute('data-reflowed', '')
        svg.innerHTML = pathsOf(local, dark)
        svg.feederLocal = local
      }
      block.append(svg)
      shown.add(k.id)
    } else {
      const mark = doc.createElementNS(HTML_NS, 'span') as HTMLElement
      mark.className = 'feeder-ink-mark'
      mark.setAttribute('data-ink', k.id)
      mark.setAttribute('role', 'button')
      mark.setAttribute('aria-label', 'Handwritten note, written with other reading settings')
      mark.setAttribute('contenteditable', 'false')
      const at = k.range!.cloneRange()
      at.collapse(true)
      at.insertNode(mark)
    }
  }
  return shown
}

export function removeInk(root: ParentNode) {
  root.querySelectorAll('.feeder-ink, .feeder-ink-mark').forEach((n) => n.remove())
}

/** The [✎] marker under a tap, if any. */
export function inkMarkAt(target: EventTarget | null): string | null {
  const el = (target as Element | null)?.closest?.('.feeder-ink-mark') as HTMLElement | null
  return el?.getAttribute('data-ink') ?? null
}

export type InkMode = 'pen' | 'all' | 'off'

export interface InkCapture {
  /** The element whose text notes are anchored in (article body, page body). */
  root: Element
  /** 'pen': only a stylus writes; 'all': fingers and the mouse too (Draw on page); 'off'. */
  mode: () => InkMode
  color: () => SketchColor
  /** The eraser is picked in the app (the pen's eraser end and barrel button always erase). */
  erasing: () => boolean
  /** Settings to remember with a new note (see InkData.prefs). */
  prefs?: () => Record<string, unknown> | undefined
  /** A note was finished: its words and drawing. */
  onNote: (range: Range, data: InkData) => void
  /** Strokes were erased from a shown note: what's left of it (null = nothing, delete it). */
  onErase: (id: string, data: InkData | null) => void
  /** The notes shown as ink now, to erase from. */
  shown: () => Map<string, InkData>
}

/**
 * Lets a pen write on the page. Strokes written within a moment of each other make one note,
 * saved about a second after the pen lifts. Returns a function that stops listening.
 */
/** Event that saves a note still being written now, before the page scrolls or turns. */
export const INK_FLUSH = 'feeder-ink-flush'

/** Saves a note still being written on this page now (call before moving the page). */
export function flushInk(doc: Document | null | undefined) {
  doc?.dispatchEvent(new Event(INK_FLUSH))
}

export function attachInkCapture(doc: Document, o: InkCapture): () => void {
  injectInkStyles(doc)
  let live: SVGSVGElement | null = null
  let pending: InkStroke[] = []
  let current: { id: number; stroke: InkStroke | null; erase: boolean } | null = null
  let timer = 0
  const view = doc.defaultView!

  const rootPoint = (e: { clientX: number; clientY: number }) => {
    const r = o.root.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top] as const
  }

  const drawLive = () => {
    if (!live) {
      live = doc.createElementNS(SVG_NS, 'svg') as SVGSVGElement
      live.setAttribute('class', 'feeder-ink-live')
      doc.body.append(live)
    }
    const r = o.root.getBoundingClientRect()
    const dark = isDarkPage(doc)
    const all = current?.stroke ? [...pending, current.stroke] : pending
    live.innerHTML = all.map((st) => `<path d="${pathOf(st.p, r.left, r.top)}" stroke="${SKETCH_INK[st.c][dark ? 1 : 0]}" stroke-width="${st.w}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`).join('')
  }

  const clearLive = () => {
    live?.remove()
    live = null
  }

  const finish = () => {
    view.clearTimeout(timer)
    const strokes = pending
    pending = []
    clearLive()
    if (!strokes.length) return
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity
    for (const st of strokes)
      for (let i = 0; i < st.p.length; i += 2) {
        minX = Math.min(minX, st.p[i] - st.w)
        maxX = Math.max(maxX, st.p[i] + st.w)
        minY = Math.min(minY, st.p[i + 1] - st.w)
        maxY = Math.max(maxY, st.p[i + 1] + st.w)
      }
    const rr = o.root.getBoundingClientRect()
    const clampX = (x: number) => Math.min(Math.max(x, rr.left + 1), rr.right - 1)
    // The paragraph the note is about: the one most of the ink is on. Not the one under its top
    // left corner: a tick's top or a loop can reach up into the paragraph above.
    const votes = new Map<Element, number>()
    for (const st of strokes)
      for (let i = 0; i < st.p.length; i += 8) {
        const c = caretAt(doc, clampX(rr.left + st.p[i]), rr.top + st.p[i + 1])
        if (!c || !o.root.contains(c.node)) continue
        let b = blockOf(c.node, o.root)
        // In the gap above a paragraph (an underline below the last line): the paragraph above
        if (b !== o.root && rr.top + st.p[i + 1] < b.getBoundingClientRect().top) b = blockBefore(b, o.root) ?? b
        votes.set(b, (votes.get(b) ?? 0) + 1)
      }
    let home: Element | null = null
    for (const [b, n] of votes) if (!home || n > (votes.get(home) ?? 0)) home = b
    // The words under the note: from its top left to its bottom right corner, kept inside that paragraph
    const hr = home && home !== o.root ? home.getBoundingClientRect() : null
    const clampY = (y: number) => (hr ? Math.min(Math.max(y, hr.top + 2), hr.bottom - 2) : y)
    const a = caretAt(doc, clampX(rr.left + minX + 2), clampY(rr.top + minY + 2))
    const b = caretAt(doc, clampX(rr.left + maxX - 2), clampY(rr.top + maxY - 2))
    if (!a || !o.root.contains(a.node)) return
    const range = doc.createRange()
    range.setStart(a.node, a.offset)
    if (b && o.root.contains(b.node)) {
      range.setEnd(b.node, b.offset)
      if (range.collapsed) range.setStart(b.node, b.offset), range.setEnd(a.node, a.offset)
    }
    if (range.collapsed || !range.toString().trim()) {
      // A note in the margin: tie it to the nearest words
      const t = a.node.nodeType === Node.TEXT_NODE ? (a.node as Text) : null
      if (t) {
        const s = Math.max(0, Math.min(a.offset, t.length - 1))
        range.setStart(t, s)
        range.setEnd(t, Math.min(t.length, s + 24))
      }
    }
    // Whole words: the note is about words, not the letters the pen started on
    if (range.startContainer.nodeType === Node.TEXT_NODE) {
      const t = range.startContainer as Text
      let i = range.startOffset
      while (i > 0 && !/\s/.test(t.data[i - 1])) i--
      range.setStart(t, i)
    }
    if (range.endContainer.nodeType === Node.TEXT_NODE) {
      const t = range.endContainer as Text
      let i = range.endOffset
      while (i < t.length && !/\s/.test(t.data[i])) i++
      range.setEnd(t, i)
    }
    const block = blockOf(range.startContainer, o.root)
    const first = block.getClientRects()[0] ?? block.getBoundingClientRect()
    const bx = first.left - rr.left
    const by = first.top - rr.top
    const data: InkData = {
      v: 1,
      sig: layoutSig(block),
      ...(block.closest('.same-page') ? { em: fontSizeOf(block) } : {}),
      ox: minX - bx,
      oy: minY - by,
      w: maxX - minX,
      h: maxY - minY,
      s: strokes.map((st) => ({ ...st, p: st.p.map((n, i) => (i % 2 ? n - minY : n - minX)) })),
      ...(o.prefs?.() ? { prefs: o.prefs() } : {}),
    }
    // Tie the strokes to the words, so the note follows them on other screens and settings
    const win = letterWindow(range, o.root, first)
    data.s = anchorStrokes(data, win.letters, { left: 0, right: first.width }, win.before, win.words)
    o.onNote(range, data)
  }

  const eraseAt = (e: { clientX: number; clientY: number }) => {
    // Pending strokes first
    const [x, y] = rootPoint(e)
    const before = pending.length
    pending = pending.filter((st) => !near(st.p, x, y, 10 + st.w))
    if (pending.length !== before) drawLive()
    const shown = o.shown()
    doc.querySelectorAll<InkSvg>('.feeder-ink').forEach((svg) => {
      const id = svg.getAttribute('data-ink')!
      const d = shown.get(id)
      if (!d) return
      const r = svg.getBoundingClientRect()
      if (e.clientX - r.left < -12 || e.clientY - r.top < -12 || e.clientX - r.left > r.width + 12 || e.clientY - r.top > r.height + 12) return
      // A drawing moved with its words has its own coordinates; same strokes, same order
      const local = svg.feederLocal && svg.feederLocal.length === d.s.length ? svg.feederLocal : d.s
      // A same-page note drawn bigger or smaller: back to its own units
      const sc = !svg.feederLocal && d.em ? r.width / Math.max(1, d.w) : 1
      const lx = (e.clientX - r.left) / sc
      const ly = (e.clientY - r.top) / sc
      const keep = local.map((st) => !near(st.p, lx, ly, 10 + st.w))
      if (keep.every(Boolean)) return
      const left = d.s.filter((_, i) => keep[i])
      const next = left.length ? { ...d, s: left } : null
      shown.set(id, next ?? d)
      if (!next) svg.remove()
      else {
        const shownNow = local.filter((_, i) => keep[i])
        if (svg.feederLocal) svg.feederLocal = shownNow
        svg.innerHTML = pathsOf(shownNow, isDarkPage(doc))
      }
      o.onErase(id, next)
    })
  }

  const down = (e: PointerEvent) => {
    const mode = o.mode()
    if (mode === 'off' || (mode === 'pen' && e.pointerType !== 'pen')) return
    if (e.button !== 0 && e.button !== 5 && e.button !== 2) return
    if (mode === 'all' && e.pointerType === 'mouse' && e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    view.clearTimeout(timer)
    doc.getSelection()?.removeAllRanges()
    const erase = o.erasing() || e.button === 5 || (e.buttons & 32) !== 0 || (e.pointerType === 'pen' && (e.buttons & 2) !== 0)
    current = { id: e.pointerId, erase, stroke: null }
    try {
      ;(e.target as Element).setPointerCapture?.(e.pointerId)
    } catch {
      /* not a live pointer */
    }
    if (erase) eraseAt(e)
    else {
      const [x, y] = rootPoint(e)
      // Far from the strokes waiting to be saved (another page or column, or further down the
      // page): those are one note, this starts the next. Otherwise their box would cover all
      // the text in between.
      if (pending.length && farFrom(pending, x, y, Math.max(160, Math.min(view.innerWidth, view.innerHeight) * 0.4))) finish()
      current.stroke = { c: o.color(), w: widthFor(e), p: [x, y] }
      drawLive()
    }
  }
  const move = (e: PointerEvent) => {
    if (!current || current.id !== e.pointerId) return
    e.preventDefault()
    e.stopPropagation()
    const list = e.getCoalescedEvents?.() ?? []
    const evs = list.length ? list : [e]
    if (current.erase) return evs.forEach(eraseAt)
    const st = current.stroke!
    for (const ev of evs) {
      const [x, y] = rootPoint(ev)
      if (Math.hypot(x - st.p[st.p.length - 2], y - st.p[st.p.length - 1]) >= 1) st.p.push(x, y)
    }
    if (e.pointerType === 'pen') st.w = st.w * 0.85 + widthFor(e) * 0.15
    drawLive()
  }
  const up = (e: PointerEvent) => {
    if (!current || current.id !== e.pointerId) return
    e.preventDefault()
    e.stopPropagation()
    if (current.stroke) pending.push(current.stroke)
    current = null
    view.clearTimeout(timer)
    timer = view.setTimeout(finish, 1100)
  }
  // A finger scrolling the page while writing: the note is done. A palm resting on the page
  // (often down before the pen) leaves it open.
  const fingers = new Map<number, [number, number]>()
  // Pens on the page now: pointer events come before the touch events of the same contact
  const pens = new Set<number>()
  const fingerDown = (e: PointerEvent) => {
    if (e.pointerType === 'pen') pens.add(e.pointerId)
    else fingers.set(e.pointerId, [e.clientX, e.clientY])
  }
  const fingerMove = (e: PointerEvent) => {
    const at = fingers.get(e.pointerId)
    if (!at || current || !pending.length || o.mode() !== 'pen') return
    if (Math.hypot(e.clientX - at[0], e.clientY - at[1]) > 10) finish()
  }
  const fingerUp = (e: PointerEvent) => {
    // A cancelled touch is one the browser took to scroll
    if (e.type === 'pointercancel' && fingers.has(e.pointerId) && !current && pending.length && o.mode() === 'pen') finish()
    fingers.delete(e.pointerId)
    pens.delete(e.pointerId)
  }
  const opts = { capture: true, passive: false } as AddEventListenerOptions
  doc.addEventListener('pointerdown', fingerDown, true)
  doc.addEventListener('pointermove', fingerMove, true)
  doc.addEventListener('pointerup', fingerUp, true)
  doc.addEventListener('pointercancel', fingerUp, true)
  doc.addEventListener('pointerdown', down, opts)
  doc.addEventListener('pointermove', move, opts)
  doc.addEventListener('pointerup', up, opts)
  doc.addEventListener('pointercancel', up, opts)
  // Stops the browser from scrolling, selecting or following a link under a pen, also when a
  // palm or finger touched first. Touch.touchType is often missing (Android's WebView), so a pen
  // pointer that is down counts too.
  const stylusTouch = (e: TouchEvent) =>
    o.mode() !== 'off' &&
    (pens.size > 0 || Array.from(e.changedTouches).some((t) => (t as Touch & { touchType?: string }).touchType === 'stylus'))
  const touchStart = (e: TouchEvent) => {
    if (stylusTouch(e) && e.cancelable) e.preventDefault()
  }
  const touchMove = (e: TouchEvent) => {
    if ((current || stylusTouch(e)) && e.cancelable) e.preventDefault()
  }
  doc.addEventListener('touchstart', touchStart, { capture: true, passive: false })
  doc.addEventListener('touchmove', touchMove, { capture: true, passive: false })
  // Save a note still being written before the page moves (keys that scroll or turn pages)
  const flush = () => {
    if (!current) finish()
  }
  doc.addEventListener(INK_FLUSH, flush)
  return () => {
    finish()
    doc.removeEventListener(INK_FLUSH, flush)
    doc.removeEventListener('pointerdown', fingerDown, true)
    doc.removeEventListener('pointermove', fingerMove, true)
    doc.removeEventListener('pointerup', fingerUp, true)
    doc.removeEventListener('pointercancel', fingerUp, true)
    doc.removeEventListener('pointerdown', down, opts)
    doc.removeEventListener('pointermove', move, opts)
    doc.removeEventListener('pointerup', up, opts)
    doc.removeEventListener('pointercancel', up, opts)
    doc.removeEventListener('touchstart', touchStart, { capture: true } as EventListenerOptions)
    doc.removeEventListener('touchmove', touchMove, { capture: true } as EventListenerOptions)
  }
}

/** The paragraph with text just before this one, if any. */
function blockBefore(block: Element, root: Element): Element | null {
  const doc = block.ownerDocument
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const first = doc.createTreeWalker(block, NodeFilter.SHOW_TEXT).nextNode()
  if (!first) return null
  walker.currentNode = first
  for (let n = walker.previousNode(); n; n = walker.previousNode()) {
    if (!(n as Text).data.trim()) continue
    const b = blockOf(n, root)
    if (b !== block && !b.contains(block)) return b
  }
  return null
}

function farFrom(strokes: InkStroke[], x: number, y: number, r: number) {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const st of strokes)
    for (let i = 0; i < st.p.length; i += 2) {
      minX = Math.min(minX, st.p[i])
      maxX = Math.max(maxX, st.p[i])
      minY = Math.min(minY, st.p[i + 1])
      maxY = Math.max(maxY, st.p[i + 1])
    }
  return x < minX - r || x > maxX + r || y < minY - r || y > maxY + r
}

function near(p: number[], x: number, y: number, r: number) {
  for (let i = 0; i < p.length; i += 2) if (Math.hypot(p[i] - x, p[i + 1] - y) < r) return true
  return false
}
