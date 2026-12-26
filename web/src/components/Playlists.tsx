import { useEffect, useMemo, useRef, useState, type ReactNode, type PointerEvent as ReactPointerEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { copyLink } from '../lib/links'
import { TileImage } from './TileImage'
import { useLiveQuery } from 'dexie-react-hooks'
import { feedDisplayTitle, sortFolders, type Feed, type Item } from '../lib/db'
import { proxiedUrl } from '../lib/api'
import {
  deletePlaylist,
  describeRules,
  EMPTY_RULES,
  formatTotal,
  ITEM_KIND_LABELS,
  ITEM_KINDS,
  kindOf,
  loadPlaylists,
  seedPlaylists,
  matchesRules,
  moveId,
  moveItem,
  orderPlaylists,
  setPlaylistOrder,
  newPlaylist,
  PLAY_STATUS_LABELS,
  PLAY_STATUSES,
  PLAYLIST_COLORS,
  PLAYLIST_ICONS,
  PLAYLIST_SORTS,
  playlistItems,
  removeFromPlaylist,
  restorePlaylists,
  savePlaylist,
  SORT_LABELS,
  totalSeconds,
  WITHIN_CHOICES,
  withinLabel,
  type Playlist,
  type PlaylistContext,
  type SmartRules,
} from '../lib/playlists'
import { playQueue, useQueue } from '../lib/playqueue'
import { BATCH_SIZE as PREPARE_BATCH, playlistAudio, type PlaylistAudioState } from '../lib/playlistAudio'
import { readAloud } from '../lib/readaloud'
import { saveVideo, useVideoSavingAvailable } from '../lib/offline'
import { articleVideoId } from '../lib/youtube'
import { Icon, IconButton } from './Icon'
import { useSettings } from '../lib/settings'
import { deleteItemWithUndo, ItemRow, setItemRead, usePlaylistContext } from './ItemRow'
import { dateBucketKey, dateLabel } from '../lib/listquery'
import { MoreMenu } from './MoreMenu'
import { BriefCard } from './BriefCard'
import { briefItems, isPending, requestBrief, useBriefs } from '../lib/briefs'
import { deviceName } from '../lib/device'
import { confirmDelete } from '../lib/confirmDelete'
import { markPlaylistSeen } from '../lib/homeBooks'

export { usePlaylistContext }

type Toast = (msg: string, action?: { label: string; run: () => void }) => void

interface Props {
  /** null = the list of playlists, else one playlist's page. */
  playlistId: string | null
  items: Item[]
  feeds: Map<string, Feed>
  readRate: number
  onRoute: (id: string | null) => void
  onOpenArticle: (id: string, order: string[]) => void
  /** Opens Catch up on the unread ones of these items. */
  onCatchUp: (order: string[]) => void
  onMenu?: () => void
  onBack: () => void
  toast: Toast
}

export function usePlaylists(): Playlist[] {
  useEffect(() => void seedPlaylists().catch(() => undefined), [])
  return useLiveQuery(() => loadPlaylists(), []) ?? []
}

function Tile({ pl, size = 44, art = [] }: { pl: Pick<Playlist, 'icon' | 'color'>; size?: number; /** First items' pictures: one fills the tile, four make a collage */ art?: string[] }) {
  return (
    <span className={`pl-tile${art.length >= 4 ? ' collage' : ''}`} style={{ background: pl.color, width: size, height: size, fontSize: size * 0.45 }} aria-hidden="true">
      {art.length >= 4 ? art.slice(0, 4).map((u, i) => <TileImage key={i} src={u} width={200} />) : art.length ? <TileImage src={art[0]} width={400} /> : pl.icon}
    </span>
  )
}

/** The first items' pictures (or their feed's), for a playlist's tile. */
function playlistArt(items: Item[], feeds: Map<string, Feed>): string[] {
  const out: string[] = []
  for (const it of items) {
    const u = it.imageUrl || feeds.get(it.feedUrl)?.imageUrl
    if (u && !out.includes(u)) out.push(u.startsWith('http://') ? proxiedUrl(u) : u)
    if (out.length === 4) break
  }
  return out
}

/** Plays [its] (the playlist's items, in order) as a queue, shuffled or from [start]. Home's Play too. */
export function playPlaylist(pl: Playlist, its: Item[], toast: Toast, start = 0, shuffle = false) {
  let ids = its.map((i) => i.id)
  if (!ids.length) return toast(`${pl.name} has nothing to play right now`)
  if (shuffle) {
    ids = [...ids]
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[ids[i], ids[j]] = [ids[j], ids[i]]
    }
  }
  playQueue.start(ids, { name: pl.name, playlistId: pl.id, start })
}

