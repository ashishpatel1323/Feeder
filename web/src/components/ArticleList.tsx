import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { db, type Feed, type Item } from '../lib/db'
import type { Group } from '../lib/listquery'
import { updateSettings, type Grouping, type Settings, type ShowFilter, type Sorting } from '../lib/settings'
import { dismissOfflineJob, downloadForOffline, notYetDownloaded, stopOfflineDownload, useNetwork, useOfflineJob } from '../lib/offline'
import { Modal } from './Dialogs'
import { Icon, IconButton } from './Icon'
import { PanelShowButton } from './PanelShowButton'
import { MoreMenu, type MoreMenuEntry } from './MoreMenu'
import type { Toast } from '../lib/toast'
import { effectiveLayout, layoutForKey, LAYOUTS, OLDER_THAN, cutoffDaysAgo, type ListLayout } from '../lib/listLayout'
import type { IconName } from './Icon'
import { isShared } from '../lib/share'
import { articleVideoId } from '../lib/youtube'
import { useManualMembership } from './AddToPlaylist'
import { ItemRow, usePlaylistContext } from './ItemRow'

interface Props {
  title: string
  groups: Group[]
  /** Unread and saved counts for the Show tabs. */
  counts: { unread: number; saved: number; downloaded: number }
  feeds: Map<string, Feed>
  settings: Settings
  selectedId: string | null
  onOpen: (item: Item) => void
  onMenu?: () => void
  /** Wide screens with the docked Feeds panel hidden: shows it again. */
  onShowPanel?: () => void
  onMarkAllRead: () => void
  onDeleteRead: () => void
  /** From the right-click menu and the selection bar: one article or all selected ones. */
  onSetRead: (items: Item[], read: boolean) => void
  onDelete: (items: Item[]) => void
  /** Opens Catch up on the unread articles of this list. */
  onCatchUp: () => void
  /** Opens the feed's own page (stats and settings). */
  onOpenFeed: (url: string) => void
  /** On Saved: the always-visible "Paste a link" box. Resolves true when the link was added. */
  onAddLink?: (text: string) => Promise<boolean>
  /** Opens global search; a button only on narrow screens (wide ones have the sidebar's search bar). */
  onSearch?: () => void
  /** Latest | By feed, when this is the Latest view of the Feeds tab */
  feedsSwitch?: ReactNode
  /** Marks the list's unread items published before `cutoff` (epoch ms) as read, synced. */
  onMarkOlderThan: (cutoff: number) => void
  /** Articles: open and read aloud. */
  onListen?: (item: Item) => void
  /** ↻ in the header: refresh all feeds (the same as the rail's ↻). */
  onRefresh?: () => void
  /** Set while a refresh runs: "sync" or "3/40". */
  refreshing?: string | null
  toast?: Toast
}

