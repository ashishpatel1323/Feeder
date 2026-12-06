import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import type { Item } from '../db'
import { cutoffDaysAgo, effectiveLayout, layoutForKey, unreadOlderThan } from '../listLayout'
import { DEFAULT_SETTINGS, normalizeSettings } from '../settings'

const DAY = 86_400_000
const now = Date.UTC(2026, 11, 6, 12)
const item = (id: string, read: number, ageDays: number): Item =>
  ({ id, feedUrl: 'f', guid: id, title: id, link: null, contentHtml: '', snippet: '', imageUrl: null, author: null, sortTime: now - ageDays * DAY, firstSeen: now, wordCount: 100, read, readTime: null, readSynced: 0, saved: 0 }) as Item

describe('layout setting', () => {
  it('defaults to Column, the thumbnail list beside the reader', () => {
    expect(normalizeSettings(undefined).layout).toBe('column')
    expect(DEFAULT_SETTINGS.layout).toBe('column')
  })
  it('keeps a saved layout and drops unknown ones', () => {
    expect(normalizeSettings({ layout: 'magazine' }).layout).toBe('magazine')
    expect(normalizeSettings({ layout: 'tiles' }).layout).toBe('column')
  })
  it('draws Column as List when the window is too narrow for the reader', () => {
    expect(effectiveLayout('column', 1440)).toBe('column')
    expect(effectiveLayout('column', 800)).toBe('list')
    expect(effectiveLayout('card', 390)).toBe('card')
  })
})

describe('layout keys', () => {
  const div = { tagName: 'DIV', isContentEditable: false } as unknown as EventTarget
  it('maps 1 to 5 to the five layouts', () => {
    expect(['1', '2', '3', '4', '5'].map((key) => layoutForKey({ key, target: div }))).toEqual(['list', 'expanded', 'column', 'card', 'magazine'])
  })
  it('ignores other keys, modifiers and typing in fields', () => {
    expect(layoutForKey({ key: '6', target: div })).toBeNull()
    expect(layoutForKey({ key: '1', metaKey: true, target: div })).toBeNull()
    expect(layoutForKey({ key: '1', target: { tagName: 'INPUT' } as unknown as EventTarget })).toBeNull()
    expect(layoutForKey({ key: '2', target: { tagName: 'P', isContentEditable: true } as unknown as EventTarget })).toBeNull()
  })
})

describe('mark older as read', () => {
  const items = [item('new', 0, 0.2), item('day', 0, 1.5), item('week', 0, 8), item('readOld', 1, 20), item('fortnight', 0, 15)]
  it('picks unread items published before the cutoff', () => {
    expect(unreadOlderThan(items, cutoffDaysAgo(1, now))).toEqual(['day', 'week', 'fortnight'])
    expect(unreadOlderThan(items, cutoffDaysAgo(7, now))).toEqual(['week', 'fortnight'])
    expect(unreadOlderThan(items, cutoffDaysAgo(14, now))).toEqual(['fortnight'])
  })
  it('older than an item: everything published before it', () => {
    expect(unreadOlderThan(items, items[1].sortTime)).toEqual(['week', 'fortnight'])
  })
})
