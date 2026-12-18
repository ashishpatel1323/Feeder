import { describe, expect, it } from 'vitest'
import { pageKeyOf, webItemId, webSummaryKey, highlightUrl, isPageNote, siteOf } from '../shared'

describe('page helper page keys', () => {
  it('drops the fragment and tracking parameters, keeps the rest', () => {
    expect(pageKeyOf('https://example.com/a/b?id=3&utm_source=news&fbclid=x#section-2')).toBe('https://example.com/a/b?id=3')
    expect(pageKeyOf('https://en.wikipedia.org/wiki/RSS#History')).toBe('https://en.wikipedia.org/wiki/RSS')
  })
  it('names highlights and summaries by page', () => {
    expect(webItemId('https://example.com/')).toBe('web:\nhttps://example.com/')
    expect(webSummaryKey('https://example.com/')).toBe('w:https://example.com/')
  })
})

describe('scopes and page notes', () => {
  it('siteOf drops www', () => {
    expect(siteOf('https://www.example.com/a?b=1')).toBe('example.com')
    expect(siteOf('not a url')).toBe('')
  })
  it('highlightUrl finds web pages and Feeder articles with a link', () => {
    expect(highlightUrl({ item: webItemId('https://a.com/x'), link: null })).toBe('https://a.com/x')
    expect(highlightUrl({ item: 'article-1', link: 'https://b.com/post?utm_source=x#top' })).toBe('https://b.com/post')
    expect(highlightUrl({ item: 'book-1', link: null })).toBeNull()
  })
  it('a page note has no place in the text', () => {
    expect(isPageNote({ start: -1 })).toBe(true)
    expect(isPageNote({ start: 0 })).toBe(false)
  })
})
