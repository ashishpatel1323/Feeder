/**
 * The one row for an article, podcast episode or YouTube video, used by every list of items: the
 * article list and Saved, playlists, Downloads. Thumbnail on the left with the length (and how far
 * you got) on it, a type badge, and the same labeled buttons everywhere: Read/Play/Watch, Save,
 * Playlist, Mark read, Delete. A page adds its own buttons after those (extras).
 */
import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { TileImage } from './TileImage'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, feedDisplayTitle, getKv, hideItems, unhideItems, type Feed, type Item } from '../lib/db'
import { proxiedUrl } from '../lib/api'
import { FEED_KINDS_KEY, type FeedKind } from '../lib/home'
import { knownDurations } from '../lib/downloads'
import { itemFacts, type ItemFacts } from '../lib/itemview'
import { makeContext, type ItemKind, type PlaylistContext } from '../lib/playlists'
import { playQueue, useQueue } from '../lib/playqueue'
import { isShared, siteOf } from '../lib/share'
import { syncNow } from '../lib/sync2'
import type { Toast } from '../lib/toast'
import { openAddToPlaylist } from './AddToPlaylist'
import { Icon, type IconName } from './Icon'
import { MoreMenu, type MoreMenuEntry } from './MoreMenu'

/** Everything a row needs to know besides the item itself (feed kinds, play positions, lengths), kept live. */
export function usePlaylistContext(feeds: Map<string, Feed>, rate: number): PlaylistContext {
  const feedKinds = useLiveQuery(() => getKv<Record<string, FeedKind>>(FEED_KINDS_KEY, {}), []) ?? {}
  const positions = useLiveQuery(() => db.videoPos.toArray(), []) ?? []
  return useMemo(
    () => makeContext({ feeds, feedKinds, positions: new Map(positions.map((p) => [p.id, p])), videoDurations: knownDurations(), rate }),
    [feeds, feedKinds, positions, rate],
  )
}

/** Type, length and button words for one item, outside a list (reader, Flip). */
export function useItemFacts(item: Item, feeds: Map<string, Feed> | Feed | undefined): ItemFacts {
  const map = useMemo(() => (feeds instanceof Map ? feeds : new Map(feeds ? [[feeds.url, feeds]] : [])), [feeds])
  return itemFacts(item, usePlaylistContext(map, 1))
}

export const KIND_ICONS: Record<ItemKind, IconName> = { article: 'article', podcast: 'headphones', youtube: 'play' }

/** "Article", "Podcast" or "Video", with its icon. */
export function TypeBadge({ kind, label }: { kind: ItemKind; label: string }) {
  return (
    <span className={`ty k-${kind}`}>
      <Icon name={KIND_ICONS[kind]} size={12} />
      {label}
    </span>
  )
}

