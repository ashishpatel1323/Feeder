import { OfflineBanner } from './components/OfflineBanner'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { withInkSketches } from './lib/sketch'
import { confirmDelete, confirmDeleteHighlight, itemCount } from './lib/confirmDelete'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, FEED_ORDER_KEY, feedDisplayTitle, getKv, hideItems, moveFeedToTag, opensInBrowser, placeInOrder, setKv, unhideItems, type Feed, type Item } from './lib/db'
import type { ToastAction } from './lib/toast'
import { applyShow, applyToday, buildGroups, selectItems, showCounts, type Selection } from './lib/listquery'
import { getSettings, offlineNow, updateSettings, useSettings } from './lib/settings'
import { addFeed, refreshFeeds } from './lib/refresh'
import { addSharedLink, findLink, SHARED_FEED, SHARED_FEED_URL, undoSharedLink } from './lib/share'
import { getSyncState, syncNow } from './lib/sync2'
import { PLAYLISTS_KEY, PLAYLIST_ORDER_KEY } from './lib/playlists'
import { fetchOgImages } from './lib/extras'
import { readAloud } from './lib/readaloud'
import { cleanupOffline, isOnline, setForcedOffline } from './lib/offline'
import { Sidebar } from './components/Sidebar'
import { ArticleList, useWindowWidth } from './components/ArticleList'
import { effectiveLayout, unreadOlderThan } from './lib/listLayout'
import { Reader } from './components/Reader'
import { CatchUp } from './components/CatchUp'
import { DownloadsPage } from './components/Downloads'
import { AddFeedDialog, EditFeedDialog } from './components/Dialogs'
import { SettingsPage } from './components/SettingsPage'
import { ManageFeeds } from './components/ManageFeeds'
import { FeedPage } from './components/FeedPage'
import { HighlightsPage } from './components/Highlights'
import { HomePage } from './components/Home'
import { DiscoverPage } from './components/Discover'
import { PlaylistsPage } from './components/Playlists'
import { QueuePlayer } from './components/QueuePlayer'
import { AddToPlaylistMenu } from './components/AddToPlaylist'
import { playQueue, useQueue } from './lib/playqueue'
import { combinedSubject, ShareDialog, type ShareSubject } from './components/ShareDialog'
import { articlePicture, deleteHighlight } from './lib/highlights'
import type { Highlight } from './lib/db'
import { CommandPalette, SearchView, useSearchData, type OpenOptions, type PaletteAction } from './components/Search'
import { queryTerms, type SearchHit, type SearchScope } from './lib/search'
import { RESUME_BACK, saveVideoPos } from './lib/videopos'
import { kindOf } from './lib/playlists'
import { ZimPage, type ZimJump } from './components/ZimPage'
import { listBooks as listZimBooks, rememberPath as rememberZimPath } from './lib/zim/library'
import { parseZimItemId } from './lib/zim/marks'
import { AllBooksPage } from './components/AllBooksPage'
import { EbooksPage } from './components/EbooksPage'
import { AudiobooksPage, AudiobookBar } from './components/AudiobooksPage'
import { PlayerPage } from './components/PlayerPage'
import { useAudiobookPlayer } from './lib/audiobooks/player'
import { bookIdOfItem } from './lib/ebooks/library'
import { DROPBOX_TS_KEY } from './lib/dropbox'
import { feedsViewIsLatest, FeedsSwitch, type FeedsView, lastBookTab, loadBarTabs, rememberFeedsView, TabBar, useTabShortcuts, type Tab } from './components/Tabs'
import { OPEN_SEARCH_EVENT } from './components/Shelf'
import { createItemReuser } from './lib/itemreuse'
import { useYouTubeData, YouTubeTab, type YouTubeView } from './components/YouTubeTab'
import { YouTubeWatch, type WatchTarget } from './components/YouTubeWatch'
import type { VideoRow } from './lib/youtubeTab'
import { noteItemOpened } from './lib/recent'
import { HistoryPage } from './components/HistoryPage'
import { HomeShelves } from './components/HomeShelves'
import type { RecentEntry } from './lib/db'

const NAV_COLLAPSED_KEY = 'feeder.navCollapsed'
const NO_ITEMS: Item[] = []
/** The Manage feeds page has its own address so it can be bookmarked and Back works. */
const FEEDS_HASH = '#/feeds'
const isFeedsHash = () => window.location.hash === FEEDS_HASH
/** The Highlights page, also bookmarkable. */
const HIGHLIGHTS_HASH = '#/highlights'
const isHighlightsHash = () => window.location.hash === HIGHLIGHTS_HASH
/** Home: every feed as a tile. It is the start page, so an address with no page in it opens Home. */
const HOME_HASH = '#/home'
const isHomeHash = () => window.location.hash === HOME_HASH
/** Discover: find new feeds, podcasts and YouTube channels. */
const DISCOVER_HASH = '#/discover'
/** The old Library page; opens Saved now. */
// The old Library and Saved pages' addresses open Feeds › Saved
const isLibraryHash = () => window.location.hash === '#/library' || window.location.hash === '#/saved'
/** History: everything opened, and highlights, notes and feeds changed (recent.ts). */
const HISTORY_HASH = '#/history'
/** Home's shelves (redesign). #/home is the By feed tiles, so Home lives at #/start. */
const START_HASH = '#/start'
const isStartHash = () => window.location.hash === START_HASH
const isHistoryHash = () => window.location.hash === HISTORY_HASH
const isDiscoverHash = () => window.location.hash === DISCOVER_HASH
/** ZIM books: #/zim for the library, #/zim/<book> to read one. */
const ZIM_HASH = '#/zim'
const zimFromHash = (): string | null => {
  const h = window.location.hash
  if (h === ZIM_HASH) return ''
  if (!h.startsWith(ZIM_HASH + '/')) return null
  try {
    return decodeURIComponent(h.slice(ZIM_HASH.length + 1))
  } catch {
    return ''
  }
}
/** Ebooks: #/books for the library, #/books/<id> to read one, #/books/<id>@<cfi> at a place. */
const BOOKS_HASH = '#/books'
/** Books > All: every book of every kind. Kept in the same state as the Ebooks page ([all]). */
const ALL_BOOKS_HASH = '#/allbooks'
type BookPage = { id: string; at: string | null; all?: boolean }
const bookFromHash = (): BookPage | null => {
  const h = window.location.hash
  if (h === ALL_BOOKS_HASH) return { id: '', at: null, all: true }
  if (h === BOOKS_HASH) return { id: '', at: null }
  if (!h.startsWith(BOOKS_HASH + '/')) return null
  try {
    const rest = decodeURIComponent(h.slice(BOOKS_HASH.length + 1))
    const cut = rest.indexOf('@')
    return cut < 0 ? { id: rest, at: null } : { id: rest.slice(0, cut), at: rest.slice(cut + 1) || null }
  } catch {
    return { id: '', at: null }
  }
}
/** Audiobooks: #/audiobooks for the library, #/audiobooks/<id> for one book's player. */
const AUDIOBOOKS_HASH = '#/audiobooks'
const audiobookFromHash = (): string | null => {
  const h = window.location.hash
  if (h === AUDIOBOOKS_HASH) return ''
  if (!h.startsWith(AUDIOBOOKS_HASH + '/')) return null
  try {
    return decodeURIComponent(h.slice(AUDIOBOOKS_HASH.length + 1))
  } catch {
    return ''
  }
}
/**
 * Books > Player: #/player for the top, #/player/f/<folder> inside a folder, #/player/p/<id>
 * for one file's page. The state is '' (top), 'f:<folder>' or 'p:<id>'.
 */
const PLAYER_HASH = '#/player'
const playerFromHash = (): string | null => {
  const h = window.location.hash
  if (h === PLAYER_HASH) return ''
  const m = /^#\/player\/(f|p)\/(.*)$/.exec(h)
  if (!m) return null
  try {
    return `${m[1]}:${decodeURIComponent(m[2])}`
  } catch {
    return ''
  }
}
const playerHash = (page: string) => (page ? `${PLAYER_HASH}/${page[0]}/${encodeURIComponent(page.slice(2))}` : PLAYER_HASH)
/** The YouTube tab: #/youtube (Subscriptions), #/youtube/channels (the channel manager). */
const YOUTUBE_HASH = '#/youtube'
const YOUTUBE_CHANNELS_HASH = '#/youtube/channels'
const YOUTUBE_SEARCH_HASH = '#/youtube/search'
const YOUTUBE_CHANNEL_PREFIX = '#/youtube/channel/'
const youtubeFromHash = (): YouTubeView | null => {
  const h = window.location.hash
  if (h === YOUTUBE_HASH) return 'subs'
  if (h === YOUTUBE_CHANNELS_HASH) return 'channels'
  if (h === YOUTUBE_SEARCH_HASH) return 'search'
  if (h.startsWith(YOUTUBE_CHANNEL_PREFIX)) return `channel:${decodeURIComponent(h.slice(YOUTUBE_CHANNEL_PREFIX.length))}`
  return null
}
const youtubeHash = (view: YouTubeView): string =>
  view === 'subs' ? YOUTUBE_HASH : view === 'channels' ? YOUTUBE_CHANNELS_HASH : view === 'search' ? YOUTUBE_SEARCH_HASH : YOUTUBE_CHANNEL_PREFIX + encodeURIComponent(view.slice('channel:'.length))
/** The video page: #/watch/<video id> or #/watch/<video id>/<article id>. */
const WATCH_HASH = '#/watch/'
const watchHash = (t: WatchTarget) => WATCH_HASH + t.videoId + (t.itemId ? `/${encodeURIComponent(t.itemId)}` : '')
const watchFromHash = (): WatchTarget | null => {
  const h = window.location.hash
  if (!h.startsWith(WATCH_HASH)) return null
  const [videoId, ...rest] = h.slice(WATCH_HASH.length).split('/')
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return null
  try {
    return { videoId, itemId: rest.length ? decodeURIComponent(rest.join('/')) : null }
  } catch {
    return { videoId, itemId: null }
  }
}
const NO_FEEDS: Feed[] = []
const NO_GROUPS: string[] = []
const NO_ROWS: VideoRow[] = []
const DOWNLOADS_HASH = '#/downloads'
const isDownloadsHash = () => window.location.hash === DOWNLOADS_HASH
/** Playlists: #/playlists for all of them, #/playlist/<id> for one. */
const PLAYLISTS_HASH = '#/playlists'
const PLAYLIST_HASH = '#/playlist/'
const playlistFromHash = (): string | null => {
  const h = window.location.hash
  if (h === PLAYLISTS_HASH) return ''
  if (!h.startsWith(PLAYLIST_HASH)) return null
  try {
    return decodeURIComponent(h.slice(PLAYLIST_HASH.length))
  } catch {
    return ''
  }
}
/** One feed's own page (stats and settings), opened by clicking a feed name: #/feed/<encoded url>. */
const FEED_HASH = '#/feed/'
const feedFromHash = (): string | null => {
  const h = window.location.hash
  if (!h.startsWith(FEED_HASH)) return null
  try {
    return decodeURIComponent(h.slice(FEED_HASH.length)) || null
  } catch {
    return null
  }
}

