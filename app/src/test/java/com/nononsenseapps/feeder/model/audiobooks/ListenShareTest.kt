package com.nononsenseapps.feeder.model.audiobooks

import com.nononsenseapps.feeder.model.history.HistoryEvent
import com.nononsenseapps.feeder.model.history.HistoryStats
import org.junit.Assert.assertEquals
import org.junit.Test
import java.util.Calendar

class ListenShareTest {
    private val now = Calendar.getInstance().apply { set(2027, Calendar.JANUARY, 1, 7, 0, 0) }.timeInMillis
    private var n = 0
    private val length = (20 * 3600 + 13 * 60 + 50) * 1000L
    private val chapters = (0 until 39).map { Chapter(i = 0, startMs = it * 1_868_000L, bookMs = it * 1_868_000L, lengthMs = 1_868_000L, title = "Chapter ${it + 1}") }

    private fun at(
        back: Int,
        h: Int,
        m: Int = 0,
    ): Long = HistoryStats.dayStart(now, back) + h * 3_600_000L + m * 60_000L

    private fun ev(
        a: String,
        t: Long,
    ) = HistoryEvent(id = "e${n++}", c = "audiobook", i = "b", a = a, at = t)

    @Test
    fun weekStreakChapterAndPositionFromRealPlays() {
        val events = (0..4).flatMap { d -> listOf(ev("play", at(d, 6)), ev("pause", at(d, 6, if (d == 0) 7 else 5))) }
        val s = ListenShare.stats(events, f = 0.0, atMs = (56 * 60 + 17) * 1000L, lengthMs = length, chapters = chapters, chapter = null, speed = 1.25f, now = now)
        assertEquals(27, s.week)
        assertEquals(5, s.streak)
        assertEquals(14, s.minutes.size)
        assertEquals(2, s.chapter)
        assertEquals(39, s.chapters)
        assertEquals("56:17 of 20:13:50 · 1.25×", ListenShare.positionText(s))
        assertEquals("4%", ListenShare.percentText(s.f))
    }

    @Test
    fun usesThePlayingChapterAndPercentWithoutALength() {
        assertEquals(3, ListenShare.stats(emptyList(), 0.0, 0, length, chapters, chapter = 2, speed = 1f, now = now).chapter)
        val s = ListenShare.stats(emptyList(), 0.42, 0, 0, emptyList(), chapter = null, speed = 1f, now = now)
        assertEquals(0, s.chapter)
        assertEquals("42%", ListenShare.positionText(s))
    }

    @Test
    fun makesASafeFileName() {
        assertEquals("Harry-Potter-and-the-Goblet-of-Fire-listening.png", ListenShare.fileName("Harry Potter and the Goblet of Fire"))
        assertEquals("audiobook-listening.png", ListenShare.fileName("  ?? "))
    }
}
