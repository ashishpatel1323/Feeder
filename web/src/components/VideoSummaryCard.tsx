/**
 * The summary of a YouTube video, at the top of its transcript panel (videoSummary.ts): waiting,
 * working, failed or done. Times in the summary ([1:15]) jump the video there. Same card on
 * Android (VideoSummaryCard.kt).
 */
import { useState, type ReactNode } from 'react'
import { agoText } from '../lib/device'
import { parseStamp, type StoredSummary, type SummaryClaude } from '../lib/videoSummary'
import { Icon } from './Icon'

export const claudeName = (c: SummaryClaude | 'mac') => (c === 'cloud' ? 'Claude cloud' : 'Claude Code on your Mac')

const TIME_RE = /\[((?:\d+:)?\d{1,2}:\d{2})(?:\s*[–-]\s*(?:\d+:)?\d{1,2}:\d{2})?\]/g

/** **bold**, *italic*, `code` and [m:ss] times (buttons that seek). */
function inline(text: string, onSeek: (ms: number) => void, key: string): ReactNode[] {
  const out: ReactNode[] = []
  const re = new RegExp(`${TIME_RE.source}|\\*\\*([^*]+)\\*\\*|\\*([^*]+)\\*|_([^_]+)_|\`([^\`]+)\``, 'g')
  let last = 0
  let n = 0
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push(text.slice(last, m.index))
    const k = `${key}-${n++}`
    if (m[1]) {
      const ms = parseStamp(m[1])
      out.push(
        ms === null ? (
          m[0]
        ) : (
          <button key={k} type="button" className="vsum-time" title={`Play from ${m[1]}`} onClick={() => onSeek(ms)}>
            {m[0].slice(1, -1)}
          </button>
        ),
      )
    } else if (m[2]) out.push(<strong key={k}>{inline(m[2], onSeek, k)}</strong>)
    else if (m[3] || m[4]) out.push(<em key={k}>{inline(m[3] ?? m[4], onSeek, k)}</em>)
    else if (m[5]) out.push(<code key={k}>{m[5]}</code>)
    last = m.index! + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

/** Enough Markdown for a summary: headings, bullets, numbered lists, paragraphs. */
export function SummaryMarkdown({ text, onSeek }: { text: string; onSeek: (ms: number) => void }) {
  const blocks: ReactNode[] = []
  let list: { ordered: boolean; items: string[] } | null = null
  let para: string[] = []
  const flushPara = () => {
    if (para.length) blocks.push(<p key={blocks.length}>{inline(para.join(' '), onSeek, `p${blocks.length}`)}</p>)
    para = []
  }
  const flushList = () => {
    if (list) {
      const k = blocks.length
      const items = list.items.map((t, i) => <li key={i}>{inline(t, onSeek, `l${k}-${i}`)}</li>)
      blocks.push(list.ordered ? <ol key={k}>{items}</ol> : <ul key={k}>{items}</ul>)
    }
    list = null
  }
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    const heading = /^#{1,6}\s+(.*)$/.exec(line)
    const bullet = /^[-*+•]\s+(.*)$/.exec(line)
    const numbered = /^\d+[.)]\s+(.*)$/.exec(line)
    if (!line) {
      flushPara()
      flushList()
    } else if (heading) {
      flushPara()
      flushList()
      blocks.push(<h4 key={blocks.length}>{inline(heading[1], onSeek, `h${blocks.length}`)}</h4>)
    } else if (bullet || numbered) {
      flushPara()
      const ordered = !bullet
      if (list && list.ordered !== ordered) flushList()
      list ??= { ordered, items: [] }
      list.items.push((bullet ?? numbered)![1])
    } else if (list && /^\s{2,}/.test(raw)) {
      list.items[list.items.length - 1] += ` ${line}`
    } else {
      flushList()
      para.push(line)
    }
  }
  flushPara()
  flushList()
  return <div className="vsum-text">{blocks}</div>
}

export function VideoSummaryCard({
  summary,
  claude,
  onSummarise,
  onSeek,
}: {
  summary: StoredSummary
  /** The Claude chosen in Settings */
  claude: SummaryClaude
  onSummarise: (c: SummaryClaude) => void
  onSeek: (ms: number) => void
}) {
  const v = summary.v
  const [open, setOpen] = useState(true)
  const [copied, setCopied] = useState(false)
  const other: SummaryClaude = v.c === 'cloud' ? 'local' : 'cloud'

  if (v.s === 'asked' || v.s === 'working') {
    const waiting = v.s === 'asked'
    return (
      <div className="vsum" aria-live="polite">
        <div className="vsum-head">
          <span className="book-audio-spin" aria-hidden />
          <span className="vsum-title">{waiting ? 'Waiting for your Mac…' : `${claudeName(v.c)} is summarising…`}</span>
        </div>
        {waiting ? (
          <>
            <p className="vsum-note">The Feeder Mac app makes it with Claude Code the next time it is open. The summary then shows here and on your other devices.</p>
            <div className="vsum-actions">
              <button type="button" className="mf-btn ghost" onClick={() => onSummarise('cloud')}>
                <Icon name="cloud" size={18} /> Use Claude cloud
              </button>
            </div>
          </>
        ) : null}
      </div>
    )
  }

  if (v.s === 'failed') {
    return (
      <div className="vsum is-failed" role="alert">
        <div className="vsum-head">
          <Icon name="summarize" size={18} />
          <span className="vsum-title">Couldn't summarise</span>
        </div>
        <p className="vsum-note">{v.err || 'Something went wrong.'}</p>
        <div className="vsum-actions">
          <button type="button" className="mf-btn" onClick={() => onSummarise(v.c)}>
            <Icon name="refresh" size={18} /> Try again
          </button>
          <button type="button" className="mf-btn ghost" onClick={() => onSummarise(other)}>
            <Icon name={other === 'cloud' ? 'cloud' : 'laptop'} size={18} /> Use {other === 'cloud' ? 'Claude cloud' : 'Claude Code'}
          </button>
        </div>
      </div>
    )
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`# ${v.t}\n\n${v.text ?? ''}`)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      // clipboard refused
    }
  }
  return (
    <div className="vsum">
      <div className="vsum-head">
        <button type="button" className="vsum-toggle" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <Icon name="summarize" size={18} />
          <span className="vsum-title">Summary</span>
          <span className="vsum-meta">
            {claudeName(v.via ?? (v.c === 'cloud' ? 'cloud' : 'mac'))}
            {v.at ? ` · ${agoText(v.at)}` : ''}
          </span>
          <Icon name={open ? 'expandLess' : 'expandMore'} size={20} />
        </button>
      </div>
      {open ? (
        <>
          <SummaryMarkdown text={v.text ?? ''} onSeek={onSeek} />
          <div className="vsum-actions">
            <button type="button" className="mf-ib" title={copied ? 'Copied' : 'Copy the summary'} aria-label="Copy the summary" onClick={() => void copy()}>
              <Icon name={copied ? 'check' : 'copy'} size={18} />
            </button>
            <button type="button" className="mf-ib" title={`Summarise again with ${claudeName(claude)}`} aria-label="Summarise again" onClick={() => onSummarise(claude)}>
              <Icon name="refresh" size={18} />
            </button>
          </div>
        </>
      ) : null}
    </div>
  )
}
