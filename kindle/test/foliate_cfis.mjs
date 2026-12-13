// Makes EPUB CFIs the way Feeder's ebook reader does (foliate-js epubcfi.js on an XHTML DOM),
// for many spots in a test EPUB, so the Lua conversion can be checked against them.
// Usage: node foliate_cfis.mjs book.epub > cfis.json
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
const { JSDOM } = createRequire(new URL('../../web/package.json', import.meta.url))('jsdom')
const { window } = new JSDOM('')
globalThis.NodeFilter = window.NodeFilter
const CFI = await import('../../web/src/vendor/foliate-js/epubcfi.js')
const book = process.argv[2]
const read = (p) => execFileSync('unzip', ['-p', book, p], { encoding: 'utf8', maxBuffer: 1 << 26 })
const parse = (s) => new window.DOMParser().parseFromString(s, 'application/xhtml+xml')
const container = parse(read('META-INF/container.xml'))
const opfPath = container.getElementsByTagName('rootfile')[0].getAttribute('full-path')
const base = opfPath.replace(/[^/]*$/, '')
const opf = parse(read(opfPath))
const manifest = new Map([...opf.getElementsByTagName('item')].map((i) => [i.getAttribute('id'), decodeURIComponent(i.getAttribute('href'))]))
const itemrefs = [...opf.getElementsByTagName('itemref')]
const spineCfis = CFI.fromElements(itemrefs)
const collapse = (s) => s.replace(/[ \t\r\n]+/g, ' ')
const out = []
itemrefs.forEach((ref, index) => {
  const doc = parse(read(base + manifest.get(ref.getAttribute('idref'))))
  const walker = doc.createTreeWalker(doc.body, window.NodeFilter.SHOW_TEXT)
  const texts = []
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.nodeValue.trim()) texts.push(n)
  // remaining text of the chapter from a node/offset, for checking what KOReader finds there
  const after = (node, offset, len = 14) => {
    let s = node.nodeValue.slice(offset)
    let i = texts.indexOf(node)
    while (s.length < 40 && ++i < texts.length) s += texts[i].nodeValue
    return collapse(s).trimStart().slice(0, len)
  }
  texts.forEach((t, ti) => {
    const v = t.nodeValue
    const offsets = new Set([0, v.length >> 1, Math.max(0, v.length - 3)])
    const firstWord = v.search(/\S/)
    if (firstWord > 0) offsets.add(firstWord)
    for (const off of offsets) {
      if (off > v.length) continue
      const r = doc.createRange()
      r.setStart(t, off)
      r.collapse(true)
      out.push({ kind: 'point', spine: index + 1, cfi: CFI.joinIndir(spineCfis[index], CFI.fromRange(r)), expect: after(t, off) })
    }
    // a highlight-like range inside this node, and one into the next node
    if (v.trim().length > 20) {
      const s = Math.max(v.search(/\S/), 0), e = Math.min(v.length, s + 18)
      const r = doc.createRange()
      r.setStart(t, s); r.setEnd(t, e)
      out.push({ kind: 'range', spine: index + 1, cfi: CFI.joinIndir(spineCfis[index], CFI.fromRange(r)), text: r.toString() })
    }
    if (ti + 1 < texts.length && ti % 5 === 0) {
      const r = doc.createRange()
      r.setStart(t, Math.min(v.length, 2)); r.setEnd(texts[ti + 1], Math.min(texts[ti + 1].nodeValue.length, 6))
      out.push({ kind: 'range', spine: index + 1, cfi: CFI.joinIndir(spineCfis[index], CFI.fromRange(r)), text: r.toString() })
    }
  })
})
console.log(JSON.stringify(out))
