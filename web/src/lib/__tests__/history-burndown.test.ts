import { describe, expect, it } from 'vitest'
import type { HistoryEvent } from '../db'
import {
  barTags,
  burndown,
  chapterDoneText,
  chapterEnds,
  crossingsByEnds,
  crossingsByToc,
  crossingsPerSlot,
  DAY_MS,
  dayStart,
  hmText,
  leftRange,
  MAX_PROJECTION_DAYS,
  progressFrom,
  projectionDays,
  tocIndexNow,
} from '../historyStats'

const NOW = new Date(2026, 10, 27, 21, 0).getTime()
const at = (back: number, h: number, m = 0) => {
  const d = new Date(dayStart(NOW, back))
  d.setHours(h, m)
  return d.getTime()
}
let n = 0
const ev = (a: HistoryEvent['a'], t: number, more: Partial<HistoryEvent> = {}): HistoryEvent => ({ id: `e${n++}`, item: 'ebook:b', c: 'ebook', i: 'b', a, at: t, synced: 0, ...more })
const HOUR = 3600_000

describe('left to finish', () => {
  it('turns progress into time left, with what went today', () => {
    const len = 10 * HOUR
    const points = [
      { at: at(0, 0), f: 0.5 },
      { at: at(0, 9), f: 0.6 },
    ]
    const b = burndown(points, 0.6, NOW, at(0, 0), (f) => (1 - f) * len)
    expect(b.start).toBeCloseTo(5 * HOUR)
    expect(b.left).toBeCloseTo(4 * HOUR)
    expect(b.done).toBeCloseTo(HOUR)
    expect(b.points.at(-1)!.at).toBe(NOW)
    expect(b.finish).toBeNull()
    expect(hmText(b.left)).toBe('4h')
    expect(hmText(3 * HOUR + 35 * 60_000)).toBe('3h 35m')
    expect(hmText(35 * 60_000)).toBe('35m')
    expect(hmText(10_000)).toBe('1m')
    expect(hmText(0)).toBe('0m')
  })

  it('uses the exact page count left when it is known', () => {
    const b = burndown([{ at: at(0, 0), f: 0.4 }], 0.6, NOW, at(0, 0), (f) => Math.round((1 - f) * 300), [], undefined, 106)
    expect(b.start).toBe(180)
    expect(b.left).toBe(106)
    expect(b.done).toBe(74)
  })

  it('projects the finish at the average pace over 14 days, capped on the axis', () => {
    const from = dayStart(NOW, 13)
    // 20 pages gone in 14 days, 10 left: 7 more days
    const b = burndown([{ at: from, f: 0.7 }], 0.9, NOW, from, (f) => Math.round((1 - f) * 100), [], 14)
    expect(b.perDay).toBeCloseTo(20 / 14)
    expect(b.finish).toBeCloseTo(NOW + 7 * DAY_MS)
    expect(projectionDays(b.finish, NOW)).toBe(7)
    expect(projectionDays(NOW + 90 * DAY_MS, NOW)).toBe(MAX_PROJECTION_DAYS)
    expect(projectionDays(null, NOW)).toBe(0)
    // Not moving: no projection
    expect(burndown([{ at: from, f: 0.5 }], 0.5, NOW, from, (f) => 1 - f, [], 14).finish).toBeNull()
  })

  it('zooms the y axis on today and runs from 0 on 14 days', () => {
    const b = burndown([{ at: at(0, 0), f: 0.5 }], 0.6, NOW, at(0, 0), (f) => (1 - f) * 100)
    const today = leftRange(b, true)
    expect(today.lo).toBeGreaterThan(30)
    expect(today.lo).toBeLessThan(40)
    expect(today.hi).toBeGreaterThan(50)
    expect(leftRange(b, false)).toEqual({ lo: 0, hi: 50 })
  })

  it('finds where audiobook chapters were finished on the line', () => {
    const chapters = [
      { bookMs: 0, lengthMs: 2 * HOUR },
      { bookMs: 2 * HOUR, lengthMs: 0 },
      { bookMs: 5 * HOUR, lengthMs: 5 * HOUR },
    ]
    const ends = chapterEnds(chapters, 10 * HOUR)
    expect(ends).toEqual([0.2, 0.5, 1])
    const c = crossingsByEnds(
      [
        { at: at(0, 8), f: 0.1 },
        { at: at(0, 9), f: 0.1 },
        { at: at(0, 10), f: 0.3 },
        { at: at(0, 11), f: 0.25 },
        { at: at(0, 12), f: 1 },
      ],
      ends,
    )
    expect(c.map((x) => x.ch)).toEqual([0, 1, 2])
    // Half way from 0.1 to 0.3 between 9 and 10
    expect(c[0].at).toBe(at(0, 9, 30))
    expect(c[2].f).toBe(0.999)
    expect(chapterDoneText(11)).toBe('Ch 12 ✓')
    expect(chapterDoneText(-1)).toBe('Ch ✓')
  })

  it('finds ebook chapters finished from the contents labels', () => {
    const toc = ['Cover', 'One', 'Two', 'Three', 'Four']
    const events = [
      ev('open', at(2, 9), { f: 0.1, s: 'One' }),
      ev('close', at(2, 10), { f: 0.2, s: 'One' }),
      ev('open', at(0, 9), { f: 0.2, s: 'One' }),
      ev('close', at(0, 10), { f: 0.5, s: 'Three' }),
      // Went back: no chapter finished
      ev('open', at(0, 11), { f: 0.3, s: 'Two' }),
    ]
    const c = crossingsByToc(events, at(0, 0), toc)
    expect(c.map((x) => x.ch)).toEqual([1, 2])
    expect(c[0].at).toBe(at(0, 10))
    expect(tocIndexNow(events, toc)).toBe(2)
    // Without contents, a forward move into another chapter is one unknown chapter
    expect(crossingsByToc(events, at(0, 0)).map((x) => x.ch)).toEqual([-1])
    // Events before the range don't count
    expect(crossingsByToc(events, at(0, 12), toc)).toEqual([])
  })

  it('puts chapters into hours or days and labels the bars', () => {
    const starts = [at(0, 8), at(0, 9), at(0, 10), at(0, 11), at(0, 12)]
    const per = crossingsPerSlot([{ at: at(0, 8, 30), ch: 3 }, { at: at(0, 12, 10), ch: 4 }, { at: at(0, 12, 50), ch: 5 }, { at: at(0, 7), ch: 1 }], starts, at(0, 13))
    expect(per.map((p) => p.length)).toEqual([1, 0, 0, 0, 2])
    expect(barTags(per, 3)).toEqual(['Ch 4 ✓', null, null, null, '+2'])
    // A neighbour close by: no room for the long label
    expect(barTags([[{ ch: 0 }], [{ ch: 1 }], []], 1)).toEqual(['+1', '+1', null])
  })

  it('starts the burndown at the start of the range when the last point is older', () => {
    const events = [ev('close', at(3, 9), { f: 0.2 }), ev('close', at(0, 9), { f: 0.4 })]
    const from = dayStart(NOW)
    const b = burndown(progressFrom(events, from), 0.4, NOW, from, (f) => (1 - f) * 100)
    expect(b.points[0]).toEqual({ at: from, left: 80 })
    expect(b.done).toBeCloseTo(20)
  })
})
