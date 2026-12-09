/**
 * The YouTube tab, like Flow's Subscriptions (and the Android tab in ui/compose/youtube):
 * the videos of Feeder's own YouTube feeds, newest first, with groups (the folders those feeds are
 * in), a Shorts shelf, list or grid, search, and a channel manager. Videos open in YouTubeWatch.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, newFeed, updateFeed, deleteFeeds, type Feed, type Item } from '../lib/db'
import { addFeed, importOpml, refreshFeeds } from '../lib/refresh'
import { syncNow } from '../lib/sync2'
import { noteFeedsDeleted } from '../lib/recent'
import {
  ageText,
  buildTab,
  channelFeedUrl,
  channelInputToUrl,
  channelsShown,
  durationText,
  listing,
  loadPrefs,
  parseTakeoutCsv,
  savePrefs,
  thumbUrl,
  viewsText,
  wantMeta,
  type Channel,
  type ChannelSort,
  type TabPrefs,
  type VideoKind,
  type WatchStatus,
  type VideoRow,
} from '../lib/youtubeTab'
import { timeAgo } from '../lib/feedstats'
import { youtubeWatchUrl } from '../lib/youtube'
import { Icon, IconButton } from './Icon'
import { MoreMenu, type MoreMenuEntry } from './MoreMenu'
import { toggleSaved } from './ItemRow'
import { Modal } from './Dialogs'
import { folderFilterLabel, toggleFolder } from '../lib/folderFilter'
import { preloadYouTubePlayer } from './YouTubeFrame'
import { ShortsPlayer } from './ShortsPlayer'
import { confirmDelete, itemCount } from '../lib/confirmDelete'
import { YouTubeChannel, YouTubeSearch } from './YouTubeSearch'

const sync = () => syncNow().catch(() => undefined)
/** Rows drawn at first; more as the list is scrolled. */
const PAGE = 40

/** Subscriptions, the channel manager, search, or a channel's page (channel:<UC…>) */
export type YouTubeView = 'subs' | 'channels' | 'search' | `channel:${string}`

/** The tab's data, shared by the screens and the video page (prev/next, Subscribe). */
export function useYouTubeData(feeds: Feed[], items: Item[], groups: readonly string[]) {
  const meta = useLiveQuery(() => db.ytMeta.toArray(), [])
  const positions = useLiveQuery(() => db.videoPos.toArray(), [])
  return useMemo(
    () => buildTab(feeds, items, new Map((meta ?? []).map((m) => [m.id, m])), new Map((positions ?? []).map((p) => [p.id, p])), groups),
    [feeds, items, meta, positions, groups],
  )
}

export function useTabPrefs(): [TabPrefs, (p: Partial<TabPrefs>) => void] {
  const [prefs, setPrefs] = useState(loadPrefs)
  const update = (p: Partial<TabPrefs>) =>
    setPrefs((old) => {
      const next = { ...old, ...p }
      savePrefs(next)
      return next
    })
  return [prefs, update]
}

export function YouTubeTab(p: {
  view: YouTubeView
  feeds: Feed[]
  items: Item[]
  onView: (v: YouTubeView) => void
  onOpenVideo: (row: VideoRow, order: VideoRow[]) => void
  /** Plays a video from search or a channel page (not one of the feeds' articles) */
  onPlay: (videoId: string) => void
  onMenu?: () => void
  toast: (m: string) => void
  /** Feeds' own handlers (the videos are articles): synced, with the same delete confirmation and Undo */
  onSetRead: (items: Item[], read: boolean) => void
  onDelete: (items: Item[]) => void
}) {
  const [prefs, setPrefs] = useTabPrefs()
  const state = useYouTubeData(p.feeds, p.items, prefs.groups)
  if (p.view === 'search') return <YouTubeSearch feeds={p.feeds} onBack={() => p.onView('subs')} onPlay={p.onPlay} onOpenChannel={(id) => p.onView(`channel:${id}`)} toast={p.toast} />
  if (p.view.startsWith('channel:'))
    return <YouTubeChannel channelId={p.view.slice('channel:'.length)} feeds={p.feeds} onBack={() => (history.length > 1 ? history.back() : p.onView('subs'))} onPlay={p.onPlay} toast={p.toast} />
  if (p.view === 'channels') return <ChannelManager channels={state.channels} groups={state.groups} prefs={prefs} setPrefs={setPrefs} onBack={() => p.onView('subs')} toast={p.toast} />
  return <Subscriptions state={state} prefs={prefs} setPrefs={setPrefs} {...p} />
}

// ---------------------------------------------------------------- Subscriptions

/** Below this width the filter panel is a sheet over the list instead of a column beside it. */
const NARROW = '(max-width: 760px)'

