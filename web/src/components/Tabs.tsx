import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Icon, IconButton, type IconName } from './Icon'

/**
 * The places, as on Android: Feeds (Latest, By feed or Discover), YouTube, Playlists, Library,
 * Books (Ebooks, Audiobooks and ZIM as subtabs) and History. Search is not a tab: ⌘K, /, and the
 * "Search everything" bars open it. Discover lives inside Feeds and the Books subtabs inside Books;
 * they are Tab values only for their G shortcuts.
 * Which tabs the bottom bar shows is picked in Customize tab bar (More sheet, or Settings): up to
 * four, then More, whose sheet holds the rest. The sidebar on wide screens always shows every tab
 * (sidebarTabs).
 */
export type Tab = 'home' | 'feeds' | 'discover' | 'youtube' | 'playlists' | 'library' | 'books' | BookTab | 'history' | 'search'
export type BarTab = Exclude<Tab, 'discover' | BookTab>
/** The subtabs of Books. */
export type BookTab = 'ebooks' | 'audiobooks' | 'zim' | 'player'

export const TABS: { tab: BarTab; label: string; icon: IconName; key: string; hint: string }[] = [
  { tab: 'home', label: 'Home', icon: 'home', key: 'o', hint: 'Jump back in, and your playlists as shelves' },
  { tab: 'feeds', label: 'Feeds', icon: 'dynamicFeed', key: 'f', hint: 'Latest, By feed and Discover' },
  { tab: 'youtube', label: 'YouTube', icon: 'subscriptions', key: 'y', hint: 'Your YouTube subscriptions' },
  { tab: 'playlists', label: 'Playlists', icon: 'queue', key: 'p', hint: 'Smart and hand-made playlists' },
  { tab: 'library', label: 'Library', icon: 'library', key: 'l', hint: 'Saved, Highlights and Downloads' },
  { tab: 'books', label: 'Books', icon: 'book', key: 'b', hint: 'Ebooks, audiobooks, offline websites and Player' },
  { tab: 'history', label: 'History', icon: 'history', key: 'h', hint: 'Everything you opened, on all your devices' },
  { tab: 'search', label: 'Search', icon: 'search', key: 's', hint: 'Search everything, or add a link' },
]

/** Shortcuts to places that are not tabs of their own. */
const EXTRA_KEYS: { tab: Tab; key: string }[] = [
  { tab: 'discover', key: 'd' },
  { tab: 'ebooks', key: 'e' },
  { tab: 'audiobooks', key: 'a' },
  { tab: 'zim', key: 'z' },
  { tab: 'player', key: 'm' },
]

/** Books' subtabs, in order; [hash] is each one's listing (reader URLs hang off it). */
export const BOOK_TABS: { tab: BookTab; label: string; icon: IconName; hash: string; search: string }[] = [
  { tab: 'ebooks', label: 'Ebooks', icon: 'menuBook', hash: '#/books', search: 'Search ebooks' },
  { tab: 'audiobooks', label: 'Audiobooks', icon: 'headphones', hash: '#/audiobooks', search: 'Search audiobooks' },
  { tab: 'zim', label: 'ZIM', icon: 'public', hash: '#/zim', search: 'Search ZIM' },
  { tab: 'player', label: 'Player', icon: 'movie', hash: '#/player', search: 'Search files' },
]

const BOOK_TAB_KEY = 'feeder.booksTab'

/** Books opens on the subtab used last in this browser (not synced). */
export function lastBookTab(): BookTab {
  try {
    const t = localStorage.getItem(BOOK_TAB_KEY)
    return BOOK_TABS.some((b) => b.tab === t) ? (t as BookTab) : 'ebooks'
  } catch {
    return 'ebooks'
  }
}

export function rememberBookTab(t: BookTab) {
  try {
    localStorage.setItem(BOOK_TAB_KEY, t)
  } catch {
    /* private mode */
  }
}

