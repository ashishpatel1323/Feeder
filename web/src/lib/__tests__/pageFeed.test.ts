import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findPageLists, isPageFeedUrl, makePageFeedUrl, pageFeedParts, parsePageFeed } from '../pageFeed'

// The Android app reads the same page with the same expectations (PageFeedTest.kt): keep in step
const html = readFileSync(join(__dirname, 'fixtures', 'page-feed.html'), 'utf8')
const PAGE = 'https://news.example.com/latest'

describe('page feed addresses', () => {
  it('round-trips the selector through the address', () => {
    const url = makePageFeedUrl(`${PAGE}#old`, 'h2.post-title > a')
    expect(url).toBe('https://news.example.com/latest#feeder-page=h2.post-title%20%3E%20a')
    expect(isPageFeedUrl(url)).toBe(true)
    expect(pageFeedParts(url)).toEqual({ page: PAGE, selector: 'h2.post-title > a' })
    expect(pageFeedParts(PAGE)).toBeNull()
  })
})

describe('findPageLists', () => {
  it('finds the article list first, skipping menus and footers', () => {
    const lists = findPageLists(html, PAGE)
    expect(lists[0]).toEqual({
      selector: 'h2.post-title > a',
      count: 3,
      samples: ['The first story of the week', 'A second, longer story about things', 'Third story from another site'],
    })
    expect(lists.map((l) => l.selector)).toEqual(['h2.post-title > a', 'a.pop'])
  })
})

describe('parsePageFeed', () => {
  it('turns each link into an article whose id is its link', () => {
    const feed = parsePageFeed(html, makePageFeedUrl(PAGE, 'h2.post-title > a'))
    expect(feed.title).toBe('Example News')
    expect(feed.siteUrl).toBe(PAGE)
    expect(feed.articles.map((a) => [a.guid, a.title, a.imageUrl])).toEqual([
      ['https://news.example.com/2026/12/first-story', 'The first story of the week', 'https://news.example.com/img/one.jpg'],
      ['https://news.example.com/2026/12/second-story', 'A second, longer story about things', null],
      ['https://other.example.org/third', 'Third story from another site', null],
    ])
    expect(feed.articles.every((a) => a.published === null)).toBe(true)
  })

  it('says so when the list is gone', () => {
    expect(() => parsePageFeed(html, makePageFeedUrl(PAGE, 'ul.gone > li > a'))).toThrow(/layout may have changed/)
  })
})
