import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { FEED_ORDER_KEY, feedDisplayTitle, FOLDER_ORDER_KEY, getKv, sortFolder, sortFolders, type Feed, type Item } from '../lib/db'
import type { Selection } from '../lib/listquery'
import { shownTab, sidebarTabs, TABS, tabKeys, useBarTabs, type Tab } from './Tabs'
import { isYouTubeFeed } from '../lib/youtubeTab'
import type { IconName } from './Icon'
import { Icon, IconButton } from './Icon'
import { proxiedUrl } from '../lib/api'
import { isMacLike } from '../lib/search'
import { collapseAllFolders, loadClosedFolders, saveClosedFolders, toggleFolder } from '../lib/folders'

interface Props {
  feeds: Feed[]
  items: Item[]
  selection: Selection
  onSelect: (s: Selection) => void
  onEditFeed: (url: string) => void
  /**
   * Drag and drop: put the feed in folder `tag` ("" = no folder). With `beforeUrl` it also gets a
   * manual position in that folder (null = at the end); `folderUrls` is the folder as shown.
   */
  onMoveFeed: (url: string, tag: string, place?: { beforeUrl: string | null; folderUrls: string[] }) => void
  onAddFeed: () => void
  onManageFeeds: () => void
  /** The Manage feeds page is open. */
  managing: boolean
  /** Which of the four tabs is shown (Feeds, Discover, Playlists, Library), null for search results. */
  currentTab: Tab | null
  onTab: (t: Tab) => void
  /** An article list is shown (not Home, Manage feeds or a feed page): its feed or folder row is selected. */
  showingList: boolean
  /** null = not on Playlists, '' = all playlists, else the open playlist's id. */
  showingPlaylist: string | null
  onPlaylists: (id: string) => void
  onRefresh: () => void
  onSettings: () => void
  /** Opens global search (the ⌘K palette). */
  onSearch: () => void
  /** The search results view is in the list pane: no list is selected. */
  searching: boolean
  refreshing: string | null
  syncLabel: string
  /** Desktop only: the Feeds panel (folders and feeds beside the rail) is hidden. */
  collapsed: boolean
  onToggleCollapsed: () => void
  /** The Feeds panel shows only on the Feeds tab: docked on wide screens, in the ☰ drawer otherwise. */
  panelShown: boolean
  /** The rail's Saved destination: how many, whether it is open, and opening it. */
  savedCount: number
  savedActive: boolean
  onSaved: () => void
  syncProblem: boolean
}

export function FeedIcon({ feed }: { feed: Feed }) {
  const [broken, setBroken] = useState(false)
  const title = feedDisplayTitle(feed)
  let src = feed.imageUrl
  if (!src) {
    try {
      src = proxiedUrl(`${new URL(feed.siteUrl || feed.url).origin}/favicon.ico`)
    } catch {
      src = null
    }
  }
  if (!src || broken) return <span className="feed-icon letter">{(title[0] ?? '?').toUpperCase()}</span>
  return <img className="feed-icon" src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
}