/** How many are on each shelf, as last seen, for the subtab labels (only one shelf is open at a time). */
const BOOK_COUNTS_KEY = 'feeder.booksCounts'
export function bookCounts(): Partial<Record<BookTab, number>> {
  try {
    return JSON.parse(localStorage.getItem(BOOK_COUNTS_KEY) ?? '{}') as Partial<Record<BookTab, number>>
  } catch {
    return {}
  }
}
export function rememberBookCount(t: BookTab, n: number) {
  const all = bookCounts()
  if (all[t] === n) return
  all[t] = n
  try {
    localStorage.setItem(BOOK_COUNTS_KEY, JSON.stringify(all))
  } catch {
    /* private mode */
  }
}

export const tabKeys = (t: Tab) => `G then ${([...TABS, ...EXTRA_KEYS].find((x) => x.tab === t)?.key ?? '').toUpperCase()}`

const FEEDS_VIEW_KEY = 'feeder.feedsView'

/** The Feeds tab opens on the view used last: By feed (the tiles, the default) or Latest. */
export function feedsViewIsLatest(): boolean {
  try {
    return localStorage.getItem(FEEDS_VIEW_KEY) === 'latest'
  } catch {
    return false
  }
}

export function rememberFeedsView(latest: boolean) {
  try {
    localStorage.setItem(FEEDS_VIEW_KEY, latest ? 'latest' : 'byFeed')
  } catch {
    /* private mode */
  }
}

// v2: the redesign starts everyone on Home, Feeds, Library, Search once
const BAR_KEY = 'feeder.barTabs.v2'
/** At most this many tabs in the bottom bar, not counting More (as Android's BottomBarTabs.MAX). */
export const MAX_BAR_TABS = 4
export const DEFAULT_BAR_TABS: BarTab[] = ['home', 'feeds', 'library', 'search']

/**
 * Saved order without unknown names, at most four (a fifth saved before More existed moves to
 * More). Every tab is optional, but nothing picked means the default. Audiobooks and ZIM tabs saved
 * before Books existed become Books, in the first one's place.
 */
export function normalizeBarTabs(tabs: string[]): BarTab[] {
  const known = new Set<string>(TABS.map((t) => t.tab))
  const out = [...new Set(tabs.map((t) => (t === 'audiobooks' || t === 'zim' ? 'books' : t)).filter((t) => known.has(t)))] as BarTab[]
  if (!out.length) return DEFAULT_BAR_TABS
  return out.slice(0, MAX_BAR_TABS)
}

/** The bottom bar's tabs for [picked], in order. More comes after them. */
export function shownBarTabs(picked: BarTab[]): { tab: BarTab; label: string; icon: IconName; key: string; hint: string }[] {
  return picked.map((b) => TABS.find((t) => t.tab === b)!)
}

/** The More sheet's tabs: every tab not in the bar, in the usual order. */
export function moreTabs(picked: BarTab[]): { tab: BarTab; label: string; icon: IconName; key: string; hint: string }[] {
  return TABS.filter((t) => !picked.includes(t.tab))
}

/** Customize tab bar's plus: [tab] goes to the end of the bar; a full bar's last tab moves to More. */
export function addBarTab(picked: BarTab[], tab: BarTab): BarTab[] {
  if (picked.includes(tab)) return picked
  return [...(picked.length >= MAX_BAR_TABS ? picked.slice(0, MAX_BAR_TABS - 1) : picked), tab]
}

/** Customize tab bar's minus: [tab] moves to More. The last tab stays. */
export function removeBarTab(picked: BarTab[], tab: BarTab): BarTab[] {
  return picked.length <= 1 ? picked : picked.filter((t) => t !== tab)
}

/**
 * The sidebar's tabs: all of them, with room for no limit. The ones picked for the bottom bar come
 * first, in their order, then the rest in their usual order. Search has its own row, so it's left out.
 */
export function sidebarTabs(picked: BarTab[]): { tab: BarTab; label: string; icon: IconName; key: string; hint: string }[] {
  const order = [...picked, ...TABS.map((t) => t.tab).filter((t) => !picked.includes(t))]
  return order.filter((t) => t !== 'search').map((b) => TABS.find((t) => t.tab === b)!)
}

