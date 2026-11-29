package com.nononsenseapps.feeder.ui.compose.home

import android.content.Context
import androidx.core.content.edit
import com.nononsenseapps.feeder.model.history.HistoryEvent
import com.nononsenseapps.feeder.model.history.HistoryStats
import com.nononsenseapps.feeder.model.shelf.BookStatus
import com.nononsenseapps.feeder.model.shelf.PickedStatus
import com.nononsenseapps.feeder.model.shelf.ShelfStatusRules
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * Home's Continue section: the audiobooks, ebooks and ZIM sites whose Books status is Current
 * ([ShelfStatusRules]), each with where you are and a 14-day strip from History ([HistoryStats]):
 * minutes a day for books, pages visited a day for ZIM sites. Same rules as the web app's
 * lib/homeBooks.ts.
 */
object HomeBooks {
    enum class Kind(
        val code: String,
    ) {
        AUDIOBOOK(ShelfStatusRules.AUDIOBOOK),
        EBOOK(ShelfStatusRules.EBOOK),
        ZIM(ShelfStatusRules.ZIM),
    }

    /** What Continue needs from a book on a shelf. */
    data class Source(
        val kind: Kind,
        val id: String,
        val title: String,
        /** 0–1 through it, null when not known (always for ZIM) */
        val f: Double?,
        /** Last opened here or position saved on any device */
        val activity: Long,
        val opened: Boolean,
        /** Audiobooks: length in ms (0 = not known). Ebooks: page [page] of [pages] (0 = not known). */
        val lengthMs: Long = 0,
        val page: Int = 0,
        val pages: Int = 0,
    )

    data class Row(
        val kind: Kind,
        val id: String,
        val title: String,
        /** "42% · 6h 10m left", "p. 41 of 220 · 19%", "34 pages this week" */
        val line: String,
        val f: Double?,
        /** Minutes (books) or pages (ZIM) on each of the last [HistoryStats.DAYS] days, oldest first */
        val days: List<Int>,
        val at: Long,
    )

    private fun pct(f: Double) = "${max(1, (f * 100).roundToInt())}%"

    /** Short, so it fits next to the strip on a phone: "45m", "6h 54m", "3h". */
    fun leftText(minutes: Int): String {
        if (minutes < 60) return "${max(1, minutes)}m"
        val h = minutes / 60
        return if (minutes % 60 != 0) "${h}h ${minutes % 60}m" else "${h}h"
    }

    /**
     * The Current books among [books] (ZIM sites' activity comes from [zimOpens], the times each
     * of their pages was last opened), newest first.
     */
    fun rows(
        books: List<Source>,
        picked: Map<String, PickedStatus>,
        history: List<HistoryEvent>,
        zimOpens: Map<String, List<Long>>,
        now: Long = System.currentTimeMillis(),
    ): List<Row> {
        val byItem = history.groupBy { "${it.c}:${it.i}" }
        return books
            .mapNotNull { b ->
                val key = ShelfStatusRules.key(b.kind.code, b.id)
                if (b.kind == Kind.ZIM) {
                    val times = zimOpens[b.id].orEmpty()
                    val at = max(b.activity, times.maxOrNull() ?: 0)
                    // A site has no end, so it never becomes Completed by itself
                    val auto = ShelfStatusRules.auto(null, opened = at > 0 || b.opened, canFinish = false)
                    if (ShelfStatusRules.effective(auto, picked[key], at) != BookStatus.CURRENT) return@mapNotNull null
                    val days = HistoryStats.countByDay(times, now)
                    val week = days.takeLast(7).sum()
                    val line = if (week == 0) "Nothing this week" else if (week == 1) "1 page this week" else "$week pages this week"
                    return@mapNotNull Row(b.kind, b.id, b.title, line, null, days, at)
                }
                val auto = ShelfStatusRules.auto(b.f, opened = b.opened)
                if (ShelfStatusRules.effective(auto, picked[key], b.activity) != BookStatus.CURRENT) return@mapNotNull null
                val f = b.f?.takeIf { it > 0 }
                val line =
                    when {
                        f == null -> "Not started"
                        b.kind == Kind.AUDIOBOOK && b.lengthMs > 0 -> "${pct(f)} · ${leftText(((1 - f) * b.lengthMs / 60_000).roundToInt())} left"
                        b.kind == Kind.AUDIOBOOK -> "${pct(f)} listened"
                        b.pages > 0 -> "p. ${b.page} of ${b.pages} · ${pct(f)}"
                        else -> "${pct(f)} read"
                    }
                val events = byItem["${b.kind.code}:${b.id}"].orEmpty()
                val days = HistoryStats.minutesByDay(HistoryStats.sessions(events, now), now)
                Row(b.kind, b.id, b.title, line, f, days, b.activity)
            }.sortedByDescending { it.at }
    }

    // ---- Ebook Play: open the book and start reading aloud once its first page shows ----

    @Volatile
    private var listenFor: String? = null

    /** Home's Play on an ebook: the reader starts read aloud when it opens this book. */
    fun requestListen(id: String) {
        listenFor = id
    }

    /** True once for the book Home asked to read aloud. */
    @Synchronized
    fun takeListen(id: String): Boolean {
        if (listenFor != id) return false
        listenFor = null
        return true
    }

    // ---- Playlists: what's left and what's new since the playlist was last opened (this phone) ----

    /** Before a playlist was ever opened here, the last day counts as new */
    const val FIRST_NEW_MS = 86_400_000L

    private fun prefs(context: Context) = context.getSharedPreferences("playlist_seen", Context.MODE_PRIVATE)

    fun seenAt(
        context: Context,
        id: String,
        now: Long = System.currentTimeMillis(),
    ): Long = prefs(context).getLong(id, now - FIRST_NEW_MS)

    fun markSeen(
        context: Context,
        id: String,
        now: Long = System.currentTimeMillis(),
    ) = prefs(context).edit { putLong(id, now) }

    /** Items not read yet ([read] false), and those of them that came out after [seenAt]. */
    fun <T> counts(
        items: List<T>,
        seenAt: Long,
        read: (T) -> Boolean,
        sortTime: (T) -> Long,
    ): Pair<Int, Int> {
        var left = 0
        var fresh = 0
        for (i in items) {
            if (read(i)) continue
            left++
            if (sortTime(i) > seenAt) fresh++
        }
        return left to fresh
    }
}