/**
 * Morning brief and "Get next 20 articles ready offline" for one playlist, shared by its page's ⋮
 * menu and Home's playlist rows.
 */
export function usePlaylistActions(pl: Playlist, its: Item[], ctx: PlaylistContext, feeds: Map<string, Feed>, toast: Toast) {
  const q = useQueue()
  const brief = useBriefs()[pl.id]
  // A brief covers the text articles (podcasts and videos have no text to read)
  const articles = its.filter((i) => kindOf(i, ctx) === 'article')
  const askBrief = () => {
    const items = briefItems(articles, (a) => {
      const f = feeds.get(a.feedUrl)
      return f ? feedDisplayTitle(f) : ''
    })
    void requestBrief(pl.id, pl.name, items, deviceName())
    toast(`Asked your Mac for a morning brief of ${items.length} article${items.length === 1 ? '' : 's'}. It shows here when Claude is done.`)
  }
  // The next text articles: after the one playing when this playlist plays, else from the top
  const toPrepare = (() => {
    const order = q.playlistId === pl.id && q.ids.length ? q.ids.slice(q.index + 1).map((id) => its.find((i) => i.id === id)).filter((i): i is Item => !!i) : its
    return order.filter((i) => kindOf(i, ctx) === 'article').slice(0, PREPARE_BATCH)
  })()
  const prepare = () => {
    if (!playlistAudio.supported(readAloud.voiceURI)) {
      toast('Getting articles ready offline needs the natural voice. Pick one under Settings › Read aloud.')
      return
    }
    void playlistAudio.start(pl.id, toPrepare.map((i) => i.id), readAloud.voiceURI, readAloud.kokoroGpu)
    toast(`Getting ${toPrepare.length} article${toPrepare.length === 1 ? '' : 's'} ready offline. Keep Feeder open while it works.`)
  }
  return {
    brief,
    briefEntry: { icon: 'voice' as const, label: brief?.v.s === 'done' ? 'New morning brief' : 'Morning brief', onClick: askBrief, hidden: !articles.length || isPending(brief?.v) },
    prepareEntry: { icon: 'headphones' as const, label: `Get next ${toPrepare.length} article${toPrepare.length === 1 ? '' : 's'} ready offline`, onClick: prepare, hidden: !toPrepare.length },
  }
}

export function PlaylistsPage(p: Props) {
  const lists = usePlaylists()
  const ctx = usePlaylistContext(p.feeds, p.readRate)
  const byId = useMemo(() => new Map(p.items.map((i) => [i.id, i])), [p.items])
  const [editing, setEditing] = useState<Playlist | null>(null)
  const current = p.playlistId ? lists.find((l) => l.id === p.playlistId) : null

  const play = (pl: Playlist, start = 0, shuffle = false) => playPlaylist(pl, playlistItems(pl, p.items, ctx, byId), p.toast, start, shuffle)

  const remove = async (pl: Playlist) => {
    if (!(await confirmDelete({ title: 'Delete playlist?', itemName: pl.name, scope: 'all-devices', extra: 'The articles and episodes in it stay in Feeder.' }))) return
    const before = lists
    await deletePlaylist(pl.id)
    p.onRoute(null)
    p.toast(`Deleted ${pl.name}`, { label: 'Undo', run: () => void restorePlaylists(before) })
  }

  return (
    <section className="manage-pane pl-page" aria-label="Playlists">
      <div className="mf-page">
        {current ? (
          <PlaylistDetail
            pl={current}
            items={p.items}
            byId={byId}
            feeds={p.feeds}
            ctx={ctx}
            onBack={() => p.onRoute(null)}
            onMenu={p.onMenu}
            onPlay={(start, shuffle) => play(current, start, shuffle)}
            onEdit={() => setEditing(current)}
            onDelete={() => void remove(current)}
            onCatchUp={() => {
              const ids = playlistItems(current, p.items, ctx, byId).map((i) => i.id)
              if (!ids.length) return p.toast(`${current.name} has nothing to catch up on right now`)
              p.onCatchUp(ids)
            }}
            onOpenArticle={p.onOpenArticle}
            toast={p.toast}
          />
        ) : (
          <PlaylistIndex
            lists={lists}
            items={p.items}
            byId={byId}
            ctx={ctx}
            onOpen={(id) => p.onRoute(id)}
            onPlay={(pl) => play(pl)}
            onNew={(smart) => setEditing(newPlaylist({ name: smart ? 'New smart playlist' : 'New playlist', smart }, lists))}
            onMenu={p.onMenu}
            onBack={p.onBack}
          />
        )}
      </div>
      {editing ? (
        <PlaylistEditor
          initial={editing}
          isNew={!lists.some((l) => l.id === editing.id)}
          items={p.items}
          feeds={p.feeds}
          ctx={ctx}
          onCancel={() => setEditing(null)}
          onSave={async (pl, isNew) => {
            await savePlaylist(pl)
            setEditing(null)
            if (isNew) p.onRoute(pl.id)
            p.toast(isNew ? `Created ${pl.name}` : 'Playlist saved')
          }}
        />
      ) : null}
    </section>
  )
}