function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.matchMedia(NARROW).matches)
  useEffect(() => {
    const m = window.matchMedia(NARROW)
    const on = () => setNarrow(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return narrow
}

const KINDS: { kind: VideoKind; label: string }[] = [
  { kind: 'all', label: 'Videos and Shorts' },
  { kind: 'videos', label: 'Videos' },
  { kind: 'shorts', label: 'Shorts' },
]
const STATUSES: { status: WatchStatus; label: string }[] = [
  { status: 'all', label: 'All' },
  { status: 'unwatched', label: 'Unwatched' },
  { status: 'progress', label: 'In progress' },
  { status: 'watched', label: 'Watched' },
]

/** "In progress · Shorts · 2 folders": what the filters leave in, for the list header. */
function filterSummary(prefs: TabPrefs, picked: string[]): string {
  const parts: string[] = []
  if (prefs.status !== 'all') parts.push(STATUSES.find((s) => s.status === prefs.status)!.label)
  if (prefs.kind !== 'all') parts.push(prefs.kind === 'shorts' ? 'Shorts' : 'Videos only')
  if (picked.length) parts.push(folderFilterLabel(picked))
  return parts.join(' · ')
}

/**
 * The filters: type (videos, Shorts), watch status and folders, each choice with how many videos it
 * would show. A column beside the list that folds away on wide windows, a sheet on narrow ones.
 */
function FilterPanel(p: {
  prefs: TabPrefs
  setPrefs: (p: Partial<TabPrefs>) => void
  groups: string[]
  picked: string[]
  counts: ReturnType<typeof listing>
  lastRefreshed: string
  onEditFolders: () => void
  onClose: () => void
  sheet: boolean
  shown: number
}) {
  const { prefs, counts, picked } = p
  const n = (x: number | undefined) => <span className="ytf-n">{x ?? 0}</span>
  return (
    <aside className={`ytf${p.sheet ? ' sheet' : ''}`} aria-label="Filters">
      <div className="ytf-head">
        <h2>Filters</h2>
        {prefs.status !== 'all' || prefs.kind !== 'all' || picked.length ? (
          <button type="button" className="ytf-reset" onClick={() => p.setPrefs({ status: 'all', kind: 'all', groups: [] })}>
            Reset
          </button>
        ) : null}
        <IconButton icon={p.sheet ? 'close' : 'panelClose'} label={p.sheet ? 'Close filters' : 'Hide filters'} onClick={p.onClose} />
      </div>
      <div className="ytf-scroll">
        <fieldset className="ytf-group">
          <legend>Type</legend>
          {KINDS.map((k) => (
            <label key={k.kind} className={`ytf-opt${prefs.kind === k.kind ? ' on' : ''}`}>
              <input type="radio" name="yt-kind" checked={prefs.kind === k.kind} onChange={() => p.setPrefs({ kind: k.kind })} />
              <span className="ytf-label">{k.label}</span>
              {n(counts.kindCounts[k.kind])}
            </label>
          ))}
        </fieldset>
        <fieldset className="ytf-group">
          <legend>Status</legend>
          {STATUSES.map((s) => (
            <label key={s.status} className={`ytf-opt${prefs.status === s.status ? ' on' : ''}`}>
              <input type="radio" name="yt-status" checked={prefs.status === s.status} onChange={() => p.setPrefs({ status: s.status })} />
              <span className="ytf-label">{s.label}</span>
              {n(counts.statusCounts[s.status])}
            </label>
          ))}
        </fieldset>
        <fieldset className="ytf-group">
          <legend>
            Folders
            <button type="button" className="ytf-edit" onClick={p.onEditFolders}>
              Edit
            </button>
          </legend>
          <label className={`ytf-opt${picked.length ? '' : ' on'}`}>
            <input type="checkbox" checked={!picked.length} onChange={() => p.setPrefs({ groups: [] })} />
            <span className="ytf-label">All folders</span>
            {n(counts.folderCounts.get(''))}
          </label>
          {p.groups.map((g) => {
            const on = picked.includes(g)
            return (
              <label key={g} className={`ytf-opt${on ? ' on' : ''}`}>
                <input type="checkbox" checked={on} onChange={() => p.setPrefs({ groups: toggleFolder(picked, g, p.groups) })} />
                <span className="ytf-label" title={g}>
                  {g}
                </span>
                {n(counts.folderCounts.get(g))}
              </label>
            )
          })}
        </fieldset>
        <p className="ytf-status">{p.lastRefreshed}</p>
      </div>
      {p.sheet ? (
        <div className="ytf-foot">
          <button type="button" className="mf-btn primary" onClick={p.onClose}>
            Show {p.shown} video{p.shown === 1 ? '' : 's'}
          </button>
        </div>
      ) : null}
    </aside>
  )
}

/** A check box that can also show "some" (Select all with part of the list picked). */
function TriCheck(p: { checked: boolean; mixed: boolean; label: string; onChange: () => void; className?: string }) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = p.mixed
  }, [p.mixed])
  return <input ref={ref} type="checkbox" className={p.className} aria-label={p.label} checked={p.checked} onChange={p.onChange} />
}

