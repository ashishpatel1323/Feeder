package com.nononsenseapps.feeder.ui.compose.home

import com.nononsenseapps.feeder.model.history.HistoryEvent
import com.nononsenseapps.feeder.model.history.HistoryStats
import com.nononsenseapps.feeder.model.shelf.PickedStatus
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar

class HomeBooksTest {
    private val now = Calendar.getInstance().apply { set(2026, Calendar.NOVEMBER, 29, 10, 0, 0) }.timeInMillis

    private fun at(
        back: Int,
        h: Int,
    ) = HistoryStats.dayStart(now, back) + h * 3_600_000L

    private fun ev(
        item: String,
        a: String,
        t: Long,
    ) = HistoryEvent(id = "$item$t$a", c = item.substringBefore(':'), i = item.substringAfter(':'), a = a, at = t)

    @Test
    fun keepsOnlyCurrentBooksNewestFirstWithMinutesADay() {
        val rows =
            HomeBooks.rows(
                listOf(
                    HomeBooks.Source(HomeBooks.Kind.AUDIOBOOK, "started", "Started", 0.4, at(0, 9), true, lengthMs = 10 * 3_600_000L),
                    HomeBooks.Source(HomeBooks.Kind.AUDIOBOOK, "new", "New", null, 0, false),
                    HomeBooks.Source(HomeBooks.Kind.AUDIOBOOK, "finished", "Finished", 0.99, at(2, 9), true),
                    HomeBooks.Source(HomeBooks.Kind.EBOOK, "reading", "Reading", 0.19, at(3, 9), true, page = 41, pages = 220),
                ),
                emptyMap(),
                listOf(ev("audiobook:started", "play", at(0, 8)), ev("audiobook:started", "pause", at(0, 8) + 30 * 60_000L)),
                emptyMap(),
                now,
            )
        assertEquals(listOf("started", "reading"), rows.map { it.id })
        assertEquals("40% · 6h left", rows[0].line)
        assertEquals(30, rows[0].days.last())
        assertEquals(14, rows[0].days.size)
        assertEquals("p. 41 of 220 · 19%", rows[1].line)
    }

    @Test
    fun followsAStatusPickedByHandUntilTheBookIsUsedAgain() {
        val rows =
            HomeBooks.rows(
                listOf(
                    HomeBooks.Source(HomeBooks.Kind.EBOOK, "picked", "Picked", null, 0, false),
                    HomeBooks.Source(HomeBooks.Kind.EBOOK, "unpicked", "Unpicked", null, at(5, 9), true),
                ),
                mapOf("ebook:picked" to PickedStatus("current", at(1, 9)), "ebook:unpicked" to PickedStatus("new", at(1, 9))),
                emptyList(),
                emptyMap(),
                now,
            )
        assertEquals(listOf("picked"), rows.map { it.id })
        assertEquals("Not started", rows[0].line)
    }

    @Test
    fun countsZimPagesADay() {
        val rows =
            HomeBooks.rows(
                listOf(HomeBooks.Source(HomeBooks.Kind.ZIM, "wiki", "Wiki", null, 0, false)),
                emptyMap(),
                emptyList(),
                mapOf("wiki" to listOf(at(0, 9), at(0, 8), at(3, 8))),
                now,
            )
        assertEquals(2, rows.single().days.last())
        assertEquals("3 pages this week", rows.single().line)
    }

    @Test
    fun countsLeftAndNew() {
        val items = listOf(false to 5L, true to 9L, false to 9L)
        assertEquals(2 to 1, HomeBooks.counts(items, 6, { it.first }, { it.second }))
    }

    @Test
    fun handsTheReadAloudRequestToOneBookOnce() {
        HomeBooks.requestListen("a")
        assertFalse(HomeBooks.takeListen("b"))
        assertTrue(HomeBooks.takeListen("a"))
        assertFalse(HomeBooks.takeListen("a"))
    }
}
