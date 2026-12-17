import { describe, expect, it } from 'vitest'
import { commentQuote, commentWhen, placeComments, setCommentsShown } from '../comments'
import { textOf } from '../textanchor'

const page = () => {
  const root = document.createElement('div')
  root.innerHTML = '<p>One two three. Four five.</p><p>Six seven eight.</p>'
  return root
}

describe('placeComments', () => {
  it('adds a card under the paragraph without changing the text', () => {
    const root = page()
    const before = textOf(root)
    const placed = placeComments(root, before, [
      { id: 'a', text: 'two', start: 4, prefix: 'One ', color: 'green', note: 'Hello' },
      { id: 'b', text: 'Four', start: 15, prefix: 'three. ', color: 'blue', note: 'Again' },
      { id: 'c', text: 'seven', start: 30, prefix: 'Six ', color: 'pink', note: '' },
    ])
    expect(placed.map((p) => [p.m.id, p.n])).toEqual([
      ['a', 1],
      ['b', 2],
    ])
    expect(textOf(root)).toBe(before)
    const first = root.querySelector('p')!
    const boxes = first.querySelectorAll('.feeder-comments')
    expect(boxes.length).toBe(1)
    const cards = boxes[0].querySelectorAll<HTMLElement>('.feeder-comment')
    expect([...cards].map((c) => c.dataset.comment)).toEqual(['Hello', 'Again'])
    expect(root.querySelectorAll('p')[1].querySelector('.feeder-comments')).toBeNull()
  })

  it('replaces cards placed before', () => {
    const root = page()
    const full = textOf(root)
    const m = { id: 'a', text: 'two', start: 4, prefix: 'One ', color: 'yellow', note: 'x' }
    placeComments(root, full, [m])
    placeComments(root, full, [m])
    expect(root.querySelectorAll('.feeder-comment').length).toBe(1)
  })

  it('hides comments as bubbles and shows them again', () => {
    const root = page()
    setCommentsShown(root, false)
    expect(root.classList.contains('feeder-comments-off')).toBe(true)
    setCommentsShown(root, true)
    expect(root.classList.contains('feeder-comments-off')).toBe(false)
  })
})

describe('comment numbers and quotes', () => {
  it('numbers comments in reading order, on the card and on the highlight\'s last mark', () => {
    const root = document.createElement('div')
    root.innerHTML = '<p>One <mark class="hl" data-hl="b">two</mark> three. <mark class="hl" data-hl="a">Fo</mark><mark class="hl" data-hl="a">ur</mark> five.</p>'
    const before = textOf(root)
    placeComments(root, before, [
      { id: 'a', text: 'Four', start: 14, prefix: 'three. ', color: 'blue', note: 'Second' },
      { id: 'b', text: 'two', start: 4, prefix: 'One ', color: 'green', note: 'First' },
    ])
    expect(textOf(root)).toBe(before)
    const cards = [...root.querySelectorAll<HTMLElement>('.feeder-comment')]
    expect(cards.map((c) => [c.dataset.comment, c.dataset.n])).toEqual([
      ['First', '1'],
      ['Second', '2'],
    ])
    expect(cards[1].querySelector<HTMLElement>('.fc-quote')!.dataset.c).toBe('\u201cFour\u201d')
    const marks = [...root.querySelectorAll<HTMLElement>('mark')]
    expect(marks.map((m) => m.dataset.n ?? '')).toEqual(['1', '', '2'])
    // Placed again (an edit): numbers are not left on marks whose comment is gone
    placeComments(root, before, [{ id: 'a', text: 'Four', start: 14, prefix: 'three. ', color: 'blue', note: 'Second' }])
    expect([...root.querySelectorAll<HTMLElement>('mark')].map((m) => m.dataset.n ?? '')).toEqual(['', '', '1'])
  })

  it('quotes long highlights on one line', () => {
    expect(commentQuote('  a\n b  ')).toBe('\u201ca b\u201d')
    expect(commentQuote('x'.repeat(100), 10)).toBe(`\u201c${'x'.repeat(9)}\u2026\u201d`)
    expect(commentQuote('')).toBe('')
  })
})

describe('commentWhen', () => {
  it('says Yesterday for the day before', () => {
    const now = new Date(2026, 11, 16, 10).getTime()
    expect(commentWhen(new Date(2026, 11, 15, 22).getTime(), now)).toBe('Yesterday')
    expect(commentWhen(null, now)).toBe('')
  })
})
