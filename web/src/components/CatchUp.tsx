import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { flushSync } from 'react-dom'
import { proxiedUrl } from '../lib/api'
import {
  applyDecision,
  axisOf,
  beforeOf,
  cardTime,
  countsOf,
  decide,
  decisionOf,
  pendingOf,
  restore,
  sortCatchUp,
  startCatchUp,
  SWIPE_THRESHOLD,
  undoStep,
  velocityOf,
  withoutHero,
  type Before,
  type Decision,
} from '../lib/catchup'
import { feedDisplayTitle, type Feed, type Item } from '../lib/db'
import { loadFullText, queueOgImage, sanitize } from '../lib/extras'
import { applyFastReading } from '../lib/fastReading'
import { itemFacts, type ItemFacts } from '../lib/itemview'
import { preferSavedImages, useOnline } from '../lib/offline'
import type { PlaylistContext } from '../lib/playlists'
import { playQueue } from '../lib/playqueue'
import { readAloud, type ReadAloudState } from '../lib/readaloud'
import { readerTextSize, type Settings } from '../lib/settings'
import { useScreenWakeLock } from '../lib/wakeLock'
import { articleVideoId } from '../lib/youtube'
import { Icon } from './Icon'
import { usePlaylistContext } from './ItemRow'
import { PodcastEpisode } from './Podcast'
import { FeedIcon } from './Sidebar'
import { YouTubeFrame } from './YouTubeFrame'

/**
 * Catch up: the unread articles of a list as a stack of cards, after the Catch up view in Microsoft
 * Teams. A card holds the whole article and scrolls; swiping it right saves it, left marks it read,
 * and the two buttons below (or the arrow keys) do the same. Nothing else marks a card read.
 */

interface Props {
  /** Article ids of the list it was opened from; the read ones are left out. */
  queue: string[]
  items: Item[]
  feeds: Map<string, Feed>
  settings: Settings
  /** Where "Back to …" on the last screen leads. */
  backTo: string
  onExit: () => void
  onOpenSaved: () => void
}

const HINT_KEY = 'feeder.catchUpHintSeen'
const HINT_PX = 72
/** Circumference of the ring around the icon of a swipe (r = 30). */
const RING = 188.5

const noMotion = () => document.documentElement.getAttribute('data-theme') === 'paper'

function hintSeen(): boolean {
  try {
    return localStorage.getItem(HINT_KEY) === '1'
  } catch {
    return false
  }
}
function rememberHint() {
  try {
    localStorage.setItem(HINT_KEY, '1')
  } catch {
    // private mode: the hint just shows again
  }
}

/** Written straight to the stack's style while dragging, so the articles don't render again. */
function showDrag(stack: HTMLElement | null, dx: number, dragging: boolean) {
  if (!stack) return
  const p = Math.min(1, Math.abs(dx) / SWIPE_THRESHOLD)
  const over = Math.min(0.96, p * 1.1)
  stack.classList.toggle('dragging', dragging)
  const set = (k: string, v: string | number) => stack.style.setProperty(k, String(v))
  set('--cu-dx', `${dx}px`)
  set('--cu-rot', `${dx / 22}deg`)
  set('--cu-p', p)
  set('--cu-save', dx > 0 ? over : 0)
  set('--cu-read', dx < 0 ? over : 0)
  set('--cu-ring', RING * (1 - p))
}

/** A drag that starts here belongs to the control, or to a code block or table that scrolls sideways. */
function ownsDrag(target: Element, card: Element): boolean {
  if (target.closest('button, input, select, textarea, [role="slider"], audio, video, iframe')) return true
  for (let el: Element | null = target; el && el !== card; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true
  }
  return false
}