let barTabs: BarTab[] | null = null
const barListeners = new Set<() => void>()

export function loadBarTabs(): BarTab[] {
  if (barTabs) return barTabs
  try {
    const raw = localStorage.getItem(BAR_KEY)
    barTabs = raw ? normalizeBarTabs(JSON.parse(raw) as string[]) : DEFAULT_BAR_TABS
  } catch {
    barTabs = DEFAULT_BAR_TABS
  }
  return barTabs
}

/** Saves the bottom bar's tabs for this browser. */
export function saveBarTabs(tabs: BarTab[]) {
  barTabs = normalizeBarTabs(tabs)
  try {
    localStorage.setItem(BAR_KEY, JSON.stringify(barTabs))
  } catch {
    /* private mode */
  }
  barListeners.forEach((l) => l())
}

export function useBarTabs(): BarTab[] {
  return useSyncExternalStore(
    (l) => {
      barListeners.add(l)
      return () => barListeners.delete(l)
    },
    loadBarTabs,
  )
}

/** The tab to light up: Discover is Feeds, Books' subtabs are Books. One not in the bar lights More (TabBar). */
export function shownTab(current: Tab | null): BarTab | null {
  if (!current) return null
  return current === 'discover' ? 'feeds' : current === 'ebooks' || current === 'audiobooks' || current === 'zim' || current === 'player' ? 'books' : current
}

/**
 * The bottom bar on narrow screens (phones, small windows): the picked tabs, then More. More opens
 * the More sheet (and reads Less meanwhile): the tabs left out as a grid, Customize and Settings.
 * Wide screens use the sidebar's tabs.
 */
export function TabBar({ current, onTab, onSettings }: { current: Tab | null; onTab: (t: Tab) => void; onSettings: () => void }) {
  const bar = useBarTabs()
  const shown = shownTab(current)
  const [moreOpen, setMoreOpen] = useState(false)
  const [customizing, setCustomizing] = useState(false)
  // Opening anything closes the sheet
  useEffect(() => setMoreOpen(false), [current])
  const moreLit = moreOpen || (shown !== null && !bar.includes(shown))
  return (
    <>
      {moreOpen ? (
        <MoreSheet
          current={shown}
          onOpen={(t) => {
            setMoreOpen(false)
            onTab(t)
          }}
          onCustomize={() => {
            setMoreOpen(false)
            setCustomizing(true)
          }}
          onSettings={() => {
            setMoreOpen(false)
            onSettings()
          }}
          onClose={() => setMoreOpen(false)}
        />
      ) : null}
      <nav className="tabbar" aria-label="Tabs">
        {shownBarTabs(bar).map((t) => {
          const on = shown === t.tab && !moreOpen
          return (
            <button
              key={t.tab}
              type="button"
              className={`tabbar-item${on ? ' selected' : ''}`}
              aria-current={on ? 'page' : undefined}
              title={`${t.label}: ${t.hint} (${tabKeys(t.tab)})`}
              onClick={() => {
                setMoreOpen(false)
                onTab(t.tab)
              }}
            >
              <span className="tabbar-pill">
                <Icon name={t.icon} size={22} />
              </span>
              <span className="tabbar-label">{t.label}</span>
            </button>
          )
        })}
        <button
          type="button"
          className={`tabbar-item${moreLit ? ' selected' : ''}`}
          aria-expanded={moreOpen}
          aria-controls="more-sheet"
          title={moreOpen ? 'Close More' : 'More: your other tabs, Customize and Settings'}
          onClick={() => setMoreOpen((o) => !o)}
        >
          <span className="tabbar-pill">
            <Icon name={moreOpen ? 'expandMore' : 'moreHoriz'} size={22} />
          </span>
          <span className="tabbar-label">{moreOpen ? 'Less' : 'More'}</span>
        </button>
      </nav>
      {customizing ? (
        <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setCustomizing(false)}>
          <div className="modal customize-modal" role="dialog" aria-modal="true" aria-label="Customize tab bar">
            <CustomizeTabBar onClose={() => setCustomizing(false)} />
          </div>
        </div>
      ) : null}
    </>
  )
}