export function relativeTime(ms: number): string {
  const diff = Date.now() - ms
  const min = Math.round(diff / 60000)
  if (min < 1) return 'now'
  if (min < 60) return `${min}m`
  const h = Math.round(min / 60)
  if (h < 24) return `${h}h`
  const d = Math.round(h / 24)
  if (d < 7) return `${d}d`
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

/** Left thumbnail: the item's picture (or its type icon), the length, and a progress line. */
export function ItemThumb({ item, facts, overlay }: { item: Item; facts: ItemFacts; overlay?: ReactNode }) {
  const [broken, setBroken] = useState(false)
  const src = item.imageUrl && !broken ? (item.imageUrl.startsWith('http://') ? proxiedUrl(item.imageUrl) : item.imageUrl) : null
  return (
    <span className={`ir-thumb k-${facts.kind}`} aria-hidden="true">
      {src ? <TileImage src={src} width={400} onError={() => setBroken(true)} /> : <Icon name={KIND_ICONS[facts.kind]} size={26} />}
      {overlay}
      {facts.badge ? <span className="ir-len">{facts.badge}</span> : null}
      {facts.progress != null ? (
        <span className="ir-prog">
          <i style={{ width: `${Math.round(facts.progress * 100)}%` }} />
        </span>
      ) : null}
    </span>
  )
}

/** Toggles Saved, synced like the reader's Save button. */
export const toggleSaved = (item: Item) => db.items.update(item.id, { saved: item.saved ? 0 : 1, readSynced: 0 })

/** Mark read or unread on every device. */
export async function setItemRead(item: Item, read: boolean) {
  await db.items.update(item.id, { read: read ? 1 : 0, readTime: read ? Date.now() : null, readSynced: 0 })
  syncNow().catch(() => undefined)
}

/** Deletes for good on every device, with Undo. */
export async function deleteItemWithUndo(item: Item, toast: Toast) {
  await hideItems([item.id])
  syncNow().catch(() => undefined)
  toast('Article deleted', { label: 'Undo', run: () => void unhideItems([item]).then(() => syncNow().catch(() => undefined)) })
}

/** Plays an episode in the bottom player; a second press pauses or resumes it. */
export function playOrToggle(item: Item, feedTitle: string) {
  if (playQueue.currentId === item.id) playQueue.toggle()
  else playQueue.start([item.id], { name: feedTitle || 'Up next' })
}

interface RowProps {
  item: Item
  feed: Feed | undefined
  ctx: PlaylistContext
  /** Opens the item (title, thumbnail, or a click on the row). Gets the click for Shift/Ctrl picking. */
  onOpen: (e: MouseEvent) => void
  /** The main button. Default: articles and videos open, episodes play in the bottom player. */
  onPrimary?: () => void
  primaryLabel?: string
  primaryIcon?: IconName
  onSetRead?: (read: boolean) => void
  onDelete: () => void
  onOpenFeed?: (url: string) => void
  /** Before the thumbnail: a drag handle or a number. */
  leading?: ReactNode
  /** On the thumbnail: "Playing", a download percent. */
  thumbOverlay?: ReactNode
  /** Page buttons after the shared five. */
  extras?: ReactNode
  /** More entries for the row's ⋮ menu, before Delete (Downloads: Move to Player) */
  moreEntries?: MoreMenuEntry[]
  /** More meta (size of a download, "needs download"). */
  metaExtra?: ReactNode
  snippetLines?: number
  /** Shown instead of the feed's snippet (global search: the line that matched, words marked). */
  snippet?: ReactNode
  /** Shown instead of the plain title (global search: the title with the words marked). */
  titleNode?: ReactNode
  inPlaylist?: boolean
  className?: string
  selected?: boolean
  picked?: boolean
  onContextMenu?: (e: MouseEvent) => void
  rowProps?: React.HTMLAttributes<HTMLDivElement>
  /**
   * Touch swipe as on Android: toward the end saves or unsaves, toward the start marks read or
   * unread. false = off for now (a drag, a selection) while keeping the same DOM, so a native drag
   * that turns it off is not cut short; undefined = no swipe on this list.
   */
  swipe?: boolean
}

/** How far (share of the row's width) a swipe must go to act, as on Android (a quarter of the screen). */
const SWIPE_SHARE = 0.25

/**
 * Touch swipe on a row (phones and tablets): the row slides over a band that says what letting go
 * does. Mouse and pen keep clicks, drags and text selection.
 */
function useRowSwipe(enabled: boolean, onRead: () => void, onSave: () => void) {
  const [dx, setDx] = useState(0)
  const [rtl, setRtl] = useState(false)
  const start = useRef<{ x: number; y: number; id: number; w: number; on: boolean } | null>(null)
  const swiped = useRef(false)
  // Turned off mid-gesture (a drag, a selection): drop it so it can't come back later
  useEffect(() => {
    if (enabled) return
    start.current = null
    setDx(0)
  }, [enabled])
  // Toward the end of the line saves (right, or left in right-to-left languages)
  const toSave = dx !== 0 && dx > 0 !== rtl
  if (!enabled) return { dx: 0, toSave: false, handlers: {} as React.HTMLAttributes<HTMLDivElement> }
  const end = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = start.current
    if (!s || s.id !== e.pointerId) return
    start.current = null
    if (!s.on) return
    const d = e.clientX - s.x
    setDx(0)
    swiped.current = true
    window.setTimeout(() => (swiped.current = false), 0)
    if (Math.abs(d) < s.w * SWIPE_SHARE) return
    if (d > 0 !== rtl) onSave()
    else onRead()
  }
  const handlers: React.HTMLAttributes<HTMLDivElement> = {
    onPointerDown: (e) => {
      if (start.current || e.pointerType !== 'touch' || (e.target as HTMLElement).closest('.ir-trail, .ir-acts')) return
      setRtl(getComputedStyle(e.currentTarget).direction === 'rtl')
      start.current = { x: e.clientX, y: e.clientY, id: e.pointerId, w: e.currentTarget.offsetWidth, on: false }
    },
    onPointerMove: (e) => {
      const s = start.current
      if (!s || s.id !== e.pointerId) return
      const x = e.clientX - s.x
      const y = e.clientY - s.y
      if (!s.on) {
        // Up and down scrolls the list; only a mostly sideways move becomes a swipe
        if (Math.abs(y) > 10 && Math.abs(y) >= Math.abs(x)) {
          start.current = null
          return
        }
        if (Math.abs(x) < 12 || Math.abs(x) < Math.abs(y) * 1.5) return
        s.on = true
        e.currentTarget.setPointerCapture(e.pointerId)
      }
      setDx(Math.max(-s.w / 2, Math.min(s.w / 2, x)))
    },
    onPointerUp: end,
    onPointerCancel: (e) => {
      if (start.current?.id !== e.pointerId) return
      start.current = null
      setDx(0)
    },
    // A swipe is not a tap on the row
    onClickCapture: (e) => {
      if (swiped.current) {
        e.stopPropagation()
        e.preventDefault()
      }
    },
  }
  return { dx, toSave, handlers }
}

