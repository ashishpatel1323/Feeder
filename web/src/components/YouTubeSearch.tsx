/**
 * Search all of YouTube from the YouTube tab, like Flow and NewPipe (and the Android screens in
 * ui/compose/youtube/YouTubeSearchScreen.kt): All / Videos / Channels, results in YouTube's order
 * (Shorts and other shelves left out), and a channel page with Subscribe and its newest videos.
 * Videos play in the tab's own player (YouTubeWatch); Subscribe adds the channel's feed, as
 * everywhere else, and Unsubscribe deletes it after the shared confirmation.
 */
import { useEffect, useRef, useState } from 'react'
import { copyLink } from '../lib/links'
import type { Feed } from '../lib/db'
import { youtubeChannelId } from '../lib/refresh'
import {
  channelFeedUrl,
  channelVideos,
  fetchChannel,
  fetchMore,
  forgetSearch,
  loadRecentSearches,
  rememberSearch,
  searchItemKey,
  searchYouTube,
  thumbUrl,
  type ChannelPage,
  type RelatedVideo,
  type SearchChannel,
  type SearchFilter,
  type SearchItem,
} from '../lib/youtubeTab'
import { Icon, IconButton } from './Icon'
import { MoreMenu } from './MoreMenu'
import { preloadYouTubePlayer } from './YouTubeFrame'
import { ChannelAvatar, subscribe, unsubscribe } from './YouTubeTab'

const FILTERS: { filter: SearchFilter; label: string }[] = [
  { filter: 'all', label: 'All' },
  { filter: 'videos', label: 'Videos' },
  { filter: 'channels', label: 'Channels' },
]

interface SearchState {
  query: string
  filter: SearchFilter
  items: SearchItem[]
  next: string | null
  loading: boolean
  failed: boolean
}

// Kept while the tab is open, so Back from a channel page or the player finds the same results
let lastSearch: SearchState = { query: '', filter: 'all', items: [], next: null, loading: false, failed: false }

/** Calls [load] when the element comes near the bottom of the screen. */
function useLoadMore(load: () => void, enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  const latest = useRef(load)
  latest.current = load
  useEffect(() => {
    const el = ref.current
    if (!el || !enabled) return
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && latest.current(), { rootMargin: '600px' })
    io.observe(el)
    return () => io.disconnect()
  }, [enabled])
  return ref
}

