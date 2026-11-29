package com.nononsenseapps.feeder.model.history

import java.util.Calendar
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.roundToLong

/** A chapter finished: when, how far through the book it was then, and which chapter (0-based; -1 when not known). */
data class Crossing(
    val at: Long,
    val f: Double,
    val ch: Int,
)

/** An amount left at a moment (milliseconds, pages or percent). */
data class LeftPoint(
    val at: Long,
    val left: Double,
)

/** A chapter finished, placed on the burndown. */
data class LeftCrossing(
    val at: Long,
    val left: Double,
    val ch: Int,
)

/**
 * "Left to finish" over a range: the amount still to go over time, chapters finished on the way,
 * and when it would be done at the average pace. The same as the web app's Burndown.
 */
data class Burndown(
    /** Where the line starts (the start of today or of the 14 days) and ends (now) */
    val from: Long,
    val to: Long,
    /** Amount left at each known moment, then now */
    val points: List<LeftPoint>,
    val start: Double,
    val left: Double,
    /** Gone since the start (never below 0) */
    val done: Double,
    val crossings: List<LeftCrossing>,
    /** Average pace a day, and the finish at that pace (null when not moving, or no days given) */
    val perDay: Double?,
    val finish: Long?,
)

/** How far through an item was at a moment, 0–1. */
data class ProgressPoint(
    val at: Long,
    val f: Double,
)

/**
 * What the graphs at the top of an item's History show, worked out only from the plays, pauses,
 * opens and closes already recorded. The same as the web app's lib/historyStats.ts.
 */
data class HistoryGraph(
    /** Start of each of the last [HistoryStats.DAYS] days, oldest first; the last one is today */
    val days: List<Long>,
    /** Minutes on each of those days */
    val minutes: List<Int>,
    /** Minutes over the last 7 days, today included */
    val week: Int,
    /** Days in a row with some time, up to today (or yesterday, when nothing yet today) */
    val streak: Int,
    /** How far through it was over those days, oldest first (empty when not known) */
    val progress: List<ProgressPoint>,
    /** How far through it is now, when known */
    val f: Double?,
    val minutesPerDay: Int,
    /** Gained a day (0–1), when it went forward */
    val fPerDay: Double?,
    /** Days to the end at that pace */
    val daysLeft: Int?,
    /** Page and page count from the last "p. 41 of 310" chip (ebooks) */
    val page: Pair<Int, Int>?,
)

object HistoryStats {
    const val DAYS = 14

    /** A play or open with no pause or close after it (the app was killed) counts at most this long */
    const val MAX_SESSION_MS = 4 * 3_600_000L

    private val PAGE = Regex("""^p\. (\d+) of (\d+)""")

    /** The start of the day [t] is in, [back] days before that (local time). */
    fun dayStart(
        t: Long,
        back: Int = 0,
    ): Long =
        Calendar
            .getInstance()
            .apply {
                timeInMillis = t
                set(Calendar.HOUR_OF_DAY, 0)
                set(Calendar.MINUTE, 0)
                set(Calendar.SECOND, 0)
                set(Calendar.MILLISECOND, 0)
                if (back != 0) add(Calendar.DAY_OF_MONTH, -back)
            }.timeInMillis

    fun days(now: Long): List<Long> = (0 until DAYS).map { dayStart(now, DAYS - 1 - it) }

    /** Each play (or open) with the event after it, as start to end. */
    fun sessions(
        events: List<HistoryEvent>,
        now: Long,
    ): List<Pair<Long, Long>> {
        val sorted = events.sortedBy { it.at }
        val out = mutableListOf<Pair<Long, Long>>()
        sorted.forEachIndexed { k, e ->
            if (e.a != ItemHistory.PLAY && e.a != ItemHistory.OPEN) return@forEachIndexed
            // Still going: count up to now
            val end = sorted.getOrNull(k + 1)?.at ?: now
            val len = min(max(0L, end - e.at), MAX_SESSION_MS)
            if (len > 0) out += e.at to e.at + len
        }
        return out
    }