export function ItemRow(p: RowProps) {
  const { item } = p
  const facts = itemFacts(item, p.ctx)
  const queue = useQueue()
  const feedTitle = feedDisplayTitle(p.feed)
  const playingHere = queue.ids[queue.index] === item.id && queue.status === 'playing'
  const stop = (e: MouseEvent) => e.stopPropagation()
  const primary = () => {
    if (p.onPrimary) return p.onPrimary()
    if (facts.kind === 'podcast') playOrToggle(item, feedTitle)
    else p.onOpen({ stopPropagation() {}, preventDefault() {} } as MouseEvent)
  }
  const primaryLabel = p.primaryLabel ?? (facts.kind === 'podcast' && playingHere ? 'Pause' : facts.primaryLabel)
  const primaryIcon: IconName = p.primaryIcon ?? (primaryLabel === 'Pause' ? 'pause' : facts.kind === 'article' ? 'article' : 'play')
  const trail = useRef<HTMLSpanElement>(null)
  const setRead = (read: boolean) => (p.onSetRead ? p.onSetRead(read) : void setItemRead(item, read))
  const { dx, toSave, handlers } = useRowSwipe(!!p.swipe, () => setRead(!item.read), () => void toggleSaved(item))
  const row = (
    <div
      {...p.rowProps}
      className={`row ir${item.read ? ' read' : ''}${p.selected ? ' selected' : ''}${p.picked ? ' picked' : ''}${playingHere ? ' playing' : ''}${dx ? ' swiping' : ''}${p.className ? ` ${p.className}` : ''}`}
      style={dx ? { transform: `translateX(${dx}px)` } : undefined}
      onClick={p.onOpen}
      onContextMenu={p.onContextMenu}
    >
      <div className="ir-top">
      {p.leading}
      <button type="button" className="ir-thumb-btn" tabIndex={-1} onClick={(e) => (stop(e), p.onOpen(e))} aria-label={`Open ${item.title}`}>
        <ItemThumb item={item} facts={facts} overlay={p.thumbOverlay} />
      </button>
      <div className="ir-main row-main">
        <button type="button" className="row-title ir-title" onClick={(e) => (stop(e), p.onOpen(e))}>
          {p.titleNode ?? (item.title || '(no title)')}
        </button>
        <div className="row-meta">
          <TypeBadge kind={facts.kind} label={facts.kindLabel} />
          {facts.percentText ? <span className="row-percent">{facts.percentText}</span> : null}
          {isShared(item) ? (
            <span className="row-feed shared" title="Added by sharing a link">
              {siteOf(item.link) || 'Shared link'}
            </span>
          ) : p.onOpenFeed ? (
            <button type="button" className="row-feed" title="Open this feed's page: stats and settings" onClick={(e) => (stop(e), p.onOpenFeed!(item.feedUrl))}>
              {feedTitle}
            </button>
          ) : (
            <span className="row-feed">{feedTitle}</span>
          )}
          <span>{relativeTime(item.sortTime)}</span>
          {facts.lengthText ? <span>{facts.lengthText}</span> : null}
          {item.offlineAt || item.offlineVideo ? (
            <span className="row-offline" title={item.offlineVideo ? 'Saved for offline watching' : 'Saved for offline reading'}>
              <Icon name="download" size={14} /> Offline
            </span>
          ) : null}
          {p.metaExtra}
        </div>
        {p.snippet ? (
          <div className="row-snippet" style={{ WebkitLineClamp: p.snippetLines ?? 2 }}>
            {p.snippet}
          </div>
        ) : p.snippetLines && item.snippet ? (
          <div className="row-snippet" style={{ WebkitLineClamp: p.snippetLines }}>
            {item.snippet}
          </div>
        ) : null}
      </div>
      {/* Material 3 list row: at most one action (Play/Pause for episodes and videos), the rest in ⋮ */}
      <span className="ir-trail" ref={trail} onClick={stop} onPointerDown={stop}>
        {facts.kind !== 'article' ? (
          <button type="button" className="ir-play" title={primaryLabel} aria-label={`${primaryLabel}: ${item.title}`} onClick={primary}>
            <Icon name={primaryIcon} size={22} />
          </button>
        ) : null}
        <MoreMenu
          label={item.title ? `More for ${item.title}` : 'More'}
          entries={[
            { icon: item.saved ? 'bookmarkFilled' : 'bookmark', label: item.saved ? 'Saved' : 'Save', checked: !!item.saved, onClick: () => void toggleSaved(item) },
            { icon: 'playlistAdd', label: p.inPlaylist ? 'In playlist: add to another' : 'Add to playlist', onClick: () => trail.current && openAddToPlaylist([item.id], item.title, trail.current) },
            { icon: item.read ? 'unread' : 'read', label: facts.readLabel, onClick: () => setRead(!item.read) },
            ...(p.moreEntries ?? []),
            'separator',
            { icon: 'delete', label: 'Delete', onClick: p.onDelete, danger: true },
          ]}
        />
      </span>
      </div>
        {p.extras ? (
          <div className="ir-acts" onClick={stop} onPointerDown={stop}>
            {p.extras}
          </div>
        ) : null}
    </div>
  )
  if (p.swipe === undefined) return row
  const saving = toSave
  return (
    <div className={`ir-swipe${dx ? (saving ? ' to-save' : ' to-read') : ''}`} {...handlers}>
      {dx ? (
        <div className="ir-swipe-band" aria-hidden="true">
          <Icon name={saving ? (item.saved ? 'bookmark' : 'bookmarkFilled') : item.read ? 'unread' : 'read'} size={20} />
          {saving ? (item.saved ? 'Unsave' : 'Save') : facts.readLabel}
        </div>
      ) : null}
      {row}
    </div>
  )
}
