import { describe, expect, it } from 'vitest'
import { pageKeyOf, webItemId, webSummaryKey } from '../shared'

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