/** The window's width, kept current (Column falls back to List when it is too narrow). */
export function useWindowWidth(): number {
  const [w, setW] = useState(() => (typeof window === 'undefined' ? 1440 : window.innerWidth))
  useEffect(() => {
    const on = () => setW(window.innerWidth)
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return w
}

export const LAYOUT_ICONS: Record<ListLayout, IconName> = { list: 'viewList', expanded: 'viewDay', column: 'viewColumn', card: 'gridView', magazine: 'viewMagazine' }

type SavedKind = 'all' | 'links' | 'videos'

/** Article rows drawn at first, and added each time the list is scrolled near its end. */
const ROW_PAGE = 120
/** "Download these for offline" asks first above this many articles. */
const DOWNLOAD_ASK_ABOVE = 100

/** Saved only: paste any web page or YouTube link to keep it here. */
function AddLinkBar(p: { onAdd: (text: string) => Promise<boolean>; kind: SavedKind; onKind: (k: SavedKind) => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    if (!text.trim() || busy) return
    setBusy(true)
    try {
      if (await p.onAdd(text)) setText('')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="add-link">
      <form
        className="add-link-row"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <label className="add-link-input">
          <Icon name="link" size={18} />
          <input
            type="url"
            inputMode="url"
            placeholder="Paste a link to an article or YouTube video"
            aria-label="Link to save"
            value={text}
            disabled={busy}
            onChange={(e) => setText(e.target.value)}
            onPaste={(e) => {
              // Pasting into the box adds it straight away
              const t = e.clipboardData.getData('text')
              if (t && !text) {
                e.preventDefault()
                setText(t)
                setBusy(true)
                p.onAdd(t)
                  .then((ok) => ok && setText(''))
                  .finally(() => setBusy(false))
              }
            }}
          />
        </label>
        <button type="submit" className="add-link-btn" disabled={busy || !text.trim()}>
          <Icon name="add" size={18} />
          {busy ? 'Adding…' : 'Add'}
        </button>
      </form>
      <div className="add-link-hint">
        Or paste a link anywhere in Feeder (<kbd>⌘V</kbd>), or share it to Feeder on your phone.
      </div>
      <div className="add-link-kinds" role="radiogroup" aria-label="Kind">
        {(
          [
            ['all', 'Everything'],
            ['links', 'Shared links'],
            ['videos', 'Videos'],
          ] as [SavedKind, string][]
        ).map(([k, l]) => (
          <button key={k} role="radio" aria-checked={p.kind === k} className={`chip${p.kind === k ? ' on' : ''}`} onClick={() => p.onKind(k)}>
            {p.kind === k ? <Icon name="check" size={16} /> : null}
            {l}
          </button>
        ))}
      </div>
    </div>
  )
}

const SORTINGS: [Sorting, string][] = [
  ['newest', 'Newest'],
  ['oldest', 'Oldest'],
  ['shortest', 'Shortest'],
  ['longest', 'Longest'],
]
const SORT_LONG: Record<Sorting, string> = { newest: 'Newest first', oldest: 'Oldest first', shortest: 'Shortest first', longest: 'Longest first' }
const GROUPINGS: [Grouping, string][] = [
  ['none', 'None'],
  ['date', 'Date'],
  ['feed', 'Feed'],
  ['tag', 'Tag'],
  ['site', 'Site'],
  ['length', 'Length'],
]
const GROUP_LONG: Record<Grouping, string> = { none: 'None', date: 'By date', feed: 'By feed', tag: 'By folder', site: 'By site', length: 'By length' }
const LAYOUT_CHOICES: [ListLayout, string][] = LAYOUTS.map((l) => [l.layout, l.label])

/** The View chip's menu: Layout (keys 1-5), Sort and Group, each one choice. */
function viewEntries(s: Settings): MoreMenuEntry[] {
  return [
    { heading: 'Layout' },
    ...LAYOUTS.map((l) => ({ icon: LAYOUT_ICONS[l.layout], label: l.label, kbd: l.key, radio: true, checked: s.layout === l.layout, onClick: () => void updateSettings({ layout: l.layout }) })),
    'separator' as const,
    { heading: 'Sort' },
    ...SORTINGS.map(([v]) => ({ label: SORT_LONG[v], radio: true, checked: s.sorting === v, onClick: () => void updateSettings({ sorting: v }) })),
    'separator' as const,
    { heading: 'Group' },
    ...GROUPINGS.map(([v]) => ({ label: GROUP_LONG[v], radio: true, checked: s.grouping === v, onClick: () => void updateSettings({ grouping: v }) })),
  ]
}
const labelOf = <T extends string>(list: [T, string][], v: T) => list.find(([k]) => k === v)?.[1] ?? v

function ChoiceChips<T extends string>(p: { label: string; options: [T, string][]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="sheet-section">
      <h3 className="sheet-label">{p.label}</h3>
      <div className="sheet-chips" role="radiogroup" aria-label={p.label}>
        {p.options.map(([v, l]) => (
          <button key={v} role="radio" aria-checked={p.value === v} className={`chip${p.value === v ? ' on' : ''}`} onClick={() => p.onChange(v)}>
            {p.value === v ? <Icon name="check" size={16} /> : null}
            {l}
          </button>
        ))}
      </div>
    </div>
  )
}

function SortGroupSheet({ s, onClose }: { s: Settings; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label="View: layout, sort and group" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" aria-hidden="true" />
        <ChoiceChips label="Layout" options={LAYOUT_CHOICES} value={s.layout} onChange={(v) => updateSettings({ layout: v })} />
        <ChoiceChips label="Sort" options={SORTINGS} value={s.sorting} onChange={(v) => updateSettings({ sorting: v })} />
        <ChoiceChips label="Group by" options={GROUPINGS} value={s.grouping} onChange={(v) => updateSettings({ grouping: v })} />
      </div>
    </div>
  )
}

/** Right-click menu on an article, or on all selected articles: Mark read or unread, and Delete. */
function RowMenu(p: { items: Item[]; x: number; y: number; onClose: () => void; onSetRead: (read: boolean) => void; onDelete: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: p.x, top: p.y })
  useEffect(() => {
    // Keep the menu on screen near the window's edges
    const el = ref.current
    if (el) {
      const r = el.getBoundingClientRect()
      setPos({ left: Math.max(8, Math.min(p.x, window.innerWidth - r.width - 8)), top: Math.max(8, Math.min(p.y, window.innerHeight - r.height - 8)) })
      el.querySelector<HTMLButtonElement>('button')?.focus()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        p.onClose()
      }
    }
    const close = () => p.onClose()
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('resize', close)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('blur', close)
    }
  }, [p.x, p.y]) // eslint-disable-line react-hooks/exhaustive-deps
  const act = (f: () => void) => () => {
    p.onClose()
    f()
  }
  const n = p.items.length
  const some = n > 1 ? ` ${n}` : ''
  const anyUnread = p.items.some((i) => !i.read)
  const anyRead = p.items.some((i) => i.read)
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
      <div ref={ref} className="ctx-menu" role="menu" aria-label={n > 1 ? `${n} articles` : p.items[0]?.title || 'Article'} style={pos}>
        {n > 1 ? <div className="ctx-heading">{n} articles selected</div> : null}
        {anyUnread ? (
          <button role="menuitem" className="ctx-item" onClick={act(() => p.onSetRead(true))}>
            <Icon name="read" size={20} />
            {`Mark${some} as read`}
          </button>
        ) : null}
        {anyRead ? (
          <button role="menuitem" className="ctx-item" onClick={act(() => p.onSetRead(false))}>
            <Icon name="unread" size={20} />
            {`Mark${some} unread`}
          </button>
        ) : null}
        <button role="menuitem" className="ctx-item danger" onClick={act(p.onDelete)}>
          <Icon name="delete" size={20} />
          {`Delete${some}`}
        </button>
      </div>
    </div>
  )
}

