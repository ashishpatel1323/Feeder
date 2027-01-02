import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import { db, type HistoryEvent, type RecentEntry } from '../lib/db'
import type { HistoryKind } from '../lib/history'
import {
  barTags,
  burndown,
  chapterAt,
  chapterDoneText,
  chapterEnds,
  countByDay,
  countByHour,
  crossingsByEnds,
  crossingsByToc,
  crossingsPerSlot,
  DAY_MS,
  DAYS,
  dayStart,
  daysText,
  graphOf,
  hmText,
  hourIndex,
  hoursOfToday,
  leftRange,
  minutesByHour,
  minutesText,
  progressFrom,
  projectionDays,
  sessions,
  type Crossing,
  type HistoryGraph,
} from '../lib/historyStats'

export interface GraphChapter {
  bookMs: number
  lengthMs: number
  title?: string
}

const WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: 'narrow' })
const DAY = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
const SHORT = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' })
const HOUR = new Intl.DateTimeFormat(undefined, { hour: 'numeric' })
const CLOCK = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })

/** What the bars and the progress line cover: today hour by hour, or the last 14 days */
type Range = 'today' | '14d'
const RANGE_KEY = 'feeder.historyRange'

function useRange(): [Range, (r: Range) => void] {
  const [range, setRange] = useState<Range>(() => {
    try {
      return localStorage.getItem(RANGE_KEY) === 'today' ? 'today' : '14d'
    } catch {
      return '14d'
    }
  })
  return [
    range,
    (r: Range) => {
      setRange(r)
      try {
        localStorage.setItem(RANGE_KEY, r)
      } catch {
        // private window: the choice lasts until the page closes
      }
    },
  ]
}

/** One bar's place on the strip: its axis label (often none), tooltip, and whether it is now or still to come */
interface Slot {
  key: number
  label: string
  title: string
  current: boolean
  future?: boolean
}

function daySlots(g: HistoryGraph): Slot[] {
  return g.days.map((d, k) => ({ key: d, label: WEEKDAY.format(d), title: DAY.format(d), current: k === g.days.length - 1 }))
}

/** Today's hours: 00, 06, 12, 18 and Now under the bars, later hours greyed out */
function hourSlots(now: number): Slot[] {
  const at = hourIndex(now)
  return hoursOfToday(now).map((h, k) => {
    const hour = new Date(h).getHours()
    const label = k === at ? 'Now' : hour % 6 === 0 && Math.abs(k - at) > 1 ? String(hour).padStart(2, '0') : ''
    return { key: h, label, title: HOUR.format(h), current: k === at, future: k > at }
  })
}

function RangeSwitch({ range, setRange }: { range: Range; setRange: (r: Range) => void }) {
  return (
    <div className="segmented hgraph-range" role="radiogroup" aria-label="Graph covers">
      {(['today', '14d'] as const).map((r) => (
        <button key={r} type="button" role="radio" aria-checked={range === r} className={`seg${range === r ? ' on' : ''}`} onClick={() => setRange(r)}>
          {r === 'today' ? 'Today' : '14d'}
        </button>
      ))}
    </div>
  )
}

/**
 * The card at the top of an item's History: minutes a day over the last 14 days (or, with the
 * Today | 14d switch, minutes an hour today, which the burndown follows too) with this week's
 * total, the streak and the chapters finished over the bars, then how much is left to finish
 * over time (a ZIM site has no end, so it shows
 * pages visited a day instead). Everything comes from the history already recorded.
 */