/** The More sheet, above the bottom bar: the tabs left out, then Customize and Settings. Esc or a tap outside closes it. */
function MoreSheet(p: { current: BarTab | null; onOpen: (t: Tab) => void; onCustomize: () => void; onSettings: () => void; onClose: () => void }) {
  const bar = useBarTabs()
  const ref = useRef<HTMLDivElement>(null)
  const close = useRef(p.onClose)
  close.current = p.onClose
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close.current()
    window.addEventListener('keydown', onKey)
    ref.current?.querySelector<HTMLElement>('button')?.focus()
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return (
    <>
      <div className="more-scrim" onClick={p.onClose} aria-hidden="true" />
      <div className="more-sheet" id="more-sheet" role="dialog" aria-label="More" ref={ref}>
        <div className="sheet-handle" aria-hidden="true" />
        <div className="more-grid">
          {moreTabs(bar).map((t) => (
            <button
              key={t.tab}
              type="button"
              className={`more-tile${p.current === t.tab ? ' selected' : ''}`}
              aria-current={p.current === t.tab ? 'page' : undefined}
              title={`${t.hint} (${tabKeys(t.tab)})`}
              onClick={() => p.onOpen(t.tab)}
            >
              <span className="more-tile-icon">
                <Icon name={t.icon} size={24} />
              </span>
              <span className="more-tile-label">{t.label}</span>
            </button>
          ))}
        </div>
        <div className="more-actions">
          <button type="button" className="mf-btn" onClick={p.onCustomize}>
            <Icon name="tune" size={18} /> Customize
          </button>
          <button type="button" className="mf-btn" onClick={p.onSettings}>
            <Icon name="settings" size={18} /> Settings
          </button>
        </div>
      </div>
    </>
  )
}

/**
 * Customize tab bar: a preview of the bar, "In tab bar" (minus moves a tab to More; drag the handle,
 * or focus it and press the arrow keys, to reorder) and "In More menu" (plus adds a tab; a full bar's
 * last tab moves to More). Reset goes back to Home, Feeds, Library, Search. Saved at once, per browser.
 */
