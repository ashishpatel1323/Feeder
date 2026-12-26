import { useScreenWakeLock } from '../lib/wakeLock'
import { useLiveQuery } from 'dexie-react-hooks'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { db, type Highlight, type HighlightColor } from '../lib/db'
import { deleteHighlight, quoteText, saveHighlight, updateHighlight } from '../lib/highlights'
import { trackOpen } from '../lib/history'
import { noteZimPage } from '../lib/recent'
import { readAloud, type ReadAloudState } from '../lib/readaloud'
import { updateSettings, type Settings } from '../lib/settings'
import { relativeUrl } from '../lib/zim/address'
import { firstVisibleText, highlightAt, injectMarkStyles, keepInView, paintHighlights, parseZimItemId, readableRoot, scrollToRange, selectionAnchor, sketchAt, zimItemId } from '../lib/zim/marks'
import { withInkSketches } from '../lib/sketch'
import { formatBytes } from '../lib/offline'
import { onDropboxChange, type DropboxFile } from '../lib/dropbox'
import {
  catalogIcon,
  deleteBook,
  deleteFromDropbox,
  downloadFromDropbox,
  downloadUrl,
  listDropboxZims,
  sameStem,
  sameZim,
  zimDetailsKey,
  uploadToDropbox,
  importFile,
  lastPath,
  listBooks,
  onLibraryChange,
  openBook,
  parseZimUrl,
  rememberPath,
  searchCatalog,
  storageUsage,
  zimSupported,
  zimUrl,
  type CatalogEntry,
  type ZimBook,
} from '../lib/zim/library'
import { confirmDropboxDelete, needsDropbox, useDropbox } from './DropboxPanel'
import { useReadElsewhere, useSharedShelf } from './elsewhere'
import { dropboxProblem, zimCatalogId, type CatalogBook } from '../lib/libraryCatalog'
import { LibraryListing, ListingUnavailable, useDetailsOf, useShelfPrefs, type ListingProps, type ShelfItem } from './Shelf'
import { withDetails, zimSource } from '../lib/bookMeta'
import { autoStatus, effectiveStatus, markKey, setStatus } from '../lib/shelfMarks'
import { HighlightPopup } from './HighlightPopup'
import { commentAt, ringOnHover, setCommentsShown, toggleOneComment } from '../lib/comments'
import { newPress, watchRightClick, type HighlightPlace } from '../lib/rightClick'
import { SketchEditor } from './SketchEditor'
import { HistoryList } from './History'
import { Icon, IconButton } from './Icon'
import { summariseZimPage, useVideoSummary, zimKey, type SummaryClaude } from '../lib/videoSummary'
import { claudeName, VideoSummaryCard } from './VideoSummaryCard'
import { Player } from './Player'
import { confirmDelete, confirmDeleteHighlight } from '../lib/confirmDelete'
import { cancelZimit, cancelZimitLogin, saveZimitLogin, startZimit, startZimitLogin, zimitFileUrl, zimitJobs, zimitLogin, zimitStatus, zimitTaken, type ZimitJob, type ZimitLogin, type ZimitStatus } from '../lib/zim/create'
import { Modal } from './Dialogs'

/**
 * The ZIM tab: offline websites (Wikipedia, Stack Exchange, docs made with zimit…) kept on this
 * device. #/zim is the library, #/zim/<book> reads one book.
 */
/** A page to go to in the open book (from search); n changes each time, so the same page can be asked for again. */
export interface ZimJump {
  path: string
  n: number
  /** A highlight on that page to scroll to. */
  highlight?: string
}

export function ZimPage(p: { book: string | null; jump?: ZimJump | null; settings: Settings; onOpen: (id: string | null) => void; onMenu?: () => void; toast: (m: string) => void }) {
  if (!zimSupported()) return <ListingUnavailable title="ZIM library" bookTab="zim" />
  return p.book ? <ZimReader key={p.book} id={p.book} jump={p.jump ?? null} settings={p.settings} onBack={() => p.onOpen(null)} toast={p.toast} /> : <ZimLibrary onOpen={p.onOpen} onMenu={p.onMenu} toast={p.toast} />
}

const REMOTE_KEY = 'feeder.zimDropbox'
function lastRemote(): DropboxFile[] | null {
  try {
    const r = JSON.parse(localStorage.getItem(REMOTE_KEY) ?? 'null') as DropboxFile[] | null
    return Array.isArray(r) ? r : null
  } catch {
    return null
  }
}
function rememberRemote(r: DropboxFile[] | null) {
  try {
    if (r) localStorage.setItem(REMOTE_KEY, JSON.stringify(r))
    else localStorage.removeItem(REMOTE_KEY)
  } catch {
    /* private mode */
  }
}

interface Job {
  key: string
  label: string
  done: number
  total: number
  abort: AbortController
}

function ZimLibrary(p: { onOpen: (id: string) => void; onMenu?: () => void; toast: (m: string) => void }) {
  return <LibraryListing {...useZimListing(p)} />
}

