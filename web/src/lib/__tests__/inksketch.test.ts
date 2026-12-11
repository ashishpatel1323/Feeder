import { describe, expect, it } from 'vitest'
import { inkAsSketch, parseSketch, withInkSketches } from '../sketch'

const ink = JSON.stringify({ v: 1, sig: 'x', ox: 0, oy: 0, w: 100, h: 20, s: [{ c: 'blue', w: 2, p: [50, 100, 150, 120] }] })

describe('old page handwriting as a margin sketch', () => {
  it('keeps every stroke, moved to the top left and scaled to the sketch width', () => {
    const sk = parseSketch(inkAsSketch(ink))!
    expect(sk.s).toHaveLength(1)
    expect(sk.s[0].c).toBe('blue')
    // 100 px wide mark in a 360 px margin: 1000 / 360 per px, 12 px padding
    expect(sk.s[0].p[0]).toBeCloseTo(33, 0)
    expect(sk.s[0].p[2]).toBeGreaterThan(sk.s[0].p[0])
  })
  it('leaves highlights with their own sketch alone', () => {
    const [a, b] = withInkSketches([{ sketch: 'own', ink }, { ink }])
    expect(a.sketch).toBe('own')
    expect(parseSketch(b.sketch)).not.toBeNull()
  })
  it('ignores broken ink', () => expect(inkAsSketch('{oops')).toBeNull())
})