export function HistoryGraphCard({
  c,
  i,
  events,
  chapters,
  bookLengthMs,
  toc,
}: {
  c: HistoryKind
  i: string
  events: HistoryEvent[]
  chapters?: GraphChapter[]
  bookLengthMs?: number
  toc?: string[]
}) {
  const g = useMemo(() => graphOf(events), [events])
  const crossings = useMemo(() => chapterCrossings(c, g, events, chapters, bookLengthMs, toc), [c, g, events, chapters, bookLengthMs, toc])
  // ZIM pages come from central History (recent.ts): one entry per page, at its last visit
  const zimPages = useLiveQuery(
    (): Promise<RecentEntry[]> => (c === 'zim' ? db.recent.where('key').startsWith(`zim:${i}\n`).toArray() : Promise.resolve([])),
    [c, i],
  )
  const [range, setRange] = useRange()
  const now = Date.now()
  if (!events.length) return null
  const today = range === 'today' ? minutesByHour(sessions(events, now), now).minutes : []
  const unit = c === 'audiobook' || c === 'podcast' ? 'listening' : 'reading'
  // Chapters finished, as labels over the bars they were finished in
  const tags = range === 'today' ? barTags(crossingsPerSlot(crossings, hoursOfToday(now), dayStart(now, -1)), 3) : barTags(crossingsPerSlot(crossings, g.days, dayStart(now, -1)), 1)
  return (
    <section className="hgraph" aria-label="Progress">
      <div className="hgraph-col">
        <div className="hgraph-stats">
          <span className="hgraph-big">
            {minutesText(g.week)} <span className="hgraph-sub">{unit} this week</span>
          </span>
          {g.streak > 1 ? <span className="hgraph-streak">{g.streak}-day streak</span> : null}
        </div>
        <div className="hgraph-label hgraph-split hgraph-head">
          <span>{range === 'today' ? 'Minutes an hour · today' : 'Minutes a day · last 14 days'}</span>
          <RangeSwitch range={range} setRange={setRange} />
        </div>
        {range === 'today' ? (
          <Bars slots={hourSlots(now)} values={today} what={(v) => minutesText(v)} short={(v) => `${v}m`} tags={tags} hours />
        ) : (
          <Bars slots={daySlots(g)} values={g.minutes} what={(v) => minutesText(v)} short={(v) => `${v}m`} tags={tags} />
        )}
      </div>
      <div className="hgraph-col">
        {c === 'zim' ? (
          <ZimPages g={g} range={range} now={now} entries={(zimPages ?? []).filter((e) => !e.del && e.a === 'open')} />
        ) : (
          <LeftToFinish c={c} g={g} range={range} now={now} events={events} chapters={chapters} bookLengthMs={bookLengthMs} crossings={crossings} />
        )}
      </div>
    </section>
  )
}

function Bars({
  slots,
  values,
  what,
  short,
  small,
  hours,
  tags,
}: {
  slots: Slot[]
  values: number[]
  what: (v: number) => string
  short: (v: number) => string
  small?: boolean
  hours?: boolean
  /** Chapters finished in each bar ("Ch 12 ✓", "+2"), shown over it in place of the minutes label */
  tags?: (string | null)[]
}) {
  const max = Math.max(1, ...values)
  // The minutes label gives way to a chapter label on its bar or close enough to touch it
  const near = hours ? 3 : 0
  const top = tags?.some((t, k) => t && Math.abs(k - values.indexOf(max)) <= near) ? -1 : values.indexOf(max)
  const summary = slots
    .filter((s) => !s.future)
    .map((s, k) => `${s.title}: ${what(values[k] ?? 0)}${tags?.[k] ? `, ${tags[k]!.startsWith('+') ? `${tags[k]!.slice(1)} chapters finished` : tags[k]!.replace(' ✓', ' finished')}` : ''}`)
    .join(', ')
  return (
    <div className={`hgraph-bars${small ? ' small' : ''}${hours ? ' hours' : ''}`} role="img" aria-label={summary}>
      {slots.map((s, k) => {
        const v = values[k] ?? 0
        const tag = tags?.[k]
        return (
          <div key={s.key} className={`hgraph-day${s.current ? ' today' : ''}${s.future ? ' future' : ''}`} title={s.future ? undefined : `${s.title}: ${what(v)}`}>
            <div className="hgraph-slot">
              {tag ? <span className={`hgraph-max hgraph-tag${k >= slots.length - 2 ? ' end' : k <= 1 ? ' start' : ''}`}>{tag}</span> : v > 0 && k === top ? <span className="hgraph-max">{short(v)}</span> : null}
              <span className={`hgraph-bar${v ? '' : ' none'}`} style={v ? { height: `${Math.max(6, (v / max) * 100)}%` } : undefined} />
            </div>
            <span className="hgraph-wd" aria-hidden="true">
              {s.label}
            </span>
          </div>
        )
      })}
    </div>
  )
}

