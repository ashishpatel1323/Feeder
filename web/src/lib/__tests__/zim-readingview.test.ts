// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { applyZimReadingView, READING_ATTR } from '../zim/readingview'

const native = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML')!
afterEach(() => Object.defineProperty(Element.prototype, 'innerHTML', native))

describe('applyZimReadingView', () => {
  it("keeps picture addresses when zimit's script changes innerHTML", () => {
    const words = '<p>' + 'The plugin system is a capability for publishing and installing extensions, in many words. '.repeat(8) + '</p>'
    const doc = document.implementation.createHTMLDocument('Plugins')
    doc.body.innerHTML = `<article><h1>Plugins</h1>${words}<p><a href="https://site.com/_assets/a.svg">open the full-size view</a><img src="https://site.com/_assets/a.svg"></p>${words}</article>`
    // Like zimit's replay script: the site's address is taken out of HTML read from the page
    Object.defineProperty(Element.prototype, 'innerHTML', {
      ...native,
      get(this: Element) {
        return (native.get!.call(this) as string).replaceAll('https://site.com/', '')
      },
    })
    expect(applyZimReadingView(doc, '')).toBe(true)
    expect(doc.documentElement.hasAttribute(READING_ATTR)).toBe(true)
    expect(doc.querySelector('.article-body a')?.getAttribute('href')).toBe('https://site.com/_assets/a.svg')
    expect(doc.querySelector('.article-body img')?.getAttribute('src')).toBe('https://site.com/_assets/a.svg')
  })
})
