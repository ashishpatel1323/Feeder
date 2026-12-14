package com.nononsenseapps.feeder.model.videosummary

import android.content.Context
import androidx.core.content.edit
import com.nononsenseapps.feeder.model.transcript.TranscriptCue
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/**
 * A YouTube video's summary from its transcript, as synced (kind "ytsum", key = video id). Same
 * shape as the web app's SummaryValue (web/src/lib/videoSummary.ts): asked for on any device,
 * written by Claude Code in Feeder for Mac or by Claude cloud. The phone can't run Claude Code,
 * so "local" here means asking the Mac app; "cloud" asks Claude through the sync server.
 */
@Serializable
data class VideoSummary(
    /** "asked", "working", "done" or "failed" */
    val s: String,
    val asked: Long,
    /** The video's title */
    val t: String,
    /** Which Claude was asked: "local" (Claude Code on the Mac) or "cloud" */
    val c: String = LOCAL,
    val by: String? = null,
    /** "mac" or "cloud" */
    val via: String? = null,
    /** Markdown */
    val text: String? = null,
    val err: String? = null,
    val at: Long? = null,
    /** An article's link, so the Mac can read it (articles only) */
    val u: String? = null,
    /** An ebook page's own text, kept only until the Mac has summarised it (pages only) */
    val src: String? = null,
) {
    fun toValue(): Map<String, Any?> =
        buildMap {
            put("s", s)
            put("asked", asked)
            put("t", t)
            put("c", c)
            by?.let { put("by", it) }
            via?.let { put("via", it) }
            text?.let { put("text", it) }
            err?.let { put("err", it) }
            at?.let { put("at", it) }
            u?.let { put("u", it) }
            src?.let { put("src", it) }
        }

    /** Waiting for the Mac app, and not left hanging for days. */
    fun waitingForMac(now: Long = System.currentTimeMillis()): Boolean = c == LOCAL && (s == ASKED || s == WORKING) && now - asked < STALE_ASK_MS

    companion object {
        const val ASKED = "asked"
        const val WORKING = "working"
        const val DONE = "done"
        const val FAILED = "failed"
        const val LOCAL = "local"
        const val CLOUD = "cloud"
        const val STALE_ASK_MS = 2 * 86_400_000L

        fun fromValue(v: Any?): VideoSummary? {
            val m = v as? Map<*, *> ?: return null
            val s = m["s"] as? String ?: return null
            if (s !in setOf(ASKED, WORKING, DONE, FAILED)) return null
            return VideoSummary(
                s = s,
                asked = (m["asked"] as? Number)?.toLong() ?: 0L,
                t = m["t"] as? String ?: "",
                c = if (m["c"] == CLOUD) CLOUD else LOCAL,
                by = m["by"] as? String,
                via = (m["via"] as? String)?.takeIf { it == "mac" || it == "cloud" },
                text = m["text"] as? String,
                err = m["err"] as? String,
                at = (m["at"] as? Number)?.toLong(),
                u = m["u"] as? String,
                src = m["src"] as? String,
            )
        }
    }
}

@Serializable
data class StoredVideoSummary(
    val v: VideoSummary,
    val ts: Long,
)

/** Same instructions as the web app's SUMMARY_PROMPT, based on Learn in Ashish's Checkvist app. */
const val SUMMARY_PROMPT =
    "You are a patient tutor. The person wants to learn what this YouTube video teaches, from its transcript. " +
        "Each line of the transcript starts with its time as [m:ss]. " +
        "Start with the big picture in a sentence or two: what the video is about and its main point. " +
        "Then go through its main parts in order and show how they connect. Start each part with the [m:ss] where it begins, " +
        "and give a concrete example from the video where it helps. Use plain words and define jargon the first time it appears. " +
        "Skip sponsor reads, intros and requests to like or subscribe. Captions can mishear words, so fix obvious mistakes " +
        "quietly and never add claims the video doesn't make. " +
        "End with **Key takeaways**: 3 to 5 bullets. " +
        "Write Markdown: short paragraphs, bullets for lists. Keep it focused: about 150 to 400 words, and up to 600 for videos " +
        "over 30 minutes."