type Dialog = { kind: 'settings' } | { kind: 'add' } | { kind: 'edit'; url: string } | null

function selectionTitle(s: Selection, feeds: Map<string, Feed>): string {
  switch (s.kind) {
    case 'all':
      return 'Latest'
    case 'tag':
      return s.tag
    case 'feed':
      return feedDisplayTitle(feeds.get(s.url)) || 'Feed'
  }
}

export default function App() {
  const settings = useSettings()
  const winWidth = useWindowWidth()
  const feedList = useLiveQuery(() => db.feeds.toArray(), []) ?? []
  // One copy of each article across re-reads: the list is read again on every change (itemreuse.ts)
  const [reuseItems] = useState(createItemReuser)
  const items = useLiveQuery(() => db.items.toArray().then(reuseItems), []) ?? NO_ITEMS
  const syncState = useLiveQuery(() => getSyncState(), [])
  // Effects that send changes depend on this, not on syncState: every exchange saves a new
  // syncState (lastSyncAt or lastError), so depending on it re-ran them after each failed one and
  // they retried every few seconds for as long as sync was down
  const syncOn = !!syncState
  // Shared links belong to a built-in source that is not a real feed (lib/share.ts)
  const feeds = useMemo(() => new Map([...feedList.map((f) => [f.url, f] as const), [SHARED_FEED_URL, SHARED_FEED] as const]), [feedList])

  const [selection, setSelection] = useState<Selection>({ kind: 'all' })
  const [openId, setOpenId] = useState<string | null>(null)
  // The list order when an article was opened, so next/previous and swipes follow it (#19)
  const [snapshot, setSnapshot] = useState<string[]>([])
  const [pane, setPane] = useState<'list' | 'reader'>('list')
  const [drawer, setDrawer] = useState(false)
  // Desktop only: shrink the feed sidebar to a slim icon rail. Remembered per browser.
  const [navCollapsed, setNavCollapsed] = useState(() => {
    try {
      return localStorage.getItem(NAV_COLLAPSED_KEY) === '1'
    } catch {
      return false
    }
  })
  const toggleNav = useCallback(() => {
    setNavCollapsed((c) => {
      try {
        localStorage.setItem(NAV_COLLAPSED_KEY, c ? '0' : '1')
      } catch {
        /* private mode */
      }
      return !c
    })
  }, [])
  const [dialog, setDialog] = useState<Dialog>(null)
  const [managing, setManaging] = useState(isFeedsHash)
  const [highlightsPage, setHighlightsPage] = useState(isHighlightsHash)
  const [downloadsPage, setDownloadsPage] = useState(isDownloadsHash)
  // A fresh start opens the Feeds tab on the view used last: the tiles (Home) or Latest
  const [homePage, setHomePage] = useState(() => isHomeHash() || (!window.location.hash && !feedsViewIsLatest()))
  const [discoverPage, setDiscoverPage] = useState(isDiscoverHash)
  const [historyPage, setHistoryPage] = useState(isHistoryHash)
  const [startPage, setStartPage] = useState(isStartHash)
  /** null = not on the ZIM tab; '' = the ZIM library; else the book being read. */
  const [zimPage, setZimPage] = useState<string | null>(zimFromHash)
  const [zimJump, setZimJump] = useState<ZimJump | null>(null)
  /** null = not on the Ebooks tab; id '' = the library; else the book being read. */
  const [bookPage, setBookPage] = useState<BookPage | null>(bookFromHash)
  /** null = not on the Audiobooks tab; '' = the library; else the book whose player is open. */
  const [audiobookPage, setAudiobookPage] = useState<string | null>(audiobookFromHash)
  /** null = not on Books > Player; else what it shows (see playerFromHash). */
  const [playerPage, setPlayerPage] = useState<string | null>(playerFromHash)
  // Mac app: the phone's next ebook chapters spoken here into Dropbox (does nothing in a browser)
  useEffect(() => {
    void import('./lib/macBookAudio').then((m) => m.macBookAudio.start())
    // Mac app with Claude Code: playlist briefs asked for on any device
    void import('./lib/macBrief').then((m) => m.macBrief.start())
  }, [])
  // Opened with no page in the address (read before the effect below gives Feeds one)
  const startedBare = useRef(!window.location.hash)
  // Start on Home: give it its own address, so Back from the article list returns to it
  useEffect(() => {
    if (!window.location.hash && !feedsViewIsLatest()) history.replaceState(null, '', window.location.pathname + window.location.search + HOME_HASH)
  }, [])
  const [feedPage, setFeedPage] = useState<string | null>(feedFromHash)
  /** null = not on Playlists; '' = all playlists; else one playlist's id. */
  const [playlistPage, setPlaylistPage] = useState<string | null>(playlistFromHash)
  /** null = not on the YouTube tab; else Subscriptions or the channel manager. */
  const [youtubePage, setYoutubePage] = useState<YouTubeView | null>(() => youtubeFromHash() ?? (watchFromHash() ? 'subs' : null))
  /** The video in the player (full page or mini player), and whether the full page is open. */
  const [watch, setWatch] = useState<WatchTarget | null>(watchFromHash)
  const [watchOpen, setWatchOpen] = useState(() => watchFromHash() !== null)
  const [watchOrder, setWatchOrder] = useState<VideoRow[]>(NO_ROWS)
  // Whether the video page's address was pushed from inside the app, so collapsing can go Back
  const watchPushed = useRef(false)
  const queue = useQueue()
  const audiobook = useAudiobookPlayer()
  // Whether the feed page was opened from inside the app, so its Back button can go back there
  const feedPageFromApp = useRef(false)
  const [focusHighlight, setFocusHighlight] = useState<string | null>(null)
  // Global search: the ⌘K palette, the results view in the list pane, and what to mark in the reader
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [searchView, setSearchView] = useState<{ query: string; scope: SearchScope } | null>(null)
  const [searchOrder, setSearchOrder] = useState<string[]>([])
  const [searchFocus, setSearchFocus] = useState<{ terms: string[]; query: string; at: Record<string, number | null> } | null>(null)
  const [pageShare, setPageShare] = useState<ShareSubject | null>(null)
  const allHighlights = useLiveQuery(() => db.highlights.toArray().then(withInkSketches), []) ?? []
  useEffect(() => {
    const onHash = () => {
      setManaging(isFeedsHash())
      setHighlightsPage(isHighlightsHash())
      setDownloadsPage(isDownloadsHash())
      setFeedPage(feedFromHash())
      setHomePage(isHomeHash())
      setDiscoverPage(isDiscoverHash())
      setHistoryPage(isHistoryHash())
      setStartPage(isStartHash())
      setZimPage(zimFromHash())
      setBookPage(bookFromHash())
      setAudiobookPage(audiobookFromHash())
      setPlayerPage(playerFromHash())
      setPlaylistPage(playlistFromHash())
      const w = watchFromHash()
      if (w) {
        setWatch(w)
        setWatchOpen(true)
      } else {
        // Leaving the video page keeps the video playing in the mini player
        setWatchOpen(false)
        watchPushed.current = false
        setYoutubePage(youtubeFromHash())
      }
    }
    window.addEventListener('hashchange', onHash)
    window.addEventListener('popstate', onHash)
    return () => {
      window.removeEventListener('hashchange', onHash)
      window.removeEventListener('popstate', onHash)
    }
  }, [])
  const showManage = useCallback((on: boolean) => {
    if (on !== isFeedsHash()) {
      if (on) window.location.hash = FEEDS_HASH
      else if (isFeedsHash()) history.pushState(null, '', window.location.pathname + window.location.search)
    }
    setManaging(on)
    if (on) setHomePage(false)
    if (on) setHighlightsPage(false)
    if (on) setDownloadsPage(false)
    if (on) {
      setFeedPage(null)
      feedPageFromApp.current = false
    }
    if (on) setPlaylistPage(null)
    if (on) setDiscoverPage(false)
    if (on) setHistoryPage(false)
    if (on) setStartPage(false)
    if (on) setZimPage(null)
    if (on) setBookPage(null)
    if (on) setAudiobookPage(null)
    if (on) setPlayerPage(null)
  }, [])
  const showHighlights = useCallback((on: boolean) => {
    if (on !== isHighlightsHash()) {
      if (on) window.location.hash = HIGHLIGHTS_HASH
      else if (isHighlightsHash()) history.pushState(null, '', window.location.pathname + window.location.search)
    }
    setHighlightsPage(on)
    if (on) setHomePage(false)
    if (on) setManaging(false)
    if (on) setDownloadsPage(false)
    if (on) {
      setFeedPage(null)
      feedPageFromApp.current = false
    }
    if (on) setPlaylistPage(null)
    if (on) setDiscoverPage(false)
    if (on) setHistoryPage(false)
    if (on) setStartPage(false)
    if (on) setZimPage(null)
    if (on) setBookPage(null)
    if (on) setAudiobookPage(null)
    if (on) setPlayerPage(null)
  }, [])
  const showDownloads = useCallback((on: boolean) => {
    if (on !== isDownloadsHash()) {
      if (on) window.location.hash = DOWNLOADS_HASH
      else if (isDownloadsHash()) history.pushState(null, '', window.location.pathname + window.location.search)
    }
    setDownloadsPage(on)
    if (on) {
      setHomePage(false)
      setManaging(false)
      setHighlightsPage(false)
      setFeedPage(null)
      feedPageFromApp.current = false
    }
    if (on) setPlaylistPage(null)
    if (on) setDiscoverPage(false)
    if (on) setHistoryPage(false)
    if (on) setStartPage(false)
    if (on) setZimPage(null)
    if (on) setBookPage(null)
    if (on) setAudiobookPage(null)
    if (on) setPlayerPage(null)
  }, [])
  const showHome = useCallback((on: boolean) => {
    if (on !== isHomeHash()) {
      if (on) window.location.hash = HOME_HASH
      else if (isHomeHash()) history.pushState(null, '', window.location.pathname + window.location.search)
    }
    setHomePage(on)
    if (on) {
      setManaging(false)
      setHighlightsPage(false)
      setDownloadsPage(false)
      setFeedPage(null)
      feedPageFromApp.current = false
    }
    if (on) setPlaylistPage(null)
    if (on) setDiscoverPage(false)
    if (on) setHistoryPage(false)
    if (on) setStartPage(false)
    if (on) setZimPage(null)
    if (on) setBookPage(null)
    if (on) setAudiobookPage(null)
    if (on) setPlayerPage(null)
  }, [])
  const showDiscover = useCallback((on: boolean) => {
    if (on !== isDiscoverHash()) {
      if (on) window.location.hash = DISCOVER_HASH
      else if (isDiscoverHash()) history.pushState(null, '', window.location.pathname + window.location.search)
    }
    setDiscoverPage(on)
    if (on) {
      setHomePage(false)
      setManaging(false)
      setHighlightsPage(false)
      setDownloadsPage(false)
      setFeedPage(null)
      feedPageFromApp.current = false
      setPlaylistPage(null)
      setHistoryPage(false)
      setStartPage(false)
      setZimPage(null)
      setBookPage(null)
      setAudiobookPage(null)
      setPlayerPage(null)
    }
  }, [])
  const showHistory = useCallback((on: boolean) => {
    if (on !== isHistoryHash()) {
      if (on) window.location.hash = HISTORY_HASH
      else if (isHistoryHash()) history.pushState(null, '', window.location.pathname + window.location.search)
    }
    setHistoryPage(on)
    if (on) {
      setStartPage(false)
      setZimPage(null)
      setBookPage(null)
      setAudiobookPage(null)
      setPlayerPage(null)
      setHomePage(false)
      setManaging(false)
      setHighlightsPage(false)
      setDownloadsPage(false)
      setDiscoverPage(false)
      setFeedPage(null)
      feedPageFromApp.current = false
      setPlaylistPage(null)
    }
  }, [])
  /** Home's shelves: the first tab after the redesign. */
  const showStart = useCallback((on: boolean) => {
    if (on !== isStartHash()) {
      if (on) window.location.hash = START_HASH
      else if (isStartHash()) history.pushState(null, '', window.location.pathname + window.location.search)
    }
    setStartPage(on)
    if (on) {
      setHistoryPage(false)
      setZimPage(null)
      setBookPage(null)
      setAudiobookPage(null)
      setPlayerPage(null)
      setHomePage(false)
      setManaging(false)
      setHighlightsPage(false)
      setDownloadsPage(false)
      setDiscoverPage(false)
      setFeedPage(null)
      feedPageFromApp.current = false
      setPlaylistPage(null)
    }
  }, [])
  /** Opens the ZIM library ('') or one book; null leaves it. */
  const showZim = useCallback((id: string | null) => {
    const want = id === null ? null : id ? `${ZIM_HASH}/${encodeURIComponent(id)}` : ZIM_HASH
    if (want && window.location.hash !== want) window.location.hash = want
    else if (!want && zimFromHash() !== null) history.pushState(null, '', window.location.pathname + window.location.search)
    setZimPage(id)
    if (id !== null) {
      setBookPage(null)
      setAudiobookPage(null)
      setPlayerPage(null)
      setHomePage(false)
      setDiscoverPage(false)
      setManaging(false)
      setHighlightsPage(false)
      setDownloadsPage(false)
      setHistoryPage(false)
      setStartPage(false)
      setPlaylistPage(null)
      setFeedPage(null)
      feedPageFromApp.current = false
    }
  }, [])
  /** Opens the Ebooks library ('') or one book, optionally at a CFI; null leaves it. */
  const showBooks = useCallback((id: string | null, at?: string | null) => {
    const want = id === null ? null : id ? `${BOOKS_HASH}/${encodeURIComponent(id + (at ? `@${at}` : ''))}` : BOOKS_HASH
    if (want && window.location.hash !== want) window.location.hash = want
    else if (!want && bookFromHash() !== null) history.pushState(null, '', window.location.pathname + window.location.search)
    setBookPage(id === null ? null : { id, at: at ?? null })
    if (id !== null) {
      setZimPage(null)
      setAudiobookPage(null)
      setPlayerPage(null)
      setHomePage(false)
      setDiscoverPage(false)
      setManaging(false)
      setHighlightsPage(false)
      setDownloadsPage(false)
      setHistoryPage(false)
      setStartPage(false)
      setPlaylistPage(null)
      setFeedPage(null)
      feedPageFromApp.current = false
    }
  }, [])
  /** Opens Books > All. */
  const showAllBooks = useCallback(() => {
    showBooks('')
    history.replaceState(null, '', window.location.pathname + window.location.search + ALL_BOOKS_HASH)
    setBookPage({ id: '', at: null, all: true })
  }, [showBooks])
  /** Opens the Audiobooks library ('') or one book's player; null leaves it. */
  const showAudiobooks = useCallback((id: string | null) => {
    const want = id === null ? null : id ? `${AUDIOBOOKS_HASH}/${encodeURIComponent(id)}` : AUDIOBOOKS_HASH
    if (want && window.location.hash !== want) window.location.hash = want
    else if (!want && audiobookFromHash() !== null) history.pushState(null, '', window.location.pathname + window.location.search)
    setAudiobookPage(id)
    if (id !== null) {
      setPlayerPage(null)
      setBookPage(null)
      setZimPage(null)
      setHomePage(false)
      setDiscoverPage(false)
      setManaging(false)
      setHighlightsPage(false)
      setDownloadsPage(false)
      setHistoryPage(false)
      setStartPage(false)
      setPlaylistPage(null)
      setFeedPage(null)
      feedPageFromApp.current = false
    }
  }, [])
  /** Opens Books > Player ('' = the top, 'f:<folder>' a folder, 'p:<id>' a file's page); null leaves it. */
  const showPlayer = useCallback((page: string | null, replace = false) => {
    const want = page === null ? null : playerHash(page)
    if (want && window.location.hash !== want) {
      if (replace) history.replaceState(null, '', window.location.pathname + window.location.search + want)
      else window.location.hash = want
    } else if (!want && playerFromHash() !== null) history.pushState(null, '', window.location.pathname + window.location.search)
    setPlayerPage(page)
    if (page !== null) {
      setAudiobookPage(null)
      setBookPage(null)
      setZimPage(null)
      setHomePage(false)
      setDiscoverPage(false)
      setManaging(false)
      setHighlightsPage(false)
      setDownloadsPage(false)
      setHistoryPage(false)
      setStartPage(false)
      setPlaylistPage(null)
      setFeedPage(null)
      feedPageFromApp.current = false
    }
  }, [])
  /** Opens Playlists ('' = all of them) or one playlist; null leaves it. */
  const showPlaylists = useCallback((id: string | null) => {
    const want = id === null ? null : id ? PLAYLIST_HASH + encodeURIComponent(id) : PLAYLISTS_HASH
    if (want && window.location.hash !== want) window.location.hash = want
    else if (!want && playlistFromHash() !== null) history.pushState(null, '', window.location.pathname + window.location.search)
    setPlaylistPage(id)
    if (id !== null) {
      setHomePage(false)
      setDiscoverPage(false)
      setManaging(false)
      setHighlightsPage(false)
      setDownloadsPage(false)
      setHistoryPage(false)
      setStartPage(false)
      setZimPage(null)
      setBookPage(null)
      setAudiobookPage(null)
      setPlayerPage(null)
      setFeedPage(null)
      feedPageFromApp.current = false
    }
  }, [])
  /** Opens the YouTube tab (Subscriptions or the channel manager); null leaves it. */
  const showYouTube = useCallback((view: YouTubeView | null) => {
    const want = view ? youtubeHash(view) : null
    if (want && window.location.hash !== want) window.location.hash = want
    else if (!want && youtubeFromHash() !== null) history.pushState(null, '', window.location.pathname + window.location.search)
    setYoutubePage(view)
    if (view !== null) {
      setWatchOpen(false)
      setPlaylistPage(null)
      setHomePage(false)
      setDiscoverPage(false)
      setManaging(false)
      setHighlightsPage(false)
      setDownloadsPage(false)
      setHistoryPage(false)
      setStartPage(false)
      setZimPage(null)
      setBookPage(null)
      setAudiobookPage(null)
      setPlayerPage(null)
      setFeedPage(null)
      feedPageFromApp.current = false
    }
  }, [])
  /** Opens the video page. From one video to another it replaces the address, so Back collapses. */
  const openWatch = useCallback((t: WatchTarget) => {
    if (watchFromHash()) history.replaceState(null, '', window.location.pathname + window.location.search + watchHash(t))
    else {
      watchPushed.current = true
      window.location.hash = watchHash(t)
    }
    if (t.itemId) void noteItemOpened(t.itemId).catch(() => undefined)
    setWatch(t)
    setWatchOpen(true)
  }, [])
  /** Shrinks the video page into the mini player and goes back to where it was opened from. */
  const collapseWatch = useCallback(() => {
    setWatchOpen(false)
    if (!watchFromHash()) return
    if (watchPushed.current) {
      watchPushed.current = false
      history.back()
    } else {
      history.replaceState(null, '', window.location.pathname + window.location.search + YOUTUBE_HASH)
      setYoutubePage('subs')
    }
  }, [])
  const closeWatch = useCallback(() => {
    if (watchFromHash()) collapseWatch()
    setWatch(null)
    setWatchOpen(false)
  }, [collapseWatch])
  const openFeedPage = useCallback((url: string) => {
    // Shared links have no feed page: show them in Feeds › Saved
    if (url === SHARED_FEED_URL) {
      setSelection({ kind: 'all' })
      void updateSettings({ show: 'saved' })
      setPane('list')
      return
    }
    feedPageFromApp.current = true
    window.location.hash = FEED_HASH + encodeURIComponent(url)
    setFeedPage(url)
    setManaging(false)
    setDiscoverPage(false)
    setHighlightsPage(false)
    setPlaylistPage(null)
    setHistoryPage(false)
    setStartPage(false)
    setZimPage(null)
    setBookPage(null)
    setAudiobookPage(null)
    setPlayerPage(null)
  }, [])
  /** Leaves the feed page for the article list. */
  const leaveFeedPage = useCallback(() => {
    feedPageFromApp.current = false
    if (feedFromHash()) history.pushState(null, '', window.location.pathname + window.location.search)
    setFeedPage(null)
  }, [])
  /** Back: to wherever the feed page was opened from (Manage feeds, the reader…). */
  const closeFeedPage = useCallback(() => {
    if (feedPageFromApp.current) {
      feedPageFromApp.current = false
      history.back()
      return
    }
    leaveFeedPage()
  }, [leaveFeedPage])
  const [refreshing, setRefreshing] = useState<string | null>(null)
  const [toastMsg, setToastMsg] = useState<{ msg: string; action?: ToastAction } | null>(null)
  const [autoplay, setAutoplay] = useState(false)
  // Catch up: the articles of the list it was opened from, while it's open
  const [catchUp, setCatchUp] = useState<{ queue: string[]; backTo: string } | null>(null)
  const toastTimer = useRef<number | null>(null)

  const toast = useCallback((msg: string, action?: ToastAction) => {
    setToastMsg({ msg, action })
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToastMsg(null), action ? 7000 : 4000)
  }, [])

  // A Dropbox sign-in that failed on the way back from Dropbox's page
  useEffect(() => {
    const err = sessionStorage.getItem('feeder.dropboxError')
    if (err) {
      sessionStorage.removeItem('feeder.dropboxError')
      toast(`Dropbox: ${err}`)
    }
  }, [toast])

  // Theme
  useEffect(() => {
    const root = document.documentElement
    // "System" picks Paper on e-ink screens (they report a slow update rate or no colour)
    const eInk = typeof matchMedia !== 'undefined' ? matchMedia('(update: slow), (monochrome)') : null
    const apply = () => {
      if (settings.theme === 'system' && eInk?.matches) root.setAttribute('data-theme', 'paper')
      else if (settings.theme === 'system') root.removeAttribute('data-theme')
      else root.setAttribute('data-theme', settings.theme)
    }
    apply()
    eInk?.addEventListener?.('change', apply)
    return () => eInk?.removeEventListener?.('change', apply)
  }, [settings.theme])

  useEffect(() => {
    readAloud.setVoice(settings.readAloudVoice)
    readAloud.kokoroGpu = settings.readAloudKokoroUseGpu
    if (readAloud.state.rate !== settings.readAloudRate && readAloud.state.status === 'idle') readAloud.setRate(settings.readAloudRate)
  }, [settings.readAloudVoice, settings.readAloudRate, settings.readAloudKokoroUseGpu])

  const [groups, counts] = useMemo(() => {
    // Keep the open article in the list while it is on screen, even after it's marked read, so the
    // list beside it doesn't jump. Once the reader is gone (Back from a full-width list, or a phone),
    // read articles leave Unread.
    const readerBeside = effectiveLayout(settings.layout, winWidth) === 'column' && winWidth > 720
    const keep = openId && (pane === 'reader' || readerBeside) ? openId : undefined
    const base = applyToday(selectItems(items, feeds, selection), settings.today, keep)
    const filtered = applyShow(base, settings.show, keep)
    return [buildGroups(filtered, feeds, settings.grouping, settings.sorting), showCounts(base)] as const
  }, [items, feeds, selection, settings.show, settings.today, settings.grouping, settings.sorting, openId, pane, settings.layout, winWidth])

  const visibleOrder = useMemo(() => {
    const collapsed = new Set(settings.collapsedGroups)
    return groups.filter((g) => settings.grouping === 'none' || !collapsed.has(`${settings.grouping}:${g.key}`)).flatMap((g) => g.items.map((i) => i.id))
  }, [groups, settings.collapsedGroups, settings.grouping])

  const openItem = items.find((i) => i.id === openId) ?? null
  const pos = openId ? snapshot.indexOf(openId) : -1
  const prevId = pos > 0 ? snapshot[pos - 1] : null
  const nextId = pos >= 0 && pos < snapshot.length - 1 ? snapshot[pos + 1] : null
  const nextTitle = nextId ? (items.find((i) => i.id === nextId)?.title ?? null) : null

  const open = useCallback(
    (id: string, order?: string[]) => {
      setOpenId(id)
      if (order) setSnapshot(order)
      setPane('reader')
      void noteItemOpened(id).catch(() => undefined)
      if (settings.markReadOnOpen) {
        db.items.get(id).then((it) => {
          if (it && !it.read) db.items.update(id, { read: 1, readTime: Date.now(), readSynced: 0 })
        })
      }
    },
    [settings.markReadOnOpen],
  )

  // The playlist the open article came from: Back in the reader returns to it, not to the list
  const [readerFrom, setReaderFrom] = useState<string | null>(null)
  const leaveReader = useCallback(() => {
    setPane('list')
    if (readerFrom) {
      setReaderFrom(null)
      showPlaylists(readerFrom)
    }
  }, [readerFrom, showPlaylists])

  const goPrev = useCallback(() => prevId && open(prevId), [prevId, open])
  const goNext = useCallback(() => nextId && open(nextId), [nextId, open])

  const exitCatchUp = useCallback(() => setCatchUp(null), [])
  const startCatchUp = useCallback(
    (queue: string[], backTo: string) => {
      const ids = new Set(queue)
      if (!items.some((i) => ids.has(i.id) && !i.read)) return toast('Nothing unread to catch up on here')
      setCatchUp({ queue, backTo })
    },
    [items, toast],
  )
  const catchUpOnList = useCallback(() => startCatchUp(visibleOrder, 'Feeds'), [startCatchUp, visibleOrder])

  useEffect(() => {
    readAloud.onError = toast
    playQueue.onMessage = toast
  }, [toast])

  // Read aloud: auto-continue and media keys
  useEffect(() => {
    // Catch up stays on its card when reading ends
    if (catchUp) return
    // A playlist is playing: it decides what comes next, also for the media keys
    if (queue.kind) {
      readAloud.onFinished = (finishedId) => void playQueue.articleFinished(finishedId)
      readAloud.onMediaNext = () => void playQueue.next()
      readAloud.onMediaPrevious = () => playQueue.prev()
      return
    }
    readAloud.onFinished = (finishedId) => {
      if (!settings.readAloudAutoContinue) return
      const i = snapshot.indexOf(finishedId)
      const next = i >= 0 ? snapshot[i + 1] : undefined
      if (next) {
        setAutoplay(true)
        open(next)
      }
    }
    const wasPlaying = () => readAloud.state.status === 'playing'
    readAloud.onMediaNext = nextId
      ? () => {
          setAutoplay(wasPlaying())
          open(nextId)
        }
      : null
    readAloud.onMediaPrevious = prevId
      ? () => {
          setAutoplay(wasPlaying())
          open(prevId)
        }
      : null
  }, [snapshot, settings.readAloudAutoContinue, open, nextId, prevId, catchUp, queue.kind])

  // Sync and refresh
  // Kept the same function across renders: it changed with every progress step of a refresh,
  // and each new copy held on to the render before it (and that render's articles)
  const refreshingNow = useRef(false)
  const fullRefresh = useCallback(async () => {
    // Offline or Offline mode: nothing to fetch; read marks wait and go out later
    if (refreshingNow.current || (await offlineNow())) return
    refreshingNow.current = true
    try {
      setRefreshing('sync')
      await syncNow().catch((e) => toast(`Sync: ${e instanceof Error ? e.message : e}`))
      const added = await refreshFeeds(undefined, (pr) => setRefreshing(`${pr.done}/${pr.total}`))
      // A second exchange only when the refresh brought something (each one wakes the sync database)
      if (added) {
        setRefreshing('sync')
        await syncNow().catch(() => undefined)
      }
      if (added) toast(`${added} new article${added === 1 ? '' : 's'}`)
      const recent = await db.items.where('sortTime').above(Date.now() - 3 * 86_400_000).toArray()
      const ogFeeds = new Set((await db.feeds.toArray()).filter((f) => f.fetchOgImages).map((f) => f.url))
      if (ogFeeds.size) fetchOgImages(recent.filter((i) => ogFeeds.has(i.feedUrl)), 40).catch(() => undefined)
    } finally {
      refreshingNow.current = false
      setRefreshing(null)
    }
  }, [toast])

  const fullRefreshRef = useRef(fullRefresh)
  fullRefreshRef.current = fullRefresh

  useEffect(() => {
    fullRefreshRef.current()
    const minutes = settings.refreshMinutes
    // Not while the window is hidden: each refresh syncs, and syncing all day from a tab nobody
    // looks at kept the sync database awake (it used up its monthly compute). Coming back after
    // 5 minutes refreshes (below).
    const timer = minutes > 0 ? window.setInterval(() => !document.hidden && fullRefreshRef.current(), minutes * 60_000) : null
    let hiddenAt = 0
    const onVis = () => {
      if (document.hidden) hiddenAt = Date.now()
      else if (hiddenAt && Date.now() - hiddenAt > 5 * 60_000) fullRefreshRef.current()
    }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      if (timer) clearInterval(timer)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [settings.refreshMinutes])

  // Offline mode switched off: send what changed meanwhile, then fetch new articles
  const offlineMode = settings.offlineMode
  const wasOffline = useRef(false)
  useEffect(() => {
    setForcedOffline(offlineMode)
    if (wasOffline.current && !offlineMode) void syncNow().catch(() => undefined).then(() => fullRefreshRef.current())
    wasOffline.current = offlineMode
  }, [offlineMode])

  // Back online: send what changed while offline, then fetch new articles
  useEffect(() => {
    const onOnline = () => {
      if (isOnline()) void syncNow().catch(() => undefined).then(() => fullRefreshRef.current())
    }
    window.addEventListener('online', onOnline)
    void cleanupOffline().catch(() => undefined)
    return () => window.removeEventListener('online', onOnline)
  }, [])

  // Send read marks, saves and deletions shortly after they change
  const deletedCount = useLiveQuery(() => db.hidden.count(), []) ?? 0
  const pendingMarks = items.filter((i) => !i.readSynced).length + deletedCount
  useEffect(() => {
    if (!pendingMarks || !syncOn || !isOnline()) return
    const t = window.setTimeout(() => syncNow().catch(() => undefined), 5000)
    return () => clearTimeout(t)
  }, [pendingMarks, syncOn])

  // Playlists, highlights and where episodes and videos were left: sent a few seconds after they change (so
  // pausing sends the spot right away), and at least every minute while something keeps playing,
  // so another device can carry on from here
  const playbackSig = useLiveQuery(async () => {
    const lists = await db.kv.get(PLAYLISTS_KEY)
    const order = ((await db.kv.get(PLAYLIST_ORDER_KEY))?.value as { ts?: number } | undefined)?.ts ?? 0
    let last = 0
    await db.videoPos.each((p) => void (last = Math.max(last, p.ts)))
    // Highlights too: new, recolored, noted or deleted
    let hl = 0
    await db.highlights.each((h) => void (hl = Math.max(hl, h.modifiedAt || h.createdAt)))
    // Ebook positions, and the Dropbox sign-in (signing in or out here)
    let book = 0
    await db.bookPos.each((p) => void (book = Math.max(book, p.ts)))
    const dropboxTs = (await db.kv.get(DROPBOX_TS_KEY))?.value ?? 0
    // Audiobook positions, and history events not sent yet
    let audio = 0
    await db.audioPos.each((p) => void (audio = Math.max(audio, p.ts)))
    const history = await db.history.where('synced').equals(0).count()
    return `${last}|${hl}|${await db.highlights.count()}|${JSON.stringify(lists?.value ?? null)}|${order}|${book}|${dropboxTs}|${audio}|${history}`
  }, [])
  const firstUnsent = useRef(0)
  useEffect(() => {
    if (!playbackSig || !syncOn || !isOnline()) return
    const now = Date.now()
    if (!firstUnsent.current) firstUnsent.current = now
    const send = () => {
      firstUnsent.current = 0
      void syncNow().catch(() => undefined)
    }
    if (now - firstUnsent.current > 60_000) return send()
    const t = window.setTimeout(send, 4000)
    return () => clearTimeout(t)
  }, [playbackSig, syncOn])

  // Back to this window: pick up what other devices did meanwhile (where an episode was left,
  // playlist edits), without waiting for the next refresh
  useEffect(() => {
    let awaySince = 0
    const away = () => void (awaySince = awaySince || Date.now())
    const back = () => {
      if (awaySince && Date.now() - awaySince > 15_000 && isOnline()) void syncNow().catch(() => undefined)
      awaySince = 0
    }
    const onVis = () => (document.hidden ? away() : back())
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('blur', away)
    window.addEventListener('focus', back)
    return () => {
      document.removeEventListener('visibilitychange', onVis)
      window.removeEventListener('blur', away)
      window.removeEventListener('focus', back)
    }
  }, [])

  // og:images for the visible list
  useEffect(() => {
    const visible = groups.flatMap((g) => g.items).slice(0, 30).filter((i) => feeds.get(i.feedUrl)?.fetchOgImages)
    if (visible.length && isOnline()) fetchOgImages(visible).catch(() => undefined)
  }, [groups, feeds, offlineMode])

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (dialog || e.ctrlKey || e.metaKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(t.tagName)) return
      // Any other modal (e.g. the Sort & group sheet) owns the keyboard while open
      if (document.querySelector('[aria-modal="true"]') || t.closest?.('[aria-modal="true"]')) return
      if (playlistPage !== null) {
        if (e.key === 'Escape' && playlistPage) showPlaylists('')
        return
      }
      if (homePage && !managing && !highlightsPage && !feedPage && !downloadsPage) return
      if (managing || highlightsPage || feedPage || downloadsPage) {
        if (e.key === 'Escape') {
          if (feedPage) closeFeedPage()
          showManage(false)
          showHighlights(false)
          showDownloads(false)
          e.preventDefault()
        }
        return
      }
      const order = searchView ? searchOrder : visibleOrder
      const startFromList = () => {
        const i = openId ? order.indexOf(openId) : -1
        return i
      }
      switch (e.key) {
        case 'j':
        case 'ArrowRight':
          if (nextId) goNext()
          else if (!openId && order.length) open(order[0], order)
          else {
            const i = startFromList()
            if (i >= 0 && i < order.length - 1) open(order[i + 1], order)
          }
          break
        case 'k':
        case 'ArrowLeft':
          if (prevId) goPrev()
          break
        case 's':
          if (openItem) db.items.update(openItem.id, { saved: openItem.saved ? 0 : 1, readSynced: 0 })
          break
        case 'm':
          if (openItem) db.items.update(openItem.id, { read: openItem.read ? 0 : 1, readTime: openItem.read ? null : Date.now(), readSynced: 0 })
          break
        case 'o':
          if (openItem?.link) window.open(openItem.link, '_blank', 'noopener')
          break
        case 'b':
          void getSettings().then((s) => updateSettings({ fastReading: !s.fastReading }))
          break
        case 'r':
          if (openItem) readAloud.state.status === 'idle' ? readAloud.play() : readAloud.stop()
          break
        case '[':
          toggleNav()
          break
        case 'f':
          catchUpOnList()
          break
        case 'Escape':
          if (pane === 'reader') leaveReader()
          else if (searchView) setSearchView(null)
          break
        default:
          return
      }
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dialog, visibleOrder, openId, nextId, prevId, goNext, goPrev, open, openItem, pane, toggleNav, managing, showManage, highlightsPage, showHighlights, downloadsPage, showDownloads, feedPage, closeFeedPage, catchUpOnList, homePage, playlistPage, showPlaylists, leaveReader, searchView, searchOrder])

  const markAllRead = async () => {
    const ids = groups.flatMap((g) => g.items).filter((i) => !i.read).map((i) => i.id)
    if (!ids.length) return
    await db.items.bulkUpdate(ids.map((key) => ({ key, changes: { read: 1, readTime: Date.now(), readSynced: 0 } })))
    syncNow().catch(() => undefined)
    toast(`Marked ${ids.length} as read`)
  }

  /** Mark all as read ▾ and the row menu's Mark older as read: unread items published before `cutoff`. */
  const markOlderThan = async (cutoff: number) => {
    const ids = unreadOlderThan(groups.flatMap((g) => g.items), cutoff)
    if (!ids.length) return toast('Nothing older to mark as read')
    const now = Date.now()
    await db.items.bulkUpdate(ids.map((key) => ({ key, changes: { read: 1, readTime: now, readSynced: 0 } })))
    syncNow().catch(() => undefined)
    toast(`Marked ${ids.length} as read`)
  }

  /** Deletes the read articles in the list for good, on every device. Saved ones stay. */
  const deleteRead = async () => {
    const gone = groups.flatMap((g) => g.items).filter((i) => i.read && !i.saved)
    if (!gone.length) return toast('No read articles to delete (saved ones are kept)')
    if (!(await confirmDelete({ title: 'Delete read articles?', itemName: itemCount(gone.length, 'read article'), scope: 'all-devices', extra: 'Saved articles are kept.' }))) return
    await hideItems(gone.map((i) => i.id))
    syncNow().catch(() => undefined)
    toast(`Deleted ${gone.length}`, { label: 'Undo', run: () => void unhideItems(gone).then(() => syncNow().catch(() => undefined)) })
  }

  /** Right-click menu and selection bar in the list: the same change as the reader's button, synced to other devices. */
  const setReadFromList = async (list: Item[], read: boolean) => {
    const now = Date.now()
    const ids = list.filter((i) => !!i.read !== read).map((i) => i.id)
    if (!ids.length) return
    await db.items.bulkUpdate(ids.map((key) => ({ key, changes: { read: read ? 1 : 0, readTime: read ? now : null, readSynced: 0 } })))
    syncNow().catch(() => undefined)
    if (ids.length > 1) toast(`Marked ${ids.length} as ${read ? 'read' : 'unread'}`)
  }

  /** Delete from the list (one article or all selected): deleted for good on every device, with Undo. */
  const deleteFromList = async (list: Item[]) => {
    if (!list.length) return
    // One article has Undo, so it goes without asking; several ask first
    if (list.length > 1 && !(await confirmDelete({ title: 'Delete articles?', itemName: itemCount(list.length, 'article'), scope: 'all-devices' }))) return
    const gone = new Set(list.map((i) => i.id))
    if (openId && gone.has(openId)) {
      const after = snapshot.slice(snapshot.indexOf(openId) + 1).find((id) => !gone.has(id))
      if (after) open(after)
      else setOpenId(null)
    }
    await hideItems([...gone])
    syncNow().catch(() => undefined)
    const msg = list.length === 1 ? 'Article deleted' : `${list.length} articles deleted`
    toast(msg, { label: 'Undo', run: () => void unhideItems(list).then(() => syncNow().catch(() => undefined)) })
  }

  /** Saves a pasted or typed link (web page or YouTube video) to Saved. True when it was added. */
  const addLink = useCallback(
    async (text: string): Promise<boolean> => {
      try {
        const r = await addSharedLink(text)
        if (r.kind === 'feed') {
          toast(`That link is a feed${r.title ? `: ${r.title}` : ''}`, {
            label: 'Subscribe',
            run: () =>
              void addFeed(r.url)
                .then(() => toast('Subscribed'))
                .catch((e) => toast(e instanceof Error ? e.message : String(e))),
          })
          return false
        }
        const name = r.item.title.length > 60 ? `${r.item.title.slice(0, 57)}…` : r.item.title
        toast(r.existed ? `Already in Saved, moved to the top: ${name}` : `Saved: ${name}`, r.existed ? undefined : { label: 'Undo', run: () => void undoSharedLink(r.item, false).then(() => syncNow().catch(() => undefined)) })
        syncNow().catch(() => undefined)
        return true
      } catch (e) {
        toast(`Could not add that link: ${e instanceof Error ? e.message : e}`)
        return false
      }
    },
    [toast],
  )

  // Pasting a link anywhere (not into a text box) saves it
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]') || t.isContentEditable)) return
      const text = e.clipboardData?.getData('text') ?? ''
      if (!text || text.length > 2000 || !/https?:\/\//i.test(text) || !findLink(text)) return
      e.preventDefault()
      toast('Adding link to Saved…')
      void addLink(text)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [addLink, toast])

  /** Drag and drop in the sidebar and on the Manage feeds page. */
  const moveFeed = async (url: string, tag: string, place?: { beforeUrl: string | null; folderUrls: string[] }) => {
    if (place) {
      const order = await getKv<string[]>(FEED_ORDER_KEY, [])
      await setKv(FEED_ORDER_KEY, placeInOrder(order, place.folderUrls, url, place.beforeUrl))
    }
    if (!(await moveFeedToTag(url, tag))) return void syncNow().catch(() => undefined)
    syncNow().catch(() => undefined)
    toast(tag ? `Moved to ${tag}` : 'Moved out of its folder')
  }

  /** Clicking an article: feeds set to open in the browser go straight to the original page. */
  const openFromList = (item: Item) => {
    if (item.link && opensInBrowser(feeds.get(item.feedUrl))) {
      window.open(item.link, '_blank', 'noopener')
      if (settings.markReadOnOpen && !item.read) db.items.update(item.id, { read: 1, readTime: Date.now(), readSynced: 0 })
      return
    }
    setReaderFrom(null)
    if (!searchView) setSearchFocus(null)
    open(item.id, visibleOrder)
  }

  /** The picture for a share from the Highlights page; older highlights didn't save one from the article text. */
  const pictureFor = async (h: Highlight) => {
    if (h.imageUrl) return h.imageUrl
    const it = await db.items.get(h.itemId)
    return it ? articlePicture(it.imageUrl, it.fullHtml || it.contentHtml) : null
  }

  /** From the Highlights page: open the article and scroll to the highlight. */
  const openHighlight = async (h: Highlight) => {
    const zimAt = parseZimItemId(h.itemId)
    if (zimAt) {
      if (!(await listZimBooks().then((r) => r.books.some((b) => b.id === zimAt.book), () => false))) {
        toast('That ZIM book is not on this device')
        return
      }
      rememberZimPath(zimAt.book, zimAt.path)
      setZimJump({ path: zimAt.path, n: Date.now(), highlight: h.id })
      showZim(zimAt.book)
      return
    }
    const bookId = bookIdOfItem(h.itemId)
    if (bookId) {
      if (!(await db.books.get(bookId))) {
        toast('That book is no longer in your Ebooks')
        return
      }
      showBooks(bookId, h.cfi ?? null)
      return
    }
    if (!(await db.items.get(h.itemId))) {
      if (h.itemLink) window.open(h.itemLink, '_blank', 'noopener')
      else toast('That article is no longer in Feeder')
      return
    }
    showHighlights(false)
    setFocusHighlight(h.id)
    open(h.itemId, visibleOrder.includes(h.itemId) ? visibleOrder : [h.itemId])
  }

  /** Leaves whatever page is open (Home, Playlists, Highlights…) so the list and reader show. */
  const leavePages = () => {
    showPlaylists(null)
    showManage(false)
    showHighlights(false)
    showDownloads(false)
    showHome(false)
    showDiscover(false)
    showHistory(false)
    showStart(false)
    showZim(null)
    showBooks(null)
    showAudiobooks(null)
    showPlayer(null)
    showYouTube(null)
    if (feedPage) leaveFeedPage()
    setCatchUp(null)
  }

  /** Shows one list of articles (as a sidebar entry does). */
  const selectList = (s: Selection) => {
    setSelection(s)
    setDrawer(false)
    setPane('list')
    setReaderFrom(null)
    setSearchView(null)
    showManage(false)
    showHighlights(false)
    showDownloads(false)
    showHome(false)
    showDiscover(false)
    showHistory(false)
    showStart(false)
    showPlaylists(null)
    showYouTube(null)
    if (feedPage) leaveFeedPage()
  }

  const searchActive = paletteOpen || !!searchView
  const searchData = useSearchData(items, feeds, allHighlights, settings.readAloudRate, searchActive)

  // Opening another page closes the results view
  const anyPage = managing || highlightsPage || !!feedPage || downloadsPage || homePage || discoverPage || historyPage || startPage || zimPage !== null || bookPage !== null || audiobookPage !== null || playerPage !== null || playlistPage !== null || youtubePage !== null
  useEffect(() => {
    if (anyPage) setSearchView(null)
  }, [anyPage])

  /** Opens a search result: an item in the reader (marked, at its transcript line), a feed's articles, a playlist… */
  const openHit = (hit: SearchHit, o: OpenOptions) => {
    setDrawer(false)
    if (hit.type === 'item') {
      const item = hit.item
      if (item.link && opensInBrowser(feeds.get(item.feedUrl))) return void window.open(item.link, '_blank', 'noopener')
      leavePages()
      setReaderFrom(null)
      const terms = queryTerms(o.query)
      // The transcript's own search looks for one phrase: the longest word finds the line most surely
      const phrase = terms.length > 1 ? [...terms].sort((a, b) => b.length - a.length)[0] : o.query.trim()
      setSearchFocus({ terms, query: phrase, at: o.at })
      if (o.play && hit.atMs != null) {
        const name = feedDisplayTitle(feeds.get(item.feedUrl)) || 'Podcast'
        void saveVideoPos(item.id, hit.atMs / 1000 + RESUME_BACK, item.duration ?? 0).then(() => playQueue.start([item.id], { name }))
      }
      open(item.id, o.order.includes(item.id) ? o.order : [item.id])
    } else if (hit.type === 'highlight') {
      leavePages()
      setSearchFocus(null)
      void openHighlight(hit.highlight)
    } else if (hit.type === 'book') {
      leavePages()
      setSearchFocus(null)
      showBooks(hit.book.id)
    } else if (hit.type === 'zim') {
      leavePages()
      setSearchFocus(null)
      // A book that isn't open yet opens at its last page: make that this one
      rememberZimPath(hit.bookId, hit.path)
      setZimJump({ path: hit.path, n: Date.now() })
      showZim(hit.bookId)
    } else if (hit.type === 'feed') selectList({ kind: 'feed', url: hit.feed.url })
    else if (hit.type === 'folder') selectList({ kind: 'tag', tag: hit.tag })
    else {
      setSearchView(null)
      showPlaylists(hit.playlist.id)
    }
  }

  /** "Jump back in": an episode carries on in the bottom player and opens; a video opens where it was left. */
  const resumeItem = (item: Item) => {
    leavePages()
    setReaderFrom(null)
    setSearchFocus(null)
    if (kindOf(item, searchData.ctx) === 'podcast') playQueue.start([item.id], { name: feedDisplayTitle(feeds.get(item.feedUrl)) || 'Podcast' })
    open(item.id, [item.id])
  }

  /** Opens a History entry where it was left: the reader, the video page, a book, a ZIM page, a feed… */
  const openHistoryEntry = (e: RecentEntry) => {
    setDrawer(false)
    setSearchFocus(null)
    const item = items.find((i) => i.id === e.i)
    if (e.t === 'article' || e.t === 'podcast') {
      if (!item) {
        if (e.u) window.open(e.u, '_blank', 'noopener')
        else toast('That article is no longer here')
        return
      }
      if (e.t === 'podcast') return resumeItem(item)
      if (item.link && opensInBrowser(feeds.get(item.feedUrl))) return void window.open(item.link, '_blank', 'noopener')
      leavePages()
      setReaderFrom(null)
      return open(item.id, [item.id])
    }
    if (e.t === 'youtube') {
      if (e.x) return openWatch({ videoId: e.x, itemId: item ? item.id : null })
      if (item) return resumeItem(item)
      if (e.u) window.open(e.u, '_blank', 'noopener')
      return
    }
    if (e.t === 'audiobook') {
      leavePages()
      return showAudiobooks(e.i)
    }
    if (e.t === 'media') {
      leavePages()
      void db.media.get(e.i).then((m) => {
        if (m) return showPlayer(`p:${e.i}`)
        toast('That file is no longer in Player')
        showPlayer('')
      })
      return
    }
    if (e.t === 'ebook') {
      leavePages()
      return showBooks(e.i, e.x ?? null)
    }
    if (e.t === 'zim') {
      const cut = e.i.indexOf('\n')
      const bookId = cut >= 0 ? e.i.slice(0, cut) : e.i
      const path = cut >= 0 ? e.i.slice(cut + 1) : ''
      leavePages()
      if (path) {
        rememberZimPath(bookId, path)
        setZimJump({ path, n: Date.now() })
      }
      return showZim(bookId)
    }
    if (e.t === 'highlight' || e.t === 'note') {
      const h = allHighlights.find((x) => x.id === e.i)
      leavePages()
      if (h) return void openHighlight(h)
      const target = e.x ?? ''
      if (target.startsWith('ebook:\n')) return showBooks(target.slice(7))
      if (items.some((i) => i.id === target)) return open(target, [target])
      toast('That highlight is no longer here')
      return
    }
    if (e.t === 'feed') {
      if (feeds.has(e.i)) openFeedPage(e.i)
      else toast('No longer subscribed')
    }
  }

  const resubscribe = async (e: RecentEntry) => {
    try {
      await addFeed(e.i)
      toast(`Subscribed to ${e.n}`)
      syncNow().catch(() => undefined)
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err))
    }
  }

  const showAllResults = (query: string, scope: SearchScope) => {
    leavePages()
    setSearchView({ query, scope })
    setPane('list')
  }

  const darkNow = settings.theme === 'dark' || (settings.theme === 'system' && typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches)
  // Only things that are easy to undo: nothing here deletes or marks things read
  const paletteActions: PaletteAction[] = [
    { id: 'add', label: 'Add a feed', icon: 'add', keywords: 'subscribe new rss podcast youtube channel url', run: () => setDialog({ kind: 'add' }) },
    { id: 'refresh', label: 'Refresh all feeds', icon: 'refresh', keywords: 'update sync fetch reload new', run: () => void fullRefresh() },
    {
      id: 'discover',
      label: 'Discover new feeds',
      icon: 'explore',
      keywords: 'find browse topics podcasts channels',
      run: () => {
        if (feedPage) leaveFeedPage()
        showDiscover(true)
      },
    },
    { id: 'theme', label: darkNow ? 'Switch to light theme' : 'Switch to dark theme', icon: darkNow ? 'lightMode' : 'darkMode', keywords: 'theme dark light mode appearance night', run: () => void updateSettings({ theme: darkNow ? 'light' : 'dark' }) },
    { id: 'offline', label: settings.offlineMode ? 'Go back online' : 'Go offline', icon: 'offline', keywords: 'offline mode online airplane downloaded', run: () => void updateSettings({ offlineMode: !settings.offlineMode }) },
    { id: 'home', label: 'Go to Feeds: By feed', icon: 'gridView', keywords: 'home start tiles feeds g f', run: () => showFeedsView('byFeed') },
    { id: 'all', label: 'Go to Feeds: Latest', icon: 'viewAgenda', keywords: 'all articles unread list everything', run: () => showFeedsView('latest') },
    { id: 'youtube', label: 'Go to YouTube', icon: 'subscriptions', keywords: 'youtube subscriptions videos channels shorts g y', run: () => openTab('youtube') },
    { id: 'books', label: 'Go to Books', icon: 'book', keywords: 'books ebooks audiobooks zim shelf g b', run: () => openTab('books') },
    { id: 'allbooks', label: 'Go to Books: All', icon: 'book', keywords: 'all books library dropbox device g l', run: () => openTab('allbooks') },
    { id: 'ebooks', label: 'Go to Books: Ebooks', icon: 'menuBook', keywords: 'ebooks epub pdf read g e', run: () => openTab('ebooks') },
    { id: 'audiobooks', label: 'Go to Books: Audiobooks', icon: 'headphones', keywords: 'audiobooks listen m4b dropbox g a', run: () => openTab('audiobooks') },
    { id: 'zim', label: 'Go to Books: ZIM', icon: 'public', keywords: 'zim offline websites wikipedia kiwix g z', run: () => openTab('zim') },
    { id: 'history', label: 'Go to History', icon: 'history', keywords: 'recent opened watched read listened log g h', run: () => openTab('history') },
    { id: 'player', label: 'Go to Books: Player', icon: 'movie', keywords: 'player play audio video music movie mp4 mp3 dropbox media g m', run: () => showPlayer('') },
    { id: 'saved', label: 'Go to Feeds: Saved', icon: 'bookmark', keywords: 'saved bookmarks read later shared links library g v', run: () => openTab('saved') },
    { id: 'downloads', label: 'Go to Downloads', icon: 'download', keywords: 'offline videos saved library g w', run: () => openTab('downloads') },
    { id: 'playlists', label: 'Go to Playlists', icon: 'queue', keywords: 'queue listen', run: () => showPlaylists('') },
    { id: 'highlights', label: 'Go to Highlights', icon: 'highlight', keywords: 'notes quotes library g i', run: () => openTab('highlights') },
    { id: 'manage', label: 'Manage feeds', icon: 'tune', keywords: 'folders organize edit rename', run: () => showManage(true) },
    { id: 'settings', label: 'Settings', icon: 'settings', keywords: 'preferences options sync voice', run: () => setDialog({ kind: 'settings' }) },
  ]

  // Books' "Search inside books and everything else" opens the palette
  useEffect(() => {
    const open = () => setPaletteOpen(true)
    window.addEventListener(OPEN_SEARCH_EVENT, open)
    return () => window.removeEventListener(OPEN_SEARCH_EVENT, open)
  }, [])

  // ⌘K / Ctrl+K anywhere, and / when not typing, open the palette
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen((o) => !o)
        return
      }
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || dialog) return
      const t = e.target as HTMLElement
      if (/INPUT|TEXTAREA|SELECT/.test(t.tagName) || t.isContentEditable || document.querySelector('[aria-modal="true"]')) return
      e.preventDefault()
      setPaletteOpen(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dialog])

  const onPlaylists = playlistPage !== null

  // The tab the screen belongs to, for the sidebar and the bottom bar
  const currentTab: Tab | null = dialog?.kind === 'settings'
    ? 'settings'
    : startPage
    ? 'home'
    : youtubePage !== null || watchOpen
    ? 'youtube'
    : onPlaylists
    ? 'playlists'
    : zimPage !== null || bookPage !== null || audiobookPage !== null || playerPage !== null
      ? 'books'
    : historyPage
      ? 'history'
      : highlightsPage
        ? 'highlights'
      : downloadsPage
        ? 'downloads'
        : searchView && !anyPage
          ? null
          : 'feeds'
  const feedsLatest = currentTab === 'feeds' && !homePage && !managing && !feedPage && selection.kind === 'all'
  // The Feeds panel (Latest and folders) belongs to the Feeds tab: other tabs get no ☰ and never show it
  const openFeedsPanel = currentTab === 'feeds' ? () => setDrawer(true) : undefined
  // Wide screens with the docked Feeds panel hidden: the Feeds views get a button to show it again
  const showFeedsPanel = currentTab === 'feeds' && navCollapsed ? toggleNav : undefined
  useEffect(() => {
    if (currentTab !== 'feeds') setDrawer(false)
  }, [currentTab])
  /** Latest | By feed | Discover: every feed's articles, the tiles (both remembered for the Feeds tab), or Discover. */
  const showFeedsView = (view: FeedsView) => {
    if (view === 'discover') {
      leavePages()
      setSearchView(null)
      setDrawer(false)
      showDiscover(true)
      return
    }
    const latest = view === 'latest'
    rememberFeedsView(latest)
    if (latest) selectList({ kind: 'all' })
    else {
      leavePages()
      setSearchView(null)
      setDrawer(false)
      showHome(true)
    }
  }
  const openTab = (t: Tab) => {
    setDrawer(false)
    setSearchView(null)
    if (t === 'feeds') return showFeedsView(feedsViewIsLatest() ? 'latest' : 'byFeed')
    // Saved is Feeds › Latest with the Show switch on Saved
    if (t === 'saved') {
      rememberFeedsView(true)
      selectList({ kind: 'all' })
      void updateSettings({ show: 'saved' })
      return
    }
    // Search everything is the ⌘K palette on web
    if (t === 'search') return setPaletteOpen(true)
    leavePages()
    if (t === 'home') return showStart(true)
    if (t === 'discover') showDiscover(true)
    else if (t === 'playlists') showPlaylists('')
    else if (t === 'youtube') showYouTube('subs')
    else if (t === 'books') openTab(lastBookTab())
    else if (t === 'zim') showZim('')
    else if (t === 'allbooks') showAllBooks()
    else if (t === 'ebooks') showBooks('')
    else if (t === 'audiobooks') showAudiobooks('')
    else if (t === 'player') showPlayer('')
    else if (t === 'history') showHistory(true)
    else if (t === 'highlights') showHighlights(true)
    else if (t === 'downloads') showDownloads(true)
    else if (t === 'settings') setDialog({ kind: 'settings' })
  }
  // Opens on the bar's first tab (Home by default) when no page is in the address
  useEffect(() => {
    const first = loadBarTabs()[0]
    // The old Library and Saved pages' addresses open Feeds › Saved
    if (isLibraryHash()) {
      history.replaceState(null, '', window.location.pathname + window.location.search)
      openTab('saved')
    }
    else if (startedBare.current && first !== 'feeds' && first !== 'search' && first !== 'settings') openTab(first)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const openTabRef = useRef(openTab)
  openTabRef.current = openTab
  const onTabKey = useCallback((t: Tab) => openTabRef.current(t), [])
  useTabShortcuts(onTabKey, !!dialog || paletteOpen || !!catchUp)
  // Every subscription video, for the video page's related videos (only worked out while it's open)
  const ytAll = useYouTubeData(watch ? feedList : NO_FEEDS, watch ? items : NO_ITEMS, NO_GROUPS)
  // List, Expanded, Card and Magazine give the list the whole width; the reader then takes its place
  const listLayout = effectiveLayout(settings.layout, winWidth)
  const fullList = listLayout !== 'column'
  const syncLabel = syncState
    ? syncState.lastError
      ? 'Sync problem, see Settings'
      : syncState.lastSyncAt
        ? `Synced ${new Date(syncState.lastSyncAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
        : 'Sync on'
    : 'Not syncing'

  return (
    <div className={`app pane-${pane}${fullList && !anyPage && !searchView ? ` lay-full lay-${listLayout}` : ''}${currentTab === 'feeds' && !navCollapsed ? ' panel-on' : ''}${drawer ? ' drawer-open' : ''}${navCollapsed ? ' nav-collapsed' : ''}${managing || highlightsPage || feedPage || downloadsPage || homePage || discoverPage || historyPage || startPage || zimPage !== null || bookPage !== null || audiobookPage !== null || playerPage !== null || onPlaylists || youtubePage !== null ? ' page-feeds' : ''}${queue.kind || (audiobook.bookId && audiobookPage !== audiobook.bookId && playerPage !== `p:${audiobook.bookId}`) ? ' has-queue' : ''}${watch && !watchOpen ? ' has-ytmini' : ''}${watch && watchOpen ? ' watching' : ''}`}>
      <OfflineBanner />
      <div className="drawer-scrim" onClick={() => setDrawer(false)} />
      <Sidebar
        feeds={feedList}
        items={items}
        selection={selection}
        onSelect={selectList}
        searching={!!searchView && !anyPage}
        onSearch={() => {
          setDrawer(false)
          setPaletteOpen(true)
        }}
        showingPlaylist={playlistPage}
        onPlaylists={(id) => {
          setDrawer(false)
          if (feedPage) leaveFeedPage()
          showPlaylists(id)
        }}
        currentTab={currentTab}
        onTab={openTab}
        showingList={currentTab === 'feeds' && !homePage && !managing && !feedPage}
        onEditFeed={(url) => setDialog({ kind: 'edit', url })}
        onMoveFeed={moveFeed}
        onAddFeed={() => setDialog({ kind: 'add' })}
        onManageFeeds={() => {
          setDrawer(false)
          showManage(!managing)
        }}
        managing={managing}
        onRefresh={fullRefresh}
        onSettings={() => setDialog({ kind: 'settings' })}
        refreshing={refreshing}
        syncLabel={syncLabel}
        onToggleCollapsed={toggleNav}
        panelShown={currentTab === 'feeds' && !navCollapsed}
        syncProblem={!!syncState?.lastError}
      />
      {searchView && !anyPage ? (
        <SearchView
          query={searchView.query}
          scope={searchView.scope}
          onQuery={(query) => setSearchView((v) => (v ? { ...v, query } : v))}
          onScope={(scope) => setSearchView((v) => (v ? { ...v, scope } : v))}
          data={searchData}
          selectedId={openId}
          onOpen={openHit}
          onClose={() => setSearchView(null)}
          onMenu={openFeedsPanel}
          onDelete={deleteFromList}
          onOpenFeed={openFeedPage}
          onOrder={setSearchOrder}
        />
      ) : youtubePage !== null ? (
        <YouTubeTab
          view={youtubePage}
          feeds={feedList}
          items={items}
          onView={showYouTube}
          onOpenVideo={(row, order) => {
            setWatchOrder(order)
            openWatch({ videoId: row.videoId, itemId: row.item.id })
          }}
          onPlay={(videoId) => {
            setWatchOrder([])
            openWatch({ videoId, itemId: null })
          }}
          onMenu={openFeedsPanel}
          toast={toast}
          onSetRead={setReadFromList}
          onDelete={deleteFromList}
        />
      ) : onPlaylists ? (
        <PlaylistsPage
          playlistId={playlistPage || null}
          items={items}
          feeds={feeds}
          readRate={settings.readAloudRate}
          onRoute={(id) => showPlaylists(id ?? '')}
          onOpenArticle={(id, order) => {
            const it = items.find((i) => i.id === id)
            if (playlistPage) void noteItemOpened(id, { playlistId: playlistPage }).catch(() => undefined)
            if (it?.link && opensInBrowser(feeds.get(it.feedUrl))) return void window.open(it.link, '_blank', 'noopener')
            setReaderFrom(playlistPage || null)
            showPlaylists(null)
            open(id, order)
          }}
          onCatchUp={(order) => startCatchUp(order, 'the playlist')}
          onMenu={openFeedsPanel}
          onBack={() => showPlaylists(null)}
          toast={toast}
        />
      ) : downloadsPage ? (
        <DownloadsPage
          onOpenPlayer={(id) => showPlayer(`p:${id}`)}
          items={items}
          feeds={feeds}
          onBack={() => showDownloads(false)}
          onMenu={openFeedsPanel}
          onOpenArticle={(id) => {
            showDownloads(false)
            open(id, [id])
          }}
          toast={toast}
        />
      ) : highlightsPage ? (
        <HighlightsPage
          highlights={allHighlights}
          onBack={() => showHighlights(false)}
          onMenu={openFeedsPanel}
          onOpenArticle={openHighlight}
          onShare={async (h) => setPageShare({ text: h.text, note: h.note, color: h.color, itemTitle: h.itemTitle, feedTitle: h.feedTitle, itemLink: h.itemLink, imageUrl: await pictureFor(h) })}
          onShareMany={async (hs) => setPageShare(combinedSubject(hs, { itemTitle: hs[0].itemTitle, feedTitle: hs[0].feedTitle, itemLink: hs[0].itemLink, imageUrl: await pictureFor(hs[0]) }))}
          onDelete={async (h) => {
            if (!(await confirmDeleteHighlight(h.text))) return
            await deleteHighlight(h.id)
            toast('Highlight deleted')
          }}
          toast={toast}
        />
      ) : feedPage ? (
        <FeedPage
          url={feedPage}
          feed={feeds.get(feedPage)}
          items={items}
          onBack={closeFeedPage}
          onShowArticles={(url) => {
            setSelection({ kind: 'feed', url })
            setPane('list')
            leaveFeedPage()
          }}
          toast={toast}
        />
      ) : managing ? (
        <ManageFeeds
          onOpenFeed={openFeedPage}
          feeds={feedList}
          items={items}
          onBack={() => showManage(false)}
          onEditFeed={(url) => setDialog({ kind: 'edit', url })}
          onMoveFeed={moveFeed}
          toast={toast}
        />
      ) : bookPage?.all ? (
        <AllBooksPage onEbook={(id) => showBooks(id)} onAudiobook={(id) => showAudiobooks(id)} onZim={(id) => showZim(id)} onPlayer={(page) => showPlayer(page)} onMenu={openFeedsPanel} toast={toast} />
      ) : bookPage !== null ? (
        <EbooksPage book={bookPage.id || null} at={bookPage.at} settings={settings} onOpen={(id, at) => (id === null && lastBookTab() === 'allbooks' ? showAllBooks() : showBooks(id ?? '', at))} onMenu={openFeedsPanel} toast={toast} />
      ) : audiobookPage !== null ? (
        <AudiobooksPage book={audiobookPage || null} onOpen={(id) => (id === null && lastBookTab() === 'allbooks' ? showAllBooks() : showAudiobooks(id ?? ''))} onMenu={openFeedsPanel} toast={toast} />
      ) : playerPage !== null ? (
        <PlayerPage page={playerPage} onPage={(page, replace) => showPlayer(page, replace)} onBack={() => (playerPage ? history.back() : showPlayer(''))} onMenu={openFeedsPanel} toast={toast} />
      ) : zimPage !== null ? (
        <ZimPage book={zimPage || null} jump={zimJump} settings={settings} onOpen={(id) => (id === null && lastBookTab() === 'allbooks' ? showAllBooks() : showZim(id ?? ''))} onMenu={openFeedsPanel} toast={toast} />
      ) : startPage ? (
        <HomeShelves
          items={items}
          feeds={feeds}
          readRate={settings.readAloudRate}
          onOpenBook={(kind, id) => {
            leavePages()
            if (kind === 'audiobook') showAudiobooks(id)
            else if (kind === 'ebook') showBooks(id)
            else showZim(id)
          }}
          onOpenPlaylist={(id) => showPlaylists(id)}
          onAllBooks={() => openTab('books')}
          onAllPlaylists={() => openTab('playlists')}
          onSettings={() => setDialog({ kind: 'settings' })}
          onMenu={openFeedsPanel}
          toast={toast}
        />
      ) : historyPage ? (
        <HistoryPage onOpen={openHistoryEntry} onResubscribe={resubscribe} onMenu={openFeedsPanel} toast={toast} />
      ) : discoverPage ? (
        <DiscoverPage feeds={feedList} onOpenFeed={openFeedPage} onMenu={openFeedsPanel} onShowPanel={showFeedsPanel} toast={toast} feedsSwitch={<FeedsSwitch view="discover" onChange={showFeedsView} />} />
      ) : homePage ? (
        <HomePage
          feeds={feedList}
          items={items}
          settings={settings}
          onOpenFeed={openFeedPage}
          onShowFolder={(tag) => {
            setSelection({ kind: 'tag', tag })
            setPane('list')
            showHome(false)
          }}
          onAddFeed={() => setDialog({ kind: 'add' })}
          onRefresh={fullRefresh}
          refreshing={refreshing}
          onArrange={() => showManage(true)}
          onDiscover={() => showDiscover(true)}
          onMenu={openFeedsPanel}
          onShowPanel={showFeedsPanel}
          onSearch={() => setPaletteOpen(true)}
          feedsSwitch={<FeedsSwitch view="byFeed" onChange={showFeedsView} />}
          toast={toast}
        />
      ) : (
        <ArticleList
        title={selectionTitle(selection, feeds)}
        groups={groups}
        counts={counts}
        feeds={feeds}
        settings={settings}
        selectedId={openId}
        onOpen={openFromList}
        onMenu={openFeedsPanel}
        onShowPanel={showFeedsPanel}
        onMarkAllRead={markAllRead}
        onDeleteRead={deleteRead}
        onSetRead={setReadFromList}
        onDelete={deleteFromList}
        onCatchUp={catchUpOnList}
        onRefresh={fullRefresh}
        refreshing={refreshing}
        onOpenFeed={openFeedPage}
        onAddLink={settings.show === 'saved' ? addLink : undefined}
        onSearch={() => setPaletteOpen(true)}
        feedsSwitch={feedsLatest ? <FeedsSwitch view="latest" onChange={showFeedsView} /> : null}
        onMarkOlderThan={markOlderThan}
        onListen={(item) => {
          openFromList(item)
          setAutoplay(true)
        }}
        toast={toast}
        />
      )}
      {managing || highlightsPage || feedPage || downloadsPage || homePage || discoverPage || historyPage || startPage || zimPage !== null || bookPage !== null || audiobookPage !== null || playerPage !== null || onPlaylists || youtubePage !== null || catchUp ? null : openItem ? (
        <Reader
          item={openItem}
          feed={feeds.get(openItem.feedUrl)}
          settings={settings}
          hasPrev={!!prevId}
          hasNext={!!nextId}
          nextTitle={nextTitle}
          onPrev={goPrev}
          onNext={goNext}
          onBack={leaveReader}
          fromPlaylist={!!readerFrom}
          autoplay={autoplay}
          onAutoplayConsumed={() => setAutoplay(false)}
          toast={toast}
          focusHighlight={focusHighlight}
          onFocusConsumed={() => setFocusHighlight(null)}
          onOpenFeed={openFeedPage}
          searchFocus={searchFocus && openItem.id in searchFocus.at ? { terms: searchFocus.terms, query: searchFocus.query, atMs: searchFocus.at[openItem.id] } : null}
        />
      ) : (
        <section className="reader-pane empty-reader">
          <p>Select an article. Keyboard: ⌘K or / search everything, G then F, Y, D, P, L, B, Z or H switch tabs, J / K next and previous, F catch up, R read aloud, S save, M unread, O open original, [ hide or show feeds.</p>
        </section>
      )}
      {dialog?.kind === 'settings' ? <SettingsPage
          settings={settings}
          onClose={() => setDialog(null)}
          toast={toast}
          onManageFeeds={() => {
            setDialog(null)
            showManage(true)
          }}
        /> : null}
      {dialog?.kind === 'add' ? <AddFeedDialog onClose={() => setDialog(null)} toast={toast} /> : null}
      {dialog?.kind === 'edit' ? <EditFeedDialog url={dialog.url} onClose={() => setDialog(null)} toast={toast} /> : null}
      {pageShare ? <ShareDialog subject={pageShare} onClose={() => setPageShare(null)} toast={toast} /> : null}
      {catchUp ? (
        <CatchUp
          queue={catchUp.queue}
          items={items}
          feeds={feeds}
          settings={settings}
          backTo={catchUp.backTo}
          onExit={exitCatchUp}
          onOpenSaved={() => {
            setCatchUp(null)
            openTab('saved')
          }}
        />
      ) : null}
      <QueuePlayer
        items={items}
        feeds={feeds}
        readRate={settings.readAloudRate}
        onReadRate={(r) => void updateSettings({ readAloudRate: r })}
        toast={toast}
        onOpenArticle={(id) => {
          showPlaylists(null)
          showYouTube(null)
          showManage(false)
          showHighlights(false)
          showDownloads(false)
          showHome(false)
          showDiscover(false)
          showHistory(false)
          showStart(false)
          if (feedPage) leaveFeedPage()
          open(id, queue.ids)
        }}
      />
      {!queue.kind && audiobook.bookId && audiobookPage !== audiobook.bookId && playerPage !== `p:${audiobook.bookId}` ? (
        <AudiobookBar
          onOpen={(id) => {
            leavePages()
            setSearchView(null)
            if (audiobook.source === 'media') showPlayer(`p:${id}`)
            else showAudiobooks(id)
          }}
        />
      ) : null}
      {watch ? (
        <YouTubeWatch
          target={watch}
          mini={!watchOpen}
          item={watch.itemId ? items.find((i) => i.id === watch.itemId) : undefined}
          feeds={feedList}
          order={watchOrder}
          rows={ytAll.videos}
          onOpen={openWatch}
          onCollapse={collapseWatch}
          onExpand={() => {
            if (!watchFromHash()) openWatch(watch)
          }}
          onClose={closeWatch}
          onOpenChannel={(id) => showYouTube(`channel:${id}`)}
          toast={toast}
        />
      ) : null}
      {catchUp ? null : <TabBar current={currentTab} onTab={openTab} />}
      <AddToPlaylistMenu toast={toast} />
      {paletteOpen ? (
        <CommandPalette data={searchData} actions={paletteActions} onClose={() => setPaletteOpen(false)} onOpen={openHit} onShowAll={showAllResults} onResume={resumeItem} />
      ) : null}
      {toastMsg ? (
        <div className="toast" role="status">
          {toastMsg.msg}
          {toastMsg.action ? (
            <button
              className="toast-action"
              onClick={() => {
                toastMsg.action!.run()
                setToastMsg(null)
              }}
            >
              {toastMsg.action.label}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