    /** Minutes on each of the last [DAYS] days, a session over midnight split between both. */
    fun minutesByDay(
        spans: List<Pair<Long, Long>>,
        now: Long,
    ): List<Int> {
        val days = days(now)
        val ends = days.indices.map { if (it + 1 < DAYS) days[it + 1] else dayStart(now, -1) }
        val ms = LongArray(DAYS)
        for ((a, b) in spans) {
            for (k in days.indices) {
                val overlap = min(b, ends[k]) - max(a, days[k])
                if (overlap > 0) ms[k] += overlap
            }
        }
        return ms.map { (it / 60_000.0).roundToInt() }
    }

    /** Start of each hour of today (local time), midnight first; 23 or 25 on clock-change days. */
    fun hoursOfToday(now: Long): List<Long> {
        val end = dayStart(now, -1)
        return generateSequence(dayStart(now)) { it + 3_600_000L }.takeWhile { it < end }.toList()
    }

    /** Minutes in each hour of today, a session over the hour split between both. */
    fun minutesByHour(
        spans: List<Pair<Long, Long>>,
        now: Long,
    ): List<Int> {
        val hours = hoursOfToday(now)
        val ms = LongArray(hours.size)
        for ((a, b) in spans) {
            for (k in hours.indices) {
                val overlap = min(b, hours[k] + 3_600_000L) - max(a, hours[k])
                if (overlap > 0) ms[k] += overlap
            }
        }
        return ms.map { (it / 60_000.0).roundToInt() }
    }

    /** How many of [times] fall in each hour of today (ZIM pages visited). */
    fun countByHour(
        times: List<Long>,
        now: Long,
    ): List<Int> {
        val hours = hoursOfToday(now)
        val out = IntArray(hours.size)
        for (t in times) {
            val k = Math.floorDiv(t - hours.first(), 3_600_000L).toInt()
            if (k in out.indices) out[k]++
        }
        return out.toList()
    }

    /** The hour of today [now] is in, as an index into [hoursOfToday]. */
    fun hourIndex(now: Long): Int = max(0, ((now - dayStart(now)) / 3_600_000L).toInt())

    /** How far through it was from [from] on: the last known point before it, then each one after. */
    fun progressFrom(
        events: List<HistoryEvent>,
        from: Long,
    ): List<ProgressPoint> {
        val known = events.sortedBy { it.at }.filter { it.f >= 0 }
        val out = mutableListOf<ProgressPoint>()
        known.lastOrNull { it.at < from }?.let { out += ProgressPoint(from, it.f) }
        known.filter { it.at >= from }.forEach { out += ProgressPoint(it.at, it.f) }
        return out
    }

    /** Days in a row with some minutes, ending today (or yesterday when nothing yet today). */
    fun streakOf(minutes: List<Int>): Int {
        var k = minutes.size - 1
        if (k >= 0 && minutes[k] == 0) k--
        var n = 0
        while (k >= 0 && minutes[k] > 0) {
            n++
            k--
        }
        return n
    }

    fun graphOf(
        events: List<HistoryEvent>,
        now: Long = System.currentTimeMillis(),
    ): HistoryGraph {
        val days = days(now)
        val minutes = minutesByDay(sessions(events, now), now)
        val from = days.first()
        val sorted = events.sortedBy { it.at }
        val known = sorted.filter { it.f >= 0 }
        val progress = progressFrom(events, from)
        val f = known.lastOrNull()?.f
        val gain = if (progress.size > 1) progress.last().f - progress.first().f else 0.0
        val fPerDay = if (gain > 0.001) gain / DAYS else null
        val daysLeft = if (fPerDay != null && f != null && f < 0.999) max(1, ceil((1 - f) / fPerDay - 1e-9).toInt()) else null
        val page =
            sorted.asReversed().firstNotNullOfOrNull { e ->
                PAGE.find(e.p)?.let { it.groupValues[1].toInt() to it.groupValues[2].toInt() }
            }
        return HistoryGraph(
            days = days,
            minutes = minutes,
            week = minutes.takeLast(7).sum(),
            streak = streakOf(minutes),
            progress = progress,
            f = f,
            minutesPerDay = (minutes.sum() / DAYS.toDouble()).roundToInt(),
            fPerDay = fPerDay,
            daysLeft = daysLeft,
            page = page,
        )
    }

