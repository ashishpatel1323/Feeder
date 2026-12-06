package com.nononsenseapps.feeder.archmodel

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

class FeedListLayoutTest {
    @Test
    fun defaultIsColumnLikeTheWeb() {
        assertEquals(FeedListLayout.COLUMN, DEFAULT_FEED_LIST_LAYOUT)
        assertEquals(FeedListLayout.COLUMN, feedListLayoutFromString(null))
        assertEquals(FeedListLayout.COLUMN, feedListLayoutFromString(""))
        assertEquals(FeedListLayout.COLUMN, feedListLayoutFromString("tiles"))
    }

    @Test
    fun readsTheStoredNamesTheWebUses() {
        assertEquals(FeedListLayout.LIST, feedListLayoutFromString("list"))
        assertEquals(FeedListLayout.EXPANDED, feedListLayoutFromString("expanded"))
        assertEquals(FeedListLayout.COLUMN, feedListLayoutFromString("column"))
        assertEquals(FeedListLayout.CARD, feedListLayoutFromString("card"))
        assertEquals(FeedListLayout.MAGAZINE, feedListLayoutFromString("MAGAZINE"))
    }

    @Test
    fun columnShowsTheReaderBesideTheListOnlyOnWideScreens() {
        assertFalse(showsListDetail(FeedListLayout.COLUMN, 411))
        assertFalse(showsListDetail(FeedListLayout.COLUMN, 839))
        assertTrue(showsListDetail(FeedListLayout.COLUMN, 840))
        assertFalse(showsListDetail(FeedListLayout.LIST, 1280))
    }

    @Test
    fun cardColumnsGrowWithTheScreen() {
        assertEquals(2, cardColumns(360))
        assertEquals(2, cardColumns(411))
        assertEquals(3, cardColumns(700))
        assertEquals(5, cardColumns(1600))
    }

    @Test
    fun olderThanChoicesMatchTheWeb() {
        assertEquals(listOf(1, 2, 3, 7, 14), OLDER_THAN_DAYS)
    }

    @Test
    fun olderThanCutoffIsThatManyDaysBack() {
        val now = Instant.parse("2026-12-06T12:00:00Z")
        assertEquals(Instant.parse("2026-12-05T12:00:00Z"), olderThanCutoff(1, now))
        assertEquals(Instant.parse("2026-11-29T12:00:00Z"), olderThanCutoff(7, now))
        assertEquals(Instant.parse("2026-11-22T12:00:00Z"), olderThanCutoff(14, now))
    }
}
