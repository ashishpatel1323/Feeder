import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Icon, IconButton, type IconName } from './Icon'

export type MoreMenuEntry =
  | {
      icon?: IconName
      label: string
      onClick: () => void
      /** Keyboard shortcut, shown at the end of the line */
      kbd?: string
      /** On/off entries show a check mark while on */
      checked?: boolean
      /** One choice of several (View menu): a check mark on the chosen one, announced as a radio */
      radio?: boolean
      danger?: boolean
      disabled?: boolean
      hidden?: boolean
    }
  | 'separator'
  /** A section title inside the menu (View menu: Layout, Sort, Group) */
  | { heading: string }

const isHeading = (e: MoreMenuEntry): e is { heading: string } => typeof e === 'object' && 'heading' in e

/** Drops separators that would sit at an edge or next to another once hidden entries are gone. */
function tidyEntries(entries: MoreMenuEntry[]): MoreMenuEntry[] {
  const shown = entries.filter((e) => e === 'separator' || isHeading(e) || !e.hidden)
  return shown.filter((e, i) => e !== 'separator' || (i > 0 && i < shown.length - 1 && shown[i - 1] !== 'separator'))
}

/**
 * The open menu, at a fixed place: below a button (MoreMenu) or at the pointer (right-click).
 * Up/Down/Home/End move between entries, Esc or a click outside closes it.
 */
export function MenuList(p: {
  label: string
  entries: MoreMenuEntry[]
  /** Below a button, aligned to its right edge */
  anchor?: { top: number; right: number }
  /** At the pointer (right-click); moved back inside the window near its edges */
  at?: { x: number; y: number }
  onClose: () => void
  className?: string
}) {
  const menu = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState<{ left: number; top: number } | null>(null)
  useLayoutEffect(() => {
    const el = menu.current
    if (el && p.at) {
      const r = el.getBoundingClientRect()
      setFit({ left: Math.max(8, Math.min(p.at.x, window.innerWidth - r.width - 8)), top: Math.max(8, Math.min(p.at.y, window.innerHeight - r.height - 8)) })
    }
    // The chosen entry of a choice menu, else the first one
    const first = el?.querySelector<HTMLButtonElement>('button[aria-checked="true"]:not(:disabled)') ?? el?.querySelector<HTMLButtonElement>('button:not(:disabled)')
    first?.focus()
  }, [p.at?.x, p.at?.y]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        e.preventDefault()
        p.onClose()
        return
      }
      if (e.key === 'Tab') {
        p.onClose()
        return
      }
      const buttons = [...(menu.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])]
      if (!buttons.length) return
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
      const go = (i: number) => {
        e.preventDefault()
        e.stopPropagation()
        buttons[(i + buttons.length) % buttons.length].focus()
      }
      if (e.key === 'ArrowDown') go(at + 1)
      else if (e.key === 'ArrowUp') go(at < 0 ? buttons.length - 1 : at - 1)
      else if (e.key === 'Home') go(0)
      else if (e.key === 'End') go(buttons.length - 1)
      // Keep list shortcuts (J/K, 1-5…) from acting on the page behind the menu
      else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) e.stopPropagation()
    }
    const close = () => p.onClose()
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('resize', close)
    }
  }, [p.onClose]) // eslint-disable-line react-hooks/exhaustive-deps

  const style = p.anchor
    ? { top: p.anchor.top, right: p.anchor.right, maxHeight: `calc(100vh - ${p.anchor.top + 8}px)` }
    : fit
      ? { left: fit.left, top: fit.top, maxHeight: 'calc(100vh - 16px)' }
      : // Measured first, then moved inside the window
        { left: p.at?.x ?? 0, top: p.at?.y ?? 0, visibility: 'hidden' as const }

  return (
    <div
      className="ctx-backdrop"
      onPointerDown={(e) => e.target === e.currentTarget && p.onClose()}
      onContextMenu={(e) => {
        e.preventDefault()
        p.onClose()
      }}
      onWheel={p.onClose}
    >
      <div ref={menu} className={`ctx-menu more-menu-list${p.className ? ` ${p.className}` : ''}`} role="menu" aria-label={p.label} style={style}>
        {tidyEntries(p.entries).map((e, i) =>
          e === 'separator' ? (
            <div key={`sep${i}`} className="ctx-sep" role="separator" />
          ) : isHeading(e) ? (
            <div key={`h:${e.heading}`} className="ctx-heading" role="presentation">
              {e.heading}
            </div>
          ) : (
            <button
              key={`${i}:${e.label}`}
              type="button"
              role={e.radio ? 'menuitemradio' : e.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
              aria-checked={e.radio ? !!e.checked : e.checked}
              className={`ctx-item${e.danger ? ' danger' : ''}${e.radio && e.checked ? ' chosen' : ''}`}
              disabled={e.disabled}
              onClick={() => {
                p.onClose()
                e.onClick()
              }}
            >
              {e.icon ? <Icon name={e.icon} size={20} /> : <span className="ctx-noicon" aria-hidden="true" />}
              <span className="ctx-label">{e.label}</span>
              {e.checked ? <Icon name="check" size={18} /> : null}
              {e.kbd ? <kbd className="ctx-kbd">{e.kbd}</kbd> : null}
            </button>
          ),
        )}
      </div>
    </div>
  )
}

/**
 * A ⋮ button with a Material 3 style menu: the home for an item's less used actions, so a bar
 * keeps only its everyday ones. Opens below the button, aligned to its right edge.
 */
export function MoreMenu({
  label = 'More',
  entries,
  pill,
  icon = 'moreVert',
  title,
  trigger,
}: {
  label?: string
  entries: MoreMenuEntry[]
  /** A tonal pill with this text and ▾ instead of ⋮ */
  pill?: ReactNode
  /** The icon of the plain button (⋮ by default; ⋯ on list rows, ▾ on split buttons) */
  icon?: IconName
  title?: string
  /** Class of a pill trigger, instead of the default menu-pill */
  trigger?: string
}) {
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null)
  const wrap = useRef<HTMLSpanElement>(null)

  const open = () => {
    const r = wrap.current?.getBoundingClientRect()
    if (r) setPos({ top: r.bottom + 4, right: Math.max(8, window.innerWidth - r.right) })
  }
  const close = () => {
    setPos(null)
    wrap.current?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true })
  }

  return (
    <span ref={wrap} className="more-menu">
      {pill ? (
        <button
          type="button"
          className={`${trigger ?? 'menu-pill'}${pos ? ' active' : ''}`}
          aria-haspopup="menu"
          aria-expanded={!!pos}
          aria-label={label}
          title={title}
          onClick={() => (pos ? setPos(null) : open())}
        >
          {pill}
          <Icon name="dropDown" size={18} />
        </button>
      ) : (
        <IconButton icon={icon} label={label} title={title ?? `${label} actions`} onClick={() => (pos ? setPos(null) : open())} active={!!pos} />
      )}
      {pos ? <MenuList label={label} entries={entries} anchor={pos} onClose={close} /> : null}
    </span>
  )
}
