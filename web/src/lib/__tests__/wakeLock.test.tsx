// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useScreenWakeLock } from '../wakeLock'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type FakeLock = { released: boolean; release: () => Promise<void> }
let locks: FakeLock[] = []
let visibility: DocumentVisibilityState = 'visible'

beforeEach(() => {
  locks = []
  visibility = 'visible'
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
  Object.defineProperty(navigator, 'wakeLock', {
    configurable: true,
    value: {
      request: async () => {
        const l: FakeLock = { released: false, release: async () => void (l.released = true) }
        locks.push(l)
        return l
      },
    },
  })
})

const host = document.createElement('div')
const root = createRoot(host)
function Probe({ on }: { on: boolean }) {
  useScreenWakeLock(on)
  return null
}
const show = (on: boolean) => act(async () => root.render(<Probe on={on} />))
const close = () => act(async () => root.render(<></>))
const held = () => locks.filter((l) => !l.released).length

afterEach(() => close())

describe('useScreenWakeLock', () => {
  it('holds the screen on while open and lets go when closed', async () => {
    await show(true)
    expect(held()).toBe(1)
    await close()
    expect(held()).toBe(0)
  })

  it('asks again when the page comes back after the browser dropped the lock', async () => {
    await show(true)
    // Switching away: the browser releases the lock by itself
    visibility = 'hidden'
    locks[0].released = true
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
    expect(held()).toBe(0)
    visibility = 'visible'
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
    expect(held()).toBe(1)
  })

  it('asks only once when the page shows again while a request is still pending', async () => {
    await show(true)
    locks[0].released = true
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(locks.length).toBe(2)
    await close()
    expect(held()).toBe(0)
  })

  it('does nothing while inactive', async () => {
    await show(false)
    expect(locks.length).toBe(0)
  })
})