export function Sidebar(p: Props) {
  const [closedTags, setClosedTags] = useState<string[]>(loadClosedFolders)
  useEffect(() => saveClosedFolders(closedTags), [closedTags])
  const order = useLiveQuery(() => getKv<string[]>(FEED_ORDER_KEY, []), []) ?? []
  const folderOrder = useLiveQuery(() => getKv<string[]>(FOLDER_ORDER_KEY, []), []) ?? []
  // Drag and drop of feeds between folders
  const [dragUrl, setDragUrl] = useState<string | null>(null)
  const [dropTag, setDropTag] = useState<string | null>(null)
  /** Where a reorder drop would land: before or after this feed row. */
  const [dropAt, setDropAt] = useState<{ url: string; after: boolean } | null>(null)
  const dragFeed = dragUrl ? p.feeds.find((f) => f.url === dragUrl) : undefined
  const endDrag = () => {
    setDragUrl(null)
    setDropTag(null)
    setDropAt(null)
  }
  /** Handlers that make an element a drop target for the folder `tag`. */
  const dropProps = (tag: string) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!dragUrl) return
      e.preventDefault()
      e.stopPropagation()
      e.dataTransfer.dropEffect = 'move'
      if (dropTag !== tag) setDropTag(tag)
      if (dropAt) setDropAt(null)
    },
    onDrop: (e: React.DragEvent) => {
      if (!dragUrl) return
      e.preventDefault()
      e.stopPropagation()
      p.onMoveFeed(dragUrl, tag)
      endDrag()
    },
  })
  const isDropTarget = (tag: string) => dropTag === tag && !!dragFeed && dragFeed.tag !== tag
  const unreadByFeed = useMemo(() => {
    const m = new Map<string, number>()
    for (const i of p.items) if (!i.read) m.set(i.feedUrl, (m.get(i.feedUrl) ?? 0) + 1)
    return m
  }, [p.items])
  const totalUnread = useMemo(() => [...unreadByFeed.values()].reduce((a, b) => a + b, 0), [unreadByFeed])

  const tags = useMemo(() => {
    const byTag = new Map<string, Feed[]>()
    for (const f of p.feeds) byTag.set(f.tag, [...(byTag.get(f.tag) ?? []), f])
    for (const [tag, list] of byTag) byTag.set(tag, sortFolder(list, order))
    // Folders in the order set on the Manage feeds page, feeds without a folder last
    const named = sortFolders([...byTag.keys()].filter(Boolean), folderOrder)
    return [...named, ...(byTag.has('') ? [''] : [])].map((t) => [t, byTag.get(t)!] as const)
  }, [p.feeds, order, folderOrder])

  const folderNames = tags.map(([t]) => t).filter(Boolean)

  const isSel = (s: Selection) => !p.searching && p.showingList && JSON.stringify(s) === JSON.stringify(p.selection)
  const youtubeUnread = useMemo(() => p.items.reduce((n, i) => n + (!i.read && isYouTubeFeed(i.feedUrl) ? 1 : 0), 0), [p.items])

  const feedRow = (f: Feed, i: number, folder: Feed[]) => (
    <li
      key={f.url}
      draggable
      className={
        [
          dragUrl === f.url ? 'dragging' : '',
          dropAt?.url === f.url && dragUrl !== f.url ? (dropAt.after ? 'drop-after' : 'drop-before') : '',
        ]
          .filter(Boolean)
          .join(' ') || undefined
      }
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', f.url)
        setDragUrl(f.url)
      }}
      onDragEnd={endDrag}
      onDragOver={(e) => {
        if (!dragUrl) return
        e.preventDefault()
        e.stopPropagation()
        e.dataTransfer.dropEffect = 'move'
        const r = e.currentTarget.getBoundingClientRect()
        const after = e.clientY > r.top + r.height / 2
        if (dropAt?.url !== f.url || dropAt.after !== after) setDropAt({ url: f.url, after })
        if (dropTag !== null) setDropTag(null)
      }}
      onDrop={(e) => {
        if (!dragUrl) return
        e.preventDefault()
        e.stopPropagation()
        const after = dropAt?.url === f.url ? dropAt.after : false
        const beforeUrl = after ? (folder[i + 1]?.url ?? null) : f.url
        if (dragUrl !== f.url) p.onMoveFeed(dragUrl, f.tag, { beforeUrl, folderUrls: folder.map((x) => x.url) })
        endDrag()
      }}
    >
      <button className={`nav-row feed${isSel({ kind: 'feed', url: f.url }) ? ' selected' : ''}`} onClick={() => p.onSelect({ kind: 'feed', url: f.url })}>
        <FeedIcon feed={f} />
        <span className="nav-title">{feedDisplayTitle(f)}</span>
        {f.lastError ? <span className="err-dot" title={`Last refresh failed: ${f.lastError}`} /> : null}
        {unreadByFeed.get(f.url) ? <span className="count">{unreadByFeed.get(f.url)}</span> : null}
      </button>
      <button className="nav-edit" title="Edit feed" aria-label={`Edit ${feedDisplayTitle(f)}`} onClick={() => p.onEditFeed(f.url)}>
        <Icon name="edit" size={16} />
      </button>
    </li>
  )

  // The rail shows every tab (the bottom bar's pick first, Settings > Bottom bar tabs), with Saved
  // before Library; Search and Add feed close the list
  const bar = useBarTabs()
  const barTabs = sidebarTabs(bar)
  const current = p.savedActive ? null : shownTab(p.currentTab, TABS.map((t) => t.tab))
  const badge = (n: number) => (n ? <span className="rail-badge">{n > 999 ? '999+' : n}</span> : null)
  type RailDest = { key: string; label: string; icon: IconName; title: string; active: boolean; onClick: () => void; count?: number }
  const dests: RailDest[] = []
  for (const t of barTabs) {
    if (t.tab === 'library')
      dests.push({ key: 'saved', label: 'Saved', icon: p.savedActive ? 'bookmarkFilled' : 'bookmark', title: 'Saved: read later and shared links', active: p.savedActive, onClick: p.onSaved, count: p.savedCount })
    dests.push({
      key: t.tab,
      label: t.label,
      icon: t.icon,
      title: `${t.label}: ${t.hint} (${tabKeys(t.tab)})`,
      active: current === t.tab,
      onClick: () => p.onTab(t.tab),
      count: t.tab === 'feeds' ? totalUnread : t.tab === 'youtube' ? youtubeUnread : undefined,
    })
  }
  if (!barTabs.some((t) => t.tab === 'library'))
    dests.push({ key: 'saved', label: 'Saved', icon: 'bookmark', title: 'Saved: read later and shared links', active: p.savedActive, onClick: p.onSaved, count: p.savedCount })
  dests.push({ key: 'search', label: 'Search', icon: 'search', title: `Search everything (${searchKeys()})`, active: p.searching, onClick: p.onSearch })
  dests.push({ key: 'add', label: 'Add feed', icon: 'add', title: 'Add a feed, podcast or channel', active: false, onClick: p.onAddFeed })

  return (
    <nav className={`sidebar${p.panelShown ? '' : ' panel-off'}`} aria-label="Main">
      <div className="nav-rail">
        <img className="rail-logo" src={`${import.meta.env.BASE_URL}icon.svg`} alt="Feeder" width={32} height={32} />
        <ul className="rail-list">
          {dests.map((d) => (
            <li key={d.key}>
              <button
                type="button"
                className={`rail-item${d.active ? ' selected' : ''}`}
                aria-current={d.active ? 'page' : undefined}
                title={d.title}
                onClick={d.onClick}
              >
                <span className="rail-pill">
                  <Icon name={d.icon} size={22} />
                  {d.count ? badge(d.count) : null}
                </span>
                <span className="rail-label">{d.label}</span>
              </button>
            </li>
          ))}
        </ul>
        <span className="rail-gap" />
        <div className="rail-foot">
          <button type="button" className="rail-tool" onClick={p.onRefresh} disabled={!!p.refreshing} title={p.refreshing ? `Refreshing ${p.refreshing}` : 'Refresh all feeds'} aria-label={p.refreshing ? `Refreshing ${p.refreshing}` : 'Refresh'}>
            <Icon name="refresh" size={22} />
          </button>
          <button type="button" className="rail-tool" onClick={p.onSettings} title="Settings" aria-label="Settings">
            <Icon name="settings" size={22} />
          </button>
          <button type="button" className={`rail-tool rail-avatar${p.syncProblem ? ' problem' : ''}`} onClick={p.onSettings} title={`${p.syncLabel}: sync settings`} aria-label={`Sync: ${p.syncLabel}`}>
            <Icon name={p.syncProblem ? 'cloudOff' : 'cloud'} size={20} />
          </button>
          <span className="only-wide" hidden={p.currentTab !== 'feeds'}>
            <button
              type="button"
              className="rail-tool"
              onClick={p.onToggleCollapsed}
              title={p.collapsed ? 'Show the feeds panel ( [ )' : 'Hide the feeds panel ( [ )'}
              aria-label={p.collapsed ? 'Show feeds panel' : 'Hide feeds panel'}
              aria-pressed={!p.collapsed}
            >
              <Icon name={p.collapsed ? 'panelOpen' : 'panelClose'} size={22} />
            </button>
          </span>
        </div>
      </div>
      <div className="feeds-panel" aria-label="Feeds and folders">
        <div className="panel-head">
          <h2 className="panel-title">Feeds</h2>
          <IconButton icon="tune" label="Manage feeds" onClick={p.onManageFeeds} active={p.managing} />
          <IconButton icon="add" label="Add feed" onClick={p.onAddFeed} />
          {/* Phones have no rail, so its Refresh moves here (Settings is under Library) */}
          <span className="only-compact">
            <IconButton icon="refresh" label="Refresh all feeds" onClick={p.onRefresh} disabled={!!p.refreshing} />
          </span>
        </div>
        {p.refreshing ? <div className="sidebar-status">Refreshing {p.refreshing}</div> : null}
        <ul className="nav-list">
          <li>
            <button className={`nav-row latest-row${isSel({ kind: 'all' }) ? ' selected' : ''}`} onClick={() => p.onSelect({ kind: 'all' })} title="Every new article">
              <Icon name="dynamicFeed" size={20} />
              <span className="nav-title">Latest</span>
              {totalUnread ? <span className="count">{totalUnread}</span> : null}
            </button>
          </li>
        </ul>
        {folderNames.length ? (
          <div className="folder-tools">
            <span className="folder-tools-label">Folders</span>
            <IconButton icon="unfoldMore" label="Expand all folders" onClick={() => setClosedTags([])} />
            <IconButton icon="unfoldLess" label="Collapse all folders" onClick={() => setClosedTags((t) => collapseAllFolders(t, folderNames))} />
          </div>
        ) : null}
        <ul
          className={`nav-list feeds${isDropTarget('') ? ' drop-target' : ''}`}
          {...dropProps('')}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropTag(null)
          }}
        >
          {tags.map(([tag, feeds]) =>
            tag ? (
              <li key={`tag:${tag}`} className={`tag-block${isDropTarget(tag) ? ' drop-target' : ''}`} {...dropProps(tag)}>
                <div className="tag-row-wrap">
                  <button className="tag-toggle" aria-label={closedTags.includes(tag) ? `Expand ${tag}` : `Collapse ${tag}`} onClick={() => setClosedTags((t) => toggleFolder(t, tag))}>
                    <Icon name={closedTags.includes(tag) ? 'next' : 'expand'} size={18} />
                  </button>
                  <button className={`nav-row tag${isSel({ kind: 'tag', tag }) ? ' selected' : ''}`} onClick={() => p.onSelect({ kind: 'tag', tag })}>
                    <span className="nav-title">{tag}</span>
                    {feeds.reduce((n, f) => n + (unreadByFeed.get(f.url) ?? 0), 0) ? (
                      <span className="count">{feeds.reduce((n, f) => n + (unreadByFeed.get(f.url) ?? 0), 0)}</span>
                    ) : null}
                  </button>
                </div>
                {closedTags.includes(tag) ? null : <ul className="nav-list nested">{feeds.map((f, i) => feedRow(f, i, feeds))}</ul>}
              </li>
            ) : (
              feeds.map((f, i) => feedRow(f, i, feeds))
            ),
          )}
        </ul>
        {!p.feeds.length ? <p className="sidebar-empty">No feeds yet. Add one, import OPML, or join your phone's sync chain in Settings.</p> : null}
        <div className="sidebar-foot">
          {p.syncLabel}
        </div>
      </div>
    </nav>
  )
}

const searchKeys = () => (isMacLike() ? '⌘K' : 'Ctrl K')