/** Everything this tab's listing shows and does; Books > All puts the tabs' listings together. */
export function useZimListing({ onOpen, onMenu, toast }: { onOpen: (id: string) => void; onMenu?: () => void; toast: (m: string) => void }): ListingProps {
  const [books, setBooks] = useState<ZimBook[] | null>(null)
  const [broken, setBroken] = useState<string[]>([])
  const [usage, setUsage] = useState<{ used: number; quota: number } | null>(null)
  const [jobs, setJobs] = useState<Job[]>([])
  const [catalog, setCatalog] = useState(false)
  // Dropbox's list as last read, so the first moments and a spell offline don't say "only here" about sites that are in Dropbox
  const [remote, setRemoteNow] = useState<DropboxFile[] | null>(lastRemote)
  const setRemote = useCallback((r: DropboxFile[] | null) => {
    setRemoteNow(r)
    rememberRemote(r)
  }, [])
  const [listedAt, setListedAt] = useState<number | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const dbx = useDropbox()
  // Create ZIM from URL (Mac app only): crawls running on this Mac
  const [zimit, setZimit] = useState<ZimitStatus | null>(null)
  const [creating, setCreating] = useState(false)
  const [crawls, setCrawls] = useState<ZimitJob[]>([])
  const handled = useRef(new Set<string>())
  const uploadWhenDone = useRef(new Set<string>())
  useEffect(() => {
    void zimitStatus().then(setZimit)
  }, [])
  const prefs = useShelfPrefs('zim', 'cards')
  const picked = useLiveQuery(() => db.shelfStatus.where('key').startsWith('zim:').toArray(), []) ?? []
  // When each site was last opened, on any device (History syncs)
  const opens = useLiveQuery(() => db.recent.filter((e) => e.t === 'zim' && !e.del).toArray(), []) ?? []
  const statusOf = useMemo(() => new Map(picked.map((x) => [x.key, x])), [picked])
  const detailsOf = useDetailsOf('zim')
  const readByOthers = useReadElsewhere('zim')
  const openedAt = useMemo(() => {
    const m = new Map<string, number>()
    for (const e of opens) {
      const book = e.i.split('\n')[0]
      m.set(book, Math.max(m.get(book) ?? 0, e.at))
    }
    return m
  }, [opens])
  const [icons, setIcons] = useState<Record<string, string>>({})
  // Landing-page covers come from the service worker, like the reader's pages
  const [swReady, setSwReady] = useState(false)
  useEffect(() => {
    let live = true
    navigator.serviceWorker?.ready.then(() => live && setSwReady(true))
    return () => {
      live = false
    }
  }, [])

  const refreshRemote = useCallback(() => {
    const started = Date.now()
    listDropboxZims().then(
      (r) => {
        setRemote(r)
        setListedAt(r ? started : null)
        setProblem(null)
      },
      (e) => {
        setListedAt(null)
        const why = dropboxProblem(e)
        setProblem(why)
        if (!why) toast(e instanceof Error ? e.message : String(e))
      },
    )
  }, [toast, setRemote])
  useEffect(() => {
    refreshRemote()
    return onDropboxChange(refreshRemote)
  }, [refreshRemote])

  const refresh = useCallback(() => {
    listBooks()
      .then((r) => {
        setBooks(r.books)
        setBroken(r.broken)
      })
      .catch((e) => {
        setBooks([])
        toast(`Could not read the library: ${e}`)
      })
    storageUsage().then(setUsage, () => undefined)
  }, [toast])
  useEffect(() => {
    refresh()
    return onLibraryChange(refresh)
  }, [refresh])

  const run = useCallback(
    (label: string, work: (onProgress: (d: number, t: number) => void, signal: AbortSignal) => Promise<string>, done?: (file: string) => void) => {
      const key = `${label}:${Date.now()}`
      const abort = new AbortController()
      setJobs((j) => [...j, { key, label, done: 0, total: 0, abort }])
      let last = 0
      return work((done, total) => {
        // A few updates a second is enough
        if (Date.now() - last < 250 && done < total) return
        last = Date.now()
        setJobs((j) => j.map((x) => (x.key === key ? { ...x, done, total } : x)))
      }, abort.signal)
        .then((file) => (done ? done(file) : toast(`${label} is ready to read`)))
        .catch((e) => {
          if (!abort.signal.aborted) toast(`${label}: ${e instanceof Error ? e.message : e}`)
        })
        .finally(() => setJobs((j) => j.filter((x) => x.key !== key)))
    },
    [toast],
  )

  /** Puts a book on this device into Dropbox too, for the other devices (only when asked). */
  const upload = useCallback(
    (file: string, label: string) =>
      run(`Uploading ${label} to Dropbox`, (prog, signal) => uploadToDropbox(file, prog, signal), () => {
        toast(`${label} is in Dropbox`)
        refreshRemote()
      }),
    [run, toast, refreshRemote],
  )
  const added = (label: string) => () => toast(`${label} is ready to read on this device`)

  // Follow the Mac's crawls; take each finished file into the library
  const crawling = crawls.some((c) => c.state !== 'done' && c.state !== 'failed')
  useEffect(() => {
    if (!zimit) return
    let live = true
    const poll = () =>
      zimitJobs().then((list) => {
        if (!live) return
        setCrawls(list)
        for (const j of list) {
          if (handled.current.has(j.id)) continue
          if (j.state === 'failed') {
            handled.current.add(j.id)
            toast(`Could not create ${j.title}: ${j.message}`)
            void zimitTaken(j.id)
          } else if (j.state === 'done') {
            handled.current.add(j.id)
            const andUpload = uploadWhenDone.current.has(j.id)
            run(`Adding ${j.title}`, (prog, signal) => downloadUrl(zimitFileUrl(j), prog, signal), (file) => {
              void zimitTaken(j.id)
              toast(`${j.title} is ready to read (${j.message})`)
              if (andUpload) upload(file, j.title)
            })
          }
        }
      }, () => undefined)
    void poll()
    const t = crawling ? setInterval(poll, 2000) : undefined
    return () => {
      live = false
      clearInterval(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zimit, crawling])

  const onFiles = (files: File[]) => {
    for (const f of files) run(f.name, (prog, signal) => importFile(f, prog, signal), added(f.name))
  }

  const download = (e: CatalogEntry) => {
    run(e.title, (prog, signal) =>
      downloadUrl(e.url, prog, signal).catch((err) => {
        // Most mirrors don't let web pages download from them: let the browser save the file
        if (err instanceof TypeError) {
          window.open(e.url, '_blank', 'noopener')
          throw new Error('your browser is downloading it. When it is done, use Add .zim file.')
        }
        throw err
      }),
      added(e.title),
    )
  }

  const fromDropbox = (f: DropboxFile) => run(f.name, (prog, signal) => downloadFromDropbox(f, prog, signal))
  const inDropbox = (b: ZimBook) => !!remote?.some((f) => sameZim(b, f))
  const onlyInDropbox = (remote ?? []).filter((f) => !books?.some((b) => sameZim(b, f)))
  // Covers for books only in Dropbox, from the Kiwix catalog
  const missingIcons = onlyInDropbox.filter((f) => !(f.name in icons)).map((f) => f.name).join('\n')
  useEffect(() => {
    if (!missingIcons) return
    let live = true
    for (const name of missingIcons.split('\n')) {
      void catalogIcon(name).then((url) => live && setIcons((m) => ({ ...m, [name]: url ?? '' })))
    }
    return () => {
      live = false
    }
  }, [missingIcons])

  const removeFromDropbox = async (f: DropboxFile, onDevice: boolean) => {
    const name = f.name.replace(/\.zim$/i, '').replace(/_/g, ' ')
    if (!(await confirmDropboxDelete(name, onDevice))) return
    try {
      await deleteFromDropbox(f)
      toast(`Deleted ${name} from Dropbox`)
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e))
    }
    refreshRemote()
  }

  const remove = async (b: ZimBook) => {
    const ok = await confirmDelete(
      inDropbox(b)
        ? { title: 'Remove from this device?', itemName: `${b.title} (${formatBytes(b.size)})`, scope: 'this-device', confirmLabel: 'Remove', extra: 'It stays in Dropbox.' }
        : { title: 'Delete offline site?', itemName: `${b.title} (${formatBytes(b.size)})`, scope: 'this-device', extra: "It isn't in Dropbox, so this is the only copy." },
    )
    if (!ok) return
    await deleteBook(b.file)
    toast(`Deleted ${b.title}`)
  }

  const jobFor = (label: string) => jobs.find((j) => j.label === label)
  const percent = (j: Job | undefined, verb: string) => (j ? `${verb} ${j.total ? `${Math.round((j.done / j.total) * 100)}%` : '…'}` : undefined)
  const items: ShelfItem[] = [
    ...(books ?? []).map((b): ShelfItem => {
      const remoteCopy = remote?.find((f) => sameZim(b, f))
      const actions: ShelfItem['actions'] = []
      const uploadingNow = jobs.some((j) => j.label === `Uploading ${b.title} to Dropbox`)
      if ((!dbx.signedIn || remote) && !remoteCopy && !uploadingNow) actions.push({ id: 'upload', label: 'Upload to Dropbox', run: () => needsDropbox(dbx.signedIn, toast, () => upload(b.file, b.title)) })
      if (remoteCopy) actions.push({ label: 'Delete from Dropbox', run: () => void removeFromDropbox(remoteCopy, true) })
      actions.push({ label: remoteCopy ? 'Remove from this device' : 'Delete', run: () => void remove(b) })
      const mk = markKey('zim', b.id)
      const mine = statusOf.get(mk)
      const opened = openedAt.get(b.id) ?? 0
      // A site has no end, so it never becomes Completed by itself
      const status = effectiveStatus(autoStatus(null, opened > 0 || !!lastPath(b.id), false), mine, opened)
      return {
        status,
        sortAt: Math.max(opened, mine?.ts ?? 0),
        onStatus: (st) => void setStatus(mk, st),
        key: `local:${b.file}`,
        title: b.title,
        // zimit puts "-" when a site has no description
        subtitle: /^[\s\-–—.]*$/.test(b.description) ? undefined : b.description,
        detail: [formatBytes(b.size), b.flavour, b.articleCount ? `${b.articleCount.toLocaleString()} pages` : '', b.date].filter(Boolean).join(' · '),
        cover: b.icon,
        coverFit: 'icon',
        coverIcon: 'public',
        preview: !b.icon && swReady ? zimUrl(b.id, '') : undefined,
        where: remoteCopy ? 'both' : 'device',
        size: b.size,
        busy: percent(jobs.find((j) => j.label === `Uploading ${b.title} to Dropbox`), 'Uploading'),
        quick: { icon: 'book', label: `Open ${b.title}`, run: () => onOpen(b.id) },
        onOpen: () => onOpen(b.id),
        link: `#/zim/${encodeURIComponent(b.id)}`,
        actions,
        source: zimSource(b.file),
        addedAt: Date.parse(b.date) || undefined,
        // Details set while it was only in Dropbox may be under a copy's name ("site-1"): keep finding them once downloaded
        details: { kind: 'zim', key: detailsOf.has(mk) ? mk : zimDetailsKey(b.file, detailsOf.keys()), fileTitle: b.title },
      }
    }).map((i) => withDetails(i, detailsOf.get(i.details!.key))),
    ...onlyInDropbox.map((f): ShelfItem => {
      // Details (category, title…) set on another device apply here too, before it's downloaded
      const mk = zimDetailsKey(f.name, detailsOf.keys())
      // The site's own title and description, as a device that has the file read them
      const known = zimReadByOthers(readByOthers, f)
      return withDetails<ShelfItem>({
        key: `dbx:${f.id}`,
        status: 'new',
        source: zimSource(f.name),
        title: known?.title ?? f.name.replace(/\.zim$/i, '').replace(/_/g, ' '),
        subtitle: known?.author && !/^[\s\-–—.]*$/.test(known.author) ? known.author : undefined,
        detail: formatBytes(f.size),
        cover: icons[f.name] || null,
        coverFit: 'icon',
        coverIcon: 'public',
        where: 'cloud',
        size: f.size,
        busy: percent(jobFor(f.name), 'Downloading'),
        quick: jobFor(f.name) ? undefined : { icon: 'download', label: `Download and open ${f.name.replace(/\.zim$/i, '').replace(/_/g, ' ')}`, run: () => fromDropbox(f) },
        onOpen: () => {
          if (!jobFor(f.name)) fromDropbox(f)
        },
        actions: [
          ...(jobFor(f.name) ? [] : [{ id: 'download' as const, label: 'Download to this device', run: () => fromDropbox(f) }]),
          { label: 'Delete from Dropbox', run: () => void removeFromDropbox(f, false) },
        ],
        details: { kind: 'zim', key: mk, fileTitle: f.name.replace(/\.zim$/i, '').replace(/_/g, ' ') },
      }, detailsOf.get(mk))
    }),
  ]

  const shelfBooks = useMemo(
    () =>
      books
        ? [
            ...books.map((b): CatalogBook => ({ id: zimCatalogId(b.file, b.size), title: b.title, author: b.description, size: b.size, inDropbox: inDropbox(b), onDevice: true })),
            ...onlyInDropbox.map((f): CatalogBook => ({ id: zimCatalogId(f.name, f.size), title: f.name.replace(/\.zim$/i, '').replace(/_/g, ' '), size: f.size, inDropbox: true, onDevice: false })),
          ]
        : undefined,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [books, remote],
  )
  // Books only on other devices: their details too, found by the file name in their catalog id ("name:size")
  const away = useSharedShelf('zim', shelfBooks, listedAt != null || !dbx.signedIn, { listedAt, coverIcon: 'public', coverFit: 'icon', signedIn: dbx.signedIn, problem, toast, onRefresh: refreshRemote }).map((i) => {
    const id = i.key.slice('elsewhere:'.length)
    return withDetails(i, detailsOf.get(zimDetailsKey(id.slice(0, id.lastIndexOf(':')), detailsOf.keys())))
  })

  return {
    bookTab: 'zim',
    title: 'ZIM library',
    prefs,
    items: [...items, ...away],
    problem,
    emptyIcon: 'public',
    emptyText: 'Whole websites to read offline, such as Wikipedia, Wiktionary, Stack Exchange or your own sites made with zimit. No books yet: get one from the Kiwix library, or add a .zim file you already have (you can also drop it here).',
    addLabel: 'Add ZIM files',
    addActions: [
      { icon: 'explore', label: 'Get ZIM files…', run: () => setCatalog((c) => !c) },
      { icon: 'upload', label: 'Add .zim file…', run: () => fileInput.current?.click() },
      ...(zimit ? [{ icon: 'public' as const, label: 'Create ZIM from URL…', run: () => setCreating(true) }] : []),
    ],
    dropboxFolder: 'ZIM',
    signedIn: dbx.signedIn,
    toast,
    onMenu,
    onRefresh: refreshRemote,
    refreshLabel: 'Check Dropbox for ZIM files',
    loading: books === null,
    jobs: [
      ...crawls
        .filter((c) => c.state !== 'done' && c.state !== 'failed')
        .map((c) => ({
          key: `zimit:${c.id}`,
          label: `Creating ${c.title}`,
          detail: c.message,
          done: c.state === 'crawling' ? c.crawled : 0,
          total: c.state === 'crawling' ? c.total : 0,
          onCancel: () => {
            void cancelZimit(c.id).then(() => setCrawls((l) => l.filter((x) => x.id !== c.id)))
          },
        })),
      ...jobs
        .filter((j) => !onlyInDropbox.some((f) => f.name === j.label) && !j.label.startsWith('Uploading '))
        .map((j) => ({ key: j.key, label: j.label, done: j.done, total: j.total, onCancel: () => j.abort.abort() })),
    ],
    extra: catalog ? <Catalog onDownload={download} /> : null,
    footer: (
      <>
        {broken.length ? <p className="muted">Could not open: {broken.join(', ')}</p> : null}
        {usage ? (
          <p className="shelf-usage muted">
            Feeder uses {formatBytes(usage.used)} on this device{usage.quota ? `, ${formatBytes(usage.quota)} available to it` : ''}.
          </p>
        ) : null}
      </>
    ),
    onDropFiles: onFiles,
    children: (
      <>
        {creating && zimit ? (
          <CreateZimDialog
            status={zimit}
            signedInDropbox={dbx.signedIn}
            onClose={() => setCreating(false)}
            onStarted={(j, andUpload) => {
              if (andUpload) uploadWhenDone.current.add(j.id)
              setCrawls((l) => [...l.filter((x) => x.id !== j.id), j])
              setCreating(false)
              toast(`Creating ${j.title}. You can keep using Feeder; it will appear here when done.`)
            }}
          />
        ) : null}
        <input
          ref={fileInput}
          type="file"
          accept=".zim,application/x-zim"
          multiple
          hidden
          onChange={(e) => {
            onFiles([...(e.target.files ?? [])])
            e.target.value = ''
          }}
        />
      </>
    ),
  }
}

