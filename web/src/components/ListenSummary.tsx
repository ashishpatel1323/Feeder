import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Audiobook } from '../lib/db'
import { averageText, barScale, leftText, loadCover, pageTiles, percentText, positionText, renderListenShare, shareFileName, weekdayLetter, type ListenStats } from '../lib/listenShare'
import { canvasToPng } from '../lib/shareImage'
import { minutesText } from '../lib/historyStats'
import { Icon, IconButton } from './Icon'

/** The current minute (ms since the epoch / 60 000), moving on once a minute: today's bar and the streak move while it plays. */
export function useMinute(): number {
  const [m, setM] = useState(() => Math.floor(Date.now() / 60_000))
  useEffect(() => {
    const t = setInterval(() => setM(Math.floor(Date.now() / 60_000)), 15_000)
    return () => clearInterval(t)
  }, [])
  return m
}

const DAY = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' })

/**
 * The top of a player (prototype A): the cover beside the title, who made it, "Chapter 3 of 39"
 * and the chapter's name. The audiobook player and the podcast Now playing panel both use it.
 */
export function PlayerHeader({ art, title, subtitle, chapterNo, chapterName }: { art: ReactNode; title: string; subtitle?: string; chapterNo?: string; chapterName?: string }) {
  return (
    <div className="ls-head">
      {art}
      <div className="ls-head-text">
        <h1 className="ab-title">{title}</h1>
        {subtitle ? <p className="ab-author">{subtitle}</p> : null}
        {chapterNo ? <p className="ls-chapter-no">{chapterNo}</p> : null}
        {chapterName ? <p className="ls-chapter-title">{chapterName}</p> : null}
      </div>
    </div>
  )
}

/** How far through it is, as a ring with the percentage inside. */
export function ProgressRing({ f, size = 64 }: { f: number; size?: number }) {
  const stroke = 6
  const r = (size - stroke) / 2
  const len = 2 * Math.PI * r
  return (
    <span className="ls-ring" style={{ width: size, height: size }} role="img" aria-label={`${percentText(f)} listened`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} className="ls-ring-track" strokeWidth={stroke} fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          className="ls-ring-fill"
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${len * f} ${len}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <span className="ls-ring-text">{percentText(f)}</span>
    </span>
  )
}

/** One card under the controls: ring with position and time left, three tiles, minutes a day over 14 days. */
export function ListenSummary({ stats }: { stats: ListenStats }) {
  return (
    <section className="ls-card" aria-label="Listening">
      <div className="ls-card-head">
        <ProgressRing f={stats.f} />
        <div>
          <p className="ls-pos">{positionText(stats)}</p>
          {leftText(stats) ? <p className="ls-left">{leftText(stats)}</p> : null}
        </div>
      </div>
      <div className="ls-tiles">
        {pageTiles(stats).map((t) => (
          <div key={t.label} className="ls-tile">
            <span className="ls-tile-value">
              {t.fire ? <span aria-hidden="true">🔥 </span> : null}
              {t.value}
            </span>
            <span className="ls-tile-label">{t.label}</span>
          </div>
        ))}
      </div>
      <ListenBars stats={stats} />
    </section>
  )
}

/**
 * Minutes a day over 14 days: each day's number above its bar, a dashed average line (days before
 * the book was started don't count), weekday letters under, and one very long day drawn cut.
 */
function ListenBars({ stats }: { stats: ListenStats }) {
  const n = stats.minutes.length
  const { cap, cut } = barScale(stats.minutes)
  const at = averageText(stats)
  const pct = (m: number) => Math.min(100, (m / cap) * 100)
  const counted = stats.first < n
  return (
    <div className="ls-minutes">
      <div className="ls-minutes-head">
        <span className="ls-avg">
          <b>{stats.avg} min</b> a day on average
        </span>
        <span className="ls-since">{at.since}</span>
      </div>
      <div className="ls-bars" role="img" aria-label={`${at.avg}, ${at.since}. Minutes a day over the last 14 days: ${stats.minutes.slice(stats.first).join(', ')}`}>
        {counted && stats.avg > 0 ? <span className="ls-avg-line" style={{ bottom: `${pct(stats.avg)}%` }} aria-hidden="true" /> : null}
        {stats.minutes.map((m, k) => {
          const pre = k < stats.first
          const h = pre || !m ? 0 : Math.max(8, pct(m))
          return (
            <span key={stats.days[k]} className="ls-bar" title={pre ? undefined : `${DAY.format(stats.days[k])}: ${minutesText(m)}`} aria-hidden="true">
              {pre ? null : (
                <span className="ls-bar-v" style={{ bottom: `calc(${h}% + 4px)` }}>
                  {m}
                </span>
              )}
              <span className={`ls-bar-fill${pre ? ' pre' : m ? '' : ' none'}${k === cut ? ' cut' : ''}`} style={{ height: h ? `${h}%` : undefined }} />
            </span>
          )
        })}
      </div>
      <div className="ls-bars-days" aria-hidden="true">
        {stats.days.map((d, k) => (
          <span key={d} className={k === n - 1 ? 'today' : undefined}>
            {weekdayLetter(d)}
          </span>
        ))}
      </div>
    </div>
  )
}

