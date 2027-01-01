import { useLiveQuery } from 'dexie-react-hooks'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { db, type AudioPos, type Audiobook } from '../lib/db'
import { onDropboxChange } from '../lib/dropbox'
import { otherDeviceText } from '../lib/device'
import { formatBytes } from '../lib/offline'
import { ACCEPT_AUDIO, addLocal, deleteAudiobookFromDropbox, downloadAudiobook, hasPendingUpload, isAudioName, localSupported, onDevice, pickedFromFolder, refreshAudiobooks, removeFromDevice, uploadAudiobook, type Picked } from '../lib/audiobooks/library'
import { audiobookPlayer, useAudiobookPlayer, type BookPlayerState } from '../lib/audiobooks/player'
import { bookLengthMs, chaptersOf, clock, lengthText } from '../lib/audiobooks/timeline'
import { confirmDropboxDelete, needsDropbox, useDropbox } from './DropboxPanel'
import { confirmDelete } from '../lib/confirmDelete'
import { HistoryList } from './History'
import { Icon, IconButton } from './Icon'
import { formatSpeed } from './Player'
import { useReadElsewhere, useSharedShelf } from './elsewhere'
import { dropboxProblem, type CatalogBook } from '../lib/libraryCatalog'
import { GeneratedCover, LibraryListing, useDetailsOf, useShelfPrefs, type ListingProps, type ShelfItem } from './Shelf'
import { withDetails } from '../lib/bookMeta'
import { CoverPicker } from './CoverPicker'
import { AudiobookReadAlong } from './AudiobookReadAlong'
import { autoStatus, effectiveStatus, markKey, setStatus } from '../lib/shelfMarks'
import { historyOf } from '../lib/history'
import { chapterAtTrack, chapterText, listenStats } from '../lib/listenShare'
import { ListenShareDialog, ListenSummary } from './ListenSummary'

const RATES = [0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.5, 1.75, 2, 2.5, 3]
const SLEEP_MINUTES = [5, 10, 15, 30, 45, 60, 90]

/**
 * The Audiobooks tab: books on this device and in Dropbox › Apps › Feeder › Audiobooks (a file is
 * a book, a folder is a book of several files), and a book's player with its chapters, speed and
 * sleep timer.
 */
export function AudiobooksPage(p: { book: string | null; onOpen: (id: string | null) => void; onMenu?: () => void; toast: (m: string) => void }) {
  useEffect(() => {
    audiobookPlayer.onMessage = p.toast
  }, [p.toast])
  return p.book ? <BookPlayer key={p.book} id={p.book} onBack={() => p.onOpen(null)} toast={p.toast} /> : <Library onOpen={(id) => p.onOpen(id)} onMenu={p.onMenu} toast={p.toast} />
}

/** "42% listened on Pixel 8, 2 h ago" / "Finished" / "Not started" */
function progressText(b: Audiobook, pos: AudioPos | undefined): string {
  if (!pos || (pos.ms < 1000 && pos.i === 0)) return 'Not started'
  if (pos.f >= 0.999) return 'Finished'
  const where = otherDeviceText(pos)
  const what = pos.f ? `${Math.max(1, Math.round(pos.f * 100))}% listened` : b.tracks.length > 1 ? `File ${pos.i + 1} of ${b.tracks.length}` : `${clock(pos.ms)} in`
  return where ? `${what} ${where}` : what
}

function Cover({ book, className }: { book: Pick<Audiobook, 'cover' | 'title'>; className: string }) {
  return book.cover ? (
    <img className={className} src={book.cover} alt="" />
  ) : (
    <span className={className}>
      <GeneratedCover title={book.title} icon="headphones" />
    </span>
  )
}

interface Job {
  label: string
  done: number
  total: number
  verb: string
}

function Library(p: { onOpen: (id: string) => void; onMenu?: () => void; toast: (m: string) => void }) {
  return <LibraryListing {...useAudiobooksListing(p)} />
}

