/**
 * Same page on every device: where the lines of a paragraph break, worked out here instead of by
 * the browser, with the same numbers as the Android app (SamePage.kt), so every device breaks
 * every line at the same word. The browser's own line breaking and Android's differ by a hair on
 * nearly full lines; this doesn't. Widths come from Literata at its 12 pt optical size, in
 * thousandths of the text size (measured once, scripts in the PR), summed as whole numbers.
 *
 * A break is shown by turning the space there into a newline (same text length, so highlights,
 * ink and read aloud keep their offsets) on a paragraph that doesn't wrap by itself.
 */

/** Advance widths, "first code point (hex):w,w,…;…", in 1/1000 of the text size. */
const WIDTHS = '20:200,321,386,674,560,851,810,235,332,332,449,582,328,354,333,428,578,407,507,542,551,508,537,507,551,523,333,328,582,582,582,538,849,735,660,699,765,637,615,751,839,409,557,754,637,1003,835,760,602,760,725,598,738,810,739,1092,707,716,657,333,428,333,582,470,500,539,607,499,612,519,387,558,662,333,309,609,335,970,662,586,617,600,473,452,404,634,592,860,567,576,486,372,424,372,582;a0:200,321,491,550,539,700,424,618,500,795,420,496,582,0,487,500,329,582,397,423,500,615,578,333,500,323,427,494,913,953,955,538,735,735,735,735,735,735,997,699,637,637,637,637,409,409,409,409,765,835,760,760,760,760,760,582,760,810,810,810,810,716,602,677,539,539,539,539,539,539,804,499,519,519,519,519,333,333,333,333,577,662,586,586,586,586,586,582,586,634,634,634,634,576,600,576,735,539,735,539,735,539,699,499,699,499,699,499,699,499,765,691,765,592,637,519,637,519,637,519,637,519,637,519,751,522,751,558,751,558,751,558,839,662,787,662,409,333,409,333,409,333,357,333,409,333,966,642,557,302,754,609,607,637,335,637,335,637,406,637,376,637,335,835,662,835,662,835,662,787,835,641,760,586,760,586,760,586,1081,907,725,473,725,473,725,473,598,452,598,452,598,452,598,452,738,404,738,404,738,404,810,634,810,634,810,634,810,634,810,634,810,615,1092,860,716,576,716,657,486,657,486,657,486,333;2010:354,354,500,500,1000,1000,430,333,328,328,328,222,526,526,414,333,521,521,372,354,323,667,881,323;2030:1217,1378,213,376,674,333,523,674,333,308,306;20ac:685;2122:1006'

/** A line holds at most this much (1/1000 text size): 30 text sizes less room for bold and kerning. */
export const SAME_PAGE_BUDGET = 29400
const UNKNOWN = 520

const table = (() => {
  const m = new Map<number, number>()
  for (const run of WIDTHS.split(';')) {
    const [start, ws] = run.split(':')
    let c = parseInt(start, 16)
    for (const w of ws.split(',')) m.set(c++, Number(w))
  }
  return m
})()

// The same spaces as SamePage.kt: JavaScript's \\s without the no-break space
const SPACE = /[\t\n\v\f\r \u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]/
const isSpace = (c: string) => SPACE.test(c)

function widthOf(c: string): number {
  return table.get(c.codePointAt(0)!) ?? UNKNOWN
}

/** Where to break a paragraph's text: the index of the first space before each new line. */
export function samePageBreaks(text: string): number[] {
  const space = widthOf(' ')
  const out: number[] = []
  let line = 0
  let i = 0
  const n = text.length
  while (i < n && isSpace(text[i])) i++
  let first = true
  let sep = -1
  while (i < n) {
    let w = 0
    const start = i
    while (i < n && !isSpace(text[i])) w += widthOf(text[i++])
    if (i > start) {
      if (first) (line = w), (first = false)
      else if (line + space + w > SAME_PAGE_BUDGET) out.push(sep), (line = w)
      else line += space + w
    }
    // The first space after this word: where a break before the next word goes
    sep = i
    while (i < n && isSpace(text[i])) i++
  }
  return out
}

/** Paragraphs laid out this way get this class (styles.css: break only at the newlines). */
export const SAME_PAGE_LINES = 'sp-lines'

/**
 * Breaks a paragraph's lines (samePageBreaks): other whitespace becomes plain spaces, the break
 * spaces become newlines. Text length stays the same.
 */
export function applySamePageLines(block: Element) {
  const nodes: Text[] = []
  const walker = block.ownerDocument.createTreeWalker(block, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    if (n.parentElement?.closest('.feeder-ink, .feeder-ink-mark, .feeder-sketch, svg')) continue
    nodes.push(n)
  }
  const full = nodes.map((n) => n.data).join('')
  const breaks = new Set(samePageBreaks(full))
  let at = 0
  for (const n of nodes) {
    let changed = false
    const chars = n.data.split('')
    for (let i = 0; i < chars.length; i++) {
      const want = breaks.has(at + i) ? '\n' : isSpace(chars[i]) ? ' ' : chars[i]
      if (want !== chars[i] && !(want === ' ' && chars[i] === ' ')) (chars[i] = want), (changed = true)
    }
    if (changed) n.data = chars.join('')
    at += n.data.length
  }
  block.classList.add(SAME_PAGE_LINES)
}

/** Every plain paragraph of an article body. */
export function applySamePageArticle(body: Element) {
  body.querySelectorAll(':scope > p, :scope > div > p, :scope > section > p, :scope > article > p').forEach(applySamePageLines)
}