export function CustomizeTabBar({ onClose }: { onClose?: () => void }) {
  const bar = useBarTabs()
  const listRef = useRef<HTMLUListElement>(null)
  const drag = useRef<{ tab: BarTab; startY: number; moved: number } | null>(null)
  const [dragging, setDragging] = useState<{ tab: BarTab; dy: number } | null>(null)
  const isDefault = bar.join() === DEFAULT_BAR_TABS.join()
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close.current?.()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const move = (t: BarTab, by: number) => {
    const now = loadBarTabs()
    const i = now.indexOf(t)
    const j = i + by
    if (i < 0 || j < 0 || j >= now.length) return false
    const next = [...now]
    next.splice(j, 0, next.splice(i, 1)[0])
    saveBarTabs(next)
    return true
  }
  const rowHeight = () => listRef.current?.querySelector('li')?.getBoundingClientRect().height ?? 56
  const onPointerDown = (t: BarTab) => (e: React.PointerEvent) => {
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    drag.current = { tab: t, startY: e.clientY, moved: 0 }
    setDragging({ tab: t, dy: 0 })
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    let dy = e.clientY - d.startY - d.moved
    const h = rowHeight()
    if (dy > h / 2 && move(d.tab, 1)) {
      d.moved += h
      dy -= h
    } else if (dy < -h / 2 && move(d.tab, -1)) {
      d.moved -= h
      dy += h
    }
    setDragging({ tab: d.tab, dy })
  }
  const endDrag = () => {
    drag.current = null
    setDragging(null)
  }
  return (
    <div className="customize-bar">
      <header className="customize-head">
        {onClose ? <IconButton icon="back" label="Back" onClick={onClose} /> : null}
        <h2 id="customize-h">Customize tab bar</h2>
        <button type="button" className="mf-btn text" disabled={isDefault} onClick={() => saveBarTabs(DEFAULT_BAR_TABS)}>
          Reset
        </button>
      </header>
      <div className="tabbar-preview" role="img" aria-label={`Tab bar preview: ${[...shownBarTabs(bar).map((t) => t.label), 'More'].join(', ')}`}>
        {[...shownBarTabs(bar), { tab: 'more', label: 'More', icon: 'moreHoriz' as IconName }].map((t, i) => (
          <span key={t.tab} className={`tabbar-item${i === 0 ? ' selected' : ''}`} aria-hidden="true">
            <span className="tabbar-pill">
              <Icon name={t.icon} size={22} />
            </span>
            <span className="tabbar-label">{t.label}</span>
          </span>
        ))}
      </div>
      <div className="customize-section">
        <h3>In tab bar</h3>
        <span className="muted small">
          {bar.length} of {MAX_BAR_TABS}
        </span>
      </div>
      <ul className="customize-list" ref={listRef}>
        {shownBarTabs(bar).map((t, i) => (
          <li
            key={t.tab}
            className={dragging?.tab === t.tab ? 'dragging' : ''}
            style={dragging?.tab === t.tab ? { transform: `translateY(${dragging.dy}px)` } : undefined}
          >
            <button
              type="button"
              className="customize-toggle remove"
              aria-label={`Move ${t.label} to More`}
              title={bar.length <= 1 ? 'One tab stays in the bar' : `Move ${t.label} to More`}
              disabled={bar.length <= 1}
              onClick={() => saveBarTabs(removeBarTab(bar, t.tab))}
            >
              <Icon name="removeCircle" size={24} />
            </button>
            <Icon name={t.icon} size={22} />
            <span className="customize-name">{t.label}</span>
            <button
              type="button"
              className="customize-handle"
              aria-label={`Reorder ${t.label}: position ${i + 1} of ${bar.length}. Use the up and down arrow keys`}
              title="Drag to reorder"
              onPointerDown={onPointerDown(t.tab)}
              onPointerMove={onPointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onKeyDown={(e) => {
                if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                  e.preventDefault()
                  move(t.tab, e.key === 'ArrowUp' ? -1 : 1)
                }
              }}
            >
              <Icon name="dragHandle" size={22} />
            </button>
          </li>
        ))}
      </ul>
      <div className="customize-section">
        <h3>In More menu</h3>
      </div>
      <ul className="customize-list">
        {moreTabs(bar).map((t) => (
          <li key={t.tab}>
            <button type="button" className="customize-toggle add" aria-label={`Add ${t.label} to the tab bar`} title={`Add ${t.label} to the tab bar`} onClick={() => saveBarTabs(addBarTab(bar, t.tab))}>
              <Icon name="addCircle" size={24} />
            </button>
            <Icon name={t.icon} size={22} />
            <span className="customize-name">{t.label}</span>
          </li>
        ))}
      </ul>
      <p className="muted small customize-help">
        Up to {MAX_BAR_TABS} tabs fit in the bar on phones and narrow windows. Adding one when it is full moves its last tab to More. The sidebar on wide screens
        always shows every tab, these first.
      </p>
    </div>
  )
}

export type FeedsView = 'latest' | 'byFeed' | 'discover'

/** Latest | By feed | Discover, at the top of the Feeds tab. */
export function FeedsSwitch({ view, onChange }: { view: FeedsView; onChange: (view: FeedsView) => void }) {
  const opt = (v: FeedsView, icon: IconName, label: string, hint: string) => (
    <button type="button" role="radio" aria-checked={view === v} className={view === v ? 'on' : ''} title={hint} onClick={() => view !== v && onChange(v)}>
      <Icon name={icon} size={16} />
      <span className="fs-label">{label}</span>
    </button>
  )
  return (
    <span className="feeds-switch" role="radiogroup" aria-label="Feeds view">
      {opt('latest', 'viewAgenda', 'Latest', 'Every new article')}
      {opt('byFeed', 'gridView', 'By feed', 'Your feeds as tiles')}
      {opt('discover', 'explore', 'Discover', `Find new feeds, podcasts and channels (${tabKeys('discover')})`)}
    </span>
  )
}