/** Everything this tab's listing shows and does; Books > All puts the tabs' listings together. */
export function useAudiobooksListing({ onOpen, onMenu, toast }: { onOpen: (id: string) => void; onMenu?: () => void; toast: (m: string) => void }): ListingProps {
  const books = useLiveQuery(() => db.audiobooks.toArray(), [])
  const positions = useLiveQuery(() => db.audioPos.toArray(), []) ?? []
  const picked = useLiveQuery(() => db.shelfStatus.where('key').startsWith('audiobook:').toArray(), []) ?? []
  const pickedCovers = useLiveQuery(() => db.bookCovers.where('key').startsWith('audiobook:').toArray(), []) ?? []
  const statusOf = useMemo(() => new Map(picked.map((x) => [x.key, x])), [picked])
  const coverOf = useMemo(() => new Map(pickedCovers.flatMap((x) => (x.data ? [[x.key, x.data] as const] : []))), [pickedCovers])
  const detailsOf = useDetailsOf('audiobook')
  const [coverFor, setCoverFor] = useState<Audiobook | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [listedAt, setListedAt] = useState<number | null>(null)
  const [adding, setAdding] = useState<Job | null>(null)
  const [jobs, setJobs] = useState<Record<string, Job>>({})
  const fileInput = useRef<HTMLInputElement>(null)
  const folderInput = useRef<HTMLInputElement>(null)
  const prefs = useShelfPrefs('audiobooks', 'cards')
  const dbx = useDropbox()
  const ab = useAudiobookPlayer()

  const refresh = useCallback(() => {
    setBusy(true)
    const started = Date.now()
    refreshAudiobooks()
      .then(() => {
        setProblem(null)
        setListedAt(started)
      })
      .catch((e) => {
        const why = dropboxProblem(e)
        setProblem(why)
        setListedAt(null)
        if (!why) toast(e instanceof Error ? e.message : String(e))
      })
      .finally(() => setBusy(false))
  }, [toast])
  useEffect(() => {
    refresh()
    return onDropboxChange(refresh)
  }, [refresh])

  const posOf = useMemo(() => new Map(positions.map((x) => [x.id, x])), [positions])
  const sorted = useMemo(
    () => [...(books ?? [])].sort((a, b) => (b.lastOpenedAt || 0) - (a.lastOpenedAt || 0) || b.addedAt - a.addedAt || a.title.localeCompare(b.title)),
    [books],
  )

  /** Progress at most 4 times a second */
  const throttled = (set: (done: number, total: number) => void) => {
    let last = 0
    return (done: number, total: number) => {
      if (Date.now() - last < 250 && done < total) return
      last = Date.now()
      set(done, total)
    }
  }

  const add = async (picked: Picked[], folderName: string) => {
    if (!picked.length) return
    const audio = picked.filter((x) => isAudioName(x.file.name))
    let title = folderName || audio[0]?.file.name.replace(/\.[a-z0-9]+$/i, '') || 'Audiobook'
    const loose = !folderName && audio.length > 1 && !audio.every((x) => /\.m4b$/i.test(x.file.name))
    if (loose) {
      const name = window.prompt(`Name of the book these ${audio.length} files make`, commonPrefix(audio.map((x) => x.file.name)) || title)
      if (!name) return
      title = name
    }
    setAdding({ label: title, done: 0, total: 0, verb: 'Adding to this device' })
    try {
      const n = await addLocal(
        picked,
        title,
        throttled((done, total) => setAdding({ label: title, done, total, verb: 'Adding to this device' })),
      )
      toast(n === 1 ? `Added ${title} to this device` : `Added ${n} audiobooks to this device`)
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e))
    } finally {
      setAdding(null)
    }
  }

  const job = async (b: Audiobook, verb: string, run: (p: (done: number, total: number) => void) => Promise<void>, done: string, onFail?: string) => {
    if (jobs[b.id]) return
    const set = (j: Job | null) =>
      setJobs((all) => {
        const next = { ...all }
        if (j) next[b.id] = j
        else delete next[b.id]
        return next
      })
    set({ label: b.title, done: 0, total: b.size, verb })
    try {
      await run(throttled((d, total) => set({ label: b.title, done: d, total, verb })))
      toast(done)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      toast(onFail ? `${verb} ${b.title} stopped (${msg}). ${onFail}` : msg)
    } finally {
      set(null)
    }
  }

  // A book only in Dropbox has just its file name here; devices that have the file read its title and author
  const readByOthers = useReadElsewhere('audiobook')
  const items: ShelfItem[] = sorted.map((file) => {
    const known = file.described ? undefined : readByOthers.get(file.id)
    const b = known ? { ...file, title: known.title, author: known.author || file.author } : file
    const pos = posOf.get(b.id)
    const len = bookLengthMs(b)
    const here = onDevice(b)
    const playing = ab.bookId === b.id && ab.status === 'playing'
    const started = !!pos && pos.f > 0 && pos.f < 0.999
    const j = jobs[b.id]
    const actions: ShelfItem['actions'] = []
    if (!here && b.dropboxPath && localSupported())
      actions.push({ id: 'download', label: 'Download to this device', run: () => job(b, 'Downloading', (p) => downloadAudiobook(b.id, p), `${b.title} is on this device`) })
    if (here && !b.dropboxPath && !j)
      actions.push({ id: 'upload', label: hasPendingUpload(b.id) ? 'Resume upload to Dropbox' : 'Upload to Dropbox', run: () => needsDropbox(dbx.signedIn, toast, () => job(b, 'Uploading', (p) => uploadAudiobook(b.id, p), `${b.title} is in Dropbox`, 'Tap Resume upload to go on from where it stopped')) })
    if (here || b.tracks.some((t) => t.local))
      actions.push({
        label: b.dropboxPath ? 'Remove from this device' : 'Delete',
        run: async () => {
          const ok = await confirmDelete(
            b.dropboxPath
              ? { title: 'Remove from this device?', itemName: b.title, scope: 'this-device', confirmLabel: 'Remove', extra: 'It stays in Dropbox.' }
              : { title: 'Delete audiobook?', itemName: b.title, scope: 'this-device', extra: "It isn't in Dropbox, so this is the only copy. Where you were stays." },
          )
          if (!ok) return
          void removeFromDevice(b.id).then(() => toast(b.dropboxPath ? `Removed ${b.title} from this device; it stays in Dropbox` : `Deleted ${b.title}`))
        },
      })
    actions.push({ label: 'Cover from the Internet', run: () => setCoverFor(b) })
    if (b.dropboxPath && !j) actions.push({ label: 'Delete from Dropbox', run: async () => {
      if (!(await confirmDropboxDelete(b.title, here))) return
      void deleteAudiobookFromDropbox(b.id)
        .then(() => toast(`Deleted ${b.title} from Dropbox`))
        .catch((e) => toast(e instanceof Error ? e.message : String(e)))
    } })
    const mk = markKey('audiobook', b.id)
    const mine = statusOf.get(mk)
    const activity = Math.max(b.lastOpenedAt || 0, pos?.ts ?? 0)
    const status = effectiveStatus(autoStatus(pos?.f, (b.lastOpenedAt || 0) > 0), mine, activity)
    return {
      status,
      sortAt: status === 'new' ? b.addedAt : Math.max(activity, mine?.ts ?? 0),
      onStatus: (st) => void setStatus(mk, st),
      key: b.id,
      title: b.title,
      subtitle: b.author,
      detail: [progressText(b, pos), len ? lengthText(len) : b.tracks.length > 1 ? `${b.tracks.length} files` : formatBytes(b.size)].join(' · '),
      cover: coverOf.get(mk) ?? b.cover,
      coverIcon: 'headphones',
      where: here ? (b.dropboxPath ? 'both' : 'device') : 'cloud',
      streams: true,
      size: b.size,
      progress: pos?.f,
      busy: j ? `${j.verb} ${j.total ? Math.floor((j.done / j.total) * 100) : 0}%` : undefined,
      quick: {
        icon: playing ? 'pause' : 'play',
        label: playing ? `Pause ${b.title}` : started ? `Resume ${b.title}` : `Play ${b.title}`,
        run: () => (playing ? audiobookPlayer.pause() : void audiobookPlayer.open(b.id)),
      },
      onOpen: () => onOpen(b.id),
      link: `#/audiobooks/${encodeURIComponent(b.id)}`,
      actions,
      addedAt: b.addedAt,
      details: { kind: 'audiobook', key: mk, fileTitle: b.title, fileAuthor: b.author || undefined, onCover: () => setCoverFor(b) },
    } satisfies ShelfItem
  }).map((i) => withDetails(i, detailsOf.get(i.details.key)))

  const catalog = useMemo(
    () => books?.map((b): CatalogBook => ({ id: b.id, title: b.title, author: b.author, size: b.size, inDropbox: !!b.dropboxPath, onDevice: onDevice(b) })),
    [books],
  )
  const away = useSharedShelf('audiobook', catalog, listedAt != null || !dbx.signedIn, {
    listedAt,
    coverIcon: 'headphones',
    signedIn: dbx.signedIn,
    problem,
    toast,
    onRefresh: refresh,
    progressOf: (id) => posOf.get(id)?.f,
    statusOf: (id) => {
      const pos = posOf.get(id)
      return effectiveStatus(autoStatus(pos?.f, false), statusOf.get(markKey('audiobook', id)), pos?.ts ?? 0)
    },
  }).map((i) => withDetails({ ...i, cover: coverOf.get(markKey('audiobook', i.key.slice('elsewhere:'.length))) ?? null }, detailsOf.get(markKey('audiobook', i.key.slice('elsewhere:'.length)))))

  return {
    bookTab: 'audiobooks',
    title: 'Audiobooks',
    prefs,
    items: [...items, ...away],
    problem,
    emptyIcon: 'headphones',
    emptyText: 'No audiobooks yet. Add files or a folder from this device (they stay here), or put them in Dropbox › Apps › Feeder › Audiobooks: a file there is one book (M4B, M4A, MP3…), and a folder there is one book whose files play in name order.',
    addLabel: 'Add audiobook',
    addTitle: 'Add audiobooks from this device. They stay here, nothing is uploaded.',
    addDisabled: !!adding || !localSupported(),
    addActions: [
      { icon: 'headphones', label: 'Files…', run: () => fileInput.current?.click() },
      { icon: 'folder', label: 'A folder…', run: () => folderInput.current?.click() },
    ],
    dropboxFolder: 'Audiobooks',
    signedIn: dbx.signedIn,
    toast,
    onMenu,
    onRefresh: refresh,
    refreshLabel: 'Check Dropbox for new audiobooks',
    refreshing: busy,
    loading: books === undefined,
    jobs: adding ? [{ key: 'adding', label: adding.label, detail: `${adding.verb}${adding.total ? `: ${Math.floor((adding.done / adding.total) * 100)}%` : '…'}`, done: adding.done, total: adding.total }] : [],
    onDropFiles: (files) => void add(files.map((file) => ({ file, rel: file.name })), ''),
    children: (
      <>
        <input
          ref={fileInput}
          type="file"
          accept={ACCEPT_AUDIO}
          multiple
          hidden
          onChange={(e) => {
            void add([...(e.target.files ?? [])].map((file) => ({ file, rel: file.name })), '')
            e.target.value = ''
          }}
        />
        <input
          ref={folderInput}
          type="file"
          hidden
          {...({ webkitdirectory: '' } as Record<string, string>)}
          onChange={(e) => {
            const { name, files } = pickedFromFolder([...(e.target.files ?? [])])
            void add(files, name)
            e.target.value = ''
          }}
        />
        {coverFor ? <CoverPicker markKey={markKey('audiobook', coverFor.id)} query={[coverFor.title, coverFor.author].filter(Boolean).join(' ')} audiobook onClose={() => setCoverFor(null)} toast={toast} /> : null}
      </>
    ),
  }
}