function PlaylistIndex(p: {
  lists: Playlist[]
  items: Item[]
  byId: Map<string, Item>
  ctx: PlaylistContext
  onOpen: (id: string) => void
  onPlay: (pl: Playlist) => void
  onNew: (smart: boolean) => void
  onMenu?: () => void
  onBack: () => void
}) {
  const q = useQueue()
  // While dragging: the order shown, saved when the drag ends
  const [order, setOrder] = useState<string[] | null>(null)
  const [dragging, setDragging] = useState<string | null>(null)
  const drag = useRef<{ id: string; y: number; rowH: number; from: number; ids: string[] } | null>(null)
  const lists = order ? orderPlaylists(p.lists, order) : p.lists
  const ids = lists.map((l) => l.id)
  // The saved order arrived (from this drag or another device): show it instead of the drag copy
  const storedKey = p.lists.map((l) => l.id).join('\n')
  useEffect(() => {
    if (!drag.current) setOrder(null)
  }, [storedKey])

  const commit = (next: string[]) => {
    setOrder(next)
    if (next.join('\n') !== storedKey) void setPlaylistOrder(next)
  }
  const onGripDown = (e: ReactPointerEvent<HTMLButtonElement>, id: string) => {
    if (e.button !== 0) return
    const row = e.currentTarget.closest('li')
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { id, y: e.clientY, rowH: row?.getBoundingClientRect().height || 64, from: ids.indexOf(id), ids }
    setDragging(id)
  }
  const onGripMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = drag.current
    if (!d) return
    const to = Math.max(0, Math.min(d.ids.length - 1, d.from + Math.round((e.clientY - d.y) / d.rowH)))
    const next = moveId(d.ids, d.id, to)
    if (next.join('\n') !== ids.join('\n')) setOrder(next)
  }
  const onGripUp = () => {
    const d = drag.current
    drag.current = null
    setDragging(null)
    if (d) commit(ids)
  }
  // A drag that changed nothing leaves no copy behind
  useEffect(() => {
    if (!dragging && order && order.join('\n') === storedKey) setOrder(null)
  }, [dragging, order, storedKey])
  const onGripKey = (e: ReactKeyboardEvent, id: string) => {
    const by = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
    if (!by) return
    e.preventDefault()
    const at = ids.indexOf(id)
    if (at + by < 0 || at + by >= ids.length) return
    commit(moveId(ids, id, at + by))
  }

  const row = (pl: Playlist) => {
    const its = playlistItems(pl, p.items, p.ctx, p.byId)
    const t = totalSeconds(its, p.ctx)
    const playingThis = q.playlistId === pl.id && q.kind
    return (
      <li key={pl.id} className={`pl-row${dragging === pl.id ? ' dragging' : ''}`}>
        {lists.length > 1 ? (
          <button
            type="button"
            className="pl-grip"
            aria-label={`Move ${pl.name}`}
            title="Drag to reorder (or use the arrow keys)"
            onPointerDown={(e) => onGripDown(e, pl.id)}
            onPointerMove={onGripMove}
            onPointerUp={onGripUp}
            onPointerCancel={onGripUp}
            onKeyDown={(e) => onGripKey(e, pl.id)}
          >
            <Icon name="dragHandle" size={20} />
          </button>
        ) : null}
        <button className="pl-row-main" onClick={() => p.onOpen(pl.id)}>
          <Tile pl={pl} art={playlistArt(its, p.ctx.feeds)} />
          <span className="pl-row-text">
            <span className="pl-row-name">{pl.name}</span>
            <span className="pl-row-meta">
              {pl.smart ? 'Smart' : 'Manual'} · {its.length} {its.length === 1 ? 'item' : 'items'}
              {t.seconds ? ` · ${formatTotal(t.seconds)}` : ''}
              {playingThis ? ' · playing now' : ''}
            </span>
          </span>
        </button>
        <button className="pl-play" onClick={() => p.onPlay(pl)} aria-label={`Play ${pl.name}`} title={`Play ${pl.name}`} disabled={!its.length}>
          <Icon name="play" size={22} />
          <span>Play</span>
        </button>
      </li>
    )
  }
  return (
    <>
      <div className="mf-head">
        <span className="only-narrow">
          {p.onMenu ? <IconButton icon="menu" label="Feeds and folders" onClick={p.onMenu} /> : null}
        </span>
        <h1>Playlists</h1>
        <span className="mf-meta">Listen while you drive: podcasts play as audio, articles are read aloud</span>
        <span className="mf-sp" />
        <button className="mf-btn" onClick={() => p.onNew(true)}>
          <Icon name="bolt" size={18} />
          <span>New smart playlist</span>
        </button>
        <button className="mf-btn primary" onClick={() => p.onNew(false)}>
          <Icon name="add" size={18} />
          <span>New playlist</span>
        </button>
      </div>
      {lists.length ? (
        <>
          {lists.length > 1 ? <p className="pl-order-hint">Drag the handle to reorder. Home, the sidebar, Add to playlist and the car follow this order on every device.</p> : null}
          <ul className="pl-list">{lists.map(row)}</ul>
        </>
      ) : (
        <p className="mf-note">
          None yet. Make a smart playlist to collect, say, every unread episode under 40 minutes, or use the <b>Playlist</b> button on any article, episode or video.
        </p>
      )}
    </>
  )
}