/** A "Search everything" bar for the top of a tab page. */
export function SearchEverything({ onSearch }: { onSearch: () => void }) {
  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
  return (
    <button type="button" className="search-everything" onClick={onSearch} aria-label="Search everything">
      <Icon name="search" size={18} />
      <span>Search everything</span>
      <kbd>{mac ? '⌘K' : 'Ctrl K'}</kbd>
    </button>
  )
}

/** G then F / Y / D / P / L / B (E / A / Z for a Books subtab) / H switches tabs, when not typing (as in Gmail). */
export function useTabShortcuts(onTab: (t: Tab) => void, disabled: boolean) {
  useEffect(() => {
    if (disabled) return
    let armedUntil = 0
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const t = e.target as HTMLElement
      if (/INPUT|TEXTAREA|SELECT/.test(t.tagName) || t.isContentEditable || document.querySelector('[aria-modal="true"]')) return
      const k = e.key.toLowerCase()
      if (Date.now() < armedUntil) {
        armedUntil = 0
        const hit = [...TABS, ...EXTRA_KEYS].find((x) => x.key === k)
        if (hit) {
          e.preventDefault()
          e.stopImmediatePropagation()
          onTab(hit.tab)
        }
        return
      }
      if (k === 'g' && !e.shiftKey) {
        armedUntil = Date.now() + 1500
        e.preventDefault()
      }
    }
    // Capture, so F after G is not also Flip mode
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onTab, disabled])
}

/** The Library tab: what you kept, then Settings and Manage feeds. */
export function LibraryPage(p: {
  savedCount: number
  highlightCount: number
  downloadCount: number
  showDownloads: boolean
  onSaved: () => void
  onHighlights: () => void
  onDownloads: () => void
  onSettings: () => void
  onManageFeeds: () => void
  onSearch: () => void
  onMenu?: () => void
  /** Opens a tab that is not in the bottom bar */
  onTab: (t: Tab) => void
}) {
  // History always has its row; other tabs are in the sidebar (wide) or the More sheet (narrow)
  const history = TABS.find((t) => t.tab === 'history')!
  const row = (icon: IconName, title: string, desc: string, count: number | null, onClick: () => void) => (
    <button type="button" className="lib-row" onClick={onClick}>
      <Icon name={icon} size={22} />
      <span className="lib-text">
        <span className="lib-title">{title}</span>
        <span className="lib-desc">{desc}</span>
      </span>
      {count ? <span className="count muted">{count}</span> : null}
    </button>
  )
  return (
    <section className="manage-pane lib-page" aria-label="Library">
      <div className="mf-page">
        <div className="mf-head">
          <span className="only-narrow">
            {p.onMenu ? <IconButton icon="menu" label="Feeds and folders" onClick={p.onMenu} /> : null}
          </span>
          <h1>Library</h1>
        </div>
        <SearchEverything onSearch={p.onSearch} />
        <div className="lib-list">
          {row('bookmark', 'Saved', 'Read later and shared links', p.savedCount, p.onSaved)}
          {row('highlight', 'Highlights', 'Notes and quotes', p.highlightCount, p.onHighlights)}
          {p.showDownloads ? row('download', 'Downloads', 'Videos saved for offline', p.downloadCount, p.onDownloads) : null}
          {row(history.icon, history.label, history.hint, null, () => p.onTab('history'))}
        </div>
        <h2 className="lib-section">App</h2>
        <div className="lib-list">
          {row('settings', 'Settings', 'Reading, voice, sync and appearance', null, p.onSettings)}
          {row('tune', 'Manage feeds', 'Folders, order and per-feed settings', null, p.onManageFeeds)}
        </div>
      </div>
    </section>
  )
}
