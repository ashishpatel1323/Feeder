/**
 * Catch up: a stack of unread articles, one card each. Swiping (or the buttons) decides every card:
 * right saves it, left marks it read. This file has the parts without any UI: what a drag means and
 * which cards are left. The Android app has the same rules in ui/compose/feed/CatchUpState.kt.
 */
import { db, type Item } from './db'

export type Decision = 'save' | 'read'

/** Past this distance, letting go decides the card. */
export const SWIPE_THRESHOLD = 110
/** Movement before a drag is taken as a swipe or a scroll. */
export const AXIS_SLOP = 8
const FLICK_VELOCITY = 0.55
const FLICK_MIN_DISTANCE = 30

/** Which way a drag goes, once it has moved enough to tell. */
export function axisOf(dx: number, dy: number): 'x' | 'y' | null {
  if (Math.abs(dx) < AXIS_SLOP && Math.abs(dy) < AXIS_SLOP) return null
  return Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
}

/** What letting go means: far enough, or a quick flick the same way. [velocity] is in px per ms. */
export function decisionOf(dx: number, velocity: number): Decision | null {
  const flick = Math.abs(velocity) > FLICK_VELOCITY && Math.abs(dx) > FLICK_MIN_DISTANCE && Math.sign(velocity) === Math.sign(dx)
  if (Math.abs(dx) <= SWIPE_THRESHOLD && !flick) return null
  return dx > 0 ? 'save' : 'read'
}

/** Speed over the last moments of a drag, so resting the finger before letting go is not a flick. */
export function velocityOf(samples: { x: number; t: number }[], now: number, windowMs = 100): number {
  const recent = samples.filter((s) => now - s.t <= windowMs)
  if (recent.length < 2) return 0
  const a = recent[0]
  const b = recent[recent.length - 1]
  return b.t > a.t ? (b.x - a.x) / (b.t - a.t) : 0
}

export interface CatchUpState {
  /** Every card, in the order they come up. */
  order: string[]
  decided: Record<string, Decision>
  /** One entry per step Undo takes back: one card, or all the rest at once. */
  steps: string[][]
  oldestFirst: boolean
}

type Timed = Pick<Item, 'id' | 'sortTime'>

const byTime = (items: Timed[], oldestFirst: boolean) =>
  items
    .map((i, at) => ({ i, at }))
    .sort((a, b) => (oldestFirst ? a.i.sortTime - b.i.sortTime || b.at - a.at : b.i.sortTime - a.i.sortTime || a.at - b.at))
    .map((x) => x.i.id)

export const startCatchUp = (items: Timed[]): CatchUpState => ({ order: byTime(items, false), decided: {}, steps: [], oldestFirst: false })

export const pendingOf = (s: CatchUpState) => s.order.filter((id) => !s.decided[id])

/** Decides these cards as one step. */
export function decide(s: CatchUpState, ids: string[], decision: Decision): CatchUpState {
  if (!ids.length) return s
  const decided = { ...s.decided }
  for (const id of ids) decided[id] = decision
  return { ...s, decided, steps: [...s.steps, ids] }
}

/** Takes the last step back: its cards return to the front of the stack. */
export function undoStep(s: CatchUpState): { state: CatchUpState; ids: string[] } {
  const ids = s.steps[s.steps.length - 1]
  if (!ids) return { state: s, ids: [] }
  const decided = { ...s.decided }
  for (const id of ids) delete decided[id]
  const back = new Set(ids)
  return { state: { ...s, decided, steps: s.steps.slice(0, -1), order: [...ids, ...s.order.filter((id) => !back.has(id))] }, ids }
}

export function sortCatchUp(s: CatchUpState, items: Timed[], oldestFirst: boolean): CatchUpState {
  const known = new Set(s.order)
  return { ...s, oldestFirst, order: byTime(items.filter((i) => known.has(i.id)), oldestFirst) }
}

export function countsOf(s: CatchUpState): { saved: number; read: number } {
  const all = Object.values(s.decided)
  const saved = all.filter((d) => d === 'save').length
  return { saved, read: all.length - saved }
}

/** How an article was before its card was decided, to put it back on Undo. */
export type Before = Pick<Item, 'id' | 'read' | 'readTime' | 'saved'>

export const beforeOf = (i: Item): Before => ({ id: i.id, read: i.read, readTime: i.readTime, saved: i.saved })

/** Saves and/or marks read. readSynced 0 sends it to the other devices, like everywhere else. */
export async function applyDecision(ids: string[], decision: Decision): Promise<void> {
  const readTime = Date.now()
  await db.transaction('rw', db.items, async () => {
    for (const id of ids) await db.items.update(id, { read: 1, readTime, readSynced: 0, ...(decision === 'save' ? { saved: 1 as const } : {}) })
  })
}

export async function restore(before: Before[]): Promise<void> {
  await db.transaction('rw', db.items, async () => {
    for (const b of before) await db.items.update(b.id, { read: b.read, readTime: b.readTime, saved: b.saved, readSynced: 0 })
  })
}

/** "17:20" today, "Yesterday", then the date. */
export function cardTime(ms: number, now = new Date()): string {
  const d = new Date(ms)
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const days = Math.round((day(now) - day(d)) / 86_400_000)
  if (days <= 0) return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  if (days === 1) return 'Yesterday'
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) })
}

/** The article's HTML without its first copy of the hero picture, which the card shows on top. */
export function withoutHero(html: string, hero: string | null): string {
  if (!hero || !html.includes('<img')) return html
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  const img = [...doc.images].find((i) => i.getAttribute('src') === hero)
  if (!img) return html
  const figure = img.closest('figure')
  ;(figure && figure.querySelectorAll('img').length === 1 ? figure : img).remove()
  return doc.body.innerHTML
}