function PlaylistDetail(p: {
  pl: Playlist
  items: Item[]
  byId: Map<string, Item>
  feeds: Map<string, Feed>
  ctx: PlaylistContext
  onBack: () => void
  onMenu?: () => void
  onPlay: (start: number, shuffle?: boolean) => void
  onEdit: () => void
  onDelete: () => void
  onCatchUp: () => void
  onOpenArticle: (id: string, order: string[]) => void
  toast: Toast
}) {
  // The View chip's layout (Feeds and Saved); grid cards and Column keep the playlist row, which drags to reorder
  const viewLayout = useSettings().layout
  const rowLayout = viewLayout === 'list' || viewLayout === 'expanded' || viewLayout === 'magazine' ? viewLayout : undefined
  const { pl } = p
  const q = useQueue()
  const canSave = useVideoSavingAvailable()
  const [dragging, setDragging] = useState<string | null>(null)
  const its = playlistItems(pl, p.items, p.ctx, p.byId)
  const t = totalSeconds(its, p.ctx)
  const chips = pl.smart ? describeRules(pl.rules, p.feeds) : []
  const toDownload = its.filter((i) => kindOf(i, p.ctx) === 'youtube' && !i.offlineVideo)
  const playingId = q.playlistId === pl.id ? q.ids[q.index] : null
  const offline = usePlaylistAudio()
  const { brief, briefEntry, prepareEntry } = usePlaylistActions(pl, its, p.ctx, p.feeds, p.toast)
  useEffect(() => markPlaylistSeen(pl.id), [pl.id])
  // Date groups as in the article list, for smart playlists in date order
  const groups = playlistGroups(pl, its)
  const [closed, setClosed] = useState<Set<string>>(() => new Set())
  useEffect(() => setClosed(new Set()), [pl.id])
  const toggleGroup = (key: string) =>
    setClosed((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  const setSort = (sort: Playlist['sort']) => void savePlaylist({ ...pl, sort })
  const move = (id: string, to: number) => void savePlaylist(moveItem(pl, id, to))
  const downloadAll = async () => {
    for (const i of toDownload) {
      const vid = articleVideoId(i)
      if (vid) void saveVideo(i.id, vid).catch(() => undefined)
    }
    p.toast(`Downloading ${toDownload.length} video${toDownload.length === 1 ? '' : 's'}. Podcasts play straight from the feed.`)
  }

  return (
    <>
      <div className="mf-head pl-head">
        <span className="only-narrow">
          {p.onMenu ? <IconButton icon="menu" label="Feeds and folders" onClick={p.onMenu} /> : null}
        </span>
        <IconButton icon="back" label="All playlists" onClick={p.onBack} />
        <Tile pl={pl} size={56} />
        <div className="pl-head-text">
          <div className="pl-head-kind">{pl.smart ? 'Smart playlist' : 'My playlist'}</div>
          <h1>{pl.name}</h1>
          <div className="mf-meta">
            {its.length} {its.length === 1 ? 'item' : 'items'}
            {t.seconds ? ` · ${formatTotal(t.seconds)}` : ''}
            {t.unknown ? ` · ${t.unknown} of unknown length` : ''}
          </div>
        </div>
        <span className="mf-sp" />
        <div className="pl-actions">
          <button className="mf-btn primary big" onClick={() => p.onPlay(0)} disabled={!its.length}>
            <Icon name="play" size={20} />
            <span>Play all</span>
          </button>
          <IconButton icon="shuffle" label="Shuffle" onClick={() => p.onPlay(0, true)} disabled={its.length < 2} />
          <IconButton icon="catchUp" label="Catch up on unread" onClick={p.onCatchUp} disabled={!its.length} />
          <MoreMenu
            label="Playlist"
            entries={[
              { icon: 'edit', label: pl.smart ? 'Edit rules' : 'Rename', onClick: p.onEdit },
              {
                icon: 'download',
                label: `Download videos (${toDownload.length})`,
                onClick: () => void downloadAll(),
                hidden: !(canSave && toDownload.length),
              },
              briefEntry,
              prepareEntry,
              { icon: 'link', label: 'Copy link', onClick: () => void copyLink(`#/playlist/${encodeURIComponent(pl.id)}`, p.toast) },
              'separator',
              { icon: 'delete', label: 'Delete playlist', onClick: p.onDelete, danger: true },
            ]}
          />
        </div>
      </div>
      {pl.smart ? (
        <div className="pl-rules">
          {/* Rules and order on one line, as the article list's filters are */}
          <button className={`pl-rule${chips.length ? ' on' : ''}`} onClick={p.onEdit} title="Change the rules">
            <Icon name="filter" size={16} />
            <span className="pl-rule-text">{chips.length ? chips.map((c) => c.value).join(' · ') : 'Every item matches · add a rule'}</span>
          </button>
          <label className="select-chip">
            <span>Sort</span>
            <select value={pl.sort} onChange={(e) => setSort(e.target.value as Playlist['sort'])}>
              {PLAYLIST_SORTS.map((s) => (
                <option key={s} value={s}>
                  {SORT_LABELS[s]}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : (
        <p className="mf-note pl-hint">Drag rows (or use the arrows) to change the order. Items leave this playlist once they are played to the end.</p>
      )}
      {brief ? (
        <BriefCard
          playlistId={pl.id}
          brief={brief}
          canOpen={(id) => p.byId.has(id)}
          onOpen={(id) => p.onOpenArticle(id, brief.v.items.map((x) => x.id).filter((x) => p.byId.has(x)))}
          onAgain={briefEntry.onClick}
          toast={p.toast}
        />
      ) : null}
      {offline.playlistId === pl.id && offline.ids.length ? <OfflineArticlesCard s={offline} /> : null}
      {!its.length ? (
        <div className="dl-empty">
          <Icon name="queue" size={40} />
          <p>{pl.smart ? 'Nothing matches these rules right now.' : 'This playlist is empty.'}</p>
          <p className="mf-note">{pl.smart ? 'Loosen a rule, or wait for new episodes and articles.' : 'Use the Playlist button on any article, episode or video to add it here.'}</p>
        </div>
      ) : (
        <div className="pl-groups">
          {groups.map((g) => {
            const collapsed = !!g.label && closed.has(g.key)
            const unread = g.rows.filter(({ it }) => !it.read)
            return (
              <div key={g.key || 'all'} className="group">
                {g.label ? (
                  <div
                    className="group-header"
                    role="button"
                    tabIndex={0}
                    aria-expanded={!collapsed}
                    title="Click to collapse"
                    onClick={() => toggleGroup(g.key)}
                    onKeyDown={(e) => e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ') && toggleGroup(g.key)}
                  >
                    <Icon name={collapsed ? 'next' : 'expand'} size={18} />
                    <span className="group-label">{g.label}</span>
                    <span className="group-count">{unread.length ? `${unread.length} unread` : `${g.rows.length}`}</span>
                    {unread.length ? (
                      <button
                        className="group-read"
                        title="Mark group as read"
                        aria-label={`Mark ${g.label} as read`}
                        onClick={(e) => {
                          e.stopPropagation()
                          for (const { it } of unread) void setItemRead(it, true)
                        }}
                      >
                        <Icon name="doneAll" size={18} />
                      </button>
                    ) : null}
                  </div>
                ) : null}
                {collapsed ? null : (
                  <ol className="pl-items">
                    {g.rows.map(({ it, index }) => {
                  const kind = kindOf(it, p.ctx)
                  const needsDownload = kind === 'youtube' && !it.offlineVideo
                  return (
                    <li key={it.id}>
                      <ItemRow
                        item={it}
                        feed={p.feeds.get(it.feedUrl)}
                        ctx={p.ctx}
                        className={`pl-item${it.id === playingId ? ' playing' : ''}${dragging === it.id ? ' dragging' : ''}`}
                        layout={rowLayout}
                        contextMenu
                        toast={p.toast}
                        rowProps={{
                          draggable: !pl.smart,
                          onDragStart: (e) => {
                            setDragging(it.id)
                            e.dataTransfer.effectAllowed = 'move'
                            e.dataTransfer.setData('text/plain', it.id)
                          },
                          onDragEnd: () => setDragging(null),
                          onDragOver: (e) => {
                            if (!pl.smart && dragging) e.preventDefault()
                          },
                          onDrop: (e) => {
                            e.preventDefault()
                            if (dragging && dragging !== it.id) move(dragging, index)
                            setDragging(null)
                          },
                        }}
                        leading={
                          pl.smart ? undefined : (
                            <span className="ir-lead pl-grip" aria-hidden="true">
                              <Icon name="dragHandle" size={18} />
                            </span>
                          )
                        }
                        swipe={!dragging}
                        onOpen={() => p.onOpenArticle(it.id, its.map((x) => x.id))}
                        onPrimary={() => p.onPlay(index)}
                        primaryLabel={it.id === playingId ? 'Playing' : 'Play'}
                        primaryIcon="play"
                        metaExtra={
                          needsDownload ? (
                            <span>Needs download to play</span>
                          ) : offline.ready.has(it.id) ? (
                            <span className="pl-offline">
                              <Icon name="check" size={14} />
                              Ready offline
                            </span>
                          ) : offline.preparingId === it.id ? (
                            <span className="pl-offline">Preparing · {Math.round(offline.progress * 100)}%</span>
                          ) : null
                        }
                        inPlaylist
                        onDelete={() => void deleteItemWithUndo(it, p.toast)}
                        extras={
                          !pl.smart ? (
                            <>
                              <button type="button" className="mf-btn ir-btn" onClick={() => move(it.id, index - 1)} disabled={index === 0}>
                                <Icon name="collapse" size={16} />
                                Move up
                              </button>
                              <button type="button" className="mf-btn ir-btn" onClick={() => move(it.id, index + 1)} disabled={index === its.length - 1}>
                                <Icon name="expand" size={16} />
                                Move down
                              </button>
                              <button
                                type="button"
                                className="mf-btn ir-btn"
                                onClick={async () => {
                                  if (!(await confirmDelete({ title: 'Remove from playlist?', itemName: it.title || 'Untitled', scope: 'all-devices', confirmLabel: 'Remove', extra: `Only leaves ${pl.name}; it stays in Feeder.` }))) return
                                  void removeFromPlaylist(pl.id, [it.id])
                                  p.toast('Taken out of the playlist', { label: 'Undo', run: () => void savePlaylist(pl) })
                                }}
                              >
                                <Icon name="close" size={16} />
                                Remove
                              </button>
                            </>
                          ) : null
                        }
                      />
                    </li>
                  )
                    })}
                  </ol>
                )}
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}

type PlaylistGroup = { key: string; label: string; rows: { it: Item; index: number }[] }

/**
 * The playlist's rows in date groups (Today, Yesterday, This week…) as the article list shows them.
 * Only smart playlists in newest or oldest order; others are one group without a header.
 */
function playlistGroups(pl: Playlist, its: Item[]): PlaylistGroup[] {
  const rows = its.map((it, index) => ({ it, index }))
  if (!pl.smart || (pl.sort !== 'newest' && pl.sort !== 'oldest')) return [{ key: '', label: '', rows }]
  const out: PlaylistGroup[] = []
  for (const r of rows) {
    const key = dateBucketKey(r.it.sortTime)
    const last = out[out.length - 1]
    if (last && last.key === key) last.rows.push(r)
    else out.push({ key, label: dateLabel(key), rows: [r] })
  }
  return out
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className={`chip${on ? ' on' : ''}`} onClick={onClick} aria-pressed={on}>
      {children}
    </button>
  )
}

const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])

function PlaylistEditor(p: {
  initial: Playlist
  isNew: boolean
  items: Item[]
  feeds: Map<string, Feed>
  ctx: PlaylistContext
  onCancel: () => void
  onSave: (pl: Playlist, isNew: boolean) => void
}) {
  const [pl, setPl] = useState<Playlist>(p.initial)
  const [showFeeds, setShowFeeds] = useState(p.initial.rules.feeds.length > 0)
  const r = pl.rules
  const setRules = (patch: Partial<SmartRules>) => setPl((x) => ({ ...x, rules: { ...x.rules, ...patch } }))
  const folders = useMemo(() => sortFolders([...new Set([...p.feeds.values()].map((f) => f.tag).filter(Boolean))], []), [p.feeds])
  const feedList = useMemo(
    () => [...p.feeds.values()].filter((f) => !f.url.startsWith('https://shared.')).sort((a, b) => feedDisplayTitle(a).localeCompare(feedDisplayTitle(b))),
    [p.feeds],
  )
  const matching = useMemo(() => (pl.smart ? p.items.filter((i) => matchesRules(i, r, p.ctx)).length : pl.itemIds.length), [pl.smart, p.items, r, p.ctx, pl.itemIds.length])
  const lengthChoices: [string, number | null, number | null][] = [
    ['Any length', null, null],
    ['Under 10 min', null, 10],
    ['Under 20 min', null, 20],
    ['Under 40 min', null, 40],
    ['Under 1 hour', null, 60],
    ['Over 20 min', 20, null],
    ['Over 1 hour', 60, null],
  ]

  return (
    <div className="pl-dialog-scrim" onClick={(e) => e.target === e.currentTarget && p.onCancel()}>
      <div className="pl-dialog" role="dialog" aria-modal="true" aria-label={pl.smart ? 'Smart playlist' : 'Playlist'}>
        <h2>{p.isNew ? (pl.smart ? 'New smart playlist' : 'New playlist') : pl.smart ? 'Edit smart playlist' : 'Edit playlist'}</h2>
        <p className="mf-note">
          {pl.smart ? 'Shows what matches these rules right now. Items you finish are marked read, so with Unread on they drop off by themselves.' : 'Fill it with the Playlist button on any article, episode or video.'}
        </p>
        <div className="pl-field">
          <label className="pl-k" htmlFor="pl-name">
            Name and look
          </label>
          <div className="pl-name-row">
            <Tile pl={pl} size={40} />
            <input id="pl-name" value={pl.name} onChange={(e) => setPl({ ...pl, name: e.target.value })} />
          </div>
          <div className="pl-opts">
            {PLAYLIST_ICONS.map((ic) => (
              <button key={ic} type="button" className={`pl-ic${pl.icon === ic ? ' on' : ''}`} onClick={() => setPl({ ...pl, icon: ic })} aria-label={`Icon ${ic}`}>
                {ic}
              </button>
            ))}
          </div>
          <div className="pl-opts">
            {PLAYLIST_COLORS.map((c) => (
              <button key={c} type="button" className={`pl-color${pl.color === c ? ' on' : ''}`} style={{ background: c }} onClick={() => setPl({ ...pl, color: c })} aria-label={`Color ${c}`} />
            ))}
          </div>
        </div>
        {pl.smart ? (
          <>
            <div className="pl-field">
              <div className="pl-k">Folders and feeds</div>
              <div className="pl-opts">
                <Chip on={!r.folders.length && !r.feeds.length} onClick={() => setRules({ folders: [], feeds: [] })}>
                  All
                </Chip>
                {folders.map((f) => (
                  <Chip key={f} on={r.folders.includes(f)} onClick={() => setRules({ folders: toggle(r.folders, f) })}>
                    <Icon name="folder" size={15} /> {f}
                  </Chip>
                ))}
                <Chip on={showFeeds || r.feeds.length > 0} onClick={() => setShowFeeds((s) => !s)}>
                  {r.feeds.length ? `${r.feeds.length} feeds picked` : 'Pick feeds…'}
                </Chip>
              </div>
              {showFeeds ? (
                <div className="pl-feeds">
                  {feedList.map((f) => (
                    <label key={f.url}>
                      <input type="checkbox" checked={r.feeds.includes(f.url)} onChange={() => setRules({ feeds: toggle(r.feeds, f.url) })} />
                      {feedDisplayTitle(f)}
                      {f.tag ? <span className="mf-note"> · {f.tag}</span> : null}
                    </label>
                  ))}
                </div>
              ) : null}
            </div>
            <div className="pl-field">
              <div className="pl-k">Type</div>
              <div className="pl-opts">
                {ITEM_KINDS.map((k) => (
                  <Chip key={k} on={r.kinds.includes(k)} onClick={() => setRules({ kinds: toggle(r.kinds, k) })}>
                    {k === 'article' ? 'Article (read aloud)' : ITEM_KIND_LABELS[k]}
                  </Chip>
                ))}
              </div>
            </div>
            <div className="pl-field">
              <div className="pl-k">Status</div>
              <div className="pl-opts">
                {PLAY_STATUSES.map((s) => (
                  <Chip key={s} on={r.statuses.includes(s)} onClick={() => setRules({ statuses: toggle(r.statuses, s) })}>
                    {PLAY_STATUS_LABELS[s]}
                  </Chip>
                ))}
                <Chip on={r.savedOnly} onClick={() => setRules({ savedOnly: !r.savedOnly })}>
                  Saved only
                </Chip>
                <Chip on={r.downloadedOnly} onClick={() => setRules({ downloadedOnly: !r.downloadedOnly })}>
                  Downloaded only
                </Chip>
              </div>
            </div>
            <div className="pl-field">
              <div className="pl-k">Published</div>
              <div className="pl-opts">
                {WITHIN_CHOICES.map((d) => (
                  <Chip key={String(d)} on={r.withinDays === d} onClick={() => setRules({ withinDays: d })}>
                    {d == null ? 'Any time' : withinLabel(d).replace('last ', 'Last ')}
                  </Chip>
                ))}
              </div>
            </div>
            <div className="pl-field">
              <div className="pl-k">Length</div>
              <div className="pl-opts">
                {lengthChoices.map(([label, min, max]) => (
                  <Chip key={label} on={r.minMinutes === min && r.maxMinutes === max} onClick={() => setRules({ minMinutes: min, maxMinutes: max })}>
                    {label}
                  </Chip>
                ))}
              </div>
              <div className="pl-len">
                <label>
                  Over
                  <input type="number" min={0} value={r.minMinutes ?? ''} placeholder="–" onChange={(e) => setRules({ minMinutes: e.target.value === '' ? null : Math.max(0, Number(e.target.value)) })} />
                  min
                </label>
                <label>
                  Under
                  <input type="number" min={1} value={r.maxMinutes ?? ''} placeholder="–" onChange={(e) => setRules({ maxMinutes: e.target.value === '' ? null : Math.max(1, Number(e.target.value)) })} />
                  min
                </label>
              </div>
              <p className="mf-note">Articles count as their read-aloud time at your speed. Episodes of unknown length don’t match a length rule.</p>
            </div>
          </>
        ) : null}
        <div className="pl-dialog-actions">
          <button className="mf-btn" onClick={p.onCancel}>
            Cancel
          </button>
          <button className="mf-btn primary" onClick={() => p.onSave({ ...pl, name: pl.name.trim() || (pl.smart ? 'Smart playlist' : 'My playlist'), rules: pl.smart ? pl.rules : EMPTY_RULES }, p.isNew)}>
            Save{pl.smart ? ` · ${matching} ${matching === 1 ? 'item' : 'items'}` : ''}
          </button>
        </div>
      </div>
    </div>
  )
}

function usePlaylistAudio(): PlaylistAudioState {
  const [s, setS] = useState<PlaylistAudioState>(playlistAudio.state)
  useEffect(() => playlistAudio.subscribe(setS), [])
  return s
}

const formatMB = (n: number) => (n >= 1024 * 1024 ? `${Math.round(n / 1024 / 1024)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

/** "Getting 20 articles ready · 7 of 20" with Cancel, then "20 articles ready offline · 58 MB" with Remove. */
function OfflineArticlesCard({ s }: { s: PlaylistAudioState }) {
  const total = s.ids.length
  const ready = s.ids.filter((id) => s.ready.has(id)).length
  const done = s.ids.filter((id) => s.ready.has(id) || s.failed.has(id)).length
  const within = s.preparingId ? s.progress : 0
  return (
    <div className="pl-offline-card">
      <div className="pl-offline-row">
        {s.running ? <span className="book-audio-spin" aria-hidden /> : null}
        <b>{s.running ? `Getting ${total} articles ready · ${done} of ${total}` : ready ? `${ready} article${ready === 1 ? '' : 's'} ready offline · ${formatMB(s.bytes)}` : 'Nothing could be made ready (no text to read)'}</b>
        <span className="mf-sp" />
        {s.running ? (
          <button type="button" className="mf-btn" onClick={() => playlistAudio.cancel()}>
            Cancel
          </button>
        ) : ready ? (
          <button type="button" className="mf-btn" onClick={() => void playlistAudio.removeAll()}>
            Remove
          </button>
        ) : null}
      </div>
      {s.running ? (
        <div className="pl-offline-bar" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
          <div style={{ width: `${Math.round(((done + within) / Math.max(1, total)) * 100)}%` }} />
        </div>
      ) : null}
      <small>{s.running ? `${s.bytes ? `${formatMB(s.bytes)} so far · ` : ''}Prepared while Feeder is open` : 'Played articles delete themselves · unplayed ones after 7 days'}</small>
    </div>
  )
}
