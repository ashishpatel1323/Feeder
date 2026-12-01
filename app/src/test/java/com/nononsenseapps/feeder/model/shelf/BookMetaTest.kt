package com.nononsenseapps.feeder.model.shelf

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.util.Calendar

class BookMetaTest {
    @Test
    fun foldsSubjectsIntoOneShelf() {
        assertEquals("Health & fitness", BookMeta.foldGenre(listOf("Weight training", "Exercise", "Physical fitness")))
        assertEquals("Self-help", BookMeta.foldGenre(listOf("Self-help techniques", "Success", "Motivation (Psychology)")))
        assertEquals("Technology", BookMeta.foldGenre(listOf("Artificial intelligence", "Computer software")))
        assertEquals("Fiction", BookMeta.foldGenre(listOf("Fiction, general")))
    }

    @Test
    fun artIsAWholeWord() {
        assertEquals("Technology", BookMeta.foldGenre(listOf("Artificial intelligence")))
    }

    @Test
    fun otherForUnknownAndNullForNone() {
        assertEquals("Other", BookMeta.foldGenre(listOf("Zzz")))
        assertNull(BookMeta.foldGenre(emptyList()))
    }

    @Test
    fun groupByFallsBackToTheTabsFirstChoice() {
        assertEquals(GroupBy.STATUS, BookMeta.groupFor("ebooks", null))
        assertEquals(GroupBy.FOLDER, BookMeta.groupFor("player", null))
        assertEquals(GroupBy.GENRE, BookMeta.groupFor("ebooks", PickedGroup("genre", 1)))
        // ZIM can't group by author
        assertEquals(GroupBy.STATUS, BookMeta.groupFor("zim", PickedGroup("author", 1)))
    }

    @Test
    fun recentlyAddedBuckets() {
        val now = Calendar.getInstance().apply { set(2026, Calendar.DECEMBER, 1, 12, 0) }.timeInMillis
        assertEquals("Today", BookMeta.addedBucket(now - 1000, now).first)
        assertEquals("This week", BookMeta.addedBucket(now - 3 * 86_400_000L, now).first)
        val old = Calendar.getInstance().apply { set(2024, Calendar.APRIL, 1) }.timeInMillis
        assertEquals("2024", BookMeta.addedBucket(old, now).first)
    }

    @Test
    fun detailsSyncValueDropsBlanks() {
        val d = PickedDetails(t = " ", g = "Self-help", se = "Habits", sn = "1").cleaned()
        assertEquals(mapOf("g" to "Self-help", "se" to "Habits", "sn" to "1"), d.value())
        assertEquals(d.copy(ts = 5), PickedDetails.fromValue(mapOf("g" to "Self-help", "se" to "Habits", "sn" to "1"), 5))
    }

    @Test
    fun knownZimProjects() {
        assertEquals("Wikipedia", BookMeta.zimSource("wikipedia_en_all_maxi_2025-01.zim"))
        assertNull(BookMeta.zimSource("radarquikdoc_2026-11.zim"))
    }
}
