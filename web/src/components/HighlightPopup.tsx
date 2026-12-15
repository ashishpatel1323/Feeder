import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { HighlightColor } from '../lib/db'
import { HIGHLIGHT_COLORS } from '../lib/highlights'
import { popupPlace } from '../lib/rightClick'
import type { HighlightBarProps } from './Highlights'
import { Icon, type IconName } from './Icon'

/**
 * The highlight toolbar at the pointer (right-click on selected text or a saved highlight): a color
 * highlights at once, then note, sketch, share and copy as icons. Same actions as HighlightBar.
 */
export function HighlightPopup(p: HighlightBarProps & { at: { x: number; y: number } }) {
  const color: HighlightColor = p.existing?.color ?? 'yellow'
  const [note, setNote] = useState(p.existing?.note ?? '')
  const [noteOpen, setNoteOpen] = useState(!!p.existing?.note)
  const box = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null)

  useLayoutEffect(() => {
    const r = box.current?.getBoundingClientRect()
    if (r) setPlace(popupPlace(p.at, r, { width: window.innerWidth, height: window.innerHeight }))
  }, [p.at.x, p.at.y, noteOpen]) // eslint-disable-line react-hooks/exhaustive-deps

  // Shown (and focusable) once placed
  const placed = !!place
  useEffect(() => {
    if (placed) (noteOpen ? field.current : box.current)?.focus()
  }, [placed, noteOpen])

  const save = async (c: HighlightColor) => {
    await p.onSave(c, note)
    p.onClose()
  }
  const action = (icon: IconName, label: string, onClick: () => void, extra = '') => (
    <button type="button" className={`hl-pop-btn${extra}`} title={label} aria-label={label} onClick={onClick}>
      <Icon name={icon} size={20} />
    </button>
  )

  return (
    <div
      className="ctx-backdrop"
      onPointerDown={(e) => e.target === e.currentTarget && p.onClose()}
      onContextMenu={(e) => {
        e.preventDefault()
        if (e.target === e.currentTarget) p.onClose()
      }}
      onWheel={p.onClose}
    >
      <div
        ref={box}
        className="hl-pop"
        role="toolbar"
        aria-label={p.existing ? 'Highlight' : 'New highlight'}
        tabIndex={-1}
        style={place ?? { left: 0, top: 0, visibility: 'hidden' }}
        onKeyDown={(e) => {
          // Reader shortcuts (J/K, arrows…) don't act on the page behind it
          e.stopPropagation()
          if (e.key === 'Escape') p.onClose()
        }}
      >
        <div className="hl-pop-row">
          {HIGHLIGHT_COLORS.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`hl-swatch${p.existing?.color === c.id ? ' on' : ''}`}
              style={{ background: c.swatch }}
              title={c.label}
              aria-label={c.label}
              aria-pressed={p.existing ? p.existing.color === c.id : undefined}
              onClick={() => void save(c.id)}
            />
          ))}
          <span className="hl-pop-sep" />
          {action('note', 'Add a note', () => setNoteOpen((o) => !o), noteOpen ? ' on' : '')}
          {!p.existing && p.onSketch ? action('draw', 'Sketch', p.onSketch) : null}
          {action('share', 'Share image', async () => {
            await p.onShare(color, note)
            p.onClose()
          })}
          {action('link', 'Copy text + link', async () => {
            await p.onCopyText(note)
            p.onClose()
          })}
          {p.existing
            ? action(
                'delete',
                'Delete',
                () => {
                  p.onClose()
                  void p.onDelete()
                },
                ' danger',
              )
            : null}
        </div>
        {noteOpen ? (
          <div className="hl-pop-note">
            <input
              ref={field}
              className="hl-note-input"
              placeholder="Add a note…"
              aria-label="Note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void save(color)}
            />
            <button type="button" className="mf-btn primary" disabled={note.trim() === (p.existing?.note ?? '')} onClick={() => void save(color)}>
              Save note
            </button>
          </div>
        ) : null}
      </div>
    </div>
  )
}