function commonPrefix(names: string[]): string {
  let p = names[0] ?? ''
  for (const n of names) while (p && !n.startsWith(p)) p = p.slice(0, -1)
  return p.replace(/[\s\-_.0-9]+$/, '').trim()
}

/** A small menu under a button (Speed, Sleep). */
function MenuButton({ label, icon, text, children, active }: { label: string; icon: 'speed' | 'bedtime'; text: string; children: (close: () => void) => React.ReactNode; active?: boolean }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  return (
    <span className="ab-menu-wrap" ref={ref}>
      <button type="button" className={`mf-btn${active ? ' on' : ''}`} aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon name={icon} size={18} />
        {text}
      </button>
      {open ? (
        <span className="book-menu ab-menu" role="menu">
          {children(() => setOpen(false))}
        </span>
      ) : null}
    </span>
  )
}

function sleepText(s: BookPlayerState['sleep'], now: number): string {
  if (!s) return 'Sleep'
  if (s.endOfChapter) return 'End of chapter'
  return clock(Math.max(0, (s.endsAt ?? now) - Math.max(now, Date.now())))
}

/** Ticks once a second while [on], for countdowns. */
function useNow(on: boolean): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!on) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [on])
  return now
}

/** The current minute (ms since the epoch / 60 000), moving on once a minute. */
function useMinute(): number {
  const [m, setM] = useState(() => Math.floor(Date.now() / 60_000))
  useEffect(() => {
    const t = setInterval(() => setM(Math.floor(Date.now() / 60_000)), 15_000)
    return () => clearInterval(t)
  }, [])
  return m
}

