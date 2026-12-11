import { useEffect, useRef } from 'react'
import { clampTextSize, deviceTextSize, readerTextSize, TEXT_SIZE_MAX, TEXT_SIZE_MIN, updateSettings, type Settings } from '../lib/settings'

/**
 * Reading text size for articles, ebooks and ZIM pages on this device: A−, a slider, A+, and a
 * way back to the device's default. Settings › Look and the readers' Text size popover use it.
 */
export function TextSizeControl({ s }: { s: Pick<Settings, 'readerTextSize'> }) {
  const size = readerTextSize(s)
  const set = (n: number) => {
    const v = clampTextSize(n)
    void updateSettings({ readerTextSize: v === deviceTextSize() ? null : v })
  }
  return (
    <div className="text-size">
      <button type="button" className="text-size-step" aria-label="Smaller text" disabled={size <= TEXT_SIZE_MIN} onClick={() => set(size - 1)}>
        <span style={{ fontSize: 13 }}>A</span>
      </button>
      <input type="range" min={TEXT_SIZE_MIN} max={TEXT_SIZE_MAX} step={1} value={size} aria-label="Text size" onChange={(e) => set(Number(e.target.value))} />
      <button type="button" className="text-size-step" aria-label="Larger text" disabled={size >= TEXT_SIZE_MAX} onClick={() => set(size + 1)}>
        <span style={{ fontSize: 20 }}>A</span>
      </button>
      <span className="text-size-value">{size}px</span>
      {s.readerTextSize !== null ? (
        <button type="button" className="link-btn text-size-reset" onClick={() => void updateSettings({ readerTextSize: null })}>
          Default ({deviceTextSize()})
        </button>
      ) : null}
    </div>
  )
}

/** The Text size popover under a reader's top bar; Esc or a click outside closes it. */
export function TextSizePopover({ s, onClose }: { s: Pick<Settings, 'readerTextSize'>; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    const onDown = (e: PointerEvent) => box.current && !box.current.contains(e.target as Node) && onClose()
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onDown, true)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onDown, true)
    }
  }, [onClose])
  return (
    <div ref={box} className="text-size-pop" role="dialog" aria-label="Text size">
      <div className="text-size-title">Text size</div>
      <TextSizeControl s={s} />
    </div>
  )
}