/** The book's own path for a web address, when the page is in the book (zimit keeps pages under host/path), else null. */
async function pageInBook(id: string, url: URL): Promise<string | null> {
  if (!/^https?:$/.test(url.protocol)) return null
  try {
    const book = await openBook(id)
    const path = decodeURIComponent(url.pathname)
    const candidates = [`${url.host}${path}${url.search}`, `${url.host}${path}`, ...(path.endsWith('/') ? [`${url.host}${path}index.html`] : [])]
    for (const c of candidates) {
      const d = await book.findByUrlPath(c)
      if (d) return book.urlPath(d)
    }
  } catch {
    // Not readable: treat it as a link out
  }
  return null
}

/** Create ZIM from URL: the address and a few zimit options; the crawl runs on this Mac. */
function CreateZimDialog(p: { status: ZimitStatus; signedInDropbox: boolean; onClose: () => void; onStarted: (j: ZimitJob, andUpload: boolean) => void }) {
  const [url, setUrl] = useState('')
  const [title, setTitle] = useState('')
  const [scope, setScope] = useState<'host' | 'prefix'>('host')
  const [limit, setLimit] = useState('')
  /** none: open site; saved: use the saved sign-in; fresh: sign in first */
  const [auth, setAuth] = useState<'none' | 'saved' | 'fresh'>('none')
  const [andUpload, setAndUpload] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [login, setLogin] = useState<ZimitLogin | null>(null)
  const crawl = async (signIn: boolean) => p.onStarted(await startZimit({ url, title, scope, pageLimit: Number(limit) || 0, signIn }), andUpload)

  // Follow the sign-in browser while it starts
  useEffect(() => {
    if (!login || login.state !== 'starting') return
    const t = setInterval(() => void zimitLogin().then((l) => l && setLogin(l)), 1500)
    return () => clearInterval(t)
  }, [login])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      if (auth === 'fresh') {
        setLogin(await startZimitLogin(url))
        setBusy(false)
      } else await crawl(auth === 'saved')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setBusy(false)
    }
  }
  const doneSigningIn = async () => {
    setBusy(true)
    setError('')
    try {
      setLogin(await saveZimitLogin())
      await crawl(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setBusy(false)
    }
  }
  const close = () => {
    if (login && login.state !== 'saved') void cancelZimitLogin()
    p.onClose()
  }

  if (login)
    return (
      <Modal title="Sign in to the site" onClose={close}>
        <div className="form">
          <p>{login.state === 'failed' ? login.message : login.state === 'starting' ? login.message : busy ? 'Saving your sign-in and starting the crawl…' : 'A browser window opened (localhost:9223). Sign in to the site there. When you see the site itself, come back here and click Done.'}</p>
          <p className="muted">Your sign-in is kept on this Mac only, for crawling sites that need it.</p>
          {error ? <p className="error">{error}</p> : null}
          <div className="form-actions">
            <button type="button" onClick={close}>
              Cancel
            </button>
            {login.state === 'open' || login.state === 'saving' ? (
              <>
                <button type="button" onClick={() => window.open('http://localhost:9223/', '_blank')} disabled={busy}>
                  Open sign-in window
                </button>
                <button type="button" className="primary" onClick={() => void doneSigningIn()} disabled={busy}>
                  {busy ? 'Saving…' : "Done, I've signed in"}
                </button>
              </>
            ) : null}
          </div>
        </div>
      </Modal>
    )

  return (
    <Modal title="Create ZIM from URL" onClose={close}>
      <form onSubmit={submit} className="form">
        <p className="muted">
          This Mac crawls the site with zimit (in {p.status.running ? 'Docker' : 'Docker, which Feeder starts for you'}) and adds the ZIM to your library. A copy is kept in {p.status.library.replace(/^\/Users\/[^/]+/, '~')}.
        </p>
        <label>
          Website address
          <input autoFocus required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://docs.example.com/" inputMode="url" />
        </label>
        <label>
          Title (optional)
          <input value={title} maxLength={30} onChange={(e) => setTitle(e.target.value)} placeholder="The site's name" />
        </label>
        <label>
          What to crawl
          <select value={scope} onChange={(e) => setScope(e.target.value as 'host' | 'prefix')}>
            <option value="host">The whole site</option>
            <option value="prefix">Only pages under this address</option>
          </select>
        </label>
        <label>
          Page limit (optional)
          <input type="number" min={0} value={limit} onChange={(e) => setLimit(e.target.value)} placeholder="No limit" />
        </label>
        <label>
          Sign-in
          <select value={auth} onChange={(e) => setAuth(e.target.value as 'none' | 'saved' | 'fresh')}>
            <option value="none">Not needed</option>
            <option value="fresh">Sign in first (opens a browser to sign in)</option>
            {p.status.hasProfile ? <option value="saved">Use my last sign-in (may have expired)</option> : null}
          </select>
        </label>
        {p.signedInDropbox ? (
          <label className="check">
            <input type="checkbox" checked={andUpload} onChange={(e) => setAndUpload(e.target.checked)} /> Upload to Dropbox when done
          </label>
        ) : null}
        {error ? <p className="error">{error}</p> : null}
        <div className="form-actions">
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy}>
            {busy ? 'Starting…' : auth === 'fresh' ? 'Sign in…' : 'Create'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

const LANGS: [string, string][] = [
  ['', 'All languages'],
  ['eng', 'English'],
  ['hin', 'Hindi'],
  ['fra', 'French'],
  ['deu', 'German'],
  ['spa', 'Spanish'],
]

function Catalog({ onDownload }: { onDownload: (e: CatalogEntry) => void }) {
  const [query, setQuery] = useState('')
  const [lang, setLang] = useState('eng')
  const [results, setResults] = useState<CatalogEntry[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    const abort = new AbortController()
    const t = setTimeout(() => {
      setError(null)
      searchCatalog(query, lang, abort.signal).then(setResults, (e) => {
        if (!abort.signal.aborted) setError(String(e))
      })
    }, 300)
    return () => {
      clearTimeout(t)
      abort.abort()
    }
  }, [query, lang])
  return (
    <div className="zim-catalog">
      <div className="zim-catalog-bar">
        <input type="search" placeholder="Search the Kiwix library (wikipedia, medicine, python…)" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
        <select value={lang} onChange={(e) => setLang(e.target.value)} aria-label="Language">
          {LANGS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </div>
      {error ? <p className="muted">{error}</p> : results === null ? <p className="muted">Loading…</p> : null}
      {results?.length === 0 ? <p className="muted">Nothing found.</p> : null}
      <div className="zim-catalog-list">
        {results?.map((e) => (
          <div key={e.id} className="zim-entry">
            {e.icon ? <img className="zim-icon" src={e.icon} alt="" loading="lazy" /> : <Icon name="public" size={32} />}
            <span className="lib-text">
              <span className="lib-title">
                {e.title} {e.flavour ? <span className="chip zim-flavour">{e.flavour}</span> : null}
              </span>
              <span className="lib-desc">{e.summary}</span>
              <span className="lib-desc">{[formatBytes(e.size), `${e.articleCount.toLocaleString()} pages`, e.date].join(' · ')}</span>
            </span>
            <button type="button" className="mf-btn" onClick={() => onDownload(e)} title={e.url}>
              <Icon name="download" size={18} />
              {formatBytes(e.size)}
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}

/** The frame's own back history, where the browser has it (the Navigation API). */
const frameHistory = (w: Window) => (w as Window & { navigation?: { canGoBack: boolean; back(): void } }).navigation

function ZimReader({ id, jump, settings, onBack, toast }: { id: string; jump: ZimJump | null; settings: Settings; onBack: () => void; toast: (m: string) => void }) {
  // Reading: the screen stays on until the archive is closed
  useScreenWakeLock()
  // Pages always show as they were saved (the old Reading view is gone); comments on highlights
  // show under their paragraphs unless hidden with the top bar's Comments button
  const showComments = settings.showComments !== false
  const frame = useRef<HTMLIFrameElement>(null)
  const [ready, setReady] = useState(false)
  const [title, setTitle] = useState(id)
  const [pageTitle, setPageTitle] = useState('')
  const [src, setSrc] = useState(() => zimUrl(id, lastPath(id) ?? ''))
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<{ title: string; path: string }[]>([])
  const [active, setActive] = useState(0)
  const [error, setError] = useState<string | null>(null)
  /** The page shown, as its path in the book (null until a page of the book loads). */
  const [path, setPath] = useState<string | null>(null)
  const [mainPath, setMainPath] = useState<string | null>(null)
  /** Back goes to the page before this one; from a picture the book opened at, to the main page. */
  const [canGoBack, setCanGoBack] = useState(false)
  /** Pages shown, oldest first: what Back has to go to in browsers without the Navigation API. */
  const trail = useRef<string[]>([])
  /** Bumped on each page load, so marks are painted on the new page. */
  const [loads, setLoads] = useState(0)
  const [pending, setPending] = useState<{ start: number; text: string; prefix: string } | null>(null)
  const [editing, setEditing] = useState<Highlight | null>(null)
  /** Where the highlight options open: at the pointer, or beside the text */
  const [popupAt, setPopupAt] = useState<HighlightPlace | null>(null)
  const press = useRef(newPress())
  /** A margin sketch being drawn: for a selection (anchor) or an existing sketch. */
  const [sketching, setSketching] = useState<{ anchor: { text: string; start: number; prefix: string } } | { id: string } | null>(null)
  const [panel, setPanel] = useState<false | 'highlights' | 'history' | 'summary'>(false)
  const [ra, setRa] = useState<ReadAloudState>(readAloud.state)
  /** History: the page shown now, and when the book was opened and closed */
  const here = useRef<{ path: string; title: string } | null>(null)
  const opened = useRef<ReturnType<typeof trackOpen> | null>(null)
  useEffect(() => readAloud.subscribe(setRa), [])

  const itemId = path === null ? null : zimItemId(id, path)
  const bookHighlights = useLiveQuery(() => db.highlights.where('itemId').startsWith(zimItemId(id, '')).toArray().then(withInkSketches), [id]) ?? []
  const highlights = useMemo(() => bookHighlights.filter((h) => h.itemId === itemId), [bookHighlights, itemId])
  const pageComments = useMemo(() => highlights.filter((h) => !h.sketch && !h.ink && h.note?.trim()).length, [highlights])
  const highlightsRef = useRef<Highlight[]>([])
  highlightsRef.current = highlights
  const painted = useRef(new Map<string, Range>())
  /** A highlight to scroll to once its page shows (from the Highlights page, search or the panel). */
  const scrollTo = useRef<string | null>(jump?.highlight ?? null)
  const listening = !!itemId && ra.itemId === itemId && (ra.status !== 'idle' || ra.muted)

  const doc = () => {
    try {
      return frame.current?.contentDocument ?? null
    } catch {
      return null
    }
  }

  // Summarise this page with Claude (Settings › Summaries: Claude Code on the Mac or Claude cloud)
  const pageSummary = useVideoSummary(itemId ? zimKey(itemId) : '')
  const summariseThisPage = (c: SummaryClaude = settings.videoSummaryClaude) => {
    const d = doc()
    if (!itemId || !d?.body) return
    const name = [title, pageTitle && pageTitle !== title ? pageTitle : ''].filter(Boolean).join(' — ')
    void summariseZimPage(itemId, name, d.body.innerText ?? d.body.textContent ?? '', c)
    setPanel('summary')
  }


  useEffect(() => {
    let live = true
    here.current = null
    const tracker = trackOpen('zim', id, () => (here.current ? { p: here.current.title || here.current.path || 'Main page', x: here.current.path } : null))
    opened.current = tracker
    openBook(id)
      .then(async (z) => {
        const t = await z.metadata('Title')
        if (live && t) setTitle(t)
        const m = await z.mainPath()
        if (live) setMainPath(m)
      })
      .catch(() => live && setError('This book is not on this device any more.'))
    // The pages come from the service worker: wait for it, or the iframe would load the app itself
    navigator.serviceWorker?.ready.then(() => live && setReady(true))
    return () => {
      live = false
      tracker.stop()
      if (readAloud.state.itemId?.startsWith(zimItemId(id, ''))) readAloud.stop()
      readAloud.revealHook = null
    }
  }, [id])

  useEffect(() => {
    const q = query.trim()
    if (!q) return setHits([])
    let live = true
    const t = setTimeout(() => {
      openBook(id)
        .then((z) => z.suggest(q, 12))
        .then((h) => {
          if (!live) return
          setHits(h)
          setActive(0)
        })
        .catch(() => undefined)
    }, 120)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [query, id])

  const go = (path: string) => {
    setQuery('')
    setHits([])
    const url = zimUrl(id, path)
    // Navigate inside the frame, so its Back button history keeps working
    const w = frame.current?.contentWindow
    if (w) w.location.href = url
    else setSrc(url)
  }

  const isPicture = () => !!doc()?.contentType?.startsWith('image/')

  const goBack = () => {
    const w = frame.current?.contentWindow
    if (!w) return
    const nav = frameHistory(w)
    if (nav?.canGoBack) nav.back()
    else if (!nav && trail.current.length > 1) w.history.back()
    else if (isPicture()) w.location.replace(zimUrl(id, ''))
  }

  // A search result in the book that's already open: go there (a new book opens at it, see rememberPath)
  const seenJump = useRef(jump?.n)
  useEffect(() => {
    if (!jump || jump.n === seenJump.current) return
    seenJump.current = jump.n
    scrollTo.current = jump.highlight ?? null
    if (jump.path === path && jump.highlight) {
      const r = painted.current.get(jump.highlight)
      const d = doc()
      if (r && d) scrollToRange(d, r)
      scrollTo.current = null
    } else go(jump.path)
  }, [jump])

  // Highlights painted on the page, again when they change (here, synced or on the Highlights page)
  useEffect(() => {
    const d = doc()
    if (!d || path === null) return
    painted.current = paintHighlights(d, highlights.filter((h) => !h.ink), { paper: document.documentElement.dataset.theme === 'paper' })
    if (d.body) setCommentsShown(d.body, showComments)
    const want = scrollTo.current
    if (want && painted.current.has(want)) {
      scrollTo.current = null
      scrollToRange(d, painted.current.get(want)!)
    }
  }, [highlights, loads, path, showComments])

  const onLoad = () => {
    const w = frame.current?.contentWindow
    if (!w) return
    setPending(null)
    setEditing(null)
    if (readAloud.state.itemId?.startsWith(zimItemId(id, ''))) readAloud.stop()
    try {
      const at = parseZimUrl(w.location.pathname)
      const picture = isPicture()
      // A picture isn't a place to come back to: the book reopens at the page it was on
      if (at?.id === id && at.path && !picture) rememberPath(id, at.path)
      if (at?.id === id) {
        const t = trail.current
        if (t[t.length - 2] === at.path) t.pop()
        else if (t[t.length - 1] !== at.path) t.push(at.path)
      }
      const updateBack = () => setCanGoBack((frameHistory(w)?.canGoBack ?? trail.current.length > 1) || picture)
      updateBack()
      // Links within the page add to its history without loading anything
      w.addEventListener('hashchange', updateBack)
      setPath(at?.id === id ? at.path : null)
      setLoads((n) => n + 1)
      setPageTitle(w.document.title)
      if (at?.id === id) {
        here.current = { path: at.path, title: w.document.title }
        opened.current?.touch()
        // History: every page read is an entry of its own
        void noteZimPage(id, at.path, w.document.title).catch(() => undefined)
      }
      const d = w.document
      injectMarkStyles(d)
      // Pointing at a comment rings the number after its words
      ringOnHover(d)
      // Links out of the book open in a new tab
      d.addEventListener('click', (e) => {
        const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
        if (!a) {
          // A tap on a sketch opens it to edit
          const sk = sketchAt(e.target)
          if (sk) {
            setPending(null)
            setEditing(null)
            setSketching({ id: sk })
            return
          }
          // A tap on a comment: hidden comments open one at a time; else it opens to edit
          const card = commentAt(e.target)
          const commented = card?.dataset.hl ? highlightsRef.current.find((x) => x.id === card.dataset.hl) : null
          if (card && commented) {
            if (d.body?.classList.contains('feeder-comments-off') && !card.classList.contains('open')) {
              toggleOneComment(card)
              return
            }
            setPending(null)
            setPopupAt(press.current.at)
            setEditing(commented)
            return
          }
          // A tap on a highlight opens it
          if (d.getSelection()?.isCollapsed === false) return
          const hit = highlightAt(d, e.clientX, e.clientY, painted.current)
          const h = hit ? highlightsRef.current.find((x) => x.id === hit) : null
          if (h) {
            setPending(null)
            setPopupAt(press.current.at)
            setEditing(h)
          }
          return
        }
        const url = new URL(a.href, w.location.href)
        if (url.origin !== location.origin || !url.pathname.startsWith('/zim/')) {
          e.preventDefault()
          // Sites made with zimit run its replay script, which shows links with the site's real
          // address (https://site/page.html) even though the page is in the book: open those here
          void pageInBook(id, url).then((inBook) => {
            if (inBook === null) window.open(url.href, '_blank', 'noopener')
            else w.location.href = zimUrl(id, inBook) + url.hash
          })
          return
        }
        // A picture or page set to open in a new tab would leave the reader, with no way back: open it here
        const target = a.target || d.querySelector('base')?.target
        if (target && target !== '_self' && !e.defaultPrevented && !e.metaKey && !e.ctrlKey && !e.shiftKey && !a.hasAttribute('download')) {
          e.preventDefault()
          w.location.href = url.href
        }
      })
      // Selecting text offers to highlight it, beside the text; with a mouse, a right-click does
      let selTimer = 0
      d.addEventListener('selectionchange', () => {
        window.clearTimeout(selTimer)
        if (press.current.mouse) return
        selTimer = window.setTimeout(() => {
          const a = selectionAnchor(d)
          if (!a) return
          setPopupAt({ beside: d.getSelection()!.getRangeAt(0).cloneRange() })
          setEditing(null)
          setPending(a)
        }, 300)
      })
      watchRightClick(d, press.current, {
        highlight: (e) => {
          const hit = sketchAt(e.target) ?? highlightAt(d, e.clientX, e.clientY, painted.current)
          const h = hit ? highlightsRef.current.find((x) => x.id === hit) : null
          if (!h) return false
          setPending(null)
          setEditing(h.sketch ? null : h)
          if (h.sketch) setSketching({ id: h.id })
          else setPopupAt(press.current.at)
          return true
        },
        selection: () => {
          const a = selectionAnchor(d)
          if (!a) return false
          setEditing(null)
          setPending(a)
          setPopupAt(press.current.at)
          return true
        },
      })
      // Scrolling the page yourself stops read aloud from scrolling it
      const userScroll = () => readAloud.userScrolled()
      d.addEventListener('wheel', userScroll, { passive: true })
      d.addEventListener('touchmove', userScroll, { passive: true })
    } catch {
      /* a page outside the book */
      setPath(null)
    }
  }

  /** Reads the page aloud from the top of what's on screen (or the start). */
  const startListening = () => {
    const d = doc()
    const root = d && readableRoot(d)
    if (!d || !root || !itemId) return
    readAloud.title = pageTitle || title
    readAloud.artist = title
    readAloud.attach(root, itemId, d.documentElement.lang || undefined)
    readAloud.revealHook = (r) => {
      const dd = r.startContainer.ownerDocument
      if (dd) keepInView(dd, r)
      return true
    }
    readAloud.onFinished = null
    const top = firstVisibleText(d)
    readAloud.play(top ? Math.max(0, readAloud.offsetOf(top.node, top.offset)) : 0)
  }

  const saveNew = async (color: HighlightColor, note: string, sketch?: string, anchor = pending) => {
    if (!anchor || !itemId) return
    await saveHighlight({
      id: crypto.randomUUID(),
      itemId,
      itemTitle: pageTitle || title,
      itemLink: null,
      feedTitle: title,
      imageUrl: null,
      text: anchor.text,
      start: anchor.start,
      prefix: anchor.prefix,
      color,
      note: note.trim(),
      createdAt: Date.now(),
      ...(sketch ? { sketch } : {}),
    })
    doc()?.getSelection()?.removeAllRanges()
    setPending(null)
    toast(sketch ? 'Sketch saved' : 'Highlighted')
  }
  const quote = (text: string, note?: string) => quoteText({ text, itemTitle: pageTitle || title, feedTitle: pageTitle && pageTitle !== title ? title : '', itemLink: null }, note)

  const sortedBookHighlights = useMemo(() => [...bookHighlights].sort((a, b) => a.itemTitle.localeCompare(b.itemTitle) || a.start - b.start), [bookHighlights])

  return (
    <section className="zim-reader" aria-label={title}>
      <header className="zim-bar">
        <IconButton icon="back" label="ZIM library" onClick={onBack} />
        <span className="zim-titles">
          <span className="zim-book-title">{title}</span>
          {pageTitle && pageTitle !== title ? <span className="zim-page-title">{pageTitle}</span> : null}
        </span>
        <div className="zim-search">
          <Icon name="search" size={18} />
          <input
            type="search"
            placeholder={`Search ${title}`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setActive((a) => Math.min(hits.length - 1, a + 1))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setActive((a) => Math.max(0, a - 1))
              } else if (e.key === 'Enter' && hits[active]) go(hits[active].path)
              else if (e.key === 'Escape') setQuery('')
            }}
            aria-label={`Search titles in ${title}`}
          />
          {hits.length ? (
            <div className="zim-hits" role="listbox">
              {hits.map((h, i) => (
                <button key={h.path} type="button" role="option" aria-selected={i === active} className={i === active ? 'on' : ''} onMouseDown={(e) => e.preventDefault()} onClick={() => go(h.path)}>
                  {h.title}
                </button>
              ))}
            </div>
          ) : query.trim() ? (
            <div className="zim-hits">
              <span className="muted">No titles start with that</span>
            </div>
          ) : null}
        </div>
        {pageComments ? (
          <button
            type="button"
            className={`hl-chip${showComments ? ' on' : ''}`}
            onClick={() => void updateSettings({ showComments: !showComments })}
            title={showComments ? 'Hide comments' : 'Show comments'}
            aria-pressed={showComments}
          >
            <Icon name="comment" size={18} /> <span><span className="narrow-label">Comments </span>{pageComments}</span>
          </button>
        ) : null}
        <IconButton icon="home" label="Main page" onClick={() => go('')} />
        <IconButton icon="highlight" label={`Highlights in this book (${bookHighlights.length})`} onClick={() => setPanel((x) => (x === 'highlights' ? false : 'highlights'))} />
        <IconButton icon="history" label="History" onClick={() => setPanel((x) => (x === 'history' ? false : 'history'))} />
        <IconButton
          icon="summarize"
          label={`Summarise this page with ${claudeName(settings.videoSummaryClaude)}`}
          onClick={() => (panel === 'summary' ? setPanel(false) : pageSummary ? setPanel('summary') : summariseThisPage())}
          disabled={!itemId}
        />
        <IconButton icon="headphones" label="Listen: read aloud" text="Listen" onClick={() => (listening ? readAloud.toggle() : startListening())} disabled={!itemId} className="bar-primary" />
      </header>
      {path !== null ? (
        <div className="zim-address">
          <button type="button" className="mf-btn ghost" onClick={goBack} disabled={!canGoBack} title="Back to the previous page">
            <Icon name="back" size={18} /> Back
          </button>
          <span className="zim-url" title={relativeUrl(path, mainPath)}>
            {relativeUrl(path, mainPath)}
          </span>
        </div>
      ) : null}
      <div className="zim-body">
        {error ? <p className="muted zim-error">{error}</p> : ready ? <iframe ref={frame} className="zim-frame" src={src} title={title} onLoad={onLoad} /> : null}
        {panel === 'summary' ? (
          <aside className="book-panel" aria-label="This page">
            <div className="book-panel-head">
              <h2>This page</h2>
              <IconButton icon="close" label="Close" onClick={() => setPanel(false)} />
            </div>
            {pageSummary ? (
              <VideoSummaryCard summary={pageSummary} claude={settings.videoSummaryClaude} onSummarise={(c) => summariseThisPage(c)} onSeek={() => undefined} />
            ) : (
              <div className="book-sum-empty">
                <p className="muted">No summary of this page yet.</p>
                <button type="button" className="chip" onClick={() => summariseThisPage()}>
                  <Icon name="summarize" size={18} /> Summarise this page
                </button>
              </div>
            )}
          </aside>
        ) : panel === 'history' ? (
          <aside className="book-panel" aria-label="History">
            <div className="book-panel-head">
              <h2>History</h2>
              <IconButton icon="close" label="Close" onClick={() => setPanel(false)} />
            </div>
            <HistoryList
              c="zim"
              i={id}
              onJump={(e) => {
                if (e.x !== undefined) go(e.x)
                if (window.innerWidth < 900) setPanel(false)
              }}
            />
          </aside>
        ) : panel ? (
          <aside className="book-panel" aria-label="Highlights">
            <div className="book-panel-head">
              <h2>Highlights</h2>
              <IconButton icon="close" label="Close" onClick={() => setPanel(false)} />
            </div>
            {sortedBookHighlights.length ? (
              <div className="book-hls">
                {sortedBookHighlights.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    className="book-hl"
                    onClick={() => {
                      const at = parseZimItemId(h.itemId)
                      if (at) {
                        scrollTo.current = h.id
                        if (at.path === path) {
                          const r = painted.current.get(h.id)
                          const d = doc()
                          if (r && d) scrollToRange(d, r)
                          scrollTo.current = null
                        } else go(at.path)
                      }
                      if (window.innerWidth < 900) setPanel(false)
                    }}
                  >
                    <span className={`book-hl-swatch hl-${h.color}`} />
                    <span className="book-hl-text">
                      {h.itemTitle && h.itemTitle !== title ? <span className="book-hl-note">{h.itemTitle}</span> : null}
                      {h.text}
                      {h.note ? <span className="book-hl-note">{h.note}</span> : null}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="muted">Select text on a page to highlight it.</p>
            )}
          </aside>
        ) : null}
      </div>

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
            const text = quote(pending?.text ?? editing!.text, note)
            if (!editing) await saveNew(color, note)
            if (navigator.share) await navigator.share({ text }).catch(() => undefined)
            else {
              await navigator.clipboard.writeText(text)
              toast('Quote copied')
            }
          }}
          onCopyText={async (note) => {
            await navigator.clipboard.writeText(quote(pending?.text ?? editing!.text, note))
            toast('Copied')
          }}
          onDelete={async () => {
            if (!editing) return
            if (!(await confirmDeleteHighlight(editing.text))) return
            await deleteHighlight(editing.id)
            setEditing(null)
            toast('Highlight deleted')
          }}
          onClose={() => {
            setPending(null)
            setEditing(null)
          }}
          onSketch={
            pending
              ? () => {
                  setSketching({ anchor: pending })
                  setPending(null)
                  doc()?.getSelection()?.removeAllRanges()
                }
              : undefined
          }
        />
      ) : null}
      {sketching ? (() => {
        const existing = 'id' in sketching ? highlights.find((h) => h.id === sketching.id) : undefined
        if ('id' in sketching && !existing) return null
        return (
          <SketchEditor
            quote={'anchor' in sketching ? sketching.anchor.text : existing!.text}
            initial={existing?.sketch ?? null}
            initialColor={existing?.color ?? 'pink'}
            onClose={() => setSketching(null)}
            onSave={async (sketch, color) => {
              if (existing) await updateHighlight(existing.id, { sketch, color })
              else if ('anchor' in sketching) await saveNew(color, '', sketch, sketching.anchor)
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

      {listening ? <Player state={ra} settings={settings} currentTitle={pageTitle || title} hasPrev={false} hasNext={false} nextTitle={null} onPrev={() => undefined} onNext={() => undefined} /> : null}
    </section>
  )
}

/** What other devices read from a ZIM that is only in Dropbox here: same name (or but for a copy number) and size. */
function zimReadByOthers(read: Map<string, { title: string; author: string }>, f: { name: string; size: number }) {
  const exact = read.get(zimCatalogId(f.name, f.size))
  if (exact) return exact
  const tail = `:${f.size}`
  for (const [id, v] of read) if (id.endsWith(tail) && sameStem(id.slice(0, -tail.length), f.name)) return v
  return undefined
}