export function SpeedMenu({ rate }: { rate: number }) {
  return (
    <MenuButton label={`Speed ${formatSpeed(rate)}`} icon="speed" text={formatSpeed(rate)}>
      {(close) =>
        RATES.map((r) => (
          <button
            key={r}
            type="button"
            role="menuitemradio"
            aria-checked={Math.abs(r - rate) < 0.001}
            onClick={() => {
              void audiobookPlayer.setRate(r)
              close()
            }}
          >
            {Math.abs(r - rate) < 0.001 ? <Icon name="check" size={16} /> : <span className="ab-menu-pad" />}
            {formatSpeed(r)}
          </button>
        ))
      }
    </MenuButton>
  )
}

export function SleepMenu({ sleep }: { sleep: BookPlayerState['sleep'] }) {
  const now = useNow(!!sleep?.endsAt)
  return (
    <MenuButton label="Sleep timer" icon="bedtime" text={sleepText(sleep, now)} active={!!sleep}>
      {(close) => (
        <>
          {sleep?.endsAt ? (
            <button type="button" role="menuitem" onClick={() => (audiobookPlayer.extendSleep(), close())}>
              <span className="ab-menu-pad" />
              Add 5 minutes
            </button>
          ) : null}
          {SLEEP_MINUTES.map((m) => (
            <button key={m} type="button" role="menuitem" onClick={() => (audiobookPlayer.setSleep(m), close())}>
              <span className="ab-menu-pad" />
              {m} minutes
            </button>
          ))}
          <button type="button" role="menuitemradio" aria-checked={!!sleep?.endOfChapter} onClick={() => (audiobookPlayer.setSleep('chapter'), close())}>
            {sleep?.endOfChapter ? <Icon name="check" size={16} /> : <span className="ab-menu-pad" />}
            End of chapter
          </button>
          {sleep ? (
            <button type="button" role="menuitem" onClick={() => (audiobookPlayer.cancelSleep(), close())}>
              <span className="ab-menu-pad" />
              Turn off
            </button>
          ) : null}
        </>
      )}
    </MenuButton>
  )
}

