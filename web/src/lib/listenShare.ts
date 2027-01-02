/**
 * An audiobook's listening at a glance, for the top of its player page and for the 9:16 share
 * picture (WhatsApp status, Instagram story): how far through it is, minutes this week, the
 * streak, the chapter and the last 14 days, all worked out from the plays and pauses already in
 * history.ts. The Android app does the same in model/audiobooks/ListenShare.kt.
 */
import type { HistoryEvent } from './db'
import { chapterAt, graphOf } from './historyStats'
import { clock, lengthText } from './audiobooks/timeline'

export interface ListenStats {
  /** 0–1 through the book */
  f: number
  /** Position and length in the book, ms (length 0 when not known) */
  atMs: number
  lengthMs: number
  /** Minutes on each of the last 14 days, oldest first, with each day's start */
  days: number[]
  minutes: number[]
  week: number
  streak: number
  /** 1-based chapter now playing, and how many there are (0 when there are none) */
  chapter: number
  chapters: number
  /** Title of the chapter now playing ('' when not known) */
  chapterTitle: string
  rate: number
}

export function listenStats(
  events: HistoryEvent[],
  o: { f: number; atMs: number; lengthMs: number; chapters: { bookMs: number; lengthMs: number; title?: string }[]; chapter?: number; rate: number },
  now = Date.now(),
): ListenStats {
  const g = graphOf(events, now)
  const f = Math.max(0, Math.min(1, o.lengthMs ? o.atMs / o.lengthMs : o.f))
  const k = o.chapter ?? chapterAt(o.chapters, o.lengthMs, f)?.k ?? 0
  return {
    f,
    atMs: o.atMs,
    lengthMs: o.lengthMs,
    days: g.days,
    minutes: g.minutes,
    week: g.week,
    streak: g.streak,
    chapter: o.chapters.length ? k + 1 : 0,
    chapters: o.chapters.length,
    chapterTitle: chapterName(o.chapters[k]?.title ?? ''),
    rate: o.rate,
  }
}

/** A chapter's own name: "Chapter 3: The Invitation" → "The Invitation", "Chapter 3" → "" */
export const chapterName = (t: string) => t.replace(/^\s*(chapter|ch\.?)\s*\d+\s*[:.\-–—]?\s*/i, '').trim()

/** The chapter a saved place (file [i], [ms] into it) falls in, without needing the book's length. */
export function chapterAtTrack(chapters: { i: number; startMs: number }[], i: number, ms: number): number | undefined {
  if (!chapters.length) return undefined
  let k = 0
  chapters.forEach((c, j) => {
    if (c.i < i || (c.i === i && c.startMs <= ms)) k = j
  })
  return k
}

export const percentText = (f: number) => `${Math.floor(f * 100)}%`
export const streakText = (n: number) => (n === 1 ? '1 day' : `${n} days`)

const speedText = (rate: number) => `${String(Math.round(rate * 100) / 100)}×`

/** The page's three tiles (prototype A): this week, day streak, chapters. */
/** Short enough for a stat tile: "27 min", "2h", "1h 36m" */
export function tileMinutesText(m: number): string {
  if (m < 60) return `${m} min`
  return m % 60 === 0 ? `${m / 60}h` : `${Math.floor(m / 60)}h ${m % 60}m`
}

export function pageTiles(s: ListenStats): { label: string; value: string; fire?: boolean }[] {
  return [
    { label: 'this week', value: tileMinutesText(s.week) },
    { label: 'day streak', value: String(s.streak), fire: s.streak > 0 },
    s.chapters > 1 ? { label: 'chapters', value: `${s.chapter} / ${s.chapters}` } : { label: 'listened', value: percentText(s.f) },
  ]
}

/** The picture's three tiles (prototype B): this week, streak, speed. */
export function shareTiles(s: ListenStats): { label: string; value: string; fire?: boolean }[] {
  return [
    { label: 'this week', value: tileMinutesText(s.week) },
    { label: 'streak', value: streakText(s.streak), fire: s.streak > 0 },
    { label: 'speed', value: speedText(s.rate) },
  ]
}

/** "56:17 of 20:13:50" */
export function positionText(s: ListenStats): string {
  return s.lengthMs ? `${clock(s.atMs)} of ${clock(s.lengthMs)}` : `${percentText(s.f)} listened`
}

/** Time still to go at the current speed, in ms (0 when the length isn't known) */
export const leftMs = (s: ListenStats) => (s.lengthMs ? Math.max(0, s.lengthMs - s.atMs) / (s.rate || 1) : 0)

/** "15 h 26 min left at 1.25×" */
export function leftText(s: ListenStats): string {
  if (!s.lengthMs) return ''
  return `${lengthText(leftMs(s))} left${s.rate !== 1 ? ` at ${speedText(s.rate)}` : ''}`
}

