package com.nononsenseapps.feeder.ui.compose.navigation

import org.junit.Assert.assertEquals
import org.junit.Test

class ForeignScreensTest {
    @Test
    fun homeThenAllBooksSplitsAtBooks() {
        assertEquals(1, foreignScreensStart(listOf(MainTab.HOME, MainTab.BOOKS)))
        assertEquals(1, foreignScreensStart(listOf(MainTab.HOME, MainTab.HISTORY, null)))
    }

    @Test
    fun oneTabsScreensStayTogether() {
        assertEquals(-1, foreignScreensStart(listOf(MainTab.HISTORY, MainTab.HISTORY)))
        assertEquals(-1, foreignScreensStart(listOf(MainTab.HOME)))
        assertEquals(-1, foreignScreensStart(emptyList()))
    }

    @Test
    fun screensWithNoTabDontCount() {
        assertEquals(-1, foreignScreensStart(listOf(MainTab.HOME, null, MainTab.HOME)))
        assertEquals(2, foreignScreensStart(listOf(null, MainTab.HOME, MainTab.PLAYLISTS)))
    }
}
