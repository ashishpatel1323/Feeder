// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Highlight } from '../lib/db'
import { HighlightPopup } from './HighlightPopup'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

function open(existing: Highlight | null = null) {
  const onSave = vi.fn()
  const onClose = vi.fn()
  act(() =>
    root.render(
      <HighlightPopup
        place={{ x: 10, y: 10 }}
        existing={existing}
        startCommenting
        onSave={onSave}
        onShare={() => undefined}
        onCopyText={() => undefined}
        onDelete={() => undefined}
        onClose={onClose}
      />,
    ),
  )
  return { onSave, onClose }
}

function type(text: string) {
  const field = host.querySelector('textarea')!
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
  act(() => {
    setter.call(field, text)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

const backdrop = () => host.querySelector('.ctx-backdrop')!
const flush = () => act(async () => {})

describe('HighlightPopup comment box', () => {
  it('saves a typed comment when the page behind is clicked', async () => {
    const { onSave, onClose } = open()
    type('keep me')
    act(() => backdrop().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })))
    await flush()
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(onSave.mock.calls[0][1]).toBe('keep me')
    expect(onClose).toHaveBeenCalled()
  })

  it('saves once on a scroll, which sends many wheel events', async () => {
    const { onSave } = open()
    type('scrolled')
    act(() => {
      for (let i = 0; i < 5; i++) backdrop().dispatchEvent(new WheelEvent('wheel', { bubbles: true }))
    })
    await flush()
    expect(onSave).toHaveBeenCalledTimes(1)
  })

  it('saves on Esc', async () => {
    const { onSave } = open()
    type('escaped')
    act(() => host.querySelector('.hl-pop')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    await flush()
    expect(onSave.mock.calls[0][1]).toBe('escaped')
  })

  it('Cancel throws the comment away', async () => {
    const { onSave, onClose } = open()
    type('drop me')
    const cancel = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!
    act(() => cancel.click())
    await flush()
    expect(onSave).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalled()
  })

  it('closes without saving when nothing was typed', async () => {
    const { onSave, onClose } = open()
    act(() => backdrop().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })))
    await flush()
    expect(onSave).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalled()
  })

  it('keeps an edited comment on a saved highlight', async () => {
    const existing = { id: 'h1', color: 'green', note: 'old', text: 'words' } as unknown as Highlight
    const { onSave } = open(existing)
    type('old, and more')
    act(() => backdrop().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })))
    await flush()
    expect(onSave).toHaveBeenCalledWith('green', 'old, and more')
  })
})
