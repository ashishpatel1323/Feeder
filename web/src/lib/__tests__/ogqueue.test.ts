import { describe, expect, it } from 'vitest'
import { wantsOgImage } from '../extras'

describe('wantsOgImage', () => {
  it('asks only for web articles with no picture that were never checked', () => {
    expect(wantsOgImage({ imageUrl: null, ogChecked: undefined, link: 'https://techcrunch.com/a' })).toBe(true)
    expect(wantsOgImage({ imageUrl: 'https://x/y.jpg', ogChecked: undefined, link: 'https://techcrunch.com/a' })).toBe(false)
    expect(wantsOgImage({ imageUrl: null, ogChecked: 1, link: 'https://techcrunch.com/a' })).toBe(false)
    expect(wantsOgImage({ imageUrl: null, ogChecked: undefined, link: 'file:///book.epub' })).toBe(false)
    expect(wantsOgImage({ imageUrl: null, ogChecked: undefined, link: null })).toBe(false)
  })
})
