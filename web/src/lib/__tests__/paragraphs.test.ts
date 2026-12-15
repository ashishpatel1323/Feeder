// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { paragraphsOf } from '../paragraphs'

describe('paragraphsOf', () => {
  it('keeps paragraphs and drops captions and scripts', () => {
    const html = '<p>One  two</p><figure><img src="x"><figcaption>Caption</figcaption></figure><script>x()</script><ul><li><p>Item</p></li></ul>'
    expect(paragraphsOf(html)).toEqual(['One two', 'Item'])
  })
  it('falls back to plain text', () => {
    expect(paragraphsOf('First para.\n\nSecond para.')).toEqual(['First para.', 'Second para.'])
    expect(paragraphsOf('<div>Loose text <b>here</b></div>')).toEqual(['Loose text here'])
  })
})
