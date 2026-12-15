// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { applyDecision, axisOf, beforeOf, cardTime, countsOf, decide, decisionOf, pendingOf, restore, sortCatchUp, startCatchUp, undoStep, velocityOf, withoutHero } from '../catchup'
import { db, type Item } from '../db'

const items = [
  { id: 'b', sortTime: 2 },
  { id: 'c', sortTime: 3 },
  { id: 'a', sortTime: 1 },
]

describe('swipes', () => {
  it('waits for 8 px, then takes the bigger direction', () => {
    expect(axisOf(5, 7)).toBeNull()
    expect(axisOf(12, 4)).toBe('x')
    expect(axisOf(-9, 20)).toBe('y')
  })
  it('decides past the threshold or on a flick the same way', () => {
    expect(decisionOf(111, 0)).toBe('save')
    expect(decisionOf(-111, 0)).toBe('read')
    expect(decisionOf(60, 0.2)).toBeNull()
    expect(decisionOf(60, 0.8)).toBe('save')
    expect(decisionOf(-60, -0.8)).toBe('read')
    // Flicked back, or too short to mean it
    expect(decisionOf(60, -0.8)).toBeNull()
    expect(decisionOf(20, 2)).toBeNull()
  })
  it('forgets speed when the finger rests before letting go', () => {
    const s = [{ x: 0, t: 0 }, { x: 40, t: 50 }]
    expect(velocityOf(s, 50)).toBeCloseTo(0.8)
    expect(velocityOf(s, 400)).toBe(0)
  })
})

describe('the stack', () => {
  it('starts newest first and counts what was decided', () => {
    let s = startCatchUp(items)
    expect(pendingOf(s)).toEqual(['c', 'b', 'a'])
    s = decide(s, ['c'], 'save')
    s = decide(s, ['b'], 'read')
    expect(pendingOf(s)).toEqual(['a'])
    expect(countsOf(s)).toEqual({ saved: 1, read: 1 })
  })
  it('undoes one card at a time, and all the rest as one step', () => {
    let s = decide(startCatchUp(items), ['c'], 'save')
    s = decide(s, pendingOf(s), 'read')
    expect(pendingOf(s)).toEqual([])
    let u = undoStep(s)
    expect(u.ids).toEqual(['b', 'a'])
    expect(pendingOf(u.state)).toEqual(['b', 'a'])
    u = undoStep(u.state)
    expect(pendingOf(u.state)).toEqual(['c', 'b', 'a'])
    expect(undoStep(u.state).ids).toEqual([])
  })
  it('brings an undone card to the front after the order was turned round', () => {
    let s = decide(startCatchUp(items), ['c'], 'read')
    s = sortCatchUp(s, items, true)
    expect(pendingOf(s)).toEqual(['a', 'b'])
    expect(pendingOf(undoStep(s).state)).toEqual(['c', 'a', 'b'])
  })
})

describe('saving', () => {
  it('saves and marks read, for sync too, and Undo restores what it was', async () => {
    const item = { id: 'x', feedUrl: 'f', title: 't', sortTime: 1, read: 0, readTime: null, saved: 0, readSynced: 1 } as unknown as Item
    await db.items.put(item)
    await applyDecision(['x'], 'save')
    expect(await db.items.get('x')).toMatchObject({ read: 1, saved: 1, readSynced: 0 })
    await db.items.update('x', { readSynced: 1 })
    await restore([beforeOf(item)])
    expect(await db.items.get('x')).toMatchObject({ read: 0, saved: 0, readTime: null, readSynced: 0 })
  })
  it('marking read leaves a saved article saved', async () => {
    await db.items.put({ id: 'y', feedUrl: 'f', title: 't', sortTime: 1, read: 0, readTime: null, saved: 1, readSynced: 1 } as unknown as Item)
    await applyDecision(['y'], 'read')
    expect(await db.items.get('y')).toMatchObject({ read: 1, saved: 1 })
  })
})

describe('card text', () => {
  it('shows the hour today, then Yesterday, then the date', () => {
    const now = new Date(2026, 11, 15, 18, 0)
    expect(cardTime(new Date(2026, 11, 15, 17, 20).getTime(), now)).toMatch(/5:20|17:20/)
    expect(cardTime(new Date(2026, 11, 14, 23, 0).getTime(), now)).toBe('Yesterday')
    expect(cardTime(new Date(2026, 10, 2).getTime(), now)).toMatch(/Nov/)
  })
  it('does not show the hero picture twice', () => {
    const html = '<figure><img src="https://a/x.jpg"><figcaption>C</figcaption></figure><p>Text</p><img src="https://a/y.jpg">'
    expect(withoutHero(html, 'https://a/x.jpg')).toBe('<p>Text</p><img src="https://a/y.jpg">')
    expect(withoutHero(html, 'https://a/z.jpg')).toBe(html)
  })
})