export function ArticleList(p: Props) {
  const [menu, setMenu] = useState<{ items: Item[]; x: number; y: number } | null>(null)
  // Multi-select: Ctrl/Cmd-click adds or removes one article, Shift-click selects a range
  const [picked, setPicked] = useState<Set<string>>(() => new Set())
  const anchor = useRef<string | null>(null)
  const longPress = useRef<number | null>(null)
  const longPressed = useRef(false)
  const s = p.settings
  const network = useNetwork()
  const inPlaylists = useManualMembership()
  const grouped = s.grouping !== 'none'
  const winWidth = useWindowWidth()
  const layout = effectiveLayout(s.layout, winWidth)
  // Phones have no room for the split button: Mark all as read moves into ⋮
  const phone = winWidth <= 720
  // 1-5 switch the layout, when not typing and no dialog or menu is open
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('[aria-modal="true"], .ctx-backdrop')) return
      const l = layoutForKey(e)
      if (!l) return
      e.preventDefault()
      void updateSettings({ layout: l })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const [sheet, setSheet] = useState(false)
  // Download these for offline: the whole list as shown (feed or folder + Show filter + Today)
  const offlineJob = useOfflineJob()
  const [askDownload, setAskDownload] = useState<Item[] | null>(null)
  const [withImages, setWithImages] = useState(true)
  const SHOW_NAMES: Record<string, string> = { unread: 'Unread', all: 'All articles', saved: 'Saved', downloaded: 'Downloaded' }
  const downloadScope = `${p.title} · ${SHOW_NAMES[s.show] ?? s.show}${s.today ? ' · Today' : ''}`
  const startDownload = (items: Item[], images: boolean) => {
    setAskDownload(null)
    void downloadForOffline({ limit: 0, images, items, scope: downloadScope })
  }
  const downloadThese = () => {
    const todo = notYetDownloaded(groups.flatMap((g) => g.items))
    if (!todo.length) {
      p.toast?.('Everything in this list is already downloaded')
      return
    }
    // Big lists ask first (and offer to skip images); small ones start right away
    if (todo.length > DOWNLOAD_ASK_ABOVE) setAskDownload(todo)
    else startDownload(todo, true)
  }
  const [savedKind, setSavedKind] = useState<SavedKind>('all')
  const kindFilter = p.onAddLink && savedKind !== 'all' ? (i: Item) => (savedKind === 'links' ? isShared(i) : !!articleVideoId(i)) : null
  const groups = kindFilter ? p.groups.map((g) => ({ ...g, items: g.items.filter(kindFilter) })).filter((g) => g.items.length) : p.groups
  const total = groups.reduce((n, g) => n + g.items.length, 0)
  // Feed kinds, play positions and lengths for each row's type and length
  const ctx = usePlaylistContext(p.feeds, 1)
  const countOf = (v: ShowFilter) => (v === 'unread' ? p.counts.unread : v === 'saved' ? p.counts.saved : v === 'downloaded' ? p.counts.downloaded : 0)

  const toggleGroup = (key: string) => {
    const id = `${s.grouping}:${key}`
    updateSettings({
      collapsedGroups: s.collapsedGroups.includes(id) ? s.collapsedGroups.filter((x) => x !== id) : [...s.collapsedGroups, id],
    })
  }
  const collapseAll = () => {
    const ids = groups.map((g) => `${s.grouping}:${g.key}`)
    const allClosed = ids.every((id) => s.collapsedGroups.includes(id))
    updateSettings({
      collapsedGroups: allClosed
        ? s.collapsedGroups.filter((x) => !ids.includes(x))
        : [...new Set([...s.collapsedGroups, ...ids])],
    })
  }
  // Articles in list order, for Shift-click ranges, Select all, and dropping ones that left the list
  const shown = groups.flatMap((g) => (grouped && s.collapsedGroups.includes(`${s.grouping}:${g.key}`) ? [] : g.items))
  const selected = shown.filter((i) => picked.has(i.id))

  // Rows are drawn a page at a time as the list scrolls: drawing thousands at once froze the
  // Feeds tab's Latest view for over a second. A new list starts again from the first page.
  const [limit, setLimit] = useState(ROW_PAGE)
  useEffect(() => setLimit(ROW_PAGE), [p.title, s.show, s.grouping, s.sorting, savedKind])
  // The open article is always drawn (keyboard next/previous, coming back from the reader)
  const openAt = p.selectedId ? shown.findIndex((i) => i.id === p.selectedId) : -1
  const drawn = Math.max(limit, openAt + 1 + ROW_PAGE / 2)
  const more = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const el = more.current
    if (!el || drawn >= shown.length) return
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setLimit((n) => Math.max(n, drawn) + ROW_PAGE), { root: el.closest('.list-scroll'), rootMargin: '1200px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [drawn, shown.length])
  useEffect(() => {
    if (picked.size && selected.length !== picked.size) setPicked(new Set(selected.map((i) => i.id)))
  }, [selected.length, picked.size]) // eslint-disable-line react-hooks/exhaustive-deps
  const clearSelection = () => {
    setPicked(new Set())
    anchor.current = null
  }
  useEffect(() => {
    if (!picked.size) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !menu) {
        e.stopPropagation()
        clearSelection()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [picked.size, menu])

  const clickRow = (e: MouseEvent, item: Item) => {
    if (e.shiftKey && anchor.current) {
      e.preventDefault()
      const a = shown.findIndex((i) => i.id === anchor.current)
      const b = shown.findIndex((i) => i.id === item.id)
      if (a >= 0 && b >= 0) {
        const [from, to] = a < b ? [a, b] : [b, a]
        setPicked(new Set([...picked, ...shown.slice(from, to + 1).map((i) => i.id)]))
        return
      }
    }
    if (e.metaKey || e.ctrlKey || e.shiftKey) {
      e.preventDefault()
      const openId = p.selectedId && p.selectedId !== item.id && shown.some((i) => i.id === p.selectedId) ? p.selectedId : null
      anchor.current = item.id
      setPicked((prev) => {
        const next = new Set(prev)
        if (next.has(item.id)) next.delete(item.id)
        else next.add(item.id)
        // Start with the open article, so Ctrl-clicking a second one selects both
        if (!prev.size && openId) next.add(openId)
        return next
      })
      return
    }
    if (picked.size) clearSelection()
    p.onOpen(item)
  }
  const setRead = (items: Item[], read: boolean) => {
    p.onSetRead(items, read)
  }
  const remove = (items: Item[]) => {
    clearSelection()
    p.onDelete(items)
  }

  const markGroupRead = async (g: Group) => {
    const ids = g.items.filter((i) => !i.read).map((i) => i.id)
    await db.items.bulkUpdate(ids.map((key) => ({ key, changes: { read: 1, readTime: Date.now(), readSynced: 0 } })))
  }

  let budgetUsed = 0
  return (
    <section className="list-pane" aria-label="Articles">
      <header className="pane-bar">
        <span className="only-narrow">
          {p.onMenu ? <IconButton icon="menu" label="Feeds and folders" onClick={p.onMenu} /> : null}
        </span>
        <PanelShowButton onShow={p.onShowPanel} />
        <h1 className="pane-title" title={p.title}>
          {p.title}
        </h1>
        {p.feedsSwitch}
        {network ? null : (
          <span className="offline-badge" title="No connection: downloaded articles still open, and changes sync later">
            No connection
          </span>
        )}
        {p.onSearch ? (
          <span className="only-narrow">
            <IconButton icon="search" label="Search everything" onClick={p.onSearch} />
          </span>
        ) : null}
        {p.onRefresh ? (
          <IconButton
            icon="refresh"
            className={p.refreshing ? 'is-refreshing' : undefined}
            label={p.refreshing ? (p.refreshing === 'sync' ? 'Syncing…' : `Refreshing ${p.refreshing}`) : 'Refresh all feeds'}
            disabled={!!p.refreshing}
            onClick={p.onRefresh}
          />
        ) : null}
        <IconButton icon="catchUp" label="Catch up on unread (F)" text="Catch up" kbd="F" className="catchup-open" onClick={p.onCatchUp} />
        {/* Mark all as read, and ▾ for "older than" (by publication date) */}
        <span className="split-btn not-phone">
          <button type="button" className="split-main" onClick={p.onMarkAllRead} title="Mark all as read" aria-label="Mark all as read">
            <Icon name="doneAll" size={18} />
            <span className="split-text">Mark all as read</span>
          </button>
          <MoreMenu
            label="Mark as read"
            icon="dropDown"
            title="Mark older articles as read"
            entries={[{ heading: 'Mark as read' }, ...OLDER_THAN.map((o) => ({ label: o.label, onClick: () => p.onMarkOlderThan(cutoffDaysAgo(o.days)) }))]}
          />
        </span>
        <MoreMenu
          entries={[
            ...(phone
              ? [
                  { icon: 'doneAll' as const, label: 'Mark all as read', onClick: p.onMarkAllRead },
                  ...OLDER_THAN.map((o) => ({ label: `Mark read: ${o.label.toLowerCase()}`, onClick: () => p.onMarkOlderThan(cutoffDaysAgo(o.days)) })),
                  'separator' as const,
                ]
              : []),
            { icon: 'download', label: 'Show downloaded only', checked: s.show === 'downloaded', onClick: () => updateSettings({ show: s.show === 'downloaded' ? 'unread' : 'downloaded' }) },
            {
              icon: 'download',
              label: s.offlineMode || !network ? 'Download these for offline · go online first' : `Download these for offline (${notYetDownloaded(groups.flatMap((g) => g.items)).length})`,
              onClick: downloadThese,
              disabled: s.offlineMode || !network || offlineJob.running || !total,
            },
            'separator',
            { icon: 'download', label: s.offlineMode ? 'Go online' : 'Go offline', checked: s.offlineMode, onClick: () => updateSettings({ offlineMode: !s.offlineMode }), hidden: !network },
            'separator',
            { icon: 'delete', label: 'Delete read articles', onClick: p.onDeleteRead, danger: true },
          ]}
        />
      </header>
      {selected.length ? (
        <div className="select-bar" role="toolbar" aria-label="Selected articles">
          <IconButton icon="close" label="Clear selection (Esc)" onClick={clearSelection} />
          <span className="select-count">{selected.length} selected</span>
          {selected.length < shown.length ? (
            <button className="select-all" onClick={() => setPicked(new Set(shown.map((i) => i.id)))}>
              Select all
            </button>
          ) : null}
          <span className="select-spacer" />
          {selected.some((i) => !i.read) ? <IconButton icon="read" label="Mark as read" onClick={() => setRead(selected, true)} /> : null}
          {selected.some((i) => i.read) ? <IconButton icon="unread" label="Mark unread" onClick={() => setRead(selected, false)} /> : null}
          <IconButton icon="delete" label="Delete" onClick={() => remove(selected)} />
        </div>
      ) : null}
      <div className="list-filters">
        <div className="filter-row">
          {/* Unread | All articles | Saved (Saved replaced its own tab); Downloaded is in ⋮ */}
          <span className="show-switch" role="radiogroup" aria-label="Show">
            <button type="button" role="radio" aria-checked={s.show === 'unread'} className={s.show === 'unread' ? 'on' : ''} onClick={() => updateSettings({ show: 'unread' })}>
              {p.counts.unread ? <b className="show-n">{p.counts.unread}</b> : null}
              Unread
            </button>
            <button type="button" role="radio" aria-checked={s.show === 'all'} className={s.show === 'all' ? 'on' : ''} onClick={() => updateSettings({ show: 'all' })}>
              All articles
            </button>
            <button type="button" role="radio" aria-checked={s.show === 'saved'} className={s.show === 'saved' ? 'on' : ''} onClick={() => updateSettings({ show: 'saved' })} title="Saved articles, shared links and videos (G then V)">
              <Icon name={s.show === 'saved' ? 'bookmarkFilled' : 'bookmark'} size={16} />
              Saved
              {s.show === 'saved' && countOf('saved') ? <b className="show-n">{countOf('saved')}</b> : null}
            </button>
          </span>
          {s.show === 'downloaded' ? (
            <button className="chip on" aria-pressed onClick={() => updateSettings({ show: 'unread' })} title="Show unread again">
              <Icon name="download" size={16} />
              {`Downloaded (${countOf('downloaded')})`}
              <Icon name="close" size={16} />
            </button>
          ) : null}
          <button className={`chip${s.today ? ' on' : ''}`} aria-pressed={s.today} onClick={() => updateSettings({ today: !s.today })}>
            {s.today ? <Icon name="check" size={16} /> : null}
            Today
          </button>
          <span className="mf-sp" />
          <button className="chip sort-button only-phone" aria-haspopup="dialog" aria-label="View: layout, sort and group" onClick={() => setSheet(true)}>
            <Icon name={LAYOUT_ICONS[layout]} size={16} />
            {labelOf(LAYOUT_CHOICES, s.layout)} · {labelOf(SORTINGS, s.sorting)}
          </button>
          <span className="view-chip-wrap not-phone">
            <MoreMenu
              label="View: layout, sort and group"
              trigger="chip view-chip"
              title="Layout (keys 1 to 5), sort and group"
              pill={
                <>
                  <Icon name={LAYOUT_ICONS[layout]} size={16} />
                  <span className="view-chip-k">View:</span> {labelOf(LAYOUT_CHOICES, s.layout)} · {labelOf(SORTINGS, s.sorting)}
                  {grouped ? ` · ${GROUP_LONG[s.grouping]}` : ''}
                </>
              }
              entries={viewEntries(s)}
            />
          </span>
        </div>
      </div>
      {offlineJob.scope && (offlineJob.running || offlineJob.message) ? (
        <div className="download-strip" role="status">
          <Icon name="download" size={18} />
          <div className="download-strip-text">
            {offlineJob.running ? (
              <>
                <b>Downloading for offline</b>
                <span>
                  {offlineJob.total ? `${offlineJob.done} of ${offlineJob.total}` : 'Finding articles…'} · {offlineJob.scope}
                </span>
                <span className="download-strip-bar" aria-hidden>
                  <i style={{ width: `${offlineJob.total ? Math.round((offlineJob.done / offlineJob.total) * 100) : 0}%` }} />
                </span>
              </>
            ) : (
              <>
                <b>{offlineJob.message}</b>
                <span>
                  {offlineJob.scope}
                  {offlineJob.failed ? ` · ${offlineJob.failed} page${offlineJob.failed === 1 ? '' : 's'} couldn’t load (feed text kept)` : ''}
                </span>
              </>
            )}
          </div>
          {offlineJob.running ? (
            <button type="button" className="download-strip-btn" onClick={stopOfflineDownload}>
              Stop
            </button>
          ) : (
            <>
              {offlineJob.done ? (
                <button type="button" className="download-strip-btn" onClick={() => { dismissOfflineJob(); void updateSettings({ show: 'downloaded' }) }}>
                  Show downloaded
                </button>
              ) : null}
              <IconButton icon="close" label="Close" onClick={dismissOfflineJob} />
            </>
          )}
        </div>
      ) : null}
      {askDownload ? (
        <Modal title={`Download ${askDownload.length} articles?`} onClose={() => setAskDownload(null)}>
          <p className="muted">
            Full text for every article in {downloadScope}. They stay downloaded until 7 days after you read them; saved ones stay.
          </p>
          <label className="download-ask-images">
            <input type="checkbox" checked={withImages} onChange={(e) => setWithImages(e.target.checked)} /> Include images
          </label>
          <div className="form-actions">
            <button type="button" onClick={() => setAskDownload(null)}>
              Cancel
            </button>
            <button type="button" className="primary" autoFocus onClick={() => startDownload(askDownload, withImages)}>
              Download
            </button>
          </div>
        </Modal>
      ) : null}
      {/* Saved: paste a link to save it, below the switch so the switch stays put */}
      {p.onAddLink ? <AddLinkBar onAdd={p.onAddLink} kind={savedKind} onKind={setSavedKind} /> : null}
      {sheet ? <SortGroupSheet s={s} onClose={() => setSheet(false)} /> : null}
      <div className={`list-scroll ls-${layout}`}>
        {total === 0 ? <p className="empty">Nothing here. Try another tab, turn off Today, or refresh.</p> : null}
        {groups.map((g) => {
          const collapsed = grouped && s.collapsedGroups.includes(`${s.grouping}:${g.key}`)
          // Rows still to draw before this group, within the page budget
          const room = drawn - budgetUsed
          if (room <= 0) return null
          const rows = collapsed ? [] : g.items.slice(0, room)
          budgetUsed += rows.length
          return (
            <div key={g.key} className="group">
              {grouped ? (
                <div
                  className="group-header"
                  role="button"
                  tabIndex={0}
                  aria-expanded={!collapsed}
                  title="Click to collapse, long-press to collapse all"
                  onPointerDown={() => {
                    longPressed.current = false
                    longPress.current = window.setTimeout(() => {
                      longPressed.current = true
                      collapseAll()
                    }, 550)
                  }}
                  onPointerUp={() => longPress.current && clearTimeout(longPress.current)}
                  onPointerLeave={() => longPress.current && clearTimeout(longPress.current)}
                  onClick={() => !longPressed.current && toggleGroup(g.key)}
                  onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && toggleGroup(g.key)}
                >
                  <Icon name={collapsed ? 'next' : 'expand'} size={18} />
                  <span className="group-label">{g.label}</span>
                  <span className="group-count">{g.unread ? `${g.unread} unread` : `${g.items.length}`}</span>
                  {g.unread ? (
                    <button
                      className="group-read"
                      title="Mark group as read"
                      aria-label={`Mark ${g.label} as read`}
                      onClick={(e) => {
                        e.stopPropagation()
                        markGroupRead(g)
                      }}
                      onPointerDown={(e) => e.stopPropagation()}
                    >
                      <Icon name="doneAll" size={18} />
                    </button>
                  ) : null}
                </div>
              ) : null}
              {collapsed ? null : (
                <div className={`group-items gi-${layout}`}>
                {rows.map((item) => (
                    <ItemRow
                      key={item.id}
                      item={item}
                      feed={p.feeds.get(item.feedUrl)}
                      ctx={ctx}
                      selected={item.id === p.selectedId && !picked.size}
                      picked={picked.has(item.id)}
                      rowProps={{ 'aria-selected': picked.size ? picked.has(item.id) : undefined } as React.HTMLAttributes<HTMLDivElement>}
                      onOpen={(e) => clickRow(e, item)}
                      onOpenFeed={(url) => !picked.size && p.onOpenFeed(url)}
                      onSetRead={(read) => setRead([item], read)}
                      onDelete={() => remove([item])}
                      inPlaylist={inPlaylists.has(item.id)}
                      snippetLines={s.snippetLines}
                      swipe={!picked.size}
                      layout={layout}
                      contextMenu
                      toast={p.toast}
                      onListen={p.onListen ? () => p.onListen!(item) : undefined}
                      onMarkOlderRead={() => p.onMarkOlderThan(item.sortTime)}
                      onContextMenu={(e) => {
                        // Right-click inside a multi-selection acts on all of it; elsewhere the row opens
                        // its own menu (the same entries as its ⋯) for that article only
                        if (picked.has(item.id) && picked.size > 1) {
                          e.preventDefault()
                          setMenu({ items: selected, x: e.clientX, y: e.clientY })
                        } else if (picked.size) clearSelection()
                      }}
                    />
                  ))}
                </div>
              )}
            </div>
          )
        })}
        {drawn < shown.length ? <div ref={more} className="list-more" aria-hidden="true" /> : null}
      </div>
      {menu ? (
        <RowMenu
          items={menu.items}
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          onSetRead={(read) => setRead(menu.items, read)}
          onDelete={() => remove(menu.items)}
        />
      ) : null}
    </section>
  )
}