export function CatchUp(p: Props) {
  useScreenWakeLock()
  const byId = useMemo(() => new Map(p.items.map((i) => [i.id, i])), [p.items])
  // The cards are the ones unread when it opened: reading them here must not shorten the stack
  const [state, setState] = useState(() => startCatchUp(p.queue.map((id) => byId.get(id)).filter((i): i is Item => !!i && !i.read)))
  const before = useRef<Before[][]>([])
  const pending = useMemo(() => pendingOf(state).filter((id) => byId.has(id)), [state, byId])
  const total = state.order.filter((id) => byId.has(id)).length
  const left = pending.length
  const top = left ? byId.get(pending[0])! : null
  const done = left === 0
  const counts = countsOf(state)
  const ctx = usePlaylistContext(p.feeds, p.settings.readAloudRate)

  const stackRef = useRef<HTMLDivElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const [sheet, setSheet] = useState(false)

  // Toast: short, above the buttons
  const [toast, setToast] = useState({ text: '', on: false })
  const toastTimer = useRef<number | undefined>(undefined)
  const say = useCallback((text: string, ms = 1600) => {
    clearTimeout(toastTimer.current)
    setToast({ text, on: true })
    toastTimer.current = window.setTimeout(() => setToast((t) => ({ ...t, on: false })), ms)
  }, [])
  useEffect(() => () => clearTimeout(toastTimer.current), [])

  // Read aloud: only when asked for, and it stops with its card
  const [ra, setRa] = useState<ReadAloudState>(readAloud.state)
  useEffect(() => readAloud.subscribe(setRa), [])
  const listening = useRef<string | null>(null)
  const stopListening = useCallback(() => {
    if (listening.current && readAloud.state.itemId === listening.current) readAloud.stop()
    listening.current = null
  }, [])
  useEffect(() => {
    readAloud.onFinished = null
    readAloud.onMediaNext = null
    readAloud.onMediaPrevious = null
    return stopListening
  }, [stopListening])
  const toggleListen = useCallback(() => {
    const body = stackRef.current?.querySelector<HTMLElement>('.cu-card.p0 .cu-text')
    if (!top || !body) return
    if (readAloud.state.itemId === top.id && readAloud.state.status === 'playing') {
      stopListening()
      return say('Stopped')
    }
    playQueue.stop()
    listening.current = top.id
    readAloud.title = top.title
    readAloud.artist = feedDisplayTitle(p.feeds.get(top.feedUrl))
    readAloud.attach(body, top.id)
    readAloud.play(0)
    say('Reading aloud')
  }, [top, p.feeds, say, stopListening])
  const isListening = !!top && ra.status === 'playing' && ra.itemId === top.id

  const touched = useRef(false)
  const act = useCallback(
    (decision: Decision) => {
      if (!top) return
      touched.current = true
      stopListening()
      // An episode playing on the card stops with it
      if (playQueue.currentId === top.id) playQueue.stop()
      before.current.push([beforeOf(top)])
      void applyDecision([top.id], decision)
      flushSync(() => setState((s) => decide(s, [top.id], decision)))
      showDrag(stackRef.current, 0, false)
      say(decision === 'save' ? 'Saved · removed from Unread' : 'Marked as read')
    },
    [top, say, stopListening],
  )

  const markRest = useCallback(() => {
    if (!pending.length) return
    touched.current = true
    stopListening()
    if (playQueue.currentId && pending.includes(playQueue.currentId)) playQueue.stop()
    before.current.push(pending.map((id) => beforeOf(byId.get(id)!)))
    void applyDecision(pending, 'read')
    setState((s) => decide(s, pending, 'read'))
    setSheet(false)
    say(`${pending.length} marked as read · Undo brings ${pending.length === 1 ? 'it' : 'them'} back`, 2600)
  }, [pending, byId, say, stopListening])

  const undo = useCallback(() => {
    const was = before.current.pop()
    if (!was) return
    touched.current = true
    stopListening()
    void restore(was)
    setState((s) => undoStep(s).state)
    showDrag(stackRef.current, 0, false)
    say('Undone')
  }, [say, stopListening])

  const toggleSort = useCallback(() => {
    const oldestFirst = !state.oldestFirst
    stopListening()
    setState((s) => sortCatchUp(s, s.order.map((id) => byId.get(id)).filter((i): i is Item => !!i), oldestFirst))
    say(oldestFirst ? 'Oldest first' : 'Newest first')
  }, [state.oldestFirst, byId, say, stopListening])

  const back = useCallback(() => {
    if (left) setSheet(true)
    else p.onExit()
  }, [left, p])

  // First time only: the top card leans right, then left, to show it can be swiped
  useEffect(() => {
    if (hintSeen() || noMotion()) return
    const move = (dx: number) => () => {
      if (!touched.current) showDrag(stackRef.current, dx, false)
    }
    const timers = [
      window.setTimeout(() => say('Scroll to read · swipe to decide', 3000), 500),
      window.setTimeout(() => {
        rememberHint()
        move(HINT_PX)()
      }, 900),
      window.setTimeout(move(-HINT_PX), 1500),
      window.setTimeout(move(0), 2100),
    ]
    return () => timers.forEach(clearTimeout)
  }, [say])

  // Dragging the top card. The browser keeps vertical scrolling (touch-action: pan-y)
  const drag = useRef<{ id: number; x: number; y: number; axis: 'x' | 'y' | null; samples: { x: number; t: number }[] } | null>(null)
  const swiped = useRef(false)
  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    swiped.current = false
    if (done || sheet || drag.current || (e.pointerType === 'mouse' && e.button !== 0)) return
    const card = (e.target as Element).closest('.cu-card.p0')
    if (!card || ownsDrag(e.target as Element, card)) return
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, axis: null, samples: [{ x: e.clientX, t: e.timeStamp }] }
  }
  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = drag.current
    if (!g || g.id !== e.pointerId) return
    const dx = e.clientX - g.x
    if (!g.axis) {
      g.axis = axisOf(dx, e.clientY - g.y)
      if (g.axis !== 'x') return
      touched.current = true
      swiped.current = true
      e.currentTarget.setPointerCapture(e.pointerId)
    }
    if (g.axis !== 'x') return
    g.samples.push({ x: e.clientX, t: e.timeStamp })
    if (g.samples.length > 20) g.samples.shift()
    showDrag(stackRef.current, dx, true)
  }
  const endDrag = (e: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const g = drag.current
    if (!g || g.id !== e.pointerId) return
    drag.current = null
    if (g.axis !== 'x') return
    const decision = cancelled ? null : decisionOf(e.clientX - g.x, velocityOf(g.samples, e.timeStamp))
    if (decision) act(decision)
    else showDrag(stackRef.current, 0, false)
  }

  // Keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)) return
      const undoKey = e.key.toLowerCase() === 'z' && !e.altKey && !e.shiftKey
      if ((e.ctrlKey || e.metaKey || e.altKey) && !undoKey) return
      if (e.key === 'Escape') {
        if (sheet) setSheet(false)
        else back()
      } else if (sheet) {
        return
      } else if (undoKey) undo()
      else if (e.key === 'ArrowRight' || e.key === 's') act('save')
      else if (e.key === 'ArrowLeft' || e.key === 'm') act('read')
      else if (e.key === 'r') toggleListen()
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [act, undo, back, sheet, toggleListen])

  // Keyboard scrolling works on the top card without clicking it first
  useEffect(() => {
    if (!sheet) stackRef.current?.querySelector<HTMLElement>('.cu-card.p0 .cu-scroll')?.focus({ preventScroll: true, focusVisible: false } as FocusOptions)
  }, [top?.id, sheet])

  // The cards on screen: the top three, one more waiting unseen, and the ones that just left (so
  // they can fly off, and fly back on Undo). Drawn in a fixed order: moving a card in the page
  // would cut its animation short; z-index does the stacking.
  const place = useRef(new Map(state.order.map((id, i) => [id, i]))).current
  const shown = new Map<string, number>(pending.slice(0, 4).map((id, i) => [id, i]))
  const leaving = state.steps.slice(-2).flatMap((s) => s.slice(0, 3)).filter((id) => state.decided[id] && byId.has(id))
  const drawn = [...new Set([...shown.keys(), ...leaving])].sort((a, b) => place.get(a)! - place.get(b)!)

  const n = `${left} ${left === 1 ? 'article is' : 'articles are'}`
  return (
    <div className="catchup" role="dialog" aria-modal="true" aria-label="Catch up" ref={rootRef}>
      <header className="cu-top" inert={sheet}>
        <button type="button" className="cu-icon" onClick={back} title="Back (Esc)" aria-label="Back">
          <Icon name="back" size={24} />
        </button>
        <div className="cu-heading">
          <h1 aria-live="polite">{done ? 'Done' : `${left} left`}</h1>
          <span>Catch up · {state.oldestFirst ? 'oldest first' : 'newest first'}</span>
        </div>
        <button type="button" className="cu-icon" onClick={undo} disabled={!state.steps.length} title="Undo (Z)" aria-label="Undo">
          <Icon name="undo" size={24} />
        </button>
        <button
          type="button"
          className="cu-icon"
          onClick={toggleSort}
          title={state.oldestFirst ? 'Show newest first' : 'Show oldest first'}
          aria-label={state.oldestFirst ? 'Show newest first' : 'Show oldest first'}
        >
          <Icon name="swapVert" size={24} />
        </button>
      </header>
      <div className="cu-progress" role="progressbar" aria-label="Caught up" aria-valuemin={0} aria-valuemax={total} aria-valuenow={total - left}>
        <i style={{ width: `${total ? ((total - left) / total) * 100 : 100}%` }} />
      </div>

      <div
        className="cu-stack"
        ref={stackRef}
        inert={sheet}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={(e) => endDrag(e, false)}
        onPointerCancel={(e) => endDrag(e, true)}
        onDragStart={(e) => e.preventDefault()}
        onClickCapture={(e) => {
          // Letting go of a swipe over a link must not open it
          if (swiped.current) {
            e.preventDefault()
            e.stopPropagation()
            swiped.current = false
          }
        }}
      >
        {drawn.map((id) => {
          const gone = state.decided[id]
          const pos = shown.get(id) ?? 0
          const item = byId.get(id)!
          const active = !gone && pos === 0
          return (
            <div key={id} className={`cu-card ${gone ? `gone ${gone}` : `p${pos}`}`} inert={!active} aria-hidden={!active}>
              <Card
                item={item}
                feed={p.feeds.get(item.feedUrl)}
                settings={p.settings}
                ctx={ctx}
                active={active}
                load={!gone && pos <= 2}
                listening={active && isListening}
                onListen={toggleListen}
              />
            </div>
          )
        })}
        <div className={`cu-done${done ? ' on' : ''}`} inert={!done} aria-hidden={!done}>
          <svg width="88" height="88" viewBox="0 0 88 88" aria-hidden="true">
            <circle cx="44" cy="44" r="40" className="cu-done-disc" />
            <path d="M28 45l11 11 21-23" className="cu-done-tick" />
          </svg>
          <h2>All caught up</h2>
          <p>
            {counts.saved} saved · {counts.read} marked read
          </p>
          {counts.saved ? (
            <button type="button" className="mf-btn primary" onClick={p.onOpenSaved}>
              <Icon name="bookmarkFilled" size={20} /> Open Saved ({counts.saved})
            </button>
          ) : null}
          <button type="button" className="mf-btn" onClick={p.onExit}>
            Back to {p.backTo}
          </button>
        </div>
      </div>

      <div className={`cu-toast${toast.on ? ' on' : ''}`} role="status">
        {toast.on ? toast.text : toast.text && <span aria-hidden="true">{toast.text}</span>}
      </div>

      <div className={`cu-bar${done ? ' off' : ''}`} inert={done || sheet}>
        <button type="button" id="cu-mark" className="mf-btn" onClick={() => act('read')} title="Mark as read (← or M)" aria-keyshortcuts="ArrowLeft M">
          <Icon name="check" size={20} /> Mark as read
        </button>
        <button type="button" id="cu-save" className="mf-btn primary" onClick={() => act('save')} title="Save (→ or S)" aria-keyshortcuts="ArrowRight S">
          <Icon name="bookmarkFilled" size={20} /> Save
        </button>
      </div>

      <div className={`cu-scrim${sheet ? ' on' : ''}`} onClick={() => setSheet(false)} aria-hidden="true" />
      <Sheet open={sheet} text={`${n} still unread. You won't come back to them, so mark them read now? You can undo.`} count={left} onMark={markRest} onLeave={p.onExit} />
    </div>
  )
}

