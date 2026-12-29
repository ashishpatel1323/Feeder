import { useScreenWakeLock } from '../lib/wakeLock'
import { useLiveQuery } from 'dexie-react-hooks'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { db, type Book, type Highlight, type HighlightColor } from '../lib/db'
import { onDropboxChange } from '../lib/dropbox'
import {
  ACCEPT,
  bookFile,
  bookItemId,
  deleteFromDropbox,
  ebooksSupported,
  importBook,
  uploadBook,
  refreshFromDropbox,
  removeFromDevice,
  savePosition,
} from '../lib/ebooks/library'
import { loadFoliate } from '../lib/ebooks/foliate'
import { atEnd, atStart, bookHighlightDraw, drawFixedHighlights, highlightCfiAt, markFixedPage, placeBookComments, placeBookSketches, readableContent, redrawFixedHighlights, replaceBookComments, replaceBookSketches, nextSection, pageNumbers, prevSection, reveal, setStyles } from '../lib/ebooks/nav'
import { bookCss, injectCsp, loadReaderPrefs, saveReaderPrefs, type ReaderPrefs } from '../lib/ebooks/reader'
import { deleteHighlight, HIGHLIGHT_COLORS, quoteText, saveHighlight, updateHighlight } from '../lib/highlights'
import { bookChip, trackOpen, type Where } from '../lib/history'
import { formatBytes } from '../lib/offline'
import { readAloud, type ReadAloudState } from '../lib/readaloud'
import { bookAudio } from '../lib/bookAudio'
import { BookAudioStatus } from './BookAudioPanel'
import { readerTextSize, updateSettings, type Settings } from '../lib/settings'
import { TextSizeControl } from './TextSize'
import type { FoliateView, Location, TocItem } from '../vendor/foliate-js/view.js'
import { builtToc, currentHeading, type TocSource } from '../lib/ebooks/headingToc'
import { confirmDropboxDelete, needsDropbox, useDropbox } from './DropboxPanel'
import { HighlightPopup } from './HighlightPopup'
import { commentAt, setCommentsShown, toggleOneComment } from '../lib/comments'
import { newPress, watchRightClick, type HighlightPlace } from '../lib/rightClick'
import { SketchEditor } from './SketchEditor'
import { withInkSketches } from '../lib/sketch'
import { HistoryList } from './History'
import { ImageZoom } from './ImageZoom'
import { attachImageLongPress, bookImageAt, bookImageBlob, bookImageLabel, IMAGE_EDGE } from '../lib/ebooks/images'
import { Icon, IconButton } from './Icon'
import { Player } from './Player'
import { otherDeviceText } from '../lib/device'
import { useReadElsewhere, useSharedShelf } from './elsewhere'
import { dropboxProblem, type CatalogBook } from '../lib/libraryCatalog'
import { LibraryListing, ListingUnavailable, tidyTitle, useDetailsOf, useShelfPrefs, type ListingProps, type ShelfItem } from './Shelf'
import { withDetails } from '../lib/bookMeta'
import { CoverPicker } from './CoverPicker'
import { autoStatus, effectiveStatus, markKey, setStatus } from '../lib/shelfMarks'
import { takeListen } from '../lib/homeBooks'
import { confirmDelete, confirmDeleteHighlight } from '../lib/confirmDelete'
import { pageKey, summarisePage, useVideoSummary, type SummaryClaude } from '../lib/videoSummary'
import { claudeName, VideoSummaryCard } from './VideoSummaryCard'

/**
 * The Ebooks tab: books from Dropbox (/Ebooks) and this device, read with foliate-js.
 * #/books is the library, #/books/<id> reads one (optionally at a CFI: #/books/<id>@<cfi>).
 */
export function EbooksPage(p: {
  book: string | null
  at: string | null
  settings: Settings
  onOpen: (id: string | null, at?: string) => void
  onMenu?: () => void
  toast: (m: string) => void
}) {
  if (!ebooksSupported()) return <ListingUnavailable title="Ebooks" bookTab="ebooks" />
  return p.book ? (
    <BookReader key={p.book} id={p.book} at={p.at} settings={p.settings} onBack={() => p.onOpen(null)} toast={p.toast} />
  ) : (
    <Library onOpen={(id) => p.onOpen(id)} onMenu={p.onMenu} toast={p.toast} />
  )
}

interface Job {
  key: string
  label: string
  done: number
  total: number
}

function Library(p: { onOpen: (id: string) => void; onMenu?: () => void; toast: (m: string) => void }) {
  return <LibraryListing {...useEbooksListing(p)} />
}

