import { describe, expect, it } from 'vitest'
import type { HistoryEvent } from '../db'
import { dayStart } from '../historyStats'
import { averageFrom, barScale, chapterAtTrack, firstDay, chapterText, leftText, listenStats, pageTiles,
  tileMinutesText, positionText, shareFileName, shareTiles } from '../listenShare'

const NOW = new Date(2027, 0, 1, 7, 0).getTime()
const at = (back: number, h: number, m = 0) => {
  const d = new Date(dayStart(NOW, back))
  d.setHours(h, m)
  return d.getTime()
}
let n = 0
const ev = (a: HistoryEvent['a'], t: number): HistoryEvent => ({ id: `e${n++}`, item: 'audiobook:b', c: 'audiobook', i: 'b', a, at: t, synced: 0 })
const chapters = Array.from({ length: 39 }, (_, k) => ({ bookMs: k * 1_868_000, lengthMs: 1_868_000, title: k === 2 ? 'The Invitation' : `Chapter ${k + 1}` }))
const LEN = (20 * 3600 + 13 * 60 + 50) * 1000

describe('listening summary', () => {
  it('has the week, streak, chapter and position from real plays', () => {
    const events = [0, 1, 2, 3, 4].flatMap((d) => [ev('play', at(d, 6)), ev('pause', at(d, 6, d === 0 ? 7 : 5))])
    const s = listenStats(events, { f: 0, atMs: (56 * 60 + 17) * 1000, lengthMs: LEN, chapters, chapter: 2, rate: 1.25 }, NOW)
    expect(s.week).toBe(27)
    expect(s.streak).toBe(5)
    expect(s.minutes).toHaveLength(14)
    expect(chapterText(s)).toBe('Chapter 3 of 39')
    expect(s.chapterTitle).toBe('The Invitation')
    expect(positionText(s)).toBe('56:17 of 20:13:50')
    expect(leftText(s)).toBe('15 h 26 min left at 1.25×')
    expect(pageTiles(s).map((t) => t.value)).toEqual(['27 min', '5', '3 / 39'])
    expect([tileMinutesText(96), tileMinutesText(120)]).toEqual(['1h 36m', '2h'])
    expect(shareTiles(s).map((t) => `${t.value} ${t.label}`)).toEqual(['27 min this week', '5 days streak', '1.25× speed'])
  })

  it('finds the chapter from the position, and uses percent without a length', () => {
    expect(listenStats([], { f: 0, atMs: 3_377_000, lengthMs: LEN, chapters, rate: 1 }, NOW).chapter).toBe(2)
    const one = listenStats([], { f: 0.42, atMs: 0, lengthMs: 0, chapters: [{ bookMs: 0, lengthMs: 0 }], rate: 1 }, NOW)
    expect(pageTiles(one)[2]).toEqual({ label: 'listened', value: '42%' })
    expect(positionText(one)).toBe('42% listened')
    expect(leftText(one)).toBe('')
  })

  it('finds the saved chapter from the file and offset, with no book length', () => {
    const twoFiles = [
      { i: 0, startMs: 0 },
      { i: 1, startMs: 0 },
      { i: 1, startMs: 600_000 },
    ]
    expect(chapterAtTrack(twoFiles, 1, 5_000)).toBe(1)
    expect(chapterAtTrack(twoFiles, 1, 700_000)).toBe(2)
    expect(chapterAtTrack([], 0, 0)).toBeUndefined()
  })

  it('makes a safe file name', () => {
    expect(shareFileName('Harry Potter and the Goblet of Fire')).toBe('Harry-Potter-and-the-Goblet-of-Fire-listening.png')
  })
})

describe('minutes a day', () => {
  it('counts the average only from the day the book was started, and leaves an empty today out', () => {
    expect(averageFrom([0, 0, 14, 9, 12, 16, 0, 8, 8, 8, 8, 8, 56, 0], 2)).toBe(13)
    expect(averageFrom([0, 0, 0, 10], 3)).toBe(10)
    expect(averageFrom([5, 5, 0], 0)).toBe(5)
  })
  it('finds the first shown day on or after the first play', () => {
    const days = [0, 10, 20, 30]
    expect(firstDay([{ at: 25 }, { at: 40 }], days)).toBe(2)
    expect(firstDay([{ at: -5 }], days)).toBe(0)
    expect(firstDay([], days)).toBe(4)
  })
  it('cuts one very long day so the rest stay readable', () => {
    expect(barScale([14, 9, 16, 8, 56, 0])).toEqual({ cap: 16 * 1.6, cut: 4 })
    expect(barScale([10, 12, 15])).toEqual({ cap: 15, cut: -1 })
  })
})