    /** How many of [times] fall on each of the last [DAYS] days (ZIM pages visited). */
    fun countByDay(
        times: List<Long>,
        now: Long = System.currentTimeMillis(),
    ): List<Int> {
        val days = days(now)
        val end = dayStart(now, -1)
        val out = IntArray(DAYS)
        for (t in times) {
            if (t < days.first() || t >= end) continue
            var k = DAYS - 1
            while (t < days[k]) k--
            out[k]++
        }
        return out.toList()
    }

    /** The chapter at [f] through the book, from (start in book, length) pairs: its index and how far into it. */
    fun chapterAt(
        chapters: List<Pair<Long, Long>>,
        bookLengthMs: Long,
        f: Double,
    ): Pair<Int, Double>? {
        if (chapters.isEmpty() || bookLengthMs <= 0) return null
        val at = f * bookLengthMs
        var k = 0
        chapters.forEachIndexed { j, c -> if (c.first <= at) k = j }
        val (start, length) = chapters[k]
        val len = if (length > 0) length else (chapters.getOrNull(k + 1)?.first ?: bookLengthMs) - start
        return k to if (len > 0) ((at - start) / len).coerceIn(0.0, 1.0) else 0.0
    }

    // -----------------------------------------------------------------------------------------
    // Left to finish (the web app's historyStats.ts has the same)

    const val DAY_MS = 86_400_000L

    /** The projection to the finish never stretches the axis further than this */
    const val MAX_PROJECTION_DAYS = 30

    /** Where each audiobook chapter ends, as a fraction of the book, from (start in book, length) pairs. */
    fun chapterEnds(
        chapters: List<Pair<Long, Long>>,
        bookLengthMs: Long,
    ): List<Double> {
        if (bookLengthMs <= 0) return emptyList()
        return chapters.mapIndexed { k, (start, length) ->
            val end = if (length > 0) start + length else chapters.getOrNull(k + 1)?.first ?: bookLengthMs
            min(1.0, end.toDouble() / bookLengthMs)
        }
    }

    /**
     * When the line went past the end of a chapter (audiobooks): between two points where it moved
     * forward, at the moment it reached that chapter's end, assuming a steady pace in between. The
     * last chapter counts as finished at 99.9%, where the book counts as finished.
     */
    fun crossingsByEnds(
        points: List<ProgressPoint>,
        ends: List<Double>,
    ): List<Crossing> {
        val out = mutableListOf<Crossing>()
        for (k in 1 until points.size) {
            val a = points[k - 1]
            val b = points[k]
            if (b.f <= a.f) continue
            ends.forEachIndexed { ch, end ->
                val e = min(end, 0.999)
                if (a.f < e && e <= b.f) out += Crossing(a.at + ((e - a.f) / (b.f - a.f) * (b.at - a.at)).roundToLong(), e, ch)
            }
        }
        return out
    }

    /**
     * When a chapter was finished (ebooks), from the contents label each event noted: moving forward
     * into a later chapter of [labels] (the flattened table of contents) finishes every chapter in
     * between. Without the contents (or a label not in it), moving forward into a differently named
     * chapter finishes one unknown chapter. Only events from [from] on count.
     */
    fun crossingsByToc(
        events: List<HistoryEvent>,
        from: Long,
        labels: List<String> = emptyList(),
    ): List<Crossing> {
        val known = events.sortedBy { it.at }.filter { it.f >= 0 && it.s.isNotBlank() }
        val out = mutableListOf<Crossing>()
        for (k in 1 until known.size) {
            val a = known[k - 1]
            val b = known[k]
            if (b.at < from || b.f <= a.f || a.s == b.s) continue
            val i0 = labels.indexOf(a.s)
            val i1 = labels.indexOf(b.s)
            if (i0 >= 0 && i1 >= 0) {
                for (ch in i0 until i1) out += Crossing(b.at, b.f, ch)
            } else {
                out += Crossing(b.at, b.f, -1)
            }
        }
        return out
    }

