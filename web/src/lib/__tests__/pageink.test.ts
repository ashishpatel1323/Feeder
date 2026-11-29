// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { anchorStrokes, encodeInk, parseInk, reflowStrokes } from '../pageink'
import { highlightFromValue, highlightValue } from '../sync2'

describe('page ink', () => {
  it('reads back what it wrote, rounded', () => {
    const raw = encodeInk({ v: 1, sig: '604|18px|29.7px|Georgia|192', ox: 47.84, oy: -0.21, w: 238.44, h: 20.1, s: [{ c: 'pink', w: 2.24, p: [0, 1.06, 10.33, 2] }], prefs: { textSize: 18 } })
    const d = parseInk(raw)!
    expect(d.sig).toBe('604|18px|29.7px|Georgia|192')
    expect(d.ox).toBe(47.8)
    expect(d.s[0].p[2]).toBe(10.3)
    expect(d.prefs).toEqual({ textSize: 18 })
    expect(parseInk('{"sig":"x","s":[]}')).toBeNull()
    expect(parseInk('nope')).toBeNull()
  })

  it('syncs with the highlight', () => {
    const ink = encodeInk({ v: 1, sig: 's', ox: 0, oy: 0, w: 1, h: 1, s: [{ c: 'blue', w: 2, p: [0, 0] }] })
    const h = { id: 'i', itemId: 'x', itemTitle: '', itemLink: null, feedTitle: '', imageUrl: null, text: 'words', start: 0, prefix: '', color: 'pink' as const, note: '', createdAt: 1, ink }
    expect(highlightFromValue('i', highlightValue(h), 2).ink).toBe(ink)
  })
})

describe('ink that follows its words', () => {
  // A line of 10 letters, 10 px apart, 16 px font
  const line = (x0: number, y: number, n: number, fs = 16) => Array.from({ length: n }, (_, i) => ({ x: x0 + i * (fs * 0.6), y, w: fs * 0.6, h: fs, fs }))

  it('groups strokes written together and ties them to the nearest letter', () => {
    const letters = line(0, 0, 10)
    // Note starts at (0, 20): an underline under letters 2..5 and a separate tick far right
    const d = { ox: 0, oy: 20, s: [{ c: 'pink' as const, w: 2, p: [20, 0, 50, 0] }, { c: 'pink' as const, w: 2, p: [22, 2, 48, 2] }, { c: 'pink' as const, w: 2, p: [200, -20, 204, -16] }] }
    const out = anchorStrokes(d, letters)
    expect(out[0].a).toEqual(out[1].a)
    expect(out[0].a![0]).toBeGreaterThanOrEqual(3)
    expect(out[0].a![0]).toBeLessThanOrEqual(4)
    expect(out[2].a![0]).toBe(9)
    // survives encode/parse
    const back = parseInk(encodeInk({ v: 1, sig: 's', ox: 0, oy: 20, w: 210, h: 30, s: out }))!
    back.s[0].a!.forEach((n, i) => expect(n).toBeCloseTo(out[0].a![i], 0))
  })

  it('lands on the same letter after the text reflows and scales with the text', () => {
    const before = line(0, 0, 10)
    const d = { ox: 0, oy: 20, s: [{ c: 'blue' as const, w: 2, p: [28.8, 0, 38.4, 0] }] }
    const [st] = anchorStrokes(d, before)
    const k = st.a![0]
    // Same words, now on a second line at twice the size
    const after = line(100, 300, 10, 32)
    const placed = reflowStrokes([st], after)!
    const l = after[k]
    const was = before[k]
    // Same offset from its letter, doubled
    expect(placed[0].p[0] - l.x).toBeCloseTo((d.ox + st.p[0] - was.x) * 2, 5)
    expect(placed[0].p[1] - l.y).toBeCloseTo((d.oy + st.p[1] - was.y) * 2, 5)
    expect(placed[0].w).toBeCloseTo(4)
  })

  it('keeps a note in the margin on screen when the column is narrower', () => {
    const before = line(0, 0, 10)
    const d = { ox: 400, oy: 0, s: [{ c: 'green' as const, w: 2, p: [0, 0, 40, 10] }] }
    const [st] = anchorStrokes(d, before)
    const placed = reflowStrokes([st], line(0, 0, 10), { left: 0, right: 200 })!
    expect(Math.max(...placed[0].p.filter((_, i) => i % 2 === 0))).toBeLessThanOrEqual(200)
  })

  it('needs anchors to move', () => {
    expect(reflowStrokes([{ c: 'pink', w: 2, p: [0, 0] }], line(0, 0, 3))).toBeNull()
  })
})

describe('strokes next to letters before the words', () => {
  it('ties a stroke to a letter before the note words and finds it again', () => {
    const line = Array.from({ length: 20 }, (_, i) => ({ x: i * 10, y: 0, w: 10, h: 16, fs: 16 }))
    // The words start at letter 10; the stroke sits over letter 3
    const [st] = anchorStrokes({ ox: 30, oy: 0, s: [{ c: 'pink', w: 2, p: [0, 20, 8, 20] }] }, line, undefined, 10)
    expect(st.a![0]).toBe(-7)
    const moved = line.map((l) => ({ ...l, y: l.y + 100 }))
    const [p] = reflowStrokes([st], moved, null, undefined, 10)!
    expect(p.p[1]).toBeCloseTo(120)
  })
})

describe('big drawings over the text', () => {
  const para = (lines: number, n: number, fs = 16) =>
    Array.from({ length: lines * n }, (_, i) => ({ x: (i % n) * fs * 0.6, y: Math.floor(i / n) * fs * 1.5, w: fs * 0.6, h: fs, fs }))
  const circle = Array.from({ length: 26 }, (_, i) => [192 + 210 * Math.cos((i / 25) * 2 * Math.PI), 28 + 46 * Math.sin((i / 25) * 2 * Math.PI)]).flat()

  it('a circle round a paragraph still goes round it after the text reflows', () => {
    const [st] = anchorStrokes({ ox: 0, oy: 0, s: [{ c: 'pink', w: 2, p: circle }] }, para(3, 40))
    expect(st.b?.slice(0, 2)).toEqual([0, 119])
    const [placed] = reflowStrokes([st], para(6, 20))!
    const xs = placed.p.filter((_, i) => i % 2 === 0)
    const ys = placed.p.filter((_, i) => i % 2 === 1)
    expect(Math.min(...xs)).toBeLessThan(0)
    expect(Math.max(...xs)).toBeGreaterThan(20 * 9.6)
    expect(Math.min(...ys)).toBeLessThan(0)
    expect(Math.max(...ys)).toBeGreaterThan(5 * 24 + 16)
  })

  it('a tick or underline keeps its one letter, and the cover survives the codec', () => {
    const [under] = anchorStrokes({ ox: 0, oy: 0, s: [{ c: 'pink', w: 2, p: [0, 18, 100, 18] }] }, para(3, 40))
    expect(under.b).toBeUndefined()
    const s = anchorStrokes({ ox: 0, oy: 0, s: [{ c: 'pink', w: 2, p: [-5, -5, 400, -5, 400, 60, -5, 60, -5, -5] }] }, para(3, 40))
    expect(parseInk(encodeInk({ v: 1, sig: 's', ox: 0, oy: 0, w: 1, h: 1, s }))!.s[0].b).toEqual(s[0].b)
  })
})