/** Chapters finished over the last 14 days (today's are the ones from midnight on) */
function chapterCrossings(c: HistoryKind, g: HistoryGraph, events: HistoryEvent[], chapters?: GraphChapter[], bookLengthMs?: number, toc?: string[]): Crossing[] {
  if (c === 'audiobook' && chapters && chapters.length > 1 && bookLengthMs) return crossingsByEnds(g.progress, chapterEnds(chapters, bookLengthMs))
  if (c === 'ebook') return crossingsByToc(events, g.days[0], toc)
  return []
}

/** What the amount left is counted in: book time, pages, or percent when neither is known */
type LeftUnit = 'ms' | 'pages' | 'pct'

function leftText(u: LeftUnit, v: number): string {
  if (u === 'ms') return hmText(v)
  if (u === 'pages') return Math.round(v) === 1 ? '1 page' : `${Math.round(v)} pages`
  return `${Math.round(v)}%`
}

/** The short form for the gridline labels and the "−46 today" line */
function leftShort(u: LeftUnit, v: number): string {
  if (v <= 0) return '0'
  if (u === 'ms') return hmText(v)
  if (u === 'pages') return String(Math.round(v))
  return `${Math.round(v)}%`
}

/**
 * "Left to finish": how much of the book is still to go over today (hour by hour) or the last 14
 * days, the chapters finished on the way as dots, and on 14d a dashed line on to the finish at
 * the average pace.
 */
