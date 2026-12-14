/**
 * The YouTube video's transcript under its chapter headings (option B, same as Android's full
 * screen panel), with Search and Copy: ChapterTranscript, the same view audiobooks use. Chapters
 * come from the description's time stamps; no chapters = 5-minute blocks. Summarise (top of the
 * panel) asks Claude for a summary of the transcript, shown above the lines (videoSummary.ts).
 */
import { useEffect, useMemo, useState } from 'react'
import { useSettings } from '../lib/settings'
import { descriptionChapters, transcriptSections } from '../lib/transcriptSections'
import { summariseVideo, useVideoSummary, type SummaryClaude } from '../lib/videoSummary'
import { useVideoTranscript } from '../lib/youtubeTranscript'
import { ChapterTranscript } from './ChapterTranscript'
import { Icon } from './Icon'
import { claudeName, VideoSummaryCard } from './VideoSummaryCard'
import type { YTPlayer } from './YouTubeFrame'

export { formatCueTime } from './ChapterTranscript'

export function VideoTranscriptPanel({ videoId, title, description, player }: { videoId: string; title: string; description: string | null; player: YTPlayer | null }) {
  const t = useVideoTranscript(videoId, true)
  const settings = useSettings()
  const summary = useVideoSummary(videoId)
  const summarise = (c: SummaryClaude) => void summariseVideo(videoId, title, t.cues, c)
  const chapters = useMemo(() => descriptionChapters(description), [description])
  const sections = useMemo(() => transcriptSections(t.cues, chapters), [t.cues, chapters])
  const [positionMs, setPositionMs] = useState(0)
  useEffect(() => {
    if (!player) return
    const tick = window.setInterval(() => {
      try {
        setPositionMs(Math.round(player.getCurrentTime() * 1000))
      } catch {
        // player gone
      }
    }, 250)
    return () => clearInterval(tick)
  }, [player])
  const seek = (ms: number) => {
    try {
      player?.seekTo(ms / 1000, true)
      player?.playVideo()
      setPositionMs(ms)
    } catch {
      // player gone
    }
  }

  let status = null
  if (t.status === 'loading') status = <p className="transcript-status">Getting the captions…</p>
  else if (t.status === 'unavailable') status = <p className="transcript-status">Transcripts of YouTube videos need the Feeder Mac app, which gets the captions with yt-dlp.</p>
  else if (t.status === 'none') status = <p className="transcript-status">This video has no captions.</p>
  else if (t.status === 'failed') status = <p className="transcript-status">Couldn't get the captions: {t.error}</p>

  return (
    <ChapterTranscript
      cues={t.cues}
      sections={sections}
      positionMs={positionMs}
      onSeek={seek}
      status={status}
      resetKey={videoId}
      title="YouTube video"
      ready={t.status === 'ready'}
      headActions={
        !summary && (t.status === 'ready' || t.status === 'unavailable') ? (
          <button type="button" className="chip small vsum-start" title={`Summarise with ${claudeName(settings.videoSummaryClaude)}`} onClick={() => summarise(settings.videoSummaryClaude)}>
            <Icon name="summarize" size={16} /> Summarise
          </button>
        ) : null
      }
      top={summary ? <VideoSummaryCard summary={summary} claude={settings.videoSummaryClaude} onSummarise={summarise} onSeek={seek} /> : null}
    />
  )
}
