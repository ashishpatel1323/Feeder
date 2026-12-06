import { useEffect, useMemo, useState } from 'react'
import { TileImage } from './TileImage'
import { useLiveQuery } from 'dexie-react-hooks'
import { proxiedUrl } from '../lib/api'
import { db, type Feed, type Item } from '../lib/db'
import { audiobookPlayer, useAudiobookPlayer } from '../lib/audiobooks/player'
import { bookLengthMs } from '../lib/audiobooks/timeline'
import { continueRows, historyFrom, playlistCounts, playlistSeenAt, requestListen, type ContinueKind, type ContinueRow } from '../lib/homeBooks'
import { DAYS } from '../lib/historyStats'
import { formatTotal, playlistItems, totalSeconds, type Playlist, type PlaylistContext } from '../lib/playlists'
import { lastPath, listBooks, onLibraryChange, zimSupported, type ZimBook } from '../lib/zim/library'
import { Icon, IconButton, type IconName } from './Icon'
import { usePlaylistContext } from './ItemRow'
import { MoreMenu } from './MoreMenu'
import { playPlaylist, usePlaylistActions, usePlaylists } from './Playlists'
import { GeneratedCover } from './Shelf'

type Toast = (msg: string, action?: { label: string; run: () => void }) => void

const KIND_LABEL: Record<ContinueKind, string> = { audiobook: 'Audiobooks', ebook: 'Ebooks', zim: 'ZIM' }
const KIND_TAG: Record<ContinueKind, string> = { audiobook: 'Audio', ebook: 'Ebook', zim: 'ZIM' }
const KIND_ICON: Record<ContinueKind, IconName> = { audiobook: 'headphones', ebook: 'book', zim: 'public' }
const FILTER_KEY = 'feeder.homeKind'

const img = (url: string | null | undefined) => (url ? (url.startsWith('http://') ? proxiedUrl(url) : url) : null)

/** The ZIM sites on this device (an empty list where the browser can't hold them) */
function useZims(): ZimBook[] {
  const [zims, setZims] = useState<ZimBook[]>([])
  useEffect(() => {
    if (!zimSupported()) return
    let live = true
    const load = () => void listBooks().then((r) => live && setZims(r.books)).catch(() => undefined)
    load()
    const off = onLibraryChange(load)
    return () => {
      live = false
      off()
    }
  }, [])
  return zims
}

function useContinue(): ContinueRow[] | undefined {
  const zims = useZims()
  const data = useLiveQuery(async () => {
    const [audiobooks, audioPos, books, bookPos, marks, covers, history, zimOpens] = await Promise.all([
      db.audiobooks.toArray(),
      db.audioPos.toArray(),
      db.books.toArray(),
      db.bookPos.toArray(),
      db.shelfStatus.toArray(),
      db.bookCovers.toArray(),
      db.history.where('at').above(historyFrom()).toArray(),
      db.recent.filter((e) => e.t === 'zim' && !e.del && e.a === 'open').toArray(),
    ])
    return { audiobooks, audioPos, books, bookPos, marks, covers, history, zimOpens }
  }, [])
  return useMemo(() => {
    if (!data) return undefined
    return continueRows({
      ...data,
      covers: new Map(data.covers.flatMap((c) => (c.data ? [[c.key, c.data] as const] : []))),
      zims: zims.map((z) => ({ id: z.id, title: z.title, icon: z.icon, lastPath: !!lastPath(z.id) })),
      zimOpens: data.zimOpens.map((e) => [e.i.split('\n')[0], e.at] as [string, number]),
      lengthOf: bookLengthMs,
    })
  }, [data, zims])
}

/**
 * Home: Continue (the audiobooks, ebooks and ZIM sites marked Current in Books, each with a
 * 14-day strip from History and one Play or Open button), then the playlists with what's left
 * and what's new. The Android app draws the same in HomeShelvesScreen.kt.
 */
