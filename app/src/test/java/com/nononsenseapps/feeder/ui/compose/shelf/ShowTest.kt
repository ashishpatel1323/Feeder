package com.nononsenseapps.feeder.ui.compose.shelf

import kotlin.test.Test
import kotlin.test.assertEquals

class ShowTest {
    private val places = List(2) { Where.DEVICE } + List(4) { Where.BOTH } + List(8) { Where.CLOUD } + List(6) { Where.ELSEWHERE }

    @Test
    fun theCirclesOverlapInWhatIsInBoth() {
        assertEquals(listOf(2, 4, 8), listOf(Show.HERE, Show.BOTH, Show.CLOUD).map { it.count(places) })
        assertEquals(6, Show.DEVICE.count(places))
        assertEquals(12, Show.DROPBOX.count(places))
        assertEquals(6, Show.ELSEWHERE.count(places))
        assertEquals(20, Show.ALL.count(places))
    }

    @Test
    fun aFilterWithNothingLeftShowsEverything() {
        assertEquals(Show.HERE, Show.HERE.active(places))
        assertEquals(Show.ALL, Show.HERE.active(places - Where.DEVICE - Where.DEVICE))
        assertEquals(Show.ALL, Show.CLOUD.active(emptyList()))
    }
}