function Subscriptions(p: {
  state: ReturnType<typeof useYouTubeData>
  prefs: TabPrefs
  setPrefs: (p: Partial<TabPrefs>) => void
  onView: (v: YouTubeView) => void
  onOpenVideo: (row: VideoRow, order: VideoRow[]) => void
  onMenu?: () => void
  toast: (m: string) => void
  onSetRead: (items: Item[], read: boolean) => void
  onDelete: (items: Item[]) => void
}) {
  const { state, prefs } = p
  const narrow = useNarrow()
  const [sheet, setSheet] = useState(false)
  const panelOpen = narrow ? sheet : prefs.panel
  const [shown, setShown] = useState(PAGE)
  const [refreshing, setRefreshing] = useState<string | null>(null)
  const [editGroups, setEditGroups] = useState(false)
  const meta = useLiveQuery(() => db.ytMeta.toArray(), [])
  const counts = useMemo(() => listing(state.all, { folders: state.picked, status: prefs.status, kind: prefs.kind }), [state.all, state.picked, prefs.status, prefs.kind])
  const videos = counts.videos
  // Videos and Shorts: the Shorts shelf on top (newest 30); Shorts only: every Short, as a grid
  const shortsGrid = prefs.kind === 'shorts'
  const shorts = useMemo(() => (shortsGrid ? counts.shorts : counts.shorts.slice(0, 30)), [counts.shorts, shortsGrid])
  const page = videos.slice(0, shown)
  const gridPage = shorts.slice(0, shortsGrid ? shown : shorts.length)
  const more = useRef<HTMLDivElement>(null)
  const total = shortsGrid ? shorts.length : videos.length

  // Lengths, views and Shorts flags for the rows on screen (and the next few)
  const wanted = useMemo(() => [...shorts.slice(0, shortsGrid ? shown + 10 : 10), ...videos.slice(0, shown + 10)].map((r) => r.videoId), [shorts, videos, shown, shortsGrid])
  useEffect(() => {
    if (!meta) return
    void wantMeta(wanted, new Map(meta.map((m) => [m.id, m])))
    // Only when the rows change, not on every lookup answer
  }, [wanted.join(','), !!meta])

  // Draws more rows when the end of the list comes into view
  useEffect(() => {
    const el = more.current
    if (!el || shown >= total) return
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setShown((n) => n + PAGE), { rootMargin: '600px' })
    io.observe(el)
    return () => io.disconnect()
  }, [shown, total])

  const filterKey = `${state.picked.join('\n')}|${prefs.status}|${prefs.kind}`
  useEffect(() => setShown(PAGE), [filterKey])

  // YouTube's player script loads while the list shows, so the first video starts sooner
  useEffect(() => preloadYouTubePlayer(), [])

  // Selection: every row has a check box; Select all above the list takes everything the filters
  // show (loaded or not). Ctrl/Cmd-click adds one, Shift-click a range, long press (touch) starts it.
  const [picked, setPicked] = useState<Set<string>>(() => new Set())
  const anchor = useRef<string | null>(null)
  const all = useMemo(() => [...shorts, ...videos], [shorts, videos])
  const selected = all.filter((r) => picked.has(r.item.id))
  const clearSelection = () => {
    setPicked(new Set())
    anchor.current = null
  }
  useEffect(() => clearSelection(), [filterKey])
  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const pickRange = (r: VideoRow): boolean => {
    if (!anchor.current) return false
    const a = all.findIndex((x) => x.item.id === anchor.current)
    const b = all.findIndex((x) => x.item.id === r.item.id)
    if (a < 0 || b < 0) return false
    const [from, to] = a < b ? [a, b] : [b, a]
    setPicked(new Set([...picked, ...all.slice(from, to + 1).map((x) => x.item.id)]))
    return true
  }
  const check = (e: React.MouseEvent | React.ChangeEvent, r: VideoRow) => {
    if ('shiftKey' in e && e.shiftKey && pickRange(r)) return
    anchor.current = r.item.id
    toggle(r.item.id)
  }
  const allPicked = all.length > 0 && selected.length === all.length
  const selectAll = () => (allPicked ? clearSelection() : setPicked(new Set(all.map((r) => r.item.id))))
  // The Shorts in full screen, from this Short (null = closed)
  const [shortsFrom, setShortsFromState] = useState<{ id: string; order: string[] } | null>(null)
  const setShortsFrom = (id: string | null) => setShortsFromState(id ? { id, order: shorts.map((r) => r.item.id) } : null)
  // Every Short (not only those the filters show), so one watched while playing doesn't drop out
  const liveShorts = useMemo(() => state.all.filter((r) => r.isShort), [state.all])
  const clickTile = (e: React.MouseEvent, r: VideoRow, order: VideoRow[]) => {
    if (e.shiftKey && pickRange(r)) return
    if (e.metaKey || e.ctrlKey || e.shiftKey || picked.size) {
      anchor.current = r.item.id
      toggle(r.item.id)
      return
    }
    if (r.isShort && order === shorts) setShortsFrom(r.item.id)
    else p.onOpenVideo(r, order)
  }
  const pressStart = (r: VideoRow) => {
    anchor.current = r.item.id
    toggle(r.item.id)
  }
  const setRead = (rows: VideoRow[], read: boolean) => {
    p.onSetRead(rows.map((r) => r.item), read)
    clearSelection()
  }
  const setSaved = async (rows: VideoRow[], saved: boolean) => {
    const ids = rows.filter((r) => !!r.item.saved !== saved).map((r) => r.item.id)
    clearSelection()
    if (!ids.length) return
    await db.items.bulkUpdate(ids.map((key) => ({ key, changes: { saved: saved ? 1 : 0, readSynced: 0 } })))
    syncNow().catch(() => undefined)
    if (ids.length > 1) p.toast(`${saved ? 'Saved' : 'Unsaved'} ${ids.length}`)
  }
  const remove = (rows: VideoRow[]) => {
    clearSelection()
    p.onDelete(rows.map((r) => r.item))
  }
  const share = async (r: VideoRow) => {
    const url = youtubeWatchUrl(r.videoId)
    try {
      if (navigator.share) return await navigator.share({ title: r.item.title, url })
    } catch {
      return
    }
    await navigator.clipboard?.writeText(url).catch(() => undefined)
    p.toast('Link copied')
  }
  const openInYouTube = (r: VideoRow) => window.open(youtubeWatchUrl(r.videoId), '_blank', 'noopener')
  const allSaved = selected.length > 0 && selected.every((r) => r.item.saved)
  // While videos are selected: Esc clears, S saves, M marks watched, as Feeds' keys do for an article
  useEffect(() => {
    if (!picked.size) return
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t?.closest('input:not([type=checkbox]), textarea, select, [contenteditable="true"]') || e.metaKey || e.ctrlKey || e.altKey) return
      const rows = all.filter((r) => picked.has(r.item.id))
      if (e.key === 'Escape') clearSelection()
      else if (e.key === 's') void setSaved(rows, !rows.every((r) => r.item.saved))
      else if (e.key === 'm') setRead(rows, rows.some((r) => !r.item.read))
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }) // eslint-disable-line react-hooks/exhaustive-deps
  const tileActions: TileActions = {
    picking: picked.size > 0,
    onClick: clickTile,
    onLongPress: pressStart,
    onCheck: check,
    onToggleRead: (r) => p.onSetRead([r.item], !r.item.read),
    onToggleSaved: (r) => void toggleSaved(r.item).then(() => syncNow().catch(() => undefined)),
    menu: (r) => [
      { icon: r.item.saved ? 'bookmarkFilled' : 'bookmark', label: r.item.saved ? 'Saved' : 'Save', checked: !!r.item.saved, kbd: 'S', onClick: () => void toggleSaved(r.item).then(() => syncNow().catch(() => undefined)) },
      { icon: r.item.read ? 'unread' : 'read', label: r.item.read ? 'Mark unwatched' : 'Mark watched', kbd: 'M', onClick: () => p.onSetRead([r.item], !r.item.read) },
      { icon: 'share', label: 'Share', onClick: () => void share(r) },
      { icon: 'open', label: 'Open in YouTube', onClick: () => openInYouTube(r) },
      'separator',
      { icon: 'delete', label: 'Delete', danger: true, onClick: () => p.onDelete([r.item]) },
    ],
  }

  const refresh = async () => {
    if (refreshing) return
    const urls = state.channels.map((c) => c.url)
    if (!urls.length) return
    setRefreshing(`0/${urls.length}`)
    try {
      const n = await refreshFeeds(urls, (pr) => setRefreshing(`${pr.done}/${pr.total}`))
      p.toast(n ? `${n} new video${n === 1 ? '' : 's'}` : 'No new videos')
    } finally {
      setRefreshing(null)
    }
  }

  const activeFilters = (prefs.status !== 'all' ? 1 : 0) + (prefs.kind !== 'all' ? 1 : 0) + (state.picked.length ? 1 : 0)
  const summary = filterSummary(prefs, state.picked)
  const refreshedText = refreshing ? `Refreshing ${refreshing}` : `Last refreshed ${timeAgo(state.lastRefreshed)}`
  const closePanel = () => (narrow ? setSheet(false) : p.setPrefs({ panel: false }))
  const togglePanel = () => (narrow ? setSheet(!sheet) : p.setPrefs({ panel: !prefs.panel }))
  const noun = shortsGrid ? 'Short' : 'video'
  const allCount = all.length
  return (
    <section className="manage-pane yt-page" aria-label="YouTube subscriptions">
      <div className="yt-head">
        <span className="only-narrow">{p.onMenu ? <IconButton icon="menu" label="Feeds and folders" onClick={p.onMenu} /> : null}</span>
        <h1>Subscriptions</h1>
        <span className="yt-head-actions">
          <IconButton icon="search" label="Search YouTube" onClick={() => p.onView('search')} />
          {state.channels.length ? (
            <button type="button" className={`yt-filter-btn${panelOpen ? ' on' : ''}`} aria-pressed={panelOpen} aria-label={panelOpen ? 'Hide filters' : 'Show filters'} title={panelOpen ? 'Hide filters' : 'Show filters'} onClick={togglePanel}>
              <Icon name="filter" size={18} />
              <span className="yt-btn-text">Filters</span>
              {activeFilters ? <span className="yt-filter-badge">{activeFilters}</span> : null}
            </button>
          ) : null}
          <MoreMenu
            label="More"
            entries={[
              { icon: prefs.grid ? 'viewAgenda' : 'gridView', label: prefs.grid ? 'Show as list' : 'Show as cards', onClick: () => p.setPrefs({ grid: !prefs.grid }) },
              { icon: 'refresh', label: refreshing ? `Refreshing ${refreshing}` : 'Refresh', disabled: !!refreshing, onClick: () => void refresh() },
              { icon: 'folder', label: 'Edit folders', onClick: () => setEditGroups(true) },
              { icon: 'subscriptions', label: 'Manage subscriptions', onClick: () => p.onView('channels') },
            ]}
          />
        </span>
      </div>
      {state.channels.length ? (
        <div className={`yt-body${panelOpen && !narrow ? ' with-panel' : ''}`}>
          {panelOpen ? (
            <>
              {narrow ? <div className="ytf-backdrop" onClick={() => setSheet(false)} aria-hidden="true" /> : null}
              <FilterPanel
                prefs={prefs}
                setPrefs={p.setPrefs}
                groups={state.groups}
                picked={state.picked}
                counts={counts}
                lastRefreshed={refreshedText}
                onEditFolders={() => setEditGroups(true)}
                onClose={closePanel}
                sheet={narrow}
                shown={total + (shortsGrid ? 0 : shorts.length)}
              />
            </>
          ) : null}
          <div className={`yt-main${picked.size ? ' yt-picking' : ''}`}>
            {/* Select all and, once something is picked, what to do with it: sticks to the top */}
            <div className={`yt-listhead${selected.length ? ' picking' : ''}`} role="toolbar" aria-label={selected.length ? 'Selected videos' : 'Videos'}>
              <label className="yt-listhead-all">
                <TriCheck checked={allPicked} mixed={selected.length > 0 && !allPicked} label={allPicked ? 'Clear selection' : `Select all ${allCount}`} onChange={selectAll} className="yt-check" />
                <span className="yt-listhead-text">{selected.length ? `${selected.length} selected` : `Select all ${allCount}`}</span>
              </label>
              {selected.length ? (
                <>
                  <span className="select-spacer" />
                  {selected.some((r) => !r.item.read) ? <IconButton icon="checkCircle" label="Mark watched (M)" onClick={() => setRead(selected, true)} /> : null}
                  {selected.some((r) => r.item.read) ? <IconButton icon="unread" label="Mark unwatched (M)" onClick={() => setRead(selected, false)} /> : null}
                  <IconButton icon={allSaved ? 'bookmarkFilled' : 'bookmark'} label={allSaved ? 'Unsave (S)' : 'Save (S)'} onClick={() => void setSaved(selected, !allSaved)} />
                  {selected.length === 1 ? <IconButton icon="share" label="Share" onClick={() => void share(selected[0])} /> : null}
                  {selected.length === 1 ? <IconButton icon="open" label="Open in YouTube" onClick={() => openInYouTube(selected[0])} /> : null}
                  <IconButton icon="delete" label="Delete" onClick={() => remove(selected)} />
                  <IconButton icon="close" label="Clear selection (Esc)" onClick={clearSelection} />
                </>
              ) : (
                <>
                  <span className="select-spacer" />
                  {summary ? (
                    <button type="button" className="yt-listhead-summary" onClick={togglePanel} title="Change filters">
                      {summary}
                    </button>
                  ) : null}
                </>
              )}
            </div>
            {shorts.length ? (
              <div className={`yt-shorts${shortsGrid ? ' grid' : ''}`}>
                <div className="yt-shorts-head">
                  <h2 className="yt-section">
                    <Icon name="bolt" size={20} /> Shorts
                  </h2>
                  {!shortsGrid && counts.shorts.length > shorts.length ? (
                    <button type="button" className="yt-shorts-all" onClick={() => p.setPrefs({ kind: 'shorts' })}>
                      {shorts.length} of {counts.shorts.length} · See all
                    </button>
                  ) : null}
                  {/* Full screen, swiping up and down through these Shorts like YouTube Shorts */}
                  <button type="button" className="yt-shorts-play" onClick={() => setShortsFrom(shorts[0].item.id)}>
                    <Icon name="play" size={18} /> Play all
                  </button>
                </div>
                <div className={shortsGrid ? 'yt-shorts-grid' : 'yt-shorts-row'}>
                  {gridPage.map((r) => (
                    <Tile key={r.item.id} row={r} order={shorts} actions={tileActions} picked={picked.has(r.item.id)} className="yt-short-tile">
                      {(press) => (
                        <button type="button" className="yt-short" title={r.item.title} {...press}>
                          <img src={thumbUrl(r.videoId, true)} alt="" loading="lazy" referrerPolicy="no-referrer" />
                          <span className="yt-short-title">{r.item.title}</span>
                          {r.views != null ? <span className="yt-short-views">{viewsText(r.views)}</span> : null}
                        </button>
                      )}
                    </Tile>
                  ))}
                </div>
              </div>
            ) : null}
            {shortsFrom ? <ShortsPlayer live={liveShorts} order={shortsFrom.order} startId={shortsFrom.id} onClose={() => setShortsFrom(null)} onSetRead={p.onSetRead} onDelete={p.onDelete} /> : null}
            {shortsGrid ? null : videos.length ? (
              <div className={prefs.grid ? 'yt-grid' : 'yt-list'}>
                {page.map((r) => (
                  <VideoTile key={r.item.id} row={r} grid={prefs.grid} order={videos} actions={tileActions} picked={picked.has(r.item.id)} />
                ))}
              </div>
            ) : null}
            {!all.length ? (
              <p className="yt-empty-line">
                {activeFilters ? `No ${noun}s match these filters.` : 'No videos yet. Refresh to fetch the newest.'}
                {activeFilters ? (
                  <>
                    {' '}
                    <button type="button" className="link-btn" onClick={() => p.setPrefs({ status: 'all', kind: 'all', groups: [] })}>
                      Reset filters
                    </button>
                  </>
                ) : null}
              </p>
            ) : null}
            {shown < total ? <div ref={more} className="yt-more" aria-hidden="true" /> : null}
          </div>
        </div>
      ) : (
        <div className="yt-empty">
          <Icon name="subscriptions" size={48} />
          <h2>No YouTube subscriptions yet</h2>
          <p>Your YouTube channel feeds show up here. Add a channel or import your subscriptions.</p>
          <button type="button" className="mf-btn primary" onClick={() => p.onView('channels')}>
            Add channels
          </button>
        </div>
      )}
      {editGroups ? <GroupsDialog channels={state.channels} groups={state.groups} current={state.picked} onCurrent={(groups) => p.setPrefs({ groups })} onClose={() => setEditGroups(false)} /> : null}
    </section>
  )
}

