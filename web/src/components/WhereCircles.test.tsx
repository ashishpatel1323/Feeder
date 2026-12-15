import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ShelfItem, Where } from './Shelf'
import { activeShow, inShow, WhereCircles, type Show } from './WhereCircles'

const item = (where: Where, n: number): ShelfItem => ({ key: `${where}${n}`, title: 'x', cover: null, coverIcon: 'book', where, size: 1, onOpen: () => undefined, actions: where === 'device' ? [{ id: 'upload', label: 'Upload to Dropbox', run: () => undefined }] : [] })
const many = (o: Partial<Record<Where, number>>) => Object.entries(o).flatMap(([w, n]) => Array.from({ length: n }, (_, k) => item(w as Where, k)))
const draw = (items: ShelfItem[], show: Show = 'all') => renderToStaticMarkup(<WhereCircles items={items} show={show} setShow={() => undefined} signedIn toast={() => undefined} />).replace(/<svg.*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

describe('WhereCircles', () => {
  it('counts a book in both places in both circles, and always shows all three parts', () => {
    const text = draw(many({ both: 15, cloud: 13, elsewhere: 32 }))
    expect(text).toContain('On this device 15')
    expect(text).toContain('In Dropbox 28')
    expect(text).toContain('0 Only here')
    expect(text).toContain('15 In both')
    expect(text).toContain('13 Only in Dropbox')
    expect(text).toContain('32 Only on other devices')
  })
  it('offers to upload what is only here', () => {
    expect(draw(many({ device: 2, both: 1 }))).toContain('2 not in Dropbox')
    expect(draw(many({ both: 1 }))).not.toContain('not in Dropbox')
  })
  it('a whole circle holds the part in both', () => {
    expect(inShow('device', 'both') && inShow('dropbox', 'both')).toBe(true)
    expect(inShow('here', 'both') || inShow('cloud', 'both')).toBe(false)
  })
  it('shows everything when the remembered part is empty now', () => {
    expect(activeShow(many({ both: 2 }), 'cloud')).toBe('all')
    expect(activeShow(many({ both: 2 }), 'both')).toBe('both')
  })
})
