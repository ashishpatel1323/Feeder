/**
 * An audiobook's listening at a glance, for the top of its player page and for the 9:16 share
 * picture (WhatsApp status, Instagram story): how far through it is, minutes this week, the
 * streak, the chapter and the last 14 days, all worked out from the plays and pauses already in
 * history.ts. The Android app does the same in model/audiobooks/ListenShare.kt.
 */
import type { HistoryEvent } from './db'
import { chapterAt, graphOf, minutesText } from './historyStats'
import { clock } from './audiobooks/timeline'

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
  rate: number
}

export function listenStats(
  events: HistoryEvent[],
  o: { f: number; atMs: number; lengthMs: number; chapters: { bookMs: number; lengthMs: number }[]; chapter?: number; rate: number },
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
    rate: o.rate,
  }
}

export const percentText = (f: number) => `${Math.floor(f * 100)}%`
export const streakText = (n: number) => (n === 1 ? '1 day' : `${n} days`)

/** The three numbers under the title, same words on the page and the picture. */
export function statTiles(s: ListenStats): { label: string; value: string }[] {
  const out = [
    { label: 'This week', value: minutesText(s.week) },
    { label: 'Streak', value: streakText(s.streak) },
  ]
  if (s.chapters > 1) out.push({ label: 'Chapter', value: `${s.chapter} of ${s.chapters}` })
  else out.push({ label: 'Listened', value: percentText(s.f) })
  return out
}

/** "56:17 of 20:13:50 · 1.25×" */
export function positionText(s: ListenStats): string {
  if (!s.lengthMs) return percentText(s.f)
  const speed = s.rate !== 1 ? ` · ${String(Math.round(s.rate * 100) / 100)}×` : ''
  return `${clock(s.atMs)} of ${clock(s.lengthMs)}${speed}`
}

// ---------------------------------------------------------------------------------------------
// The share picture (design B): the cover big on a blurred copy of itself, title, progress bar,
// three stat tiles, the 14-day bars and "Feeder · 1 Jan 2027" at the foot.

export const SHARE_W = 1080
export const SHARE_H = 1920

const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'
const GREEN = '#5BD08F'
const WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: 'narrow' })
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

  const pad = 96
  const inner = W - pad * 2

  // Big cover
  const size = 600
  const cx = (W - size) / 2
  const cy = 180
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,0.5)'
  ctx.shadowBlur = 60
  ctx.shadowOffsetY = 24
  roundRect(ctx, cx, cy, size, size, 36)
  ctx.fillStyle = '#1D231F'
  ctx.fill()
  ctx.restore()
  ctx.save()
  roundRect(ctx, cx, cy, size, size, 36)
  ctx.clip()
  if (cover) coverRect(ctx, cover, cx, cy, size, size)
  else {
    const h = hueOf(book.title)
    ctx.fillStyle = `hsl(${h} 40% 40%)`
    ctx.fillRect(cx, cy, size, size)
    ctx.fillStyle = 'rgba(255,255,255,0.92)'
    ctx.font = `700 64px ${SANS}`
    ctx.textAlign = 'center'
    wrap(ctx, book.title, size - 96, 4).forEach((l, i, all) => ctx.fillText(l, W / 2, cy + size / 2 - ((all.length - 1) * 76) / 2 + i * 76 + 22))
  }
  ctx.restore()

  // Title and author
  let y = cy + size + 110
  ctx.textAlign = 'center'
  ctx.fillStyle = '#fff'
  ctx.font = `700 60px ${SANS}`
  for (const line of wrap(ctx, book.title, inner, 2)) {
    ctx.fillText(line, W / 2, y, inner)
    y += 72
  }
  if (book.author) {
    ctx.font = `400 38px ${SANS}`
    ctx.fillStyle = 'rgba(255,255,255,0.78)'
    ctx.fillText(book.author, W / 2, y - 14, inner)
    y += 44
  }

  // Progress bar with the position under it
  y += 24
  roundRect(ctx, pad, y, inner, 14, 7)
  ctx.fillStyle = 'rgba(255,255,255,0.22)'
  ctx.fill()
  if (s.f > 0) {
    roundRect(ctx, pad, y, Math.max(14, inner * s.f), 14, 7)
    ctx.fillStyle = GREEN
    ctx.fill()
  }
  y += 62
  ctx.font = `600 34px ${SANS}`
  ctx.fillStyle = '#fff'
  ctx.textAlign = 'left'
  ctx.fillText(percentText(s.f), pad, y)
  ctx.textAlign = 'right'
  ctx.fillStyle = 'rgba(255,255,255,0.78)'
  ctx.font = `400 34px ${SANS}`
  ctx.fillText(positionText(s), W - pad, y)

  // Three stat tiles
  y += 50
  const gap = 24
  const tw = (inner - gap * 2) / 3
  const th = 170
  statTiles(s).forEach((t, k) => {
    const x = pad + k * (tw + gap)
    roundRect(ctx, x, y, tw, th, 28)
    ctx.fillStyle = 'rgba(255,255,255,0.12)'
    ctx.fill()
    ctx.textAlign = 'center'
    ctx.fillStyle = '#fff'
    ctx.font = `700 50px ${SANS}`
    ctx.fillText(t.value, x + tw / 2, y + 86, tw - 24)
    ctx.fillStyle = 'rgba(255,255,255,0.72)'
    ctx.font = `400 30px ${SANS}`
    ctx.fillText(t.label, x + tw / 2, y + 134, tw - 24)
  })

  // 14-day bars
  y += th + 70
  ctx.textAlign = 'left'
  ctx.fillStyle = 'rgba(255,255,255,0.78)'
  ctx.font = `600 30px ${SANS}`
  ctx.fillText('Last 14 days', pad, y)
  const barsTop = y + 30
  const barsH = 170
  const n = s.minutes.length
  const bgap = 14
  const bw = (inner - bgap * (n - 1)) / n
  const most = Math.max(1, ...s.minutes)
  s.minutes.forEach((m, k) => {
    const x = pad + k * (bw + bgap)
    const h = m > 0 ? Math.max(10, (m / most) * barsH) : 6
    roundRect(ctx, x, barsTop + barsH - h, bw, h, Math.min(8, bw / 2))
    ctx.fillStyle = m > 0 ? (k === n - 1 ? GREEN : 'rgba(91,208,143,0.62)') : 'rgba(255,255,255,0.18)'
    ctx.fill()
    ctx.textAlign = 'center'
    ctx.fillStyle = k === n - 1 ? '#fff' : 'rgba(255,255,255,0.6)'
    ctx.font = `${k === n - 1 ? 700 : 400} 24px ${SANS}`
    ctx.fillText(WEEKDAY.format(s.days[k]), x + bw / 2, barsTop + barsH + 40)
  })

  // Footer
  ctx.textAlign = 'center'
  ctx.fillStyle = 'rgba(255,255,255,0.7)'
  ctx.font = `600 30px ${SANS}`
  ctx.fillText(`Feeder · ${DATE.format(now)}`, W / 2, H - 80)
}

export const shareFileName = (title: string) =>
  `${
    title
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'audiobook'
  }-listening.png`