/** Everything this tab's listing shows and does; Books > All puts the tabs' listings together. */
export function useEbooksListing({ onOpen, onMenu, toast }: { onOpen: (id: string) => void; onMenu?: () => void; toast: (m: string) => void }): ListingProps {
  const books = useLiveQuery(() => db.books.toArray(), [])
  const positions = useLiveQuery(() => db.bookPos.toArray(), []) ?? []
  const picked = useLiveQuery(() => db.shelfStatus.where('key').startsWith('ebook:').toArray(), []) ?? []
  const pickedCovers = useLiveQuery(() => db.bookCovers.where('key').startsWith('ebook:').toArray(), []) ?? []
  const [coverFor, setCoverFor] = useState<Book | null>(null)
  const detailsOf = useDetailsOf('ebook')
  const [jobs, setJobs] = useState<Job[]>([])
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [listedAt, setListedAt] = useState<number | null>(null)
  const [downloading, setDownloading] = useState<Set<string>>(new Set())
  const [uploading, setUploading] = useState<Record<string, number>>({})
  const prefs = useShelfPrefs('ebooks', 'cards')
  const fileInput = useRef<HTMLInputElement>(null)
  const dbx = useDropbox()

  const refresh = useCallback(() => {
    setBusy(true)
    const started = Date.now()
    refreshFromDropbox()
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

  const progressOf = useMemo(() => new Map(positions.map((x) => [x.id, x])), [positions])
  const statusOf = useMemo(() => new Map(picked.map((x) => [x.key, x])), [picked])
  const coverOf = useMemo(() => new Map(pickedCovers.flatMap((x) => (x.data ? [[x.key, x.data] as const] : []))), [pickedCovers])
  const sorted = useMemo(
    () => [...(books ?? [])].sort((a, b) => (b.lastOpenedAt || 0) - (a.lastOpenedAt || 0) || b.addedAt - a.addedAt || a.title.localeCompare(b.title)),
    [books],
  )

  const onFiles = (files: File[]) => {
    for (const f of files) {
      const key = `${f.name}:${Date.now()}`
      setJobs((j) => [...j, { key, label: f.name, done: 0, total: f.size }])
      let last = 0
      importBook(f, (done, total) => {
        if (Date.now() - last < 250 && done < total) return
        last = Date.now()
        setJobs((j) => j.map((x) => (x.key === key ? { ...x, done, total } : x)))
      })
        .then((b) => toast(b.dropboxPath ? `Added ${b.title} (also in Dropbox)` : `Added ${b.title} to this device`))
        .catch((e) => toast(e instanceof Error ? e.message : String(e)))
        .finally(() => setJobs((j) => j.filter((x) => x.key !== key)))
    }
  }

  const act = async (b: Book, what: 'device' | 'dropbox') => {
    if (what === 'device') {
      const ok = await confirmDelete(
        b.dropboxPath
          ? { title: 'Remove from this device?', itemName: b.title, scope: 'this-device', confirmLabel: 'Remove', extra: 'It stays in Dropbox.' }
          : { title: 'Delete book?', itemName: b.title, scope: 'this-device', extra: "It isn't in Dropbox, so this is the only copy." },
      )
      if (!ok) return
      await removeFromDevice(b.id)
      toast(b.dropboxPath ? `Removed ${b.title} from this device; it stays in Dropbox` : `Deleted ${b.title}`)
    } else {
      if (!(await confirmDropboxDelete(b.title, b.local))) return
      try {
        await deleteFromDropbox(b.id)
        toast(`Deleted ${b.title} from Dropbox`)
      } catch (e) {
        toast(e instanceof Error ? e.message : String(e))
      }
    }
  }

  const download = async (b: Book) => {
    setDownloading((d) => new Set(d).add(b.id))
    try {
      await bookFile(b.id)
      toast(`${b.title} is on this device`)
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e))
    } finally {
      setDownloading((d) => {
        const n = new Set(d)
        n.delete(b.id)
        return n
      })
    }
  }

  const upload = async (b: Book) => {
    setUploading((u) => ({ ...u, [b.id]: 0 }))
    try {
      await uploadBook(b.id, (done, total) => setUploading((u) => ({ ...u, [b.id]: total ? done / total : 0 })))
      toast(`${b.title} is in Dropbox`)
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e))
    } finally {
      setUploading((u) => {
        const n = { ...u }
        delete n[b.id]
        return n
      })
    }
  }

  // A book only in Dropbox has just its file name here; devices that have the file read its title and author
  const readByOthers = useReadElsewhere('ebook')
  const items: ShelfItem[] = sorted.map((file) => {
    const known = file.described ? undefined : readByOthers.get(file.id)
    const b = known ? { ...file, title: known.title, author: known.author || file.author } : file
    const pos = progressOf.get(b.id)
    const f = pos?.f
    const where = otherDeviceText(pos)
    const actions: ShelfItem['actions'] = []
    if (!b.local) actions.push({ id: 'download', label: 'Download to this device', run: () => download(b) })
    if (b.local && !b.dropboxPath && uploading[b.id] === undefined) actions.push({ id: 'upload', label: 'Upload to Dropbox', run: () => needsDropbox(dbx.signedIn, toast, () => upload(b)) })
    if (b.local) actions.push({ label: b.dropboxPath ? 'Remove from this device' : 'Delete', run: () => void act(b, 'device') })
    actions.push({ label: 'Cover from the Internet', run: () => setCoverFor(b) })
    if (b.dropboxPath) actions.push({ label: 'Delete from Dropbox', run: () => void act(b, 'dropbox') })
    const mk = markKey('ebook', b.id)
    const mine = statusOf.get(mk)
    const activity = Math.max(b.lastOpenedAt || 0, pos?.ts ?? 0)
    const status = effectiveStatus(autoStatus(f, (b.lastOpenedAt || 0) > 0), mine, activity)
    return {
      status,
      sortAt: status === 'new' ? b.addedAt : Math.max(activity, mine?.ts ?? 0),
      onStatus: (st) => void setStatus(mk, st),
      key: b.id,
      title: tidyTitle(b.title),
      subtitle: b.author,
      detail: [f ? `${pos?.n ? `${pos.p} of ${pos.n} pages` : `${Math.round(f * 100)}%`} read${where ? ` ${where}` : ''}` : 'Not started', b.ext.toUpperCase(), formatBytes(b.size)].join(' · '),
      cover: coverOf.get(mk) ?? b.cover,
      coverFit: 'fit',
      coverIcon: 'book',
      where: b.local ? (b.dropboxPath ? 'both' : 'device') : 'cloud',
      progress: f,
      quick: b.local ? { icon: 'book', label: `Open ${b.title}`, run: () => onOpen(b.id) } : { icon: 'download', label: `Download and open ${b.title}`, run: () => onOpen(b.id) },
      size: b.size,
      busy: downloading.has(b.id) ? 'Downloading…' : uploading[b.id] !== undefined ? `Uploading ${Math.floor(uploading[b.id] * 100)}%` : undefined,
      onOpen: () => onOpen(b.id),
      link: `#/books/${encodeURIComponent(b.id)}`,
      actions,
      addedAt: b.addedAt,
      details: { kind: 'ebook', key: mk, fileTitle: tidyTitle(b.title), fileAuthor: b.author || undefined, onCover: () => setCoverFor(b) },
    } satisfies ShelfItem
  }).map((i) => withDetails(i, detailsOf.get(i.details.key)))

  const catalog = useMemo(
    () => books?.map((b): CatalogBook => ({ id: b.id, title: b.title, author: b.author, size: b.size, inDropbox: !!b.dropboxPath, onDevice: b.local })),
    [books],
  )
  const away = useSharedShelf('ebook', catalog, listedAt != null || !dbx.signedIn, {
    listedAt,
    coverIcon: 'book',
    coverFit: 'fit',
    signedIn: dbx.signedIn,
    problem,
    toast,
    onRefresh: refresh,
    progressOf: (id) => progressOf.get(id)?.f,
    statusOf: (id) => {
      const pos = progressOf.get(id)
      return effectiveStatus(autoStatus(pos?.f, false), statusOf.get(markKey('ebook', id)), pos?.ts ?? 0)
    },
  }).map((i) => withDetails({ ...i, cover: coverOf.get(markKey('ebook', i.key.slice('elsewhere:'.length))) ?? null }, detailsOf.get(markKey('ebook', i.key.slice('elsewhere:'.length)))))

  return {
    bookTab: 'ebooks',
    title: 'Ebooks',
    prefs,
    items: [...items, ...away],
    problem,
    emptyIcon: 'book',
    emptyText: `No books yet. Add an EPUB, MOBI, AZW3, FB2, CBZ or PDF file (you can also drop it here)${dbx.signedIn ? ', or put books in Dropbox › Apps › Feeder › Ebooks' : ''}.`,
    addLabel: 'Add book',
    addActions: [{ icon: 'book', label: 'Files…', run: () => fileInput.current?.click() }],
    dropboxFolder: 'Ebooks',
    signedIn: dbx.signedIn,
    toast,
    onMenu,
    onRefresh: refresh,
    refreshLabel: 'Check Dropbox for new books',
    refreshing: busy,
    loading: books === undefined,
    jobs: jobs.map((j) => ({ key: j.key, label: j.label, detail: `Adding${j.done ? `: ${formatBytes(j.done)} of ${formatBytes(j.total)}` : '…'}`, done: j.done, total: j.total })),
    onDropFiles: onFiles,
    children: (
      <>
        <input
          ref={fileInput}
          type="file"
          accept={ACCEPT}
          multiple
          hidden
          onChange={(e) => {
            onFiles([...(e.target.files ?? [])])
            e.target.value = ''
          }}
        />
        {coverFor ? <CoverPicker markKey={markKey('ebook', coverFor.id)} query={[coverFor.title, coverFor.author].filter(Boolean).join(' ')} audiobook={false} onClose={() => setCoverFor(null)} toast={toast} /> : null}
      </>
    ),
  }
}

