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
    private val chapters =
        (0 until 39).map {
            val title = if (it == 2) "Chapter 3: The Invitation" else "Chapter ${it + 1}"
            Chapter(i = 0, startMs = it * 1_868_000L, bookMs = it * 1_868_000L, lengthMs = 1_868_000L, title = title)
        }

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
        assertEquals("4%", ListenShare.percentText(s.f))
        assertEquals(15 * 3_600_000L + 26 * 60_000L, ListenShare.leftMs(s) / 60_000 * 60_000)
    }

    @Test
    fun usesThePlayingChapterAndPercentWithoutALength() {
        val third = ListenShare.stats(emptyList(), 0.0, 0, length, chapters, chapter = 2, speed = 1f, now = now)
        assertEquals(3, third.chapter)
        assertEquals("The Invitation", third.chapterTitle)
        val s = ListenShare.stats(emptyList(), 0.42, 0, 0, emptyList(), chapter = null, speed = 1f, now = now)
        assertEquals(0, s.chapter)
        assertEquals(0L, ListenShare.leftMs(s))
    }

    @Test
    fun keepsOnlyTheChaptersOwnName() {
        assertEquals("The Invitation", ListenShare.chapterName("Chapter 3: The Invitation"))
        assertEquals("", ListenShare.chapterName("Chapter 3"))
        assertEquals("Prologue", ListenShare.chapterName("Prologue"))
        assertEquals("1.25×", ListenShare.speedText(1.25f))
    }

    @Test
    fun findsTheSavedChapterFromTheFileAndOffset() {
        val twoFiles =
            listOf(
                Chapter(i = 0, startMs = 0, bookMs = 0, lengthMs = 0, title = "One"),
                Chapter(i = 1, startMs = 0, bookMs = 0, lengthMs = 0, title = "Two"),
                Chapter(i = 1, startMs = 600_000, bookMs = 0, lengthMs = 0, title = "Three"),
            )
        assertEquals(1, ListenShare.chapterAtTrack(twoFiles, 1, 5_000))
        assertEquals(2, ListenShare.chapterAtTrack(twoFiles, 1, 700_000))
        assertEquals(null, ListenShare.chapterAtTrack(emptyList(), 0, 0))
    }

    @Test
    fun makesASafeFileName() {
        assertEquals("Harry-Potter-and-the-Goblet-of-Fire-listening.png", ListenShare.fileName("Harry Potter and the Goblet of Fire"))
        assertEquals("audiobook-listening.png", ListenShare.fileName("  ?? "))
    }
}