/** What a video tile can do: open (or pick, while picking), its check box, Mark watched, Save and ⋮. */
interface TileActions {
  picking: boolean
  onClick: (e: React.MouseEvent, r: VideoRow, order: VideoRow[]) => void
  onLongPress: (r: VideoRow) => void
  onCheck: (e: React.MouseEvent, r: VideoRow) => void
  onToggleRead: (r: VideoRow) => void
  onToggleSaved: (r: VideoRow) => void
  menu: (r: VideoRow) => MoreMenuEntry[]
}

/** Mark watched (check, green once watched) and Save, as on every Feeds row, then ⋮. */
function TileButtons({ row: r, actions }: { row: VideoRow; actions: TileActions }) {
  const read = !!r.item.read
  const saved = !!r.item.saved
  return (
    <span className="yt-tile-btns">
      <button
        type="button"
        className={`ir-save ir-read${read ? ' on' : ''}`}
        aria-pressed={read}
        aria-label={`${read ? 'Mark unwatched' : 'Mark watched'}: ${r.item.title}`}
        title={`${read ? 'Mark unwatched' : 'Mark watched'} (M)`}
        onClick={() => actions.onToggleRead(r)}
      >
        <Icon name={read ? 'checkCircleFilled' : 'checkCircle'} size={18} />
      </button>
      <button type="button" className={`ir-save${saved ? ' on' : ''}`} aria-pressed={saved} aria-label={`${saved ? 'Saved' : 'Save'}: ${r.item.title}`} title={`${saved ? 'Unsave' : 'Save'} (S)`} onClick={() => actions.onToggleSaved(r)}>
        <Icon name={saved ? 'bookmarkFilled' : 'bookmark'} size={18} />
      </button>
      <MoreMenu label={r.item.title ? `More for ${r.item.title}` : 'More'} entries={actions.menu(r)} />
    </span>
  )
}