/** "Chapter 3 of 39" ('' for a book without chapters) */
export const chapterText = (s: ListenStats) => (s.chapters > 1 ? `Chapter ${s.chapter} of ${s.chapters}` : '')

// ---------------------------------------------------------------------------------------------
// The share picture (design B): the cover big on a blurred copy of itself, title, progress bar,
// three stat tiles, the 14-day bars and "Feeder · 1 Jan 2027" at the foot.

export const SHARE_W = 1080
export const SHARE_H = 1920

const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'
const CYAN = '#6EE7F0'
const YELLOW = '#F5D547'
const DATE = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

/** A picture made from the book's cover (data:, blob: or a web address the app can fetch). */
export async function loadCover(url: string | null): Promise<ImageBitmap | null> {
  if (!url) return null
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    return await createImageBitmap(await res.blob())
  } catch {
    try {
      const { loadShareImage } = await import('./shareImage')
      return await loadShareImage(url)
    } catch {
      return null
    }
  }
}

function coverRect(ctx: CanvasRenderingContext2D, img: CanvasImageSource & { width: number; height: number }, x: number, y: number, w: number, h: number) {
  const scale = Math.max(w / img.width, h / img.height)
  const sw = w / scale
  const sh = h / scale
  ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h)
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number, max: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word
    if (ctx.measureText(next).width <= width || !line) line = next
    else {
      lines.push(line)
      line = word
    }
  }
  if (line) lines.push(line)
  if (lines.length > max) {
    const cut = lines.slice(0, max)
    let last = cut[max - 1]
    while (last && ctx.measureText(`${last}…`).width > width) last = last.replace(/\s*\S+$/, '')
    cut[max - 1] = `${last}…`
    return cut
  }
  return lines
}

/** A colour from the title, for books with no cover (same idea as the generated covers). */
function hueOf(title: string): number {
  let h = 0
  for (const c of title) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return h % 360
}