/** One book: cover, chapter, position, controls, Speed and Sleep, and the chapter list. */
function BookPlayer({ id, onBack, toast }: { id: string; onBack: () => void; toast: (m: string) => void }) {
  const book = useLiveQuery(() => db.audiobooks.get(id), [id])
  const pos = useLiveQuery(() => db.audioPos.get(id), [id])
  const s = useAudiobookPlayer()
  const mine = s.bookId === id
  const listRef = useRef<HTMLOListElement>(null)
  const [view, setView] = useState<'chapters' | 'history'>('chapters')
  const [transcript, setTranscript] = useState(false)
  const [sharing, setSharing] = useState(false)
  const events = useLiveQuery(() => historyOf('audiobook', id), [id])
  // A new "now" once a minute, so today's bar and the streak move while it plays
  const minute = useMinute()

  // Opening the page loads the book where it was left, without playing it yet
  useEffect(() => {
    if (audiobookPlayer.state.bookId !== id && audiobookPlayer.state.status !== 'playing') void audiobookPlayer.open(id, { play: false })
  }, [id])

  // Keep the chapter playing in view when it changes, not when the page opens: the top of the
  // page (cover, controls, listening card) is what a screenshot should show
  const lastChapter = useRef<number | null>(null)
  useEffect(() => {
    if (!mine) return
    const moved = lastChapter.current !== null && lastChapter.current !== s.chapter
    if (moved && s.status === 'playing') listRef.current?.querySelector('.current')?.scrollIntoView({ block: 'nearest' })
    lastChapter.current = s.chapter
  }, [mine, s.chapter])

  if (book === undefined) return <section className="manage-pane ab-player" aria-label="Audiobook" />
  if (!book)
    return (
      <section className="manage-pane ab-player" aria-label="Audiobook">
        <div className="mf-page">
          <IconButton icon="back" label="Audiobooks" onClick={onBack} />
          <p className="muted">This book is no longer here or in Dropbox.</p>
        </div>
      </section>
    )

  const chapters = mine ? s.chapters : chaptersOf(book)
  const chapter = mine ? chapters[s.chapter] : undefined
  const playing = mine && (s.status === 'playing' || s.status === 'loading')
  const chapterLen = chapter?.lengthMs ?? 0
  const inChapter = mine && chapter ? (s.i === chapter.i ? s.ms - chapter.startMs : 0) : 0
  const bookLen = mine ? s.bookLength : bookLengthMs(book)
  const bookAt = mine ? s.bookMs : 0
  const startOrResume = pos && pos.f > 0 && pos.f < 0.999 ? 'Resume' : 'Play'
  const stats = listenStats(
    events ?? [],
    { f: pos?.f ?? 0, atMs: mine ? bookAt : (pos?.f ?? 0) * bookLen, lengthMs: bookLen, chapters, chapter: mine ? s.chapter : pos ? chapterAtTrack(chapters, pos.i, pos.ms) : undefined, rate: mine ? s.rate : 1 },
    minute * 60_000,
  )

  if (transcript) {
    return (
      <AudiobookReadAlong
        book={book}
        onClose={() => setTranscript(false)}
        extras={
          <>
            <SpeedMenu rate={mine ? s.rate : 1} />
            <SleepMenu sleep={s.sleep} />
          </>
        }
      />
    )
  }

  return (
    <section className="manage-pane ab-player" aria-label={book.title}>
      <div className="ab-top">
        <IconButton icon="back" label="Audiobooks" onClick={onBack} />
        <span className="ab-top-title">{book.title}</span>
        <span className="ab-top-gap" />
        <IconButton icon="share" label="Share listening" onClick={() => setSharing(true)} />
        <IconButton icon="closedCaption" label="Transcript" onClick={() => setTranscript(true)} />
      </div>
      {sharing ? <ListenShareDialog book={book} stats={stats} onClose={() => setSharing(false)} toast={toast} /> : null}
      <div className="ab-body">
        <div className="ab-now">
          <div className="ls-head">
            <Cover book={book} className="ls-art" />
            <div className="ls-head-text">
              <h1 className="ab-title">{book.title}</h1>
              {book.author ? <p className="ab-author">{book.author}</p> : null}
              {chapterText(stats) ? <p className="ls-chapter-no">{chapterText(stats)}</p> : null}
              <p className="ls-chapter-title">{stats.chapterTitle || (!chapterText(stats) && pos ? progressText(book, pos) : '')}</p>
            </div>
          </div>

          <div className="ab-seek">
            <input
              type="range"
              min={0}
              max={Math.max(1, chapterLen)}
              step={1000}
              value={Math.min(inChapter, chapterLen)}
              disabled={!mine || !chapterLen}
              aria-label="Position in chapter"
              aria-valuetext={`${clock(inChapter)} of ${clock(chapterLen)}`}
              onChange={(e) => chapter && audiobookPlayer.seekToBookMs(chapter.bookMs + Number(e.target.value))}
              style={{ ['--fill' as string]: `${chapterLen ? (inChapter / chapterLen) * 100 : 0}%` }}
            />
            <div className="ab-times">
              <span>{clock(inChapter)}</span>
              <span>{chapterLen ? `−${clock(chapterLen - inChapter)}` : ''}</span>
            </div>
          </div>

          <div className="ab-controls">
            <IconButton icon="skipPrev" label="Previous chapter" onClick={() => audiobookPlayer.prevChapter()} disabled={!mine} />
            <IconButton icon="replay10" label="Back 10 seconds" onClick={() => audiobookPlayer.seekBy(-10)} disabled={!mine} />
            <button
              type="button"
              className={`ab-play${playing ? ' playing' : ''}`}
              aria-label={playing ? 'Pause' : startOrResume}
              onClick={() => (mine ? audiobookPlayer.toggle() : void audiobookPlayer.open(id))}
            >
              <Icon name={playing ? 'pause' : 'play'} size={36} />
            </button>
            <IconButton icon="forward10" label="Ahead 30 seconds" onClick={() => audiobookPlayer.seekBy(30)} disabled={!mine} />
            <IconButton icon="skipNext" label="Next chapter" onClick={() => audiobookPlayer.nextChapter()} disabled={!mine || s.chapter >= chapters.length - 1} />
          </div>

          <div className="ab-extras">
            <SpeedMenu rate={mine ? s.rate : 1} />
            <SleepMenu sleep={s.sleep} />
          </div>
          <ListenSummary stats={stats} />
          {mine && s.scan ? <p className="ab-book-time muted">Reading chapters, {s.scan.done} of {s.scan.total} files</p> : null}
          {mine && s.error ? <p className="ab-error">{s.error}</p> : null}
        </div>

        <div className="ab-chapters">
          <span className="segmented" role="tablist" aria-label="Chapters or history">
            <button type="button" role="tab" aria-selected={view === 'chapters'} className={`seg${view === 'chapters' ? ' on' : ''}`} onClick={() => setView('chapters')}>
              Chapters <span className="seg-count">{chapters.length}</span>
            </button>
            <button type="button" role="tab" aria-selected={view === 'history'} className={`seg${view === 'history' ? ' on' : ''}`} onClick={() => setView('history')}>
              History
            </button>
          </span>
          {view === 'history' ? (
            <HistoryList
              c="audiobook"
              i={id}
              chapters={chapters}
              bookLengthMs={bookLen}
              onJump={(e) => {
                const [i, ms] = (e.x ?? '').split(':').map(Number)
                if (Number.isFinite(i) && Number.isFinite(ms)) void audiobookPlayer.open(id, { at: { i, ms }, play: playing })
              }}
            />
          ) : (
          <ol ref={listRef}>
            {chapters.map((c, k) => (
              <li key={`${c.i}:${c.startMs}`} className={mine && k === s.chapter ? 'current' : ''}>
                <button
                  type="button"
                  onClick={() => {
                    if (mine) audiobookPlayer.jumpToChapter(k)
                    else void audiobookPlayer.open(id, { at: { i: c.i, ms: c.startMs } })
                  }}
                >
                  <span className="ab-ch-n">{k + 1}</span>
                  <span className="ab-ch-title">{c.title}</span>
                  <span className="ab-ch-len">{c.lengthMs ? clock(c.lengthMs) : ''}</span>
                </button>
              </li>
            ))}
          </ol>
          )}
        </div>
      </div>
    </section>
  )
}