/** The 9:16 picture of the listening, with Share (phones), Copy and Save. */
/** [book]: an audiobook, or anything with a title, a maker and a picture (a podcast episode and its show). */
export function ListenShareDialog({ book, stats, onClose, toast }: { book: Pick<Audiobook, 'title' | 'author' | 'cover'>; stats: ListenStats; onClose: () => void; toast: (m: string) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const [cover, setCover] = useState<ImageBitmap | null | undefined>(book.cover ? undefined : null)
  const [busy, setBusy] = useState(false)
  const name = shareFileName(book.title)
  const caption = `Listening to ${book.title}${book.author ? ` by ${book.author}` : ''}: ${percentText(stats.f)} done`

  useEffect(() => {
    let live = true
    if (book.cover) void loadCover(book.cover).then((c) => live && setCover(c))
    return () => {
      live = false
    }
  }, [book.cover])

  useEffect(() => {
    if (cover === undefined || !canvasRef.current) return
    renderListenShare(canvasRef.current, { title: book.title, author: book.author }, stats, cover)
  }, [cover, stats, book.title, book.author])

  // Take keyboard focus into the dialog, give it back on close
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    dialogRef.current?.querySelector<HTMLElement>('button')?.focus()
    return () => before?.focus?.()
  }, [])

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])

  const run = async (f: () => Promise<void>) => {
    setBusy(true)
    try {
      await f()
    } finally {
      setBusy(false)
    }
  }
  const canShareFiles = typeof navigator.canShare === 'function' && navigator.canShare({ files: [new File([], 'x.png', { type: 'image/png' })] })
  const share = () =>
    run(async () => {
      const file = new File([await canvasToPng(canvasRef.current!)], name, { type: 'image/png' })
      try {
        await navigator.share({ files: [file], text: caption })
      } catch {
        // cancelled
      }
    })
  const copy = () =>
    run(async () => {
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': canvasToPng(canvasRef.current!) })])
        toast('Copied the picture')
      } catch {
        toast("This browser can't copy pictures. Use Save instead")
      }
    })
  const save = () =>
    run(async () => {
      const url = URL.createObjectURL(await canvasToPng(canvasRef.current!))
      const a = document.createElement('a')
      a.href = url
      a.download = name
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 2000)
    })

  return (
    <div className="modal-backdrop share-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={dialogRef}
        className="share-dialog ls-share"
        role="dialog"
        aria-modal="true"
        aria-label="Share listening"
        onKeyDown={(e) => {
          // Keep Tab inside the dialog
          if (e.key !== 'Tab') return
          const items = [...e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled)')]
          if (!items.length) return
          const i = items.indexOf(document.activeElement as HTMLElement)
          const next = e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : i === items.length - 1 ? 0 : i + 1
          e.preventDefault()
          items[next].focus()
        }}
      >
        <div className="share-head">
          <h2>Share listening</h2>
          <IconButton icon="close" label="Close" onClick={onClose} />
        </div>
        <div className="ls-share-body">
          <button type="button" className="ls-share-pic" onClick={canShareFiles ? share : save} disabled={busy || cover === undefined} aria-label={canShareFiles ? 'Share the picture' : 'Save the picture'}>
            <canvas ref={canvasRef} className="ls-share-canvas" width={1080} height={1920} aria-label={`Picture of ${book.title}, ${percentText(stats.f)} listened`} />
          </button>
          <p className="muted ls-share-hint">{canShareFiles ? 'Tap the picture to share it' : 'Sized 9:16 for WhatsApp status and Instagram stories'}</p>
          <div className="ls-share-targets">
            {canShareFiles ? (
              <button type="button" className="icon-btn labeled round" onClick={share} disabled={busy || cover === undefined}>
                <span className="icon-btn-circle"><Icon name="share" size={22} /></span>
                Share…
              </button>
            ) : null}
            <button type="button" className="icon-btn labeled round" onClick={save} disabled={busy || cover === undefined}>
              <span className="icon-btn-circle"><Icon name="download" size={22} /></span>
              Save image
            </button>
            <button type="button" className="icon-btn labeled round" onClick={copy} disabled={busy || cover === undefined}>
              <span className="icon-btn-circle"><Icon name="copy" size={22} /></span>
              Copy
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
