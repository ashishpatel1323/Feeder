import { describe, expect, it } from 'vitest'
import { relativeUrl } from '../zim/address'

describe('relativeUrl', () => {
  const main = 'docs.site.com/'
  it("leaves off the site's own host in zimit books", () => {
    expect(relativeUrl('docs.site.com/guide/img/hub.png', main)).toBe('/guide/img/hub.png')
    expect(relativeUrl('docs.site.com/', main)).toBe('/')
  })
  it('keeps the host of a picture from another site', () => {
    expect(relativeUrl('cdn.other.com/a.png', main)).toBe('cdn.other.com/a.png')
    expect(relativeUrl('docs.site.com.evil.org/a', main)).toBe('docs.site.com.evil.org/a')
  })
  it('shows the path of books without hosts', () => {
    expect(relativeUrl('A/Ray_Charles', 'A/Main_Page')).toBe('/A/Ray_Charles')
    expect(relativeUrl('Node.js', 'index')).toBe('/Node.js')
    expect(relativeUrl('', null)).toBe('/')
  })
})
