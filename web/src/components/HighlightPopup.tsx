import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Highlight, HighlightColor } from '../lib/db'
import { HIGHLIGHT_COLORS } from '../lib/highlights'
import { besidePlace, popupPlace, type HighlightPlace } from '../lib/rightClick'
import { rangeBox } from '../lib/selectionBox'
import { Icon, type IconName } from './Icon'

const LAST_COLOR = 'feeder.hlLastColor'
function lastHighlightColor(): HighlightColor {
  const c = localStorage.getItem(LAST_COLOR)
  return HIGHLIGHT_COLORS.some((x) => x.id === c) ? (c as HighlightColor) : 'yellow'
}
function rememberHighlightColor(c: HighlightColor) {
  localStorage.setItem(LAST_COLOR, c)
}

/**
 * The highlight toolbar, for selected text or a saved highlight: a color highlights at once, then
 * a Comment button, and sketch, share, copy and delete in ⋯. It opens at the pointer (right-click, or a tap on a saved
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
  /** Open with the comment box showing (a tap on a comment card). */
  startCommenting?: boolean
}) {
  // A comment on a new selection uses the colour picked last
  const [color, setColor] = useState<HighlightColor>(p.existing?.color ?? lastHighlightColor())
  const [note, setNote] = useState(p.existing?.note ?? '')
  const [noteOpen, setNoteOpen] = useState(!!p.existing?.note || !!p.startCommenting)
  const [moreOpen, setMoreOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null)

  const beside = 'beside' in p.place ? p.place.beside : null
  const x = 'x' in p.place ? p.place.x : 0
  const y = 'y' in p.place ? p.place.y : 0
  // While text is selected the page stays usable, so the selection can still be changed
  const live = !!beside && !p.existing && !noteOpen
  const closeRef = useRef(p.onClose)
  closeRef.current = p.onClose
  // A click outside, a scroll or Esc never throws a typed comment away: it's saved. Only Cancel
  // discards it.
  const unsaved = noteOpen && (p.existing ? note.trim() !== (p.existing.note ?? '') : !!note.trim())
  const dismiss = () => (unsaved ? void save(color) : p.onClose())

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
  }, [beside, x, y, noteOpen, live, moreOpen])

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

  const saving = useRef(false)
  const save = async (c: HighlightColor) => {
    // Once only: a scroll sends many wheel events
    if (saving.current) return
    saving.current = true
    rememberHighlightColor(c)
    try {
      await p.onSave(c, note)
    } catch (e) {
      saving.current = false
      throw e
    }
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
        if (e.key === 'Escape') dismiss()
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
        <button type="button" className={`hl-pop-comment${noteOpen ? ' on' : ''}`} aria-expanded={noteOpen} onClick={() => setNoteOpen((o) => !o)}>
          <Icon name="comment" size={18} />
          Comment
        </button>
        {action('moreHoriz', 'More', () => setMoreOpen((o) => !o), moreOpen ? ' on' : '')}
      </div>
      {moreOpen ? (
        <div className="hl-pop-more" role="menu">
          {!p.existing && p.onSketch ? (
            <button type="button" role="menuitem" onClick={p.onSketch}>
              <Icon name="draw" size={18} /> Sketch
            </button>
          ) : null}
          <button
            type="button"
            role="menuitem"
            onClick={async () => {
              await p.onShare(color, note)
              p.onClose()
            }}
          >
            <Icon name="share" size={18} /> Share image
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={async () => {
              await p.onCopyText(note)
              p.onClose()
            }}
          >
            <Icon name="link" size={18} /> Copy text + link
          </button>
          {p.existing ? (
            <button
              type="button"
              role="menuitem"
              className="danger"
              onClick={() => {
                p.onClose()
                void p.onDelete()
              }}
            >
              <Icon name="delete" size={18} /> Delete
            </button>
          ) : null}
        </div>
      ) : null}
      {noteOpen ? (
        <div className="hl-pop-note as-comment">
          <textarea
            ref={field}
            className="hl-note-input"
            placeholder="Add a comment…"
            aria-label="Comment"
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && void save(color)}
          />
          <div className="hl-pop-note-actions">
            {!p.existing ? (
              <span className="hl-pop-note-colors" role="radiogroup" aria-label="Colour">
                {HIGHLIGHT_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    role="radio"
                    aria-checked={color === c.id}
                    className={`hl-swatch small${color === c.id ? ' on' : ''}`}
                    style={{ background: c.swatch }}
                    title={c.label}
                    aria-label={c.label}
                    onClick={() => setColor(c.id)}
                  />
                ))}
              </span>
            ) : null}
            <span className="spacer" />
            <button type="button" className="mf-btn" onClick={() => (p.existing ? setNoteOpen(false) : p.onClose())}>
              Cancel
            </button>
            <button type="button" className="mf-btn primary" disabled={!p.existing ? !note.trim() : note.trim() === (p.existing.note ?? '')} onClick={() => void save(color)}>
              {p.existing?.note ? 'Save' : 'Comment'}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
  return live ? (
    toolbar
  ) : (
    <div
      className="ctx-backdrop"
      onPointerDown={(e) => e.target === e.currentTarget && dismiss()}
      onContextMenu={(e) => {
        e.preventDefault()
        if (e.target === e.currentTarget) dismiss()
      }}
      onWheel={dismiss}
    >
      {toolbar}
    </div>
  )
}