/** The mini player at the bottom while an audiobook is open and its page isn't. */
export function AudiobookBar({ onOpen }: { onOpen: (id: string) => void }) {
  const s = useAudiobookPlayer()
  const book = audiobookPlayer.book
  if (!s.bookId || !book) return null
  const chapter = s.chapters[s.chapter]
  const playing = s.status === 'playing' || s.status === 'loading'
  const chapterLen = chapter?.lengthMs ?? 0
  const inChapter = chapter && s.i === chapter.i ? s.ms - chapter.startMs : 0
  const fraction = chapterLen ? inChapter / chapterLen : 0
  return (
    <div className="queue-player ab-bar" role="region" aria-label={s.source === 'media' ? 'Now playing' : 'Audiobook playing'}>
      <div className="qp-progress ab-bar-progress" aria-hidden>
        <i style={{ width: `${Math.min(100, fraction * 100)}%` }} />
      </div>
      <div className="qp-bar">
        <button className="qp-info" onClick={() => onOpen(book.id)} title="Open the player">
          {book.cover ? <img className="qp-thumb" src={book.cover} alt="" width={48} height={48} /> : <span className="qp-thumb gen" style={{ width: 48, height: 48 }}><Icon name={s.source === 'media' ? (s.video ? 'movie' : 'musicNote') : 'headphones'} size={24} /></span>}
          <span className="qp-titles">
            <span className="qp-title">{chapter?.title ?? book.title}</span>
            <span className="qp-sub">
              {s.source === 'media' ? book.author || 'Player' : book.title}
              {chapterLen ? ` · −${clock(chapterLen - inChapter)}` : ''}
              {s.sleep ? ' · sleep timer on' : ''}
            </span>
          </span>
        </button>
        <div className="ab-bar-controls">
          <IconButton icon="replay10" label="Back 10 seconds" onClick={() => audiobookPlayer.seekBy(-10)} />
          <button type="button" className="ab-play small" aria-label={playing ? 'Pause' : 'Play'} onClick={() => audiobookPlayer.toggle()}>
            <Icon name={playing ? 'pause' : 'play'} size={26} />
          </button>
          <span className="ab-bar-wide">
            <IconButton icon="forward10" label="Ahead 30 seconds" onClick={() => audiobookPlayer.seekBy(30)} />
            <button type="button" className="mf-btn" onClick={() => void audiobookPlayer.setRate(RATES[(RATES.findIndex((r) => r >= s.rate - 0.001) + 1) % RATES.length])} title="Speed">
              {formatSpeed(s.rate)}
            </button>
          </span>
          <IconButton icon="close" label={s.source === 'media' ? 'Close the player' : 'Close the audiobook player'} onClick={() => audiobookPlayer.close()} />
        </div>
      </div>
    </div>
  )
}