export function YouTubeSearch(p: {
  feeds: Feed[]
  onBack: () => void
  onPlay: (videoId: string) => void
  onOpenChannel: (channelId: string) => void
  toast: (m: string) => void
}) {
  const [state, setStateRaw] = useState<SearchState>(lastSearch)
  const setState = (f: (s: SearchState) => SearchState) =>
    setStateRaw((s) => {
      lastSearch = f(s)
      return lastSearch
    })
  const [text, setText] = useState(state.query)
  const [recent, setRecent] = useState(loadRecentSearches)
  const seq = useRef(0)
  useEffect(() => preloadYouTubePlayer(), [])

  const search = (query: string, filter: SearchFilter = state.filter) => {
    const q = query.trim()
    if (!q) return
    setText(q)
    setRecent(rememberSearch(q))
    const n = ++seq.current
    setState(() => ({ query: q, filter, items: [], next: null, loading: true, failed: false }))
    void searchYouTube(q, filter).then((page) => {
      if (n !== seq.current) return
      setState((s) => (page ? { ...s, items: page.items, next: page.next, loading: false } : { ...s, loading: false, failed: true }))
    })
  }
  const loadMore = () => {
    if (!state.next || state.loading) return
    const n = seq.current
    const token = state.next
    setState((s) => ({ ...s, loading: true }))
    void fetchMore(token, false).then((page) => {
      if (n !== seq.current) return
      setState((s) => {
        if (!page) return { ...s, loading: false, next: null }
        const seen = new Set(s.items.map(searchItemKey))
        return { ...s, items: [...s.items, ...page.items.filter((i) => !seen.has(searchItemKey(i)))], next: page.next, loading: false }
      })
    })
  }
  const more = useLoadMore(loadMore, !!state.next && !state.loading)
  const setFilter = (filter: SearchFilter) => {
    if (filter === state.filter) return
    if (state.query) search(state.query, filter)
    else setState((s) => ({ ...s, filter }))
  }
  const showRecent = !state.query || (text.trim() !== state.query && !state.items.length && !state.loading)

  return (
    <section className="manage-pane yt-page" aria-label="Search YouTube">
      <div className="yt-head yts-head">
        <IconButton icon="back" label="Back to subscriptions" onClick={p.onBack} />
        <form
          className="yt-search yts-field"
          role="search"
          onSubmit={(e) => {
            e.preventDefault()
            search(text)
          }}
        >
          <Icon name="search" size={18} />
          <input
            autoFocus={!state.query}
            type="search"
            placeholder="Search YouTube…"
            aria-label="Search YouTube"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && !text && p.onBack()}
          />
        </form>
      </div>
      <div className="yt-chips" role="group" aria-label="Show">
        {FILTERS.map((f) => (
          <button key={f.filter} type="button" className={`chip${state.filter === f.filter ? ' on' : ''}`} aria-pressed={state.filter === f.filter} onClick={() => setFilter(f.filter)}>
            {state.filter === f.filter ? <Icon name="check" size={16} /> : null}
            {f.label}
          </button>
        ))}
      </div>
      {showRecent ? (
        recent.length ? (
          <div className="yts-recent">
            <h2 className="yt-section">Recent searches</h2>
            {recent.map((q) => (
              <div key={q} className="yts-recent-row">
                <button type="button" onClick={() => search(q)}>
                  <Icon name="history" size={20} />
                  <span>{q}</span>
                </button>
                <IconButton icon="close" label={`Remove ${q} from recent searches`} onClick={() => setRecent(forgetSearch(q))} />
              </div>
            ))}
          </div>
        ) : (
          <p className="yts-empty">
            <Icon name="search" size={40} />
            Search all of YouTube for videos and channels
          </p>
        )
      ) : state.failed ? (
        <p className="yts-empty">
          Couldn't reach YouTube
          <button type="button" className="mf-btn" onClick={() => search(state.query)}>
            Try again
          </button>
        </p>
      ) : !state.loading && !state.items.length ? (
        <p className="yts-empty">No results</p>
      ) : (
        <div className="yts-list">
          {state.items.map((i) =>
            i.kind === 'video' ? (
              <ResultVideo key={searchItemKey(i)} video={i.video} onPlay={() => p.onPlay(i.video.videoId)} onChannel={i.video.channelId ? () => p.onOpenChannel(i.video.channelId!) : undefined} />
            ) : (
              <ResultChannel key={searchItemKey(i)} channel={i.channel} feeds={p.feeds} onOpen={() => p.onOpenChannel(i.channel.channelId)} toast={p.toast} />
            ),
          )}
          {state.loading ? <p className="yts-loading" aria-live="polite">Loading…</p> : null}
          <div ref={more} />
        </div>
      )}
    </section>
  )
}

export function YouTubeChannel(p: { channelId: string; feeds: Feed[]; onBack: () => void; onPlay: (videoId: string) => void; toast: (m: string) => void }) {
  const [page, setPage] = useState<ChannelPage | null>(null)
  const [videos, setVideos] = useState<RelatedVideo[]>([])
  const [next, setNext] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => preloadYouTubePlayer(), [])
  useEffect(() => {
    let live = true
    setPage(null)
    setLoading(true)
    setFailed(false)
    void fetchChannel(p.channelId).then((c) => {
      if (!live) return
      setLoading(false)
      if (!c) return setFailed(true)
      setPage(c)
      setVideos(c.videos)
      setNext(c.next)
    })
    return () => {
      live = false
    }
  }, [p.channelId, attempt])
  const loadMore = () => {
    if (!next || loading || !page) return
    setLoading(true)
    void fetchMore(next, true).then((more) => {
      setLoading(false)
      if (!more) return setNext(null)
      const add = channelVideos(more, page.channelId, page.title)
      setVideos((old) => {
        const seen = new Set(old.map((v) => v.videoId))
        return [...old, ...add.filter((v) => !seen.has(v.videoId))]
      })
      setNext(more.next)
    })
  }
  const more = useLoadMore(loadMore, !!next && !loading && !!page)

  return (
    <section className="manage-pane yt-page" aria-label={page ? `${page.title} on YouTube` : 'YouTube channel'}>
      <div className="yt-head">
        <IconButton icon="back" label="Back" onClick={p.onBack} />
        <h1>{page?.title ?? ''}</h1>
        {page ? <MoreMenu label="Channel" entries={[{ icon: 'link', label: 'Copy link', onClick: () => void copyLink(`#/youtube/channel/${encodeURIComponent(p.channelId)}`, p.toast) }]} /> : null}
      </div>
      {failed ? (
        <p className="yts-empty">
          Couldn't reach YouTube
          <button type="button" className="mf-btn" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
        </p>
      ) : !page ? (
        <p className="yts-loading">Loading…</p>
      ) : (
        <>
          {page.banner ? <img className="ytc-banner" src={page.banner} alt="" referrerPolicy="no-referrer" /> : null}
          <div className="ytc-head">
            <ChannelAvatar src={page.avatar} name={page.title} size={72} />
            <div className="ytc-text">
              <h2>{page.title}</h2>
              <span className="yt-meta">{[page.handle, page.subscribersText, page.videosText].filter(Boolean).join(' · ')}</span>
              {page.description ? (
                <button type="button" className={`ytc-desc${expanded ? ' open' : ''}`} onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
                  {page.description}
                </button>
              ) : null}
              <SubscribeButton channelId={page.channelId} title={page.title} feeds={p.feeds} toast={p.toast} />
            </div>
          </div>
          <h2 className="yt-section">Videos</h2>
          <div className="yts-list">
            {videos.map((v) => (
              <ResultVideo key={v.videoId} video={v} hideChannel onPlay={() => p.onPlay(v.videoId)} />
            ))}
            {loading ? <p className="yts-loading">Loading…</p> : null}
            <div ref={more} />
          </div>
        </>
      )}
    </section>
  )
}