/**
 * One video with Feeds' actions: a check box, tap opens it (or picks it, while picking),
 * Ctrl/Cmd/Shift-click or a long press picks it, then Mark watched, Save and ⋮. [children] gets the
 * press handlers for its main button.
 */
function Tile(p: {
  row: VideoRow
  order: VideoRow[]
  actions: TileActions
  picked: boolean
  className: string
  children: (press: React.ButtonHTMLAttributes<HTMLButtonElement>) => React.ReactNode
}) {
  const r = p.row
  const timer = useRef<number | null>(null)
  const longPressed = useRef(false)
  const cancel = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }
  const press: React.ButtonHTMLAttributes<HTMLButtonElement> = {
    'aria-pressed': p.actions.picking ? p.picked : undefined,
    onPointerDown: (e) => {
      if (e.pointerType === 'mouse') return
      longPressed.current = false
      timer.current = window.setTimeout(() => {
        longPressed.current = true
        p.actions.onLongPress(r)
      }, 500)
    },
    onPointerUp: cancel,
    onPointerLeave: cancel,
    onPointerCancel: cancel,
    onContextMenu: (e) => longPressed.current && e.preventDefault(),
    onClick: (e) => {
      if (longPressed.current) {
        longPressed.current = false
        return
      }
      p.actions.onClick(e, r, p.order)
    },
  }
  const short = p.className === 'yt-short-tile'
  return (
    <div className={`yt-tile ${p.className}${r.item.read ? ' read' : ''}${p.picked ? ' picked' : ''}`}>
      <input
        type="checkbox"
        className="yt-check yt-tile-check"
        aria-label={`Select ${r.item.title}`}
        checked={p.picked}
        onChange={() => undefined}
        onClick={(e) => {
          e.stopPropagation()
          p.actions.onCheck(e, r)
        }}
      />
      {p.children(press)}
      {short ? (
        <span className="yt-tile-more">
          <MoreMenu label={r.item.title ? `More for ${r.item.title}` : 'More'} entries={p.actions.menu(r)} />
        </span>
      ) : (
        <TileButtons row={r} actions={p.actions} />
      )}
    </div>
  )
}