function Sheet({ open, text, count, onMark, onLeave }: { open: boolean; text: string; count: number; onMark: () => void; onLeave: () => void }) {
  const primary = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (open) primary.current?.focus({ preventScroll: true })
  }, [open])
  return (
    <div className={`cu-sheet${open ? ' on' : ''}`} role="dialog" aria-modal={open} aria-labelledby="cu-sheet-title" aria-describedby="cu-sheet-text" inert={!open}>
      <i className="cu-grip" aria-hidden="true" />
      <h2 id="cu-sheet-title">Leave catch up?</h2>
      <p id="cu-sheet-text">{text}</p>
      <button type="button" className="mf-btn primary" ref={primary} onClick={onMark}>
        Mark {count} as read
      </button>
      <button type="button" className="mf-btn ghost" onClick={onLeave}>
        Leave them unread
      </button>
    </div>
  )
}

interface CardProps {
  item: Item
  feed: Feed | undefined
  settings: Settings
  ctx: PlaylistContext
  active: boolean
  /** Near the top: fetch what it still misses (full text, a picture). */
  load: boolean
  listening: boolean
  onListen: () => void
}

const Card = memo(function Card({ item, feed, settings, ctx, active, load, listening, onListen }: CardProps) {
  const facts: ItemFacts = itemFacts(item, ctx)
  const online = useOnline()
  const isArticle = facts.kind === 'article'
  const full = isArticle && !!feed?.fullTextByDefault
  const [loading, setLoading] = useState(false)

  // The same text the reader would show: the article's own page for feeds set to full text
  const missing = full && !item.fullHtml
  useEffect(() => {
    if (!load || !missing || !online) return
    let off = false
    setLoading(true)
    loadFullText(item)
      .catch(() => undefined) // the feed's text stays
      .finally(() => !off && setLoading(false))
    return () => {
      off = true
    }
  }, [load, missing, online, item.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (load && online) queueOgImage(item)
  }, [load, online, item.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const [broken, setBroken] = useState(false)
  const videoId = facts.kind === 'youtube' ? articleVideoId(item) : null
  const hero = videoId || broken ? null : item.imageUrl
  const html = useMemo(() => {
    const clean = sanitize((full && item.fullHtml) || item.contentHtml || `<p>${item.snippet}</p>`, item.link ?? feed?.url ?? null)
    const text = withoutHero(item.offlineAt ? preferSavedImages(clean) : clean, hero)
    return settings.fastReading ? applyFastReading(text) : text
  }, [full, item.fullHtml, item.contentHtml, item.snippet, item.link, item.offlineAt, feed?.url, hero, settings.fastReading])

  // The text changed under read aloud (the full text arrived): keep its place in the new text
  const textRef = useRef<HTMLDivElement>(null)
  const heard = useRef(html)
  useLayoutEffect(() => {
    if (heard.current !== html && textRef.current && readAloud.state.itemId === item.id) readAloud.attach(textRef.current, item.id)
    heard.current = html
  }, [html, item.id])
  // React compares this by identity: a new object would write the same HTML again on every render
  const inner = useMemo(() => ({ __html: html }), [html])

  const name = feedDisplayTitle(feed)
  return (
    <article className="cu-face" aria-label={item.title || 'Untitled'} aria-describedby={active ? 'cu-mark cu-save' : undefined}>
      <div className="cu-inner">
        <header className="cu-head">
          <span className="cu-feed-icon">{feed ? <FeedIcon feed={feed} /> : null}</span>
          <div className="cu-from">
            <b>{name}</b>
            <span>{[cardTime(item.sortTime), facts.percentText, facts.lengthText].filter(Boolean).join(' · ')}</span>
          </div>
          {listening ? (
            <span className="cu-eq" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          ) : null}
          {isArticle && readAloud.supported ? (
            <button type="button" className={`cu-icon${listening ? ' on' : ''}`} onClick={onListen} aria-pressed={listening} aria-label={listening ? 'Stop reading aloud' : 'Read aloud'} title={listening ? 'Stop reading aloud (R)' : 'Read aloud (R)'}>
              <Icon name="headphones" size={24} />
            </button>
          ) : null}
        </header>
        <div className="cu-scroll" data-scroll tabIndex={active ? 0 : -1} role="region" aria-label="Article text">
          {hero ? <img className="cu-hero" src={hero.startsWith('http://') ? proxiedUrl(hero) : hero} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} /> : null}
          <div className="cu-article" style={{ fontSize: readerTextSize(settings) } as CSSProperties}>
            {/* Players only on the top card, so nothing loads or plays behind it */}
            {videoId && active ? (
              <div className="cu-media">
                <YouTubeFrame key={`${item.id}|${videoId}`} itemId={item.id} videoId={videoId} title={item.title || 'YouTube video'} />
              </div>
            ) : null}
            <h2 className="cu-title">{item.title || 'Untitled'}</h2>
            {facts.kind === 'podcast' && active ? (
              <div className="cu-media">
                <PodcastEpisode key={item.id} item={item} feedTitle={name} compact />
              </div>
            ) : null}
            {loading ? <p className="cu-loading">Loading full text…</p> : null}
            <div className="cu-text article-body" ref={textRef} dangerouslySetInnerHTML={inner} />
          </div>
          {/* Not while the rest of the text is still on its way */}
          {loading ? null : (
            <div className="cu-end">
              <b>End of {facts.kind === 'article' ? 'article' : facts.kind === 'podcast' ? 'episode notes' : 'description'}</b>
              <span>Swipe right to save it, left to mark it read</span>
            </div>
          )}
        </div>
      </div>
      <Overlay kind="save" label="Save" />
      <Overlay kind="read" label="Mark as read" />
    </article>
  )
})

/** What letting go would do: fades in over the card, and the ring fills up to the threshold. */
function Overlay({ kind, label }: { kind: Decision; label: string }) {
  return (
    <div className={`cu-over ${kind}`} aria-hidden="true">
      <svg width="72" height="72" viewBox="0 0 72 72">
        <circle cx="36" cy="36" r="30" className="cu-ring-track" />
        <circle cx="36" cy="36" r="30" className="cu-ring" strokeDasharray={RING} transform="rotate(-90 36 36)" />
        {kind === 'save' ? <path d="M28 24h16a2 2 0 0 1 2 2v23l-10-6-10 6V26a2 2 0 0 1 2-2z" className="cu-mark-fill" /> : <path d="M24 37l8 8 16-17" className="cu-mark-line" />}
      </svg>
      <span>{label}</span>
    </div>
  )
}
