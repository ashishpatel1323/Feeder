package com.nononsenseapps.feeder.ui.compose.navigation

import org.junit.Assert.assertEquals
import org.junit.Test

class BottomBarTabsTest {
    @Test
    fun defaultsToHomeFeedsPlaylistsSearch() {
        assertEquals(listOf(MainTab.HOME, MainTab.FEEDS, MainTab.PLAYLISTS, MainTab.SEARCH), BottomBarTabs.parse(null))
    }

    @Test
    fun keepsTheChosenOrderWithNoTabForced() {
        assertEquals(listOf(MainTab.HISTORY, MainTab.YOUTUBE), BottomBarTabs.parse("HISTORY,YOUTUBE,NOT_A_TAB"))
        assertEquals(listOf(MainTab.HISTORY, MainTab.FEEDS), BottomBarTabs.parse("HISTORY,HISTORY,FEEDS"))
    }

    @Test
    fun nothingPickedFallsBackToTheDefault() {
        assertEquals(BottomBarTabs.DEFAULT, BottomBarTabs.parse("NOT_A_TAB"))
    }

    @Test
    fun oldEbooksAudiobooksAndZimTabsBecomeOneBooksTabInTheFirstOnesPlace() {
        assertEquals(
            listOf(MainTab.FEEDS, MainTab.BOOKS, MainTab.PLAYLISTS, MainTab.HISTORY),
            BottomBarTabs.parse("FEEDS,ZIM,PLAYLISTS,EBOOKS,AUDIOBOOKS,HISTORY"),
        )
    }

    @Test
    fun theOldLibraryAndSavedTabsBecomeFeeds() {
        assertEquals(listOf(MainTab.HOME, MainTab.FEEDS, MainTab.BOOKS, MainTab.SEARCH), BottomBarTabs.parse("HOME,SAVED,BOOKS,SEARCH"))
        assertEquals(listOf(MainTab.HOME, MainTab.FEEDS, MainTab.SEARCH), BottomBarTabs.parse("HOME,FEEDS,LIBRARY,SEARCH"))
        assertEquals(listOf(MainTab.FEEDS), BottomBarTabs.parse("LIBRARY,SAVED"))
    }

    @Test
    fun highlightsDownloadsAndSettingsAreTabsOfTheirOwnAndSavedIsFeeds() {
        val bar = listOf(MainTab.HOME, MainTab.SETTINGS)
        assertEquals(MainTab.HIGHLIGHTS, mainTabOf(HighlightsDestination.route, null, bar))
        assertEquals(MainTab.DOWNLOADS, mainTabOf(DownloadsDestination.route, null, bar))
        assertEquals(MainTab.FEEDS, mainTabOf(FeedDestination.route, com.nononsenseapps.feeder.db.room.ID_SAVED_ARTICLES, bar))
        // Settings and Search are full screens unless they are in the bar
        assertEquals(MainTab.SETTINGS, mainTabOf(SettingsDestination.route, null, bar))
        assertEquals(null, mainTabOf(SettingsDestination.route, null, BottomBarTabs.DEFAULT))
    }

    @Test
    fun atMostFourTabsAFifthSavedBeforeMoreMovesToMore() {
        val saved = listOf(MainTab.YOUTUBE, MainTab.DOWNLOADS, MainTab.BOOKS, MainTab.HISTORY, MainTab.HOME)
        assertEquals(saved.take(4), BottomBarTabs.normalize(saved))
        assertEquals(
            listOf(MainTab.HOME, MainTab.FEEDS, MainTab.PLAYLISTS, MainTab.HIGHLIGHTS, MainTab.SEARCH, MainTab.SETTINGS),
            BottomBarTabs.more(saved.take(4)),
        )
    }

    @Test
    fun moreHoldsEveryTabLeftOutInTheUsualOrder() {
        assertEquals(
            listOf(MainTab.YOUTUBE, MainTab.BOOKS, MainTab.HIGHLIGHTS, MainTab.DOWNLOADS, MainTab.HISTORY, MainTab.SETTINGS),
            BottomBarTabs.more(BottomBarTabs.DEFAULT),
        )
    }

    @Test
    fun addingToAFullBarPushesItsLastTabIntoMore() {
        val bar = BottomBarTabs.add(BottomBarTabs.DEFAULT, MainTab.BOOKS)
        assertEquals(listOf(MainTab.HOME, MainTab.FEEDS, MainTab.PLAYLISTS, MainTab.BOOKS), bar)
        assertEquals(true, MainTab.SEARCH in BottomBarTabs.more(bar))
        assertEquals(listOf(MainTab.HOME, MainTab.BOOKS), BottomBarTabs.add(listOf(MainTab.HOME), MainTab.BOOKS))
    }

    @Test
    fun removingMovesToMoreButTheLastTabStays() {
        assertEquals(listOf(MainTab.HOME, MainTab.PLAYLISTS, MainTab.SEARCH), BottomBarTabs.remove(BottomBarTabs.DEFAULT, MainTab.FEEDS))
        assertEquals(listOf(MainTab.HOME), BottomBarTabs.remove(listOf(MainTab.HOME), MainTab.HOME))
    }

    @Test
    fun aLeftOutTabsScreensKeepTheirTabSoMoreLightsUp() {
        val bar = listOf(MainTab.HOME, MainTab.PLAYLISTS)
        assertEquals(MainTab.FEEDS, mainTabOf(HomeDestination.route, null, bar))
        assertEquals(MainTab.PLAYLISTS, mainTabOf(PlaylistsDestination.route, null, bar))
    }
}
