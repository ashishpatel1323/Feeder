import { describe, expect, it } from 'vitest'
import { addedBucket, foldGenre, matchScore, overlap, parseAppleDetails, zimSource } from '../bookMeta'
import { groupItems, type ShelfItem } from '../../components/Shelf'

const item = (title: string, extra: Partial<ShelfItem> = {}): ShelfItem => ({
  key: title,
  title,
  cover: null,
  coverIcon: 'book',
  where: 'both',
  size: 0,
  onOpen: () => undefined,
  actions: [],
  ...extra,
})

describe('foldGenre', () => {
  it('folds subjects into one shelf', () => {
    expect(foldGenre(['Weight training', 'Exercise', 'Physical fitness'])).toBe('Health & fitness')
    expect(foldGenre(['Self-help techniques', 'Success', 'Motivation (Psychology)'])).toBe('Self-help')
    expect(foldGenre(['Artificial intelligence', 'Computer software'])).toBe('Technology')
    expect(foldGenre(['Interpersonal communication', 'Psychology'])).toBe('Psychology')
    expect(foldGenre(['Fiction, general'])).toBe('Fiction')
  })
  it('does not see "art" in "artificial"', () => {
    expect(foldGenre(['Artificial intelligence'])).toBe('Technology')
  })
  it('is Other for unknown subjects and nothing for none', () => {
    expect(foldGenre(['Zzz'])).toBe('Other')
    expect(foldGenre([])).toBeUndefined()
  })
})

describe('groupItems', () => {
  it('groups by genre in shelf order with No genre yet last', () => {
    const g = groupItems([item('B', { genre: 'Technology' }), item('A', { genre: 'Self-help' }), item('C')], 'genre')
    expect(g.map((x) => x.label)).toEqual(['Self-help', 'Technology', 'No genre yet'])
    expect(g[2].missing).toBe(true)
  })
  it('merges authors that differ only in case and sorts series by number', () => {
    expect(groupItems([item('X', { subtitle: 'Mark Rippetoe' }), item('Y', { subtitle: 'mark rippetoe' })], 'author')).toHaveLength(1)
    const s = groupItems([item('Two', { series: 'S', seriesNo: '2' }), item('One', { series: 'S', seriesNo: '1' })], 'series')
    expect(s[0].items.map((i) => i.title)).toEqual(['One', 'Two'])
  })
  it('buckets Recently added', () => {
    const now = new Date(2026, 11, 1, 12).getTime()
    expect(addedBucket(now - 1000, now).label).toBe('Today')
    expect(addedBucket(now - 3 * 86_400_000, now).label).toBe('This week')
    expect(addedBucket(new Date(2024, 3, 1).getTime(), now).label).toBe('2024')
  })
})

describe('zimSource', () => {
  it('knows Kiwix projects', () => {
    expect(zimSource('wikipedia_en_all_maxi_2025-01.zim')).toBe('Wikipedia')
    expect(zimSource('radarquikdoc_2026-11.zim')).toBeUndefined()
  })
  it('calls a ZIM genre its category', () => {
    expect(groupItems([item('A')], 'genre', Date.now(), 'zim')[0].label).toBe('No category yet')
  })
})

describe('look up online', () => {
  it('reads Apple Books and tidies "SONIA, GANDHI"', () => {
    const [f] = parseAppleDetails({ results: [{ trackName: 'Belonging', artistName: 'SONIA, GANDHI', genres: ['Biographies & Memoirs', 'Books'], releaseDate: '2025-11-20T08:00:00Z' }] })
    expect(f).toMatchObject({ title: 'Belonging', author: 'Sonia Gandhi', genre: 'Biography & memoir', year: '2025', from: 'Apple Books' })
    expect(f.subjects).toEqual(['Biographies & Memoirs'])
  })
  it('ranks by title, then author', () => {
    expect(overlap('Never Finished', 'Never Finished: Unshackle Your Mind')).toBe(1)
    const good = { title: 'Belonging', author: 'Sonia Gandhi', subjects: [], from: 'x' }
    const other = { title: 'Belonging', author: 'Someone Else', subjects: [], from: 'x' }
    expect(matchScore(good, 'Belonging', 'Sonia Gandhi')).toBeGreaterThan(matchScore(other, 'Belonging', 'Sonia Gandhi'))
  })
})