const PANEL_TITLES = { toc: 'Contents', highlights: 'Highlights', look: 'Text and theme', history: 'History', summary: 'This page' } as const

type Panel = null | 'toc' | 'highlights' | 'look' | 'history' | 'summary'

/** Where a book is, for its history: "p. 41 of 310" (or "37%"), the chapter, and the CFI. */
function bookWhere(l: Location, fixed: boolean): Where {
  const f = Number.isFinite(l.fraction) ? l.fraction : 0
  const pages = pageNumbers(l, fixed)
  return { p: bookChip(f, pages ? { p: pages.page, n: pages.pages } : null), s: l.tocItem?.label, f, x: l.cfi }
}

interface Pending {
  cfi: string
  text: string
}

function BookReader({ id, at, settings, onBack, toast }: { id: string; at: string | null; settings: Settings; onBack: () => void; toast: (m: string) => void }) {
  // Reading: the screen stays on until the book is closed
  useScreenWakeLock()
  // The reader's text size on this device (Settings › Look, or Aa here), the same for articles and ZIM pages
  const textSizeRef = useRef(readerTextSize(settings))
  textSizeRef.current = readerTextSize(settings)
  const styleBook = (view: FoliateView, p: ReaderPrefs) => setStyles(view, bookCss(p, undefined, textSizeRef.current))
  const host = useRef<HTMLDivElement>(null)
  const viewRef = useRef<FoliateView | null>(null)
  const book = useLiveQuery(() => db.books.get(id), [id])
  const highlights = useLiveQuery(() => db.highlights.where('itemId').equals(bookItemId(id)).toArray().then(withInkSketches), [id]) ?? []
  const highlightsRef = useRef<Highlight[]>([])
  highlightsRef.current = highlights
  // Comments on highlights show under their paragraph (lib/comments.ts); the top bar hides them
  const showComments = settings.showComments !== false
  const showCommentsRef = useRef(showComments)
  showCommentsRef.current = showComments
  const commentCount = highlights.filter((h) => h.cfi && !h.sketch && !h.ink && h.note?.trim()).length
  const [status, setStatus] = useState<{ loading: boolean; done: number; total: number; error: string | null }>({ loading: true, done: 0, total: 0, error: null })
  const [loc, setLoc] = useState<Location | null>(null)
  const [toc, setToc] = useState<TocItem[]>([])
  // Where Contents comes from, per book: the book's own list, its printed contents page, or the
  // headings in the pages (like KOReader's alternative contents)
  const [tocSource, setTocSource] = useState<TocSource>(() => storedTocSource(id) ?? 'file')
  const [built, setBuilt] = useState<Partial<Record<TocSource, TocItem[]>>>({})
  const [fixedLayout, setFixedLayout] = useState(false)
  const [bookOpen, setBookOpen] = useState(false)
  useEffect(() => {
    const view = viewRef.current
    if (tocSource === 'file' || !bookOpen || built[tocSource] || !view || view.isFixedLayout) return
    let live = true
    const source = tocSource
    builtToc(view, source)
      .catch(() => [])
      .then((items) => live && setBuilt((b) => ({ ...b, [source]: items })))
    return () => {
      live = false
    }
  }, [tocSource, bookOpen, built])
  // The list Contents shows, when Feeder built it (null: the book's own, or still being built)
  const ownToc = tocSource !== 'file' && !fixedLayout ? (built[tocSource] ?? null) : null
  const tocPending = tocSource !== 'file' && !fixedLayout && !built[tocSource]
  const [panel, setPanel] = useState<Panel>(null)
  const [prefs, setPrefs] = useState<ReaderPrefs>(loadReaderPrefs)
  const prefsRef = useRef(prefs)
  prefsRef.current = prefs
  /** A picture from the book open full screen to zoom (an object URL) and its caption. */
  const [zoom, setZoom] = useState<{ src: string; label: string } | null>(null)
  const openImage = async (el: Element) => {
    const blob = await bookImageBlob(el).catch(() => null)
    if (blob) setZoom({ src: URL.createObjectURL(blob), label: bookImageLabel(el) })
  }
  const closeZoom = () =>
    setZoom((z) => {
      if (z) URL.revokeObjectURL(z.src)
      return null
    })
  const [pending, setPending] = useState<Pending | null>(null)
  const [editing, setEditing] = useState<Highlight | null>(null)
  /** Where the highlight options open: at the pointer, or beside the text */
  const [popupAt, setPopupAt] = useState<HighlightPlace | null>(null)
  const press = useRef(newPress())
  /** A margin sketch being drawn: for a selection or an existing sketch. */
  const [sketching, setSketching] = useState<{ pending: Pending } | { id: string } | null>(null)
  /** Opens a tapped highlight: sketches in the sketch editor, the rest in the highlight bar. */
  const openHighlight = (h: Highlight) => {
    if (h.sketch) {
      setEditing(null)
      setSketching({ id: h.id })
    } else {
      setPopupAt(press.current.at)
      setEditing(h)
    }
  }
  const openHighlightRef = useRef(openHighlight)
  openHighlightRef.current = openHighlight
  const [ra, setRa] = useState<ReadAloudState>(readAloud.state)
  useEffect(() => readAloud.subscribe(setRa), [])
  const itemId = bookItemId(id)
  const listening = ra.itemId === itemId && (ra.status !== 'idle' || ra.muted)
  /** Read aloud reached the end of a chapter: keep going in the next one once it loads. */
  const continueNext = useRef(false)
  const titleRef = useRef('')
  titleRef.current = book?.title ?? ''

  // Opening the book
  useEffect(() => {
    let live = true
    let saveTimer = 0
    const abort = new AbortController()
    const el = host.current!
    // History: opened once the first page shows, closed with the reader
    const opened = trackOpen('ebook', id, () => {
      const l = viewRef.current?.lastLocation
      return l ? bookWhere(l, !!viewRef.current?.isFixedLayout) : null
    })
    // Home's Play on an ebook: read aloud once the first page shows
    if (takeListen(id)) continueNext.current = true
    ;(async () => {
      await loadFoliate()
      const file = await bookFile(id, (done, total) => live && setStatus((s) => ({ ...s, done, total })), abort.signal)
      if (!live) return
      const { makeBook } = await loadFoliate()
      const b = await makeBook(file)
      // Books can carry scripts; never run them (they'd share this app's storage)
      b.transformTarget?.addEventListener('data', (e) => {
        const d = (e as CustomEvent<{ type: string; data: unknown }>).detail
        if (/html|xml/.test(d.type) && !/svg|ncx|opf|oebps-package/.test(d.type)) {
          d.data = Promise.resolve(d.data).then((x) => (typeof x === 'string' ? injectCsp(x) : x))
        }
      })
      const view = document.createElement('foliate-view') as FoliateView
      view.className = 'book-view'
      el.append(view)
      viewRef.current = view
      await view.open(b)
      if (!live) return
      setToc(b.toc ?? [])
      setFixedLayout(view.isFixedLayout)
      setBookOpen(true)
      // No contents list in the file: build one from the headings, as KOReader does
      if (!b.toc?.length && storedTocSource(id) === null) setTocSource('headings')
      view.renderer.setAttribute('flow', loadReaderPrefs().flow)
      view.renderer.setAttribute('max-inline-size', '720px')
      view.renderer.setAttribute('gap', '6%')
      styleBook(view, loadReaderPrefs())
      view.addEventListener('relocate', (e) => {
        const l = (e as CustomEvent<Location>).detail
        setLoc(l)
        opened.touch()
        // Fixed-layout pages (PDF) may already be loaded: carry on reading aloud once the page shows
        if (continueNext.current && view.isFixedLayout) {
          continueNext.current = false
          window.setTimeout(() => startListening(0), 300)
        }
        window.clearTimeout(saveTimer)
        saveTimer = window.setTimeout(() => void savePosition(id, l.cfi, l.fraction ?? 0, pageNumbers(l, view.isFixedLayout)), 800)
      })
      view.addEventListener('create-overlay', () => {
        // Sketches show as strips in reflowable books (placeBookSketches), as highlights on PDF pages
        for (const h of highlightsRef.current) if (h.cfi && !h.ink && (!h.sketch || view.isFixedLayout)) void view.addAnnotation({ value: h.cfi, color: h.color })
      })
      view.addEventListener('draw-annotation', async (e) => {
        const { draw, annotation } = (e as CustomEvent<{ draw: (f: unknown, o: unknown) => void; annotation: { value: string; color?: HighlightColor } }>).detail
        const { Overlayer } = await import('../vendor/foliate-js/overlayer.js')
        const swatch = HIGHLIGHT_COLORS.find((c) => c.id === annotation.color)?.swatch ?? '#ffe066'
        // A highlight with a comment also shows its comment's number after the words
        if (view.isFixedLayout) draw(Overlayer.highlight, { color: swatch })
        else draw(...bookHighlightDraw(Overlayer.highlight, annotation.value, annotation.color ?? 'yellow', swatch, { paper: paperTheme() }))
      })
      view.addEventListener('show-annotation', (e) => {
        const { value } = (e as CustomEvent<{ value: string }>).detail
        const h = highlightsRef.current.find((x) => x.cfi === value)
        if (h) {
          setPending(null)
          openHighlightRef.current(h)
        }
      })
      view.addEventListener('load', (e) => {
        const { doc, index } = (e as CustomEvent<{ doc: Document; index: number }>).detail
        markFixedPage(view, doc)
        drawFixedHighlights(view, doc, index, highlightsRef.current)
        placeBookSketches(view, doc, index, highlightsRef.current)
        placeBookComments(view, doc, index, highlightsRef.current, { paper: paperTheme() })
        setCommentsShown(doc.documentElement, showCommentsRef.current)
        const takeSelection = (at?: { x: number; y: number }) => {
          const sel = doc.getSelection()
          if (!sel || sel.isCollapsed || !sel.rangeCount) return false
          const range = sel.getRangeAt(0)
          const text = range.toString().trim()
          if (!text) return false
          setPopupAt(at ?? { beside: range.cloneRange() })
          setEditing(null)
          setPending({ cfi: view.getCFI(index, range), text })
          return true
        }
        // The options open beside selected text; with a mouse, on a right-click
        let selTimer = 0
        doc.addEventListener('selectionchange', () => {
          window.clearTimeout(selTimer)
          if (!press.current.mouse) selTimer = window.setTimeout(() => takeSelection(), 300)
        })
        watchRightClick(doc, press.current, {
          highlight: (c) => {
            const strip = (c.target as Element | null)?.closest?.('.feeder-sketch') as HTMLElement | null
            const cfi = strip ? '' : highlightCfiAt(view, doc, index, c, highlightsRef.current.flatMap((x) => (x.cfi ? [x.cfi] : [])))
            const h = highlightsRef.current.find((x) => (strip ? x.id === strip.dataset.sketch : !!cfi && x.cfi === cfi))
            if (!h) return false
            setPending(null)
            openHighlightRef.current(h)
            return true
          },
          selection: () => takeSelection(press.current.at),
        })
        doc.addEventListener('keydown', onKey)
        if (!view.isFixedLayout) attachImageLongPress(doc, (el) => void openImage(el))
        // Taps near the edges turn pages (swipes are handled by foliate-js)
        doc.addEventListener('click', (c) => {
          // A tap on a comment opens its highlight; with comments hidden, a bubble opens just that one
          const card = commentAt(c.target)
          if (card) {
            if (!showCommentsRef.current && !card.classList.contains('open')) {
              toggleOneComment(card)
              return
            }
            const h = highlightsRef.current.find((x) => x.id === card.dataset.hl)
            if (h) {
              setPending(null)
              openHighlightRef.current(h)
            }
            return
          }
          // A tap on a sketch opens it to edit
          const strip = (c.target as Element | null)?.closest?.('.feeder-sketch') as HTMLElement | null
          const sk = strip?.dataset.sketch ? highlightsRef.current.find((x) => x.id === strip.dataset.sketch) : undefined
          if (sk) {
            setPending(null)
            openHighlightRef.current(sk)
            return
          }
          if (doc.getSelection()?.isCollapsed === false) return
          if ((c.target as Element | null)?.closest?.('a[href]')) return
// The page's iframe is as wide as the whole chapter: measure the tap on the screen instead
          const frame = doc.defaultView?.frameElement?.getBoundingClientRect()
          const x = (frame?.left ?? 0) + c.clientX
          const box = view.getBoundingClientRect()
          const frac = box.width ? (x - box.left) / box.width : 0.5
          // A tap (or click) on a picture opens it to zoom, except right at the edges, which turn pages
          const pic = view.isFixedLayout || frac < IMAGE_EDGE || frac > 1 - IMAGE_EDGE ? null : bookImageAt(c.target)
          if (pic) void openImage(pic)
          else if (frac < 0.22) void view.goLeft()
          else if (frac > 0.78) void view.goRight()
        })
        if (continueNext.current) {
          continueNext.current = false
          window.setTimeout(() => startListening(0), 50)
        }
      })

      const pos = await db.bookPos.get(id)
      await view.init({ lastLocation: at || pos?.cfi || null, showTextStart: !at && !pos })
      if (live) setStatus({ loading: false, done: 0, total: 0, error: null })
    })().catch((e) => {
      if (live && !abort.signal.aborted) setStatus({ loading: false, done: 0, total: 0, error: e instanceof Error ? e.message : String(e) })
    })
    return () => {
      live = false
      abort.abort()
      window.clearTimeout(saveTimer)
      const v = viewRef.current
      opened.stop()
      if (v?.lastLocation) void savePosition(id, v.lastLocation.cfi, v.lastLocation.fraction ?? 0, pageNumbers(v.lastLocation, v.isFixedLayout))
      if (readAloud.state.itemId === bookItemId(id)) readAloud.stop()
      readAloud.revealHook = null
      bookAudio.setBook(null, null, '', true, 3, true)
      v?.close()
      v?.remove()
      viewRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  // Jumping to a highlight from the Highlights page while the book is open
  useEffect(() => {
    if (at && viewRef.current && !status.loading) void viewRef.current.goTo(at)
  }, [at, status.loading])

  // Highlights added, recolored or synced while reading
  const drawn = useRef(new Map<string, HighlightColor>())
  useEffect(() => {
    const view = viewRef.current
    if (!view || status.loading) return
    const now = new Map(highlights.filter((h) => h.cfi && !h.ink && (!h.sketch || view.isFixedLayout)).map((h) => [h.cfi!, h.color]))
    for (const [cfi, color] of now) if (drawn.current.get(cfi) !== color) void view.addAnnotation({ value: cfi, color })
    for (const cfi of drawn.current.keys()) if (!now.has(cfi)) void view.deleteAnnotation({ value: cfi })
    drawn.current = now
    redrawFixedHighlights(view, highlights)
  }, [highlights, status.loading])

  // Sketches added, edited or synced while reading: place the strips again when they change
  const sketchKey = highlights.filter((h) => h.sketch).map((h) => `${h.id}:${h.color}:${h.sketch!.length}:${h.modifiedAt ?? 0}`).join('|')
  useEffect(() => {
    if (status.loading) return
    replaceBookSketches(viewRef.current, highlightsRef.current)
  }, [sketchKey, status.loading])

  // Comments added, edited or synced while reading, or the book's colours changed: place the cards again
  const commentKey = highlights.filter((h) => h.note?.trim()).map((h) => `${h.id}:${h.color}:${h.note}:${h.modifiedAt ?? 0}`).join('|')
  useEffect(() => {
    if (status.loading) return
    replaceBookComments(viewRef.current, highlightsRef.current, { paper: paperTheme() })
  }, [commentKey, status.loading, prefs.theme])
  useEffect(() => {
    for (const { doc } of viewRef.current?.renderer.getContents() ?? []) if (doc) setCommentsShown(doc.documentElement, showComments)
  }, [showComments, status.loading])

  useEffect(() => {
    if (viewRef.current) styleBook(viewRef.current, prefs)
    viewRef.current?.renderer?.setAttribute('flow', prefs.flow)
    saveReaderPrefs(prefs)
  }, [prefs, settings.readerTextSize])

  const onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null
    if (t && /INPUT|TEXTAREA|SELECT/.test(t.tagName)) return
    const view = viewRef.current
    if (!view) return
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
      e.preventDefault()
      void view.goLeft()
    } else if (e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey)) {
      e.preventDefault()
      void view.goRight()
    } else if (e.key === ' ' && e.shiftKey) {
      e.preventDefault()
      void view.goLeft()
    }
  }
  useEffect(() => {
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  /** Read aloud from the top of the current page (or `offset` into the chapter). */
  const startListening = (offset?: number) => {
    const view = viewRef.current
    const c = readableContent(view)
    if (!view || !c?.doc.body) return
    readAloud.title = titleRef.current
    readAloud.artist = view.lastLocation?.tocItem?.label ?? ''
    readAloud.attach(c.doc.body, itemId, c.doc.documentElement.lang || undefined)
    readAloud.revealHook = (r) => {
      const shown = viewRef.current?.lastLocation?.range
      try {
        if (shown && r.compareBoundaryPoints(Range.START_TO_START, shown) >= 0 && r.compareBoundaryPoints(Range.START_TO_END, shown) <= 0) return true
      } catch {
        // a range from a chapter that's no longer shown
      }
      void reveal(viewRef.current, r)
      return true
    }
    // Chapters after this one are spoken ahead with the natural voice (bookAudio.ts)
    readAloud.storedAudio = bookAudio
    bookAudio.setBook(id, view, settings.readAloudVoice, settings.readAloudKokoroUseGpu, settings.bookAudioAhead, settings.bookAudioDeletePlayed)
    bookAudio.setPosition(view.lastLocation?.section?.current ?? -1)
    readAloud.onFinished = (done) => {
      if (done !== itemId) return
      const v = viewRef.current
      if (!v) return
      if (atEnd(v)) {
        // Read to the end: the book's audio is no longer needed
        void bookAudio.finished(id)
        return
      }
      continueNext.current = true
      void nextSection(v)
    }
    let from = offset
    if (from === undefined) {
      const r = view.lastLocation?.range
      from = r ? Math.max(0, readAloud.offsetOf(r.startContainer, r.startOffset)) : 0
    }
    readAloud.play(from)
  }

  const saveNew = async (color: HighlightColor, note: string) => {
    if (!pending) return
    const h: Highlight = {
      id: crypto.randomUUID(),
      itemId,
      itemTitle: book?.title ?? '',
      itemLink: null,
      feedTitle: book?.author ?? '',
      imageUrl: null,
      text: pending.text,
      start: 0,
      prefix: '',
      color,
      note: note.trim(),
      createdAt: Date.now(),
      cfi: pending.cfi,
    }
    await saveHighlight(h)
    viewRef.current?.deselect()
    setPending(null)
    toast('Highlighted')
  }

  const closeBar = () => {
    setPending(null)
    setEditing(null)
  }

  // Summarise this page with Claude (Settings › Summaries: Claude Code on the Mac or Claude cloud)
  const pageCfi = loc?.cfi ?? null
  const pageSummary = useVideoSummary(pageCfi ? pageKey(id, pageCfi) : '')
  const summariseThisPage = (c: SummaryClaude = settings.videoSummaryClaude) => {
    const l = viewRef.current?.lastLocation
    if (!l?.cfi) return
    const title = [book?.title, l.tocItem?.label].filter(Boolean).join(' — ')
    void summarisePage(id, l.cfi, title, l.range?.toString() ?? '', c)
    setPanel('summary')
  }

  const fraction = Number.isFinite(loc?.fraction) ? loc!.fraction : 0
  const chapter = (ownToc ? currentHeading(ownToc, loc?.cfi)?.label : null) ?? loc?.tocItem?.label ?? ''
  const pages = pageNumbers(loc, !!viewRef.current?.isFixedLayout)
  const pageLabel = pages ? `${pages.page} / ${pages.pages}` : ''

  return (
    <section className={`book-reader theme-${prefs.theme}`} aria-label={book?.title ?? 'Book'}>
      <header className="zim-bar book-bar">
        <IconButton icon="back" label="Ebooks" onClick={onBack} />
        <span className="zim-titles">
          <span className="zim-book-title">{book?.title ?? ''}</span>
          {chapter ? <span className="zim-page-title">{chapter}</span> : null}
        </span>
        <span className="book-bar-actions">
          <IconButton icon="toc" label="Contents" onClick={() => setPanel(panel === 'toc' ? null : 'toc')} />
          <IconButton icon="highlight" label={`Highlights (${highlights.length})`} onClick={() => setPanel(panel === 'highlights' ? null : 'highlights')} />
          {commentCount ? (
            <button
              type="button"
              className={`hl-chip${showComments ? ' on' : ''}`}
              onClick={() => void updateSettings({ showComments: !showComments })}
              title={showComments ? 'Hide comments' : 'Show comments'}
              aria-pressed={showComments}
            >
              <Icon name="comment" size={18} /> <span><span className="narrow-label">Comments </span>{commentCount}</span>
            </button>
          ) : null}
          <IconButton icon="textSize" label="Text size and theme" onClick={() => setPanel(panel === 'look' ? null : 'look')} />
          <IconButton icon="history" label="History" onClick={() => setPanel(panel === 'history' ? null : 'history')} />
          <IconButton
            icon="summarize"
            label={`Summarise this page with ${claudeName(settings.videoSummaryClaude)}`}
            onClick={() => (panel === 'summary' ? setPanel(null) : pageSummary ? setPanel('summary') : summariseThisPage())}
            disabled={status.loading || !!status.error}
          />
          <IconButton icon="headphones" label="Listen: read aloud" text="Listen" onClick={() => (listening ? readAloud.toggle() : startListening())} disabled={status.loading || !!status.error} className="bar-primary" />
        </span>
      </header>

      <div className="book-body">
        <div ref={host} className="book-host" />
        {status.loading ? (
          <div className="book-status">
            <p>{status.total ? `Downloading from Dropbox: ${formatBytes(status.done)} of ${formatBytes(status.total)}` : 'Opening…'}</p>
            {status.total ? <progress max={status.total} value={status.done} /> : null}
          </div>
        ) : null}
        {status.error ? (
          <div className="book-status">
            <p>{status.error}</p>
          </div>
        ) : null}
        {!status.loading && !status.error ? (
          <>
            <button type="button" className="book-turn left" aria-label="Previous page" onClick={() => void viewRef.current?.goLeft()}>
              <Icon name="prev" size={24} />
            </button>
            <button type="button" className="book-turn right" aria-label="Next page" onClick={() => void viewRef.current?.goRight()}>
              <Icon name="next" size={24} />
            </button>
          </>
        ) : null}

        {panel ? (
          <aside className="book-panel" aria-label={PANEL_TITLES[panel]}>
            <div className="book-panel-head">
              <h2>{PANEL_TITLES[panel]}</h2>
              <IconButton icon="close" label="Close" onClick={() => setPanel(null)} />
            </div>
            {panel === 'toc' ? (
              <div className="book-toc-wrap">
                {fixedLayout ? null : (
                  <div className="book-toc-source">
                    <span>From</span>
                    <span className="segmented" role="radiogroup" aria-label="Where the contents come from">
                      {TOC_SOURCES.map(([value, label]) => (
                        <button
                          key={value}
                          type="button"
                          role="radio"
                          aria-checked={tocSource === value}
                          className={`seg${tocSource === value ? ' on' : ''}`}
                          onClick={() => {
                            setTocSource(value)
                            localStorage.setItem(tocSourceKey(id), value)
                          }}
                        >
                          {label}
                        </button>
                      ))}
                    </span>
                  </div>
                )}
                {tocPending ? (
                  <p className="book-toc-empty">{tocSource === 'page' ? 'Reading the contents page…' : 'Reading the headings…'}</p>
                ) : ownToc && !ownToc.length ? (
                  <p className="book-toc-empty">{tocSource === 'page' ? 'No contents page found in this book.' : 'This book has no headings.'}</p>
                ) : (
                  <TocList
                    items={ownToc ?? toc}
                    current={ownToc ? (currentHeading(ownToc, loc?.cfi)?.href ?? null) : (loc?.tocItem?.href ?? null)}
                    onGo={(href) => {
                      void viewRef.current?.goTo(href)
                      if (window.innerWidth < 900) setPanel(null)
                    }}
                  />
                )}
              </div>
            ) : panel === 'highlights' ? (
              highlights.length ? (
                <div className="book-hls">
                  {[...highlights]
                    .sort((a, b) => a.createdAt - b.createdAt)
                    .map((h) => (
                      <button
                        key={h.id}
                        type="button"
                        className="book-hl"
                        onClick={() => {
                          if (h.cfi) void viewRef.current?.goTo(h.cfi)
                          if (window.innerWidth < 900) setPanel(null)
                        }}
                      >
                        <span className={`book-hl-swatch hl-${h.color}`} />
                        <span className="book-hl-text">
                          {h.text}
                          {h.note ? <span className="book-hl-note">{h.note}</span> : null}
                        </span>
                      </button>
                    ))}
                </div>
              ) : (
                <p className="muted">Select text in the book to highlight it.</p>
              )
            ) : panel === 'summary' ? (
              pageSummary ? (
                <VideoSummaryCard summary={pageSummary} claude={settings.videoSummaryClaude} onSummarise={(c) => summariseThisPage(c)} onSeek={() => undefined} />
              ) : (
                <div className="book-sum-empty">
                  <p className="muted">No summary of this page yet.</p>
                  <button type="button" className="chip" onClick={() => summariseThisPage()}>
                    <Icon name="summarize" size={18} /> Summarise this page
                  </button>
                </div>
              )
            ) : panel === 'history' ? (
              <HistoryList
                c="ebook"
                i={id}
                toc={flatToc(toc)}
                onJump={(e) => {
                  if (e.x) void viewRef.current?.goTo(e.x)
                  if (window.innerWidth < 900) setPanel(null)
                }}
              />
            ) : (
              <LookPanel prefs={prefs} settings={settings} onChange={setPrefs} />
            )}
          </aside>
        ) : null}
      </div>

      <footer className="book-foot">
        <input
          type="range"
          min={0}
          max={1}
          step={0.001}
          value={fraction}
          aria-label="Position in the book"
          onChange={(e) => void viewRef.current?.goToFraction(Number(e.target.value))}
          disabled={status.loading}
        />
        <span className="book-pct">{pageLabel ? `${pageLabel} · ` : ''}{Math.round(fraction * 100)}%</span>
      </footer>

      {popupAt && (pending || editing) ? (
        <HighlightPopup
          key={'x' in popupAt ? `${popupAt.x},${popupAt.y}` : editing?.id}
          place={popupAt}
          existing={editing}
          onSave={async (color, note) => {
            if (editing) {
              await updateHighlight(editing.id, { color, note: note.trim() })
              setEditing({ ...editing, color, note: note.trim() })
            } else await saveNew(color, note)
          }}
          onShare={async (color, note) => {
            const text = quoteText({ text: pending?.text ?? editing!.text, itemTitle: book?.title ?? '', feedTitle: book?.author ?? '', itemLink: null }, note)
            if (!editing) await saveNew(color, note)
            if (navigator.share) await navigator.share({ text }).catch(() => undefined)
            else {
              await navigator.clipboard.writeText(text)
              toast('Quote copied')
            }
          }}
          onCopyText={async (note) => {
            await navigator.clipboard.writeText(quoteText({ text: pending?.text ?? editing!.text, itemTitle: book?.title ?? '', feedTitle: book?.author ?? '', itemLink: null }, note))
            toast('Copied')
          }}
          onDelete={async () => {
            if (!editing) return
            if (!(await confirmDeleteHighlight(editing.text))) return
            await deleteHighlight(editing.id)
            setEditing(null)
            toast('Highlight deleted')
          }}
          onClose={closeBar}
          onSketch={
            pending
              ? () => {
                  setSketching({ pending })
                  setPending(null)
                  viewRef.current?.deselect()
                }
              : undefined
          }
        />
      ) : null}
      {zoom ? <ImageZoom src={zoom.src} label={zoom.label} onClose={closeZoom} /> : null}
      {sketching ? (() => {
        const existing = 'id' in sketching ? highlights.find((h) => h.id === sketching.id) : undefined
        if ('id' in sketching && !existing) return null
        return (
          <SketchEditor
            quote={'pending' in sketching ? sketching.pending.text : existing!.text}
            initial={existing?.sketch ?? null}
            initialColor={existing?.color ?? 'pink'}
            onClose={() => setSketching(null)}
            onSave={async (sketch, color) => {
              if (existing) await updateHighlight(existing.id, { sketch, color })
              else if ('pending' in sketching) {
                await saveHighlight({
                  id: crypto.randomUUID(),
                  itemId,
                  itemTitle: book?.title ?? '',
                  itemLink: null,
                  feedTitle: book?.author ?? '',
                  imageUrl: null,
                  text: sketching.pending.text,
                  start: 0,
                  prefix: '',
                  color,
                  note: '',
                  createdAt: Date.now(),
                  cfi: sketching.pending.cfi,
                  sketch,
                })
                toast('Sketch saved')
              }
              setSketching(null)
            }}
            onDelete={
              existing
                ? async () => {
                    if (!(await confirmDeleteHighlight(existing.text))) return
                    await deleteHighlight(existing.id)
                    setSketching(null)
                    toast('Sketch deleted')
                  }
                : undefined
            }
          />
        )
      })() : null}

      {listening ? (
        <Player
          state={ra}
          settings={settings}
          currentTitle={chapter || (book?.title ?? '')}
          hasPrev={!atStart(viewRef.current)}
          hasNext={!atEnd(viewRef.current)}
          nextTitle={null}
          onPrev={() => {
            continueNext.current = true
            readAloud.stop()
            void prevSection(viewRef.current)
          }}
          onNext={() => {
            continueNext.current = true
            readAloud.stop()
            void nextSection(viewRef.current)
          }}
          status={<BookAudioStatus settings={settings} />}
        />
      ) : null}
    </section>
  )
}

const tocSourceKey = (id: string) => `feeder.bookTocSource.${id}`
const TOC_SOURCES: [TocSource, string][] = [
  ['file', 'Book'],
  ['page', 'Contents page'],
  ['headings', 'Headings'],
]
function storedTocSource(id: string): TocSource | null {
  const v = localStorage.getItem(tocSourceKey(id))
  return v === 'file' || v === 'page' || v === 'headings' ? v : null
}

/** The contents in reading order, sub-chapters after their chapter: what the History card counts chapters by */
function flatToc(items: TocItem[]): string[] {
  return items.flatMap((t) => [t.label, ...flatToc(t.subitems ?? [])])
}

function TocList({ items, current, onGo, depth = 0 }: { items: TocItem[]; current: string | null; onGo: (href: string) => void; depth?: number }) {
  return (
    <ul className="book-toc" style={depth ? { paddingLeft: 14 } : undefined}>
      {items.map((t, i) => (
        <li key={`${t.href}:${i}`}>
          <button type="button" className={t.href === current ? 'on' : ''} onClick={() => onGo(t.href)}>
            {t.label?.trim() || 'Untitled'}
          </button>
          {t.subitems?.length ? <TocList items={t.subitems} current={current} onGo={onGo} depth={depth + 1} /> : null}
        </li>
      ))}
    </ul>
  )
}

function LookPanel({ prefs, settings, onChange }: { prefs: ReaderPrefs; settings: Settings; onChange: (p: ReaderPrefs) => void }) {
  return (
    <div className="book-look">
      <div className="book-look-row book-look-size">
        <span>Text size</span>
        <TextSizeControl s={settings} />
      </div>
      <label className="book-look-row">
        <span>Line spacing</span>
        <input type="range" min={1.2} max={2} step={0.1} value={prefs.lineHeight} onChange={(e) => onChange({ ...prefs, lineHeight: Number(e.target.value) })} />
      </label>
      <div className="book-look-row">
        <span>Theme</span>
        <span className="book-look-steps">
          {(['auto', 'light', 'sepia', 'dark'] as const).map((t) => (
            <button key={t} type="button" className={`mf-btn${prefs.theme === t ? ' primary' : ''}`} onClick={() => onChange({ ...prefs, theme: t })}>
              {t === 'auto' ? 'App' : t[0].toUpperCase() + t.slice(1)}
            </button>
          ))}
        </span>
      </div>
      <div className="book-look-row">
        <span>Pages</span>
        <span className="book-look-steps">
          <button type="button" className={`mf-btn${prefs.flow === 'paginated' ? ' primary' : ''}`} onClick={() => onChange({ ...prefs, flow: 'paginated' })}>
            Turn pages
          </button>
          <button type="button" className={`mf-btn${prefs.flow === 'scrolled' ? ' primary' : ''}`} onClick={() => onChange({ ...prefs, flow: 'scrolled' })}>
            Scroll
          </button>
        </span>
      </div>
      <label className="book-look-row">
        <input type="checkbox" checked={prefs.publisherFont} onChange={(e) => onChange({ ...prefs, publisherFont: e.target.checked })} />
        <span>Use the book&apos;s own fonts</span>
      </label>
    </div>
  )
}

/** Whether the app is in the Paper (e-ink) theme: comment cards go black on white. */
function paperTheme(): boolean {
  return document.documentElement.dataset.theme === 'paper'
}