export function VideoTile({ row: r, grid, order, actions, picked }: { row: VideoRow; grid: boolean; order: VideoRow[]; actions: TileActions; picked: boolean }) {
  const meta = [viewsText(r.views), ageText(r.item.sortTime)].filter(Boolean).join(' · ')
  const progress = r.progress > 0 && r.progress < 1 ? `${Math.round(r.progress * 100)}% watched` : ''
  return (
    <Tile row={r} order={order} actions={actions} picked={picked} className={grid ? 'yt-card-tile' : 'yt-row-tile'}>
      {(press) => (
        <button type="button" className={grid ? 'yt-card' : 'yt-row'} {...press}>
          <span className="yt-thumb">
            <img src={thumbUrl(r.videoId, grid)} alt="" loading="lazy" referrerPolicy="no-referrer" />
            {r.isLive ? <span className="yt-badge live">LIVE</span> : r.duration ? <span className="yt-badge">{durationText(r.duration)}</span> : null}
            {r.progress > 0 ? (
              <span className="yt-watched" aria-label={r.progress >= 1 ? 'Watched' : `${Math.round(r.progress * 100)}% watched`}>
                <span style={{ width: `${Math.max(4, r.progress * 100)}%` }} />
              </span>
            ) : null}
          </span>
          <span className="yt-text">
            {grid ? <ChannelAvatar src={r.avatar} name={r.channel} /> : null}
            <span className="yt-text-col">
              <span className="yt-title">{r.item.title}</span>
              <span className="yt-meta">{grid ? [r.channel, meta].filter(Boolean).join(' · ') : r.channel}</span>
              {grid ? null : <span className="yt-meta">{meta}</span>}
              {progress ? <span className="yt-meta yt-progress-text">{progress}</span> : null}
            </span>
          </span>
        </button>
      )}
    </Tile>
  )
}

export function ChannelAvatar({ src, name, size = 36 }: { src: string | null; name: string; size?: number }) {
  const [broken, setBroken] = useState(false)
  const style = { width: size, height: size }
  if (!src || broken)
    return (
      <span className="yt-avatar letter" style={style} aria-hidden="true">
        {(name.trim()[0] ?? '?').toUpperCase()}
      </span>
    )
  return <img className="yt-avatar" style={style} src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
}

// ---------------------------------------------------------------- groups

/** Makes `name` a folder of exactly `urls` (a new group, or one whose channels were picked again). */
async function saveGroup(channels: Channel[], oldName: string | null, name: string, urls: Set<string>) {
  const newName = name.trim()
  if (!newName) return
  // Channels left out of the group go to no folder
  for (const c of channels) if ((c.tag === oldName || c.tag === newName) && !urls.has(c.url)) await updateFeed(c.url, { tag: '' })
  for (const url of urls) await updateFeed(url, { tag: newName })
  void sync()
}