export function HomeShelves(p: {
  items: Item[]
  feeds: Map<string, Feed>
  readRate: number
  onOpenBook: (kind: ContinueKind, id: string) => void
  onOpenPlaylist: (id: string) => void
  onAllBooks: () => void
  onAllPlaylists: () => void
  onSettings: () => void
  onMenu?: () => void
  toast: Toast
}) {
  const rows = useContinue()
  const playlists = usePlaylists()
  const ctx = usePlaylistContext(p.feeds, p.readRate)
  const byId = useMemo(() => new Map(p.items.map((i) => [i.id, i])), [p.items])
  const [kind, setKindState] = useState<ContinueKind | 'all'>(() => {
    try {
      const v = localStorage.getItem(FILTER_KEY)
      return v === 'audiobook' || v === 'ebook' || v === 'zim' ? v : 'all'
    } catch {
      return 'all'
    }
  })
  const setKind = (k: ContinueKind | 'all') => {
    setKindState(k)
    try {
      localStorage.setItem(FILTER_KEY, k)
    } catch {
      // private window
    }
  }
  const kinds = (['audiobook', 'ebook', 'zim'] as const).filter((k) => rows?.some((r) => r.kind === k))
  // A remembered kind that has nothing in progress any more shows everything
  const shownKind = kind !== 'all' && kinds.includes(kind) ? kind : 'all'
  const shown = (rows ?? []).filter((r) => shownKind === 'all' || r.kind === shownKind)

  return (
    <section className="manage-pane shelves home2" aria-label="Home">
      <div className="mf-page">
        <div className="mf-head">
          <span className="only-narrow">
            {p.onMenu ? <IconButton icon="menu" label="Feeds and folders" onClick={p.onMenu} /> : null}
          </span>
          <h1>Home</h1>
          <span className="mf-sp" />
          <IconButton icon="settings" label="Settings" onClick={p.onSettings} />
        </div>

        <div className="home-sec">
          <div className="shelf-head">
            <h2 className="shelf-title">Continue</h2>
            <button type="button" className="mf-btn ghost" onClick={p.onAllBooks}>
              All books
            </button>
          </div>
          {kinds.length > 1 ? (
            <div className="home-chips" role="radiogroup" aria-label="Show">
              <KindChip on={shownKind === 'all'} label={`All ${rows!.length}`} onClick={() => setKind('all')} />
              {kinds.map((k) => (
                <KindChip key={k} on={shownKind === k} label={`${KIND_LABEL[k]} ${rows!.filter((r) => r.kind === k).length}`} onClick={() => setKind(k)} />
              ))}
            </div>
          ) : null}
          {rows && !rows.length ? (
            <p className="muted home-empty">Audiobooks, ebooks and ZIM sites you're partway through show up here. Start one from Books, or mark it Current there.</p>
          ) : (
            <ul className="home-list">
              {shown.map((r) => (
                <BookRow key={`${r.kind}:${r.id}`} r={r} onOpen={() => p.onOpenBook(r.kind, r.id)} />
              ))}
            </ul>
          )}
        </div>

        <div className="home-sec">
          <div className="shelf-head">
            <h2 className="shelf-title">Playlists</h2>
            <button type="button" className="mf-btn ghost" onClick={p.onAllPlaylists}>
              Manage
            </button>
          </div>
          <ul className="home-list">
            {playlists.map((pl) => (
              <PlaylistRow key={pl.id} pl={pl} its={playlistItems(pl, p.items, ctx, byId)} ctx={ctx} feeds={p.feeds} onOpen={() => p.onOpenPlaylist(pl.id)} toast={p.toast} />
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}

function KindChip({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={on} className={`home-chip${on ? ' on' : ''}`} onClick={onClick}>
      {label}
    </button>
  )
}

/** Pictures are asked for this wide: covers are about 160 CSS px, twice that on sharp screens, twice again so wide pictures still fill a square. */
const TILE_PX = 640

function Cover({ src, title, icon, fit }: { src: string | null; title: string; icon: IconName; fit: 'fill' | 'fit' | 'icon' }) {
  const [broken, setBroken] = useState<string | null>(null)
  const url = img(src)
  return (
    <span className={`home-cover ${fit}`}>
      {url && broken !== url ? <TileImage src={url} width={TILE_PX} onError={() => setBroken(url)} /> : <GeneratedCover title={title} icon={icon} small />}
    </span>
  )
}

/** 14 bars, today last and outlined; the tallest day sets the scale. */
export function Spark({ days, unit }: { days: number[]; unit: 'min' | 'pages' }) {
  const max = Math.max(1, ...days)
  const total = days.reduce((s, n) => s + n, 0)
  const label = `Last ${DAYS} days: ${unit === 'min' ? `${total} minutes` : `${total} pages`}`
  return (
    <span className="home-spark" role="img" aria-label={label} title={label}>
      {days.map((v, k) => (
        <i key={k} className={`${v ? '' : 'none'}${k === days.length - 1 ? ' today' : ''}`} style={v ? { height: `${Math.max(14, (v / max) * 100)}%` } : undefined} />
      ))}
    </span>
  )
}

function BookRow({ r, onOpen }: { r: ContinueRow; onOpen: () => void }) {
  const ab = useAudiobookPlayer()
  const playing = r.kind === 'audiobook' && ab.bookId === r.id && ab.status === 'playing'
  const action =
    r.kind === 'audiobook'
      ? { icon: (playing ? 'pause' : 'play') as IconName, label: playing ? `Pause ${r.title}` : `Play ${r.title}`, run: () => (playing ? audiobookPlayer.pause() : void audiobookPlayer.open(r.id)) }
      : r.kind === 'ebook'
        ? {
            icon: 'headphones' as IconName,
            label: `Read ${r.title} aloud`,
            run: () => {
              requestListen(r.id)
              onOpen()
            },
          }
        : { icon: 'book' as IconName, label: `Open ${r.title}`, run: onOpen }
  return (
    <li className="home-row">
      <button type="button" className="home-row-main" onClick={onOpen}>
        <Cover src={r.cover} title={r.title} icon={KIND_ICON[r.kind]} fit={r.kind === 'ebook' ? 'fit' : r.kind === 'zim' ? 'icon' : 'fill'} />
        <span className="home-meta">
          <span className="home-title">{r.title}</span>
          <span className="home-sub">
            <span className="home-kind">{KIND_TAG[r.kind]}</span>
            {r.line}
          </span>
        </span>
        <Spark days={r.days} unit={r.kind === 'zim' ? 'pages' : 'min'} />
      </button>
      <button type="button" className="home-play" aria-label={action.label} title={action.label} onClick={action.run}>
        <Icon name={action.icon} size={20} />
      </button>
    </li>
  )
}

function PlaylistRow({ pl, its, ctx, feeds, onOpen, toast }: { pl: Playlist; its: Item[]; ctx: PlaylistContext; feeds: Map<string, Feed>; onOpen: () => void; toast: Toast }) {
  const { briefEntry, prepareEntry } = usePlaylistActions(pl, its, ctx, feeds, toast)
  const { left, fresh } = playlistCounts(its, playlistSeenAt(pl.id))
  const t = totalSeconds(its.filter((i) => !i.read), ctx)
  const entries = [briefEntry, prepareEntry].filter((e) => !e.hidden)
  return (
    <li className="home-row">
      <button type="button" className="home-row-main" onClick={onOpen}>
        <span className="home-cover pl" style={{ background: pl.color }}>
          {pl.icon}
        </span>
        <span className="home-meta">
          <span className="home-title">{pl.name}</span>
          <span className="home-sub">
            {left ? `${left} left` : 'All caught up'}
            {fresh ? <b className="home-new"> · {fresh} new</b> : null}
            {t.seconds ? ` · ${formatTotal(t.seconds)}` : ''}
          </span>
        </span>
      </button>
      <button type="button" className="home-play" aria-label={`Play ${pl.name}`} title={`Play ${pl.name}`} disabled={!its.length} onClick={() => playPlaylist(pl, its, toast)}>
        <Icon name="play" size={20} />
      </button>
      {entries.length ? <MoreMenu label={`${pl.name}: more`} entries={entries} /> : <span className="home-more-gap" />}
    </li>
  )
}