function LeftToFinish({
  c,
  g,
  range,
  now,
  events,
  chapters,
  bookLengthMs,
  crossings,
}: {
  c: HistoryKind
  g: HistoryGraph
  range: Range
  now: number
  events: HistoryEvent[]
  chapters?: GraphChapter[]
  bookLengthMs?: number
  crossings: Crossing[]
}) {
  const f = g.f
  const isToday = range === 'today'
  const from = isToday ? dayStart(now) : g.days[0]
  const points = isToday ? progressFrom(events, from) : g.progress
  if (f === null || points.length === 0) return <p className="hgraph-label">Progress shows up here after the next pause or close.</p>

  const page = c === 'ebook' ? g.page : null
  const unit: LeftUnit = (c === 'audiobook' || c === 'podcast') && bookLengthMs ? 'ms' : page ? 'pages' : 'pct'
  const toLeft = (x: number) => {
    const rest = Math.max(0, 1 - x)
    return unit === 'ms' ? rest * bookLengthMs! : unit === 'pages' ? Math.round(rest * page!.n) : rest * 100
  }
  const b = burndown(points, f, now, from, toLeft, crossings, isToday ? undefined : DAYS, page ? Math.max(0, page.n - page.p) : undefined)
  const finished = f >= 0.999

  // Today runs midnight to midnight (later hours empty); 14 days runs to today, or on to the finish
  const ext = isToday ? 0 : projectionDays(b.finish, now)
  const xEnd = isToday ? dayStart(now, -1) : ext ? now + ext * DAY_MS : b.to
  const X = (t: number) => ((t - from) / (xEnd - from || 1)) * 100
  const { lo, hi } = leftRange(b, isToday)
  const Y = (v: number) => 37 - ((v - lo) / (hi - lo || 1)) * 34
  const top = (v: number) => `${(Y(v) / 40) * 100}%`
  const d = b.points.map((p, k) => `${k ? 'L' : 'M'}${X(p.at)} ${Y(p.left)}`).join(' ')
  const base = isToday ? 40 : Y(0)

  // The dashed line on to 0 at the finish, cut off at the end of the axis
  let proj: { x2: number; y2: number; at: number } | null = null
  if (!isToday && b.finish !== null && !finished) {
    const t = Math.min(b.finish, xEnd)
    const v = b.left * (1 - (t - now) / (b.finish - now))
    proj = { x2: X(t), y2: Y(v), at: b.finish }
  }

  // Chapter labels: each one today (a later one wins where two would overlap), only the latest on 14d
  const labelled = new Set<number>()
  if (isToday) {
    let lastX = Infinity
    for (let k = b.crossings.length - 1; k >= 0; k--) {
      const x = X(b.crossings[k].at)
      if (x < lastX - 16) {
        labelled.add(k)
        lastX = x
      }
    }
  } else if (b.crossings.length) {
    labelled.add(b.crossings.length - 1)
  }

  // Gridline labels on the right: where it started and where it is (and 0 on 14d), never on top of each other
  const grid: { v: number; now?: boolean }[] = [{ v: b.left, now: true }]
  if (Math.abs(Y(b.start) - Y(b.left)) >= 8) grid.push({ v: b.start })
  if (!isToday && Y(0) - Y(b.left) >= 8 && Y(0) - Y(b.start) >= 8) grid.push({ v: 0 })

  let extra = ''
  if (c === 'audiobook' && isToday && chapters && chapters.length > 1 && bookLengthMs && !finished) {
    const at = chapterAt(chapters, bookLengthMs, f)
    if (at) extra = ` · ${chapters.length - at.k} ch to go`
  } else if (c === 'ebook' && b.crossings.length) {
    extra = ` · ${b.crossings.length} ch done`
  }
  const when = isToday ? 'today' : 'in 14 days'
  const delta = b.done > 0 && leftShort(unit, b.done) !== '0' ? `−${leftShort(unit, b.done)} ${when}` : ''

  const pace = c === 'ebook' && g.page && g.fPerDay ? `${Math.max(1, Math.round(g.fPerDay * g.page.n))} pages a day` : `${g.minutesPerDay} min a day`
  const foot = finished ? null : g.daysLeft ? `About ${daysText(g.daysLeft)} left at this pace (${pace})` : null

  const summary = [
    finished ? 'Finished' : `${leftText(unit, b.left)} left`,
    b.done > 0 ? `down from ${leftText(unit, b.start)} ${isToday ? 'at midnight' : '14 days ago'}` : '',
    ...b.crossings.map((x) => `${chapterDoneText(x.ch).replace(' ✓', '')} finished ${isToday ? CLOCK.format(x.at) : SHORT.format(x.at)}`),
    proj ? `done around ${SHORT.format(proj.at)} at this pace` : '',
  ]
    .filter(Boolean)
    .join(', ')

  // Under the line: 00 06 12 18 and Now (today), or the first day and Today (14 days)
  const ticks: { x: number; text: string; now?: boolean; done?: boolean }[] = []
  const nowX = X(Math.min(now, xEnd))
  if (isToday) {
    for (const h of hoursOfToday(now)) {
      const hour = new Date(h).getHours()
      if (hour % 6 === 0 && Math.abs(X(h) - nowX) > 9) ticks.push({ x: X(h), text: String(hour).padStart(2, '0') })
    }
    ticks.push({ x: nowX, text: 'Now', now: true })
  } else {
    // The finish goes under the end of the dashed line; Today gives way to it when they'd touch (the dot marks now)
    const doneX = proj ? proj.x2 : null
    if (nowX > 22) ticks.push({ x: 0, text: SHORT.format(from) })
    if (doneX === null || doneX - nowX >= 30) ticks.push({ x: nowX, text: 'Today', now: true })
    if (proj) ticks.push({ x: doneX!, text: `Done ~${SHORT.format(proj.at)}`, done: true })
  }

  return (
    <>
      <p className="hgraph-label">{isToday ? 'Left to finish · today' : 'Left to finish · 14 days'}</p>
      <p className="hgraph-left">
        <span className="hgraph-big">{finished ? 'Finished' : `${leftText(unit, b.left)} left`}</span>
        {delta || extra ? (
          <span className="hgraph-sub">
            {delta}
            {delta ? extra : extra.replace(/^ · /, '')}
          </span>
        ) : null}
      </p>
      <div className="hgraph-line hgraph-burn" role="img" aria-label={summary}>
        <svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
          {grid
            .filter((l) => l.v !== 0)
            .map((l) => (
              <line key={l.v} x1="0" x2="100" y1={Y(l.v)} y2={Y(l.v)} className="hgraph-grid" vectorEffect="non-scaling-stroke" />
            ))}
          <line x1="0" x2="100" y1={isToday ? 39.5 : Y(0)} y2={isToday ? 39.5 : Y(0)} className="hgraph-axis" vectorEffect="non-scaling-stroke" />
          <path d={`${d} L${X(b.to)} ${base} L${X(b.points[0].at)} ${base} Z`} className="hgraph-area" />
          <path d={d} className="hgraph-path" vectorEffect="non-scaling-stroke" />
          {proj ? <line x1={X(b.to)} y1={Y(b.left)} x2={proj.x2} y2={proj.y2} className="hgraph-proj" vectorEffect="non-scaling-stroke" /> : null}
        </svg>
        {b.crossings.map((x, k) => (
          <span key={`d${k}`} className="hgraph-cdot" style={{ left: `${X(x.at)}%`, top: top(x.left) }} />
        ))}
        {b.crossings.map((x, k) =>
          labelled.has(k) ? (
            <span key={`t${k}`} className={`hgraph-ctag${X(x.at) > 75 ? ' end' : ''}`} style={{ left: `${X(x.at)}%`, top: top(x.left) }}>
              {chapterDoneText(x.ch)}
            </span>
          ) : null,
        )}
        <span className="hgraph-dot" style={{ left: `${X(b.to)}%`, top: top(b.left) }} />
        {grid.map((l) => (
          <span key={l.v} className={`hgraph-end hgraph-gridlabel${l.now ? ' now' : ''}`} style={{ top: top(l.v) }}>
            {leftShort(unit, l.v)}
          </span>
        ))}
      </div>
      <p className="hgraph-xlabels" aria-hidden="true">
        {ticks.map((t) => (
          <span key={t.text} className={`${t.now ? 'today' : t.done ? 'done' : ''}${t.x < 6 ? ' l' : t.x > 94 || t.done ? ' r' : ''}`} style={{ left: `${t.x}%` }}>
            {t.text}
          </span>
        ))}
      </p>
      {foot ? <p className="hgraph-foot">{foot}</p> : null}
    </>
  )
}

function ZimPages({ g, range, now, entries }: { g: HistoryGraph; range: Range; now: number; entries: { at: number; n: string }[] }) {
  const isToday = range === 'today'
  const times = entries.map((e) => e.at)
  const pages = isToday ? countByHour(times, now) : countByDay(times, now)
  const total = pages.reduce((s, n) => s + n, 0)
  const latest = [...entries].sort((a, b) => b.at - a.at)[0]
  return (
    <>
      <p className="hgraph-label hgraph-split">
        <span>{isToday ? 'Pages visited · today' : 'Pages visited a day'}</span>
        <b>{total === 1 ? '1 page' : `${total} pages`}</b>
      </p>
      <Bars slots={isToday ? hourSlots(now) : daySlots(g)} values={pages} what={(v) => (v === 1 ? '1 page' : `${v} pages`)} short={(v) => String(v)} small hours={isToday} />
      {latest ? <p className="hgraph-foot">Last page: {latest.n}</p> : null}
      <p className="hgraph-note">No progress line: a ZIM site has no end. Each page counts once, on the day it was last opened.</p>
    </>
  )
}
