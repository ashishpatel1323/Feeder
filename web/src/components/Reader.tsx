import { useScreenWakeLock } from '../lib/wakeLock'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { hasEpisode, PodcastEpisode } from './Podcast'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, feedDisplayTitle, hideItems, opensAsWebPage, unhideItems, type Feed, type Highlight, type HighlightColor, type Item } from '../lib/db'
import { anchorOf, articlePicture, applyHighlights, deleteHighlight, newHighlight, quoteText, saveHighlight, updateHighlight } from '../lib/highlights'
import { confirmDeleteHighlight } from '../lib/confirmDelete'
import { syncNow } from '../lib/sync2'
import type { Toast } from '../lib/toast'
import { HighlightPopup } from './HighlightPopup'
import { commentAt, ringOnHover, toggleOneComment } from '../lib/comments'
import { copyText, HighlightsRail } from './Highlights'
import { newPress, watchRightClick, type HighlightPlace } from '../lib/rightClick'
import { SketchEditor } from './SketchEditor'
import { withInkSketches } from '../lib/sketch'
import { combinedSubject, ShareDialog, type ShareSubject } from './ShareDialog'
import { loadFullText, sanitize, summarize } from '../lib/extras'
import { htmlToText } from '../lib/feedparse'
import { readAloud, type ReadAloudState } from '../lib/readaloud'
import { readerTextSize, updateSettings, type Settings } from '../lib/settings'
import { TextSizePopover } from './TextSize'
import { applyFastReading } from '../lib/fastReading'
import { AUTO_SCROLL_SPEEDS, useAutoScroll } from '../lib/autoscroll'
import { openAddToPlaylist } from './AddToPlaylist'
import { Icon, IconButton } from './Icon'
import { MoreMenu } from './MoreMenu'
import { Player } from './Player'
import { articleVideoId, iinaUrl, isMac, youtubeVideoId, youtubeWatchUrl } from '../lib/youtube'
import { YouTubeFrame } from './YouTubeFrame'
import { fold } from '../lib/search'
import { TypeBadge, useItemFacts } from './ItemRow'
import { LocalVideo, VideoOfflineControls } from './Offline'
import { preferSavedImages, useOnline } from '../lib/offline'
import { fullTextErrorText } from '../lib/fetchError'
import { WebPageFrame } from './WebPageFrame'
import { articleKey, summariseArticle, useVideoSummary, type SummaryClaude } from '../lib/videoSummary'
import { claudeName, VideoSummaryCard } from './VideoSummaryCard'

interface Props {
  item: Item
  feed: Feed | undefined
  settings: Settings
  hasPrev: boolean
  hasNext: boolean
  nextTitle: string | null
  onPrev: () => void
  onNext: () => void
  onBack: () => void
  /** Opened from a playlist: Back returns there, and shows on wide screens too. */
  fromPlaylist?: boolean
  autoplay: boolean
  onAutoplayConsumed: () => void
  toast: Toast
  /** A highlight to scroll to once the article shows (from the Highlights page). */
  focusHighlight: string | null
  onFocusConsumed: () => void
  /** Opens the feed's own page (stats and settings). */
  onOpenFeed: (url: string) => void
  /** Opened from global search: mark the words in the text, and for episodes open the transcript at the match. */
  searchFocus?: { terms: string[]; query: string; atMs: number | null } | null
}

type Anchor = { start: number; text: string; prefix: string }
/** What the highlight bar is working on: a fresh selection or a saved highlight. */
type BarTarget = { kind: 'new'; anchor: Anchor } | { kind: 'edit'; id: string }

const pendingHighlightsSupported = typeof CSS !== 'undefined' && 'highlights' in CSS

/** Room (px) beside the article for comments and sketches when all of it is on the right. */
const MARGIN_ONE_SIDE = 290

