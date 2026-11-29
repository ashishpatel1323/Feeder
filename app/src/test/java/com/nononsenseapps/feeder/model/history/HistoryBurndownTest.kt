package com.nononsenseapps.feeder.model.history

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar

/** Left to finish: the same cases as the web app's history-burndown.test.ts. */
class HistoryBurndownTest {
    private val now = Calendar.getInstance().apply { set(2026, Calendar.NOVEMBER, 27, 21, 0, 0) }.timeInMillis
    private val hour = 3_600_000L
    private var n = 0

    private fun at(
        back: Int,
        h: Int,
        m: Int = 0,
    ): Long = HistoryStats.dayStart(now, back) + h * hour + m * 60_000L

    private fun ev(
        a: String,
        t: Long,
        f: Double,
        s: String = "",
    ) = HistoryEvent(id = "e${n++}", c = "ebook", i = "b", a = a, at = t, f = f, s = s)

    @Test
    fun turnsProgressIntoTimeLeft() {
        val len = 10 * hour
        val b = HistoryStats.burndown(listOf(ProgressPoint(at(0, 0), 0.5), ProgressPoint(at(0, 9), 0.6)), 0.6, now, at(0, 0), { (1 - it) * len })
        assertEquals(5.0 * hour, b.start, 1.0)
        assertEquals(4.0 * hour, b.left, 1.0)
        assertEquals(1.0 * hour, b.done, 1.0)
        assertEquals(now, b.points.last().at)
        assertNull(b.finish)
        assertEquals("4h", HistoryStats.hmText(b.left))
        assertEquals("3h 35m", HistoryStats.hmText((3 * hour + 35 * 60_000L).toDouble()))
        assertEquals("35m", HistoryStats.hmText(35 * 60_000.0))
        assertEquals("1m", HistoryStats.hmText(10_000.0))
        assertEquals("0m", HistoryStats.hmText(0.0))
    }

    @Test
    fun usesTheExactPagesLeft() {
        val b = HistoryStats.burndown(listOf(ProgressPoint(at(0, 0), 0.4)), 0.6, now, at(0, 0), { Math.round((1 - it) * 300).toDouble() }, leftNow = 106.0)
        assertEquals(180.0, b.start, 0.0)
        assertEquals(106.0, b.left, 0.0)
        assertEquals(74.0, b.done, 0.0)
    }

    @Test
    fun projectsTheFinishAtTheAveragePace() {
        val from = HistoryStats.dayStart(now, 13)
        val b = HistoryStats.burndown(listOf(ProgressPoint(from, 0.7)), 0.9, now, from, { Math.round((1 - it) * 100).toDouble() }, days = 14)
        assertEquals(20.0 / 14, b.perDay!!, 1e-9)
        assertEquals((now + 7 * HistoryStats.DAY_MS).toDouble(), b.finish!!.toDouble(), 1000.0)
        assertEquals(7, HistoryStats.projectionDays(b.finish, now))
        assertEquals(HistoryStats.MAX_PROJECTION_DAYS, HistoryStats.projectionDays(now + 90 * HistoryStats.DAY_MS, now))
        assertEquals(0, HistoryStats.projectionDays(null, now))
        assertNull(HistoryStats.burndown(listOf(ProgressPoint(from, 0.5)), 0.5, now, from, { 1 - it }, days = 14).finish)
    }

    @Test
    fun zoomsTodayAndStartsFourteenDaysAtZero() {
        val b = HistoryStats.burndown(listOf(ProgressPoint(at(0, 0), 0.5)), 0.6, now, at(0, 0), { (1 - it) * 100 })
        val (lo, hi) = HistoryStats.leftRange(b, true)
        assertTrue(lo > 30 && lo < 40)
        assertTrue(hi > 50)
        assertEquals(0.0 to 50.0, HistoryStats.leftRange(b, false))
    }

    @Test
    fun findsAudiobookChaptersFinished() {
        val ends = HistoryStats.chapterEnds(listOf(0L to 2 * hour, 2 * hour to 0L, 5 * hour to 5 * hour), 10 * hour)
        assertEquals(listOf(0.2, 0.5, 1.0), ends)
        val c =
            HistoryStats.crossingsByEnds(
                listOf(
                    ProgressPoint(at(0, 8), 0.1),
                    ProgressPoint(at(0, 9), 0.1),
                    ProgressPoint(at(0, 10), 0.3),
                    ProgressPoint(at(0, 11), 0.25),
                    ProgressPoint(at(0, 12), 1.0),
                ),
                ends,
            )
        assertEquals(listOf(0, 1, 2), c.map { it.ch })
        assertEquals(at(0, 9, 30), c[0].at)
        assertEquals(0.999, c[2].f, 0.0)
        assertEquals("Ch 12 ✓", HistoryStats.chapterDoneText(11))
        assertEquals("Ch ✓", HistoryStats.chapterDoneText(-1))
    }

    @Test
    fun findsEbookChaptersFromTheContents() {
        val toc = listOf("Cover", "One", "Two", "Three", "Four")
        val events =
            listOf(
                ev("open", at(2, 9), 0.1, "One"),
                ev("close", at(2, 10), 0.2, "One"),
                ev("open", at(0, 9), 0.2, "One"),
                ev("close", at(0, 10), 0.5, "Three"),
                ev("open", at(0, 11), 0.3, "Two"),
            )
        val c = HistoryStats.crossingsByToc(events, at(0, 0), toc)
        assertEquals(listOf(1, 2), c.map { it.ch })
        assertEquals(at(0, 10), c[0].at)
        assertEquals(listOf(-1), HistoryStats.crossingsByToc(events, at(0, 0)).map { it.ch })
        assertEquals(emptyList<Crossing>(), HistoryStats.crossingsByToc(events, at(0, 12), toc))
    }

    @Test
    fun putsChaptersIntoSlotsAndLabelsTheBars() {
        val starts = listOf(at(0, 8), at(0, 9), at(0, 10), at(0, 11), at(0, 12))
        val crossings = listOf(Crossing(at(0, 8, 30), 0.0, 3), Crossing(at(0, 12, 10), 0.0, 4), Crossing(at(0, 12, 50), 0.0, 5), Crossing(at(0, 7), 0.0, 1))
        val per = HistoryStats.crossingsPerSlot(crossings, { it.at }, starts, at(0, 13))
        assertEquals(listOf(1, 0, 0, 0, 2), per.map { it.size })
        assertEquals(listOf("Ch 4 ✓", null, null, null, "+2"), HistoryStats.barTags(per.map { s -> s.map { it.ch } }, 3))
        assertEquals(listOf("+1", "+1", null), HistoryStats.barTags(listOf(listOf(0), listOf(1), emptyList()), 1))
    }

    @Test
    fun startsAtTheStartOfTheRange() {
        val events = listOf(ev("close", at(3, 9), 0.2), ev("close", at(0, 9), 0.4))
        val from = HistoryStats.dayStart(now)
        val b = HistoryStats.burndown(HistoryStats.progressFrom(events, from), 0.4, now, from, { (1 - it) * 100 })
        assertEquals(LeftPoint(from, 80.0), b.points[0])
        assertEquals(20.0, b.done, 1e-9)
    }
}