const val MAX_TRANSCRIPT_CHARS = 200_000

/** Articles get the same summary; same text as the web app's ARTICLE_PROMPT. */
const val ARTICLE_PROMPT =
    "You are a patient tutor. The person wants to learn what this article says, from its text. " +
        "Start with the big picture in a sentence or two: what the article is about and its main point. " +
        "Then go through its main parts in order and show how they connect, with a concrete example from the article where it helps. " +
        "Use plain words and define jargon the first time it appears. Skip ads, newsletter plugs and links to other stories. " +
        "Never add claims the article doesn't make. End with **Key takeaways**: 3 to 5 bullets. " +
        "Write Markdown: short paragraphs, bullets for lists. Keep it focused: about 150 to 350 words, shorter for short articles."

const val MAX_ARTICLE_CHARS = 60_000

/** Ebook pages; same text as the web app's PAGE_PROMPT. */
const val PAGE_PROMPT =
    "You are a patient tutor helping someone read a book. They are on the page below and want to understand it. " +
        "Start with a sentence on what happens or what is argued on this page. " +
        "Then explain the parts that need it: who the people are, what places, events, terms or references mean, and how it connects " +
        "to what the book has been saying, as far as this page shows. " +
        "Use plain words. Never reveal anything from later in the book. " +
        "Write Markdown: short paragraphs, bullets where they help. Keep it short: about 80 to 200 words."

const val MAX_PAGE_CHARS = 20_000

/** An ebook page's summary key, the same on every device: "p:" + book id + ":" + the page's CFI. */
fun pageSummaryKey(
    bookId: String,
    cfi: String,
): String = "p:$bookId:$cfi"

fun pageInput(
    title: String,
    text: String,
): String {
    val t = text.replace(Regex("\\s+\n"), "\n").replace(Regex("\n{3,}"), "\n\n").trim().take(MAX_PAGE_CHARS)
    return "<book>${title.trim().ifBlank { "Book" }}</book>\n\n<page>\n$t\n</page>"
}

/** A ZIM page's summary key: "z:" + its highlight key (the same on every device). */
fun zimSummaryKey(highlightKey: String): String = "z:$highlightKey"

const val MAX_ZIM_SRC_CHARS = 40_000

/** An article's summary key, the same on every device: "a:" + feed URL + newline + guid. */
fun articleSummaryKey(
    feedUrl: String,
    guid: String,
): String = "a:$feedUrl\n$guid"

fun articleInput(
    title: String,
    text: String,
): String {
    val t = text.replace(Regex("\n{3,}"), "\n\n").trim()
    val body = if (t.length > MAX_ARTICLE_CHARS) "${t.take(MAX_ARTICLE_CHARS)}\n[The rest of the article was cut: it is too long.]" else t
    return "<title>${title.trim().ifBlank { "Article" }}</title>\n\n<article>\n$body\n</article>"
}

/** 75 000 ms → "1:15", 3 723 000 → "1:02:03" (same as the web app) */
fun summaryStamp(ms: Long): String {
    val s = maxOf(0L, ms / 1000)
    val h = s / 3600
    val m = (s % 3600) / 60
    val sec = (s % 60).toString().padStart(2, '0')
    return if (h > 0) "$h:${m.toString().padStart(2, '0')}:$sec" else "$m:$sec"
}

/** "1:15" or "1:02:03" → ms */
fun parseSummaryStamp(text: String): Long? {
    val m = Regex("^(?:(\\d+):)?(\\d{1,2}):(\\d{2})$").find(text.trim()) ?: return null
    val h = m.groupValues[1].toLongOrNull() ?: 0L
    return ((h * 60 + m.groupValues[2].toLong()) * 60 + m.groupValues[3].toLong()) * 1000
}