export function Reader(p: Props) {
  const { item, feed } = p
  // Reading: the screen stays on while an article is open
  useScreenWakeLock()
  const bodyRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const progressRef = useRef<HTMLElement>(null)
  /** Fills the thin bar on top of the page as you scroll through the article */
  const updateProgress = () => {
    const el = scrollRef.current
    const bar = progressRef.current
    if (!el || !bar) return
    const room = el.scrollHeight - el.clientHeight
    bar.style.transform = `scaleX(${room > 0 ? Math.min(1, el.scrollTop / room) : 0})`
  }
  const facts = useItemFacts(item, feed)
  // Videos and episodes have no article text to extract: they show the feed's description
  const fullByDefault = !!feed?.fullTextByDefault && !youtubeVideoId(item.link) && facts.kind === 'article'
  const [fullMode, setFullMode] = useState<boolean>(fullByDefault)
  // The article's own page in this pane, as Android's "Web page"; the feed can open articles this way
  const webPageByDefault = !!item.link && opensAsWebPage(feed) && facts.kind === 'article'
  const [webPage, setWebPage] = useState<boolean>(webPageByDefault)
  const [fullState, setFullState] = useState<'idle' | 'loading' | 'error'>('idle')
  const [fullError, setFullError] = useState('')
  // A saved video plays from the offline copy unless switched to YouTube's player
  const [useLocal, setUseLocal] = useState(true)
  const online = useOnline()
  const [summaryState, setSummaryState] = useState<'idle' | 'loading'>('idle')
  const [ra, setRa] = useState<ReadAloudState>(readAloud.state)
  const [pill, setPill] = useState<{ x: number; y: number; offset: number } | null>(null)
  const touch = useRef<{ x: number; y: number; t: number } | null>(null)

  useEffect(() => readAloud.subscribe(setRa), [])

  // New article: reset view state
  useEffect(() => {
    setFullMode(fullByDefault)
    setWebPage(webPageByDefault)
    setUseLocal(true)
    setFullState('idle')
    setPill(null)
    readAloud.showTapWord(null)
    scrollRef.current?.scrollTo({ top: 0 })
    updateProgress()
  }, [item.id, fullByDefault, webPageByDefault])

  // Load full text when needed
  useEffect(() => {
    // Offline without a saved copy: the feed text shows instead
    if (!fullMode || item.fullHtml || !online) return
    let cancelled = false
    setFullState('loading')
    loadFullText(item)
      .then(() => !cancelled && setFullState('idle'))
      .catch((e) => {
        if (cancelled) return
        setFullState('error')
        setFullError(fullTextErrorText(e instanceof Error ? e.message : String(e)))
      })
    return () => {
      cancelled = true
    }
  }, [fullMode, item.id, item.fullHtml, item, online])

  const fastReading = p.settings.fastReading
  const highlights = useLiveQuery(() => db.highlights.where('itemId').equals(item.id).toArray().then(withInkSketches), [item.id])
  const html = useMemo(() => {
    const source = fullMode && item.fullHtml ? item.fullHtml : item.contentHtml
    const sanitized = sanitize(source || `<p>${item.snippet}</p>`, item.link ?? feed?.url ?? null)
    // Saved offline: use the image URLs that were saved (srcset would pick others)
    const clean = item.offlineAt ? preferSavedImages(sanitized) : sanitized
    // Bold word starts and highlight marks only add elements, so read aloud and tap-to-read see the same text
    const marked = applyHighlights(clean, highlights ?? [])
    return fastReading ? applyFastReading(marked) : marked
  }, [fullMode, item.fullHtml, item.contentHtml, item.snippet, item.link, item.offlineAt, feed?.url, fastReading, highlights])

  // Highlights, in reading order
  const [bar, setBar] = useState<BarTarget | null>(null)
  /** Where the highlight options open: at the pointer, or beside the text */
  const [popupAt, setPopupAt] = useState<HighlightPlace | null>(null)
  const press = useRef(newPress())
  const [railOpen, setRailOpen] = useState(false)
  const [share, setShare] = useState<ShareSubject | null>(null)
  const [textSizeOpen, setTextSizeOpen] = useState(false)
  const ordered = useMemo(() => [...(highlights ?? [])].sort((a, b) => a.start - b.start), [highlights])
  const editing = bar?.kind === 'edit' ? (highlights?.find((h) => h.id === bar.id) ?? null) : null
  // Comments on highlights show on the page; the top bar's Comments button hides them
  const showComments = p.settings.showComments !== false
  // The comment being edited is outlined, like the selected comment in a shared document
  useEffect(() => {
    bodyRef.current?.querySelectorAll<HTMLElement>('.feeder-comment').forEach((c) => c.classList.toggle('active', !!editing && c.dataset.hl === editing.id))
  }, [editing, html])
  const commentCount = useMemo(() => (highlights ?? []).filter((h) => !h.sketch && !h.ink && h.note?.trim()).length, [highlights])
  // Margin sketch being drawn: for a fresh selection or an existing sketch
  const [sketching, setSketching] = useState<BarTarget | null>(null)
  const sketchEditing = sketching?.kind === 'edit' ? (highlights?.find((h) => h.id === sketching.id) ?? null) : null


  const clearPending = () => {
    if (pendingHighlightsSupported) CSS.highlights.delete('hl-pending')
  }

  // A text selection in the article opens the highlight bar; with a mouse, a right-click on it
  // opens the options at the pointer
  useEffect(() => {
    const takeSelection = (at?: { x: number; y: number }) => {
      const sel = window.getSelection()
      const body = bodyRef.current
      if (!sel || sel.isCollapsed || !sel.rangeCount || !body) return false
      const range = sel.getRangeAt(0)
      if (!body.contains(range.commonAncestorContainer)) return false
      const anchor = anchorOf(body, range)
      if (!anchor) return false
      setPill(null)
      readAloud.showTapWord(null)
      if (press.current.mouse && !at) return false
      setPopupAt(at ?? { beside: range.cloneRange() })
      setBar({ kind: 'new', anchor })
      // Keep the chosen text marked while typing a note, when the selection itself goes away
      if (pendingHighlightsSupported) CSS.highlights.set('hl-pending', new window.Highlight(range.cloneRange()))
      return true
    }
    const onSel = () => void takeSelection()
    document.addEventListener('selectionchange', onSel)
    const unwatch = watchRightClick(document, press.current, {
      highlight: (e) => {
        const mark = (e.target as Element | null)?.closest?.<HTMLElement>('mark.hl')
        if (!mark?.dataset.hl || !bodyRef.current?.contains(mark)) return false
        setPill(null)
        readAloud.showTapWord(null)
        clearPending()
        setPopupAt(press.current.at)
        setBar({ kind: 'edit', id: mark.dataset.hl })
        return true
      },
      selection: () => takeSelection(press.current.at),
    })
    return () => {
      document.removeEventListener('selectionchange', onSel)
      unwatch()
    }
  }, [])

  // New article: close the bar and the share screen
  useEffect(() => {
    setBar(null)
    setShare(null)
    clearPending()
  }, [item.id])

  const closeBar = useCallback(() => {
    setBar(null)
    clearPending()
    window.getSelection()?.removeAllRanges()
  }, [])

  /** Beside a saved highlight's text (mid-window when the text shown doesn't have it). */
  const besideHighlight = (id: string): HighlightPlace => {
    const marks = bodyRef.current?.querySelectorAll(`mark[data-hl="${CSS.escape(id)}"]`)
    if (!marks?.length) return { x: window.innerWidth / 2, y: window.innerHeight / 2 }
    const range = document.createRange()
    range.setStartBefore(marks[0])
    range.setEndAfter(marks[marks.length - 1])
    return { beside: range }
  }

  const flash = (id: string) => {
    const marks = bodyRef.current?.querySelectorAll<HTMLElement>(`mark[data-hl="${CSS.escape(id)}"], .feeder-sketch[data-sketch="${CSS.escape(id)}"]`)
    if (!marks?.length) return false
    marks[0].scrollIntoView({ behavior: 'smooth', block: 'center' })
    marks.forEach((m) => {
      m.classList.remove('flash')
      void m.offsetWidth
      m.classList.add('flash')
    })
    return true
  }

  // From the Highlights page: scroll to the highlight once it's in the text
  useEffect(() => {
    if (!p.focusHighlight || !highlights) return
    const id = p.focusHighlight
    const t = window.setTimeout(() => {
      if (!flash(id)) p.toast("This highlight isn't in the text shown. Try switching full text (F).")
      p.onFocusConsumed()
    }, 250)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.focusHighlight, highlights, html])

  // From global search: mark every searched word in the text and bring the first one into view
  const focusTerms = p.searchFocus?.terms.join('\n') ?? ''
  const focusInTranscript = p.searchFocus?.atMs != null
  useEffect(() => {
    if (!pendingHighlightsSupported || !focusTerms) return
    const t = window.setTimeout(() => {
      const body = bodyRef.current
      if (!body) return
      const ranges = searchRanges(body, focusTerms.split('\n'))
      if (!ranges.length) return
      CSS.highlights.set('feeder-search', new window.Highlight(...ranges))
      if (!focusInTranscript) ranges[0].startContainer.parentElement?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 250)
    return () => {
      clearTimeout(t)
      CSS.highlights.delete('feeder-search')
    }
  }, [focusTerms, focusInTranscript, html, item.id])

  const picture = useMemo(() => articlePicture(item.imageUrl, html), [item.imageUrl, html])
  const subjectOf = (h: Pick<Highlight, 'text' | 'note' | 'color'>): ShareSubject => ({
    text: h.text,
    note: h.note,
    color: h.color,
    itemTitle: item.title,
    feedTitle: feedDisplayTitle(feed),
    itemLink: item.link,
    imageUrl: picture,
  })

  const saveFromBar = async (color: HighlightColor, note: string) => {
    if (!bar) return
    if (bar.kind === 'new') {
      await saveHighlight(newHighlight(item, feed, bar.anchor, color, note, picture))
      p.toast('Highlighted')
      closeBar()
    } else {
      await updateHighlight(bar.id, { color, note: note.trim() })
    }
  }

  const shareFromBar = async (color: HighlightColor, note: string) => {
    if (!bar) return
    if (bar.kind === 'new') {
      // Sharing a selection saves it as a highlight too
      const h = newHighlight(item, feed, bar.anchor, color, note, picture)
      await saveHighlight(h)
      closeBar()
      setShare(subjectOf(h))
    } else if (editing) {
      setShare(subjectOf({ ...editing, color, note: note.trim() }))
    }
  }

  const copyFromBar = (note: string) => {
    const text = bar?.kind === 'new' ? bar.anchor.text : editing?.text
    if (!text) return
    copyText(quoteText({ text, itemTitle: item.title, feedTitle: feedDisplayTitle(feed), itemLink: item.link }, note.trim()), p.toast)
  }

  const removeHighlight = async (h: Highlight) => {
    if (!(await confirmDeleteHighlight(h.text))) return
    await deleteHighlight(h.id)
    if (bar?.kind === 'edit' && bar.id === h.id) setBar(null)
    p.toast('Highlight deleted')
  }

  // (Re)index text for read aloud whenever what's shown changes
  useEffect(() => {
    if (!bodyRef.current) return
    setPill(null)
    readAloud.showTapWord(null)
    readAloud.title = item.title
    readAloud.artist = feedDisplayTitle(feed)
    readAloud.attach(bodyRef.current, item.id)
  }, [html, item.id, item.title, feed])

  // Auto-continue from the previous article
  useEffect(() => {
    if (!p.autoplay) return
    if (fullMode && !item.fullHtml && fullState === 'loading') return
    p.onAutoplayConsumed()
    const id = item.id
    // Not cancelled on re-render: consuming the flag re-renders right away
    window.setTimeout(() => readAloud.state.itemId === id && readAloud.play(), 300)
  }, [p.autoplay, fullMode, item.fullHtml, item.id, fullState, p])

  const playing = ra.status !== 'idle' && ra.itemId === item.id

  // Hands-free auto scroll; read aloud and speed reading move through the text themselves
  const auto = useAutoScroll(scrollRef)
  const stopAuto = auto.stop
  useEffect(() => {
    if (playing) stopAuto()
  }, [playing, stopAuto])

  // Pointing at a comment rings the words it is on
  useEffect(() => {
    const body = bodyRef.current
    return body ? ringOnHover(body) : undefined
  }, [item.id])

  // Wide screens show sketches in the right margin; a pen or mouse there starts one for the
  // paragraph beside it (fingers scroll as usual). The hint shows where it would go.
  const [marginHint, setMarginHint] = useState<{ top: number; left: number } | null>(null)
  // 'center': room on both sides; 'right': not quite, so the article moves left to make one
  // margin wide enough for comments and sketches (a list open beside the reader, for example)
  const [margin, setMargin] = useState<'center' | 'right' | null>(null)
  const hasMargin = margin !== null
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const measure = () => {
      const cs = getComputedStyle(el)
      const inner = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
      const article = el.querySelector<HTMLElement>('.article')?.offsetWidth ?? 720
      const free = inner - article
      setMargin(free / 2 >= 170 ? 'center' : free >= MARGIN_ONE_SIDE ? 'right' : null)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [item.id])
  const marginBlock = (e: React.PointerEvent): HTMLElement | null => {
    const scroller = scrollRef.current
    const body = bodyRef.current
    if (!scroller || !body || e.pointerType === 'touch' || margin !== 'center') return null
    if ((e.target as HTMLElement).closest('.feeder-sketch, a, button')) return null
    const r = (body.closest('.article') ?? body).getBoundingClientRect()
    if (e.clientX < r.right + 4 || e.clientX > scroller.getBoundingClientRect().right) return null
    return paragraphAt(body, e.clientY)
  }
  const onMarginMove = (e: React.PointerEvent) => {
    const block = e.pointerType === 'touch' ? null : marginBlock(e)
    if (!block) {
      if (marginHint) setMarginHint(null)
      return
    }
    const scroller = scrollRef.current!
    const box = scroller.getBoundingClientRect()
    const top = block.getBoundingClientRect().top - box.top + scroller.scrollTop
    const left = (bodyRef.current!.closest('.article') ?? bodyRef.current!).getBoundingClientRect().right - box.left + 12
    if (marginHint?.top !== top || marginHint.left !== left) setMarginHint({ top, left })
  }
  const onMarginUp = (e: React.PointerEvent) => {
    if (e.button !== 0 || window.getSelection()?.toString()) return
    const block = marginBlock(e)
    const body = bodyRef.current
    if (!block || !body) return
    const range = document.createRange()
    range.selectNodeContents(block)
    const anchor = anchorOf(body, range)
    if (!anchor) return
    setMarginHint(null)
    setBar(null)
    setSketching({ kind: 'new', anchor })
  }

  const onBodyClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement
    if (target.closest('a')) return
    if (window.getSelection()?.toString()) return
    // Tapping a sketch opens it to edit or delete
    const strip = target.closest<HTMLElement>('.feeder-sketch')
    if (strip?.dataset.sketch) {
      setPill(null)
      readAloud.showTapWord(null)
      setBar(null)
      setSketching({ kind: 'edit', id: strip.dataset.sketch })
      return
    }
    // Tapping a comment: with comments hidden, opens just that one; else opens it to edit
    const card = commentAt(target)
    if (card?.dataset.hl) {
      setPill(null)
      readAloud.showTapWord(null)
      if (!showComments && !card.classList.contains('open')) {
        toggleOneComment(card)
        return
      }
      clearPending()
      const box = card.getBoundingClientRect()
      setPopupAt(e.detail === 0 ? { x: box.left, y: box.bottom } : press.current.at)
      setBar({ kind: 'edit', id: card.dataset.hl })
      return
    }
    // Tapping a highlight opens it in the bar (recolor, comment, share, delete)
    const mark = target.closest<HTMLElement>('mark.hl')
    if (mark?.dataset.hl && !(playing && ra.status === 'playing')) {
      setPill(null)
      readAloud.showTapWord(null)
      clearPending()
      setPopupAt(press.current.at)
      setBar({ kind: 'edit', id: mark.dataset.hl })
      return
    }
    if (bar) {
      closeBar()
      return
    }
    const offset = readAloud.offsetAtPoint(e.clientX, e.clientY)
    if (offset < 0 || !readAloud.wordAt(offset)) {
      setPill(null)
      readAloud.showTapWord(null)
      return
    }
    if (playing && ra.status === 'playing') {
      // While reading (aloud or the silent speed reader), a tap jumps there
      readAloud.play(offset)
      return
    }
    const box = scrollRef.current!.getBoundingClientRect()
    const x = Math.min(Math.max(e.clientX - box.left, 160), box.width - 160)
    setPill({ x, y: e.clientY - box.top + scrollRef.current!.scrollTop, offset })
    readAloud.showTapWord(offset)
  }

  const readFromHere = () => {
    if (!pill) return
    readAloud.showTapWord(null)
    readAloud.play(pill.offset)
    setPill(null)
  }

  const ensureAttached = () => {
    if (readAloud.state.itemId !== item.id && bodyRef.current) readAloud.attach(bodyRef.current, item.id)
  }

  /** Speedometer (V): show the big word in the player, reading aloud if not already. */
  const showWord = () => {
    setPill(null)
    readAloud.showTapWord(null)
    void updateSettings({ readAloudShowWord: true })
    if (!playing) {
      ensureAttached()
      readAloud.play()
    }
  }

  /** "Speed read" on a tapped word: the silent speed reader from there, word shown. */
  const speedReadFromPill = () => {
    if (!pill) return
    ensureAttached()
    readAloud.showTapWord(null)
    void updateSettings({ readAloudShowWord: true })
    readAloud.speedReadFrom(pill.offset)
    setPill(null)
  }

  // V shows the word (or hides it again while reading), A toggles auto scroll, Delete deletes
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== 'v' && e.key !== 'a' && e.key !== 'w' && e.key !== 'Delete') || e.ctrlKey || e.metaKey || e.altKey) return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return
      if (document.querySelector('.modal-backdrop')) return
      e.preventDefault()
      if (e.key === 'Delete') void remove()
      else if (e.key === 'w') {
        if (item.link) setWebPage((v) => !v)
      } else if (e.key === 'v') {
        if (playing && ra.status === 'playing' && p.settings.readAloudShowWord) void updateSettings({ readAloudShowWord: false })
        else showWord()
      } else if (!playing) auto.toggle()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const toggleRead = () => db.items.update(item.id, { read: item.read ? 0 : 1, readTime: item.read ? null : Date.now(), readSynced: 0 })
  const toggleSave = () => db.items.update(item.id, { saved: item.saved ? 0 : 1, readSynced: 0 })
  /** Deletes the article for good on every device, then moves on to the next one. */
  const remove = async () => {
    const copy = item
    if (p.hasNext) p.onNext()
    else p.onBack()
    await hideItems([copy.id])
    syncNow().catch(() => undefined)
    p.toast('Article deleted', { label: 'Undo', run: () => void unhideItems([copy]).then(() => syncNow().catch(() => undefined)) })
  }

  const shareLink = async () => {
    const url = item.link ?? ''
    if (navigator.share) {
      try {
        await navigator.share({ title: item.title, url })
      } catch {
        // cancelled
      }
    } else {
      await navigator.clipboard.writeText(url)
      p.toast('Link copied')
    }
  }

  // Summarise with Claude (the same as videos): Claude Code on the Mac by default, or Claude cloud
  const claudeSummary = useVideoSummary(articleKey(item.id))
  const summariseWithClaude = async (c: SummaryClaude) => {
    let source = item.fullHtml || ''
    if (!source && online) source = await loadFullText(item).catch(() => '')
    void summariseArticle(item.id, item.title, item.link, htmlToText(source || item.contentHtml || item.snippet || ''), c)
  }

  const doSummary = async () => {
    setSummaryState('loading')
    try {
      await summarize(item, htmlToText(html))
    } catch (e) {
      p.toast(e instanceof Error ? e.message : String(e))
    } finally {
      setSummaryState('idle')
    }
  }

  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0]
    touch.current = { x: t.clientX, y: t.clientY, t: Date.now() }
  }
  const onTouchEnd = (e: React.TouchEvent) => {
    const start = touch.current
    touch.current = null
    if (!start) return
    const t = e.changedTouches[0]
    const dx = t.clientX - start.x
    const dy = t.clientY - start.y
    if (Math.abs(dx) > 80 && Math.abs(dx) > Math.abs(dy) * 2 && Date.now() - start.t < 600) {
      if (dx < 0 && p.hasNext) p.onNext()
      if (dx > 0 && p.hasPrev) p.onPrev()
    }
  }

  const videoId = articleVideoId(item)
  const isArticle = facts.kind === 'article'
  const showLocal = !!item.offlineVideo && useLocal
  const date = new Date(item.sortTime)

  return (
    <section className="reader-pane" aria-label="Article">
      <header className="pane-bar reader-bar">
        {p.fromPlaylist ? (
          <IconButton icon="back" label="Back to playlist (Esc)" onClick={p.onBack} />
        ) : (
          <span className="only-narrow">
            <IconButton icon="back" label="Back to list" onClick={p.onBack} />
          </span>
        )}
        <IconButton icon="prev" label="Previous article (K)" text="Prev" kbd="K" onClick={p.onPrev} disabled={!p.hasPrev} />
        <IconButton icon="next" label="Next article (J)" text="Next" kbd="J" onClick={p.onNext} disabled={!p.hasNext} />
        <span className="spacer" />
        {/* Material 3: the bar keeps the everyday actions (Listen, Highlights, Save, Share); the rest
            are in More. Every keyboard shortcut still works. Listen hides while the player is open. */}
        {playing || !isArticle ? null : (
          <IconButton icon="headphones" label="Listen: read aloud (R)" text="Listen" kbd="R" onClick={() => readAloud.play()} disabled={!readAloud.supported} className="bar-primary" />
        )}
        {isArticle ? (
          <IconButton
            icon="summarize"
            label={`Summarise with ${claudeName(p.settings.videoSummaryClaude)}`}
            text="Summarise"
            onClick={() => void summariseWithClaude(p.settings.videoSummaryClaude)}
            disabled={claudeSummary?.v.s === 'working'}
          />
        ) : null}
        <button
          type="button"
          className={`hl-chip${railOpen ? ' on' : ''}`}
          onClick={() => setRailOpen(!railOpen)}
          title={railOpen ? 'Hide highlights' : 'Show highlights in this article'}
          aria-pressed={railOpen}
        >
          <Icon name="highlight" size={18} /> <span><span className="narrow-label">Highlights </span>{highlights?.length ?? 0}</span>
        </button>
        {commentCount ? (
          <button
            type="button"
            className={`hl-chip${showComments ? ' on' : ''}`}
            onClick={() => updateSettings({ showComments: !showComments })}
            title={showComments ? 'Hide comments' : 'Show comments'}
            aria-pressed={showComments}
          >
            <Icon name="comment" size={18} /> <span><span className="narrow-label">Comments </span>{commentCount}</span>
          </button>
        ) : null}
        <IconButton icon={item.saved ? 'bookmarkFilled' : 'bookmark'} label={item.saved ? 'Saved (S)' : 'Save (S)'} active={!!item.saved} onClick={toggleSave} />
        <IconButton icon="share" label="Share" onClick={shareLink} />
        <MoreMenu
          entries={[
            { icon: item.read ? 'unread' : 'read', label: facts.readLabel, kbd: 'M', onClick: toggleRead },
            { icon: 'playlistAdd', label: 'Add to playlist', onClick: () => openAddToPlaylist([item.id], item.title, { x: Math.max(8, window.innerWidth - 340), y: 64 }) },
            'separator',
            { icon: 'article', label: 'Full text', checked: fullMode, onClick: () => setFullMode(!fullMode), hidden: !isArticle || webPage },
            { icon: 'public', label: 'Web page', kbd: 'W', checked: webPage, onClick: () => setWebPage(!webPage), hidden: !item.link },
            { icon: 'textSize', label: 'Text size', onClick: () => setTextSizeOpen(true) },
            { icon: 'open', label: 'Open original page', kbd: 'O', onClick: () => item.link && window.open(item.link, '_blank', 'noopener,noreferrer'), hidden: !item.link },
            'separator',
            {
              icon: 'summarize',
              label: summaryState === 'loading' ? 'Summarizing…' : 'Summarize with your API',
              onClick: doSummary,
              disabled: summaryState === 'loading',
              hidden: p.settings.summaryProvider === 'none',
            },
            { icon: 'speed', label: 'Speed read', kbd: 'V', onClick: showWord, disabled: !readAloud.supported, hidden: !isArticle || playing },
            { icon: 'formatBold', label: 'Bold word starts', kbd: 'B', checked: fastReading, onClick: () => updateSettings({ fastReading: !fastReading }), hidden: !isArticle },
            { icon: 'autoScroll', label: 'Auto scroll', kbd: 'A', checked: auto.active, onClick: auto.toggle, disabled: playing, hidden: !isArticle },
            'separator',
            { icon: 'delete', label: 'Delete', kbd: 'Del', onClick: () => void remove(), danger: true },
          ]}
        />
      </header>

      <div className={`reader-stage${railOpen ? ' with-rail' : ''}`}>
        <div className="read-progress" aria-hidden="true">
          <i ref={progressRef} />
        </div>
        {webPage && item.link ? <WebPageFrame url={item.link} title={item.title} /> : null}
        <div
          style={webPage && item.link ? { display: 'none' } : undefined}
          className={`reader-scroll${hasMargin ? ' has-margin' : ''}${margin === 'right' ? ' margin-right' : ''}${showComments ? '' : ' feeder-comments-off'}`}
          ref={scrollRef}
          data-scroll
          onScroll={updateProgress}
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
          onPointerMove={onMarginMove}
          onPointerLeave={() => setMarginHint(null)}
          onPointerUp={onMarginUp}
        >
          {marginHint ? (
            <span className="margin-pen-hint" style={{ top: marginHint.top, left: marginHint.left }} aria-hidden="true">
              <Icon name="draw" size={16} /> Sketch here
            </span>
          ) : null}
          <article className="article" style={{ fontSize: readerTextSize(p.settings) }}>
            <h1 className="article-title">
              {item.link ? (
                <a href={item.link} target="_blank" rel="noopener noreferrer">
                  {item.title || '(no title)'}
                </a>
              ) : (
                item.title || '(no title)'
              )}
            </h1>
            <div className="article-meta">
              <button type="button" className="meta-feed" title="Open this feed's page: stats and settings" onClick={() => p.onOpenFeed(item.feedUrl)}>
                {feedDisplayTitle(feed)}
              </button>
              {item.author ? <span>{item.author}</span> : null}
              <span>{date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</span>
              <TypeBadge kind={facts.kind} label={facts.kindLabel} />
              {facts.percentText ? <span className="row-percent">{facts.percentText}</span> : null}
              {facts.lengthText ? <span>{facts.lengthText}</span> : null}
            </div>
            {videoId ? (
              <div className="video-block">
                {showLocal ? (
                  <LocalVideo key={`${item.id}|${videoId}|local`} itemId={item.id} videoId={videoId} title={item.title || 'YouTube video'} subs={item.offlineSubs} />
                ) : online ? (
                  <YouTubeFrame key={`${item.id}|${videoId}`} itemId={item.id} videoId={videoId} title={item.title || 'YouTube video'} />
                ) : (
                  <div className="video-frame video-missing">You are offline and this video was not saved.</div>
                )}
                <div className="video-actions">
                  <a className="open-youtube" href={youtubeWatchUrl(videoId)} target="_blank" rel="noopener noreferrer">
                    <Icon name="open" size={18} /> Open on YouTube
                  </a>
                  {isMac() ? (
                    <a className="open-youtube" href={iinaUrl(youtubeWatchUrl(videoId))} title="Play in IINA (live streams too)">
                      <Icon name="play" size={18} /> Open in IINA
                    </a>
                  ) : null}
                  <VideoOfflineControls item={item} videoId={videoId} useLocal={useLocal} onUseLocal={setUseLocal} />
                </div>
              </div>
            ) : item.imageUrl && !html.includes(item.imageUrl) ? (
              <img className="lead-image" src={item.imageUrl} alt="" referrerPolicy="no-referrer" onError={(e) => ((e.target as HTMLImageElement).style.display = 'none')} />
            ) : null}
            {!videoId && hasEpisode(item) ? <PodcastEpisode
                key={item.id}
                item={item}
                feedTitle={feedDisplayTitle(feed)}
                searchFocus={p.searchFocus && p.searchFocus.atMs != null ? { query: p.searchFocus.query, atMs: p.searchFocus.atMs } : null}
              /> : null}
            {claudeSummary ? (
              <div className="article-claude-summary">
                <VideoSummaryCard summary={claudeSummary} claude={p.settings.videoSummaryClaude} onSummarise={(c) => void summariseWithClaude(c)} onSeek={() => undefined} />
              </div>
            ) : null}
            {item.summary ? (
              <aside className="summary">
                <div className="summary-head">
                  <Icon name="summarize" size={18} /> Summary
                  <button className="link-btn" onClick={() => db.items.update(item.id, { summary: null })}>
                    Hide
                  </button>
                </div>
                <div className="summary-text">{item.summary}</div>
              </aside>
            ) : null}
            {fullMode && fullState === 'loading' ? <p className="notice">Loading full text…</p> : null}
            {fullMode && fullState === 'error' ? (
              <p className="notice error">
                {fullError} Showing the feed's text instead.
                {item.link ? (
                  <>
                    {' '}
                    <a href={item.link} target="_blank" rel="noopener noreferrer">
                      Open the original page
                    </a>
                  </>
                ) : null}
              </p>
            ) : null}
            <div
              className="article-body"
              ref={bodyRef}
              onClick={onBodyClick}
              onKeyDown={(e) => {
                const card = (e.key === 'Enter' || e.key === ' ') && commentAt(e.target)
                if (!card) return
                e.preventDefault()
                e.stopPropagation()
                card.click()
              }}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          </article>
          {pill ? (
            <div className="read-pill-group" style={{ left: pill.x, top: pill.y + 18 }}>
              <button className="read-pill" onClick={readFromHere}>
                <Icon name="play" size={16} /> Read from here
              </button>
              <button className="read-pill secondary" onClick={speedReadFromPill}>
                <Icon name="speed" size={16} /> Speed read
              </button>
            </div>
          ) : null}
        </div>
        {playing && !ra.following ? (
          <button className="read-pill follow-pill" onClick={() => readAloud.goToSpokenText()}>
            <Icon name="autoScroll" size={16} /> Go to spoken text
          </button>
        ) : null}
        {auto.active ? (
          <div className="auto-scroll-bar" role="toolbar" aria-label="Auto scroll">
            <IconButton icon={auto.playing ? 'pause' : 'play'} label={auto.playing ? 'Pause auto scroll' : 'Resume auto scroll'} onClick={() => auto.setPlaying(!auto.playing)} />
            <IconButton icon="remove" label="Slower" onClick={() => auto.changeLevel(-1)} disabled={auto.level <= 1} />
            <span className="auto-scroll-speed">Speed {auto.level}</span>
            <IconButton icon="add" label="Faster" onClick={() => auto.changeLevel(1)} disabled={auto.level >= AUTO_SCROLL_SPEEDS.length} />
            <IconButton icon="close" label="Stop auto scroll (A)" onClick={auto.stop} />
          </div>
        ) : null}
        {railOpen ? (
          <HighlightsRail
            highlights={ordered}
            onClose={() => setRailOpen(false)}
            onJump={(h) => {
              if (!flash(h.id)) p.toast("This highlight isn't in the text shown. Try switching full text (F).")
              if (window.matchMedia('(max-width: 1100px)').matches) setRailOpen(false)
            }}
            onShare={(h) => setShare(subjectOf(h))}
            onEdit={(h) => {
              if (h.sketch) setSketching({ kind: 'edit', id: h.id })
              else {
                setPopupAt(besideHighlight(h.id))
                setBar({ kind: 'edit', id: h.id })
              }
              flash(h.id)
              if (window.matchMedia('(max-width: 1100px)').matches) setRailOpen(false)
            }}
            onDelete={removeHighlight}
            onShareMany={(hs) => setShare(combinedSubject(hs, { itemTitle: item.title, feedTitle: feedDisplayTitle(feed), itemLink: item.link, imageUrl: picture }))}
            toast={p.toast}
          />
        ) : null}
      </div>

      {popupAt && bar && (bar.kind === 'new' || editing) ? (
        <HighlightPopup
          key={'x' in popupAt ? `${popupAt.x},${popupAt.y}` : editing?.id}
          place={popupAt}
          existing={editing}
          onSave={saveFromBar}
          onShare={shareFromBar}
          onCopyText={copyFromBar}
          onDelete={() => editing && removeHighlight(editing)}
          onClose={closeBar}
          onSketch={
            bar.kind === 'new'
              ? () => {
                  setSketching(bar)
                  setBar(null)
                  window.getSelection()?.removeAllRanges()
                }
              : undefined
          }
        />
      ) : null}
      {textSizeOpen ? <TextSizePopover s={p.settings} onClose={() => setTextSizeOpen(false)} /> : null}
      {sketching && (sketching.kind === 'new' || sketchEditing) ? (
        <SketchEditor
          quote={sketching.kind === 'new' ? sketching.anchor.text : sketchEditing!.text}
          initial={sketchEditing?.sketch ?? null}
          initialColor={sketchEditing?.color ?? 'pink'}
          onClose={() => {
            setSketching(null)
            clearPending()
          }}
          onSave={async (sketch, color) => {
            if (sketching.kind === 'new') {
              await saveHighlight({ ...newHighlight(item, feed, sketching.anchor, color, '', picture), sketch })
              p.toast('Sketch saved')
            } else {
              await updateHighlight(sketching.id, { sketch, color })
            }
            setSketching(null)
            clearPending()
          }}
          onDelete={
            sketchEditing
              ? async () => {
                  if (!(await confirmDeleteHighlight(sketchEditing.text))) return
                  await deleteHighlight(sketchEditing.id)
                  setSketching(null)
                  p.toast('Sketch deleted')
                }
              : undefined
          }
        />
      ) : null}
      {share ? <ShareDialog subject={share} onClose={() => setShare(null)} toast={p.toast} /> : null}


      {playing ? (
        <Player
          state={ra}
          settings={p.settings}
          currentTitle={item.title}
          hasPrev={p.hasPrev}
          hasNext={p.hasNext}
          nextTitle={p.nextTitle}
          // Keeps reading in the article it moves to, like the media keys
          onPrev={() => (readAloud.onMediaPrevious ? readAloud.onMediaPrevious() : p.onPrev())}
          onNext={() => (readAloud.onMediaNext ? readAloud.onMediaNext() : p.onNext())}
        />
      ) : null}
    </section>
  )
}

