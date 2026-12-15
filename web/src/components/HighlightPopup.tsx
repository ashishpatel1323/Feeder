import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Highlight, HighlightColor } from '../lib/db'
import { HIGHLIGHT_COLORS } from '../lib/highlights'
import { besidePlace, popupPlace, type HighlightPlace } from '../lib/rightClick'
import { rangeBox } from '../lib/selectionBox'
import { Icon, type IconName } from './Icon'

/**
 * The highlight toolbar, for selected text or a saved highlight: a color highlights at once, then
 * note, sketch, share and copy as icons. It opens at the pointer (right-click, or a tap on a saved
 * highlight) or beside the text (selected by touch, pen or keyboard), never docked to the window.
 */
export function HighlightPopup(p: {
  place: HighlightPlace
  existing: Highlight | null
  onSave: (color: HighlightColor, note: string) => void | Promise<void>
  onShare: (color: HighlightColor, note: string) => void | Promise<void>
  onCopyText: (note: string) => void | Promise<void>
  onDelete: () => void | false | null | Promise<void>
  onClose: () => void
  /** Draw a margin sketch for the selected text instead (new selections only). */
  onSketch?: () => void
}) {
  const color: HighlightColor = p.existing?.color ?? 'yellow'
  const [note, setNote] = useState(p.existing?.note ?? '')
  const [noteOpen, setNoteOpen] = useState(!!p.existing?.note)
  const box = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null)

  const beside = 'beside' in p.place ? p.place.beside : null
  const x = 'x' in p.place ? p.place.x : 0
  const y = 'y' in p.place ? p.place.y : 0
  // While text is selected the page stays usable, so the selection can still be changed
  const live = !!beside && !p.existing && !noteOpen
  const closeRef = useRef(p.onClose)
  closeRef.current = p.onClose

  useLayoutEffect(() => {
    const put = () => {
      const el = box.current
      if (!el) return
      const size = { width: el.offsetWidth, height: el.offsetHeight }
      const win = { width: window.innerWidth, height: window.innerHeight }
      const at = beside ? rangeBox(beside) : null
      // Text scrolled out of view: hidden until it's back, unless a note is being written
      const next = !beside ? popupPlace({ x, y }, size, win) : at ? besidePlace(at, size, win) : null
      setPlace((was) => (!next && !live ? was : next?.left === was?.left && next?.top === was?.top ? was : next))
    }
    put()
    if (!beside) return
    // Pages scroll, turn and zoom in their own frames: follow the text itself
    const timer = window.setInterval(put, 120)
    return () => window.clearInterval(timer)
  }, [beside, x, y, noteOpen, live])

  // The selection is gone (a tap elsewhere), or Esc: close
  useEffect(() => {
    if (!live) return
    const doc = beside!.startContainer.ownerDocument!
    const onSel = () => doc.getSelection()?.isCollapsed !== false && closeRef.current()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeRef.current()
    doc.addEventListener('selectionchange', onSel)
    doc.addEventListener('keydown', onKey)
    window.addEventListener('keydown', onKey)
    return () => {
      doc.removeEventListener('selectionchange', onSel)
      doc.removeEventListener('keydown', onKey)
      window.removeEventListener('keydown', onKey)
    }
  }, [live, beside])

  // Shown (and focusable) once placed
  const placed = !!place
  useEffect(() => {
    if (placed && !live) (noteOpen ? field.current : box.current)?.focus()
  }, [placed, live, noteOpen])

  const save = async (c: HighlightColor) => {
    await p.onSave(c, note)
    p.onClose()
  }
  const action = (icon: IconName, label: string, onClick: () => void, extra = '') => (
    <button type="button" className={`hl-pop-btn${extra}`} title={label} aria-label={label} onClick={onClick}>
      <Icon name={icon} size={20} />
    </button>
  )

  const toolbar = (
    <div
      ref={box}
      className="hl-pop"
      role="toolbar"
      aria-label={p.existing ? 'Highlight' : 'New highlight'}
      tabIndex={-1}
      // Pressing a button keeps the text selected
      onMouseDown={(e) => live && e.preventDefault()}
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
  )
  return live ? (
    toolbar
  ) : (
    <div
      className="ctx-backdrop"
      onPointerDown={(e) => e.target === e.currentTarget && p.onClose()}
      onContextMenu={(e) => {
        e.preventDefault()
        if (e.target === e.currentTarget) p.onClose()
      }}
      onWheel={p.onClose}
    >
      {toolbar}
    </div>
  )
}
