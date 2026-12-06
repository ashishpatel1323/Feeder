import type { Item } from './db'

/**
 * How the shared item list draws its rows (Feeds, Saved, playlists): one global setting, switched
 * from the View chip or with the keys 1 to 5.
 * - list: one dense line per item (feed, title and snippet, time)
 * - expanded: each item as an inline card with its picture and opening text
 * - column: thumbnail rows on the left, the reader on the right (the classic three panes)
 * - card: a grid of picture cards
 * - magazine: a centred column, picture left of the title and snippet
 */
export type ListLayout = 'list' | 'expanded' | 'column' | 'card' | 'magazine'

export const LAYOUTS: { layout: ListLayout; label: string; key: string }[] = [
  { layout: 'list', label: 'List', key: '1' },
  { layout: 'expanded', label: 'Expanded', key: '2' },
  { layout: 'column', label: 'Column', key: '3' },
  { layout: 'card', label: 'Card', key: '4' },
  { layout: 'magazine', label: 'Magazine', key: '5' },
]

export const isListLayout = (v: unknown): v is ListLayout => LAYOUTS.some((l) => l.layout === v)

export const layoutLabel = (l: ListLayout) => LAYOUTS.find((x) => x.layout === l)?.label ?? 'List'

/** Below this window width Column has no room for the reader beside the list: it draws as List. */
export const COLUMN_MIN_WIDTH = 900

/** The layout actually drawn at this window width. */
export function effectiveLayout(layout: ListLayout, width: number): ListLayout {
  return layout === 'column' && width < COLUMN_MIN_WIDTH ? 'list' : layout
}

/**
 * The layout a key press asks for: 1 to 5 with no modifier, and not while typing in a field or
 * while a dialog is open. null = not a layout key.
 */
export function layoutForKey(e: { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; target?: EventTarget | null }): ListLayout | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null
  const t = e.target as HTMLElement | null
  if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName ?? '') || t.isContentEditable)) return null
  return LAYOUTS.find((l) => l.key === e.key)?.layout ?? null
}

const DAY = 24 * 60 * 60 * 1000

/** The Mark all as read ▾ choices: items published before this many days ago. */
export const OLDER_THAN: { days: number; label: string }[] = [
  { days: 1, label: 'Older than a day' },
  { days: 2, label: 'Older than two days' },
  { days: 3, label: 'Older than three days' },
  { days: 7, label: 'Older than a week' },
  { days: 14, label: 'Older than two weeks' },
]

/** Unread items published before `cutoff` (epoch ms), by their publication time. */
export function unreadOlderThan(items: Item[], cutoff: number): string[] {
  return items.filter((i) => !i.read && i.sortTime < cutoff).map((i) => i.id)
}

/** The cutoff for "older than N days", counted back from `now`. */
export const cutoffDaysAgo = (days: number, now = Date.now()) => now - days * DAY