    /**
     * The burndown for [points] (how far through it was from [from] on) and [f] (how far now): each
     * fraction turned into an amount left with [toLeft], [leftNow] when the current amount is known
     * more exactly (an ebook's "p. 41 of 310"). With [days], the average pace and the finish.
     */
    fun burndown(
        points: List<ProgressPoint>,
        f: Double,
        now: Long,
        from: Long,
        toLeft: (Double) -> Double,
        crossings: List<Crossing> = emptyList(),
        days: Int? = null,
        leftNow: Double? = null,
    ): Burndown {
        val left = leftNow ?: toLeft(f)
        val to = max(now, points.lastOrNull()?.at ?: now)
        val line = points.map { LeftPoint(max(from, it.at), toLeft(it.f)) } + LeftPoint(to, left)
        val start = line.first().left
        val done = max(0.0, start - left)
        val perDay = if (days != null && done > 0) done / days else null
        val finish = if (perDay != null && left > 0) now + (left / perDay * DAY_MS).roundToLong() else null
        return Burndown(
            from = from,
            to = to,
            points = line,
            start = start,
            left = left,
            done = done,
            crossings = crossings.filter { it.at in from..to }.map { LeftCrossing(it.at, toLeft(it.f), it.ch) },
            perDay = perDay,
            finish = finish,
        )
    }

    /** Days past today the axis grows by to reach [finish], capped at [MAX_PROJECTION_DAYS] (0 without one). */
    fun projectionDays(
        finish: Long?,
        now: Long,
    ): Int {
        if (finish == null) return 0
        return min(MAX_PROJECTION_DAYS, max(1, ceil((finish - now).toDouble() / DAY_MS).toInt()))
    }

    /** The y range: Today zoomed on the line with some room above and below, 14 days from 0 to the top. */
    fun leftRange(
        b: Burndown,
        today: Boolean,
    ): Pair<Double, Double> {
        val hi = b.points.maxOf { it.left }
        val lo = b.points.minOf { it.left }
        if (!today) return 0.0 to (if (hi > 0) hi else 1.0)
        val pad = maxOf((hi - lo) * 0.15, hi * 0.01, 1e-9)
        return max(0.0, lo - pad) to hi + pad
    }

    /** Chapters finished in each slot starting at [starts] (hours or days), the last slot ending at [end]. */
    fun <T> crossingsPerSlot(
        crossings: List<T>,
        at: (T) -> Long,
        starts: List<Long>,
        end: Long,
    ): List<List<T>> {
        val out = starts.map { mutableListOf<T>() }
        for (c in crossings) {
            val t = at(c)
            if (starts.isEmpty() || t < starts.first() || t >= end) continue
            var k = starts.size - 1
            while (t < starts[k]) k--
            out[k] += c
        }
        return out
    }

    /** "Ch 12 ✓" for a finished chapter (0-based [ch]), "Ch ✓" when the chapter isn't known. */
    fun chapterDoneText(ch: Int): String = if (ch >= 0) "Ch ${ch + 1} ✓" else "Ch ✓"

    /**
     * Chapter labels over the minutes bars: "Ch 12 ✓" over a bar where exactly one chapter was
     * finished and no other bar within [room] bars has one (so the wider label has space), else "+N"
     * for N chapters; null where none was.
     */
    fun barTags(
        perSlot: List<List<Int>>,
        room: Int,
    ): List<String?> =
        perSlot.mapIndexed { k, cs ->
            if (cs.isEmpty()) return@mapIndexed null
            val crowded = perSlot.indices.any { j -> j != k && perSlot[j].isNotEmpty() && abs(j - k) <= room }
            if (cs.size == 1 && !crowded) chapterDoneText(cs[0]) else "+${cs.size}"
        }

    /** "3h 35m", "35m", "2h" (time left; under a minute rounds up to 1m unless it is 0). */
    fun hmText(ms: Double): String {
        val m = if (ms > 0) max(1L, (ms / 60_000).roundToLong()) else 0L
        val h = m / 60
        val r = m % 60
        return when {
            h == 0L -> "${r}m"
            r == 0L -> "${h}h"
            else -> "${h}h ${r}m"
        }
    }
}
