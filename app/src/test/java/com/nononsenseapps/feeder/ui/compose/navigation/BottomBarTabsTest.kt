package com.nononsenseapps.feeder.ui.compose.navigation

import org.junit.Assert.assertEquals
import org.junit.Test

class BottomBarTabsTest {
    @Test
    fun defaultsToHomeFeedsLibrarySearch() {
        assertEquals(listOf(MainTab.HOME, MainTab.FEEDS, MainTab.LIBRARY, MainTab.SEARCH), BottomBarTabs.parse(null))
    }

    @Test
    fun keepsTheChosenOrderWithNoTabForced() {
        assertEquals(listOf(MainTab.HISTORY, MainTab.YOUTUBE), BottomBarTabs.parse("HISTORY,YOUTUBE,NOT_A_TAB"))
        assertEquals(listOf(MainTab.LIBRARY, MainTab.FEEDS), BottomBarTabs.parse("LIBRARY,LIBRARY,FEEDS"))
    }

    @Test
    fun nothingPickedFallsBackToTheDefault() {
        assertEquals(BottomBarTabs.DEFAULT, BottomBarTabs.parse("NOT_A_TAB"))
    }

    @Test
    fun oldEbooksAudiobooksAndZimTabsBecomeOneBooksTabInTheFirstOnesPlace() {
        assertEquals(
            listOf(MainTab.FEEDS, MainTab.BOOKS, MainTab.PLAYLISTS, MainTab.LIBRARY),
            BottomBarTabs.parse("FEEDS,ZIM,PLAYLISTS,EBOOKS,AUDIOBOOKS,LIBRARY"),
        )
    }

    @Test
    fun atMostFourTabsAFifthSavedBeforeMoreMovesToMore() {
        val saved = listOf(MainTab.YOUTUBE, MainTab.LIBRARY, MainTab.BOOKS, MainTab.HISTORY, MainTab.HOME)
        assertEquals(saved.take(4), BottomBarTabs.normalize(saved))
        assertEquals(listOf(MainTab.HOME, MainTab.FEEDS, MainTab.PLAYLISTS, MainTab.SEARCH), BottomBarTabs.more(saved.take(4)))
    }

    @Test
    fun moreHoldsEveryTabLeftOutInTheUsualOrder() {
        assertEquals(
            listOf(MainTab.YOUTUBE, MainTab.PLAYLISTS, MainTab.BOOKS, MainTab.HISTORY),
            BottomBarTabs.more(BottomBarTabs.DEFAULT),
        )
    }

    @Test
    fun addingToAFullBarPushesItsLastTabIntoMore() {
        val bar = BottomBarTabs.add(BottomBarTabs.DEFAULT, MainTab.BOOKS)
        assertEquals(listOf(MainTab.HOME, MainTab.FEEDS, MainTab.LIBRARY, MainTab.BOOKS), bar)
        assertEquals(true, MainTab.SEARCH in BottomBarTabs.more(bar))
        assertEquals(listOf(MainTab.HOME, MainTab.BOOKS), BottomBarTabs.add(listOf(MainTab.HOME), MainTab.BOOKS))
    }

    @Test
    fun removingMovesToMoreButTheLastTabStays() {
        assertEquals(listOf(MainTab.HOME, MainTab.LIBRARY, MainTab.SEARCH), BottomBarTabs.remove(BottomBarTabs.DEFAULT, MainTab.FEEDS))
        assertEquals(listOf(MainTab.HOME), BottomBarTabs.remove(listOf(MainTab.HOME), MainTab.HOME))
    }

    @Test
    fun aLeftOutTabsScreensKeepTheirTabSoMoreLightsUp() {
        val bar = listOf(MainTab.HOME, MainTab.PLAYLISTS)
        assertEquals(MainTab.FEEDS, mainTabOf(HomeDestination.route, null, bar))
        assertEquals(MainTab.PLAYLISTS, mainTabOf(PlaylistsDestination.route, null, bar))
    }
}