export function renderListenShare(
  canvas: HTMLCanvasElement,
  book: { title: string; author: string },
  s: ListenStats,
  cover: ImageBitmap | null,
  now = Date.now(),
) {
  const W = SHARE_W
  const H = SHARE_H
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  ctx.textBaseline = 'alphabetic'

  // Background: the cover shrunk a lot and stretched back (a blur that works everywhere), darkened
  if (cover) {
    // Shrink it, then stretch it back through a blur where the browser has one (the shrink alone
    // is a soft blur in every browser), bigger than the picture so the blur has no dark edge
    const small = document.createElement('canvas')
    small.width = 54
    small.height = 96
    coverRect(small.getContext('2d')!, cover, 0, 0, small.width, small.height)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    if ('filter' in ctx) ctx.filter = 'blur(48px)'
    ctx.drawImage(small, -120, -120, W + 240, H + 240)
    ctx.filter = 'none'
  } else {
    const h = hueOf(book.title)
    const g = ctx.createLinearGradient(0, 0, W, H)
    g.addColorStop(0, `hsl(${h} 45% 32%)`)
    g.addColorStop(1, `hsl(${(h + 40) % 360} 50% 14%)`)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, H)
  }
  const shade = ctx.createLinearGradient(0, 0, 0, H)
  shade.addColorStop(0, 'rgba(8,12,10,0.45)')
  shade.addColorStop(0.45, 'rgba(8,12,10,0.62)')
  shade.addColorStop(1, 'rgba(8,12,10,0.88)')
  ctx.fillStyle = shade
  ctx.fillRect(0, 0, W, H)

  const pad = 88
  const inner = W - pad * 2
  const white = (a: number) => `rgba(255,255,255,${a})`
  ctx.textAlign = 'center'

  // "Now listening"
  ctx.fillStyle = white(0.82)
  ctx.font = `500 32px ${SANS}`
  ctx.letterSpacing = '10px'
  ctx.fillText('NOW LISTENING', W / 2 + 5, 138)
  ctx.letterSpacing = '0px'

  // Big cover
  const size = 600
  const cx = (W - size) / 2
  const cy = 196
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,0.5)'
  ctx.shadowBlur = 60
  ctx.shadowOffsetY = 24
  roundRect(ctx, cx, cy, size, size, 40)
  ctx.fillStyle = '#1D231F'
  ctx.fill()
  ctx.restore()
  ctx.save()
  roundRect(ctx, cx, cy, size, size, 40)
  ctx.clip()
  if (cover) coverRect(ctx, cover, cx, cy, size, size)
  else {
    const h = hueOf(book.title)
    ctx.fillStyle = `hsl(${h} 40% 40%)`
    ctx.fillRect(cx, cy, size, size)
    ctx.fillStyle = white(0.92)
    ctx.font = `700 64px ${SANS}`
    wrap(ctx, book.title, size - 96, 4).forEach((l, i, all) => ctx.fillText(l, W / 2, cy + size / 2 - ((all.length - 1) * 76) / 2 + i * 76 + 22))
  }
  ctx.restore()

  // Title, author and the chapter pill
  let y = cy + size + 104
  ctx.fillStyle = '#fff'
  ctx.font = `700 56px ${SANS}`
  for (const line of wrap(ctx, book.title, inner, 2)) {
    ctx.fillText(line, W / 2, y, inner)
    y += 68
  }
  if (book.author) {
    ctx.font = `400 36px ${SANS}`
    ctx.fillStyle = white(0.78)
    ctx.fillText(wrap(ctx, book.author, inner, 1)[0], W / 2, y)
    y += 20
  } else y -= 40
  const chapter = [chapterText(s), s.chapterTitle].filter(Boolean).join(' · ')
  if (chapter) {
    ctx.font = `400 34px ${SANS}`
    const text = wrap(ctx, chapter, inner - 64, 1)[0]
    const pw = ctx.measureText(text).width + 56
    roundRect(ctx, (W - pw) / 2, y + 28, pw, 62, 31)
    ctx.fillStyle = white(0.16)
    ctx.fill()
    ctx.fillStyle = '#fff'
    ctx.fillText(text, W / 2, y + 71)
    y += 90
  }

  // Progress bar, then time in and time to go
  y += 60
  roundRect(ctx, pad, y, inner, 16, 8)
  ctx.fillStyle = white(0.22)
  ctx.fill()
  if (s.f > 0) {
    const bar = ctx.createLinearGradient(pad, 0, pad + inner * Math.max(s.f, 0.05), 0)
    bar.addColorStop(0, CYAN)
    bar.addColorStop(1, YELLOW)
    roundRect(ctx, pad, y, Math.max(16, inner * s.f), 16, 8)
    ctx.fillStyle = bar
    ctx.fill()
  }
  y += 62
  ctx.font = `400 32px ${SANS}`
  ctx.fillStyle = white(0.85)
  ctx.textAlign = 'left'
  ctx.fillText(s.lengthMs ? `${lengthText(s.atMs)} in · ${percentText(s.f)}` : percentText(s.f), pad, y)
  ctx.textAlign = 'right'
  if (s.lengthMs) ctx.fillText(`${lengthText(leftMs(s))} to go`, W - pad, y)

  // Three stat tiles
  y += 56
  const gap = 24
  const tw = (inner - gap * 2) / 3
  const th = 148
  shareTiles(s).forEach((t, k) => {
    const x = pad + k * (tw + gap)
    roundRect(ctx, x, y, tw, th, 28)
    ctx.fillStyle = white(0.12)
    ctx.fill()
    ctx.strokeStyle = white(0.2)
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.textAlign = 'center'
    ctx.fillStyle = '#fff'
    ctx.font = `700 52px ${SANS}`
    const value = t.fire ? `🔥 ${t.value}` : t.value
    ctx.fillText(value, x + tw / 2, y + 78, tw - 24)
    ctx.fillStyle = white(0.78)
    ctx.font = `400 30px ${SANS}`
    ctx.fillText(t.label, x + tw / 2, y + 122, tw - 24)
  })

  // 14-day bars down to the captions
  const captionY = H - 217
  const barsBottom = captionY - 52
  const barsTop = y + th + 64
  const barsH = Math.max(120, barsBottom - barsTop)
  const n = s.minutes.length
  const bgap = 16
  const bw = (inner - bgap * (n - 1)) / n
  const most = Math.max(1, ...s.minutes)
  s.minutes.forEach((m, k) => {
    const x = pad + k * (bw + bgap)
    if (m > 0) {
      const h = Math.max(16, (m / most) * barsH)
      const g = ctx.createLinearGradient(0, barsBottom - h, 0, barsBottom)
      g.addColorStop(0, YELLOW)
      g.addColorStop(1, CYAN)
      roundRect(ctx, x, barsBottom - h, bw, h, 6)
      ctx.fillStyle = g
    } else {
      roundRect(ctx, x, barsBottom - 12, bw, 12, 6)
      ctx.fillStyle = white(0.22)
    }
    ctx.fill()
  })
  ctx.font = `400 30px ${SANS}`
  ctx.fillStyle = white(0.72)
  ctx.textAlign = 'left'
  ctx.fillText('Minutes a day · last 14 days', pad, captionY)
  ctx.textAlign = 'right'
  ctx.fillText('Today', W - pad, captionY)

  // Footer: Feeder mark and today's date
  ctx.font = `400 34px ${SANS}`
  const foot = `Feeder · ${DATE.format(now)}`
  const fw = ctx.measureText(foot).width
  const left = (W - fw - 44 - 18) / 2
  roundRect(ctx, left, H - 156, 44, 44, 10)
  ctx.fillStyle = '#1F7A4D'
  ctx.fill()
  ctx.fillStyle = '#fff'
  ctx.textAlign = 'left'
  ctx.fillText(foot, left + 44 + 18, H - 122)
}

export const shareFileName = (title: string) =>
  `${
    title
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'audiobook'
  }-listening.png`
