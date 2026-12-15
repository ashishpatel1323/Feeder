import { afterEach, describe, expect, it, vi } from 'vitest'
import { besidePlace, newPress, popupPlace, watchRightClick } from '../rightClick'

const win = { width: 1000, height: 800 }
const size = { width: 300, height: 50 }

describe('popupPlace', () => {
  it('opens below and right of the pointer', () => expect(popupPlace({ x: 100, y: 200 }, size, win)).toEqual({ left: 108, top: 208 }))
  it('flips at the right and bottom edges', () => expect(popupPlace({ x: 950, y: 790 }, size, win)).toEqual({ left: 642, top: 732 }))
  it('stays inside a narrow window', () => expect(popupPlace({ x: 200, y: 100 }, size, { width: 320, height: 800 })).toEqual({ left: 8, top: 108 }))
})

describe('besidePlace', () => {
  it('opens centered under the text', () => expect(besidePlace([450, 200, 550, 220], size, win)).toEqual({ left: 350, top: 252 }))
  it('opens over it near the bottom', () => expect(besidePlace([450, 700, 550, 740], size, win)).toEqual({ left: 350, top: 578 }))
  it('never sits at the bottom for a full page of text', () => expect(besidePlace([0, 10, 1000, 790], size, win)).toEqual({ left: 350, top: 375 }))
})

describe('watchRightClick', () => {
  let stop = () => {}
  afterEach(() => {
    stop()
    document.getSelection()?.removeAllRanges()
  })
  const select = () => document.getSelection()!.selectAllChildren(document.querySelector('p')!)
  const press = (pointerType: string) => {
    const e = new MouseEvent('pointerdown', { bubbles: true, clientX: 5, clientY: 6 })
    Object.defineProperty(e, 'pointerType', { value: pointerType })
    document.querySelector('p')!.dispatchEvent(e)
  }
  const menu = () => {
    const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 6 })
    document.querySelector('p')!.dispatchEvent(e)
    return e
  }
  const setup = (onHighlight: boolean) => {
    document.body.innerHTML = '<p>some words</p>'
    const p = newPress()
    const on = { highlight: vi.fn(() => onHighlight), selection: vi.fn(() => true) }
    stop = watchRightClick(document, p, on)
    return { p, on }
  }

  it("takes the reader's own selection, even over a saved highlight", () => {
    const { p, on } = setup(true)
    select()
    press('mouse')
    expect(menu().defaultPrevented).toBe(true)
    expect(on.selection).toHaveBeenCalled()
    expect(on.highlight).not.toHaveBeenCalled()
    expect(p.at).toEqual({ x: 5, y: 6 })
  })
  it('opens the saved highlight when the right-click itself selected the word (macOS)', () => {
    const { on } = setup(true)
    press('mouse')
    select()
    expect(menu().defaultPrevented).toBe(true)
    expect(on.selection).not.toHaveBeenCalled()
  })
  it("leaves a long press to the system's own menu", () => {
    const { on } = setup(true)
    select()
    press('touch')
    expect(menu().defaultPrevented).toBe(false)
    expect(on.selection).not.toHaveBeenCalled()
  })
})