/** One line per cue, "[m:ss] text", repeated lines (rolling auto-captions) dropped. */
fun summaryTranscript(
    cues: List<TranscriptCue>,
    max: Int = MAX_TRANSCRIPT_CHARS,
): String {
    val lines = mutableListOf<String>()
    var size = 0
    var last = ""
    for (c in cues) {
        val text = c.text.replace(Regex("\\s+"), " ").trim()
        if (text.isEmpty() || text == last) continue
        last = text
        val line = "[${summaryStamp(c.startMs)}] $text"
        if (size + line.length + 1 > max) {
            lines += "[The rest of the transcript was cut: it is too long.]"
            break
        }
        lines += line
        size += line.length + 1
    }
    return lines.joinToString("\n")
}

fun summaryInput(
    title: String,
    transcript: String,
): String = "<title>${title.trim().ifEmpty { "YouTube video" }}</title>\n\n<transcript>\n$transcript\n</transcript>"

/** Video summaries by video id, kept here and synced with the web app and the Mac (newest wins). */
class VideoSummaries private constructor(
    context: Context,
) {
    private val prefs = context.getSharedPreferences("video_summaries", Context.MODE_PRIVATE)
    private val settings = context.getSharedPreferences("video_summary_settings", Context.MODE_PRIVATE)
    private val json = Json { ignoreUnknownKeys = true }
    private val _all = MutableStateFlow(load())
    val all: StateFlow<Map<String, StoredVideoSummary>> = _all.asStateFlow()

    private val _claude = MutableStateFlow(settings.getString(PREF_CLAUDE, VideoSummary.LOCAL) ?: VideoSummary.LOCAL)

    /** Which Claude Summarise uses on this device: "local" (default) or "cloud". */
    val claude: StateFlow<String> = _claude.asStateFlow()

    fun setClaude(value: String) {
        val v = if (value == VideoSummary.CLOUD) VideoSummary.CLOUD else VideoSummary.LOCAL
        _claude.value = v
        settings.edit { putString(PREF_CLAUDE, v) }
    }

    /** Told after a change made here (not after one from sync). */
    @Volatile
    var onChanged: (() -> Unit)? = null

    private fun load(): Map<String, StoredVideoSummary> =
        prefs.all
            .mapNotNull { (k, v) -> (v as? String)?.let { runCatching { json.decodeFromString(StoredVideoSummary.serializer(), it) }.getOrNull() }?.let { k to it } }
            .toMap()

    /** Writes a summary asked for or made here; it goes to other devices with the next sync. */
    @Synchronized
    fun put(
        videoId: String,
        v: VideoSummary,
        now: Long = System.currentTimeMillis(),
        sync: Boolean = true,
    ) {
        val ts = maxOf(now, (_all.value[videoId]?.ts ?: 0) + 1)
        store(videoId, StoredVideoSummary(v, ts))
        if (sync) onChanged?.invoke()
    }

    /** A summary from another device, kept when newer. */
    @Synchronized
    fun applyRemote(
        videoId: String,
        v: Any?,
        ts: Long,
    ) {
        val sum = VideoSummary.fromValue(v) ?: return
        val local = _all.value[videoId]
        if (local != null && local.ts >= ts) return
        store(videoId, StoredVideoSummary(sum, ts))
    }

    private fun store(
        id: String,
        s: StoredVideoSummary,
    ) {
        _all.value = _all.value + (id to s)
        prefs.edit { putString(id, json.encodeToString(StoredVideoSummary.serializer(), s)) }
    }

    companion object {
        private const val PREF_CLAUDE = "claude"

        @Volatile
        private var instance: VideoSummaries? = null

        fun get(context: Context): VideoSummaries =
            instance ?: synchronized(this) {
                instance ?: VideoSummaries(context.applicationContext).also { instance = it }
            }
    }
}