function GroupsDialog(p: { channels: Channel[]; groups: string[]; current: string[]; onCurrent: (g: string[]) => void; onClose: () => void }) {
  const [editing, setEditing] = useState<{ old: string | null; name: string; urls: Set<string> } | null>(null)
  const [filter, setFilter] = useState('')
  const counts = (g: string) => p.channels.filter((c) => c.tag === g).length
  if (editing) {
    const list = channelsShown(p.channels, filter, false, 'name').concat(channelsShown(p.channels, filter, true, 'name'))
    return (
      <Modal title={editing.old ? `Edit ${editing.old}` : 'New group'} onClose={() => setEditing(null)}>
        <label>
          Group name
          <input autoFocus value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
        </label>
        <h3 className="yt-dialog-label">Channels in this group</h3>
        <input type="search" placeholder="Search channels…" aria-label="Search channels" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <ul className="yt-pick">
          {list.map((c) => (
            <li key={c.url}>
              <label className="check">
                <input
                  type="checkbox"
                  checked={editing.urls.has(c.url)}
                  onChange={(e) => {
                    const urls = new Set(editing.urls)
                    if (e.target.checked) urls.add(c.url)
                    else urls.delete(c.url)
                    setEditing({ ...editing, urls })
                  }}
                />
                <ChannelAvatar src={c.avatar} name={c.title} size={28} />
                <span className="yt-pick-name">{c.title}</span>
                {c.tag && c.tag !== editing.old ? <span className="muted small">{c.tag}</span> : null}
              </label>
            </li>
          ))}
        </ul>
        <div className="form-actions">
          <button type="button" onClick={() => setEditing(null)}>
            Cancel
          </button>
          <button
            type="button"
            className="primary"
            disabled={!editing.name.trim()}
            onClick={async () => {
              await saveGroup(p.channels, editing.old, editing.name, editing.urls)
              if (editing.old && p.current.includes(editing.old)) p.onCurrent(p.current.map((g) => (g === editing.old ? editing.name.trim() : g)))
              setEditing(null)
            }}
          >
            {editing.old ? 'Done' : 'Create and move'}
          </button>
        </div>
      </Modal>
    )
  }
  return (
    <Modal title="Edit groups" onClose={p.onClose}>
      <p className="muted small">Groups are the folders your YouTube feeds are in, the same as in Feeds.</p>
      <ul className="yt-groups">
        {p.groups.map((g) => (
          <li key={g}>
            <span className="yt-group-name">{g}</span>
            <span className="muted small">
              {counts(g)} channel{counts(g) === 1 ? '' : 's'}
            </span>
            <IconButton icon="edit" label={`Edit ${g}`} onClick={() => setEditing({ old: g, name: g, urls: new Set(p.channels.filter((c) => c.tag === g).map((c) => c.url)) })} />
            <IconButton
              icon="delete"
              label={`Delete ${g}`}
              onClick={async () => {
                if (!(await confirmDelete({ title: 'Delete group?', itemName: g, scope: 'all-devices', extra: 'Its channels stay subscribed and move out of the group (the folder in Feeds).' }))) return
                for (const c of p.channels) if (c.tag === g) await updateFeed(c.url, { tag: '' })
                if (p.current.includes(g)) p.onCurrent(p.current.filter((x) => x !== g))
                void sync()
              }}
            />
          </li>
        ))}
      </ul>
      <div className="form-actions">
        <button type="button" onClick={() => setEditing({ old: null, name: '', urls: new Set() })}>
          New group
        </button>
        <button type="button" className="primary" onClick={p.onClose}>
          Done
        </button>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------- channel manager

const SORTS: { sort: ChannelSort; label: string }[] = [
  { sort: 'name', label: 'A–Z' },
  { sort: 'recent', label: 'Recently added' },
  { sort: 'active', label: 'Most active' },
]

/** Unsubscribe: deletes the feed, as everywhere else in Feeder (after asking). */
export async function unsubscribe(feed: Pick<Feed, 'url'>, title: string): Promise<boolean> {
  const n = await db.items.where('feedUrl').equals(feed.url).count()
  if (!(await confirmDelete({ title: 'Unsubscribe from channel?', itemName: title, scope: 'all-devices', confirmLabel: 'Unsubscribe', extra: `Its feed and ${itemCount(n, 'video')} are deleted too.` }))) return false
  await noteFeedsDeleted([feed.url])
  await deleteFeeds([feed.url])
  void sync()
  return true
}

/** Subscribes to a channel given as a link, @handle or channel id: adds its feed. Returns a message. */
export async function subscribe(input: string, tag: string): Promise<string> {
  const url = channelInputToUrl(input)
  if (!url) return "Couldn't find a YouTube channel there"
  if (url.includes('/feeds/videos.xml') && (await db.feeds.get(url))) return 'You already follow this channel'
  try {
    const before = await db.feeds.count()
    await addFeed(url, tag)
    void sync()
    return (await db.feeds.count()) > before ? "Subscribed: the channel's videos are on their way" : 'You already follow this channel'
  } catch {
    return "Couldn't find a YouTube channel there"
  }
}

function ChannelManager(p: { channels: Channel[]; groups: string[]; prefs: TabPrefs; setPrefs: (p: Partial<TabPrefs>) => void; onBack: () => void; toast: (m: string) => void }) {
  const [music, setMusic] = useState(false)
  const [query, setQuery] = useState('')
  const [adding, setAdding] = useState(false)
  const [moving, setMoving] = useState<Channel | null>(null)
  const list = channelsShown(p.channels, query, music, p.prefs.sort)
  const videoCount = p.channels.filter((c) => !c.music).length
  const musicCount = p.channels.length - videoCount
  const sortLabel = SORTS.find((s) => s.sort === p.prefs.sort)!.label
  return (
    <section className="manage-pane yt-page yt-manager" aria-label="Manage subscriptions">
      <div className="yt-head">
        <IconButton icon="back" label="Back to subscriptions" onClick={p.onBack} />
        <h1>Manage subscriptions</h1>
        <span className="yt-head-actions">
          <button type="button" className="mf-btn primary" aria-label="Import or add" title="Import or add channels" onClick={() => setAdding(true)}>
            <Icon name="add" size={18} /> <span className="yt-btn-text">Import or add</span>
          </button>
        </span>
      </div>
      <div className="segmented yt-seg" role="radiogroup" aria-label="Kind of subscriptions">
        <button type="button" role="radio" aria-checked={!music} className={`seg${!music ? ' on' : ''}`} onClick={() => setMusic(false)}>
          <Icon name="subscriptions" size={18} /> Video <span className="yt-seg-count">{videoCount}</span>
        </button>
        <button type="button" role="radio" aria-checked={music} className={`seg${music ? ' on' : ''}`} onClick={() => setMusic(true)}>
          <Icon name="musicNote" size={18} /> Music <span className="yt-seg-count">{musicCount}</span>
        </button>
      </div>
      <div className="yt-manager-tools">
        <div className="yt-search">
          <Icon name="search" size={18} />
          <input type="search" placeholder="Search subscriptions…" aria-label="Search subscriptions" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <MoreMenu
          label={`Sort: ${sortLabel}`}
          pill={sortLabel}
          entries={SORTS.map((s) => ({ icon: 'sort', label: s.label, checked: p.prefs.sort === s.sort, onClick: () => p.setPrefs({ sort: s.sort }) }))}
        />
      </div>
      <p className="yt-status">
        {list.length} {music ? 'music' : 'video'} channel{list.length === 1 ? '' : 's'}
      </p>
      <ul className="yt-channels">
        {list.map((c) => (
          <li key={c.url} className="yt-channel">
            <ChannelAvatar src={c.avatar} name={c.title} size={44} />
            <span className="yt-channel-text">
              <span className="yt-channel-name">{c.title}</span>
              <span className="yt-meta">{[c.tag, `${c.recentCount} video${c.recentCount === 1 ? '' : 's'} in 30 days`].filter(Boolean).join(' · ')}</span>
            </span>
            <MoreMenu
              label={`Subscribed to ${c.title}`}
              pill="Subscribed"
              entries={[
                { icon: 'folder', label: 'Move to group', onClick: () => setMoving(c) },
                c.music
                  ? { icon: 'subscriptions', label: 'Move to video subscriptions', onClick: () => void updateFeed(c.url, { youtubeMusic: false }).then(sync) }
                  : { icon: 'musicNote', label: 'Move to music subscriptions', onClick: () => void updateFeed(c.url, { youtubeMusic: true }).then(sync) },
                'separator',
                { icon: 'delete', label: 'Unsubscribe', danger: true, onClick: () => void unsubscribe(c.feed, c.title).then((ok) => ok && p.toast(`Unsubscribed from ${c.title}`)) },
              ]}
            />
          </li>
        ))}
      </ul>
      {!list.length ? <p className="yt-empty-line">{query ? 'No channels match.' : music ? 'No music channels. Move a channel here from its Subscribed menu.' : 'No channels yet.'}</p> : null}
      {adding ? <AddChannelsDialog group={p.prefs.groups.length === 1 && p.groups.includes(p.prefs.groups[0]) ? p.prefs.groups[0] : null} onClose={() => setAdding(false)} toast={p.toast} /> : null}
      {moving ? <MoveToGroupDialog channel={moving} groups={p.groups} onClose={() => setMoving(null)} /> : null}
    </section>
  )
}

function MoveToGroupDialog({ channel, groups, onClose }: { channel: Channel; groups: string[]; onClose: () => void }) {
  const [name, setName] = useState('')
  const move = async (tag: string) => {
    await updateFeed(channel.url, { tag })
    void sync()
    onClose()
  }
  return (
    <Modal title={`Move ${channel.title} to group`} onClose={onClose}>
      <ul className="yt-groups pick">
        {['', ...groups].map((g) => (
          <li key={g}>
            <button type="button" className={`yt-group-btn${channel.tag === g ? ' on' : ''}`} onClick={() => void move(g)}>
              <Icon name={g ? 'folder' : 'close'} size={20} />
              <span>{g || 'No group'}</span>
              {channel.tag === g ? <Icon name="check" size={18} /> : null}
            </button>
          </li>
        ))}
      </ul>
      <form
        className="yt-inline-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim()) void move(name.trim())
        }}
      >
        <input placeholder="New group" aria-label="New group name" value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit" disabled={!name.trim()}>
          Create and move
        </button>
      </form>
    </Modal>
  )
}