/** Ranges of every searched word in the article's text (case and accents ignored), for the search marks. */
function searchRanges(root: HTMLElement, terms: string[]): Range[] {
  const ranges: Range[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode() as Text | null; node && ranges.length < 500; node = walker.nextNode() as Text | null) {
    const text = node.data
    if (!text.trim()) continue
    const folded = fold(text)
    if (folded.length !== text.length) continue
    for (const t of terms) {
      for (let at = folded.indexOf(t); at >= 0; at = folded.indexOf(t, at + t.length)) {
        const r = document.createRange()
        r.setStart(node, at)
        r.setEnd(node, at + t.length)
        ranges.push(r)
      }
    }
  }
  return ranges
}

/** Blocks a margin sketch can be tied to; containers are looked into. */
const SKETCH_BLOCK = /^(P|LI|BLOCKQUOTE|H[1-6]|PRE|FIGURE|DD|DT|TABLE)$/

/** The paragraph of the article level with `y` (a viewport y), or the nearest one above it. */
function paragraphAt(root: HTMLElement, y: number): HTMLElement | null {
  let best: HTMLElement | null = null
  const visit = (el: Element) => {
    for (const child of el.children) {
      if (!(child instanceof HTMLElement) || child.classList.contains('feeder-sketch')) continue
      const r = child.getBoundingClientRect()
      if (r.height === 0) continue
      if (r.top > y) return
      if (SKETCH_BLOCK.test(child.tagName)) {
        if (child.textContent?.trim()) best = child
      } else visit(child)
    }
  }
  visit(root)
  return best
}