function ResultVideo({ video: v, onPlay, onChannel, hideChannel }: { video: RelatedVideo; onPlay: () => void; onChannel?: () => void; hideChannel?: boolean }) {
  const meta = [v.viewsText, v.ageText].filter(Boolean).join(' · ')
  return (
    <div className="yts-video">
      <button type="button" className="yt-thumb" onClick={onPlay} tabIndex={-1} aria-hidden="true">
        <img src={v.thumbnail ?? thumbUrl(v.videoId)} alt="" loading="lazy" referrerPolicy="no-referrer" />
        {v.durationText ? <span className={`yt-badge${v.durationText === 'LIVE' ? ' live' : ''}`}>{v.durationText}</span> : null}
      </button>
      <span className="yt-text-col">
        <button type="button" className="yt-title yts-title" onClick={onPlay}>
          {v.title}
        </button>
        {hideChannel || !v.channel ? null : onChannel ? (
          <button type="button" className="yts-channel" onClick={onChannel} title={`Open ${v.channel}`}>
            <ChannelAvatar src={v.channelAvatar} name={v.channel} size={20} />
            {v.channel}
          </button>
        ) : (
          <span className="yt-meta">{v.channel}</span>
        )}
        {meta ? <span className="yt-meta">{meta}</span> : null}
      </span>
    </div>
  )
}

function ResultChannel({ channel: c, feeds, onOpen, toast }: { channel: SearchChannel; feeds: Feed[]; onOpen: () => void; toast: (m: string) => void }) {
  return (
    <div className="yts-channel-row">
      <button type="button" className="yts-channel-open" onClick={onOpen}>
        <span className="yts-channel-pic">
          <ChannelAvatar src={c.avatar} name={c.title} size={72} />
        </span>
        <span className="yt-text-col">
          <span className="yt-title">{c.title}</span>
          {c.handle ? <span className="yt-meta">{c.handle}</span> : null}
          {c.subscribersText ? <span className="yt-meta">{c.subscribersText}</span> : null}
        </span>
      </button>
      <SubscribeButton channelId={c.channelId} title={c.title} feeds={feeds} toast={toast} />
    </div>
  )
}

/** Subscribe, or Subscribed ▾ with Unsubscribe, as on the video page. */
function SubscribeButton({ channelId, title, feeds, toast }: { channelId: string; title: string; feeds: Feed[]; toast: (m: string) => void }) {
  const feed = feeds.find((f) => youtubeChannelId(f.url) === channelId)
  const [busy, setBusy] = useState(false)
  if (feed)
    return (
      <MoreMenu
        label={`Subscribed to ${title}`}
        pill="Subscribed"
        entries={[{ icon: 'delete', label: 'Unsubscribe', danger: true, onClick: () => void unsubscribe(feed, title).then((ok) => ok && toast(`Unsubscribed from ${title}`)) }]}
      />
    )
  return (
    <button
      type="button"
      className="mf-btn primary"
      disabled={busy}
      onClick={() => {
        setBusy(true)
        void subscribe(channelFeedUrl(channelId), '').then((m) => {
          setBusy(false)
          toast(m)
        })
      }}
    >
      Subscribe
    </button>
  )
}