function AddChannelsDialog({ group, onClose, toast }: { group: string | null; onClose: () => void; toast: (m: string) => void }) {
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const onFile = async (file: File) => {
    setBusy(true)
    try {
      const text = await file.text()
      if (text.trimStart().startsWith('<')) {
        const n = await importOpml(text)
        toast(n ? `Importing ${n} feed${n === 1 ? '' : 's'}…` : 'No new feeds in that file')
        onClose()
        void refreshFeeds().then(sync)
        return
      }
      const rows = parseTakeoutCsv(text)
      if (!rows.length) return toast("Couldn't read that file")
      const added: string[] = []
      for (const r of rows) {
        const url = channelFeedUrl(r.id)
        if (await db.feeds.get(url)) continue
        await db.feeds.put(newFeed(url, { title: r.title ?? url, tag: group ?? '' }))
        added.push(url)
      }
      toast(added.length ? `Subscribed to ${added.length} channel${added.length === 1 ? '' : 's'}` : 'You already follow all of them')
      onClose()
      if (added.length) void refreshFeeds(added).then(sync)
    } catch {
      toast("Couldn't read that file")
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title="Import or add" onClose={onClose}>
      <form
        className="yt-add-form"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!input.trim()) return
          setBusy(true)
          const msg = await subscribe(input, group ?? '')
          setBusy(false)
          toast(msg)
          if (msg.startsWith('Subscribed')) onClose()
        }}
      >
        <label>
          Add a channel
          <input autoFocus placeholder="Channel link or @handle" value={input} onChange={(e) => setInput(e.target.value)} disabled={busy} />
        </label>
        <div className="form-actions">
          <button type="submit" className="primary" disabled={busy || !input.trim()}>
            {busy ? 'Adding…' : 'Subscribe'}
          </button>
        </div>
      </form>
      <h3 className="yt-dialog-label">Import</h3>
      <p className="muted small">An OPML file from another reader, or subscriptions.csv from Google Takeout (YouTube and YouTube Music › subscriptions). Each channel becomes a feed{group ? ` in ${group}` : ''}.</p>
      <label className="file-btn">
        Import OPML or subscriptions.csv
        <input type="file" accept=".opml,.xml,.csv,text/xml,text/csv" disabled={busy} onChange={(e) => e.target.files?.[0] && void onFile(e.target.files[0])} />
      </label>
    </Modal>
  )
}
