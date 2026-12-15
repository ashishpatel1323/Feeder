/** The article's text as plain paragraphs, for the players that read an article without showing it. */

const BLOCKS = 'p, li, h2, h3, h4, h5, h6, blockquote, pre, dd'

/** The article's paragraphs as plain text, in order, without captions, scripts or tables. */
export function paragraphsOf(html: string): string[] {
  if (!html) return []
  if (!/[<&]/.test(html)) return splitPlain(html)
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  doc.querySelectorAll('script, style, noscript, figcaption, table, svg, button').forEach((n) => n.remove())
  const out: string[] = []
  doc.body.querySelectorAll(BLOCKS).forEach((el) => {
    // Nested blocks (a <p> inside a <li> or <blockquote>) are taken once, at the innermost level
    if (el.querySelector(BLOCKS)) return
    const t = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
    if (t) out.push(t)
  })
  if (out.length) return out
  return splitPlain(doc.body.textContent ?? '')
}

function splitPlain(text: string): string[] {
  return text
    .split(/\n\s*\n|\r\n\s*\r\n/)
    .map((t) => t.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
}
