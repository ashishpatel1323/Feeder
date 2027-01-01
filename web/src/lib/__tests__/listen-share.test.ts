import { describe, expect, it } from 'vitest'
import type { HistoryEvent } from '../db'
import { dayStart } from '../historyStats'
import { listenStats, positionText, shareFileName, statTiles } from '../listenShare'

const NOW = new Date(2027, 0, 1, 7, 0).getTime()
const at = (back: number, h: number, m = 0) => {
  const d = new Date(dayStart(NOW, back))
  d.setHours(h, m)
  return d.getTime()
}
let n = 0
const ev = (a: HistoryEvent['a'], t: number): HistoryEvent => ({ id: `e${n++}`, item: 'audiobook:b', c: 'audiobook', i: 'b', a, at: t, synced: 0 })
const chapters = Array.from({ length: 39 }, (_, k) => ({ bookMs: k * 1_868_000, lengthMs: 1_868_000 }))
const LEN = (20 * 3600 + 13 * 60 + 50) * 1000

describe('listening summary', () => {
  it('has the week, streak, chapter and position from real plays', () => {
    const events = [0, 1, 2, 3, 4].flatMap((d) => [ev('play', at(d, 6)), ev('pause', at(d, 6, d === 0 ? 7 : 5))])
    const s = listenStats(events, { f: 0, atMs: (56 * 60 + 17) * 1000, lengthMs: LEN, chapters, rate: 1.25 }, NOW)
    expect(s.week).toBe(27)
    expect(s.streak).toBe(5)
    expect(s.minutes).toHaveLength(14)
    expect(s.chapter).toBe(2)
    expect(statTiles(s)).toEqual([
      { label: 'This week', value: '27 min' },
      { label: 'Streak', value: '5 days' },
      { label: 'Chapter', value: '2 of 39' },
    ])
    expect(positionText(s)).toBe('56:17 of 20:13:50 · 1.25×')
  })

  it('uses the playing chapter when given, and percent for books without chapters', () => {
    expect(listenStats([], { f: 0, atMs: 0, lengthMs: LEN, chapters, chapter: 2, rate: 1 }, NOW).chapter).toBe(3)
    const one = listenStats([], { f: 0.42, atMs: 0, lengthMs: 0, chapters: [{ bookMs: 0, lengthMs: 0 }], rate: 1 }, NOW)
    expect(statTiles(one)[2]).toEqual({ label: 'Listened', value: '42%' })
    expect(positionText(one)).toBe('42%')
  })

  it('makes a safe file name', () => {
    expect(shareFileName('Harry Potter and the Goblet of Fire')).toBe('Harry-Potter-and-the-Goblet-of-Fire-listening.png')
  })
})
